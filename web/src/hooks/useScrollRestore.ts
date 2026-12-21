"use client";
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { usePathname } from "next/navigation";
import { cancelRouteScrollRestore, isReturningToRoute } from "@/lib/route-scroll";

interface UseScrollRestoreOptions {
    storageKey: string;           // Storage key prefix
    defaultDisplayCount: number;  // Default display count
    increment: number;            // Increment amount for load more
    scrollOnReset?: boolean;      // In-place explorers retain their viewport.
    /**
     * What decides the results (filters, search, sort), serialised. When it changes, the list
     * starts over from its first item. null while the page is still reading its saved filters,
     * so that restoring them does not count as a change.
     */
    resetKey?: string | null;
}

interface UseScrollRestoreReturn {
    displayCount: number;
    setDisplayCount: React.Dispatch<React.SetStateAction<number>>;
    loadMore: () => void;
    resetDisplayCount: () => void;
}

/**
 * How many items a list shows. A visitor coming back to the list (Back, reload, a return link
 * from a detail page) finds as many items as they had loaded; anyone else starts from the first
 * batch. The scroll position itself is restored for every page by lib/route-scroll.
 *
 * ```tsx
 * const { displayCount, loadMore } = useScrollRestore({
 *     storageKey: "cards",
 *     defaultDisplayCount: 30,
 *     increment: 30,
 *     resetKey: filtersInitialized ? JSON.stringify([characters, rarities, search]) : null,
 * });
 * ```
 */
export function useScrollRestore({
    storageKey,
    defaultDisplayCount,
    increment,
    scrollOnReset = true,
    resetKey = null,
}: UseScrollRestoreOptions): UseScrollRestoreReturn {
    const COUNT_KEY = `${storageKey}_displayCount`;
    const pathname = usePathname();

    const [displayCount, setDisplayCount] = useState<number>(() => {
        if (!isReturningToRoute(pathname)) return defaultDisplayCount;
        try {
            const count = parseInt(sessionStorage.getItem(COUNT_KEY) ?? "", 10);
            if (count >= defaultDisplayCount) return count;
        } catch {
            // sessionStorage not available
        }
        return defaultDisplayCount;
    });

    useEffect(() => {
        try {
            sessionStorage.setItem(COUNT_KEY, String(displayCount));
        } catch {
            // sessionStorage not available
        }
    }, [displayCount, COUNT_KEY]);

    const loadMore = useCallback(() => {
        setDisplayCount(prev => prev + increment);
    }, [increment]);

    const goToFirstItem = useCallback(() => {
        cancelRouteScrollRestore();
        if (scrollOnReset && window.scrollY > 0) window.scrollTo({ top: 0, behavior: "instant" });
    }, [scrollOnReset]);

    const resetDisplayCount = useCallback(() => {
        setDisplayCount(defaultDisplayCount);
        goToFirstItem();
    }, [defaultDisplayCount, goToFirstItem]);

    // New results: start over in the same render, then go up to the first one before paint.
    const [shownKey, setShownKey] = useState(resetKey);
    if (shownKey !== resetKey) {
        setShownKey(resetKey);
        if (shownKey !== null && resetKey !== null) setDisplayCount(defaultDisplayCount);
    }
    const lastResetKey = useRef(resetKey);
    useLayoutEffect(() => {
        const previous = lastResetKey.current;
        lastResetKey.current = resetKey;
        if (previous !== null && resetKey !== null && previous !== resetKey) goToFirstItem();
    }, [resetKey, goToFirstItem]);

    return { displayCount, setDisplayCount, loadMore, resetDisplayCount };
}
