"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";
import MainLayout from "@/components/MainLayout";
import { Chip, ErrorState, LoadingState, PageContainer, Surface } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme, type AssetSourceType } from "@/contexts/ThemeContext";
import { getCharacterName } from "@/lib/i18n";
import { fetchRealtimeRankingMasterData } from "@/lib/realtime-ranking-next-api";
import {
    RealtimeRankingMasterData,
    RealtimeRankingNextBoardMode,
    RealtimeRankingRegion,
    isRealtimeRankingRegion,
} from "@/types/realtime-ranking-next";
import CurrentEventCard, { CurrentEventCardSkeleton } from "@/components/realtime-ranking/CurrentEventCard";
import ParkingPeriodsModal from "@/components/realtime-ranking/ParkingPeriodsModal";
import BoardHeader from "./_components/BoardHeader";
import BoardList from "./_components/BoardList";
import { useRealtimeBoard } from "./_hooks/useRealtimeBoard";
import { useChurnData } from "./_hooks/useChurnData";
import { useCurrentEvent } from "./_hooks/useCurrentEvent";
import {
    setRealtimeRankingLine,
    useRealtimeRankingLine,
} from "@/lib/realtime-ranking-line";

const EntityCommunitySection = dynamic(
    () => import("@/components/community/EntityCommunitySection"),
    { ssr: false },
);

const DEFAULT_REGION: RealtimeRankingRegion = "cn";
const SHOW_CHURN_STORAGE_KEY = "rr-next:showChurn";

const EMPTY_MASTER_DATA: RealtimeRankingMasterData = {
    cards: [],
    honors: [],
    honorGroups: [],
    bondsHonors: [],
    bondsHonorWords: [],
    gameCharaUnits: [],
};

