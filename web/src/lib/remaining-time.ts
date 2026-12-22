type Translate = (key: string, values?: Record<string, string | number>) => string;

/** "9 days 8 hours left" for a moment to come, in whole hours or minutes. */
export function formatRemainingTime(endAt: number, now: number, t: Translate): string {
    const diff = endAt - now;
    if (diff <= 0) return t("page.home.hero.ended");
    const days = Math.floor(diff / 86_400_000);
    const hours = Math.floor((diff % 86_400_000) / 3_600_000);
    if (days > 0) return t("page.home.hero.remainingDaysHours", { days, hours });
    return t("page.home.hero.remainingHoursMinutes", { hours, minutes: Math.floor((diff % 3_600_000) / 60_000) });
}
