"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { cancelRouteScrollRestore } from "@/lib/route-scroll";

/**
 * For pages that swap their whole content without a navigation (settings → game → result).
 * Call `openAtTop()` with the change: the new content is shown from its top, and the heading
 * that takes `headingRef` gets the focus, so that the keyboard and a screen reader follow.
 * Give the heading `tabIndex={-1}`.
 */
export function useOpenAtTop<T extends HTMLElement = HTMLElement>() {
    const headingRef = useRef<T>(null);
    const [opened, setOpened] = useState(0);
    const openAtTop = useCallback(() => setOpened((count) => count + 1), []);

    useLayoutEffect(() => {
        if (opened === 0) return;
        cancelRouteScrollRestore();
        window.scrollTo({ top: 0, behavior: "instant" });
        headingRef.current?.focus({ preventScroll: true });
    }, [opened]);

    return { headingRef, openAtTop };
}
