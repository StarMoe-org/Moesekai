"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
    Button,
    Chip,
    Dialog,
    EmptyState,
    LoadingState,
    TextField,
    cn,
} from "@/components/md3";
import { mdSearch } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { fetchBlankStampCatalog, getBlankStampUrl } from "@/lib/honor-maker/blank-stamp";
import { VIRTUAL_SINGER_ROMAJI } from "@/lib/honor-maker/constants";
import type { BlankStampEntry } from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";

interface StampPickerModalProps {
    isOpen: boolean;
    onClose: () => void;
    selectedPath: string | null;
    defaultCharacterId?: number;
    onSelect: (imgPath: string, entry?: BlankStampEntry) => void;
}

const PAGE_SIZE = 48;

export default function StampPickerModal({
    isOpen,
    onClose,
    selectedPath,
    defaultCharacterId,
    onSelect,
}: StampPickerModalProps) {
    const { t } = useI18n();
    const [catalog, setCatalog] = useState<BlankStampEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [charFilter, setCharFilter] = useState<number>(defaultCharacterId ?? 0);
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);

    useEffect(() => {
        if (!isOpen) return;
        setCharFilter(defaultCharacterId ?? 0);
        setPage(1);
    }, [isOpen, defaultCharacterId]);

    useEffect(() => {
        if (!isOpen || catalog.length > 0) return;
        let cancelled = false;
        setLoading(true);
        void fetchBlankStampCatalog().then((items) => {
            if (!cancelled) {
                setCatalog(items);
                setLoading(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [isOpen, catalog.length]);

    const charName = (cid: number) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return catalog.filter((item) => {
            if (charFilter > 0 && item.characterId !== charFilter) return false;
            if (!q) return true;
            return (
                item.name.toLowerCase().includes(q)
                || item.tag.toLowerCase().includes(q)
                || item.characterKey.includes(q)
                || (item.characterId > 0 && charName(item.characterId).toLowerCase().includes(q))
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [catalog, charFilter, query, t]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.honorMaker.modals.stampPickerTitle")}
            size="xl"
            fullscreenOnMobile
        >
            <div className="space-y-4">
                <TextField
                    value={query}
                    onValueChange={(v) => {
                        setQuery(v);
                        setPage(1);
                    }}
                    placeholder={t("page.honorMaker.modals.searchStampPlaceholder")}
                    icon={mdSearch}
                    clearable
                />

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
                ) : paged.length === 0 ? (
                    <EmptyState title={t("page.honorMaker.modals.noResults")} />
                ) : (
                    <>
                        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                            {paged.map((item) => {
                                const selected = selectedPath === item.img;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => {
                                            onSelect(item.img, item);
                                            onClose();
                                        }}
                                        className={cn(
                                            "state-layer focus-ring flex flex-col items-center gap-1.5 rounded-md3-md border p-2 transition-colors",
                                            selected
                                                ? "border-primary bg-primary-container text-on-primary-container"
                                                : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                        )}
                                    >
                                        <div className="flex h-20 w-full items-center justify-center">
                                            <img
                                                src={getBlankStampUrl(item.img)}
                                                alt={item.name}
                                                className="max-h-20 max-w-full object-contain"
                                                loading="lazy"
                                            />
                                        </div>
                                        <span className="w-full truncate text-center type-label-s">
                                            {item.tag || (item.characterId > 0 ? charName(item.characterId) : item.name)}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {totalPages > 1 && (
                            <div className="flex items-center justify-between pt-2">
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
            </div>
        </Dialog>
    );
}
