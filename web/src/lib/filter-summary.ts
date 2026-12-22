/**
 * What the current page's filters are doing, for the places outside the filter panel that need to
 * say so: the filter button, the panel's header, and "no results" messages.
 *
 * FilterDrawer renders the page's filters a second time in FilterProbeContext, where BaseFilters
 * draws nothing and only reports here; so every page with filters is covered without its own code.
 */
import { createContext, useSyncExternalStore } from "react";

/** The panel that holds the page's filters, floating or docked. It is mounted outside the page. */
export const FILTER_DRAWER_ID = "filter-drawer";

export interface FilterSummary {
    active: boolean;
    countText: string;
    onReset?: () => void;
}

export const FilterProbeContext = createContext(false);

const EMPTY: FilterSummary = { active: false, countText: "" };
let summary = EMPTY;
const listeners = new Set<() => void>();

export function reportFilterSummary(next: FilterSummary | null): void {
    const value = next ?? EMPTY;
    if (value.active === summary.active && value.countText === summary.countText && value.onReset === summary.onReset) return;
    summary = value;
    for (const listener of listeners) listener();
}

export function useFilterSummary(): FilterSummary {
    return useSyncExternalStore(
        (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        () => summary,
        () => EMPTY,
    );
}
