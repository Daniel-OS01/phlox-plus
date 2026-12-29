// Utility functions for formatting and validating chat messages.
export const validateInput = (userInput) => {
    return userInput.trim() !== "";
};

export const formatPatientContext = (template, patientData) => {
    /**
     * Format patient context for the backend to build the system message.
     * Returns patient context object with name, dob, ur_number, encounter_date,
     * template_data, and template_fields.
     */
    if (!patientData) {
        console.error("chat_note_missing");
        return null;
    }
    const fields = Array.isArray(template?.fields) ? template.fields : [];
    const template_data = patientData.template_data ?? {};
    return {
        name: patientData.name ?? "",
        dob: patientData.dob ?? "",
        ur_number: patientData.ur_number ?? "",
        gender: patientData.gender,
        address: patientData.address,
        phone: patientData.phone,
        encounter_date: patientData.encounter_date,
        template_data: template_data,
        template_fields: fields.map((field) => ({
            field_key: field.field_key,
            field_name: field.field_name,
        })),
    };
};
