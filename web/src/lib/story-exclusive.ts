/**
 * What a story page has one of at a time, whoever asked last: a page may hold several readers
 * (a card's two parts), and every row of them can sound.
 *  - `voice`: a line being spoken, a sound effect, the autoplay, the Live2D player;
 *  - `bgm`: music, which may go on under a voice;
 *  - `reader`: the reader whose autoplay bar is open;
 *  - `backdrop`: the reader whose scene lies behind the page.
 */
export type StorySlot = "voice" | "bgm" | "reader" | "backdrop";

const holders = new Map<StorySlot, () => void>();

/** Takes the slot; `yieldSlot` is called when another takes it. Returns what gives it back. */
export function claimStorySlot(slot: StorySlot, yieldSlot: () => void): () => void {
    const previous = holders.get(slot);
    holders.set(slot, yieldSlot);
    if (previous && previous !== yieldSlot) previous();
    return () => {
        if (holders.get(slot) === yieldSlot) holders.delete(slot);
    };
}

/** Silences the page's clips and voices. */
export function stopStoryAudio(): void {
    for (const slot of ["voice", "bgm"] as const) {
        const stop = holders.get(slot);
        holders.delete(slot);
        stop?.();
    }
}
