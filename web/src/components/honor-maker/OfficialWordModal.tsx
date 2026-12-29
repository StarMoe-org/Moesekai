"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
    Button,
    Chip,
    Dialog,
    EmptyState,
    LoadingState,
    SegmentedButton,
    TextField,
} from "@/components/md3";
import { mdSearch } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getOfficialWordPreviewUrl } from "@/lib/honor-maker/assets";
import { VIRTUAL_SINGER_ROMAJI } from "@/lib/honor-maker/constants";
import {
    loadJpStyleMaster,
    loadRegionHonorMaster,
    type HonorMakerJpStyleMaster,
    type HonorMakerRegionMaster,
} from "@/lib/honor-maker/master";
import type { HonorRarity, HonorRegion, OfficialWordKind } from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";

interface OfficialWordModalProps {
    isOpen: boolean;
    onClose: () => void;
    defaultKind: OfficialWordKind;
    rarity: HonorRarity;
    defaultRegion: HonorRegion;
    filterCharacterId?: number | null;
    filterCharacterId2?: number | null;
    onPickAsset: (payload: {
        kind: OfficialWordKind;
        asset: string;
        text: string;
        region: HonorRegion;
    }) => void;
    onPickTextOnly: (text: string) => void;
}

const PAGE_SIZE = 36;

function buildInitialCharFilters(
    kind: OfficialWordKind,
    cid1?: number | null,
    cid2?: number | null,
): number[] {
    const out: number[] = [];
    if (cid1 && cid1 > 0) out.push(cid1);
    if (kind === "bonds" && cid2 && cid2 > 0 && !out.includes(cid2)) {
        out.push(cid2);
    }
    return out;
}

