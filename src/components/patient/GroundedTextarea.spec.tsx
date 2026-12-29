import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, cleanup, fireEvent, act } from "@testing-library/react";
import GroundedTextarea, {
    resolveParagraphDirection,
    type TextDirection,
} from "./GroundedTextarea";
import { renderWithProviders, emotionStylesFor } from "../../test/utils";
import { t } from "@/i18n";
import type { LineCitation } from "../../utils/patient/types";

const RAW = "S1: tired all month\nS2: lets check bloods\nS1: no chest pain";

const supported: LineCitation = {
    line_index: 0,
    text: "• Fatigue",
    sources: [0],
    contradicts: [],
    verdict: "supported",
};
const conflict: LineCitation = {
    line_index: 1,
    text: "• No chest pain",
    sources: [],
    contradicts: [2],
    verdict: "conflict",
};
const unverified: LineCitation = {
    line_index: 2,
    text: "• Weight loss",
    sources: [],
    contradicts: [],
    verdict: "unverified",
};

function renderGrounded(props = {}) {
    return renderWithProviders(
        <GroundedTextarea
            value={"• Fatigue\n• No chest pain\n• Weight loss"}
            onChange={vi.fn()}
            placeholder="x"
            className="cohesive-textarea"
            fieldKey="clinical_history"
            rawTranscription={RAW}
            {...props}
        />,
    );
}

afterEach(cleanup);

describe("GroundedTextarea", () => {
    it("renders a plain textarea with no overlay when citations are absent", () => {
        renderGrounded();
        expect(document.querySelector("textarea")).toBeInTheDocument();
        expect(document.querySelector("[data-line]")).toBeNull();
        expect(document.querySelector(".citation-badge")).toBeNull();
    });

    it("renders one verdict dot per matched citation line", () => {
        renderGrounded({ citations: [supported, conflict, unverified] });
        const badges = screen.getAllByRole("button");
        expect(badges).toHaveLength(3);
        expect(badges.map((b) => b.getAttribute("data-verdict"))).toEqual([
            "supported",
            "conflict",
            "unverified",
        ]);
        expect(document.querySelectorAll("[data-verdict-dot]")).toHaveLength(3);
        // The count moved out of the badge into the label, tooltip, and popover.
        expect(badges[0].getAttribute("aria-label")).toBe(
            t("patient.citationSupportedLabel", { count: 1 }),
        );
    });

    it("suppresses badges whose snapshot no longer matches the text", () => {
        renderGrounded({
            value: "• Fatigue (edited)\n• No chest pain\n• Weight loss",
            citations: [supported, conflict, unverified],
        });
        expect(screen.getAllByRole("button")).toHaveLength(2);
    });
    it("suppresses dismissed flags via the resolved set", () => {
        renderGrounded({
            citations: [supported, conflict, unverified],
            resolved: ["clinical_history::1", "clinical_history::2"],
        });
        expect(screen.getAllByRole("button")).toHaveLength(1);
    });

    it("popover lists utterances from the transcript and Keep dismisses", async () => {
        const onDismiss = vi.fn();
        const onCiteLine = vi.fn();
        renderGrounded({ citations: [conflict], onDismiss, onCiteLine });

        const badge = screen.getByRole("button");
        expect(badge.getAttribute("aria-label")).toBe(t("patient.citationConflict"));

        // Chakra v3 Popover opens on click; content is lazily rendered.
        fireEvent.click(badge);
        const quote = await screen.findByText(t("patient.citationContradictsLine"));
        expect(quote).toBeInTheDocument();
        expect(screen.getByText("no chest pain")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: t("patient.citationKeep") }));
        expect(onDismiss).toHaveBeenCalledWith("clinical_history", 1);
    });

    it("lists the supporting utterance in the supported popover without a dismiss action", async () => {
        const onCiteLine = vi.fn();
        renderGrounded({ citations: [supported], onCiteLine });

        fireEvent.click(screen.getByRole("button"));
        expect(
            await screen.findByText(
                t("patient.citationSupportedLabel", { count: 1 }),
            ),
        ).toBeInTheDocument();
        expect(screen.getByText("tired all month")).toBeInTheDocument();

        // Supported findings have nothing to dismiss, but the row can cite.
        fireEvent.click(screen.getByText("tired all month"));
        expect(onCiteLine).toHaveBeenCalledWith(0);
        expect(
            screen.queryByRole("button", { name: t("patient.citationKeep") as string }),
        ).toBeNull();
    });
});

