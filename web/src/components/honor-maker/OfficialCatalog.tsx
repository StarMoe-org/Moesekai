"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Button,
    Card,
    Chip,
    CircularProgress,
    Dialog,
    EmptyState,
    LoadingState,
    Select,
    SegmentedButton,
    Switch,
    TextField,
} from "@/components/md3";
import { mdDownload, mdSearch, mdWandStars } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme, type AssetSourceType } from "@/contexts/ThemeContext";
import {
    buildRemixDraftFromMaster,
    renderOfficialHonorLayered,
} from "@/lib/honor-maker/compositor";
import { OSHI_LEVEL_CR_HINTS, VIRTUAL_SINGER_ROMAJI } from "@/lib/honor-maker/constants";
import {
    loadJpStyleMaster,
    loadRegionHonorMaster,
    type HonorMakerJpStyleMaster,
    type HonorMakerRegionMaster,
} from "@/lib/honor-maker/master";
import { sanitizeFileStem } from "@/lib/honor-maker/storage";
import type {
    BondsViewType,
    HonorRarity,
    HonorRegion,
    OfficialCatalogItem,
    OfficialCategory,
    OfficialRenderConfig,
    RemixDraft,
} from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";
import { canvasToPngBlob, saveBlob } from "@/lib/imageActions";

interface OfficialCatalogProps {
    defaultRegion: HonorRegion;
    onRemix: (draft: RemixDraft) => void;
    onEquipOfficial: (slot: "main" | "sub1" | "sub2", config: OfficialRenderConfig, label: string) => void;
    onNotify: (msg: string) => void;
}

const PAGE_SIZE = 24;
const CATEGORIES: readonly OfficialCategory[] = [
    "all",
    "wl",
    "character",
    "bonds",
    "birthday",
    "event",
    "achievement",
    "rank_match",
];

// Bounded thumbnail LRU cache + cancellable concurrency limiter so grid stays smooth
const MAX_THUMB_CACHE = 160;
const thumbUrlCache = new Map<string, string>();
let activeRenders = 0;
const renderQueue: Array<() => void> = [];

function putThumbCache(key: string, url: string): void {
    const existing = thumbUrlCache.get(key);
    if (existing && existing !== url) {
        URL.revokeObjectURL(existing);
    }
    thumbUrlCache.delete(key);
    thumbUrlCache.set(key, url);
    if (thumbUrlCache.size > MAX_THUMB_CACHE) {
        const oldestKey = thumbUrlCache.keys().next().value;
        if (oldestKey !== undefined) {
            const oldestUrl = thumbUrlCache.get(oldestKey);
            thumbUrlCache.delete(oldestKey);
            if (oldestUrl) URL.revokeObjectURL(oldestUrl);
        }
    }
}

function scheduleThumbRender<T>(
    task: () => Promise<T>,
    isCancelled?: () => boolean,
): Promise<T | null> {
    return new Promise<T | null>((resolve, reject) => {
        const run = () => {
            if (isCancelled?.()) {
                resolve(null);
                const next = renderQueue.shift();
                if (next) next();
                return;
            }
            activeRenders++;
            task()
                .then(resolve, reject)
                .finally(() => {
                    activeRenders--;
                    const next = renderQueue.shift();
                    if (next) next();
                });
        };
        if (activeRenders < 4) run();
        else renderQueue.push(run);
    });
}

