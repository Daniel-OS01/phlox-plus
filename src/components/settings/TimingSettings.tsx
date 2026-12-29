import { useState } from "react";

import { enabled, setTimingPreference, timings } from "../../utils/localTimings";

export function TimingSettings() {
    const [active, setActive] = useState(enabled);
    const [error, setError] = useState(false);
    function download(): void {
        const report = timings.report();
        if (!report) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: "application/json" }));
        link.download = "local-timings.json";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    return <details>
        <summary style={{ cursor: "pointer" }}>Local performance</summary>
        <label><input type="checkbox" checked={active} onChange={event => {
            try {
                setTimingPreference(event.target.checked ? "on" : "off");
                setActive(enabled());
                setError(false);
            } catch {
                setError(true);
            }
        }} /> Measure local timings on this device</label>
        <p>Only this preference persists. The first successful measurement per stage is cold.
            The latest 500 subsequent measurements are warm. Turning this off clears the session.</p>
        {active && <button type="button" onClick={download} style={{ textDecoration: "underline" }}>
            Export aggregate timings (JSON)
        </button>}
        {error && <p role="alert">Could not change the local preference.</p>}
    </details>;
}
