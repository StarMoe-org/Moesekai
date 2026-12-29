"use client";
import React, { Suspense, useState, useMemo } from "react";
import dynamic from "next/dynamic";
import { useReducedMotion } from "framer-motion";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import {
    Banner,
    Button,
    Card,
    EmptyState,
    ErrorState,
    Icon,
    LinearProgress,
    LoadingState,
    PageContainer,
    PageHeader,
    SectionCard,
} from "@/components/md3";
import {
    mdArrowForward,
    mdImage,
    mdQueryStats,
    mdSchedule,
    mdTimeline,
} from "@/components/md3/icons";
import MainLayout from "@/components/MainLayout";
import PredictionChart from "@/components/events/PredictionChart";
import PGAIChart from "@/components/events/PGAIChart";
import Sparkline from "@/components/events/Sparkline";
import ActivityStats from "@/components/events/ActivityStats";
import { PredictionServerEventControls, PredictionWlChapterBar } from "@/components/prediction/PredictionEventPicker";
import PlannerEntryCard from "@/components/prediction/PlannerEntryCard";
import { useI18n } from "@/contexts/I18nContext";
import { useSelectedInView } from "@/hooks/useSelectedInView";
import { PredictionData, TierKLine } from "@/types/prediction";
import { IEventInfo, EventType, getEventStatus, EVENT_STATUS_DISPLAY } from "@/types/events";
import { replaceAssetSourceRegion, useTheme } from "@/contexts/ThemeContext";
import { getEventBannerUrl, getEventLogoUrl } from "@/lib/assets";
import { getCharacterName } from "@/lib/i18n";
import {
    usePredictionEvent,
    findActiveWlChapter,
    looksLikeWorldLinkEvent,
    PREDICTION_RANK_TIERS,
} from "@/lib/prediction/use-prediction-event";
import { parsePositiveInt, usePredictionUrlOptions, usePredictionUrlSync } from "@/lib/prediction/use-prediction-url";

const EntityCommunitySection = dynamic(
    () => import("@/components/community/EntityCommunitySection"),
    { ssr: false },
);

const DEFAULT_CHART_RANK = 100;
/** The board is polled every 10 s; past this the source itself has stopped. */
const STALE_AFTER_MS = 30 * 60_000;
const NO_VALUE = "—";

interface LegacyTierKline {
    rank: number;
    ChangePct?: number;
    changePct?: number;
    Speed?: number;
    speed?: number;
    CurrentIndex?: number;
    currentIndex?: number;
}

