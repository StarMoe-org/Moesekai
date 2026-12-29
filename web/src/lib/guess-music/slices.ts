/**
 * Time-sliced loops for the answer index: building it for ~750 songs and their
 * aliases and readings takes hundreds of milliseconds on a phone, so the pages
 * build it in slices and hand the main thread back to input and paint between
 * them. Only the finished result is ever published.
 */

/** Give the main thread back to the browser for a moment. */
export function yieldToMain(): Promise<void> {
    const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (typeof scheduler?.yield === "function") return scheduler.yield();
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/** `items.map(fn)`, yielding whenever a slice has run for about `budgetMs`. */
export async function mapInSlices<T, R>(items: readonly T[], fn: (item: T) => R, budgetMs = 8): Promise<R[]> {
    const out: R[] = [];
    let sliceStart = performance.now();
    for (const item of items) {
        out.push(fn(item));
        if (performance.now() - sliceStart > budgetMs) {
            await yieldToMain();
            sliceStart = performance.now();
        }
    }
    return out;
}
