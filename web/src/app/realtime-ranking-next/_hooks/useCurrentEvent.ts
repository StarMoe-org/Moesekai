"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/contexts/I18nContext";
import { fetchEventList } from "@/lib/prediction-api";
import { fetchRealtimeRankingEvents } from "@/lib/realtime-ranking-api";
import { RealtimeRankingRegion } from "@/types/realtime-ranking-next";
import { IEventInfo } from "@/types/events";
import { EventListItem } from "@/types/prediction";

/** Normalize a possibly-seconds timestamp to milliseconds. */
function toMs(value: number): number {
    return value < 10_000_000_000 ? value * 1000 : value;
}

interface SnapshotEventInfo {
    eventId: number;
    startAt: number;
    endAt: number;
}

interface EventLookup {
    region: RealtimeRankingRegion;
    eventListResult: EventListItem[];
    masterEvents: IEventInfo[];
}

export interface CurrentEventState {
    event: IEventInfo | null;
    /** The region's lookups have not answered yet: the card's slot stays reserved meanwhile. */
    pending: boolean;
}

/**
 * Resolves the current event (name / cover / schedule) for the cover-progress
 * card, mirroring the legacy /realtime-ranking behaviour:
 *  - prediction event-list (CN/JP) provides the active event id + schedule,
 *  - realtime-ranking events.json provides the name / assetbundle / type,
 *  - the live snapshot timestamps take precedence when they match.
 * Falls back to a snapshot-derived placeholder event when lookups fail.
 * Nothing is looked up while `enabled` is false (the region is not settled yet).
 *
 * The lookups run again when the snapshot's event changes, but an answer to an earlier lookup
 * for the same region is never thrown away: the event is derived from the latest answer and
 * the latest snapshot. (Discarding it made the card wait for a second round of requests when
 * the first snapshot landed mid-lookup, and then appear above an already rendered list.)
 */
export function useCurrentEvent(
    region: RealtimeRankingRegion,
    snapshot: SnapshotEventInfo | null,
    enabled: boolean,
): CurrentEventState {
    const { t } = useI18n();
    const [lookup, setLookup] = useState<EventLookup | null>(null);
    const lookupsStarted = useRef(0);
    const lookupApplied = useRef(0);

    // The snapshot object identity changes every poll but these primitives stay stable.
    const eventId = snapshot?.eventId;
    const startAt = snapshot?.startAt;
    const endAt = snapshot?.endAt;

    useEffect(() => {
        if (!enabled) return;
        const seq = ++lookupsStarted.current;
        void Promise.all([
            (region === "cn" || region === "jp"
                ? fetchEventList(region)
                : Promise.resolve([] as EventListItem[])
            ).catch(() => [] as EventListItem[]),
            fetchRealtimeRankingEvents(region).catch(() => [] as IEventInfo[]),
        ]).then(([eventListResult, masterEvents]) => {
            // An answer to a later lookup is already in.
            if (seq <= lookupApplied.current) return;
            lookupApplied.current = seq;
            setLookup({ region, eventListResult, masterEvents });
        });
        // eventId: look up again when the live event changes (a new event started while the page is open).
    }, [enabled, region, eventId]);

    const currentEvent = useMemo<IEventInfo | null>(() => {
        if (!lookup || lookup.region !== region) return null;

        const snapshotEvent: SnapshotEventInfo | null =
            eventId != null && startAt != null && endAt != null
                ? { eventId, startAt, endAt }
                : null;

        const buildFromSnapshot = (base: SnapshotEventInfo | null): IEventInfo | null => {
            if (!base) return null;
            return {
                id: base.eventId,
                name: t("page.realtimeRanking.eventFallback", { id: base.eventId }),
                eventType: "marathon",
                assetbundleName: "",
                bgmAssetbundleName: "",
                eventOnlyComponentDisplayStartAt: base.startAt,
                startAt: base.startAt,
                aggregateAt: base.endAt,
                rankingAnnounceAt: base.endAt,
                distributionStartAt: base.endAt,
                eventOnlyComponentDisplayEndAt: base.endAt,
                closedAt: base.endAt,
                distributionEndAt: base.endAt,
                virtualLiveId: 0,
                unit: "",
                isCountLeaderCharacterPlay: false,
            };
        };

        try {
            const { eventListResult, masterEvents } = lookup;

            const activeEvent = [...eventListResult]
                .sort((a, b) => a.id - b.id)
                .find((event) => event.is_active);

            const resolvedId = activeEvent?.id ?? snapshotEvent?.eventId;
            if (!resolvedId) return null;

            const matched = masterEvents.find((event) => event.id === resolvedId);

            const s = snapshotEvent?.eventId === resolvedId
                ? snapshotEvent.startAt
                : activeEvent?.start_at
                    ? toMs(activeEvent.start_at)
                    : matched?.startAt;
            const e = snapshotEvent?.eventId === resolvedId
                ? snapshotEvent.endAt
                : activeEvent?.end_at
                    ? toMs(activeEvent.end_at)
                    : matched?.aggregateAt;

            const start = s || 0;
            const end = e || 0;

            return {
                id: resolvedId,
                name: matched?.name || activeEvent?.name || t("page.realtimeRanking.eventFallback", { id: resolvedId }),
                eventType: matched?.eventType || "marathon",
                assetbundleName: matched?.assetbundleName || "",
                bgmAssetbundleName: matched?.bgmAssetbundleName || "",
                eventOnlyComponentDisplayStartAt: start,
                startAt: start,
                aggregateAt: end,
                rankingAnnounceAt: end,
                distributionStartAt: end,
                eventOnlyComponentDisplayEndAt: end,
                closedAt: end,
                distributionEndAt: end,
                virtualLiveId: matched?.virtualLiveId || 0,
                unit: matched?.unit || "",
                isCountLeaderCharacterPlay: matched?.isCountLeaderCharacterPlay || false,
            };
        } catch {
            // e.g. an event list that is not an array
            return buildFromSnapshot(snapshotEvent);
        }
    }, [lookup, region, eventId, startAt, endAt, t]);

    return { event: currentEvent, pending: !enabled || lookup?.region !== region };
}
