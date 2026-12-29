import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { universalFetch } from "../helpers/apiHelpers";
import { useChat } from "./useChat";

vi.mock("../helpers/apiHelpers", () => ({ universalFetch: vi.fn() }));
vi.mock("../helpers/apiConfig", () => ({ buildApiUrl: (url) => url }));
afterEach(() => vi.resetAllMocks());

it("sends a source-only open note without a loaded template and reports an offline denial", async () => {
    vi.mocked(universalFetch).mockResolvedValue({ ok: false, status: 403 });
    const { result } = renderHook(() => useChat());
    await act(async () => result.current.sendMessage("Review", { template_data: {} }, null, "טיוטה"));
    expect(universalFetch).toHaveBeenCalledTimes(1);
    const [url, options] = universalFetch.mock.calls[0];
    expect(url).toBe("/api/chat");
    expect(JSON.parse(options.body)).toMatchObject({
        mode: "patient", raw_transcription: "טיוטה", patient_context: { name: "", ur_number: "", dob: "" },
    });
    expect(result.current.messages.at(-1).content).toContain("403");
    expect(result.current.messages.some(m => m.loading)).toBe(false);
});

it("reports a blank note without sending a request", async () => {
    const { result } = renderHook(() => useChat());
    await act(async () => result.current.sendMessage("Review", { template_data: {} }, null, " "));
    expect(universalFetch).not.toHaveBeenCalled();
    expect(result.current.messages.at(-1).content).toContain("open note");
});

it("aborts the active stream when switching notes", async () => {
    let resolve;
    vi.mocked(universalFetch).mockImplementation(() => new Promise(done => { resolve = done; }));
    const { result } = renderHook(() => useChat());
    let pending;
    await act(async () => { pending = result.current.sendMessage("Review", { template_data: { a: "A" } }, { fields: [] }); });
    act(() => result.current.clearChat());
    expect(universalFetch.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => { resolve({ ok: false, status: 403 }); await pending; });
    expect(result.current.messages).toEqual([]);
});

it("omits note content and source in dashboard requests", async () => {
    vi.mocked(universalFetch).mockResolvedValue({ ok: false, status: 403 });
    const { result } = renderHook(() => useChat({ mode: "rag" }));
    await act(async () => result.current.sendMessage(
        "Review", { template_data: { a: "field-marker" } }, null, "source-marker",
    ));
    const [, options] = universalFetch.mock.calls[0];
    expect(JSON.parse(options.body)).toMatchObject({
        mode: "rag", patient_context: null, raw_transcription: null,
    });
    expect(options.body).not.toMatch(/field-marker|source-marker/);
});
