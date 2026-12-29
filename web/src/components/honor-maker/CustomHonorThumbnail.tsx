"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CircularProgress } from "@/components/md3";
import { useTheme } from "@/contexts/ThemeContext";
import {
    renderBondsHonorLayered,
    renderCustomPlateLayered,
} from "@/lib/honor-maker/compositor";
import type {
    BondsRenderConfig,
    CustomPlateRenderConfig,
} from "@/lib/honor-maker/types";
import { canvasToPngBlob } from "@/lib/imageActions";

const MAX_CACHE_ENTRIES = 120;
const MAX_PARALLEL_RENDERS = 4;
const thumbUrlCache = new Map<string, string>();
let activeRenders = 0;
const renderQueue: Array<() => void> = [];

function getCachedUrl(key: string): string | undefined {
    const url = thumbUrlCache.get(key);
    if (url !== undefined) {
        // Refresh LRU order
        thumbUrlCache.delete(key);
        thumbUrlCache.set(key, url);
    }
    return url;
}

function putCachedUrl(key: string, url: string): void {
    if (thumbUrlCache.has(key)) {
        thumbUrlCache.delete(key);
    }
    thumbUrlCache.set(key, url);
    while (thumbUrlCache.size > MAX_CACHE_ENTRIES) {
        const oldestKey = thumbUrlCache.keys().next().value as string | undefined;
        if (oldestKey === undefined) break;
        const oldestUrl = thumbUrlCache.get(oldestKey);
        thumbUrlCache.delete(oldestKey);
        if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    }
}

function scheduleRender<T>(task: () => Promise<T>, isCancelled: () => boolean): Promise<T | null> {
    return new Promise<T | null>((resolve, reject) => {
        const run = () => {
            if (isCancelled()) {
                resolve(null);
                renderQueue.shift()?.();
                return;
            }
            activeRenders++;
            task()
                .then(resolve, reject)
                .finally(() => {
                    activeRenders--;
                    renderQueue.shift()?.();
                });
        };
        if (activeRenders < MAX_PARALLEL_RENDERS) run();
        else renderQueue.push(run);
    });
}

export interface CustomHonorThumbnailProps {
    mode: "bonds" | "custom";
    bonds?: BondsRenderConfig;
    custom?: CustomPlateRenderConfig;
    sub: boolean;
    alt: string;
    className?: string;
}

export default function CustomHonorThumbnail({
    mode,
    bonds,
    custom,
    sub,
    alt,
    className,
}: CustomHonorThumbnailProps) {
    const { assetSource } = useTheme();
    const config = mode === "bonds" ? bonds : custom;
    const configKey = useMemo(() => JSON.stringify(config ?? null), [config]);
    const cacheKey = `${mode}|${sub ? "sub" : "main"}|${assetSource}|${configKey}`;
    const [url, setUrl] = useState<string | null>(() => getCachedUrl(cacheKey) ?? null);

    useEffect(() => {
        const cached = getCachedUrl(cacheKey);
        if (cached) {
            setUrl(cached);
            return;
        }
        if (!config) {
            setUrl(null);
            return;
        }
        let cancelled = false;
        setUrl(null);
        void scheduleRender(async () => {
            const res = mode === "bonds" && bonds
                ? await renderBondsHonorLayered(
                    { ...bonds, slot: sub ? "sub" : "main", scale_out: 2 },
                    assetSource,
                )
                : custom
                    ? await renderCustomPlateLayered(
                        { ...custom, slot: sub ? "sub" : "main", scale_out: 2 },
                        assetSource,
                    )
                    : null;
            if (!res) return null;
            const blob = await canvasToPngBlob(res.finalCanvas);
            return URL.createObjectURL(blob);
        }, () => cancelled)
            .then((nextUrl) => {
                if (!nextUrl) return;
                if (cancelled) {
                    URL.revokeObjectURL(nextUrl);
                    return;
                }
                putCachedUrl(cacheKey, nextUrl);
                setUrl(nextUrl);
            })
            .catch(() => {
                // Keep placeholder on failure
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cacheKey]);

    const aspectClass = sub ? "aspect-[9/4]" : "aspect-[19/4]";

    return (
        <div
            className={`flex w-full items-center justify-center overflow-hidden rounded-md3-sm bg-surface-container-highest/40 ${aspectClass} ${className ?? ""}`}
        >
            {url ? (
                <img src={url} alt={alt} className="h-full w-full object-contain" draggable={false} loading="lazy" />
            ) : (
                <CircularProgress size={18} />
            )}
        </div>
    );
}
