"use client";

import {
    memo,
    type RefObject,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import BaseFilters, { FilterButton, FilterSection } from "@/components/common/BaseFilters";
import CharacterFilter from "@/components/common/CharacterFilter";
import { Button, EmptyState, Icon, IconButton, LoadMore, cn } from "@/components/md3";
import {
    mdAdd,
    mdDownload,
    mdEmojiPeople,
    mdSearchOff,
    mdSwapHoriz,
} from "@/components/md3/icons";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import {
    downloadRawAtlasPng,
    formatChibiDisplayName,
    getCachedChibiThumbnail,
    requestChibiThumbnail,
} from "@/lib/chibi";
import { getCharacterName } from "@/lib/i18n";
import type { ChibiCatalogData, ChibiCatalogItem, ChibiFamily } from "@/types/chibi";
import { UNIT_DATA } from "@/types/types";

type FamilyFilter = "all" | ChibiFamily;
type SourceFilter = "all" | "jp" | "archive" | "extra";
type ThumbnailStatus = "idle" | "loading" | "ready" | "error";

const PAGE_SIZE = 10;
const INITIAL_VISIBLE_COUNT = PAGE_SIZE;
const LOAD_MORE_STEP = PAGE_SIZE;

type ObserveCardFn = (
    element: HTMLElement,
    callback: (isIntersecting: boolean) => void
) => () => void;

export interface ChibiCatalogPanelProps {
    catalog: ChibiCatalogData;
    assetSource: AssetSourceType;
    hasSelectedChibi: boolean;
    initialCharacterId?: number | null;
    scrollContainerRef?: RefObject<HTMLDivElement | null>;
    onAddChibi: (item: ChibiCatalogItem) => void;
    onReplaceSelected: (item: ChibiCatalogItem) => void;
    onNotify: (message: string) => void;
}

interface ChibiCatalogCardProps {
    item: ChibiCatalogItem;
    assetSource: AssetSourceType;
    hasSelectedChibi: boolean;
    isDownloading: boolean;
    isAnyDownloading: boolean;
    observeCard: ObserveCardFn;
    onAddChibi: (item: ChibiCatalogItem) => void;
    onReplaceSelected: (item: ChibiCatalogItem) => void;
    onDownloadAtlas: (item: ChibiCatalogItem) => void;
}

const ChibiCatalogCard = memo(function ChibiCatalogCard({
    item,
    assetSource,
    hasSelectedChibi,
    isDownloading,
    isAnyDownloading,
    observeCard,
    onAddChibi,
    onReplaceSelected,
    onDownloadAtlas,
}: ChibiCatalogCardProps) {
    const { t } = useI18n();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const isIntersectingRef = useRef(false);

    const [thumbState, setThumbState] = useState<{
        source: AssetSourceType;
        url: string | null;
        status: ThumbnailStatus;
    }>(() => {
        const cached = getCachedChibiThumbnail(item, assetSource);
        return {
            source: assetSource,
            url: cached,
            status: cached ? "ready" : "idle",
        };
    });

    // Reset state cleanly if assetSource changes while card remains mounted
    if (thumbState.source !== assetSource) {
        const cached = getCachedChibiThumbnail(item, assetSource);
        setThumbState({
            source: assetSource,
            url: cached,
            status: cached ? "ready" : "idle",
        });
    }

    const startThumbnailLoad = useCallback(() => {
        const cached = getCachedChibiThumbnail(item, assetSource);
        if (cached) {
            setThumbState({ source: assetSource, url: cached, status: "ready" });
            return;
        }
        if (abortRef.current) return;

        const controller = new AbortController();
        abortRef.current = controller;
        setThumbState((prev) =>
            prev.source === assetSource && (prev.status === "ready" || prev.status === "error")
                ? prev
                : { source: assetSource, url: null, status: "loading" }
        );

        void requestChibiThumbnail(item, assetSource, controller.signal)
            .then((url) => {
                if (abortRef.current === controller) {
                    abortRef.current = null;
                }
                if (controller.signal.aborted) return;
                if (url) {
                    setThumbState({ source: assetSource, url, status: "ready" });
                } else {
                    setThumbState({ source: assetSource, url: null, status: "error" });
                }
            })
            .catch(() => {
                if (abortRef.current === controller) {
                    abortRef.current = null;
                }
                if (controller.signal.aborted) return;
                setThumbState({ source: assetSource, url: null, status: "error" });
            });
    }, [item, assetSource]);

    const abortThumbnailLoad = useCallback(() => {
        if (!abortRef.current) return;
        abortRef.current.abort();
        abortRef.current = null;
        setThumbState((prev) =>
            prev.status === "loading" ? { source: assetSource, url: null, status: "idle" } : prev
        );
    }, [assetSource]);

    useEffect(() => {
        const el = cardRef.current;
        if (!el) return;

        const unobserve = observeCard(el, (isIntersecting) => {
            isIntersectingRef.current = isIntersecting;
            if (isIntersecting) {
                startThumbnailLoad();
            } else {
                abortThumbnailLoad();
            }
        });

        if (isIntersectingRef.current && thumbState.status === "idle") {
            startThumbnailLoad();
        }

        return () => {
            unobserve();
            abortThumbnailLoad();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [observeCard, startThumbnailLoad, abortThumbnailLoad]);

    const charName = item.characterId !== null ? getCharacterName(t, item.characterId) : null;
    const displayName = formatChibiDisplayName(item.modelName, charName);
    const showThumbnail = thumbState.status === "ready" && Boolean(thumbState.url);
    const showErrorFallback = thumbState.status === "error";

    return (
        <div
            ref={cardRef}
            className="flex flex-col overflow-hidden rounded-md3-md border border-outline-variant/70 bg-surface-card transition-colors duration-150 ease-md3-standard hover:border-outline hover:bg-surface-container/50"
        >
            {/* Main clickable preview + metadata area adds chibi to stage */}
            <button
                type="button"
                onClick={() => onAddChibi(item)}
                title={t("page.chibi.catalog.addToStage")}
                className="state-layer focus-ring flex flex-1 cursor-pointer flex-col p-2 pb-1.5 text-left"
            >
                {/* Assembled chibi preview box */}
                <div className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-md3-sm bg-surface-container p-1.5">
                    {showThumbnail && thumbState.url ? (
                        <img
                            src={thumbState.url}
                            alt={displayName}
                            decoding="async"
                            onError={() =>
                                setThumbState({ source: assetSource, url: null, status: "error" })
                            }
                            className="h-24 w-24 object-contain"
                        />
                    ) : showErrorFallback ? (
                        item.characterId !== null ? (
                            <img
                                src={getCharacterIconUrl(item.characterId)}
                                alt={displayName}
                                loading="lazy"
                                className="size-12 rounded-full bg-surface-container-highest object-cover"
                            />
                        ) : (
                            <span
                                aria-hidden
                                className="flex size-12 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant"
                            >
                                <Icon path={mdEmojiPeople} size={24} />
                            </span>
                        )
                    ) : (
                        <div className="relative flex h-full w-full items-center justify-center">
                            <div
                                aria-hidden
                                className="absolute inset-2 rounded-md3-sm bg-surface-container-high/80 motion-safe:animate-pulse"
                            />
                            {item.characterId !== null ? (
                                <img
                                    src={getCharacterIconUrl(item.characterId)}
                                    alt=""
                                    loading="lazy"
                                    className="relative size-8 rounded-full bg-surface-container-highest object-cover opacity-55"
                                />
                            ) : (
                                <span
                                    aria-hidden
                                    className="relative flex size-8 items-center justify-center rounded-full bg-surface-container-highest text-on-surface-variant opacity-55"
                                >
                                    <Icon path={mdEmojiPeople} size={18} />
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* Name, badges, and model code */}
                <div className="mt-1.5 min-w-0 w-full">
                    <p className="truncate type-label-l text-on-surface" title={displayName}>
                        {displayName}
                    </p>
                    <p
                        className="truncate font-mono type-label-s text-on-surface-variant"
                        title={item.modelName}
                    >
                        {item.modelName}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span
                            className={cn(
                                "inline-flex items-center rounded-md3-xs px-1.5 py-0.5 type-label-s",
                                item.family === "v2"
                                    ? "bg-primary-container text-on-primary-container"
                                    : item.family === "mob"
                                      ? "bg-tertiary-container text-on-tertiary-container"
                                      : "bg-surface-container-high text-on-surface-variant"
                            )}
                        >
                            {t(`page.chibi.catalog.badges.${item.family}`)}
                        </span>
                        {item.isArchive && (
                            <span className="inline-flex items-center rounded-md3-xs bg-secondary-container px-1.5 py-0.5 type-label-s text-on-secondary-container">
                                {t("page.chibi.catalog.badges.archive", {
                                    region: item.sourceRegion.toUpperCase(),
                                })}
                            </span>
                        )}
                        {item.isExtra && (
                            <span className="inline-flex items-center rounded-md3-xs bg-surface-container-high px-1.5 py-0.5 type-label-s text-on-surface-variant">
                                {t("page.chibi.catalog.badges.extra")}
                            </span>
                        )}
                    </div>
                </div>
            </button>

            {/* Footer action bar */}
            <div className="flex items-center justify-between gap-1 border-t border-outline-variant/50 px-1.5 py-1">
                {item.characterId !== null ? (
                    <img
                        src={getCharacterIconUrl(item.characterId)}
                        alt=""
                        loading="lazy"
                        className="ml-0.5 size-5 shrink-0 rounded-full bg-surface-container-highest object-cover"
                    />
                ) : (
                    <span
                        aria-hidden
                        className="ml-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant"
                    >
                        <Icon path={mdEmojiPeople} size={14} />
                    </span>
                )}

                <div className="flex items-center gap-0.5">
                    <IconButton
                        icon={mdAdd}
                        size="xs"
                        variant="tonal"
                        label={t("page.chibi.catalog.addToStage")}
                        onClick={() => onAddChibi(item)}
                    />
                    {hasSelectedChibi && (
                        <IconButton
                            icon={mdSwapHoriz}
                            size="xs"
                            label={t("page.chibi.catalog.replaceSelected")}
                            onClick={() => onReplaceSelected(item)}
                        />
                    )}
                    <IconButton
                        icon={mdDownload}
                        size="xs"
                        disabled={isAnyDownloading}
                        label={t(
                            isDownloading
                                ? "page.chibi.catalog.downloadingAtlas"
                                : "page.chibi.catalog.downloadAtlas"
                        )}
                        onClick={() => onDownloadAtlas(item)}
                    />
                </div>
            </div>
        </div>
    );
});

export function ChibiCatalogPanel({
    catalog,
    assetSource,
    hasSelectedChibi,
    initialCharacterId = null,
    scrollContainerRef,
    onAddChibi,
    onReplaceSelected,
    onNotify,
}: ChibiCatalogPanelProps) {
    const { t } = useI18n();

    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCharacters, setSelectedCharacters] = useState<number[]>(() =>
        initialCharacterId !== null ? [initialCharacterId] : []
    );
    const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>(() => {
        if (initialCharacterId === null) return [];
        const unit = UNIT_DATA.find((u) => u.charIds.includes(initialCharacterId));
        return unit ? [unit.id] : [];
    });
    const [unmatchedOnly, setUnmatchedOnly] = useState(false);
    const [familyFilter, setFamilyFilter] = useState<FamilyFilter>("all");
    const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
    const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_COUNT);
    const [downloadingModel, setDownloadingModel] = useState<string | null>(null);

    // Track whether the side panel itself is the active scrollport (desktop @4xl) vs window scroll (mobile)
    const [useInnerScrollRoot, setUseInnerScrollRoot] = useState(false);
    useEffect(() => {
        const scrollEl = scrollContainerRef?.current;
        if (!scrollEl) {
            setUseInnerScrollRoot(false);
            return;
        }
        const checkScrollable = () => {
            const overflowY = window.getComputedStyle(scrollEl).overflowY;
            setUseInnerScrollRoot(overflowY === "auto" || overflowY === "scroll");
        };
        checkScrollable();
        if (typeof ResizeObserver === "undefined") {
            window.addEventListener("resize", checkScrollable);
            return () => window.removeEventListener("resize", checkScrollable);
        }
        const ro = new ResizeObserver(checkScrollable);
        ro.observe(scrollEl);
        return () => ro.disconnect();
    }, [scrollContainerRef]);

    // Single shared IntersectionObserver for all catalog preview cards
    const observerRef = useRef<IntersectionObserver | null>(null);
    const observerCallbacksRef = useRef<Map<Element, (isIntersecting: boolean) => void>>(new Map());

    useEffect(() => {
        if (typeof IntersectionObserver === "undefined") return;
        const root = useInnerScrollRoot ? (scrollContainerRef?.current ?? null) : null;
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    observerCallbacksRef.current.get(entry.target)?.(entry.isIntersecting);
                }
            },
            {
                root,
                rootMargin: "150px 0px",
                threshold: 0,
            }
        );
        observerRef.current = observer;
        for (const el of observerCallbacksRef.current.keys()) {
            observer.observe(el);
        }

        return () => {
            observer.disconnect();
            if (observerRef.current === observer) {
                observerRef.current = null;
            }
        };
    }, [scrollContainerRef, useInnerScrollRoot]);

    const observeCard = useCallback<ObserveCardFn>((element, callback) => {
        observerCallbacksRef.current.set(element, callback);
        if (observerRef.current) {
            observerRef.current.observe(element);
        } else if (typeof IntersectionObserver === "undefined") {
            callback(true);
        }
        return () => {
            observerCallbacksRef.current.delete(element);
            observerRef.current?.unobserve(element);
        };
    }, []);

    const hasActiveFilters =
        searchQuery.trim().length > 0 ||
        selectedCharacters.length > 0 ||
        selectedUnitIds.length > 0 ||
        unmatchedOnly ||
        familyFilter !== "all" ||
        sourceFilter !== "all";

    const resetFilters = useCallback(() => {
        setSearchQuery("");
        setSelectedCharacters([]);
        setSelectedUnitIds([]);
        setUnmatchedOnly(false);
        setFamilyFilter("all");
        setSourceFilter("all");
        setVisibleLimit(INITIAL_VISIBLE_COUNT);
    }, []);

    const handleCharacterChange = useCallback((chars: number[]) => {
        setSelectedCharacters(chars);
        if (chars.length > 0) setUnmatchedOnly(false);
        setVisibleLimit(INITIAL_VISIBLE_COUNT);
    }, []);

    const handleUnitIdsChange = useCallback((units: string[]) => {
        setSelectedUnitIds(units);
        if (units.length > 0) setUnmatchedOnly(false);
        setVisibleLimit(INITIAL_VISIBLE_COUNT);
    }, []);

    const handleToggleUnmatchedOnly = useCallback(() => {
        const next = !unmatchedOnly;
        setUnmatchedOnly(next);
        if (next) {
            setSelectedCharacters([]);
            setSelectedUnitIds([]);
        }
        setVisibleLimit(INITIAL_VISIBLE_COUNT);
    }, [unmatchedOnly]);

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const selectedCharSet =
            selectedCharacters.length > 0 ? new Set(selectedCharacters) : null;

        return catalog.items.filter((item) => {
            if (familyFilter !== "all" && item.family !== familyFilter) {
                return false;
            }
            if (sourceFilter === "jp" && item.isArchive) return false;
            if (sourceFilter === "archive" && !item.isArchive) return false;
            if (sourceFilter === "extra" && !item.isExtra) return false;

            if (unmatchedOnly) {
                if (item.characterId !== null) return false;
            } else if (selectedCharSet) {
                if (item.characterId === null || !selectedCharSet.has(item.characterId)) {
                    return false;
                }
            }

            if (q) {
                const localizedChar = item.characterId
                    ? getCharacterName(t, item.characterId).toLowerCase()
                    : "";
                const displayName = formatChibiDisplayName(
                    item.modelName,
                    item.characterId ? getCharacterName(t, item.characterId) : null
                ).toLowerCase();
                if (
                    !item.modelName.toLowerCase().includes(q) &&
                    !item.costumeCode.toLowerCase().includes(q) &&
                    !localizedChar.includes(q) &&
                    !displayName.includes(q)
                ) {
                    return false;
                }
            }

            return true;
        });
    }, [
        catalog.items,
        familyFilter,
        sourceFilter,
        unmatchedOnly,
        selectedCharacters,
        searchQuery,
        t,
    ]);

    const visibleItems = useMemo(
        () => filteredItems.slice(0, visibleLimit),
        [filteredItems, visibleLimit]
    );

    const handleDownloadAtlas = useCallback(
        async (item: ChibiCatalogItem) => {
            if (downloadingModel) return;
            setDownloadingModel(item.modelName);
            try {
                await downloadRawAtlasPng(item.modelName, item.sourceRegion, assetSource);
                onNotify(t("page.chibi.export.exportSuccess"));
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                onNotify(t("page.chibi.export.exportFailed", { message }));
            } finally {
                setDownloadingModel(null);
            }
        },
        [assetSource, downloadingModel, onNotify, t]
    );

    const familyOptions: readonly { value: FamilyFilter; labelKey: string }[] = [
        { value: "all", labelKey: "page.chibi.catalog.families.all" },
        { value: "v2", labelKey: "page.chibi.catalog.families.v2" },
        { value: "main", labelKey: "page.chibi.catalog.families.main" },
        { value: "mob", labelKey: "page.chibi.catalog.families.mob" },
    ];

    const sourceOptions: readonly { value: SourceFilter; labelKey: string }[] = [
        { value: "all", labelKey: "page.chibi.catalog.sources.all" },
        { value: "jp", labelKey: "page.chibi.catalog.sources.jp" },
        { value: "archive", labelKey: "page.chibi.catalog.sources.archive" },
        { value: "extra", labelKey: "page.chibi.catalog.sources.extra" },
    ];

    return (
        <div className="flex flex-col gap-3">
            {/* Header row */}
            <div className="flex items-center justify-between gap-2">
                <h2 className="type-title-s text-on-surface">{t("page.chibi.catalog.title")}</h2>
                <div className="flex items-center gap-2">
                    <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 font-mono type-label-s text-on-surface-variant">
                        {t("page.chibi.catalog.count", {
                            shown: filteredItems.length,
                            total: catalog.counts.total,
                        })}
                    </span>
                    {hasActiveFilters && (
                        <Button variant="text" size="xs" onClick={resetFilters}>
                            {t("page.chibi.catalog.resetFilters")}
                        </Button>
                    )}
                </div>
            </div>

            {/* Shared BaseFilters + CharacterFilter */}
            <BaseFilters
                variant="plain"
                compact
                filteredCount={filteredItems.length}
                totalCount={0}
                searchQuery={searchQuery}
                onSearchChange={(value) => {
                    setSearchQuery(value);
                    setVisibleLimit(INITIAL_VISIBLE_COUNT);
                }}
                searchPlaceholder={t("page.chibi.catalog.searchPlaceholder")}
                hasActiveFilters={hasActiveFilters}
                onReset={resetFilters}
            >
                <CharacterFilter
                    selectedCharacters={selectedCharacters}
                    onCharacterChange={handleCharacterChange}
                    selectedUnitIds={selectedUnitIds}
                    onUnitIdsChange={handleUnitIdsChange}
                />

                {/* Family filter + unmatched staff shortcut */}
                <FilterSection label={t("page.chibi.catalog.familyLabel")}>
                    <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={t("page.chibi.catalog.familyLabel")}
                    >
                        {familyOptions.map((opt) => (
                            <FilterButton
                                key={opt.value}
                                selected={familyFilter === opt.value}
                                onClick={() => {
                                    setFamilyFilter(opt.value);
                                    setVisibleLimit(INITIAL_VISIBLE_COUNT);
                                }}
                                className="min-h-7 px-2.5 py-0.5 type-label-m"
                            >
                                {t(opt.labelKey)}
                            </FilterButton>
                        ))}
                        <FilterButton
                            selected={unmatchedOnly}
                            onClick={handleToggleUnmatchedOnly}
                            className="min-h-7 px-2.5 py-0.5 type-label-m"
                        >
                            {t("page.chibi.catalog.unmatchedCharacter")}
                        </FilterButton>
                    </div>
                </FilterSection>

                {/* Source filter */}
                <FilterSection label={t("page.chibi.catalog.sourceLabel")}>
                    <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={t("page.chibi.catalog.sourceLabel")}
                    >
                        {sourceOptions.map((opt) => (
                            <FilterButton
                                key={opt.value}
                                selected={sourceFilter === opt.value}
                                onClick={() => {
                                    setSourceFilter(opt.value);
                                    setVisibleLimit(INITIAL_VISIBLE_COUNT);
                                }}
                                className="min-h-7 px-2.5 py-0.5 type-label-m"
                            >
                                {t(opt.labelKey)}
                            </FilterButton>
                        ))}
                    </div>
                </FilterSection>
            </BaseFilters>

            {/* Visual preview card grid */}
            {filteredItems.length === 0 ? (
                <EmptyState
                    icon={mdSearchOff}
                    title={t("page.chibi.catalog.empty")}
                    className="py-10"
                    action={
                        hasActiveFilters ? (
                            <Button variant="tonal" size="s" onClick={resetFilters}>
                                {t("page.chibi.catalog.resetFilters")}
                            </Button>
                        ) : undefined
                    }
                />
            ) : (
                <div className="@container space-y-3">
                    <div className="grid grid-cols-2 gap-2 @[28rem]:grid-cols-3 @[40rem]:grid-cols-4">
                        {visibleItems.map((item) => (
                            <ChibiCatalogCard
                                key={item.modelName}
                                item={item}
                                assetSource={assetSource}
                                hasSelectedChibi={hasSelectedChibi}
                                isDownloading={downloadingModel === item.modelName}
                                isAnyDownloading={Boolean(downloadingModel)}
                                observeCard={observeCard}
                                onAddChibi={onAddChibi}
                                onReplaceSelected={onReplaceSelected}
                                onDownloadAtlas={(target) => void handleDownloadAtlas(target)}
                            />
                        ))}
                    </div>

                    <LoadMore
                        label={t("common.action.loadMore")}
                        shown={visibleItems.length}
                        total={filteredItems.length}
                        autoLoad={false}
                        className="mt-2"
                        onLoadMore={() => setVisibleLimit((prev) => prev + LOAD_MORE_STEP)}
                    />
                </div>
            )}
        </div>
    );
}
