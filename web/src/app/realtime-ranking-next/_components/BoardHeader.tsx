"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ServerRegionLabel } from "@/components/common/ServerRegion";
import { useI18n } from "@/contexts/I18nContext";
import { useSelectedInView } from "@/hooks/useSelectedInView";
import { Button, Chip, PageHeader } from "@/components/md3";
import { mdBolt, mdRefresh } from "@/components/md3/icons";
import {
    RealtimeRankingRegion,
    REALTIME_RANKING_REGION_OPTIONS,
} from "@/types/realtime-ranking-next";
import {
    REALTIME_RANKING_LINE_OPTIONS,
    RealtimeRankingLine,
} from "@/lib/realtime-ranking-line";
import { POLL_INTERVAL } from "../_hooks/useRealtimeBoard";

/** One line that scrolls sideways on phones instead of taking two or three; it runs to the screen's edge there. */
const CHIP_ROW = "scrollbar-hide flex max-w-full gap-1.5 max-sm:-mx-4 max-sm:max-w-[calc(100%+2rem)] max-sm:overflow-x-auto max-sm:px-4 max-sm:[&>*]:shrink-0 sm:flex-wrap";

interface BoardHeaderProps {
    region: RealtimeRankingRegion;
    onRegionChange: (region: RealtimeRankingRegion) => void;
    line: RealtimeRankingLine;
    onLineChange: (line: RealtimeRankingLine) => void;
    updatedAt?: number;
    eventId?: number;
    totalEntries: number;
    isRefreshing: boolean;
    /** The last fetch failed, so the board may be stale or empty. */
    syncFailed?: boolean;
    onRefresh: () => void;
    showChurn: boolean;
    onShowChurnChange: (value: boolean) => void;
}

export default function BoardHeader({
    region,
    onRegionChange,
    line,
    onLineChange,
    updatedAt,
    eventId,
    totalEntries,
    isRefreshing,
    syncFailed = false,
    onRefresh,
    showChurn,
    onShowChurnChange,
}: BoardHeaderProps) {
    const { t, formatNumber } = useI18n();
    const regionRow = useSelectedInView<HTMLDivElement>(region);

    const updatedLabel = updatedAt
        ? new Date(updatedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
        : "—";

    return (
        <div className="mb-6 space-y-4">
            {/* Title Header */}
            <PageHeader
                className="mb-4"
                title={
                    <span className="inline-flex flex-wrap items-center gap-2">
                        {t("page.realtimeRankingNext.title")}
                        <span className="rounded-md3-sm bg-primary-container px-2.5 py-0.5 type-label-m text-on-primary-container">
                            v2 Next
                        </span>
                    </span>
                }
                description={t("page.realtimeRankingNext.subtitle")}
            />

            {/* Controls Bar: Server (Region), Line, Churn toggle */}
            <div className="flex flex-wrap items-center gap-3">
                {/* Server (Region) Selector */}
                <div ref={regionRow} className={CHIP_ROW}>
                    {REALTIME_RANKING_REGION_OPTIONS.map((r) => {
                        const regionText = t(`page.realtimeRanking.regions.${r}`);
                        return (
                            <Chip key={r} selected={region === r} onClick={() => onRegionChange(r)} title={regionText}>
                                <ServerRegionLabel server={r} label={regionText} />
                            </Chip>
                        );
                    })}
                </div>

                {/* Line / Route Selector */}
                <div className={`${CHIP_ROW} items-center`}>
                    <span className="type-label-m text-on-surface-variant whitespace-nowrap">
                        {t("page.realtimeRanking.line.label")}
                    </span>
                    <div className="flex gap-1.5">
                        {REALTIME_RANKING_LINE_OPTIONS.map((l) => (
                            <Chip key={l} selected={line === l} onClick={() => onLineChange(l)}>
                                {t(`page.realtimeRanking.line.${l}`)}
                            </Chip>
                        ))}
                    </div>
                </div>

                {/* Churn & Speed Toggle */}
                <Chip
                    icon={mdBolt}
                    selected={showChurn}
                    onClick={() => onShowChurnChange(!showChurn)}
                >
                    {t("page.realtimeRanking.showChurn")}
                </Chip>
            </div>

            {/* Status Bar. Its line count does not change when the first snapshot lands: the event item is
                always there ("—" until the snapshot names the event), and on phones the sync controls
                always take the second line (where the filled-in items push them anyway). */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md3-lg bg-surface-card border border-outline-variant/70 px-4 py-2 type-body-s text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                    <span>{t("page.realtimeRankingNext.eventId")}</span>
                    <span className="type-label-l text-on-surface">{eventId != null ? `#${eventId}` : "—"}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span>{t("page.realtimeRankingNext.totalEntries")}</span>
                    <span className="type-label-l text-on-surface">{formatNumber(totalEntries)}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span>{t("page.realtimeRankingNext.updatedAt")}</span>
                    <span className="type-label-l text-on-surface tabular-nums">{updatedLabel}</span>
                </span>

                <div className="ml-auto flex items-center gap-2 max-sm:basis-full max-sm:justify-end">
                    <span
                        className={`rounded-md3-sm px-2.5 py-0.5 type-label-s ${
                            isRefreshing
                                ? "bg-tertiary-container text-on-tertiary-container"
                                : syncFailed
                                  ? "bg-error-container text-on-error-container"
                                  : "bg-secondary-container text-on-secondary-container"
                        }`}
                    >
                        {isRefreshing
                            ? t("page.realtimeRanking.refreshing")
                            : syncFailed ? t("page.realtimeRanking.syncFailed") : t("page.realtimeRanking.synced")}
                    </span>

                    <Button size="xs" variant="filled" icon={mdRefresh} onClick={onRefresh}>
                        {isRefreshing ? (
                            <motion.span
                                animate={{ opacity: [1, 0.4, 1] }}
                                transition={{ duration: 0.8, repeat: Infinity }}
                            >
                                {t("page.realtimeRankingNext.refreshing")}
                            </motion.span>
                        ) : (
                            <span>{t("page.realtimeRankingNext.refresh")}</span>
                        )}
                        <RefreshCountdown isRefreshing={isRefreshing} />
                    </Button>
                </div>
            </div>
        </div>
    );
}

/**
 * Seconds until the next poll. It ticks in this leaf so the per-second update
 * re-renders only this span, not the page and its whole board. Like the poll
 * timer it restarts from the full interval when a refresh starts, and it is
 * hidden while the button shows "refreshing".
 */
function RefreshCountdown({ isRefreshing }: { isRefreshing: boolean }) {
    const full = Math.floor(POLL_INTERVAL / 1000);
    const [countdown, setCountdown] = useState(full);
    const [wasRefreshing, setWasRefreshing] = useState(isRefreshing);
    if (isRefreshing !== wasRefreshing) {
        setWasRefreshing(isRefreshing);
        if (isRefreshing) setCountdown(full);
    }
    useEffect(() => {
        const timer = window.setInterval(() => {
            setCountdown((prev) => (prev <= 1 ? full : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [full]);
    if (isRefreshing) return null;
    return <span className="tabular-nums opacity-85">{countdown}s</span>;
}
