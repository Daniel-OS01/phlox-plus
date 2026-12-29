/** Measure UI-visible latency. The only persistent value is the opt-in flag. */
const stages = ["unlock", "editor_ready", "first_token", "completion", "durable_save"] as const;
type Stage = typeof stages[number];
type End = () => void;
const flag = "phlox.localTimings";

function optedIn(): boolean {
    try {
        return localStorage.getItem(flag) === "on";
    } catch {
        return false;
    }
}

export function createTimings(clock: () => number) {
    const samples = new Map<Stage, number[]>();
    let generation = 0;
    const reset = (): void => {
        generation++;
        samples.clear();
    };
    const start = (stage: Stage): End => {
        if (!optedIn() || !stages.includes(stage)) return () => {};
        const started = clock();
        const epoch = generation;
        let finished = false;
        return () => {
            if (finished || epoch !== generation || !optedIn()) return;
            finished = true;
            const duration = Math.round(clock() - started);
            if (!Number.isFinite(duration) || duration < 0) return;
            const values = samples.get(stage) ?? [];
            if (values.length === 501) values.splice(1, 1);
            values.push(duration);
            samples.set(stage, values);
        };
    };
    const report = () => {
        if (!optedIn()) return null;
        const rows = stages.flatMap(stage => {
            const values = samples.get(stage) ?? [];
            return (["cold", "warm"] as const).flatMap(bucket => {
                const sorted = (bucket === "cold" ? values.slice(0, 1) : values.slice(1))
                    .sort((a, b) => a - b);
                const count = sorted.length;
                if (!count) return [];
                return [{ stage, bucket, count, min_ms: sorted[0],
                    p50_ms: sorted[Math.ceil(count * 0.5) - 1],
                    p95_ms: sorted[Math.ceil(count * 0.95) - 1], max_ms: sorted[count - 1] }];
            });
        });
        return { format_version: 1, rows };
    };
    return { start, report, reset };
}

export const timings = createTimings(() => performance.now());
export const enabled = optedIn;

export function setTimingPreference(preference: "on" | "off"): void {
    localStorage.setItem(flag, preference);
    timings.reset();
}

let endUnlock: End | undefined;

export function startUnlock(): void {
    endUnlock = timings.start("unlock");
}

export function serverReady(): void {
    endUnlock?.();
    endUnlock = undefined;
}
