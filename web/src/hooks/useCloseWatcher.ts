"use client";
import { useEffect, useRef } from "react";

interface CloseWatcherLike { onclose: (() => void) | null; destroy: () => void }

/**
 * Lets the system's close gesture (Android's Back) dismiss a panel without touching the page's
 * history. Browsers without CloseWatcher simply navigate, and the panel closes with the page.
 */
export function useCloseWatcher(active: boolean, onClose: () => void): void {
    const onCloseRef = useRef(onClose);
    useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
    useEffect(() => {
        const CloseWatcher = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher;
        if (!active || !CloseWatcher) return;
        let watcher: CloseWatcherLike;
        try {
            watcher = new CloseWatcher();
        } catch {
            return; // Not allowed here (cross-origin frame).
        }
        watcher.onclose = () => onCloseRef.current();
        return () => watcher.destroy();
    }, [active]);
}