function OfficialCardThumbnail({
    item,
    assetSource,
}: {
    item: OfficialCatalogItem;
    assetSource: AssetSourceType;
}) {
    const cacheKey = `${item.region}|${item.profileHonorType}|${item.honorId}|${item.defaultLevel}|${assetSource}`;
    const cachedUrl = thumbUrlCache.get(cacheKey) ?? null;
    const [url, setUrl] = useState<string | null>(null);
    const displayUrl = cachedUrl ?? url;

    useEffect(() => {
        if (cachedUrl) return;
        let cancelled = false;
        const req: OfficialRenderConfig = {
            region: item.region,
            profile_honor_type: item.profileHonorType,
            honor_id: item.honorId,
            honor_level: item.defaultLevel,
            slot: "main",
            rarity_override: null,
            honor_background_id: null,
            honor_word_id: null,
            bonds_honor_word_id: null,
            bonds_honor_view_type: "normal",
            custom_word_override: null,
            fcap_value: item.isFcap ? "39" : null,
            scale_out: 1,
        };
        void scheduleThumbRender(async () => {
            const res = await renderOfficialHonorLayered(req, assetSource);
            if (cancelled) return null;
            const blob = await canvasToPngBlob(res.finalCanvas);
            if (cancelled) return null;
            return URL.createObjectURL(blob);
        }, () => cancelled)
            .then((nextUrl) => {
                if (!nextUrl) return;
                if (cancelled) {
                    URL.revokeObjectURL(nextUrl);
                    return;
                }
                putThumbCache(cacheKey, nextUrl);
                setUrl(nextUrl);
            })
            .catch(() => {
                // Keep placeholder on failure
            });
        return () => {
            cancelled = true;
        };
    }, [cacheKey, cachedUrl, item, assetSource]);

    return (
        <div className="flex h-16 w-full items-center justify-center rounded-md3-sm bg-surface-container-highest/50 px-2">
            {displayUrl ? (
                <img
                    src={displayUrl}
                    alt={item.name}
                    className="max-h-14 max-w-full object-contain"
                    loading="lazy"
                />
            ) : (
                <CircularProgress size={18} />
            )}
        </div>
    );
}

