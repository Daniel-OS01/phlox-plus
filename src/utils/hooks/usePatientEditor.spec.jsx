import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { patientApi } from "../api/patientApi";
import { usePatientEditor } from "./usePatientEditor";

vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../templates/templateContext", () => ({
    useTemplateSelection: () => ({ currentTemplate: null }),
}));
vi.mock("../api/patientApi", () => ({
    patientApi: { savePatientData: vi.fn().mockResolvedValue({ id: 17 }) },
}));

it("saves manual source without demographics, generation, or template filtering", async () => {
    const source = "שלום 12.\nSecond paragraph!";
    const fields = { custom: "Original note" };
    const { result } = renderHook(() => usePatientEditor({
        name: "", ur_number: "", raw_transcription: source, template_data: fields,
        transcription_duration: null, process_duration: null,
    }));
    await act(async () => {
        await result.current.savePatientCore(vi.fn(), "2026-01-01", vi.fn());
    });
    expect(patientApi.savePatientData.mock.calls[0][0]).toEqual({
        save_mode: "manual",
        patientData: expect.objectContaining({
            raw_transcription: source, template_data: fields, ur_number: null,
        }),
    });
});
