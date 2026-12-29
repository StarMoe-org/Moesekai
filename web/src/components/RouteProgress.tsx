"use client";
import { useI18n } from "@/contexts/I18nContext";
import { usePendingPath } from "@/lib/nav-pending";

/**
 * A thin bar at the top edge while the next page is on its way. It waits 150 ms (globals.css), so
 * pages that open at once never flash it.
 */
export default function RouteProgress() {
    const { t } = useI18n();
    const pendingPath = usePendingPath();
    if (!pendingPath) return null;
    return (
        <div key={pendingPath} role="progressbar" aria-label={t("common.md3.loading")} className="route-progress pointer-events-none absolute inset-x-0 top-0 z-10 h-[3px] overflow-hidden">
            <span className="block h-full w-full origin-left bg-primary" />
        </div>
    );
}