export default function OfficialWordModal({
    isOpen,
    onClose,
    defaultKind,
    rarity,
    defaultRegion,
    filterCharacterId,
    filterCharacterId2,
    onPickAsset,
    onPickTextOnly,
}: OfficialWordModalProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [kind, setKind] = useState<OfficialWordKind>(defaultKind);
    const [region, setRegion] = useState<HonorRegion>(defaultRegion);
    const [query, setQuery] = useState("");
    const [charFilters, setCharFilters] = useState<number[]>(() =>
        buildInitialCharFilters(defaultKind, filterCharacterId, filterCharacterId2),
    );
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(false);
    const [jpStyles, setJpStyles] = useState<HonorMakerJpStyleMaster | null>(null);
    const [regionMaster, setRegionMaster] = useState<HonorMakerRegionMaster | null>(null);
    const [prevOpen, setPrevOpen] = useState(isOpen);

    if (isOpen && !prevOpen) {
        setPrevOpen(true);
        setKind(defaultKind);
        setRegion(defaultRegion);
        setCharFilters(buildInitialCharFilters(defaultKind, filterCharacterId, filterCharacterId2));
        setPage(1);
    } else if (!isOpen && prevOpen) {
        setPrevOpen(false);
    }

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            if (!cancelled) setLoading(true);
        }, 0);
        const task =
            kind === "single"
                ? loadJpStyleMaster().then((data) => {
                    if (!cancelled) setJpStyles(data);
                })
                : loadRegionHonorMaster(region).then((data) => {
                    if (!cancelled) setRegionMaster(data);
                });
        void task.finally(() => {
            window.clearTimeout(timer);
            if (!cancelled) setLoading(false);
        });
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [isOpen, kind, region]);

    const charName = (cid: number) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");

    const toggleCharacterFilter = (cid: number) => {
        setCharFilters((prev) => {
            if (kind === "single") {
                return prev[0] === cid ? [] : [cid];
            }
            if (prev.includes(cid)) {
                return prev.filter((id) => id !== cid);
            }
            if (prev.length < 2) {
                return [...prev, cid];
            }
            return [prev[1], cid];
        });
        setPage(1);
    };

    const filteredSingle = useMemo(() => {
        if (!jpStyles) return [];
        const q = query.trim().toLowerCase();
        const singleCid = charFilters[0] ?? 0;
        return jpStyles.singleWords.filter((item) => {
            if (singleCid > 0 && item.characterId !== singleCid) return false;
            if (!q) return true;
            return (
                item.name.toLowerCase().includes(q)
                || item.assetbundleName.toLowerCase().includes(q)
                || charName(item.characterId).toLowerCase().includes(q)
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jpStyles, query, charFilters, t]);

    const filteredBonds = useMemo(() => {
        if (!regionMaster) return [];
        const q = query.trim().toLowerCase();
        const [cidA, cidB] = charFilters;
        return regionMaster.allBondsWords.filter((item) => {
            if (cidA && cidB) {
                const pairMatch =
                    (item.cid1 === cidA && item.cid2 === cidB)
                    || (item.cid1 === cidB && item.cid2 === cidA);
                if (!pairMatch) return false;
            } else if (cidA) {
                if (item.cid1 !== cidA && item.cid2 !== cidA) return false;
            }
            if (!q) return true;
            return (
                item.name.toLowerCase().includes(q)
                || item.description.toLowerCase().includes(q)
                || item.assetbundleName.toLowerCase().includes(q)
                || charName(item.cid1).toLowerCase().includes(q)
                || charName(item.cid2).toLowerCase().includes(q)
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [regionMaster, query, charFilters, t]);

    const totalItems = kind === "single" ? filteredSingle.length : filteredBonds.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);

    const pagedSingle = filteredSingle.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    const pagedBonds = filteredBonds.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.honorMaker.modals.officialWordTitle")}
            size="xl"
            fullscreenOnMobile
        >
            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedButton<OfficialWordKind>
                        density={-1}
                        className="w-auto"
                        value={kind}
                        onValueChange={(v) => {
                            setKind(v);
                            if (v === "single") {
                                setCharFilters((prev) => prev.slice(0, 1));
                            }
                            setPage(1);
                        }}
                        options={[
                            { value: "bonds", label: t("page.honorMaker.modals.wordKinds.bonds") },
                            { value: "single", label: t("page.honorMaker.modals.wordKinds.single") },
                        ]}
                    />

                    {kind === "bonds" && (
                        <SegmentedButton<HonorRegion>
                            density={-1}
                            className="w-auto"
                            value={region}
                            onValueChange={(v) => {
                                setRegion(v);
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
                    )}

                    <div className="min-w-[200px] flex-1">
                        <TextField
                            value={query}
                            onValueChange={(v) => {
                                setQuery(v);
                                setPage(1);
                            }}
                            placeholder={t("page.honorMaker.modals.searchWordPlaceholder")}
                            icon={mdSearch}
                            clearable
                        />
                    </div>
                </div>

                {/* Quick character filter chips */}
                <div className="space-y-1.5">
                    {kind === "bonds" && (
                        <div className="flex flex-wrap items-center justify-between gap-2 type-label-s text-on-surface-variant">
                            <span>{t("page.honorMaker.modals.bondsCharFilterHint")}</span>
                            {charFilters.length > 0 && (
                                <span className="text-primary">
                                    {t("page.honorMaker.modals.bondsCharFilterSelected", {
                                        names: charFilters.map(charName).join(" × "),
                                    })}
                                </span>
                            )}
                        </div>
                    )}
                    <div className="flex flex-wrap gap-1">
                        <Chip
                            variant="filter"
                            selected={charFilters.length === 0}
                            onClick={() => {
                                setCharFilters([]);
                                setPage(1);
                            }}
                            className="h-7 px-2.5 type-label-s"
                        >
                            {t("page.honorMaker.modals.allCharacters")}
                        </Chip>
                        {Array.from({ length: 26 }, (_, idx) => idx + 1).map((cid) => (
                            <Chip
                                key={cid}
                                variant="filter"
                                selected={charFilters.includes(cid)}
                                onClick={() => toggleCharacterFilter(cid)}
                                className="h-7 px-2.5 type-label-s"
                            >
                                {charName(cid)}
                            </Chip>
                        ))}
                    </div>
                </div>

                {loading ? (
                    <LoadingState />
                ) : totalItems === 0 ? (
                    <EmptyState title={t("page.honorMaker.modals.noResults")} />
                ) : (
                    <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {kind === "single"
                                ? pagedSingle.map((item) => {
                                    const previewUrl = getOfficialWordPreviewUrl(
                                        item.assetbundleName,
                                        "single",
                                        rarity,
                                        "jp",
                                        assetSource,
                                    );
                                    return (
                                        <div
                                            key={item.id}
                                            className="flex flex-col justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low p-3"
                                        >
                                            <div className="flex h-14 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 px-2">
                                                <img
                                                    src={previewUrl}
                                                    alt={item.name}
                                                    className="max-h-12 max-w-full object-contain"
                                                    loading="lazy"
                                                />
                                            </div>
                                            <div>
                                                <div className="truncate type-label-l text-on-surface">{item.name}</div>
                                                <div className="truncate type-label-s text-on-surface-variant">
                                                    {charName(item.characterId)} · {item.assetbundleName}
                                                </div>
                                            </div>
                                            <div className="flex gap-1.5">
                                                <Button
                                                    size="xs"
                                                    variant="tonal"
                                                    className="flex-1"
                                                    onClick={() => {
                                                        onPickAsset({
                                                            kind: "single",
                                                            asset: item.assetbundleName,
                                                            text: item.name,
                                                            region: "jp",
                                                        });
                                                        onClose();
                                                    }}
                                                >
                                                    {t("page.honorMaker.modals.useOfficialAsset")}
                                                </Button>
                                                <Button
                                                    size="xs"
                                                    variant="outlined"
                                                    onClick={() => {
                                                        onPickTextOnly(item.name);
                                                        onClose();
                                                    }}
                                                >
                                                    {t("page.honorMaker.modals.useTextOnly")}
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })
                                : pagedBonds.map((item) => {
                                    const previewUrl = getOfficialWordPreviewUrl(
                                        item.assetbundleName,
                                        "bonds",
                                        rarity,
                                        item.region,
                                        assetSource,
                                    );
                                    return (
                                        <div
                                            key={item.id}
                                            className="flex flex-col justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low p-3"
                                        >
                                            <div className="flex h-14 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 px-2">
                                                <img
                                                    src={previewUrl}
                                                    alt={item.name}
                                                    className="max-h-12 max-w-full object-contain"
                                                    loading="lazy"
                                                />
                                            </div>
                                            <div>
                                                <div className="truncate type-label-l text-on-surface">{item.name}</div>
                                                <div className="truncate type-label-s text-on-surface-variant">
                                                    {charName(item.cid1)} × {charName(item.cid2)}
                                                </div>
                                            </div>
                                            <div className="flex gap-1.5">
                                                <Button
                                                    size="xs"
                                                    variant="tonal"
                                                    className="flex-1"
                                                    onClick={() => {
                                                        onPickAsset({
                                                            kind: "bonds",
                                                            asset: item.assetbundleName,
                                                            text: item.name,
                                                            region: item.region,
                                                        });
                                                        onClose();
                                                    }}
                                                >
                                                    {t("page.honorMaker.modals.useOfficialAsset")}
                                                </Button>
                                                <Button
                                                    size="xs"
                                                    variant="outlined"
                                                    onClick={() => {
                                                        onPickTextOnly(item.name);
                                                        onClose();
                                                    }}
                                                >
                                                    {t("page.honorMaker.modals.useTextOnly")}
                                                </Button>
                                            </div>
                                        </div>
                                    );
                                })}
                        </div>

                        {totalPages > 1 && (
                            <div className="flex items-center justify-between pt-2">
                                <span className="type-body-s text-on-surface-variant">
                                    {t("page.honorMaker.modals.pageSummary", {
                                        page: String(safePage),
                                        totalPages: String(totalPages),
                                        count: String(totalItems),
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
            </div>
        </Dialog>
    );
}
