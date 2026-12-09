/**
 * Unity `AnimationCurve`s as a timeline document stores them: the curves a clip of a timeline
 * blends in and out with, and the curves of the parameters of the game's own clips. A value
 * between two keys follows the cubic Hermite spline of their values and slopes.
 */
import type { MvAnimationCurve } from "@/types/mv";

/** How a curve continues outside its keys (`m_PreInfinity`, `m_PostInfinity`). */
const WRAP_PING_PONG = 0;
const WRAP_REPEAT = 1;

/** A curve ready to be evaluated: its keys by column, in time order. */
export interface MvCurve {
    readonly length: number;
    readonly times: Float64Array;
    readonly values: Float64Array;
    readonly inSlopes: Float64Array;
    readonly outSlopes: Float64Array;
    readonly preInfinity: number;
    readonly postInfinity: number;
    /** Whether a key has weighted tangents, which this reader evaluates as if they were not weighted. */
    readonly weighted: boolean;
}

/** A number of a document: one that is not finite is written as a string. */
export function documentNumber(value: unknown): number {
    if (typeof value === "number") return value;
    if (value === "Infinity") return Infinity;
    if (value === "-Infinity") return -Infinity;
    return NaN;
}

function build(keys: ReadonlyArray<readonly [number, number, number, number]>, preInfinity: number, postInfinity: number, weighted: boolean): MvCurve {
    const length = keys.length;
    const curve = {
        length,
        times: new Float64Array(length),
        values: new Float64Array(length),
        inSlopes: new Float64Array(length),
        outSlopes: new Float64Array(length),
        preInfinity,
        postInfinity,
        weighted,
    };
    keys.forEach((key, i) => {
        curve.times[i] = key[0];
        curve.values[i] = key[1];
        curve.inSlopes[i] = key[2];
        curve.outSlopes[i] = key[3];
    });
    return curve;
}

/** The curve of a document, or null for one that is absent. */
export function parseCurve(stored: MvAnimationCurve | null | undefined): MvCurve | null {
    if (!stored || !Array.isArray(stored.m_Curve)) return null;
    let weighted = false;
    const keys = stored.m_Curve.map(key => {
        if (key.weightedMode) weighted = true;
        return [documentNumber(key.time), documentNumber(key.value), documentNumber(key.inSlope), documentNumber(key.outSlope)] as const;
    });
    return build(keys, stored.m_PreInfinity, stored.m_PostInfinity, weighted);
}

/** Unity's `AnimationCurve.EaseInOut`: two keys with flat tangents. */
export function easeInOutCurve(timeStart: number, valueStart: number, timeEnd: number, valueEnd: number): MvCurve {
    if (timeStart === timeEnd) return build([[timeStart, valueStart, 0, 0]], 2, 2, false);
    return build([[timeStart, valueStart, 0, 0], [timeEnd, valueEnd, 0, 0]], 2, 2, false);
}

/** `value` wrapped into 0 to `length`, starting again at each multiple. */
function repeat(value: number, length: number): number {
    return value - Math.floor(value / length) * length;
}

/** The value of `curve` at `time`. A curve without keys is 0. */
export function evaluateCurve(curve: MvCurve, time: number): number {
    const count = curve.length;
    if (count === 0) return 0;
    const { times, values } = curve;
    if (count === 1 || !(time === time)) return values[0];
    const first = times[0], last = times[count - 1];
    let t = time;
    if (t < first || t > last) {
        const wrap = t < first ? curve.preInfinity : curve.postInfinity;
        const span = last - first;
        if (wrap === WRAP_REPEAT && span > 0) {
            t = first + repeat(t - first, span);
        } else if (wrap === WRAP_PING_PONG && span > 0) {
            const folded = repeat(t - first, span * 2);
            t = first + (folded > span ? span * 2 - folded : folded);
        } else {
            return t < first ? values[0] : values[count - 1];
        }
    }
    // The last key at or before t.
    let low = 0, high = count - 1;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (times[middle] <= t) low = middle;
        else high = middle - 1;
    }
    if (low >= count - 1) return values[count - 1];
    const next = low + 1;
    const span = times[next] - times[low];
    if (!(span > 0)) return values[next];
    const outSlope = curve.outSlopes[low], inSlope = curve.inSlopes[next];
    // A slope that is not finite makes a step: the value of the earlier key up to the later one.
    if (!Number.isFinite(outSlope) || !Number.isFinite(inSlope)) return values[low];
    const s = (t - times[low]) / span;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * values[low] + (s3 - 2 * s2 + s) * outSlope * span
        + (-2 * s3 + 3 * s2) * values[next] + (s3 - s2) * inSlope * span;
}
