import { Fragment, useMemo } from "react";
import type { CSSProperties } from "react";
import { lineDiff, type DiffLine } from "../../utils/lineDiff";
import type { Patient } from "../../utils/patient/types";

export type RevisionSnapshot = Pick<
    Patient,
    "raw_transcription" | "template_data"
>;

export interface RevisionDiffProps {
    before: RevisionSnapshot;
    after: RevisionSnapshot;
}

/**
 * Guards against quadratic O(n*m) memory/time in lineDiff's LCS matrix
 * and against flooding inline dialog paragraphs with huge DOM trees.
 */
export const MAX_DIFF_MATRIX_CELLS = 40_000;
export const MAX_DIFF_LINES = 500;
export const MAX_DIFF_CHARS = 100_000;

interface ChangedLineSection {
    key: string;
    label: string;
    kind: "lines";
    lines: DiffLine[];
}

interface FallbackSection {
    key: string;
    label: string;
    kind: "fallback";
    beforeLines: number;
    afterLines: number;
    beforeText: string;
    afterText: string;
}

type DiffSection = ChangedLineSection | FallbackSection;

const normalizeText = (value: string | null | undefined): string =>
    (value ?? "").replace(/\r\n?/g, "\n");

const countLines = (text: string): number => {
    if (text === "") return 0;
    let count = 1;
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) count++;
    }
    return count;
};

const isTooLargeForLineDiff = (
    beforeText: string,
    afterText: string,
    beforeLines: number,
    afterLines: number,
): boolean =>
    beforeText.length + afterText.length > MAX_DIFF_CHARS ||
    beforeLines > MAX_DIFF_LINES ||
    afterLines > MAX_DIFF_LINES ||
    beforeLines * afterLines > MAX_DIFF_MATRIX_CELLS;

const formatLineCount = (count: number): string =>
    count === 1 ? "1 line" : `${count} lines`;

const buildSection = (
    key: string,
    label: string,
    rawBefore: string | null | undefined,
    rawAfter: string | null | undefined,
): DiffSection | null => {
    const beforeText = normalizeText(rawBefore);
    const afterText = normalizeText(rawAfter);
    if (beforeText === afterText) return null;

    const beforeLines = countLines(beforeText);
    const afterLines = countLines(afterText);

    if (isTooLargeForLineDiff(beforeText, afterText, beforeLines, afterLines)) {
        return {
            key,
            label,
            kind: "fallback",
            beforeLines,
            afterLines,
            beforeText,
            afterText,
        };
    }

    const lines = lineDiff(beforeText, afterText).filter(
        (row) => row.type !== "same",
    );
    if (lines.length === 0) return null;

    return {
        key,
        label,
        kind: "lines",
        lines,
    };
};

const buildDiffSections = (
    before: RevisionSnapshot,
    after: RevisionSnapshot,
): DiffSection[] => {
    const sections: DiffSection[] = [];

    const sourceSection = buildSection(
        "__source__",
        "Source",
        before?.raw_transcription,
        after?.raw_transcription,
    );
    if (sourceSection) {
        sections.push(sourceSection);
    }

    const beforeFields = before?.template_data ?? {};
    const afterFields = after?.template_data ?? {};
    const fieldKeys = new Set<string>([
        ...Object.keys(beforeFields),
        ...Object.keys(afterFields),
    ]);

    for (const fieldKey of fieldKeys) {
        const fieldSection = buildSection(
            `field:${fieldKey}`,
            fieldKey,
            beforeFields[fieldKey],
            afterFields[fieldKey],
        );
        if (fieldSection) {
            sections.push(fieldSection);
        }
    }

    return sections;
};

const bidiIsolateStyle: CSSProperties = {
    unicodeBidi: "isolate",
};

const sectionHeaderStyle: CSSProperties = {
    fontWeight: 600,
    unicodeBidi: "isolate",
};

const fallbackStyle: CSSProperties = {
    fontStyle: "italic",
    unicodeBidi: "isolate",
};

const lineStyle: CSSProperties = {
    unicodeBidi: "isolate",
    whiteSpace: "pre-wrap",
};

/**
 * Renders a plain-text +/- line diff between two patient revision snapshots
 * (source transcription and changed template fields). Uses only <span> and <br>
 * so it can be embedded directly inside a <p> (e.g. ConfirmDialog body).
 */
export const RevisionDiff = ({ before, after }: RevisionDiffProps) => {
    const sections = useMemo(
        () => buildDiffSections(before, after),
        [before, after],
    );

    if (sections.length === 0) {
        return (
            <span
                role="group"
                aria-label="Revision changes"
                dir="auto"
                style={bidiIsolateStyle}
            >
                No changes.
            </span>
        );
    }

    return (
        <span
            role="group"
            aria-label="Revision changes"
            dir="auto"
            style={bidiIsolateStyle}
        >
            {sections.map((section, sectionIndex) => (
                <Fragment key={section.key}>
                    {sectionIndex > 0 && (
                        <>
                            <br />
                            <br />
                        </>
                    )}
                    <span
                        role="group"
                        aria-label={section.label}
                        dir="auto"
                        style={bidiIsolateStyle}
                    >
                        <span dir="auto" style={sectionHeaderStyle}>
                            {section.label}
                        </span>
                        <br />
                        {section.kind === "fallback" ? (
                            <span
                                dir="auto"
                                data-diff-fallback="true"
                                style={fallbackStyle}
                            >
                                {`Too large for line-by-line diff (${formatLineCount(section.beforeLines)} before, ${formatLineCount(section.afterLines)} after).`}
                                <br /><span dir="auto" style={lineStyle}>- {section.beforeText}</span>
                                <br /><span dir="auto" style={lineStyle}>+ {section.afterText}</span>
                            </span>
                        ) : (
                            section.lines.map((row, lineIndex) => (
                                <Fragment key={lineIndex}>
                                    {lineIndex > 0 && <br />}
                                    <span
                                        className={`agent-diff-line agent-diff-line--${row.type}`}
                                        data-diff-type={row.type}
                                        dir="auto"
                                        style={lineStyle}
                                    >
                                        {row.type === "add" ? "+ " : "- "}
                                        {row.text}
                                    </span>
                                </Fragment>
                            ))
                        )}
                    </span>
                </Fragment>
            ))}
        </span>
    );
};
