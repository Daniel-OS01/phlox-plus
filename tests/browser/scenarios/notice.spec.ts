import { chromium, expect, test } from "@playwright/test";

import { openSeededApp } from "../helpers/routeState";

test("only explicit acceptance survives process restarts within a profile", async ({
    baseURL,
    browserName,
}, testInfo) => {
    test.skip(browserName !== "chromium", "Desktop WebView uses Chromium");
    for (const step of ["abandon", "accept", "restart", "restart", "fresh"]) {
        const profile = testInfo.outputPath(step === "fresh" ? "other" : "primary");
        const context = await chromium.launchPersistentContext(profile, {
            baseURL,
            executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
        });
        try {
            const page = context.pages()[0];
            await openSeededApp(page, "/", { disclaimer: true, waitFor: "textarea" });
            const notice = page.getByRole("heading", { name: "Important Notice" });
            if (step === "restart") {
                await expect(notice).toBeHidden();
                await expect(page.locator("textarea").first()).toBeEditable();
                continue;
            }
            await expect(notice).toBeVisible();
            const proceed = page.getByRole("button", { name: "Continue", exact: true });
            await expect(proceed).toBeDisabled();
            await page.getByText(/^I understand AI/).click();
            if (step === "accept") {
                await proceed.click();
                await expect(notice).toBeHidden();
            }
        } finally {
            await context.close();
        }
    }
});
