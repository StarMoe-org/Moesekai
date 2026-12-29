import { useSyncExternalStore } from "react";
import type { ListViewMode } from "@/components/cards/ViewToggle";

const storageKey = (page: string) => `list_view:${page}`;
const listeners = new Set<() => void>();

/** What this visitor chose last on that page: grid unless they switched. */
export function savedListView(page: string): ListViewMode {
    try {
        return localStorage.getItem(storageKey(page)) === "table" ? "table" : "grid";
    } catch {
        return "grid";
    }
}

export function saveListView(page: string, view: ListViewMode): void {
    try {
        localStorage.setItem(storageKey(page), view);
    } catch {
        // Not remembered.
    }
    for (const listener of listeners) listener();
}

/** The view named in the address; without one, the visitor's own. */
export function resolveListView(page: string, param: string | null): ListViewMode {
    if (!param) return savedListView(page);
    return param === "table" || param === "list" ? "table" : "grid";
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** `resolveListView` for a page whose view lives in the address alone. */
export function useListView(page: string, param: string | null): ListViewMode {
    const saved = useSyncExternalStore(subscribe, () => savedListView(page), () => "grid" as const);
    return param ? resolveListView(page, param) : saved;
}