describe("GroundedTextarea overlay geometry", () => {
    it("keeps the root flush, with no gutter or mirror, while inactive", () => {
        const { container } = renderGrounded();
        const root = container.querySelector("textarea")!.parentElement!;
        const styles = emotionStylesFor(root);
        expect(styles).toContain("position: relative");
        expect(styles).not.toContain("padding-right");
        expect(container.querySelector("div[aria-hidden='true']")).toBeNull();
    });

    it("reserves a 28px badge gutter on the root while the overlay is active", () => {
        const { container } = renderGrounded({ citations: [supported] });
        const root = container.querySelector("textarea")!.parentElement!;
        expect(emotionStylesFor(root)).toContain("padding-right: 28px");
    });

    it("renders the measurement mirror hidden, aria-hidden, and offset by the gutter", () => {
        const { container } = renderGrounded({ citations: [supported] });
        const mirror = container.querySelector(
            "div[aria-hidden='true']",
        ) as HTMLElement;
        expect(mirror).toBeInTheDocument();
        expect(mirror).toHaveAttribute("aria-hidden", "true");
        expect(mirror.style.right).toBe("28px");
        expect(mirror.style.visibility).toBe("hidden");
        expect(mirror.style.pointerEvents).toBe("none");
        expect(mirror.style.position).toBe("absolute");
    });

    it("mirrors every value line with data-line and data-line-end markers", () => {
        const { container } = renderGrounded({
            citations: [supported, conflict, unverified],
        });
        expect(container.querySelectorAll("[data-line]")).toHaveLength(3);
        expect(container.querySelectorAll("[data-line-end]")).toHaveLength(3);
        [0, 1, 2].forEach((index) => {
            const line = container.querySelector(`[data-line='${index}']`);
            // The zero-size end marker sits at the tail of its own line span.
            expect(line?.querySelector(`[data-line-end='${index}']`)).not.toBeNull();
            expect(line?.childElementCount).toBe(1);
        });
    });
});

describe("GroundedTextarea verdict dot shapes", () => {
    // Folio verdict palette: success fill, warning hollow ring, danger halo.
    it("draws supported verdicts filled without a border", () => {
        renderGrounded({ citations: [supported] });
        const dot = document.querySelector(
            "[data-verdict-dot='supported']",
        ) as HTMLElement;
        expect(dot.style.backgroundColor).toBe(
            "var(--chakra-colors-folio-success)",
        );
        expect(dot.style.borderStyle).toBe("none");
        expect(dot.style.width).toBe("6px");
        expect(dot.style.height).toBe("6px");
    });

    it("draws unverified verdicts as hollow rings", () => {
        renderGrounded({ citations: [unverified] });
        const dot = document.querySelector(
            "[data-verdict-dot='unverified']",
        ) as HTMLElement;
        expect(dot.style.backgroundColor).toBe("transparent");
        expect(dot.style.border).toBe(
            "1.5px solid var(--chakra-colors-folio-warning)",
        );
    });

    it("fills conflict verdicts and tags their badge with the conflict class", () => {
        renderGrounded({ citations: [conflict] });
        const dot = document.querySelector(
            "[data-verdict-dot='conflict']",
        ) as HTMLElement;
        expect(dot.style.backgroundColor).toBe(
            "var(--chakra-colors-folio-danger)",
        );
        expect(dot.style.borderStyle).toBe("none");
        expect(document.querySelector(".citation-badge")).toHaveClass(
            "citation-badge--conflict",
        );
    });
});

