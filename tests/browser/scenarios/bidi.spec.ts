import { expect, test } from "@playwright/test";

import { seedCitations, seedPatient, seedTemplateData } from "../fixtures/seed";
import { openSeededApp } from "../helpers/routeState";

test("mixed paragraphs keep exact text, inline-end badges and a direction override", async ({ page }) => {
    const lines = ["כותרת 12. " + "מילה ".repeat(32) + "סוף!", "Second line 42."];
    const mixed = lines.join("\n");
    await openSeededApp(page, "/note/1", { waitFor: ".note-panel" });
    await page.route("**/api/note/id/1", route => route.fulfill({ json: {
        ...seedPatient,
        template_data: { ...seedTemplateData, clinical_history: mixed },
        note_citations: { ...seedCitations, fields: {
            clinical_history: lines.map((text, line_index) => ({
                ...seedCitations.fields.clinical_history[0], text, line_index,
            })),
        } },
    } }));
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
        });
    });
    await page.reload();
    const editor = page.locator(".note-panel textarea").filter({ hasText: "כותרת" });
    await expect(editor).toHaveValue(mixed);
    const direction = page.getByLabel("Note text direction");
    await expect(direction).toHaveValue("auto");
    await expect(editor).toHaveCSS("unicode-bidi", "plaintext");
    const badges = page.locator(".citation-badge");
    await expect(badges).toHaveCount(2);
    for (const [index, dir] of ["rtl", "ltr"].entries()) {
        const paragraph = page.locator(`[data-line="${index}"]`).first();
        await expect(paragraph).toHaveCSS("direction", dir);
        const marker = await paragraph.locator("[data-line-end]").boundingBox();
        const badge = await badges.nth(index).boundingBox();
        if (!marker || !badge) throw new Error("Missing citation geometry");
        expect(Math.abs(badge.y - marker.y)).toBeLessThan(12);
        if (dir === "rtl") expect(badge.x + badge.width).toBeLessThan(marker.x);
        else expect(badge.x).toBeGreaterThan(marker.x);
    }
    await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 9));
    expect(await editor.evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd))).toBe(mixed.slice(0, 9));
    await page.getByLabel("Copy note to clipboard").click();
    await expect(page.locator("body")).toHaveAttribute("data-copied", new RegExp(mixed));
    await direction.selectOption("ltr");
    await expect(editor).toHaveCSS("direction", "ltr");
    await direction.selectOption("rtl");
    await page.reload();
    await expect(editor).toHaveAttribute("dir", "rtl");
    await expect(editor).toHaveValue(mixed);
});
