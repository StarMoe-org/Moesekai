/**
 * How the player waits for the parts of a video that are read side by side. Each part holds
 * objects of the context once it is read, so where one fails, every other is waited for to the
 * end and handed back, to be released: one that finished after the failure is released too.
 *
 * A part the video can be shown without (the timelines of the stage, the penlights and the
 * effects, the models of the effects, and the shaders and textures read from the client package)
 * is left out with a note where it cannot be read, for
 * whatever reason; only a load that was given up on (its signal aborted), or one whose request
 * stalled (`fetchUnlessStalled`), is not.
 */
import { MvFormatError } from "./config.ts";

/** What each load gave, undefined for one that failed; and the first failure, null where none failed. */
export interface MvSettled<T extends readonly unknown[]> {
    values: { -readonly [K in keyof T]: T[K] | undefined };
    failure: { error: unknown } | null;
}

/** Waits for every one of `loads`, failed or not. */
export async function mvSettle<T extends readonly unknown[]>(loads: readonly [...{ [K in keyof T]: Promise<T[K]> }]): Promise<MvSettled<T>> {
    const settled = await Promise.allSettled(loads);
    const failed = settled.find(result => result.status === "rejected");
    return {
        values: settled.map(result => (result.status === "fulfilled" ? result.value : undefined)) as MvSettled<T>["values"],
        failure: failed ? { error: (failed as PromiseRejectedResult).reason } : null,
    };
}

/**
 * Why a part the video can be shown without was not read, for its note: the `reason` the
 * readers of the published output give, `format` for a document this player cannot read, and
 * `not read` for a request that failed or anything else. A load whose `signal` was aborted is
 * not left out, nor one whose request stalled, which may pass: its error is thrown again.
 */
export function mvUnreadReason(error: unknown, signal?: AbortSignal): string {
    if (signal?.aborted) throw error;
    const reason = (error as { reason?: unknown } | null)?.reason;
    // A request that stalled (`fetchUnlessStalled`) may pass: the load fails, to be tried again, rather than leave the part out.
    if (reason === "stalled") throw error;
    if (typeof reason === "string") return reason;
    if (error instanceof MvFormatError) return "format";
    return "not read";
}

/**
 * `load`, or null where it fails: a part the video can be shown without, which is left out where
 * it cannot be read. Its signal aborted or its request stalled, the error is thrown again (see
 * `mvUnreadReason`).
 */
export function mvUnlessUnread<T>(load: Promise<T | null>, signal?: AbortSignal): Promise<T | null> {
    return load.catch(error => {
        mvUnreadReason(error, signal);
        return null;
    });
}
