"use client";
import { useEffect, useState } from "react";
import type { AssetLine } from "@/lib/assets";
import { fetchBackgroundCatalog } from "./catalog";
import type { BackgroundCatalog, BackgroundRegion } from "./types";

export type BackgroundCatalogState =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; catalog: BackgroundCatalog };

interface Loaded {
    key: string;
    state: BackgroundCatalogState;
}

/**
 * The background catalog of a server. It is loading again whenever the server, the line or
 * `attempt` change; `retry` loads it once more after a failure.
 */
export function useBackgroundCatalog(region: BackgroundRegion, line: AssetLine) {
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const key = `${region}|${line}|${attempt}`;

    useEffect(() => {
        const controller = new AbortController();
        fetchBackgroundCatalog(region, line, controller.signal).then(
            catalog => setLoaded({ key, state: { status: "ready", catalog } }),
            (error: unknown) => {
                if (controller.signal.aborted) return;
                setLoaded({ key, state: { status: "error", message: error instanceof Error ? error.message : String(error) } });
            },
        );
        return () => controller.abort();
    }, [region, line, key]);

    const state: BackgroundCatalogState = loaded?.key === key ? loaded.state : { status: "loading" };
    return { state, retry: () => setAttempt(previous => previous + 1) };
}
