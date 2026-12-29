/**
 * Scroll position across client-side navigations, for every page in the app chrome.
 *
 * One rule, applied by AppShell (useRouteScroll):
 *  - going somewhere new (menu, links, search) opens the page at its top;
 *  - coming back (Back/forward, reload, or a "return" link from a page below: /cards/1 → /cards)
 *    puts the visitor where they were, down to the item they had opened.
 *
 * Content arrives after the page mounts, so a return waits for the page to be tall enough and
 * sets the position before that frame is painted. The visitor scrolling cancels it.
 */

import { stripRouteLocale } from "@/lib/localized-path";

type NavigationKind = "push" | "pop";

interface RouteNavigation {
    path: string;
    kind: NavigationKind;
    /** The page that was showing before; null right after a page load. */
    from: string | null;
}

interface SavedPosition {
    y: number;
    /** The item the visitor opened, and where it stood in the viewport. */
    anchor?: { selector: string; top: number };
}

const STORAGE_KEY = "moesekai_route_scroll";
const MAX_SAVED_ROUTES = 60;
/** How long a return waits for the page's data before giving up at the top. */
const RESTORE_TIMEOUT_MS = 12_000;
/** What stands where content is on its way (md3 LoadingState, and the pages' own skeletons). */
const LOADING_SELECTOR = "[data-loading], [data-page-loading]";
/** After landing, late content above the visitor is still corrected for this long. */
const SETTLE_MS = 600;

let current: RouteNavigation | null = null;
let poppedPath: string | null = null;
let positions: Map<string, SavedPosition> | null = null;
let finishRestore: (() => void) | null = null;
const restoreEndListeners = new Set<() => void>();

export function normalizeRoutePath(pathname: string): string {
    const path = stripRouteLocale(pathname);
    return path.length > 1 ? path.replace(/\/+$/, "") || "/" : "/";
}

/** Whether `from` is a page below `path`, so that going to `path` is a return to it. */
export function isReturnToParent(path: string, from: string | null): boolean {
    return path !== "/" && from !== null && from.startsWith(`${path}/`);
}

function loadedByReturning(): boolean {
    if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return false;
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return entry?.type === "reload" || entry?.type === "back_forward";
}

if (typeof window !== "undefined") {
    // Capture, before the router and the overlays handle it.
    window.addEventListener("popstate", () => {
        const path = normalizeRoutePath(window.location.pathname);
        // Overlays push and pop entries on the page they are open over: not a navigation.
        poppedPath = path === current?.path ? null : path;
    }, true);
}

/**
 * How the page at `pathname` was reached. Safe to call while it renders for the first time
 * (before AppShell has committed the change) and at any time while it is showing.
 */
export function getRouteNavigation(pathname: string): RouteNavigation {
    const path = normalizeRoutePath(pathname);
    if (current?.path === path) return current;
    if (!current) return { path, kind: loadedByReturning() ? "pop" : "push", from: null };
    return { path, kind: poppedPath === path ? "pop" : "push", from: current.path };
}

/** Whether the visitor is coming back to `pathname` and should find it as they left it. */
export function isReturningToRoute(pathname: string): boolean {
    if (typeof window === "undefined") return false;
    const navigation = getRouteNavigation(pathname);
    return navigation.kind === "pop" || isReturnToParent(navigation.path, navigation.from);
}

function savedPositions(): Map<string, SavedPosition> {
    if (positions) return positions;
    positions = new Map();
    try {
        const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
        if (Array.isArray(stored)) {
            for (const [path, position] of stored as [string, SavedPosition][]) {
                if (typeof path === "string" && Number.isFinite(position?.y)) positions.set(path, position);
            }
        }
    } catch {
        // No storage, or an old format: start empty.
    }
    return positions;
}

function persistPositions(): void {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...savedPositions()].slice(-MAX_SAVED_ROUTES)));
    } catch {
        // Private mode or quota: positions still work until the next page load.
    }
}

function savePosition(path: string, position: SavedPosition): void {
    const saved = savedPositions();
    saved.delete(path); // most recent last
    saved.set(path, position);
}

/** True while a return is still waiting to reach the saved position. */
export function isRouteScrollRestoring(): boolean {
    return finishRestore !== null;
}

/** Runs `callback` whenever a return has landed, or was given up. */
export function onRouteScrollRestored(callback: () => void): () => void {
    restoreEndListeners.add(callback);
    return () => { restoreEndListeners.delete(callback); };
}

/** The page is moving the visitor itself (new filter results, a deep link): stop restoring. */
export function cancelRouteScrollRestore(): void {
    finishRestore?.();
}

