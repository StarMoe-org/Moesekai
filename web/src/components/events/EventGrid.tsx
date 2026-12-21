"use client";
import EventItem from "./EventItem";
import { IEventInfo } from "@/types/events";
import type { CardAttribute } from "@/types/types";
import { useState } from "react";
import { useI18n } from "@/contexts/I18nContext";
import ResetFiltersButton from "@/components/common/ResetFiltersButton";
import { EmptyState } from "@/components/md3";
import { mdCalendarMonth } from "@/components/md3/icons";
import DatabaseTable from "@/components/cards/DatabaseTable";
import Image from "next/image";
import { useTheme } from "@/contexts/ThemeContext";
import { getEventStoryBannerUrl, getEventLogoUrl } from "@/lib/assets";
import { TranslatedText } from "@/components/common/TranslatedText";
import { getEventStatus } from "@/types/events";

interface EventGridProps {
    events: IEventInfo[];
    isLoading?: boolean;
    basePath?: string;
    eventUnitMap?: Map<number, string>;
    eventBannerCharMap?: Map<number, number>;
    eventBonusAttrsMap?: Map<number, CardAttribute[]>;
    eventStoryIds?: Set<number>;
    view?: "grid" | "table";
}

// Skeleton loading component
function EventSkeleton() {
    return (
        <div className="overflow-hidden rounded-md3-md bg-surface-container-low animate-pulse">
            <div className="aspect-[16/9] bg-surface-container-highest" />
            <div className="p-4 space-y-3">
                <div className="h-4 w-16 rounded-md3-xs bg-surface-container-highest" />
                <div className="h-4 w-3/4 rounded-md3-xs bg-surface-container-highest" />
                <div className="h-3 w-1/2 rounded-md3-xs bg-surface-container-highest" />
            </div>
        </div>
    );
}

export default function EventGrid({ events, isLoading = false, basePath = "/events", eventUnitMap, eventBannerCharMap: _eventBannerCharMap, eventBonusAttrsMap, eventStoryIds, view = "grid" }: EventGridProps) {
    const [now] = useState(() => Date.now());
    const { t, formatDate } = useI18n();
    const { assetSource } = useTheme();

    // Show skeletons while loading
    if (isLoading) {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                    <EventSkeleton key={i} />
                ))}
            </div>
        );
    }

    // Empty state
    if (events.length === 0) {
        return <EmptyState icon={mdCalendarMonth} title={t("page.events.noResult")} description={t("page.events.noResultHint")} action={<ResetFiltersButton />} />;
    }

    if (view === "table") {
        return <DatabaseTable rows={events.map(event => ({
            id: event.id,
            href: `${basePath}/${event.id}`,
            thumbnail: <Image src={!eventStoryIds || eventStoryIds.has(event.id) ? getEventStoryBannerUrl(event.assetbundleName, assetSource) : getEventLogoUrl(event.assetbundleName, assetSource)} alt={event.name} fill className="object-contain" unoptimized />,
            name: <TranslatedText original={event.name} category="events" field="name" />,
            details: <><div>{t(`common.eventTypes.${event.eventType}`)} · {t(`common.status.${getEventStatus(event)}`)}</div><div className="whitespace-nowrap">{formatDate(event.startAt)} ~ {formatDate(event.aggregateAt)}</div>{event.startAt > now && <span className="text-tertiary">{t("common.badge.spoiler")}</span>}</>,
        }))} />;
    }

    return (
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {events.map(event => {
                const isSpoiler = event.startAt > now;
                return <EventItem key={event.id} event={event} isSpoiler={isSpoiler} basePath={basePath} unitType={eventUnitMap?.get(event.id)} bonusAttrs={eventBonusAttrsMap?.get(event.id)} eventStoryIds={eventStoryIds} />;
            })}
        </div>
    );
}
