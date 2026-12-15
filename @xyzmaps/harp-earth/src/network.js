// Include body consumption in the deadline. A shared PMTiles header can outlive
// an individual reader and may ignore its signal, so also settle that reader.
async function withDeadline(signal, ms, run) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);
    try {
        const cancelled = new Promise((_, reject) => {
            controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
        });
        return await Promise.race([cancelled, run(controller.signal)]);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
    }
}
module.exports = { withDeadline };
