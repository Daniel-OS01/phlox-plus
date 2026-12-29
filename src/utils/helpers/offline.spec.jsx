import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { invokeMock, isTauriMock, getRequestTokenMock, pluginFetchMock } =
    vi.hoisted(() => ({
        invokeMock: vi.fn(),
        isTauriMock: vi.fn(),
        getRequestTokenMock: vi.fn(),
        pluginFetchMock: vi.fn(),
    }));

vi.mock("@tauri-apps/api/core", () => ({
    invoke: invokeMock,
}));

vi.mock("./apiConfig", () => ({
    isTauri: isTauriMock,
    getRequestToken: getRequestTokenMock,
}));

vi.mock("@tauri-apps/plugin-http", () => ({
    fetch: pluginFetchMock,
}));

import { universalFetch } from "./apiHelpers";

describe("universalFetch Tauri offline branch", () => {
    let globalFetchSpy;

    beforeEach(() => {
        vi.clearAllMocks();
        isTauriMock.mockReturnValue(true);
        getRequestTokenMock.mockResolvedValue("synthetic-token");
        pluginFetchMock.mockResolvedValue({ ok: true, status: 200 });
        globalFetchSpy = vi
            .spyOn(globalThis, "fetch")
            .mockRejectedValue(new Error("Unexpected global fetch"));
    });

    afterEach(() => {
        globalFetchSpy.mockRestore();
    });

    it("does not fetch when the managed child server is unavailable", async () => {
        invokeMock.mockRejectedValueOnce(
            new Error("Offline server unavailable"),
        );

        await expect(
            universalFetch("http://localhost:43210/api/health"),
        ).rejects.toThrow("Offline server unavailable");

        expect(invokeMock).toHaveBeenCalledWith("offline_server_port");
        expect(pluginFetchMock).not.toHaveBeenCalled();
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });

    it("does not fetch when offline_server_port returns a non-integer port", async () => {
        invokeMock.mockResolvedValueOnce("43210");

        await expect(
            universalFetch("http://localhost:43210/api/health"),
        ).rejects.toThrow("Offline mode requires the managed desktop server");

        expect(pluginFetchMock).not.toHaveBeenCalled();
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });

    it("does not fetch when the URL targets the wrong port", async () => {
        invokeMock.mockResolvedValueOnce(43210);

        await expect(
            universalFetch("http://localhost:5000/api/patients"),
        ).rejects.toThrow("Offline mode requires the managed desktop server");

        expect(pluginFetchMock).not.toHaveBeenCalled();
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });

    it.each([
        "http://user@localhost:43210/api/patients",
        "http://user:pass@localhost:43210/api/patients",
        "http://:pass@localhost:43210/api/patients",
    ])("does not fetch when URL contains credentials (%s)", async (url) => {
        invokeMock.mockResolvedValueOnce(43210);

        await expect(universalFetch(url)).rejects.toThrow(
            "Offline mode requires the managed desktop server",
        );

        expect(pluginFetchMock).not.toHaveBeenCalled();
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });

    it.each([
        "https://example.invalid/api/patients",
        "http://example.invalid:43210/api/patients",
        "https://localhost:43210/api/patients",
        "http://localhost:43210/not-api/patients",
    ])(
        "does not fetch for external origins or non-/api/ paths (%s)",
        async (url) => {
            invokeMock.mockResolvedValueOnce(43210);

            await expect(universalFetch(url)).rejects.toThrow(
                "Offline mode requires the managed desktop server",
            );

            expect(pluginFetchMock).not.toHaveBeenCalled();
            expect(globalFetchSpy).not.toHaveBeenCalled();
        },
    );

    it.each([null, ""])(
        "does not fetch when the request token is missing (%s)",
        async (missingToken) => {
            invokeMock.mockResolvedValueOnce(43210);
            getRequestTokenMock.mockResolvedValueOnce(missingToken);

            await expect(
                universalFetch("http://localhost:43210/api/patients"),
            ).rejects.toThrow("Offline mode requires the managed desktop server");

            expect(pluginFetchMock).not.toHaveBeenCalled();
            expect(globalFetchSpy).not.toHaveBeenCalled();
        },
    );

    it("rewrites localhost to 127.0.0.1 with redirects disabled and explicit noProxy for a numeric child port", async () => {
        invokeMock.mockResolvedValueOnce(43210);
        const mockResponse = { ok: true, status: 200 };
        pluginFetchMock.mockResolvedValueOnce(mockResponse);

        const res = await universalFetch(
            "http://localhost:43210/api/patients?limit=5",
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                maxRedirections: 5,
                proxy: { all: { url: "http://proxy.invalid:8080" } },
            },
        );

        expect(res).toBe(mockResponse);
        expect(invokeMock).toHaveBeenCalledWith("offline_server_port");
        expect(pluginFetchMock).toHaveBeenCalledTimes(1);
        expect(pluginFetchMock).toHaveBeenCalledWith(
            "http://127.0.0.1:43210/api/patients?limit=5",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer synthetic-token",
                },
                maxRedirections: 0,
                proxy: {
                    all: {
                        url: "http://127.0.0.1:1",
                        noProxy: "127.0.0.1",
                    },
                },
            },
        );
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });

    it("uses normal online plugin-http fetch when offline_server_port returns null", async () => {
        invokeMock.mockResolvedValueOnce(null);
        const mockResponse = { ok: true, status: 200 };
        pluginFetchMock.mockResolvedValueOnce(mockResponse);

        const url = "https://example.invalid/v1/status";
        const res = await universalFetch(url, {
            method: "GET",
            headers: { Accept: "application/json" },
        });

        expect(res).toBe(mockResponse);
        expect(invokeMock).toHaveBeenCalledWith("offline_server_port");
        expect(pluginFetchMock).toHaveBeenCalledTimes(1);
        expect(pluginFetchMock).toHaveBeenCalledWith(url, {
            method: "GET",
            headers: {
                Accept: "application/json",
                Authorization: "Bearer synthetic-token",
            },
        });
        expect(pluginFetchMock.mock.calls[0][1]).not.toHaveProperty(
            "maxRedirections",
        );
        expect(pluginFetchMock.mock.calls[0][1]).not.toHaveProperty("proxy");
        expect(globalFetchSpy).not.toHaveBeenCalled();
    });
});
