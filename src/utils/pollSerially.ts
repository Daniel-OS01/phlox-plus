interface Probe<T> {
    request: (signal: AbortSignal) => Promise<T>;
    onResponse: (data: T) => "continue" | "stop";
    onFailure: (error: unknown) => void;
    interval: number;
    timeout: number;
}

/** Start immediately. Schedule another attempt only after the previous request settles. */
export function pollSerially<T>({ request, onResponse, onFailure, interval, timeout }: Probe<T>): () => void {
    let stopped = false;
    let next: ReturnType<typeof setTimeout>;
    let deadline: ReturnType<typeof setTimeout>;
    let controller: AbortController;

    async function probe(): Promise<void> {
        controller = new AbortController();
        deadline = setTimeout(() => controller.abort(), timeout);
        let result: T;
        try {
            result = await request(controller.signal);
            controller.signal.throwIfAborted();
        } catch (error) {
            if (!stopped) {
                onFailure(error);
                next = setTimeout(probe, interval);
            }
            return;
        } finally {
            clearTimeout(deadline);
        }
        if (!stopped && onResponse(result) === "continue") next = setTimeout(probe, interval);
    }

    void probe();
    return () => {
        stopped = true;
        clearTimeout(next);
        clearTimeout(deadline);
        controller.abort();
    };
}
