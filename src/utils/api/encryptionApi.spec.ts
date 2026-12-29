import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";

import { encryptionApi } from "./encryptionApi";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

it("propagates an IPC failure instead of inventing a new profile", async () => {
    const failure = new Error("status unavailable");
    vi.mocked(invoke).mockRejectedValueOnce(failure);
    await expect(encryptionApi.getStatus()).rejects.toBe(failure);
});
