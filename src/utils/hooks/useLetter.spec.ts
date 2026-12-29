import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { letterApi } from "../api/letterApi";
import { useLetter } from "./useLetter";

vi.mock("../api/letterApi", () => ({ letterApi: { generateLetter: vi.fn(), saveLetter: vi.fn() } }));
vi.mock("./UseToastMessage", () => ({ useToastMessage: () => ({
    showSuccessToast: vi.fn(), showErrorToast: vi.fn(),
}) }));
const patient = { id: 12, name: "Fixture", gender: "", dob: "", template_key: "test",
    template_data: { text: "אין בקשה. No request." } };

it("requires review for new requests and preserves prior text on rejection", async () => {
    const modified = vi.fn();
    const { result } = renderHook(() => useLetter(modified));
    vi.mocked(letterApi.generateLetter).mockResolvedValue({ letter: "Please add B.", context: [] });
    await act(async () => result.current.generateLetter(patient, "short"));
    expect(result.current.finalCorrespondence).toBe("");
    expect(result.current.pendingProposal?.text).toBe("Please add B.");
    await act(async () => result.current.saveLetter(12));
    expect(letterApi.saveLetter).not.toHaveBeenCalled();
    act(() => result.current.acceptProposal());
    expect(result.current.finalCorrespondence).toBe("Please add B.");
    vi.mocked(letterApi.generateLetter).mockResolvedValue({ letter: "לא להוסיף.", context: [] });
    await act(async () => result.current.refineLetter({ patient, refinementInput: "short" }));
    act(() => result.current.discardProposal());
    expect(result.current.finalCorrespondence).toBe("Please add B.");
    expect(result.current.letterContext).toEqual([]);
});

it("ignores results arriving after reset", async () => {
    const { result } = renderHook(() => useLetter(vi.fn()));
    let resolve: (value: { letter: string; context: [] }) => void;
    vi.mocked(letterApi.generateLetter).mockReturnValue(new Promise(done => { resolve = done; }));
    await act(async () => {
        const pending = result.current.generateLetter(patient, "short");
        result.current.resetLetter();
        resolve({ letter: "stale", context: [] });
        await pending;
    });
    expect(result.current.finalCorrespondence).toBe("");
    expect(result.current.pendingProposal).toBeNull();
});
