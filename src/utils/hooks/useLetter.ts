import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { letterApi } from "../api/letterApi";
import type { LetterMessage, LetterTemplatesResponse } from "../api/letterApi";
import { useToastMessage } from "./UseToastMessage";

export type SaveState = "idle" | "saving" | "saved";

export interface LetterPatient {
    id: number | null;
    name: string;
    gender: string;
    dob: string;
    raw_transcription?: string | null;
    ur_number?: string;
    template_key: string | null;
    template_data: Record<string, unknown> | null;
}

export type SetIsModified = (value: boolean) => void;

interface RefineLetterArgs {
    patient: LetterPatient;
    additionalInstructions?: string | null;
    refinementInput: string;
    onSuccess?: () => void;
}

export const useLetter = (setIsModified: SetIsModified) => {
    const { t } = useTranslation();
    const [loading, setLoading] = useState(false);
    const [finalCorrespondence, setFinalCorrespondence] = useState("");
    const [letterContext, setLetterContext] = useState<LetterMessage[]>([]);
    const [saveState, setSaveState] = useState<SaveState>("idle");
    const { showSuccessToast, showErrorToast } = useToastMessage();

    const current = useRef<AbortController | null>(null);
    const [pendingProposal, setProposal] = useState<{
        text: string; context: LetterMessage[]; dictation?: string;
    } | null>(null);

    useEffect(() => () => current.current?.abort(), []);

    const begin = useCallback(() => {
        current.current?.abort();
        current.current = new AbortController();
        return current.current.signal;
    }, []);

    const stageProposal = useCallback((text: string, dictation?: string) => {
        begin();
        setLoading(false);
        setProposal({ text, context: [], dictation });
    }, [begin]);

    function acceptProposal(): void {
        if (!pendingProposal) return;
        setFinalCorrespondence(pendingProposal.text);
        setLetterContext(pendingProposal.context);
        setIsModified(true);
        setProposal(null);
    }

    const generateLetter = async (
        patient: LetterPatient,
        additionalInstructions?: string | null,
    ) => {
        const fields = Object.values(patient.template_data ?? {}).some(value => String(value ?? "").trim());
        if (!fields && !patient.raw_transcription?.trim()) {
            showErrorToast(t("letter.toast.dataRequired"));
            return;
        }
        const signal = begin();
        setLoading(true);
        try {
            // If no additional instructions were provided, use default instructions from the template
            if (!additionalInstructions) {
                const responseTemplates: LetterTemplatesResponse =
                    await letterApi.fetchLetterTemplates();
                if (
                    responseTemplates &&
                    responseTemplates.default_template_id
                ) {
                    const defaultTemplate = responseTemplates.templates.find(
                        (tpl) =>
                            tpl.id === responseTemplates.default_template_id,
                    );
                    if (defaultTemplate) {
                        additionalInstructions =
                            defaultTemplate.instructions || "";
                    }
                }
            }

            if (signal.aborted) return;
            const response = await letterApi.generateLetter({
                signal,
                patientName: patient.name ?? "",
                gender: patient.gender ?? "",
                dob: patient.dob ?? "",
                template_data: fields ? patient.template_data : { Source: patient.raw_transcription },
                additional_instruction: additionalInstructions,
                context: null,
            });
            if (!signal.aborted) setProposal({ text: response.letter, context: [] });
        } catch (error) {
            if (signal.aborted) return;
            console.error("Error generating letter:", error);
            showErrorToast(error.message || t("letter.toast.generateFailed"));
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    };

    const saveLetter = async (noteId: number) => {
        const task = current.current;
        if (pendingProposal || !noteId || !finalCorrespondence) {
            showErrorToast(t("letter.toast.saveRequired"));
            return;
        }

        setSaveState("saving");
        try {
            await letterApi.saveLetter(noteId, finalCorrespondence);
            if (task !== current.current) return;
            setIsModified(false);
            setSaveState("saved");
            setTimeout(() => setSaveState("idle"), 2000);
            showSuccessToast(t("letter.toast.saved"));
        } catch (error) {
            console.error("Error saving letter:", error);
            setSaveState("idle");
            showErrorToast(error.message || t("letter.toast.saveFailed"));
            throw error; // Propagate error to handle in component
        }
    };

    async function refineLetter({
        patient,
        additionalInstructions,
        refinementInput,
        onSuccess = () => {},
    }: RefineLetterArgs) {
        if (!refinementInput.trim()) return;
        const signal = begin();

        setLoading(true);
        try {
            // Start with a copy of the current letter context.
            const updatedContext: LetterMessage[] = [...letterContext];

            // If there is no context yet but we have an initial generated letter,
            // include it as the first assistant message.
            if (updatedContext.length === 0 && finalCorrespondence) {
                updatedContext.push({
                    role: "assistant",
                    content: finalCorrespondence,
                });
            }

            // Add the user's refinement message.
            updatedContext.push({
                role: "user",
                content: refinementInput,
            });

            // Call the generateLetter API; the server truncates the context
            const response = await letterApi.generateLetter({
                signal,
                patientName: patient.name ?? "",
                gender: patient.gender ?? "",
                dob: patient.dob ?? "",
                template_data: Object.values(patient.template_data ?? {}).some(Boolean)
                    ? patient.template_data : { Source: patient.raw_transcription },
                additional_instruction: additionalInstructions,
                context: updatedContext,
            });

            // Append the assistant's response.
            const newContext: LetterMessage[] = [
                ...(response.context || []),
                {
                    role: "assistant",
                    content: response.letter,
                },
            ];

            if (signal.aborted) return;
            setProposal({ text: response.letter, context: newContext });
            onSuccess();
        } catch (error) {
            if (signal.aborted) return;
            console.error("Refinement error:", error);
            showErrorToast(t("letter.toast.refineFailed"));
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    }

    function clearLetterContext() {
        setLetterContext([]);
    }

    async function loadLetter(noteId: number) {
        const signal = begin();
        setLoading(true);
        try {
            const response = await letterApi.fetchLetter(noteId);
            if (signal.aborted) return;
            setFinalCorrespondence(response.letter || "");
            setIsModified(false);
        } catch (error) {
            if (signal.aborted) return;
            console.error("Error loading letter:", error);
            setFinalCorrespondence("");
            showErrorToast(t("letter.toast.loadFailed"));
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    }

    const resetLetter = useCallback(() => {
        current.current?.abort();
        setLoading(false);
        setProposal(null);
        setSaveState("idle");
        setFinalCorrespondence("");
        setLetterContext([]);
        setIsModified(false);
    }, [setIsModified]);

    return {
        pendingProposal, stageProposal, acceptProposal,
        discardProposal: () => setProposal(null),
        loading,
        finalCorrespondence,
        setFinalCorrespondence,
        generateLetter,
        saveLetter,
        loadLetter,
        resetLetter,
        refineLetter,
        letterContext,
        setLetterContext,
        clearLetterContext,
        saveState,
        setSaveState,
    };
};
