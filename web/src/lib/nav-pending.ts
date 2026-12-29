/**
 * The page the visitor has asked for but that has not arrived yet. Nothing else on screen changes
 * between a click and the new page, which on a slow connection looks like a click that failed.
 */
import { useSyncExternalStore } from "react";
import { normalizeRoutePath } from "@/lib/route-scroll";

/** A navigation that never lands (error, redirect back) stops showing after this long. */
const TIMEOUT_MS = 15_000;

let pendingPath: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: string | null) {
    clearTimeout(timer);
    if (next !== null) timer = setTimeout(() => set(null), TIMEOUT_MS);
    if (next === pendingPath) return;
    pendingPath = next;
    for (const listener of listeners) listener();
}

/** Call when a client-side navigation to `href` starts. */
export function startNavigation(href: string): void {
    const url = new URL(href, window.location.href);
    const path = normalizeRoutePath(url.pathname);
    set(path === normalizeRoutePath(window.location.pathname) ? null : path);
}

export function endNavigation(): void {
    set(null);
}

/** The same as `usePendingPath`, for an event handler. */
export function getPendingPath(): string | null {
    return pendingPath;
}

/** Path of the page on its way (without the locale), or null. */
export function usePendingPath(): string | null {
    return useSyncExternalStore(
        (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        () => pendingPath,
        () => null,
    );
}
