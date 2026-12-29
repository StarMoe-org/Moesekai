"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import BaseFilters, { FilterButton, FilterSection } from "@/components/common/BaseFilters";
import { TranslatedText } from "@/components/common/TranslatedText";
import AnnouncementModal from "@/components/information/AnnouncementModal";
import MainLayout from "@/components/MainLayout";
import { EmptyState as Md3EmptyState, ErrorState as Md3ErrorState, Icon, LoadMore, PageContainer, PageHeader, cn } from "@/components/md3";
import { mdArticle, mdCalendarMonth, mdDescription, mdSchedule } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { useScrollRestore } from "@/hooks/useScrollRestore";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";
import {
    type InformationItem,
    type InformationServer,
    type InformationStatus,
    fetchInformationList,
    getInformationBannerUrl,
    getInformationStatus,
    normalizeInformationServer,
} from "@/lib/information";

const ALL_FILTER = "all";
const SORT_KEYS = ["displayOrder", "startAt", "endAt", "id"] as const;
type SortKey = (typeof SORT_KEYS)[number];

type SortOrder = "asc" | "desc";

const TAG_ORDER = ["information", "event", "gacha", "music", "campaign", "bug", "update"];
const TYPE_ORDER = ["normal", "content", "bug"];
const STATUS_ORDER: InformationStatus[] = ["ongoing", "permanent", "upcoming", "ended"];

function getMessageFallback(t: (key: string) => string, key: string, fallback: string) {
    const value = t(key);
    return value === key ? fallback : value;
}

/** Announcement tag colors (content category data colors; neutral/info tags use MD3 roles). */
function getTagToneClass(tag?: string) {
    switch (tag) {
        case "event":
            return "bg-pink-600 text-white";
        case "gacha":
            return "bg-purple-600 text-white";
        case "music":
            return "bg-sky-600 text-white";
        case "campaign":
            return "bg-amber-600 text-white";
        case "bug":
            return "bg-error text-on-error";
        case "update":
            return "bg-emerald-600 text-white";
        case "information":
            return "bg-primary text-on-primary";
        default:
            return "bg-inverse-surface text-inverse-on-surface";
    }
}

function getStatusToneClass(status: InformationStatus) {
    switch (status) {
        case "upcoming":
            return "bg-tertiary-container text-on-tertiary-container";
        case "ongoing":
            return "bg-primary-container text-on-primary-container";
        case "ended":
            return "bg-surface-container-highest text-on-surface-variant";
        case "permanent":
        default:
            return "bg-secondary-container text-on-secondary-container";
    }
}

function EmptyState() {
    const { t } = useI18n();

    return (
        <Md3EmptyState
            icon={mdDescription}
            title={t("page.information.emptyTitle")}
            description={t("page.information.emptyDescription")}
            className="rounded-md3-xl bg-surface-card border border-outline-variant/70"
        />
    );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
    const { t } = useI18n();

    return (
        <Md3ErrorState
            title={t("page.information.loadFailedTitle")}
            message={message}
            retryLabel={t("common.action.retry")}
            onRetry={onRetry}
        />
    );
}

function InformationSkeleton() {
    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: 12 }).map((_, index) => (
                <div key={index} className="overflow-hidden rounded-md3-md bg-surface-container-low">
                    <div className="hidden aspect-[16/7] animate-pulse bg-surface-container-highest sm:block" />
                    <div className="space-y-3 p-4">
                        <div className="h-4 w-20 animate-pulse rounded-full bg-surface-container-highest" />
                        <div className="h-4 w-5/6 animate-pulse rounded-full bg-surface-container-highest" />
                        <div className="h-3 w-2/3 animate-pulse rounded-full bg-surface-container-highest" />
                    </div>
                </div>
            ))}
        </div>
    );
}

// The tag chip already names the category, so the placeholder is just a quiet icon.
function BannerPlaceholder() {
    return (
        <div className="flex h-full w-full items-center justify-center bg-surface-container-high text-outline">
            <Icon path={mdArticle} size={32} />
        </div>
    );
}

