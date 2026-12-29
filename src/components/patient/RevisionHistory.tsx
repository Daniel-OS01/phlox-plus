import { useState } from "react";

import { buildApiUrl } from "../../utils/helpers/apiConfig";
import { universalFetch } from "../../utils/helpers/apiHelpers";
import type { Patient } from "../../utils/patient/types";
import { RevisionDiff, type RevisionSnapshot } from "./RevisionDiff";

interface Version extends RevisionSnapshot {
    revision_id: number;
    saved_at: string;
    template_key: Patient["template_key"];
    note_citations: Patient["note_citations"];
}

function isVersion(value: unknown): value is Version {
    return !!value && typeof value === "object" &&
        "revision_id" in value && Number.isSafeInteger(value.revision_id) &&
        "saved_at" in value && typeof value.saved_at === "string" &&
        "template_key" in value && (value.template_key === null || typeof value.template_key === "string") &&
        "raw_transcription" in value && (value.raw_transcription === null || typeof value.raw_transcription === "string") &&
        "template_data" in value && !!value.template_data && typeof value.template_data === "object" &&
        Object.values(value.template_data).every(item => typeof item === "string") &&
        "note_citations" in value && (value.note_citations === null ||
            typeof value.note_citations === "object" && "fields" in value.note_citations &&
            "resolved" in value.note_citations && Array.isArray(value.note_citations.resolved));
}

interface Props {
    patient: Patient;
    onRestore: (patient: Patient) => void;
}

/** Load history on demand. Restoring stages a new edit for the usual Save action. */
export function RevisionHistory({ patient, onRestore }: Props) {
    const [versions, setVersions] = useState<Version[]>([]);
    const [selected, setSelected] = useState<Version>();
    const [error, setError] = useState(false);
    const [loading, setLoading] = useState(false);

    async function load(): Promise<void> {
        setLoading(true);
        setError(false);
        try {
            const response = await universalFetch(await buildApiUrl(`/api/note/id/${patient.id}/revisions`));
            if (!response.ok) throw new Error("Revision lookup failed");
            const rows: unknown = await response.json();
            if (!Array.isArray(rows) || !rows.every(isVersion)) throw new Error("Invalid revisions");
            setVersions(rows);
        } catch {
            setError(true);
        } finally {
            setLoading(false);
        }
    }

    return <details onToggle={event => {
        setSelected(undefined);
        if (event.currentTarget.open) void load();
        else setVersions([]);
    }}>
        <summary style={{ cursor: "pointer" }}>Saved versions</summary>
        {error && <span role="alert">Could not load versions. Close and reopen to retry.</span>}
        {loading ? "Loading…" : versions.map(version =>
            <button type="button" key={version.revision_id}
                onClick={() => setSelected(version)}
                style={{ display: "block", textDecoration: "underline" }}>
                #{version.revision_id} · {version.saved_at} UTC
            </button>)}
        {selected && <>
            <RevisionDiff before={patient} after={selected} />
            <br />
            <button type="button" style={{ textDecoration: "underline" }} onClick={() => {
                onRestore({
                    ...patient, raw_transcription: selected.raw_transcription,
                    template_data: selected.template_data, template_key: selected.template_key,
                    note_citations: selected.note_citations, revision_origin: "restored",
                    restored_from: selected.revision_id,
                });
                setSelected(undefined);
            }}>Restore this version for review, then Save</button>
        </>}
    </details>;
}
