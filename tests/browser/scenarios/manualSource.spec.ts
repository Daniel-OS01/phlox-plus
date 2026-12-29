import { expect, test } from "@playwright/test";

import { openSeededApp } from "../helpers/routeState";

test("start a manual encounter without a recording or generation", async ({ page }) => {
    await openSeededApp(page, "/", { waitFor: "textarea" });
    await page.getByRole("button", { name: "New Note", exact: true }).click();
    await page.getByRole("button", { name: /Start with text/ }).click();
    await page.getByRole("button", { name: "Add source text" }).click();
    const text = "שלום 12.\nSecond line!";
    await page.getByLabel("Manual encounter source text").fill(text);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    const request = page.waitForRequest("**/api/note/save");
    await page.locator(".note-footer").getByRole("button", { name: "Save", exact: true }).click();
    expect((await request).postDataJSON()).toMatchObject({
        save_mode: "manual",
        patientData: { raw_transcription: text, template_data: {} },
    });
});
