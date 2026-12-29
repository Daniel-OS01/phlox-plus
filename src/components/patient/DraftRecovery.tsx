import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

import { buildApiUrl } from "../../utils/helpers/apiConfig";
import { universalFetch } from "../../utils/helpers/apiHelpers";
import type { Patient } from "../../utils/patient/types";
import { RevisionDiff, type RevisionSnapshot } from "./RevisionDiff";

interface Props {
    patient: Patient;
    dirty: boolean;
    onRebase: (revision: number) => void;
    onRecover: (data: RevisionSnapshot & Pick<Patient, "template_key">) => void;
}

interface Receipt {
    version: string;
    saved_at: string;
}

type Draft = Receipt & RevisionSnapshot & Pick<Patient, "template_key"> & {
    base_revision: number | null;
};

function receipt(value: unknown): Receipt {
    if (!value || typeof value !== "object" ||
        !("version" in value) || typeof value.version !== "string" || !value.version ||
        !("saved_at" in value) || typeof value.saved_at !== "string" ||
        !Number.isFinite(Date.parse(value.saved_at))) throw new Error("Invalid acknowledgement");
    return { version: value.version, saved_at: value.saved_at };
}

function parseDraft(value: unknown): Draft | null {
    if (value === null) return null;
    const stamp = receipt(value);
    if (!value || typeof value !== "object" ||
        !("template_key" in value) || !(value.template_key === null || typeof value.template_key === "string") ||
        !("template_data" in value) || !value.template_data || typeof value.template_data !== "object" ||
        !("raw_transcription" in value) || !(value.raw_transcription === null || typeof value.raw_transcription === "string") ||
        !("base_revision" in value) || !(value.base_revision === null || typeof value.base_revision === "number"))
        throw new Error("Invalid draft");
    const fields: Record<string, string> = {};
    for (const [key, text] of Object.entries(value.template_data)) {
        if (typeof text !== "string") throw new Error("Invalid draft field");
        fields[key] = text;
    }
    return { ...stamp, template_key: typeof value.template_key === "string" ? value.template_key : null, template_data: fields,
        raw_transcription: typeof value.raw_transcription === "string" ? value.raw_transcription : null,
        base_revision: typeof value.base_revision === "number" ? value.base_revision : null };
}

class Conflict extends Error {}

async function request(action: "read" | "write" | "delete", body: object): Promise<unknown> {
    const response = await universalFetch(await buildApiUrl(`/api/note/draft/${action}`), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
    });
    if (response.status === 409) throw new Conflict();
    if (!response.ok) throw new Error("Draft request failed");
    return response.json();
}

export interface DraftHandle {
    clearSaved: () => Promise<void>;
}

/** Mount once per encounter. Serialize writes and never acknowledge a newer edit early. */
export const DraftRecovery = forwardRef<DraftHandle, Props>(function DraftRecovery(
    { patient, dirty, onRecover, onRebase }, ref,
) {
    const [scope] = useState(() => ({
        note_id: patient.id ?? null, candidate: patient.id ? "" : patient.ur_number ?? "",
    }));
    const [mode, setMode] = useState<"read" | "ready" | "review" | "failed" | "conflict">("read");
    const [head, setHead] = useState<(RevisionSnapshot & { revision_id: number }) | null>(null);
    const [remote, setRemote] = useState<Draft | null>(null);
    const [stamp, setStamp] = useState<Receipt | null>(null);
    const [saved, setSaved] = useState<string>();
    const version = useRef<string | null>(null);
    const active = useRef<Promise<void> | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const data = JSON.stringify({
        base_revision: patient.revision_id ?? null, template_key: patient.template_key ?? null,
        template_data: patient.template_data ?? {}, raw_transcription: patient.raw_transcription ?? null,
    });

    useEffect(() => {
        if (mode !== "read") return;
        let cancelled = false;
        request("read", scope).then(parseDraft).then(draft => {
            if (cancelled) return;
            version.current = draft?.version ?? null;
            setStamp(draft);
            setRemote(draft);
            setMode(draft ? "review" : "ready");
        }).catch(() => { if (!cancelled) setMode("failed"); });
        return () => { cancelled = true; };
    }, [scope, mode]);

    async function clearSaved(): Promise<void> {
        window.clearTimeout(timer.current);
        await active.current;
        if (!version.current || mode === "review") return;
        try {
            await request("delete", { ...scope, version: version.current });
            version.current = null;
            setStamp(null);
            setSaved(undefined);
        } catch (error) {
            setMode(error instanceof Conflict ? "conflict" : "failed");
        }
    }
    useImperativeHandle(ref, () => ({ clearSaved }));

    useEffect(() => {
        if (mode !== "ready" || !dirty || saved === data) return;
        let stale = false;
        timer.current = window.setTimeout(async () => {
            await active.current;
            if (stale) return;
            active.current = request("write", { ...scope, version: version.current, ...JSON.parse(data) })
                .then(receipt).then(result => {
                    version.current = result.version;
                    setStamp(result);
                    setSaved(data);
                }).catch(error => setMode(error instanceof Conflict ? "conflict" : "failed"));
        }, 450);
        return () => { stale = true; window.clearTimeout(timer.current); };
    }, [mode, dirty, saved, data, scope]);

    async function reviewLatest(): Promise<void> {
        if (mode === "conflict" && scope.note_id) {
            try {
                const response = await universalFetch(await buildApiUrl("/api/note/id/" + scope.note_id));
                if (!response.ok) throw new Error("Note unavailable");
                const value = await response.json();
                if (value.revision_id !== patient.revision_id && Number.isSafeInteger(value.revision_id)) {
                    const latest = parseDraft({ ...value, version: "review", saved_at: new Date().toISOString(),
                        base_revision: value.revision_id, template_data: value.template_data ?? {} });
                    if (!latest) throw new Error("Invalid note");
                    setHead({ ...latest, revision_id: value.revision_id });
                    return;
                }
            } catch {
                setMode("failed");
                return;
            }
        }
        setMode("read");
    }

    return <div>
        {stamp && <span role="status">Draft saved {new Date(stamp.saved_at).toLocaleString()} </span>}
        {mode === "ready" && dirty && saved !== data && <span>Saving draft…</span>}
        {(mode === "failed" || mode === "conflict") && <div role="alert">
            {mode === "failed" ? "Draft unavailable. Changes may be unsaved." :
                "Draft or note changed. Check the latest draft. If the note changed, reopen it before saving."}
            {" "}<button type="button" onClick={reviewLatest}>Retry</button>
            {head && <div>
                <RevisionDiff before={head} after={patient} />
                <button type="button" onClick={() => {
                    onRebase(head.revision_id);
                    setHead(null);
                    setMode("read");
                }}>Keep my edits against this version</button>
            </div>}
        </div>}
        {mode === "review" && remote && <div>
            <strong>{remote.base_revision !== (patient.revision_id ?? null)
                ? "The saved note changed since this draft." : "Review recovered draft"}</strong>
            <br /><RevisionDiff before={patient} after={remote} /><br />
            <button type="button" onClick={() => {
                onRecover({ raw_transcription: remote.raw_transcription, template_data: remote.template_data,
                    template_key: remote.template_key });
                setMode("ready");
            }}>Recover draft</button> ·{" "}
            <button type="button" onClick={async () => {
                try {
                    await request("delete", { ...scope, version: remote.version });
                    version.current = null;
                    setStamp(null);
                    setSaved(undefined);
                    setMode("ready");
                } catch (error) {
                    setMode(error instanceof Conflict ? "conflict" : "failed");
                }
            }}>Discard draft and keep editor</button>
        </div>}
    </div>;
});
