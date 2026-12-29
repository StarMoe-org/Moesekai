import type { ChurnParkingPeriodV2 } from "@/types/realtime-ranking-next";

/** The API's names for a stretch of parking; older responses used start_time / since_ms / end_time. */
interface RawParkingPeriod {
    start_ms?: number;
    start_time?: number;
    since_ms?: number;
    end_ms?: number;
    end_time?: number;
    duration_s?: number;
    active?: boolean;
}

/** One shape for the page: ongoing means the player has not scored since. Periods without a start are dropped. */
export function normalizeParkingPeriods(raw: unknown): ChurnParkingPeriodV2[] {
    if (!Array.isArray(raw)) return [];
    return (raw as RawParkingPeriod[]).flatMap((period): ChurnParkingPeriodV2[] => {
        const start = period.start_ms ?? period.start_time ?? period.since_ms;
        if (start == null) return [];
        const end = period.end_ms ?? period.end_time;
        const ongoing = period.active ?? end == null;
        return [{ start_time: start, end_time: ongoing ? undefined : end, duration_s: period.duration_s, ongoing }];
    }).sort((a, b) => a.start_time - b.start_time);
}

export function parkingSeconds(period: ChurnParkingPeriodV2, now: number): number {
    // An ongoing period keeps counting between two responses.
    if (period.duration_s != null && !period.ongoing) return period.duration_s;
    return Math.max(period.duration_s ?? 0, Math.floor(((period.end_time ?? now) - period.start_time) / 1000));
}

/** "2h 05m", "12m 30s", "45s". */
export function formatParkingDuration(totalSeconds: number): string {
    const seconds = Math.max(0, Math.round(totalSeconds));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
    if (minutes > 0) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
    return `${seconds}s`;
}
