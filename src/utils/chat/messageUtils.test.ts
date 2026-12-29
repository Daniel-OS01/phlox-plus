import { afterEach, describe, expect, it, vi } from "vitest";
import { validateInput, formatPatientContext } from "./messageUtils";

describe("validateInput", () => {
    it("accepts input with non-whitespace characters", () => {
        expect(validateInput("hello")).toBe(true);
        expect(validateInput("  spaced  ")).toBe(true);
    });

    it("rejects blank input", () => {
        expect(validateInput("")).toBe(false);
        expect(validateInput("   \n\t ")).toBe(false);
    });
});

describe("formatPatientContext", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const template = {
        fields: [
            { field_key: "subjective", field_name: "Subjective" },
            { field_key: "objective", field_name: "Objective" },
        ],
    };

    const patientData = {
        name: "Jane Doe",
        dob: "1990-01-01",
        ur_number: "UR123",
        gender: "female",
        address: "1 Main St",
        phone: "555-0100",
        encounter_date: "2026-10-12",
        template_data: { subjective: "feels fine" },
    };

    it("returns null and logs when patient data is missing", () => {
        const errorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        expect(formatPatientContext(template, null)).toBeNull();
        expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("keeps fields when template metadata is absent or malformed", () => {
        for (const value of [null, { fields: "nope" }]) {
            expect(formatPatientContext(value, patientData)).toMatchObject({
                template_fields: [], template_data: patientData.template_data,
            });
        }
        expect(formatPatientContext(template, { template_data: null }).template_data).toEqual({});
    });

    it("builds the backend context payload from patient + template", () => {
        const errorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const result = formatPatientContext(template, patientData);
        expect(result).toEqual({
            name: "Jane Doe",
            dob: "1990-01-01",
            ur_number: "UR123",
            gender: "female",
            address: "1 Main St",
            phone: "555-0100",
            encounter_date: "2026-10-12",
            template_data: { subjective: "feels fine" },
            template_fields: [
                { field_key: "subjective", field_name: "Subjective" },
                { field_key: "objective", field_name: "Objective" },
            ],
        });
        expect(errorSpy).not.toHaveBeenCalled();
    });
});
