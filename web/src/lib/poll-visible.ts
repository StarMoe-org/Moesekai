/**
 * setInterval that rests while the tab is hidden: nobody reads the numbers then, and a phone pays for every request
 * in battery and data. Coming back polls at once, so the page never opens on old numbers for a whole interval.
 * Returns the stop function.
 */
export function pollWhileVisible(poll: () => void, intervalMs: number): () => void {
    let timer: number | null = null;
    const start = () => {
        timer ??= window.setInterval(poll, intervalMs);
    };
    const stop = () => {
        if (timer != null) window.clearInterval(timer);
        timer = null;
    };
    const onVisibilityChange = () => {
        if (document.visibilityState === "hidden") {
            stop();
        } else if (timer == null) {
            poll();
            start();
        }
    };
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
        stop();
        document.removeEventListener("visibilitychange", onVisibilityChange);
    };
}
