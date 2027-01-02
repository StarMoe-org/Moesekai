"use client";
import { useState, useEffect, useMemo, Suspense } from "react";
import Image from "next/image";
import MainLayout from "@/components/MainLayout";
import BaseFilters from "@/components/common/BaseFilters";
import { useI18n } from "@/contexts/I18nContext";
import ResetFiltersButton from "@/components/common/ResetFiltersButton";
import { useScrollRestore } from "@/hooks/useScrollRestore";
import { useUrlFilters } from "@/hooks/useUrlFilters";
import { useMangaView } from "@/hooks/useMangaView";
import type { MangaEntry } from "@/types/manga";
import { getMangaImageUrl } from "@/lib/assets";
import { fetchMangaCatalog, mangaEpisodeLabel, pickMangaLanguage } from "@/lib/manga-catalog";
import { useQuickFilter } from "@/contexts/QuickFilterContext";
import { Card, EmptyState, ErrorState, LoadMore, LoadingState, PageContainer, PageHeader } from "@/components/md3";
import { useGridReflowAnimation } from "@/hooks/useGridReflowAnimation";
import { matchesSearch } from "@/lib/search-match";

const NO_FILTERS = { search: "", sortOrder: "desc" };

// ==================== Component ====================

function MangaContent() {
    const { t, formatDate, locale } = useI18n();
    const preferredLanguage = useMangaView(locale) === "jp" ? "jp" : "cn";
    const gridRef = useGridReflowAnimation<HTMLDivElement>();

    const [mangas, setMangas] = useState<MangaEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const { filters, setFilters, ready } = useUrlFilters("manga_filters", NO_FILTERS);
    const sortOrder = filters.sortOrder === "asc" ? "asc" : "desc";
    const searchQuery = filters.search;

    // Pagination with scroll restore — 12 per batch
    const { displayCount, loadMore } = useScrollRestore({
        storageKey: "manga",
        defaultDisplayCount: 12,
        increment: 12,
        resetKey: ready ? JSON.stringify(filters) : null,
    });

    // Fetch mangas data
    useEffect(() => {
        async function fetchMangas() {
            try {
                setIsLoading(true);
                setMangas(await fetchMangaCatalog());
                setError(null);
            } catch (err) {
                console.error("Error fetching mangas:", err);
                setError(err instanceof Error ? err.message : t("page.manga.unknownError"));
            } finally {
                setIsLoading(false);
            }
        }
        fetchMangas();
    }, [t]);

    // Filter and sort — supports searching by title AND episode number
    const filteredMangas = useMemo(() => {
        let result = [...mangas];

        if (searchQuery.trim()) {
            result = result.filter((m) => matchesSearch(searchQuery, [m.editions.cn?.title, m.editions.jp?.title, mangaEpisodeLabel(m, t)], { id: m.series ? undefined : m.number }));
        }

        // The catalog comes oldest first.
        if (sortOrder === "desc") result.reverse();

        return result;
    }, [mangas, searchQuery, sortOrder, t]);

    // Displayed mangas
    const displayedMangas = useMemo(() => {
        return filteredMangas.slice(0, displayCount);
    }, [filteredMangas, displayCount]);

    const quickFilterContent = (
        <BaseFilters
            filteredCount={filteredMangas.length}
            totalCount={mangas.length}
            countUnit={t("page.manga.countUnit")}
            searchQuery={searchQuery}
            onSearchChange={(search) => setFilters({ search })}
            searchPlaceholder={t("page.manga.searchPlaceholder")}
            sortOptions={[{ id: "id", label: t("page.manga.sortLabelEpisode") }]}
            sortBy="id"
            sortOrder={sortOrder}
            onSortChange={(_: string, order: "asc" | "desc") => setFilters({ sortOrder: order })}
            hasActiveFilters={Boolean(searchQuery.trim())}
            onReset={() => setFilters({ search: "" })}
        />
    );

    useQuickFilter(t("page.manga.filterTitle"), quickFilterContent, [
        searchQuery,
        sortOrder,
        filteredMangas.length,
        mangas.length,
        t,
    ]);

    return (
        <PageContainer>
            <PageHeader
                eyebrow={t("page.manga.badge")}
                title={t("page.manga.title")}
                highlight={t("page.manga.titleHighlight")}
                description={t("page.manga.description")}
            />

            {/* Error State */}
            {error && (
                <ErrorState className="mb-6" title={t("page.manga.loadFailed")} message={error} retryLabel={t("common.action.retry")} />
            )}

            {/* Grid. Filters live in the global FilterDrawer (registered
                above via useQuickFilter), so the page body is a single column. */}
            <div className="min-w-0">
                {isLoading ? (
                    <LoadingState />
                ) : filteredMangas.length === 0 && !error ? (
                    <EmptyState title={t("common.state.noResult")} action={<ResetFiltersButton />} />
                ) : (
                    <>
                        <div ref={gridRef} className="relative grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
                            {displayedMangas.map((manga) => {
                                const language = pickMangaLanguage(manga, preferredLanguage);
                                const edition = manga.editions[language]!;
                                return (
                                    <Card
                                        variant="elevated"
                                        key={manga.id}
                                        href={`/manga/${manga.id}`}
                                        data-shortcut-item="true"
                                        className="group"
                                    >
                                        {/* Thumbnail: crop top portion of vertical manga */}
                                        <div className="relative aspect-square overflow-hidden bg-surface-container">
                                            <Image
                                                src={getMangaImageUrl(edition.image)}
                                                alt={edition.title}
                                                fill
                                                className="object-cover object-top"
                                                unoptimized
                                            />
                                        </div>
                                        <div className="p-4">
                                            <div className="line-clamp-1 type-title-s text-on-surface" lang={language === "jp" ? "ja" : "zh-CN"}>
                                                {edition.title}
                                            </div>
                                            <div className="mt-3 flex items-center justify-between gap-2 type-label-s text-on-surface-variant">
                                                <span className="truncate rounded-md3-sm bg-secondary-container px-2 py-0.5 text-on-secondary-container">
                                                    {mangaEpisodeLabel(manga, t)}
                                                </span>
                                                {manga.editions.cn ? (
                                                    edition.date !== null && (
                                                        <span className="shrink-0">
                                                            {formatDate(edition.date * 1000, {
                                                                year: "numeric",
                                                                month: "2-digit",
                                                                day: "2-digit",
                                                            })}
                                                        </span>
                                                    )
                                                ) : (
                                                    <span className="shrink-0">{t("page.manga.originalOnly")}</span>
                                                )}
                                            </div>
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>

                        {/* Load More */}
                        <LoadMore
                            label={t("page.manga.loadMore")}
                            shown={displayedMangas.length}
                            total={filteredMangas.length}
                            onLoadMore={loadMore}
                            allLoadedLabel={t("page.manga.allLoaded", { count: filteredMangas.length })}
                        />
                    </>
                )}
            </div>
        </PageContainer>
    );
}

export default function MangaClient() {
    const { t } = useI18n();

    return (
        <MainLayout>
            <Suspense fallback={<LoadingState className="min-h-[50vh]" label={t("page.manga.loadingFallback")} />}>
                <MangaContent />
            </Suspense>
        </MainLayout>
    );
}