export default function OfficialCatalog({
    defaultRegion,
    onRemix,
    onEquipOfficial,
    onNotify,
}: OfficialCatalogProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [selectedRegion, setSelectedRegion] = useState<HonorRegion | null>(null);
    const region = selectedRegion ?? defaultRegion;
    const [category, setCategory] = useState<OfficialCategory>("wl");
    const [searchInput, setSearchInput] = useState("");
    const [debouncedQuery, setDebouncedQuery] = useState("");
    const [charFilter, setCharFilter] = useState<number>(0);
    const [rarityFilter, setRarityFilter] = useState<string>("all");
    const [onlySpecialFrame, setOnlySpecialFrame] = useState(false);
    const [page, setPage] = useState(1);

    const [master, setMaster] = useState<HonorMakerRegionMaster | null>(null);
    const [jpStyles, setJpStyles] = useState<HonorMakerJpStyleMaster | null>(null);
    const [inspectItem, setInspectItem] = useState<OfficialCatalogItem | null>(null);
    const loading = !master || master.region !== region;

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedQuery(searchInput.trim().toLowerCase());
            setPage(1);
        }, 220);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        let cancelled = false;
        void Promise.all([loadRegionHonorMaster(region), loadJpStyleMaster()]).then(
            ([m, jp]) => {
                if (!cancelled) {
                    setMaster(m);
                    setJpStyles(jp);
                }
            },
        );
        return () => {
            cancelled = true;
        };
    }, [region]);

    const charName = (cid: number) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");

    const filtered = useMemo(() => {
        if (!master) return [];
        return master.catalogItems.filter((item) => {
            if (category !== "all" && item.category !== category) return false;
            if (rarityFilter !== "all" && item.rarity !== rarityFilter) return false;
            if (onlySpecialFrame && !item.hasSpecialFrame) return false;
            if (charFilter > 0 && !item.characterIds.includes(charFilter)) return false;
            if (debouncedQuery) {
                const hit =
                    item.name.toLowerCase().includes(debouncedQuery)
                    || item.groupName.toLowerCase().includes(debouncedQuery)
                    || String(item.honorId).includes(debouncedQuery)
                    || (item.frameName?.toLowerCase().includes(debouncedQuery) ?? false);
                if (!hit) return false;
            }
            return true;
        });
    }, [master, category, rarityFilter, onlySpecialFrame, charFilter, debouncedQuery]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    return (
        <div className="space-y-4">
            <Card variant="outlined" className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedButton<HonorRegion>
                        density={-1}
                        className="w-auto"
                        value={region}
                        onValueChange={(v) => {
                            setSelectedRegion(v);
                            setPage(1);
                        }}
                        options={[
                            { value: "jp", label: "JP" },
                            { value: "cn", label: "CN" },
                            { value: "tw", label: "TW" },
                            { value: "en", label: "EN" },
                            { value: "kr", label: "KR" },
                        ]}
                    />

                    <div className="min-w-[200px] flex-1">
                        <TextField
                            value={searchInput}
                            onValueChange={setSearchInput}
                            placeholder={t("page.honorMaker.official.searchPlaceholder")}
                            icon={mdSearch}
                            clearable
                        />
                    </div>

                    <div className="w-40">
                        <Select<number>
                            value={charFilter}
                            onValueChange={(v) => {
                                setCharFilter(v);
                                setPage(1);
                            }}
                            options={[
                                { value: 0, label: t("page.honorMaker.modals.allCharacters") },
                                ...Array.from({ length: 26 }, (_, idx) => ({
                                    value: idx + 1,
                                    label: charName(idx + 1),
                                })),
                            ]}
                        />
                    </div>

                    <div className="w-36">
                        <Select<string>
                            value={rarityFilter}
                            onValueChange={(v) => {
                                setRarityFilter(v);
                                setPage(1);
                            }}
                            options={[
                                { value: "all", label: t("page.honorMaker.official.allRarities") },
                                { value: "low", label: t("page.honorMaker.rarities.low") },
                                { value: "middle", label: t("page.honorMaker.rarities.middle") },
                                { value: "high", label: t("page.honorMaker.rarities.high") },
                                { value: "highest", label: t("page.honorMaker.rarities.highest") },
                            ]}
                        />
                    </div>

                    <Switch
                        checked={onlySpecialFrame}
                        onCheckedChange={(v) => {
                            setOnlySpecialFrame(v);
                            setPage(1);
                        }}
                        label={t("page.honorMaker.official.onlySpecialFrame")}
                    />
                </div>

                <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((cat) => (
                        <Chip
                            key={cat}
                            variant="filter"
                            selected={category === cat}
                            onClick={() => {
                                setCategory(cat);
                                setPage(1);
                            }}
                        >
                            {t(`page.honorMaker.official.categories.${cat}`)}
                        </Chip>
                    ))}
                </div>
            </Card>

            {loading ? (
                <LoadingState />
            ) : paged.length === 0 ? (
                <EmptyState title={t("page.honorMaker.modals.noResults")} />
            ) : (
                <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {paged.map((item) => (
                            <button
                                key={`${item.profileHonorType}-${item.honorId}`}
                                type="button"
                                onClick={() => setInspectItem(item)}
                                className="state-layer focus-ring flex flex-col gap-2 rounded-md3-lg border border-outline-variant bg-surface-container-low p-3 text-left transition-colors hover:bg-surface-container"
                            >
                                <OfficialCardThumbnail item={item} assetSource={assetSource} />
                                <div className="min-w-0">
                                    <div className="truncate type-label-l text-on-surface">{item.name}</div>
                                    <div className="flex items-center justify-between gap-2 type-label-s text-on-surface-variant">
                                        <span className="truncate">
                                            #{item.honorId} · {t(`page.honorMaker.official.categories.${item.category}`)}
                                        </span>
                                        <span className="shrink-0">{t(`page.honorMaker.rarities.${item.rarity}`)}</span>
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>

                    {totalPages > 1 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                            <span className="type-body-s text-on-surface-variant">
                                {t("page.honorMaker.modals.pageSummary", {
                                    page: String(safePage),
                                    totalPages: String(totalPages),
                                    count: String(filtered.length),
                                })}
                            </span>
                            <div className="flex gap-2">
                                <Button
                                    size="xs"
                                    variant="outlined"
                                    disabled={safePage <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    {t("page.honorMaker.modals.prevPage")}
                                </Button>
                                <Button
                                    size="xs"
                                    variant="outlined"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                >
                                    {t("page.honorMaker.modals.nextPage")}
                                </Button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {inspectItem && master && jpStyles && (
                <OfficialInspectorDialog
                    item={inspectItem}
                    master={master}
                    jpStyles={jpStyles}
                    onClose={() => setInspectItem(null)}
                    onRemix={(draft) => {
                        setInspectItem(null);
                        onRemix(draft);
                    }}
                    onEquip={(slot, cfg) => {
                        onEquipOfficial(slot, cfg, inspectItem.name);
                        onNotify(t("page.honorMaker.toast.equippedSlot"));
                    }}
                    onNotify={onNotify}
                />
            )}
        </div>
    );
}

function OfficialInspectorDialog({
    item,
    master,
    jpStyles,
    onClose,
    onRemix,
    onEquip,
    onNotify,
}: {
    item: OfficialCatalogItem;
    master: HonorMakerRegionMaster;
    jpStyles: HonorMakerJpStyleMaster;
    onClose: () => void;
    onRemix: (draft: RemixDraft) => void;
    onEquip: (slot: "main" | "sub1" | "sub2", config: OfficialRenderConfig) => void;
    onNotify: (msg: string) => void;
}) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [level, setLevel] = useState(item.defaultLevel);
    const [rarityOverride, setRarityOverride] = useState<HonorRarity | null>(null);
    const [bgId, setBgId] = useState<number | null>(null);
    const [wordId, setWordId] = useState<number | null>(null);
    const [bondsWordId, setBondsWordId] = useState<number | null>(null);
    const [bondsViewType, setBondsViewType] = useState<BondsViewType>("normal");
    const [fcapValue, setFcapValue] = useState("39");
    const [mainUrl, setMainUrl] = useState<string | null>(null);
    const [subUrl, setSubUrl] = useState<string | null>(null);
    const [rendering, setRendering] = useState(false);
    const seqRef = useRef(0);
    const mainUrlRef = useRef<string | null>(null);
    const subUrlRef = useRef<string | null>(null);

    const charBgs = item.supportsCharacterStyle
        ? jpStyles.singleBackgroundsByChar.get(item.groupId) ?? []
        : [];
    const charWords = item.supportsCharacterStyle
        ? jpStyles.singleWordsByChar.get(item.groupId) ?? []
        : [];
    const bondsWords =
        item.profileHonorType === "bonds" && item.bondsGroupId
            ? master.bondsWordsByGroup.get(item.bondsGroupId) ?? []
            : [];

    const req = useMemo<OfficialRenderConfig>(
        () => ({
            region: item.region,
            profile_honor_type: item.profileHonorType,
            honor_id: item.honorId,
            honor_level: level,
            slot: "main",
            rarity_override: rarityOverride,
            honor_background_id: bgId,
            honor_word_id: wordId,
            bonds_honor_word_id: bondsWordId,
            bonds_honor_view_type: bondsViewType,
            custom_word_override: null,
            fcap_value: item.isFcap ? fcapValue : null,
            scale_out: 2,
        }),
        [item, level, rarityOverride, bgId, wordId, bondsWordId, bondsViewType, fcapValue],
    );

    useEffect(() => {
        const seq = ++seqRef.current;
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            setRendering(true);
            try {
                const [mRes, sRes] = await Promise.all([
                    renderOfficialHonorLayered({ ...req, slot: "main", scale_out: 2 }, assetSource),
                    renderOfficialHonorLayered({ ...req, slot: "sub", scale_out: 2 }, assetSource),
                ]);
                if (cancelled || seq !== seqRef.current) return;
                const [mBlob, sBlob] = await Promise.all([
                    canvasToPngBlob(mRes.finalCanvas),
                    canvasToPngBlob(sRes.finalCanvas),
                ]);
                if (cancelled || seq !== seqRef.current) return;
                const nextMainUrl = URL.createObjectURL(mBlob);
                const nextSubUrl = URL.createObjectURL(sBlob);
                if (mainUrlRef.current) URL.revokeObjectURL(mainUrlRef.current);
                if (subUrlRef.current) URL.revokeObjectURL(subUrlRef.current);
                mainUrlRef.current = nextMainUrl;
                subUrlRef.current = nextSubUrl;
                setMainUrl(nextMainUrl);
                setSubUrl(nextSubUrl);
            } finally {
                if (!cancelled && seq === seqRef.current) setRendering(false);
            }
        }, 0);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [req, assetSource]);

    useEffect(() => {
        return () => {
            if (mainUrlRef.current) URL.revokeObjectURL(mainUrlRef.current);
            if (subUrlRef.current) URL.revokeObjectURL(subUrlRef.current);
        };
    }, []);

    const handleDownload = async () => {
        try {
            const res = await renderOfficialHonorLayered({ ...req, slot: "main", scale_out: 2 }, assetSource);
            const blob = await canvasToPngBlob(res.finalCanvas);
            const saved = await saveBlob(blob, `${sanitizeFileStem(item.name, `honor_${item.honorId}`)}_2x.png`);
            if (saved) onNotify(t("page.honorMaker.toast.exportedPng"));
        } catch {
            onNotify(t("page.honorMaker.errors.exportFailed"));
        }
    };

    const handleRemix = () => {
        const draft = buildRemixDraftFromMaster(req, master, jpStyles);
        if (!draft) {
            onNotify(t("page.honorMaker.errors.remixFailed"));
            return;
        }
        onRemix(draft);
    };

    const maxLv = Math.max(1, item.maxLevel);

    return (
        <Dialog
            isOpen
            onClose={onClose}
            title={item.name}
            size="lg"
            fullscreenOnMobile
            actions={
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button size="s" variant="outlined" icon={mdDownload} onClick={() => void handleDownload()}>
                        {t("page.honorMaker.official.download2x")}
                    </Button>
                    <Button size="s" variant="filled" icon={mdWandStars} onClick={handleRemix}>
                        {t("page.honorMaker.official.remixBtn")}
                    </Button>
                </div>
            }
        >
            <div className="space-y-4">
                <div className="flex flex-col items-center gap-4 rounded-md3-lg border border-outline-variant bg-surface-container-low p-4">
                    {rendering && <CircularProgress size={18} />}
                    {mainUrl && (
                        <img src={mainUrl} alt={item.name} className="h-[80px] w-[380px] max-w-full object-contain" />
                    )}
                    {subUrl && (
                        <img src={subUrl} alt={item.name} className="h-[80px] w-[180px] max-w-full object-contain" />
                    )}
                </div>

                {/* Level selector */}
                {maxLv > 1 && (
                    <div className="space-y-1.5">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.official.levelLabel")} (1..{maxLv})
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {Array.from({ length: Math.min(maxLv, 20) }, (_, idx) => idx + 1).map((lv) => (
                                <Chip
                                    key={lv}
                                    variant="filter"
                                    selected={level === lv}
                                    onClick={() => setLevel(lv)}
                                    title={OSHI_LEVEL_CR_HINTS[lv]}
                                    className="h-8 px-2.5 type-label-s"
                                >
                                    Lv.{lv}
                                    {OSHI_LEVEL_CR_HINTS[lv] ? ` (${OSHI_LEVEL_CR_HINTS[lv]})` : ""}
                                </Chip>
                            ))}
                        </div>
                    </div>
                )}

                {/* Single-character JP 7.x Style / Word controls */}
                {charBgs.length > 0 && (
                    <div className="space-y-2">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.official.styleBgLabel")}
                        </span>
                        <SegmentedButton<string>
                            density={-2}
                            value={bgId ? String(bgId) : "auto"}
                            onValueChange={(v) => setBgId(v === "auto" ? null : Number(v))}
                            options={[
                                { value: "auto", label: t("page.honorMaker.word.autoLabel") },
                                ...charBgs.map((b) => ({ value: String(b.id), label: b.name })),
                            ]}
                        />
                    </div>
                )}

                {charWords.length > 0 && (
                    <div className="space-y-2">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.official.styleWordLabel")}
                        </span>
                        <SegmentedButton<string>
                            density={-2}
                            value={wordId ? String(wordId) : "auto"}
                            onValueChange={(v) => setWordId(v === "auto" ? null : Number(v))}
                            options={[
                                { value: "auto", label: t("page.honorMaker.word.autoLabel") },
                                ...charWords.map((w) => ({ value: String(w.id), label: w.name })),
                            ]}
                        />
                    </div>
                )}

                {/* Bonds controls */}
                {item.profileHonorType === "bonds" && (
                    <div className="space-y-3">
                        <div className="space-y-1.5">
                            <span className="block type-label-m text-on-surface-variant">
                                {t("page.honorMaker.official.bondsViewLabel")}
                            </span>
                            <SegmentedButton<BondsViewType>
                                density={-2}
                                value={bondsViewType}
                                onValueChange={setBondsViewType}
                                options={[
                                    { value: "normal", label: t("page.honorMaker.official.views.normal") },
                                    { value: "reverse", label: t("page.honorMaker.official.views.reverse") },
                                    { value: "unit_virtual_singer", label: t("page.honorMaker.official.views.unit_vs") },
                                    {
                                        value: "unit_virtual_singer_reverse",
                                        label: t("page.honorMaker.official.views.unit_vs_rev"),
                                    },
                                ]}
                            />
                        </div>

                        {bondsWords.length > 0 && (
                            <Select<number>
                                label={t("page.honorMaker.official.bondsWordLabel")}
                                value={bondsWordId ?? bondsWords[0].id}
                                onValueChange={setBondsWordId}
                                options={bondsWords.map((w) => ({
                                    value: w.id,
                                    label: w.name,
                                }))}
                            />
                        )}
                    </div>
                )}

                {item.isFcap && (
                    <TextField
                        label={t("page.honorMaker.custom.fcapCountLabel")}
                        value={fcapValue}
                        maxLength={12}
                        onValueChange={setFcapValue}
                    />
                )}

                {/* Rarity override */}
                <div className="space-y-1.5">
                    <span className="block type-label-m text-on-surface-variant">
                        {t("page.honorMaker.official.rarityOverrideLabel")}
                    </span>
                    <SegmentedButton<string>
                        density={-2}
                        value={rarityOverride ?? "auto"}
                        onValueChange={(v) => setRarityOverride(v === "auto" ? null : (v as HonorRarity))}
                        options={[
                            { value: "auto", label: t("page.honorMaker.word.autoLabel") },
                            { value: "low", label: t("page.honorMaker.rarities.low") },
                            { value: "middle", label: t("page.honorMaker.rarities.middle") },
                            { value: "high", label: t("page.honorMaker.rarities.high") },
                            { value: "highest", label: t("page.honorMaker.rarities.highest") },
                        ]}
                    />
                </div>

                {/* Equip to 3-slot deck */}
                <div className="space-y-1.5 border-t border-outline-variant pt-3">
                    <span className="block type-label-m text-on-surface-variant">
                        {t("page.honorMaker.preview.equipToDeck")}
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                        {(["main", "sub1", "sub2"] as const).map((slot) => (
                            <Button
                                key={slot}
                                size="xs"
                                variant="tonal"
                                onClick={() => onEquip(slot, req)}
                            >
                                {t(`page.honorMaker.preview.slots.${slot}`)}
                            </Button>
                        ))}
                    </div>
                </div>
            </div>
        </Dialog>
    );
}
