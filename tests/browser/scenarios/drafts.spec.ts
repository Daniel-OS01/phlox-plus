import { expect, test } from "@playwright/test";

import { openSeededApp } from "../helpers/routeState";

test("draft failure, retry and recovery before Apply", async ({ page }) => {
    await openSeededApp(page, "/", { waitFor: "textarea" });
    let saved: Record<string, unknown> | null = null;
    let fail = true;
    await page.route("**/api/note/draft/*", route => {
        const action = route.request().url().split("/").pop();
        if (action === "write") {
            if (fail) return route.fulfill({ status: 503, json: {} });
            saved = { ...route.request().postDataJSON(), saved_at: "2026-01-01T00:00:00Z", version: "v1" };
        }
        return route.fulfill({ json: saved });
    });
    const start = async () => {
        await page.getByRole("button", { name: "New Note", exact: true }).click();
        await page.getByRole("button", { name: /Start with text/ }).click();
    };
    await start();
    await page.getByRole("button", { name: "Add source text" }).click();
    const text = "synthetic-draft-8181";
    await page.getByLabel("Manual encounter source text").fill(text);
    await expect(page.getByText(/Changes may be unsaved/)).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByText(/Draft saved/)).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(text);
    await page.goto("/");
    await start();
    await page.getByRole("button", { name: "Recover draft" }).click();
    await expect(page.getByRole("region", { name: "Encounter source text" }).getByText(text, { exact: true })).toBeVisible();
});