function RealtimeRankingNextContent() {
    const { t } = useI18n();
    const { themeColor, serverSource, hasHydratedThemeSettings } = useTheme();
    const searchParams = useSearchParams();

    // A region picked on the page wins, then one in the URL, then the global server setting.
    const [manualRegion, setManualRegion] = useState<RealtimeRankingRegion | null>(null);
    const urlRegion = searchParams.get("region");
    const region: RealtimeRankingRegion = manualRegion
        ?? (isRealtimeRankingRegion(urlRegion) ? urlRegion : null)
        ?? (isRealtimeRankingRegion(serverSource) ? serverSource : DEFAULT_REGION);
    // Until the theme settings hydrate, serverSource is the default rather than the saved one:
    // loading it, or writing it into the URL (which then outranks the setting), would stick.
    const regionReady = manualRegion !== null || isRealtimeRankingRegion(urlRegion) || hasHydratedThemeSettings;

    const handleRegionChange = useCallback((newRegion: RealtimeRankingRegion) => {
        setManualRegion(newRegion);
    }, []);
    const line = useRealtimeRankingLine();
    // ?wl=<character> opens that chapter's board: a reload, a shared link and Back from a player return to it.
    const [urlCharacterId] = useState(() => {
        const wl = searchParams.get("wl");
        return wl && /^\d+$/.test(wl) ? Number(wl) : null;
    });
    const [boardMode, setBoardMode] = useState<RealtimeRankingNextBoardMode>(urlCharacterId != null ? "worldlink" : "overall");
    const [masterData, setMasterData] = useState<RealtimeRankingMasterData>(EMPTY_MASTER_DATA);
    const [trackedUserId, setTrackedUserId] = useState<string | null>(null);

    const [showChurn, setShowChurn] = useState<boolean>(false);

    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            if (localStorage.getItem(SHOW_CHURN_STORAGE_KEY) === "1") {
                // eslint-disable-next-line react-hooks/set-state-in-effect
                setShowChurn(true);
            }
        } catch {
            // ignore
        }
    }, []);

    const handleShowChurnChange = useCallback((val: boolean) => {
        setShowChurn(val);
        if (typeof window !== "undefined") {
            try {
                localStorage.setItem(SHOW_CHURN_STORAGE_KEY, val ? "1" : "0");
            } catch {
                // ignore
            }
        }
    }, []);

    const [parkingModalUserId, setParkingModalUserId] = useState<string | null>(null);

    // Compute effective asset source based on the selected server and route.
    const effectiveAssetSource: AssetSourceType = useMemo(
        () => `${line === "global" ? "main" : "backup"}-${region}` as AssetSourceType,
        [line, region],
    );

    const board = useRealtimeBoard(region, boardMode, regionReady, urlCharacterId);
    const worldLinkCharacterId = board.isWorldLinkMode && board.activeGroup ? board.activeGroup.gameCharacterId : null;
    const churnData = useChurnData(region, worldLinkCharacterId, regionReady);
    const { event: currentEvent, pending: currentEventPending } = useCurrentEvent(
        region,
        board.snapshot
            ? { eventId: board.snapshot.eventId, startAt: board.snapshot.startAt, endAt: board.snapshot.endAt }
            : null,
        regionReady,
    );

    const selectedParkingChurnEntry = parkingModalUserId ? churnData.get(parkingModalUserId) : undefined;

    // Master data per region.
    useEffect(() => {
        if (!regionReady) return;
        let cancelled = false;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMasterData(EMPTY_MASTER_DATA);
        fetchRealtimeRankingMasterData(region)
            .then((data) => { if (!cancelled) setMasterData(data); })
            .catch(() => { if (!cancelled) setMasterData(EMPTY_MASTER_DATA); });
        return () => { cancelled = true; };
    }, [region, regionReady]);

    // Sync region and World Link chapter to URL.
    const shownCharacterId = boardMode === "worldlink" ? board.selectedCharacterId : null;
    useEffect(() => {
        if (!regionReady) return;
        const params = new URLSearchParams(window.location.search);
        params.set("region", region);
        if (shownCharacterId != null) params.set("wl", String(shownCharacterId));
        else params.delete("wl");
        replaceCurrentUrlSearchParams(params);
    }, [region, regionReady, shownCharacterId]);

    // Auto leave WL mode if it becomes unavailable.
    useEffect(() => {
        if (!board.isLoading && boardMode === "worldlink" && !board.worldLinkAvailable) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setBoardMode("overall");
        }
    }, [board.isLoading, board.worldLinkAvailable, boardMode]);

    // Load tracked user from localStorage per region+event.
    const eventId = board.snapshot?.eventId;
    const isScreenshotMode = searchParams.get("mode") === "screenshot";
    useEffect(() => {
        if (typeof window === "undefined") return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (!eventId) { setTrackedUserId(null); return; }
        try {
            setTrackedUserId(localStorage.getItem(`rr-next:tracked:${region}:${eventId}`));
        } catch {
            setTrackedUserId(null);
        }
    }, [region, eventId]);

    const eventIdRef = useRef<number | undefined>(eventId);
    useEffect(() => { eventIdRef.current = eventId; }, [eventId]);

    const handleTrackToggle = useCallback((userId: string) => {
        const ev = eventIdRef.current;
        if (!ev) return;
        const key = `rr-next:tracked:${region}:${ev}`;
        setTrackedUserId((prev) => {
            const next = prev === userId ? null : userId;
            try {
                if (next) localStorage.setItem(key, next);
                else localStorage.removeItem(key);
            } catch { /* ignore */ }
            return next;
        });
    }, [region]);

    return (
        <MainLayout>
            <PageContainer>
                <BoardHeader
                    region={region}
                    onRegionChange={handleRegionChange}
                    line={line}
                    onLineChange={setRealtimeRankingLine}
                    updatedAt={board.activeGroup ? board.activeGroup.updatedAt : board.snapshot?.updatedAt}
                    eventId={board.snapshot?.eventId}
                    totalEntries={board.entries.length}
                    isRefreshing={board.isRefreshing}
                    syncFailed={!!board.error}
                    onRefresh={board.refresh}
                    showChurn={showChurn}
                    onShowChurnChange={handleShowChurnChange}
                />

                {/* The card's slot is held while the event is still being looked up (or the board, whose
                    snapshot names it on regions without an event list, is loading), so a card that
                    resolves after the list never pushes the list down. */}
                {currentEvent ? (
                    <CurrentEventCard
                        event={currentEvent}
                        assetSource={effectiveAssetSource}
                        themeColor={themeColor}
                    />
                ) : currentEventPending || board.isLoading ? (
                    <CurrentEventCardSkeleton />
                ) : null}

                {/* World Link toggle */}
                {board.worldLinkAvailable && (
                    <Surface tone="card" radius="lg" className="mb-6 p-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <Chip selected={boardMode === "overall"} onClick={() => setBoardMode("overall")}>
                                {t("page.realtimeRankingNext.board.overall")}
                            </Chip>
                            <Chip selected={boardMode === "worldlink"} onClick={() => setBoardMode("worldlink")}>
                                {t("page.realtimeRankingNext.board.worldlink")}
                            </Chip>
                        </div>

                        {boardMode === "worldlink" && board.worldLinkSnapshot && (
                            <div className="mt-4 flex flex-wrap gap-2">
                                {board.worldLinkSnapshot.groups.map((group) => {
                                    const isActive = group.gameCharacterId === board.activeGroup?.gameCharacterId;
                                    return (
                                        <Chip
                                            key={group.gameCharacterId}
                                            selected={isActive}
                                            onClick={() => board.setSelectedCharacterId(group.gameCharacterId)}
                                        >
                                            {getCharacterName(t, group.gameCharacterId)}
                                        </Chip>
                                    );
                                })}
                            </div>
                        )}
                    </Surface>
                )}

                {board.error && board.entries.length === 0 && !board.isLoading && (
                    // Only with no board to show: a failed poll is named in the header and the rows stay where they
                    // are. Keeps the viewport the loader reserved (data-page-reserve).
                    <div data-page-reserve="">
                        <ErrorState
                            className="mb-6"
                            title={t("page.realtimeRankingNext.loadFailed")}
                            retryLabel={t("common.action.retry")}
                            onRetry={board.refresh}
                        />
                    </div>
                )}

                {board.isLoading && board.entries.length === 0 ? (
                    <LoadingState reserveViewport label={t("page.realtimeRankingNext.loading")} />
                ) : (
                    <BoardList
                        entries={board.entries}
                        masterData={masterData}
                        assetSource={effectiveAssetSource}
                        churnData={churnData}
                        showChurn={showChurn}
                        onShowParkingPeriods={setParkingModalUserId}
                        region={region}
                        eventId={board.snapshot?.eventId}
                        worldLinkCharacterId={worldLinkCharacterId}
                        trackedUserId={trackedUserId}
                        onTrackToggle={handleTrackToggle}
                        staleRanks={board.staleRanks}
                    />
                )}

                <ParkingPeriodsModal
                    userId={parkingModalUserId}
                    churnEntry={selectedParkingChurnEntry}
                    updatedAt={board.snapshot?.updatedAt ?? 0}
                    onClose={() => setParkingModalUserId(null)}
                />

                {!isScreenshotMode && regionReady && region && eventId && (
                    <EntityCommunitySection
                        targetType="ranking"
                        targetId={`${region}_${eventId}`}
                        showRelatedPosts={false}
                    />
                )}
            </PageContainer>
        </MainLayout>
    );
}

export default function RealtimeRankingNextClient() {
    const { t } = useI18n();
    return (
        <Suspense fallback={<LoadingState reserveViewport label={t("page.realtimeRankingNext.loading")} />}>
            <RealtimeRankingNextContent />
        </Suspense>
    );
}
