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
    onPickAsset: (payload: {
        kind: OfficialWordKind;
        asset: string;
        text: string;
        region: HonorRegion;
    }) => void;
    onPickTextOnly: (text: string) => void;
}

const PAGE_SIZE = 36;

export default function OfficialWordModal({
    isOpen,
    onClose,
    defaultKind,
    rarity,
    defaultRegion,
    filterCharacterId,
    onPickAsset,
    onPickTextOnly,
}: OfficialWordModalProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [kind, setKind] = useState<OfficialWordKind>(defaultKind);
    const [region, setRegion] = useState<HonorRegion>(defaultRegion);
    const [query, setQuery] = useState("");
    const [charFilter, setCharFilter] = useState<number>(filterCharacterId ?? 0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(false);
    const [jpStyles, setJpStyles] = useState<HonorMakerJpStyleMaster | null>(null);
    const [regionMaster, setRegionMaster] = useState<HonorMakerRegionMaster | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setKind(defaultKind);
        setCharFilter(filterCharacterId ?? 0);
        setPage(1);
    }, [isOpen, defaultKind, filterCharacterId]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setLoading(true);
        const task =
            kind === "single"
                ? loadJpStyleMaster().then((data) => {
                    if (!cancelled) setJpStyles(data);
                })
                : loadRegionHonorMaster(region).then((data) => {
                    if (!cancelled) setRegionMaster(data);
                });
        void task.finally(() => {
            if (!cancelled) setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen, kind, region]);

    const charName = (cid: number) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");

    const filteredSingle = useMemo(() => {
        if (!jpStyles) return [];
        const q = query.trim().toLowerCase();
        return jpStyles.singleWords.filter((item) => {
            if (charFilter > 0 && item.characterId !== charFilter) return false;
            if (!q) return true;
            return (
                item.name.toLowerCase().includes(q)
                || item.assetbundleName.toLowerCase().includes(q)
                || charName(item.characterId).toLowerCase().includes(q)
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [jpStyles, query, charFilter, t]);

    const filteredBonds = useMemo(() => {
        if (!regionMaster) return [];
        const q = query.trim().toLowerCase();
        return regionMaster.allBondsWords.filter((item) => {
            if (charFilter > 0 && item.cid1 !== charFilter && item.cid2 !== charFilter) return false;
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
    }, [regionMaster, query, charFilter, t]);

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
                <div className="flex flex-wrap gap-1">
                    <Chip
                        variant="filter"
                        selected={charFilter === 0}
                        onClick={() => {
                            setCharFilter(0);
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
                            selected={charFilter === cid}
                            onClick={() => {
                                setCharFilter(cid);
                                setPage(1);
                            }}
                            className="h-7 px-2.5 type-label-s"
                        >
                            {charName(cid)}
                        </Chip>
                    ))}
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