describe("GroundedTextarea bidi direction and inline-end geometry", () => {
    const MIXED_VALUE = [
        "• Fatigue",
        "• כותרת",
        "• שורה שנייה עם ABC",
        "• ABC טקסט",
        "123/45",
    ].join("\n");

    const hebrewSupported: LineCitation = {
        line_index: 1,
        text: "• כותרת",
        sources: [0],
        contradicts: [],
        verdict: "supported",
    };

    const mixedHebrewEndingEnglish: LineCitation = {
        line_index: 2,
        text: "• שורה שנייה עם ABC",
        sources: [0],
        contradicts: [],
        verdict: "unverified",
    };

    const mockGeometry = (
        root: HTMLElement,
        clientWidth: number,
        markers: Record<number, { top: number; left: number }>,
    ) => {
        Object.defineProperty(root, "clientWidth", {
            configurable: true,
            value: clientWidth,
        });
        Object.entries(markers).forEach(([index, pos]) => {
            const marker = root.querySelector(
                `[data-line-end='${index}']`,
            ) as HTMLElement | null;
            if (!marker) return;
            Object.defineProperty(marker, "offsetTop", {
                configurable: true,
                value: pos.top,
            });
            Object.defineProperty(marker, "offsetLeft", {
                configurable: true,
                value: pos.left,
            });
        });
    };

    it("resolves per-paragraph direction for mixed Hebrew/English and explicit overrides", () => {
        expect(resolveParagraphDirection("• Fatigue", "auto")).toBe("ltr");
        expect(resolveParagraphDirection("• כותרת", "auto")).toBe("rtl");
        expect(resolveParagraphDirection("• שורה שנייה עם ABC", "auto")).toBe("rtl");
        expect(resolveParagraphDirection("• ABC טקסט", "auto")).toBe("ltr");
        expect(resolveParagraphDirection("123/45", "auto")).toBe("ltr");
        expect(resolveParagraphDirection("", "auto")).toBe("ltr");
        expect(resolveParagraphDirection("• Fatigue", "rtl")).toBe("rtl");
        expect(resolveParagraphDirection("• כותרת", "ltr")).toBe("ltr");
    });

    it("defaults to dir='auto' with plaintext bidi and per-paragraph mirror directions", () => {
        const { container } = renderGrounded({
            value: MIXED_VALUE,
            citations: [supported, hebrewSupported, mixedHebrewEndingEnglish],
        });
        const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
        expect(textarea).toHaveAttribute("dir", "auto");
        expect(textarea.style.unicodeBidi).toBe("plaintext");

        const mirror = container.querySelector(
            "div[aria-hidden='true']",
        ) as HTMLElement;
        expect(mirror).toHaveAttribute("dir", "auto");
        expect(mirror.style.unicodeBidi).toBe("plaintext");
        expect(mirror.style.left).toBe("28px");
        expect(mirror.style.right).toBe("28px");

        const root = textarea.parentElement!;
        const rootStyles = emotionStylesFor(root);
        expect(rootStyles).toContain("padding-left: 28px");
        expect(rootStyles).toContain("padding-right: 28px");

        const lineDirs = Array.from(container.querySelectorAll("[data-line]")).map(
            (el) => el.getAttribute("dir"),
        );
        expect(lineDirs).toEqual(["ltr", "rtl", "rtl", "ltr", "ltr"]);

        container.querySelectorAll<HTMLElement>("[data-line-end]").forEach((m) => {
            expect(m.style.unicodeBidi).toBe("isolate");
        });
    });

    it("reserves only the left gutter for pure RTL text in auto mode", () => {
        const { container } = renderGrounded({
            value: "• כותרת\n• שורה שנייה עם ABC",
            citations: [hebrewSupported],
        });
        const root = container.querySelector("textarea")!.parentElement!;
        const rootStyles = emotionStylesFor(root);
        expect(rootStyles).toContain("padding-left: 28px");
        expect(rootStyles).not.toContain("padding-right");

        const mirror = container.querySelector(
            "div[aria-hidden='true']",
        ) as HTMLElement;
        expect(mirror.style.left).toBe("28px");
        expect(mirror.style.right).toBe("0px");
    });

    it("supports explicit rtl and ltr overrides on textarea, mirror, and gutters", () => {
        const { container, rerender } = renderGrounded({
            value: "• Fatigue",
            citations: [supported],
            direction: "rtl" as TextDirection,
        });
        const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
        const root = textarea.parentElement!;
        const mirror = container.querySelector(
            "div[aria-hidden='true']",
        ) as HTMLElement;

        expect(textarea).toHaveAttribute("dir", "rtl");
        expect(textarea.style.unicodeBidi).toBe("");
        expect(mirror).toHaveAttribute("dir", "rtl");
        expect(mirror.style.left).toBe("28px");
        expect(mirror.style.right).toBe("0px");
        expect(emotionStylesFor(root)).toContain("padding-left: 28px");
        expect(emotionStylesFor(root)).not.toContain("padding-right");
        expect(container.querySelector("[data-line='0']")).toHaveAttribute(
            "dir",
            "rtl",
        );

        rerender(
            <GroundedTextarea
                value="• כותרת"
                onChange={vi.fn()}
                placeholder="x"
                className="cohesive-textarea"
                fieldKey="clinical_history"
                rawTranscription={RAW}
                citations={[hebrewSupported]}
                direction="ltr"
            />,
        );
        expect(textarea).toHaveAttribute("dir", "ltr");
        expect(textarea.style.unicodeBidi).toBe("");
        expect(mirror).toHaveAttribute("dir", "ltr");
        expect(mirror.style.left).toBe("0px");
        expect(mirror.style.right).toBe("28px");
        expect(emotionStylesFor(root)).toContain("padding-right: 28px");
        expect(emotionStylesFor(root)).not.toContain("padding-left");
        expect(container.querySelector("[data-line='0']")).toHaveAttribute(
            "dir",
            "ltr",
        );
    });

    it("anchors citation badges to inline-end on short, wrapped, and full-width RTL and mixed lines", () => {
        const callbacks: ResizeObserverCallback[] = [];
        const OriginalResizeObserver = globalThis.ResizeObserver;
        globalThis.ResizeObserver = class {
            constructor(cb: ResizeObserverCallback) {
                callbacks.push(cb);
            }
            observe() {}
            unobserve() {}
            disconnect() {}
        } as unknown as typeof ResizeObserver;

        try {
            const { container } = renderGrounded({
                value: "• Fatigue\n• כותרת\n• שורה שנייה עם ABC",
                citations: [supported, hebrewSupported, mixedHebrewEndingEnglish],
            });
            const root = container.querySelector("textarea")!.parentElement!;
            // Mixed doc has 28px left and 28px right gutters; mirror width = 344px.
            mockGeometry(root, 400, {
                // Line 0 (LTR, wrapped onto row 2): ends at mirrorX = 120, top = 24
                0: { top: 24, left: 120 },
                // Line 1 (RTL, wrapped onto row 2): ends at mirrorX = 180, top = 72
                1: { top: 72, left: 180 },
                // Line 2 (RTL, full-width): reaches mirror left edge (mirrorX = 0), top = 120
                2: { top: 120, left: 0 },
            });

            act(() => {
                callbacks.forEach((cb) => cb([], {} as ResizeObserver));
            });

            const badges = Array.from(
                container.querySelectorAll<HTMLElement>(".citation-badge"),
            );
            expect(badges).toHaveLength(3);

            // LTR badge: leftGutter(28) + 120 + gap(6) = 154px
            expect(emotionStylesFor(badges[0])).toContain("top: 24px");
            expect(emotionStylesFor(badges[0])).toContain("left: 154px");

            // RTL wrapped badge: leftGutter(28) + 180 - gap(6) - size(16) = 186px
            expect(emotionStylesFor(badges[1])).toContain("top: 72px");
            expect(emotionStylesFor(badges[1])).toContain("left: 186px");

            // RTL full-width badge: leftGutter(28) + 0 - gap(6) - size(16) = 6px (inside left gutter)
            expect(emotionStylesFor(badges[2])).toContain("top: 120px");
            expect(emotionStylesFor(badges[2])).toContain("left: 6px");
        } finally {
            globalThis.ResizeObserver = OriginalResizeObserver;
        }
    });

    it("preserves plain text and character offsets without injecting bidi control chars", () => {
        const onChange = vi.fn();
        const value = "• Fatigue\n• שורה שנייה עם ABC";
        const { container } = renderGrounded({
            value,
            onChange,
            citations: [supported, mixedHebrewEndingEnglish],
        });
        const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
        expect(textarea.value).toBe(value);
        expect(textarea.value.length).toBe(value.length);
        expect(textarea.value).not.toMatch(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/);

        // Mirror text for each line matches plain line verbatim (no injected chars).
        expect(container.querySelector("[data-line='0']")?.textContent).toBe("• Fatigue");
        expect(container.querySelector("[data-line='1']")?.textContent).toBe(
            "• שורה שנייה עם ABC",
        );

        const nextValue = "• Fatigue\n• שורה שנייה עם ABC (עודכן)";
        fireEvent.change(textarea, { target: { value: nextValue } });
        expect(onChange).toHaveBeenCalledTimes(1);
    });
});
