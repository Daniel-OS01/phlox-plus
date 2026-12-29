import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useTranscriptionApply } from "./useTranscriptionApply";

it("leaves existing source and fields untouched until replacement is accepted", () => {
    const setPatient = vi.fn();
    const patient = { raw_transcription: "Original", template_data: { title: "Existing" } };
    const { result } = renderHook(() => useTranscriptionApply({
        patient, setPatient, hasTranscriptionOccurred: false, captureTranscription: vi.fn(),
        setIsSummaryModified: vi.fn(), setLoading: vi.fn(), setIsSummaryCollapsed: vi.fn(),
        summaryRef: { current: null },
    }));
    act(() => result.current.handleTranscriptionComplete({ rawTranscription: "Different" }));
    expect(result.current.replacementPending).toBe(true);
    act(() => result.current.cancelReplacement());
    expect(setPatient).not.toHaveBeenCalled();
    act(() => result.current.handleTranscriptionComplete({ fields: { title: "Updated" } }));
    expect(setPatient).not.toHaveBeenCalled();
    act(() => result.current.confirmReplacement());
    expect(setPatient.mock.calls[0][0](patient)).toEqual({
        ...patient, template_data: { title: "Updated" },
    });
});
