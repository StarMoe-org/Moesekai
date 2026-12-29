"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";
import type { ServerType } from "@/types/prediction";
import type { PredictionEventState, UsePredictionEventOptions } from "./types";

export function parsePositiveInt(value: string | null): number | undefined {
    if (!value || !/^\d+$/.test(value)) return undefined;
    const parsed = Number(value);
    return parsed > 0 ? parsed : undefined;
}

function parseServer(value: string | null): ServerType | undefined {
    return value === "jp" || value === "cn" ? value : undefined;
}

function parseChapter(value: string | null): "overall" | number | undefined {
    return value === "overall" ? "overall" : parsePositiveInt(value);
}

/** Server, event and chapter named by the URL the page was opened with. Needs a Suspense boundary (useSearchParams). */
export function usePredictionUrlOptions(): UsePredictionEventOptions {
    const searchParams = useSearchParams();
    const [options] = useState<UsePredictionEventOptions>(() => ({
        initialServer: parseServer(searchParams.get("server")),
        initialEventId: parsePositiveInt(searchParams.get("event")) ?? null,
        initialChapter: parseChapter(searchParams.get("chapter")),
    }));
    return options;
}

/**
 * Keeps the URL naming what the page shows, so a reload, a shared link and Back all return to it. Nothing is written
 * before an event is selected: that waits for the visitor's own server setting, which a URL would otherwise outrank.
 * `rank` is the prediction page's chart tier; null leaves it out.
 */
export function usePredictionUrlSync(
    { server, selectedEventId, selectedWlChapter, isWorldBloomEvent }: PredictionEventState,
    rank: number | null = null,
): void {
    useEffect(() => {
        if (selectedEventId == null) return;
        const current = new URLSearchParams(window.location.search);
        const params = new URLSearchParams(current);
        params.set("server", server);
        params.set("event", String(selectedEventId));
        if (isWorldBloomEvent) params.set("chapter", String(selectedWlChapter));
        else params.delete("chapter");
        if (rank != null) params.set("rank", String(rank));
        else params.delete("rank");
        if (params.toString() !== current.toString()) replaceCurrentUrlSearchParams(params);
    }, [server, selectedEventId, selectedWlChapter, isWorldBloomEvent, rank]);
}
