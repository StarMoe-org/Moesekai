// Arithmetic on sampled scores (prediction page, player curve).

/** [epoch milliseconds, value], ascending in time. */
export type TimePair = [number, number];

const HOUR_MS = 3_600_000;

export function toTimePairs(points: ReadonlyArray<{ t: string; y: number }> | undefined): TimePair[] {
    return (points ?? [])
        .map((point): TimePair => [Date.parse(point.t), point.y])
        .filter(([t]) => Number.isFinite(t));
}

/** Value at `t`, read off the straight line between its neighbours; null outside the points' own range. */
export function valueAt(points: readonly TimePair[], t: number): number | null {
    if (points.length === 0 || t < points[0][0] || t > points[points.length - 1][0]) return null;
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (points[mid][0] <= t) low = mid;
        else high = mid;
    }
    const [t0, y0] = points[low];
    const [t1, y1] = points[high];
    if (t1 === t0 || t === t1) return y1;
    return y0 + ((y1 - y0) * (t - t0)) / (t1 - t0);
}

/** Growth per hour over the hour before the last point, or over what there is when it is shorter. Null without two points. */
export function hourlyGrowth(points: readonly TimePair[]): number | null {
    if (points.length < 2) return null;
    const [end, endValue] = points[points.length - 1];
    const from = Math.max(points[0][0], end - HOUR_MS);
    const fromValue = valueAt(points, from);
    if (fromValue == null || end <= from) return null;
    return Math.max(0, Math.round(((endValue - fromValue) * HOUR_MS) / (end - from)));
}
