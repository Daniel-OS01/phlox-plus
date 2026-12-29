import { useState } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { handleProcessingComplete } from "../helpers/processingHelpers";
import { buildNoteCitations } from "../patient/citations";
import type { LineCitation, Patient, TranscriptionResult } from "../patient/types";

interface UseTranscriptionApplyArgs {
    patient: Patient | null;
    setPatient: Dispatch<SetStateAction<Patient | null>>;
    hasTranscriptionOccurred: boolean;
    captureTranscription: (fields: Record<string, string>) => void;
    setIsSummaryModified: (value: boolean) => void;
    setLoading: (value: boolean) => void;
    setIsSummaryCollapsed: (collapsed: boolean) => void;
    summaryRef: RefObject<unknown>;
}

export const useTranscriptionApply = ({
    patient,
    setPatient,
    hasTranscriptionOccurred,
    captureTranscription,
    setIsSummaryModified,
    setLoading,
    setIsSummaryCollapsed,
    summaryRef,
}: UseTranscriptionApplyArgs) => {
    const [pending, setPending] = useState<{
        encounter: Patient;
        data: TranscriptionResult;
        resize: boolean;
    } | null>(null);

    const apply = (data: TranscriptionResult, triggerResize: boolean) => {
        const isRestoration = data.isRestoration === true;

        if (
            !hasTranscriptionOccurred &&
            data.fields &&
            Object.keys(data.fields).length > 0 &&
            !isRestoration
        ) {
            captureTranscription(data.fields);
        }

        if (!isRestoration) {
            setIsSummaryModified(true);
        }

        handleProcessingComplete(data, {
            setLoading,
            setters: {
                template_data: (_value) => {
                    setPatient((prev) => ({
                        ...prev,
                        ...(data.reprocessed && { revision_origin: "generated" as const, restored_from: undefined }),
                        template_data: {
                            ...prev.template_data,
                            ...data.fields,
                        },
                    }));
                },
                rawTranscription: (_value) =>
                    setPatient((prev) => ({
                        ...prev,
                        raw_transcription: data.rawTranscription,
                    })),
                transcriptionDuration: (_value) =>
                    setPatient((prev) => ({
                        ...prev,
                        transcription_duration: data.transcriptionDuration,
                    })),
                processDuration: (_value) =>
                    setPatient((prev) => ({
                        ...prev,
                        process_duration: data.processDuration,
                    })),
                citations: () =>
                    setPatient((prev) => ({
                        ...prev,
                        note_citations: buildNoteCitations(
                            data.citations as Record<string, LineCitation[]> | undefined,
                            data.rawTranscription,
                        ),
                    })),
            },
            setIsSourceCollapsed: () => {},
            setIsSummaryCollapsed: () => setIsSummaryCollapsed(false),
            triggerResize,
            summaryRef,
        });
    };

    const handleTranscriptionComplete = (data: TranscriptionResult, resize = false) => {
        const replacesSource = patient?.raw_transcription && data.rawTranscription !== undefined &&
            data.rawTranscription !== patient.raw_transcription;
        const replacesFields = Object.entries(data.fields ?? {}).some(([key, value]) =>
            patient?.template_data?.[key] && patient.template_data[key] !== value,
        );
        if (patient && !data.isRestoration && (data.reprocessed || replacesSource || replacesFields)) {
            setLoading(false);
            setPending({ encounter: patient, data, resize });
            return;
        }
        apply(data, resize);
    };

    return {
        handleTranscriptionComplete,
        proposal: pending && pending.encounter === patient ? {
            raw_transcription: pending.data.rawTranscription ?? patient.raw_transcription,
            template_data: { ...patient.template_data, ...pending.data.fields },
        } : null,
        replacementPending: pending !== null && pending.encounter === patient,
        cancelReplacement: () => setPending(null),
        confirmReplacement: () => {
            if (pending && pending.encounter === patient) apply(pending.data, pending.resize);
            setPending(null);
        },
    };
};
