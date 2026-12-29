import { afterEach, expect, it } from "vitest";

import { createTimings, setTimingPreference } from "./localTimings";

afterEach(() => localStorage.removeItem("phlox.localTimings"));

it("collects nothing without consent and invalidates pending measurements", () => {
    const meter = createTimings(() => 1);
    meter.start("unlock")();
    expect(meter.report()).toBeNull();
    setTimingPreference("on");
    const end = meter.start("unlock");
    meter.reset();
    end();
    expect(meter.report()?.rows).toEqual([]);
});

it("exports only allowlisted aggregate measurements with separate first runs", () => {
    setTimingPreference("on");
    let time = 0;
    const meter = createTimings(() => time);
    for (const stage of ["unlock", "editor_ready", "first_token", "completion", "durable_save"] as const) {
        for (const delta of [99, 1, 3, 2]) {
            const stop = meter.start(stage);
            time += delta;
            stop();
            stop();
        }
    }
    localStorage.setItem("phlox.localTimings.canary", "synthetic.invalid/private");
    const report = meter.report();
    localStorage.removeItem("phlox.localTimings.canary");
    expect(JSON.stringify(report)).not.toContain("synthetic");
    expect(report?.rows).toHaveLength(10);
    for (const row of report.rows) {
        const cold = row.bucket === "cold";
        expect(row).toEqual({ stage: row.stage, bucket: row.bucket, count: cold ? 1 : 3,
            min_ms: cold ? 99 : 1, max_ms: cold ? 99 : 3, p50_ms: cold ? 99 : 2, p95_ms: cold ? 99 : 3 });
    }
    setTimingPreference("off");
    expect(meter.report()).toBeNull();
});
