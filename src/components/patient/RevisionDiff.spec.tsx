import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import * as lineDiffModule from "../../utils/lineDiff";
import {
    RevisionDiff,
    MAX_DIFF_CHARS,
    MAX_DIFF_LINES,
    type RevisionSnapshot,
} from "./RevisionDiff";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

const makeSnapshot = (
    overrides: Partial<RevisionSnapshot> = {},
): RevisionSnapshot => ({
    raw_transcription: null,
    template_data: {},
    ...overrides,
});

describe("RevisionDiff", () => {
    it("is safely embeddable inside a paragraph using only span and br elements", () => {
        const errorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});

        const { container } = render(
            <p>
                <RevisionDiff
                    before={makeSnapshot({
                        raw_transcription: "Old source line",
                        template_data: {
                            assessment: "Stable",
                            plan: "1. Draft A",
                        },
                    })}
                    after={makeSnapshot({
                        raw_transcription: "New source line",
                        template_data: {
                            assessment: "Stable",
                            plan: "1. Draft B",
                        },
                    })}
                />
            </p>,
        );

        const paragraph = container.querySelector("p");
        expect(paragraph).not.toBeNull();
        const descendants = Array.from(paragraph!.querySelectorAll("*"));
        expect(descendants.length).toBeGreaterThan(0);
        for (const el of descendants) {
            expect(["SPAN", "BR"]).toContain(el.tagName);
        }
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it("renders +/- line changes for source and only changed template fields", () => {
        render(
            <RevisionDiff
                before={makeSnapshot({
                    raw_transcription: "Line 1\nOld transcript line",
                    template_data: {
                        history: "Unchanged history",
                        plan: "• Bloods\n• Draft A",
                        removed_field: "Old note",
                    },
                })}
                after={makeSnapshot({
                    raw_transcription: "Line 1\nNew transcript line",
                    template_data: {
                        history: "Unchanged history",
                        plan: "• Bloods\n• Draft B\n• Review",
                        added_field: "New note",
                    },
                })}
            />,
        );

        const root = screen.getByRole("group", { name: "Revision changes" });
        expect(root).toBeInTheDocument();

        const sourceGroup = screen.getByRole("group", { name: "Source" });
        expect(sourceGroup.textContent).toContain("- Old transcript line");
        expect(sourceGroup.textContent).toContain("+ New transcript line");
        expect(sourceGroup.textContent).not.toContain("Line 1");

        expect(
            screen.queryByRole("group", { name: "history" }),
        ).not.toBeInTheDocument();

        const planGroup = screen.getByRole("group", { name: "plan" });
        const planLines = Array.from(
            planGroup.querySelectorAll("[data-diff-type]"),
        ).map((el) => ({
            type: el.getAttribute("data-diff-type"),
            text: el.textContent,
        }));
        expect(planLines).toEqual([
            { type: "remove", text: "- • Draft A" },
            { type: "add", text: "+ • Draft B" },
            { type: "add", text: "+ • Review" },
        ]);

        const removedFieldGroup = screen.getByRole("group", {
            name: "removed_field",
        });
        expect(removedFieldGroup.textContent).toContain("- Old note");

        const addedFieldGroup = screen.getByRole("group", {
            name: "added_field",
        });
        expect(addedFieldGroup.textContent).toContain("+ New note");
    });

    it("renders a readable empty state when there are no differences", () => {
        render(
            <RevisionDiff
                before={makeSnapshot({
                    raw_transcription: null,
                    template_data: { plan: "Follow up" },
                })}
                after={makeSnapshot({
                    raw_transcription: "",
                    template_data: { plan: "Follow up" },
                })}
            />,
        );

        const root = screen.getByRole("group", { name: "Revision changes" });
        expect(root).toHaveTextContent("No changes.");
    });

    it("sets dir='auto' for bidirectional text including RTL content", () => {
        render(
            <RevisionDiff
                before={makeSnapshot({
                    raw_transcription: "שלום עולם",
                    template_data: {
                        notes: "مرحبا بالعالم",
                    },
                })}
                after={makeSnapshot({
                    raw_transcription: "שלום מעודכן",
                    template_data: {
                        notes: "مرحبا بالعالم الجديد",
                    },
                })}
            />,
        );

        const root = screen.getByRole("group", { name: "Revision changes" });
        expect(root).toHaveAttribute("dir", "auto");

        const diffLines = root.querySelectorAll("[data-diff-type]");
        expect(diffLines).toHaveLength(4);
        for (const line of diffLines) {
            expect(line).toHaveAttribute("dir", "auto");
        }
        expect(root.textContent).toContain("- שלום עולם");
        expect(root.textContent).toContain("+ שלום מעודכן");
        expect(root.textContent).toContain("- مرحبا بالعالم");
        expect(root.textContent).toContain("+ مرحبا بالعالم الجديد");
    });

    it("falls back safely without calling lineDiff when quadratic matrix threshold is exceeded", () => {
        const diffSpy = vi.spyOn(lineDiffModule, "lineDiff");

        const largeBefore = Array.from(
            { length: 250 },
            (_, i) => `before line ${i}`,
        ).join("\n");
        const largeAfter = Array.from(
            { length: 250 },
            (_, i) => `after line ${i}`,
        ).join("\n");

        render(
            <p>
                <RevisionDiff
                    before={makeSnapshot({
                        raw_transcription: largeBefore,
                        template_data: { plan: "Old plan" },
                    })}
                    after={makeSnapshot({
                        raw_transcription: largeAfter,
                        template_data: { plan: "New plan" },
                    })}
                />
            </p>,
        );

        // lineDiff should only be called for the small 'plan' field, never for the 250x250 source.
        expect(diffSpy).toHaveBeenCalledTimes(1);
        expect(diffSpy).toHaveBeenCalledWith("Old plan", "New plan");

        const sourceGroup = screen.getByRole("group", { name: "Source" });
        const fallback = sourceGroup.querySelector("[data-diff-fallback='true']");
        expect(fallback).not.toBeNull();
        expect(fallback?.textContent).toContain(
            "Too large for line-by-line diff (250 lines before, 250 lines after).",
        );

        const planGroup = screen.getByRole("group", { name: "plan" });
        expect(planGroup.textContent).toContain("- Old plan");
        expect(planGroup.textContent).toContain("+ New plan");
    });

    it("falls back safely when line count or character count exceeds limits", () => {
        const diffSpy = vi.spyOn(lineDiffModule, "lineDiff");

        const manyLines = Array.from(
            { length: MAX_DIFF_LINES + 10 },
            (_, i) => `line ${i}`,
        ).join("\n");
        const hugeSingleLine = "x".repeat(MAX_DIFF_CHARS + 1);

        render(
            <RevisionDiff
                before={makeSnapshot({
                    raw_transcription: "",
                    template_data: { huge: "short" },
                })}
                after={makeSnapshot({
                    raw_transcription: manyLines,
                    template_data: { huge: hugeSingleLine },
                })}
            />,
        );

        expect(diffSpy).not.toHaveBeenCalled();

        const sourceGroup = screen.getByRole("group", { name: "Source" });
        expect(sourceGroup.textContent).toContain(
            `Too large for line-by-line diff (0 lines before, ${MAX_DIFF_LINES + 10} lines after).`,
        );

        const hugeGroup = screen.getByRole("group", { name: "huge" });
        expect(hugeGroup.textContent).toContain(
            "Too large for line-by-line diff (1 line before, 1 line after).",
        );
    });
});
