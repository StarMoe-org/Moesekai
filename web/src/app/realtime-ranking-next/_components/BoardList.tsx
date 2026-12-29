"use client";

import { useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Chip } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import BoardRow from "./BoardRow";
import { BoardEntryWithDiffV2, ChurnEntryV2, RealtimeRankingMasterData, RealtimeRankingRegion } from "@/types/realtime-ranking-next";
import { AssetSourceType } from "@/contexts/ThemeContext";
import { entryKey } from "../_lib/board-utils";

interface BoardListProps {
    entries: BoardEntryWithDiffV2[];
    masterData: RealtimeRankingMasterData;
    assetSource: AssetSourceType;
    churnData: Map<string, ChurnEntryV2>;
    showChurn: boolean;
    onShowParkingPeriods: (userId: string) => void;
    region: RealtimeRankingRegion;
    eventId?: number;
    /** WL character id when in WL mode, otherwise null. */
    worldLinkCharacterId: number | null;
    trackedUserId: string | null;
    onTrackToggle: (userId: string) => void;
    /** Ranks whose data was carried over from a previous snapshot (stale/syncing). */
    staleRanks?: Set<number>;
}

/** Rows worth jumping to in a list of a hundred players and the tier lines under them. */
const JUMP_RANKS = [10, 50, 100];

function buildDetailHref(
    userId: string,
    region: RealtimeRankingRegion,
    eventId: number | undefined,
    worldLinkCharacterId: number | null,
): string {
    const params = new URLSearchParams();
    params.set("region", region);
    if (eventId != null) params.set("event", String(eventId));
    if (worldLinkCharacterId != null) params.set("wl", String(worldLinkCharacterId));
    return `/realtime-ranking-next/u/${encodeURIComponent(userId)}?${params.toString()}`;
}

export default function BoardList({
    entries,
    masterData,
    assetSource,
    churnData,
    showChurn,
    onShowParkingPeriods,
    region,
    eventId,
    worldLinkCharacterId,
    trackedUserId,
    onTrackToggle,
    staleRanks,
}: BoardListProps) {
    const { t } = useI18n();
    const reducedMotion = useReducedMotion();
    const listRef = useRef<HTMLDivElement>(null);

    const jumpTo = (rank: number) => {
        listRef.current?.querySelector(`[data-rank="${rank}"]`)
            ?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    };
    const tracked = trackedUserId ? entries.find((entry) => !entry.isTierLine && entry.userId === trackedUserId) : undefined;
    const firstTierLine = entries.find((entry) => entry.isTierLine);
    const ranks = new Set(entries.map((entry) => entry.rank));
    const jumpRanks = JUMP_RANKS.filter((rank) => ranks.has(rank));

    return (
        <>
        {jumpRanks.length > 0 && (
            <nav
                aria-label={t("page.realtimeRankingNext.jumpTo")}
                className="scrollbar-hide mb-3 flex gap-1.5 overflow-x-auto max-sm:-mx-4 max-sm:px-4 [&>*]:shrink-0"
            >
                {tracked && (
                    <Chip variant="assist" onClick={() => jumpTo(tracked.rank)} className="max-w-48 [&>button]:min-w-0">
                        #{tracked.rank} {tracked.displayName}
                    </Chip>
                )}
                {jumpRanks.map((rank) => (
                    <Chip key={rank} variant="assist" onClick={() => jumpTo(rank)}>T{rank}</Chip>
                ))}
                {firstTierLine && (
                    <Chip variant="assist" onClick={() => jumpTo(firstTierLine.rank)}>{t("page.realtimeRankingNext.list.tierLine")}</Chip>
                )}
            </nav>
        )}
        <motion.div
            ref={listRef}
            layout
            className="bg-surface-card border border-outline-variant/70 overflow-hidden rounded-md3-lg divide-y divide-outline-variant"
        >
            {entries.map((entry) => {
                const key = entryKey(entry.rank, entry.userId, entry.isTierLine);
                const churnEntry = churnData.get(key);
                const detailHref = entry.isTierLine
                    ? null
                    : buildDetailHref(entry.userId, region, eventId, worldLinkCharacterId);
                return (
                    <BoardRow
                        key={entry.isTierLine ? `tier-${entry.rank}` : entry.userId}
                        entry={entry}
                        masterData={masterData}
                        assetSource={assetSource}
                        churnEntry={churnEntry}
                        churnData={churnData}
                        showChurn={showChurn}
                        onShowParkingPeriods={onShowParkingPeriods}
                        detailHref={detailHref}
                        isTracked={!entry.isTierLine && trackedUserId === entry.userId}
                        onTrackToggle={onTrackToggle}
                        isStale={staleRanks?.has(entry.rank) ?? false}
                    />
                );
            })}
        </motion.div>
        </>
    );
}
