import { invoke } from "@tauri-apps/api/core";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProviders } from "../../test/utils";
import EncryptionSetup from "./EncryptionSetup";
import EncryptionUnlock from "./EncryptionUnlock";

const resetApiConfigMock = vi.hoisted(() => vi.fn());
const toasterCreateMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

vi.mock("../../utils/helpers/apiConfig", () => ({
    resetApiConfig: resetApiConfigMock,
    isTauri: () => false,
}));

vi.mock("../../utils/helpers/platform", () => ({
    isMacOS: () => false,
}));

vi.mock("@/components/ui/toaster", () => ({
    toaster: {
        create: toasterCreateMock,
    },
}));

describe.each([
    ["setup", EncryptionSetup, /continue/i],
    ["unlock", EncryptionUnlock, /^unlock$/i],
])("%s server startup", (_, Form, label) => {
    beforeEach(() => {
        vi.clearAllMocks();
        invoke.mockResolvedValue("synthetic");
    });

    afterEach(cleanup);

    const prepare = (onComplete) => {
        renderWithProviders(<Form onComplete={onComplete} />);
        for (const input of document.querySelectorAll("input[type=password]")) {
            fireEvent.change(input, { target: { value: "Synthetic-Example-99!" } });
        }
        return screen.getByRole("button", { name: label });
    };

    it.each(["start_server_command", "send_passphrase_command"])(
        "stops on %s failure and permits retry",
        async (command) => {
            invoke.mockImplementation(async (name) => {
                if (name === command) throw new Error("server unavailable");
                return "synthetic";
            });
            const complete = vi.fn();
            const button = prepare(complete);
            fireEvent.click(button);
            await waitFor(() => expect(toasterCreateMock).toHaveBeenCalledWith(
                expect.objectContaining({ type: "error" }),
            ));
            expect(complete).not.toHaveBeenCalled();
            expect(toasterCreateMock).not.toHaveBeenCalledWith(
                expect.objectContaining({ type: "success" }),
            );
            expect(button).toBeEnabled();
            invoke.mockResolvedValue("synthetic");
            fireEvent.click(button);
            await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
            expect(resetApiConfigMock).toHaveBeenCalledTimes(1);
        },
    );

    it("allows manual work when optional inference services fail", async () => {
        invoke.mockImplementation(async (name) => {
            if (name.endsWith("_service")) throw new Error("not installed");
            return "synthetic";
        });
        const complete = vi.fn();
        fireEvent.click(prepare(complete));
        await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    });
});
