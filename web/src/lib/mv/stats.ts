/**
 * What the player met and does not handle: a shader without a document, a uniform nothing gives a
 * value, a pass state WebGL cannot express. Nothing of this is dropped silently: each is noted
 * here by kind, and the debug panel and the checks read the notes.
 */
export class MvStats {
    private readonly notes = new Map<string, Map<string, number>>();

    /** Notes one more occurrence of `detail` among the notes of `kind`. */
    note(kind: string, detail: string): void {
        let details = this.notes.get(kind);
        if (!details) this.notes.set(kind, details = new Map());
        details.set(detail, (details.get(detail) ?? 0) + 1);
    }

    /** The details noted for `kind`, in the order they were first met. */
    list(kind: string): string[] {
        return [...this.notes.get(kind)?.keys() ?? []];
    }

    /** Every note: for each kind, how often each detail was met. */
    all(): Record<string, Record<string, number>> {
        const all: Record<string, Record<string, number>> = {};
        for (const [kind, details] of this.notes) all[kind] = Object.fromEntries(details);
        return all;
    }

    /** Forgets the notes of `kind`, or all of them. */
    clear(kind?: string): void {
        if (kind === undefined) this.notes.clear();
        else this.notes.delete(kind);
    }
}

/** How the last frames went: milliseconds each, averaged, with `slow` the interval 95 of 100 frames stayed within. */
export interface MvFrameSummary {
    /** The frames looked at. */
    frames: number;
    /** From one frame to the next; null when no frame followed another. */
    interval: number | null;
    slow: number | null;
    /** Working out where everything is: the timelines, the motions, the hair and the clothes. */
    evaluate: number;
    /** Posing the meshes and handing the frame to the GPU; what the GPU then spends shows in `interval` alone. */
    render: number;
}

/** The times of the last frames a stage drew, for the debug panel: the numbers a device is judged by. */
export class MvFrameTimes {
    private readonly intervals: Float32Array;
    private readonly evaluates: Float32Array;
    private readonly renders: Float32Array;
    private count = 0;
    private next = 0;

    /** Keeps the last `size` frames. */
    constructor(size = 120) {
        this.intervals = new Float32Array(size);
        this.evaluates = new Float32Array(size);
        this.renders = new Float32Array(size);
    }

    /** Notes a frame; `interval` is null for one that did not follow another, like the first after a pause. */
    add(interval: number | null, evaluate: number, render: number): void {
        this.intervals[this.next] = interval ?? NaN;
        this.evaluates[this.next] = evaluate;
        this.renders[this.next] = render;
        this.next = (this.next + 1) % this.intervals.length;
        this.count = Math.min(this.count + 1, this.intervals.length);
    }

    /** Forgets the frames. */
    clear(): void {
        this.count = this.next = 0;
    }

    /** The frames kept, summed up; null without any. */
    summary(): MvFrameSummary | null {
        if (this.count === 0) return null;
        const mean = (values: ArrayLike<number>, count: number): number => {
            let sum = 0;
            for (let i = 0; i < count; i++) sum += values[i];
            return sum / count;
        };
        const intervals = [...this.intervals.subarray(0, this.count)].filter(value => !Number.isNaN(value)).sort((a, b) => a - b);
        return {
            frames: this.count,
            interval: intervals.length > 0 ? mean(intervals, intervals.length) : null,
            slow: intervals.length > 0 ? intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * 0.95))] : null,
            evaluate: mean(this.evaluates, this.count),
            render: mean(this.renders, this.count),
        };
    }
}

/** A summary as one line of the debug panel. */
export function describeFrameTimes(summary: MvFrameSummary, skinning: string): string {
    const ms = (value: number): string => value.toFixed(1);
    const interval = summary.interval === null || summary.slow === null ? "frame -" : `frame ${ms(summary.interval)} ms (95%: ${ms(summary.slow)})`;
    return `${interval} · evaluate ${ms(summary.evaluate)} · draw ${ms(summary.render)} · skinning ${skinning} · ${summary.frames} frames`;
}