function InformationCard({
    item,
    server,
    now,
    onOpen,
}: {
    item: InformationItem;
    server: InformationServer;
    now: number;
    onOpen: (item: InformationItem) => void;
}) {
    const { t, formatDate } = useI18n();
    const [imageFailed, setImageFailed] = useState(false);
    const status = getInformationStatus(item, now);
    const bannerUrl = getInformationBannerUrl(server, item.bannerAssetbundleName);
    const tagLabel = getMessageFallback(t, `page.information.tags.${item.informationTag}`, item.informationTag);
    const typeLabel = getMessageFallback(t, `page.information.types.${item.informationType}`, item.informationType);
    const browseLabel = getMessageFallback(t, `page.information.browseTypes.${item.browseType}`, item.browseType);
    const statusLabel = t(`page.information.status.${status}`);
    const platformLabel = item.platform === "all" ? t("page.information.platformAll") : item.platform;
    const hasBanner = Boolean(bannerUrl) && !imageFailed;
    // Dark pills hold up on any banner; on the light placeholder they would read as stains.
    const overlayPill = hasBanner ? "bg-inverse-surface/80 text-inverse-on-surface" : "bg-surface-card text-on-surface-variant";

    const formatInfoDate = (timestamp?: number | null) => {
        if (!timestamp) return t("page.information.noEndAt");
        return formatDate(timestamp, {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
        });
    };

    return (
        <button
            type="button"
            onClick={() => onOpen(item)}
            data-shortcut-item="true"
            className="group block h-full w-full cursor-pointer rounded-md3-md text-left focus-ring"
        >
            <article className="state-layer relative flex h-full flex-col overflow-hidden rounded-md3-md bg-surface-card text-on-surface shadow-elev-1 transition-shadow duration-200 ease-md3-standard group-hover:shadow-elev-2">
                {/* Most announcements have no banner: on a phone their marks stand above the title instead of on an empty one. */}
                {!bannerUrl && (
                    <div className="-mb-2 flex flex-wrap items-center gap-1.5 px-4 pt-4 sm:hidden">
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s", getTagToneClass(item.informationTag))}>{tagLabel}</span>
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s", getStatusToneClass(status))}>{statusLabel}</span>
                        <span className="rounded-full bg-surface-container-high px-2.5 py-1 type-label-s text-on-surface-variant">{platformLabel}</span>
                        <span className="ml-auto type-label-s font-mono text-on-surface-variant">#{item.id}</span>
                    </div>
                )}
                <div className={cn("relative aspect-[16/7] overflow-hidden bg-surface-container-high", !bannerUrl && "hidden sm:block")}>
                    {hasBanner ? (
                        <img
                            src={bannerUrl}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                            onError={() => setImageFailed(true)}
                        />
                    ) : (
                        <BannerPlaceholder />
                    )}
                    <div className="absolute left-2 top-2 flex flex-wrap gap-1.5">
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s shadow-elev-1", getTagToneClass(item.informationTag))}>
                            {tagLabel}
                        </span>
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s shadow-elev-1", overlayPill)}>
                            {platformLabel}
                        </span>
                    </div>
                    <div className="absolute bottom-2 left-2 right-2 flex items-end justify-between gap-2">
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s font-mono shadow-elev-1", overlayPill)}>
                            #{item.id}
                        </span>
                        <span className={cn("rounded-full px-2.5 py-1 type-label-s", getStatusToneClass(status))}>
                            {statusLabel}
                        </span>
                    </div>
                </div>

                <div className="flex flex-1 flex-col p-4">
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 type-label-s text-on-surface-variant">
                        <span className="rounded-md3-xs bg-surface-container-high px-2 py-0.5">{typeLabel}</span>
                        <span className="rounded-md3-xs bg-surface-container-high px-2 py-0.5">{browseLabel}</span>
                        {item.channels && (
                            <span className="line-clamp-1 rounded-md3-xs bg-secondary-container px-2 py-0.5 text-on-secondary-container">{item.channels}</span>
                        )}
                    </div>

                    <h3 className="type-title-s sm:min-h-[3.5rem] text-on-surface transition-colors group-hover:text-primary sm:type-title-m">
                        <TranslatedText
                            original={item.title}
                            category="information"
                            field="title"
                            originalClassName="line-clamp-2"
                            translationClassName="line-clamp-1 type-body-s text-on-surface-variant mt-0.5"
                        />
                    </h3>

                    <div className="mt-3 space-y-1.5 type-label-m text-on-surface-variant">
                        <div className="flex items-center gap-2">
                            <Icon path={mdSchedule} size={14} className="text-primary" />
                            <span className="truncate">{formatInfoDate(item.startAt)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Icon path={mdCalendarMonth} size={14} />
                            <span className="truncate">{formatInfoDate(item.endAt)}</span>
                        </div>
                    </div>
                </div>
            </article>
        </button>
    );
}

export default function InformationClient() {
    const { t } = useI18n();
    const { serverSource, hasHydratedThemeSettings } = useTheme();
    const { translations } = useTranslation();
    const server: InformationServer = normalizeInformationServer(serverSource);
    const latestLoadRef = useRef(0);
    const loadedServerRef = useRef<InformationServer | null>(null);
    const [items, setItems] = useState<InformationItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [tagFilter, setTagFilter] = useState(ALL_FILTER);
    const [typeFilter, setTypeFilter] = useState(ALL_FILTER);
    const [statusFilter, setStatusFilter] = useState<typeof ALL_FILTER | InformationStatus>(ALL_FILTER);
    const [sortBy, setSortBy] = useState<SortKey>("displayOrder");
    const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
    const [now, setNow] = useState(() => Date.now());
    const [selectedItem, setSelectedItem] = useState<InformationItem | null>(null);
    const [filtersInitialized, setFiltersInitialized] = useState(false);
    const { displayCount, loadMore } = useScrollRestore({
        storageKey: "information",
        defaultDisplayCount: 24,
        increment: 24,
        resetKey: filtersInitialized ? JSON.stringify([searchQuery, tagFilter, typeFilter, statusFilter, sortBy, sortOrder]) : null,
    });

    // The address has the filters: a reload, or a link, shows the same announcements.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const oneOf = <T extends string>(name: string, known: readonly T[], fallback: NoInfer<T>): T => {
            const value = params.get(name) as T | null;
            return value && known.includes(value) ? value : fallback;
        };
        setSearchQuery(params.get("search") ?? "");
        setTagFilter(params.get("tag") || ALL_FILTER);
        setTypeFilter(params.get("type") || ALL_FILTER);
        setStatusFilter(oneOf<typeof ALL_FILTER | InformationStatus>("status", [ALL_FILTER, ...STATUS_ORDER], ALL_FILTER));
        setSortBy(oneOf("sortBy", SORT_KEYS, "displayOrder"));
        setSortOrder(oneOf<SortOrder>("sortOrder", ["asc", "desc"], "desc"));
        setFiltersInitialized(true);
    }, []);
    // The menu's link to this very page empties the address but not the filters: written again then.
    const address = useSearchParams().toString();
    useEffect(() => {
        if (!filtersInitialized) return;
        const params = new URLSearchParams(window.location.search);
        const write = (name: string, value: string, fallback: string) => {
            if (value && value !== fallback) params.set(name, value);
            else params.delete(name);
        };
        write("search", searchQuery.trim(), "");
        write("tag", tagFilter, ALL_FILTER);
        write("type", typeFilter, ALL_FILTER);
        write("status", statusFilter, ALL_FILTER);
        write("sortBy", sortBy, "displayOrder");
        write("sortOrder", sortOrder, "desc");
        replaceCurrentUrlSearchParams(params);
    }, [address, filtersInitialized, searchQuery, tagFilter, typeFilter, statusFilter, sortBy, sortOrder]);

    const loadInformation = useCallback(async (targetServer: InformationServer) => {
        // Only the latest load may touch the list: a slower answer for the server shown before
        // would otherwise replace it.
        const load = ++latestLoadRef.current;
        setLoading(true);
        setError(null);
        try {
            const list = await fetchInformationList(targetServer);
            if (load !== latestLoadRef.current) return;
            setItems(list);
        } catch (loadError) {
            if (load !== latestLoadRef.current) return;
            setItems([]);
            setError(loadError instanceof Error ? loadError.message : String(loadError));
        } finally {
            if (load === latestLoadRef.current) setLoading(false);
        }
    }, []);

    useEffect(() => {
        // The saved server is only known once the theme settings hydrate; before that serverSource
        // is the default, and loading it would fetch a list the page is about to drop.
        if (!hasHydratedThemeSettings) return;
        // Another server has tags and types of its own; the first one keeps what the address asked for.
        if (loadedServerRef.current !== null && loadedServerRef.current !== server) {
            setTagFilter(ALL_FILTER);
            setTypeFilter(ALL_FILTER);
            setStatusFilter(ALL_FILTER);
        }
        loadedServerRef.current = server;
        void loadInformation(server);
    }, [hasHydratedThemeSettings, loadInformation, server]);

    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    const tagOptions = useMemo(() => {
        const tags = [...new Set(items.map((item) => item.informationTag).filter(Boolean))];
        return tags.sort((a, b) => {
            const aIndex = TAG_ORDER.indexOf(a);
            const bIndex = TAG_ORDER.indexOf(b);
            if (aIndex !== -1 || bIndex !== -1) return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
            return a.localeCompare(b);
        });
    }, [items]);

    const typeOptions = useMemo(() => {
        const types = [...new Set(items.map((item) => item.informationType).filter(Boolean))];
        return types.sort((a, b) => {
            const aIndex = TYPE_ORDER.indexOf(a);
            const bIndex = TYPE_ORDER.indexOf(b);
            if (aIndex !== -1 || bIndex !== -1) return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
            return a.localeCompare(b);
        });
    }, [items]);

    const filteredItems = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        const normalizedSortOrder = sortOrder === "asc" ? 1 : -1;
        const titleTranslations = translations?.information?.title;

        return items
            .filter((item) => {
                const status = getInformationStatus(item, now);
                if (tagFilter !== ALL_FILTER && item.informationTag !== tagFilter) return false;
                if (typeFilter !== ALL_FILTER && item.informationType !== typeFilter) return false;
                if (statusFilter !== ALL_FILTER && status !== statusFilter) return false;
                if (!query) return true;

                const haystack = [
                    item.id,
                    item.title,
                    titleTranslations?.[item.title],
                    item.informationTag,
                    item.informationType,
                    item.platform,
                    item.channels,
                ].filter(Boolean).join(" ").toLowerCase();
                return haystack.includes(query);
            })
            .sort((a, b) => {
                const valueOf = (item: InformationItem) => {
                    if (sortBy === "endAt") return item.endAt || Number.MAX_SAFE_INTEGER;
                    return Number(item[sortBy] || 0);
                };
                const primary = (valueOf(a) - valueOf(b)) * normalizedSortOrder;
                if (primary !== 0) return primary;
                return (Number(a.startAt || 0) - Number(b.startAt || 0)) * -1;
            });
    }, [items, now, searchQuery, sortBy, sortOrder, statusFilter, tagFilter, translations, typeFilter]);

    const hasActiveFilters = searchQuery.trim() !== "" || tagFilter !== ALL_FILTER || typeFilter !== ALL_FILTER || statusFilter !== ALL_FILTER || sortBy !== "displayOrder" || sortOrder !== "desc";

    const resetFilters = () => {
        setSearchQuery("");
        setTagFilter(ALL_FILTER);
        setTypeFilter(ALL_FILTER);
        setStatusFilter(ALL_FILTER);
        setSortBy("displayOrder");
        setSortOrder("desc");
    };

    const sortOptions = [
        { id: "displayOrder", label: t("page.information.sort.displayOrder") },
        { id: "startAt", label: t("common.filter.sortByStartAt") },
        { id: "endAt", label: t("common.filter.sortByEndAt") },
        { id: "id", label: t("common.filter.sortById") },
    ];

    return (
        <MainLayout>
            <PageContainer wide>
                <PageHeader
                    eyebrow={t("page.information.badge")}
                    title={t("page.information.title")}
                    highlight={t("page.information.titleHighlight")}
                    description={t("page.information.description")}
                />

                <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[20rem_minmax(0,1fr)]">
                    <aside className="lg:sticky lg:top-24 lg:self-start">
                        <BaseFilters
                            variant="card"
                            title={t("page.information.filterTitle")}
                            filteredCount={filteredItems.length}
                            totalCount={items.length}
                            countUnit={t("page.information.countUnit")}
                            searchQuery={searchQuery}
                            onSearchChange={setSearchQuery}
                            searchPlaceholder={t("page.information.searchPlaceholder")}
                            sortOptions={sortOptions}
                            sortBy={sortBy}
                            sortOrder={sortOrder}
                            onSortChange={(nextSortBy, nextSortOrder) => {
                                setSortBy(nextSortBy as SortKey);
                                setSortOrder(nextSortOrder);
                            }}
                            hasActiveFilters={hasActiveFilters}
                            onReset={resetFilters}
                        >
                            <FilterSection label={t("page.information.statusFilter")}> 
                                <div className="flex flex-wrap gap-2">
                                    <FilterButton selected={statusFilter === ALL_FILTER} onClick={() => setStatusFilter(ALL_FILTER)}>
                                        {t("common.filter.all")}
                                    </FilterButton>
                                    {STATUS_ORDER.map((status) => (
                                        <FilterButton key={status} selected={statusFilter === status} onClick={() => setStatusFilter(status)}>
                                            {t(`page.information.status.${status}`)}
                                        </FilterButton>
                                    ))}
                                </div>
                            </FilterSection>

                            <FilterSection label={t("page.information.tagFilter")}> 
                                <div className="flex flex-wrap gap-2">
                                    <FilterButton selected={tagFilter === ALL_FILTER} onClick={() => setTagFilter(ALL_FILTER)}>
                                        {t("common.filter.all")}
                                    </FilterButton>
                                    {tagOptions.map((tag) => (
                                        <FilterButton key={tag} selected={tagFilter === tag} onClick={() => setTagFilter(tag)}>
                                            {getMessageFallback(t, `page.information.tags.${tag}`, tag)}
                                        </FilterButton>
                                    ))}
                                </div>
                            </FilterSection>

                            <FilterSection label={t("page.information.typeFilter")}> 
                                <div className="flex flex-wrap gap-2">
                                    <FilterButton selected={typeFilter === ALL_FILTER} onClick={() => setTypeFilter(ALL_FILTER)}>
                                        {t("common.filter.all")}
                                    </FilterButton>
                                    {typeOptions.map((type) => (
                                        <FilterButton key={type} selected={typeFilter === type} onClick={() => setTypeFilter(type)}>
                                            {getMessageFallback(t, `page.information.types.${type}`, type)}
                                        </FilterButton>
                                    ))}
                                </div>
                            </FilterSection>
                        </BaseFilters>
                    </aside>

                    <section className="min-w-0">
                        {loading ? (
                            <InformationSkeleton />
                        ) : error ? (
                            <ErrorState message={error} onRetry={() => void loadInformation(server)} />
                        ) : filteredItems.length === 0 ? (
                            <EmptyState />
                        ) : (
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                                {filteredItems.slice(0, displayCount).map((item) => (
                                    <InformationCard
                                        key={`${server}-${item.id}`}
                                        item={item}
                                        server={server}
                                        now={now}
                                        onOpen={setSelectedItem}
                                    />
                                ))}
                            </div>
                        )}
                        {!loading && !error && (
                            <LoadMore
                                label={t("page.information.loadMore")}
                                shown={Math.min(displayCount, filteredItems.length)}
                                total={filteredItems.length}
                                onLoadMore={loadMore}
                                allLoadedLabel={t("page.information.allLoaded", { count: filteredItems.length })}
                            />
                        )}
                    </section>
                </div>
            </PageContainer>
            <AnnouncementModal
                item={selectedItem}
                server={server}
                onClose={() => setSelectedItem(null)}
            />
        </MainLayout>
    );
}
