"use client";
import React from "react";
import { ICardInfo, ISkillInfo } from "@/types/types";
import CardItem from "./CardItem";
import CardTable from "./CardTable";
import { useI18n } from "@/contexts/I18nContext";
import ResetFiltersButton from "@/components/common/ResetFiltersButton";
import { EmptyState } from "@/components/md3";
import { mdStyle } from "@/components/md3/icons";
import type { CardViewMode } from "./ViewToggle";
import { useGridReflowAnimation } from "@/hooks/useGridReflowAnimation";

interface CardGridProps {
    cards: ICardInfo[];
    isLoading?: boolean;
    hrefPrefix?: string;
    /** "auto" while the page has not resolved the view yet: the skeleton then takes its shape from the breakpoint and html[data-cards-view]. */
    view?: CardViewMode | "auto";
    skillsMap?: Map<number, ISkillInfo>;
}

// Loading skeleton component. "auto" follows the cards page's view before it is
// resolved: grid below md, large from md unless html[data-cards-view] (head script,
// the saved desktop view) says grid (globals.css), so the server-rendered skeleton
// already has the shape the page will show instead of switching after hydration.
function CardSkeleton({ shape = "grid" }: { shape?: "grid" | "large" | "auto" }) {
    const frame = shape === "large"
        ? "rounded-t-none rounded-b-md3-md"
        : shape === "auto" ? "cards-skeleton-frame rounded-md3-md md:rounded-t-none md:rounded-b-md3-md" : "rounded-md3-md";
    const art = shape === "large" ? "aspect-[940/530]" : shape === "auto" ? "cards-skeleton-art aspect-[4/5] md:aspect-[940/530]" : "aspect-[4/5]";
    return (
        <div className={`${frame} overflow-hidden bg-surface-container-low animate-pulse`}>
            <div className={`${art} bg-surface-container-high`} />
            <div className="p-3 space-y-2">
                <div className="h-4 bg-surface-container-highest rounded-md3-xs w-3/4" />
                <div className="h-3 bg-surface-container-high rounded-md3-xs w-1/2" />
            </div>
        </div>
    );
}

export default function CardGrid({ cards, isLoading = false, hrefPrefix, view: requestedView = "grid", skillsMap }: CardGridProps) {
    const view: CardViewMode = requestedView === "auto" ? "grid" : requestedView;
    const [now] = React.useState(() => Date.now());
    const { t } = useI18n();
    const gridRef = useGridReflowAnimation<HTMLDivElement>();

    if (isLoading) {
        // data-page-loading keeps the footer below the fold until the cards land (globals.css).
        if (requestedView === "auto") {
            return (
                <div data-page-loading="" className="cards-skeleton-auto grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
                    {Array.from({ length: 12 }).map((_, i) => (
                        <CardSkeleton key={i} shape="auto" />
                    ))}
                </div>
            );
        }
        if (view === "large") {
            return (
                <div data-page-loading="" className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
                    {Array.from({ length: 12 }).map((_, i) => (
                        <CardSkeleton key={i} shape="large" />
                    ))}
                </div>
            );
        }
        return (
            <div data-page-loading="" className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3">
                {Array.from({ length: 12 }).map((_, i) => (
                    <CardSkeleton key={i} />
                ))}
            </div>
        );
    }

    if (cards.length === 0) {
        return <EmptyState icon={mdStyle} title={t("page.cards.noResult")} description={t("page.cards.noResultHint")} action={<ResetFiltersButton />} />;
    }

    if (view === "table") {
        return <CardTable cards={cards} hrefPrefix={hrefPrefix} skillsMap={skillsMap} />;
    }

    if (view === "large") {
        return (
            <div ref={gridRef} className="relative grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
                {cards.map((card) => {
                    const isSpoiler = (card.releaseAt || card.archivePublishedAt || 0) > now;
                    return <CardItem key={card.id} card={card} isSpoiler={isSpoiler} hrefPrefix={hrefPrefix} variant="large" skillsMap={skillsMap} />;
                })}
            </div>
        );
    }

    return (
        <div ref={gridRef} className="relative grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-3">
            {cards.map((card) => {
                const isSpoiler = (card.releaseAt || card.archivePublishedAt || 0) > now;
                return <CardItem key={card.id} card={card} isSpoiler={isSpoiler} hrefPrefix={hrefPrefix} />;
            })}
        </div>
    );
}