function restorePosition(position: SavedPosition): void {
    cancelRouteScrollRestore();
    const startedAt = performance.now();
    let landedAt: number | null = null;
    let frame = 0;

    const apply = (): boolean => {
        const reachable = document.documentElement.scrollHeight - window.innerHeight;
        if (reachable < position.y - 1) return false;
        let top = position.y;
        if (position.anchor) {
            // Rows skipped by content-visibility are laid out at an estimated height, so the same
            // offset can show other items: line up on the one that was opened, if it is there.
            let best: number | null = null;
            for (const element of document.querySelectorAll(position.anchor.selector)) {
                const rect = element.getBoundingClientRect();
                if (rect.height === 0) continue;
                const wanted = window.scrollY + rect.top - position.anchor.top;
                if (best === null || Math.abs(wanted - position.y) < Math.abs(best - position.y)) best = wanted;
            }
            if (best !== null && Math.abs(best - position.y) < window.innerHeight * 3) top = Math.max(0, best);
        }
        if (Math.abs(window.scrollY - top) > 1) window.scrollTo({ top, behavior: "instant" });
        return true;
    };

    // A position near the top can be reached before the page has its content. What then takes the
    // place of the loader pushes the rest away, and the browser follows the footer it saw below it.
    const isLoadingInView = () => [...document.querySelectorAll(LOADING_SELECTOR)]
        .some((element) => element.getBoundingClientRect().top < window.innerHeight);

    const tick = () => {
        const now = performance.now();
        if (!apply() || isLoadingInView()) landedAt = null;
        else landedAt ??= now;
        if (landedAt !== null ? now - landedAt > SETTLE_MS : now - startedAt > RESTORE_TIMEOUT_MS) {
            finishRestore?.();
            return;
        }
        frame = requestAnimationFrame(tick);
    };

    // Resize observers run after layout and before paint: the content's first frame is already in place.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
        apply();
    });
    const stop = () => finishRestore?.();
    const userInput = ["wheel", "touchmove", "keydown", "mousedown"] as const;

    finishRestore = () => {
        finishRestore = null;
        cancelAnimationFrame(frame);
        observer?.disconnect();
        for (const type of userInput) window.removeEventListener(type, stop);
        for (const listener of restoreEndListeners) listener();
    };

    for (const type of userInput) window.addEventListener(type, stop, { passive: true });
    observer?.observe(document.body);
    if (!apply()) window.scrollTo({ top: 0, behavior: "instant" });
    tick();
}

/** AppShell calls this in the layout effect that follows a route change. */
export function commitRouteScroll(pathname: string): void {
    const path = normalizeRoutePath(pathname);
    if (current?.path === path) return;
    const firstPage = current === null;
    const navigation = getRouteNavigation(pathname);
    const returning = isReturningToRoute(pathname);
    current = navigation;
    poppedPath = null;
    persistPositions();
    cancelRouteScrollRestore();
    // The browser would restore too early, against the old page or the loader.
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";

    const saved = returning ? savedPositions().get(path) : undefined;
    if (saved && saved.y > 0) {
        restorePosition(saved);
    } else if (!firstPage && !window.location.hash) {
        window.scrollTo({ top: 0, behavior: "instant" });
    }
}

/** Follows the visitor's position on the current page; returns the cleanup. */
export function trackRouteScroll(): () => void {
    const canSave = () => current !== null && poppedPath === null && !isRouteScrollRestoring()
        && normalizeRoutePath(window.location.pathname) === current.path;

    const handleScroll = () => {
        if (canSave()) savePosition(current!.path, { y: Math.round(window.scrollY) });
    };
    // The item being opened. `data-scroll-key` marks rows that navigate from script.
    const handleClick = (event: MouseEvent) => {
        if (!current || !(event.target instanceof Element)) return;
        const keyed = event.target.closest("[data-scroll-key]");
        const link = keyed ? null : event.target.closest("a[href]");
        const element = keyed ?? link;
        if (!element || element.closest("nav, header, footer, aside")) return;
        const selector = keyed
            ? `[data-scroll-key="${CSS.escape(keyed.getAttribute("data-scroll-key")!)}"]`
            : `a[href="${CSS.escape(link!.getAttribute("href")!)}"]`;
        cancelRouteScrollRestore();
        savePosition(current.path, {
            y: Math.round(window.scrollY),
            anchor: { selector, top: Math.round(element.getBoundingClientRect().top) },
        });
    };
    const handlePageHide = () => persistPositions();

    window.addEventListener("scroll", handleScroll, { passive: true });
    document.addEventListener("click", handleClick, true);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
        window.removeEventListener("scroll", handleScroll);
        document.removeEventListener("click", handleClick, true);
        window.removeEventListener("pagehide", handlePageHide);
        persistPositions();
    };
}
