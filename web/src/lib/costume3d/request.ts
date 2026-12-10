/**
 * Requests to the asset site that give up when the loading stalls. A request that hangs, before
 * its answer or in the middle of its body, would otherwise hold whatever waits for it for as long
 * as the browser keeps the connection open, which can be for ever. A large file over a slow link
 * is legitimate, so what is limited is not the time a request takes but the time nothing arrives:
 * neither its answer nor a piece of its body, nor anything for any other of these requests. The
 * requests share one link, and one that waits behind others that are busy has not stalled.
 */

/** Seconds the requests may go without anything arriving before one that is waiting is given up. */
export const STALL_SECONDS = 30;

/** What a request that stalled fails with, and what its body fails with when it stalls while it is read. */
export class FetchStalledError extends Error {
    readonly reason = "stalled";
    /** How long nothing arrived, in seconds. */
    readonly seconds: number;

    constructor(url: string, seconds: number) {
        super(`fetch_stalled:${seconds}s:${url}`);
        this.name = "FetchStalledError";
        this.seconds = seconds;
    }
}

/** Whether `error` is that of a request that stalled. */
export function isStalled(error: unknown): error is { reason: "stalled"; seconds: number } {
    return (error as { reason?: unknown } | null)?.reason === "stalled";
}

/** When anything last arrived for any of the requests, in milliseconds of `performance.now()`. */
let lastArrival = -Infinity;

/** A timer that calls `stalled` once nothing has arrived, for this request or any other, for `limit` milliseconds. */
function watch(limit: number, stalled: () => void): { arrived(): void; stop(): void } {
    let own = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = (milliseconds: number) => {
        timer = setTimeout(check, milliseconds);
        // A body nobody reads does not keep a process without a page alive (tests in Node).
        (timer as unknown as { unref?: () => void }).unref?.();
    };
    const check = () => {
        const quiet = performance.now() - Math.max(own, lastArrival);
        if (quiet >= limit) stalled();
        else wait(limit - quiet);
    };
    wait(limit);
    return {
        arrived: () => {
            own = lastArrival = performance.now();
        },
        stop: () => clearTimeout(timer),
    };
}

/**
 * `fetch`, aborted when nothing arrives for `seconds` (see above): neither the answer nor, while
 * the body is read, a piece of it. It then fails, as reading its body does, with a
 * `FetchStalledError`. `init.signal` aborts it as it aborts `fetch`. The body of an answer that
 * is not ok is not watched, and is given as it came.
 */
export async function fetchUnlessStalled(url: string, init: RequestInit = {}, seconds = STALL_SECONDS): Promise<Response> {
    const controller = new AbortController();
    const outer = init.signal;
    const forward = () => controller.abort(outer?.reason);
    if (outer?.aborted) forward();
    else outer?.addEventListener("abort", forward, { once: true });
    let stalled: FetchStalledError | null = null;
    const watcher = watch(seconds * 1000, () => {
        stalled = new FetchStalledError(url, seconds);
        outer?.removeEventListener("abort", forward);
        controller.abort(stalled);
    });
    const settle = () => {
        watcher.stop();
        outer?.removeEventListener("abort", forward);
    };
    let response: Response;
    try {
        response = await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        settle();
        throw stalled ?? error;
    }
    watcher.arrived();
    const body = response.body;
    // A body that is not watched is read whole or not at all: that of a failed answer, which its readers do not read.
    if (!body || !response.ok) {
        settle();
        return response;
    }
    // The body is watched as it is read.
    const reader = body.getReader();
    const watched = new ReadableStream<Uint8Array>({
        async pull(out) {
            try {
                const { done, value } = await reader.read();
                if (done) {
                    settle();
                    out.close();
                    return;
                }
                watcher.arrived();
                out.enqueue(value);
            } catch (error) {
                settle();
                out.error(stalled ?? error);
            }
        },
        cancel(reason) {
            settle();
            return reader.cancel(reason);
        },
    });
    return new Response(watched, { status: response.status, statusText: response.statusText, headers: response.headers });
}