function PredictionNextContent() {
    const { t, formatDate, formatNumber } = useI18n();
    const { assetSource: chosenAssetSource } = useTheme();
    const reducedMotion = useReducedMotion();
    const searchParams = useSearchParams();
    const eventData = usePredictionEvent(usePredictionUrlOptions());
    const {
        server,
        selectedEventId,
        eventMeta,
        masterEvent,
        eventWorldBlooms,
        isWorldBloomEvent,
        selectedWlChapter,
        setSelectedWlChapter,
        activePredictionData,
        scopeStartAt,
        scopeEndAt,
        loading,
        eventsLoading,
        error,
        now,
        worldLinkSnapshot,
    } = eventData;
    const [selectedRank, setSelectedRank] = useState<number>(() => parsePositiveInt(searchParams.get("rank")) ?? DEFAULT_CHART_RANK);
    usePredictionUrlSync(eventData, selectedRank === DEFAULT_CHART_RANK ? null : selectedRank);
    // The event belongs to the page's server, which may differ from the site-wide one.
    const assetSource = replaceAssetSourceRegion(chosenAssetSource, server);

    const showDetailChart = (rank: number) => {
        setSelectedRank(rank);
        document.getElementById("detailed-chart")?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    };

    const activeWlChapter = useMemo(
        () => findActiveWlChapter(eventWorldBlooms, selectedWlChapter),
        [eventWorldBlooms, selectedWlChapter],
    );

    const currentChart = activePredictionData?.data?.charts?.find(c => c.Rank === selectedRank);
    const rankRow = useSelectedInView<HTMLDivElement>(selectedRank, activePredictionData != null);

    // Get available ranks from data
    const availableRanks = activePredictionData?.data?.charts?.map(c => c.Rank) || [];

    // Prepare Event Banner & Status
    const dataTimestamp = activePredictionData?.timestamp;
    const eventState = useMemo(() => {
        if (!selectedEventId) return null;

        const predEvent = eventMeta;

        if (!predEvent && !masterEvent) return null;

        const baseName = masterEvent?.name || predEvent?.name || "";
        const isWlEvent = looksLikeWorldLinkEvent(masterEvent, predEvent);
        const chapterNameSuffix = activeWlChapter
            ? ` · ${t("page.prediction.wl.chapterItem", { no: activeWlChapter.chapterNo, name: getCharacterName(t, activeWlChapter.gameCharacterId) })}`
            : "";
        const name = baseName + chapterNameSuffix;
        const rawType = masterEvent?.eventType || predEvent?.event_type;
        const eventType: EventType = isWlEvent
            ? "world_bloom"
            : rawType === "cheerful_carnival"
                ? "cheerful_carnival"
                : "marathon";
        const assetbundleName = masterEvent?.assetbundleName || "";

        // Timestamps: the active WL chapter window if selected, else prediction schedule / masterdata
        const startAt = scopeStartAt || 0;
        const endAt = scopeEndAt || 0;

        const mockEvent: IEventInfo = {
            id: selectedEventId,
            bgmAssetbundleName: "",
            eventOnlyComponentDisplayStartAt: startAt,
            name,
            eventType,
            assetbundleName,
            startAt,
            aggregateAt: endAt,
            rankingAnnounceAt: endAt,
            distributionStartAt: endAt,
            eventOnlyComponentDisplayEndAt: endAt,
            closedAt: endAt,
            distributionEndAt: endAt,
            virtualLiveId: 0,
            unit: "",
            isCountLeaderCharacterPlay: false,
        };

        const status = getEventStatus(mockEvent);
        const statusDisplay = EVENT_STATUS_DISPLAY[status];
        const eventTypeLabel = t(`common.eventTypes.${eventType}`);
        const eventTypeName = eventTypeLabel === `common.eventTypes.${eventType}` ? eventType : eventTypeLabel;

        const totalDuration = endAt - startAt;
        const elapsed = Math.max(0, now - startAt);
        let progressPercent = 0;

        if (status === 'ongoing') {
            progressPercent = totalDuration > 0 ? Math.min(100, (elapsed / totalDuration) * 100) : 0;
        } else if (status === 'ended') {
            progressPercent = 100;
        }


        const formatEventDate = (ts: number) => formatDate(ts, {
            month: "numeric",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
        });

        const isActive = predEvent?.is_active || (status === 'ongoing');

        // Relative Update Time
        let updateTime = null;
        if (dataTimestamp) {
            const diff = now - dataTimestamp;
            const diffSec = Math.max(0, Math.floor(diff / 1000));
            if (diffSec < 60) updateTime = t("page.prediction.relativeTime.secondsAgo", { seconds: diffSec });
            else if (diffSec < 3600) updateTime = t("page.prediction.relativeTime.minutesAgo", { minutes: Math.floor(diffSec / 60) });
            else updateTime = formatDate(dataTimestamp, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
        }

        const staleSince = status === 'ongoing' && dataTimestamp && now - dataTimestamp > STALE_AFTER_MS
            ? formatEventDate(dataTimestamp)
            : null;

        return {
            staleSince,
            banner: {
                mockEvent,
                status,
                statusDisplay,
                eventTypeName,
                progressPercent,
                formatEventDate,
                updateTime,
                hasBanner: !!assetbundleName
            },
            isActive
        };
    }, [selectedEventId, eventMeta, masterEvent, dataTimestamp, now, t, formatDate, activeWlChapter, scopeStartAt, scopeEndAt]);

    return (
        <>
                {/* Controls */}
                <PredictionServerEventControls state={eventData}>
                    {/* Warning for >99% progress */}
                    {eventState && eventState.isActive && eventState.banner.progressPercent >= 99 && (
                        <Banner tone="warning" className="w-full sm:w-auto">
                            {t("page.prediction.stopPredictionNotice")}
                        </Banner>
                    )}
                </PredictionServerEventControls>

                {/* Error Message */}
                {error && (
                    // Keeps the viewport the loader reserved (data-page-reserve), so the footer does not jump up.
                    <div data-page-reserve="">
                        <ErrorState title={t("common.state.loadingFailed")} message={error} retryLabel={t("common.action.retry")} className="mb-6" />
                    </div>
                )}

                {/* Loading State: from the first frame, while the event list loads (no event picked yet) as
                    well as while the prediction loads, so the footer is never shown and then pushed out. */}
                {(loading || (eventsLoading && !error)) && <LoadingState reserveViewport label={t("page.prediction.loading")} />}

                {/* Main Content */}
                {!loading && activePredictionData && (
                    <div className="space-y-6">
                        {/* World Link Chapter Selector - Sticky docked beneath MainNavbar */}
                        <PredictionWlChapterBar state={eventData} />
                        {/* Event Banner */}
                        {eventState && (() => {
                            const { banner, isActive, staleSince } = eventState;
                            const isUpcoming = banner.status === "upcoming";
                            const isEnded = banner.status === "ended";
                            const showPredictionColumns = isActive || isUpcoming;
                            const isChapterView = isWorldBloomEvent && selectedWlChapter !== 'overall';
                            const currentChapterGroup = isChapterView ? worldLinkSnapshot?.groups?.find(g => g.gameCharacterId === selectedWlChapter) : undefined;
                            const hasChapterScores = isChapterView ? (!!currentChapterGroup && Array.isArray(currentChapterGroup.entries) && currentChapterGroup.entries.some(e => e.score > 0)) : true;
                            const isChapterUnarchived = isEnded && isChapterView && !hasChapterScores;
                            const statusLabel = t(`common.status.${banner.status}`);
                            const fallbackStatusLabel = t(banner.statusDisplay.labelKey);
                            const resolvedStatusLabel = statusLabel === `common.status.${banner.status}` ? fallbackStatusLabel : statusLabel;
                            return (
                                <>
                                    <Card
                                        href={`/events/${banner.mockEvent.id}`}
                                        variant="outlined"
                                        radius="xl"
                                        className="mb-6 flex flex-col sm:flex-row"
                                    >
                                        <div className="relative h-36 shrink-0 overflow-hidden bg-surface-container-high sm:h-auto sm:min-h-44 sm:w-[42%]">
                                            {banner.hasBanner ? (
                                                <>
                                                    <Image
                                                        src={getEventBannerUrl(banner.mockEvent.assetbundleName, assetSource)}
                                                        alt={banner.mockEvent.name}
                                                        fill
                                                        className="object-cover"
                                                        unoptimized
                                                    />
                                                    <div className="absolute inset-0 bg-scrim/48" />
                                                    <div className="absolute inset-0 flex items-center justify-center p-4">
                                                        <div className="relative h-24 w-full">
                                                            <Image
                                                                src={getEventLogoUrl(banner.mockEvent.assetbundleName, assetSource)}
                                                                alt=""
                                                                fill
                                                                className="object-contain"
                                                                unoptimized
                                                            />
                                                        </div>
                                                    </div>
                                                </>
                                            ) : (
                                                <div className="absolute inset-0 flex items-center justify-center text-on-surface-variant">
                                                    <Icon path={mdImage} size={48} />
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 p-4 sm:p-5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className={`rounded-md3-sm px-3 py-1 type-label-m ${
                                                    banner.status === "ongoing"
                                                        ? "bg-primary-container text-on-primary-container"
                                                        : banner.status === "upcoming"
                                                            ? "bg-tertiary-container text-on-tertiary-container"
                                                            : "bg-surface-container-high text-on-surface-variant"
                                                }`}>
                                                    {resolvedStatusLabel}
                                                </span>
                                                <span className="type-label-m text-on-surface-variant">{banner.eventTypeName}</span>
                                                <Icon path={mdArrowForward} size={20} className="ml-auto text-primary" />
                                            </div>
                                            <h2 className="line-clamp-2 type-title-l text-on-surface" title={banner.mockEvent.name}>
                                                {banner.mockEvent.name}
                                            </h2>
                                            <div className="flex items-start gap-2 type-body-s text-on-surface-variant">
                                                <Icon path={mdSchedule} size={18} className="mt-px shrink-0" />
                                                <div className="flex flex-col tabular-nums sm:flex-row sm:flex-wrap sm:gap-2">
                                                    <span>{banner.formatEventDate(banner.mockEvent.startAt)}</span>
                                                    <span className="hidden sm:inline">–</span>
                                                    <span>{banner.formatEventDate(banner.mockEvent.aggregateAt)}</span>
                                                </div>
                                            </div>
                                            {banner.status === "ongoing" && (
                                                <div className="flex items-center gap-3">
                                                    <LinearProgress value={banner.progressPercent / 100} stop={false} aria-label={resolvedStatusLabel} />
                                                    <span className="shrink-0 type-label-l tabular-nums text-primary">
                                                        {Math.floor(banner.progressPercent)}%
                                                    </span>
                                                </div>
                                            )}
                                            {banner.updateTime && (
                                                <p className="type-body-s text-on-surface-variant">
                                                    {t("page.prediction.dataUpdate", { time: banner.updateTime })}
                                                </p>
                                            )}
                                        </div>
                                    </Card>

                                    {staleSince && (
                                        <Banner tone="warning" className="mb-6">
                                            {t("page.prediction.staleNotice", { time: staleSince })}
                                        </Banner>
                                    )}

                                    {/* Row 1: PGAI + Activity Stats (Only if Active) */}
                                    {isActive && (
                                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 min-h-[320px] mb-6">
                                            <div className="lg:col-span-2 min-h-[300px] lg:min-h-[320px] h-full">
                                                {activePredictionData.data.global_kline && (
                                                    <PGAIChart
                                                        globalKline={activePredictionData.data.global_kline}
                                                        height={undefined} // Let flex/grid handle height
                                                    />
                                                )}
                                            </div>
                                            <div className="min-h-[300px] lg:min-h-[320px] h-full">
                                                {activePredictionData.data.tier_klines && (
                                                    <ActivityStats tiers={activePredictionData.data.tier_klines} />
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Upcoming Chapter / Event Notice Banner */}
                                    {isUpcoming && (
                                        <Banner tone="info" className="mb-6">
                                            {t("page.prediction.wl.upcomingNotice", { time: banner.formatEventDate(banner.mockEvent.startAt) })}
                                        </Banner>
                                    )}

                                    {/* Unarchived Ended Chapter Notice Banner */}
                                    {isChapterUnarchived && (
                                        <Banner tone="warning" className="mb-6">
                                            <p>{t("page.prediction.wl.unarchivedChapterNotice")}</p>
                                            <Button
                                                variant="tonal"
                                                color="tertiary"
                                                onClick={() => setSelectedWlChapter('overall')}
                                                className="mt-3"
                                            >
                                                {t("page.prediction.wl.switchToOverall")}
                                            </Button>
                                        </Banner>
                                    )}

                                    {/* Row 2: Prediction List / Table */}
                                    <SectionCard
                                        title={isUpcoming
                                            ? t("page.prediction.table.upcomingTitle")
                                            : (isActive ? t("page.prediction.table.activeTitle") : t("page.prediction.table.finalTitle"))}
                                        icon={mdQueryStats}
                                        className="mb-6"
                                        bodyClassName="px-0 pb-0"
                                    >
                                        {showPredictionColumns && (
                                            <p className="px-5 pb-3 type-body-s text-on-surface-variant">{t("page.prediction.table.detailHint")}</p>
                                        )}
                                        <div className="overflow-x-auto">
                                            <table className="w-full type-body-m">
                                                <thead className="bg-surface-container-high">
                                                    <tr>
                                                        <th scope="col" className="py-3 pl-4 pr-2 text-left type-label-l text-on-surface-variant sm:w-24 sm:px-4">{t("page.prediction.table.tier")}</th>
                                                        <th scope="col" className="px-2 py-3 text-right type-label-l text-on-surface-variant max-sm:last:pr-4 sm:px-4">
                                                            {isEnded ? t("page.prediction.table.finalScore") : t("page.prediction.table.currentScore")}
                                                        </th>
                                                        {showPredictionColumns && (
                                                            <>
                                                                <th scope="col" className="px-2 py-3 text-right type-label-l text-on-surface-variant sm:px-4">{t("page.prediction.table.predictedScore")}</th>
                                                                <th scope="col" className="px-4 py-3 text-right type-label-l text-on-surface-variant max-sm:hidden">{t("page.prediction.table.gap")}</th>
                                                                <th scope="col" className="px-4 py-3 text-right type-label-l text-on-surface-variant max-sm:hidden">{t("page.prediction.table.speed")}</th>
                                                                <th scope="col" className="py-3 pl-2 pr-4 text-center type-label-l text-on-surface-variant sm:w-32 sm:px-4">{t("page.prediction.table.trend")}</th>
                                                            </>
                                                        )}
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {activePredictionData.data.charts?.map(chart => {
                                                        // Handle case-sensitivity or missing data
                                                        const rank = chart.Rank;
                                                        // Try strict and loose matching
                                                        const legacyTierKlines = (activePredictionData.data as PredictionData["data"] & {
                                                            tierKlines?: LegacyTierKline[];
                                                        }).tierKlines;
                                                        const legacyTier = legacyTierKlines?.find((t) => t.rank == rank);
                                                        const tierStats: TierKLine | undefined = activePredictionData.data.tier_klines?.find((t) => t.Rank == rank)
                                                            || (legacyTier
                                                                ? {
                                                                    Rank: legacyTier.rank,
                                                                    Data: [],
                                                                    CurrentIndex: legacyTier.CurrentIndex ?? legacyTier.currentIndex ?? null,
                                                                    Speed: legacyTier.Speed ?? legacyTier.speed ?? 0,
                                                                    ChangePct: legacyTier.ChangePct ?? legacyTier.changePct ?? 0,
                                                                }
                                                                : undefined);

                                                        // Numeric trend data colors: preserve the original red-rise / green-fall encoding.
                                                        const trendColor = tierStats && tierStats.ChangePct < 0 ? '#10b981' : '#ef4444';

                                                        // Phones have no room for the gap and speed columns; those two go under
                                                        // the prediction and the tier.
                                                        const gap = `+${formatNumber(isUpcoming ? chart.PredictedScore : chart.PredictedScore - chart.CurrentScore)}`;
                                                        const speed = isUpcoming || !tierStats ? null : (
                                                            <>
                                                                <span className="whitespace-nowrap text-on-surface">{tierStats.Speed != null ? `${formatNumber(tierStats.Speed)} /h` : NO_VALUE}</span>
                                                                <span className={`type-label-s ${tierStats.ChangePct >= 0 ? 'text-error' : 'text-secondary'}`}>
                                                                    {tierStats.ChangePct >= 0 ? '+' : ''}{tierStats.ChangePct?.toFixed(1) ?? '0'}%
                                                                </span>
                                                            </>
                                                        );
                                                        const selected = showPredictionColumns && chart.Rank === selectedRank;

                                                        return (
                                                            <tr
                                                                key={chart.Rank}
                                                                // No state-layer here: its ::before on a table row becomes an extra first
                                                                // cell and shifts every column. The cells carry the hover tint instead.
                                                                className={`border-t border-outline-variant ${showPredictionColumns ? 'cursor-pointer transition-colors [&>td]:transition-colors hover:[&>td]:bg-on-surface/8 active:[&>td]:bg-on-surface/10' : ''} ${selected ? 'bg-secondary-container' : ''}`}
                                                                onClick={showPredictionColumns ? () => showDetailChart(rank) : undefined}
                                                            >
                                                                <td className="py-3 pl-4 pr-2 sm:px-4">
                                                                    {showPredictionColumns ? (
                                                                        // The row's action for the keyboard and screen readers; a click bubbles to the row.
                                                                        <button type="button" aria-pressed={selected} className="focus-ring rounded-md3-xs font-bold text-primary">T{rank}</button>
                                                                    ) : (
                                                                        <span className="font-bold text-primary">T{rank}</span>
                                                                    )}
                                                                    {showPredictionColumns && speed && <div className="mt-0.5 flex flex-col type-label-s tabular-nums sm:hidden">{speed}</div>}
                                                                </td>
                                                                <td className="px-2 py-3 text-right font-bold tabular-nums text-on-surface max-sm:last:pr-4 sm:px-4">
                                                                    {isChapterUnarchived ? (
                                                                        <span className="text-on-surface-variant font-normal select-none">-</span>
                                                                    ) : (
                                                                        formatNumber(chart.CurrentScore)
                                                                    )}
                                                                </td>
                                                                {showPredictionColumns && (
                                                                    <>
                                                                        <td className="px-2 py-3 text-right tabular-nums sm:px-4">
                                                                            <span className="font-bold text-tertiary">{formatNumber(chart.PredictedScore)}</span>
                                                                            <div className="mt-0.5 type-label-s text-on-surface-variant sm:hidden">{gap}</div>
                                                                        </td>
                                                                        <td className="px-4 py-3 text-right tabular-nums text-on-surface-variant max-sm:hidden">{gap}</td>
                                                                        <td className="px-4 py-3 text-right tabular-nums max-sm:hidden">
                                                                            {speed ? <div className="flex flex-col items-end">{speed}</div> : <span className="text-on-surface-variant">{NO_VALUE}</span>}
                                                                        </td>
                                                                        <td className="py-3 pl-2 pr-4 sm:px-4">
                                                                            <Sparkline
                                                                                history={chart.HistoryPoints}
                                                                                prediction={chart.PredictPoints}
                                                                                color={trendColor}
                                                                                className="mx-auto h-[30px] w-14 sm:w-[100px]"
                                                                            />
                                                                        </td>
                                                                    </>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </SectionCard>

                                    {/* Row 3: Goal planner entry (When Event is Active or Upcoming) */}
                                    {showPredictionColumns && (
                                        <PlannerEntryCard
                                            server={server}
                                            eventId={banner.mockEvent.id}
                                            chapter={isChapterView ? selectedWlChapter : "overall"}
                                        />
                                    )}

                                    {/* Row 4: Large Detailed Chart (When Event is Active or Upcoming) */}
                                    {showPredictionColumns && (
                                        <div id="detailed-chart" className="mb-6 scroll-mt-24 max-sm:scroll-mt-28">
                                            <Card variant="outlined" radius="xl" className="p-4 sm:p-6">
                                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
                                                    <h3 className="type-title-l text-on-surface shrink-0">
                                                        {t("page.prediction.chart.detailTitle", { rank: selectedRank })}
                                                    </h3>
                                                    {/* Rank Selector for Chart */}
                                                    <div ref={rankRow} className="flex gap-2 overflow-x-auto pb-2 w-full sm:w-auto sm:flex-wrap sm:justify-end scrollbar-hide">
                                                        {(availableRanks.length > 0 ? availableRanks : PREDICTION_RANK_TIERS).map(rank => (
                                                            <Button
                                                                key={rank}
                                                                size="xs"
                                                                variant={selectedRank === rank ? "filled" : "outlined"}
                                                                aria-pressed={selectedRank === rank}
                                                                onClick={() => setSelectedRank(rank)}
                                                                className="shrink-0 snap-start"
                                                            >
                                                                T{rank}
                                                            </Button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {currentChart ? (
                                                    <PredictionChart
                                                        // A new event starts with its whole span in view.
                                                        key={`${server}:${selectedEventId}:${selectedWlChapter}`}
                                                        data={currentChart}
                                                        className="h-[350px] sm:h-[450px]"
                                                        showPredictionAtAllRanks
                                                    />
                                                ) : (
                                                    <div className="flex h-[350px] items-center justify-center rounded-md3-lg bg-surface-container-high text-on-surface-variant sm:h-[450px]">
                                                        {t("page.prediction.chart.noTierData", { rank: selectedRank })}
                                                    </div>
                                                )}
                                            </Card>
                                        </div>
                                    )}

                                    {/* Footer Sources */}
                                    <div className="space-y-1 pb-8 text-center type-body-s text-on-surface-variant">
                                        <p>{t("page.prediction.sources.tier")}</p>
                                        <p>{t("page.prediction.sources.prediction")}</p>
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                )
                }

                {/* Empty State */}
                {
                    !loading && !activePredictionData && !error && (selectedEventId != null || !eventsLoading) && (
                        <EmptyState reserveViewport icon={mdTimeline} title={t("page.prediction.empty")} />
                    )
                }

                {/* Shared Event Ranking Discussion (shared with /realtime-ranking-next). Mounted once the
                    prediction has loaded, so it does not sit under the loader and get pushed down. */}
                {server && selectedEventId && !loading && (
                    <EntityCommunitySection
                        targetType="ranking"
                        targetId={`${server}_${selectedEventId}`}
                        showRelatedPosts={false}
                    />
                )}
        </>
    );
}

export default function PredictionNextClient() {
    const { t } = useI18n();
    return (
        <MainLayout>
            <PageContainer>
                <PageHeader
                    eyebrow={t("page.prediction.badge")}
                    title={t("page.predictionNext.title")}
                    description={t("page.predictionNext.description")}
                />
                {/* The URL's parameters are read on the client; the title stays in the page's static HTML. */}
                <Suspense fallback={(
                    <>
                        {/* The room the server and event controls take. */}
                        <div className="mb-8 h-24 sm:h-10" />
                        <LoadingState reserveViewport label={t("page.prediction.loading")} />
                    </>
                )}>
                    <PredictionNextContent />
                </Suspense>
            </PageContainer>
        </MainLayout>
    );
}
