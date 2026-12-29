"use client";
import { Suspense, useCallback, useDeferredValue, useMemo, useState } from "react";
import MainLayout from "@/components/MainLayout";
import BaseFilters, { FilterButton, FilterSection } from "@/components/common/BaseFilters";
import ImagePreviewModal from "@/components/common/ImagePreviewModal";
import { ServerRegionLabel } from "@/components/common/ServerRegion";
import {
    Button, Card, EmptyState, ErrorState, LoadMore, LoadingState, PageContainer, PageHeader, cn,
} from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import { useQuickFilter } from "@/contexts/QuickFilterContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useScrollRestore } from "@/hooks/useScrollRestore";
import { useUrlFilters } from "@/hooks/useUrlFilters";
import { getAssetLine, type AssetLine } from "@/lib/assets";
import {
    BACKGROUND_PREFIXES,
    BACKGROUND_REGIONS,
    DEFAULT_BACKGROUND_REGION,
    getBackgroundSearchText,
    getBackgroundWebpUrl,
    isBackgroundCategory,
    isBackgroundPrefix,
    normalizeBackgroundRegion,
    useBackgroundCatalog,
    type BackgroundCategory,
    type BackgroundEntry,
    type BackgroundPrefix,
    type BackgroundRegion,
} from "@/lib/backgrounds";
import { textMatches } from "@/lib/search-match";

const NO_FILTERS = { search: "", category: "all", prefix: "", server: DEFAULT_BACKGROUND_REGION as string };

type CategoryFilter = "all" | BackgroundCategory;

const CATEGORY_FILTERS: readonly CategoryFilter[] = ["all", "scene", "cg", "other"];

const CATEGORY_LABEL_KEYS: Record<CategoryFilter, string> = {
    all: "page.backgrounds.categories.all",
    scene: "page.backgrounds.categories.scene",
    cg: "page.backgrounds.categories.cg",
    other: "page.backgrounds.categories.other",
};

function BackgroundPreview({ entry, region, line, onClose }: {
    entry: BackgroundEntry | null;
    region: BackgroundRegion;
    line: AssetLine;
    onClose: () => void;
}) {
    const { t } = useI18n();

    return (
        <ImagePreviewModal
            isOpen={entry !== null}
            onClose={onClose}
            title={entry ? t("page.backgrounds.preview.title", { id: entry.id }) : ""}
            imageUrl={entry ? getBackgroundWebpUrl(entry.id, region, line) : ""}
            alt={entry ? t("page.backgrounds.preview.alt", { id: entry.id }) : ""}
            fileName={entry ? `${entry.id}.png` : "background.png"}
        />
    );
}

