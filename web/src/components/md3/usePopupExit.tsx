"use client";
import React, { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

/** As long as `md3-menu-exit` in md3-tokens.css. */
const EXIT_MS = 100;

/**
 * Keeps a menu in place for the moment it needs to fade out. Everything about it (focus, keys,
 * outside presses) ends when it closes; what lingers is only a picture, so give it `inert`.
 */
export function usePopupExit(open: boolean) {
    const reduced = useReducedMotion();
    const [lingers, setLingers] = useState(false);
    if (open && !lingers) setLingers(true);
    useEffect(() => {
        if (open || !lingers) return;
        const timer = window.setTimeout(() => setLingers(false), reduced ? 0 : EXIT_MS);
        return () => window.clearTimeout(timer);
    }, [open, lingers, reduced]);
    const leaving = !open && lingers && !reduced;
    return { shown: open || leaving, leaving };
}

/** Shows what it held last while `live` is off: closing resets a search, which must not show in the list that fades out. */
export const FrozenWhileLeaving = React.memo(
    function FrozenWhileLeaving({ children }: { live: boolean; children: React.ReactNode }) { return <>{children}</>; },
    (_previous, next) => !next.live,
);
