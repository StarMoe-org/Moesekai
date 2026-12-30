"use client";

import { useSyncExternalStore } from "react";
import type { MangaLanguage } from "@/types/manga";

/** What the comic reader shows: one edition, or the two side by side. */
export type MangaView = MangaLanguage | "both";

const STORAGE_KEY = "manga-view";
const VIEWS: ReadonlyArray<string> = ["cn", "jp", "both"];
const listeners = new Set<() => void>();

function readMangaView(): MangaView | null {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        return stored && VIEWS.includes(stored) ? (stored as MangaView) : null;
    } catch {
        return null;
    }
}

export function setMangaView(view: MangaView): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, view);
    } catch {
        // Ignore storage errors (private mode / quota exceeded)
    }
    for (const listener of listeners) listener();
}

function subscribe(callback: () => void): () => void {
    const handleStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === STORAGE_KEY) callback();
    };
    listeners.add(callback);
    window.addEventListener("storage", handleStorage);
    return () => {
        listeners.delete(callback);
        window.removeEventListener("storage", handleStorage);
    };
}

/** The reader's last choice; until there is one, Japanese for the Japanese interface and Chinese otherwise. */
export function useMangaView(uiLocale: string): MangaView {
    const stored = useSyncExternalStore(subscribe, readMangaView, () => null);
    return stored ?? (uiLocale === "ja-JP" ? "jp" : "cn");
}