function BackgroundsContent() {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const line = getAssetLine(assetSource);

    const { filters, setFilters, ready } = useUrlFilters("backgrounds_filters", NO_FILTERS);
    const region = normalizeBackgroundRegion(filters.server);
    const category: CategoryFilter = isBackgroundCategory(filters.category) ? filters.category : "all";
    const prefix: BackgroundPrefix | "" = isBackgroundPrefix(filters.prefix) ? filters.prefix : "";
    const searchQuery = filters.search;
    const deferredSearch = useDeferredValue(searchQuery.trim());
    const [selected, setSelected] = useState<BackgroundEntry | null>(null);

    const { state, retry } = useBackgroundCatalog(region, line);
    const catalog = state.status === "ready" ? state.catalog : null;

    const { displayCount, loadMore } = useScrollRestore({
        storageKey: "backgrounds",
        defaultDisplayCount: 48,
        increment: 48,
        resetKey: ready ? JSON.stringify(filters) : null,
    });

    const filtered = useMemo(() => {
        if (!catalog) return [];
        return catalog.entries.filter(entry => {
            if (category !== "all" && entry.category !== category) return false;
            if (prefix && entry.prefix !== prefix) return false;
            return !deferredSearch || textMatches(getBackgroundSearchText(entry), deferredSearch);
        });
    }, [catalog, category, prefix, deferredSearch]);
    const displayed = useMemo(() => filtered.slice(0, displayCount), [filtered, displayCount]);

    const prefixChips = useMemo(() => {
        if (!catalog) return [];
        const present = [...BACKGROUND_PREFIXES, "other" as const];
        return present.flatMap(item => {
            const count = catalog.counts.byPrefix[item] ?? 0;
            return count > 0 ? [{ prefix: item, count }] : [];
        });
    }, [catalog]);

    const hasActiveFilters = Boolean(searchQuery.trim() || category !== "all" || prefix);
    const clearFilters = useCallback(() => setFilters({ search: "", category: "all", prefix: "" }), [setFilters]);

    const quickFilterContent = useMemo(() => (
        <BaseFilters
            filteredCount={filtered.length}
            totalCount={catalog?.counts.total ?? 0}
            countUnit={t("page.backgrounds.countUnit")}
            searchQuery={searchQuery}
            onSearchChange={search => setFilters({ search })}
            searchPlaceholder={t("page.backgrounds.searchPlaceholder")}
            hasActiveFilters={hasActiveFilters}
            onReset={clearFilters}
        >
            <FilterSection label={t("page.backgrounds.serverLabel")}>
                <div className="flex flex-wrap gap-2">
                    {BACKGROUND_REGIONS.map(item => (
                        <FilterButton
                            key={item}
                            selected={region === item}
                            onClick={() => setFilters({ server: item })}
                        >
                            <ServerRegionLabel server={item} />
                        </FilterButton>
                    ))}
                </div>
            </FilterSection>

            <FilterSection label={t("page.backgrounds.categoryLabel")}>
                <div className="flex flex-wrap gap-2">
                    {CATEGORY_FILTERS.map(item => {
                        const count = catalog ? (item === "all" ? catalog.counts.total : catalog.counts.byCategory[item]) : undefined;
                        if (item === "other" && count === 0) return null;
                        return (
                            <FilterButton
                                key={item}
                                selected={category === item}
                                onClick={() => setFilters({ category: item })}
                            >
                                {t(CATEGORY_LABEL_KEYS[item])}
                                {count !== undefined && <span className="ml-1 type-label-s opacity-70">{count}</span>}
                            </FilterButton>
                        );
                    })}
                </div>
            </FilterSection>

            {prefixChips.length > 0 && (
                <FilterSection label={t("page.backgrounds.prefixLabel")}>
                    <div className="flex flex-wrap gap-2">
                        <FilterButton selected={prefix === ""} onClick={() => setFilters({ prefix: "" })}>
                            {t("page.backgrounds.prefixAll")}
                        </FilterButton>
                        {prefixChips.map(item => (
                            <FilterButton
                                key={item.prefix}
                                selected={prefix === item.prefix}
                                onClick={() => setFilters({ prefix: prefix === item.prefix ? "" : item.prefix })}
                            >
                                <span className="font-mono">
                                    {item.prefix === "other" ? t(CATEGORY_LABEL_KEYS.other) : item.prefix}
                                </span>
                                <span className="ml-1 type-label-s opacity-70">{item.count}</span>
                            </FilterButton>
                        ))}
                    </div>
                </FilterSection>
            )}
        </BaseFilters>
    ), [catalog, category, clearFilters, filtered.length, hasActiveFilters, prefix, prefixChips, region, searchQuery, setFilters, t]);

    useQuickFilter(t("page.backgrounds.filterTitle"), quickFilterContent, [quickFilterContent, t]);

    return (
        <PageContainer wide>
            <PageHeader
                eyebrow={t("page.backgrounds.badge")}
                title={t("page.backgrounds.title")}
                highlight={t("page.backgrounds.titleHighlight")}
                description={t("page.backgrounds.description")}
            />

            {state.status === "error" && (
                <ErrorState
                    className="mb-6"
                    title={t("page.backgrounds.loadFailed")}
                    message={state.message}
                    retryLabel={t("common.action.retry")}
                    onRetry={retry}
                />
            )}

            {state.status === "loading" ? (
                <LoadingState label={t("page.backgrounds.loadingCatalog")} />
            ) : catalog && filtered.length === 0 ? (
                <EmptyState
                    title={t("common.state.noResult")}
                    action={hasActiveFilters ? (
                        <Button variant="tonal" onClick={clearFilters}>{t("page.backgrounds.clearFilters")}</Button>
                    ) : undefined}
                />
            ) : catalog ? (
                <>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-3">
                        {displayed.map(entry => (
                            <Card
                                key={entry.id}
                                variant="elevated"
                                onClick={() => setSelected(entry)}
                                data-shortcut-item="true"
                                aria-label={t("page.backgrounds.openPreview", { id: entry.id })}
                                title={entry.id}
                                className="min-w-0 cursor-zoom-in overflow-hidden p-0"
                            >
                                <div className="aspect-[16/10] w-full overflow-hidden bg-surface-container-highest">
                                    <img
                                        src={getBackgroundWebpUrl(entry.id, region, line)}
                                        alt=""
                                        loading="lazy"
                                        decoding="async"
                                        className="h-full w-full object-cover"
                                    />
                                </div>
                                <div className="flex min-w-0 items-center justify-between gap-2 px-3 py-2">
                                    <span className="min-w-0 truncate font-mono type-label-m text-on-surface">{entry.id}</span>
                                    <span className={cn(
                                        "shrink-0 rounded-md3-xs px-1.5 py-0.5 type-label-s",
                                        entry.category === "cg" ? "bg-tertiary-container text-on-tertiary-container" : "bg-secondary-container text-on-secondary-container",
                                    )}>
                                        {t(CATEGORY_LABEL_KEYS[entry.category])}
                                    </span>
                                </div>
                            </Card>
                        ))}
                    </div>
                    <LoadMore
                        label={t("page.backgrounds.loadMore")}
                        shown={displayed.length}
                        total={filtered.length}
                        onLoadMore={loadMore}
                        allLoadedLabel={t("page.backgrounds.allLoaded", { count: filtered.length })}
                    />
                </>
            ) : null}

            <BackgroundPreview entry={selected} region={region} line={line} onClose={() => setSelected(null)} />
        </PageContainer>
    );
}

export default function BackgroundsClient() {
    const { t } = useI18n();

    return (
        <MainLayout>
            <Suspense fallback={<LoadingState className="min-h-[50vh]" label={t("page.backgrounds.loadingFallback")} />}>
                <BackgroundsContent />
            </Suspense>
        </MainLayout>
    );
}
