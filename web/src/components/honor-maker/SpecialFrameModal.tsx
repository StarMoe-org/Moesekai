"use client";

import React, { useMemo, useState } from "react";
import { Chip, Dialog, EmptyState, TextField, cn } from "@/components/md3";
import { mdSearch } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getSpecialFramePreviewUrl } from "@/lib/honor-maker/assets";
import type { HonorRarity, SpecialFrameEntry } from "@/lib/honor-maker/types";

interface SpecialFrameModalProps {
    isOpen: boolean;
    onClose: () => void;
    frames: readonly SpecialFrameEntry[];
    selectedFrame: string | null;
    rarity: HonorRarity;
    onSelect: (entry: SpecialFrameEntry) => void;
}

type FrameCat = "all" | "wl" | "event" | "birthday" | "other";

export default function SpecialFrameModal({
    isOpen,
    onClose,
    frames,
    selectedFrame,
    rarity,
    onSelect,
}: SpecialFrameModalProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [category, setCategory] = useState<FrameCat>("all");
    const [query, setQuery] = useState("");

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return frames.filter((f) => {
            if (category !== "all" && f.category !== category) return false;
            if (!q) return true;
            return (
                f.frameName.toLowerCase().includes(q)
                || f.sampleTitle.toLowerCase().includes(q)
            );
        });
    }, [frames, category, query]);

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.honorMaker.modals.specialFrameTitle")}
            size="xl"
            fullscreenOnMobile
        >
            <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-wrap gap-1.5">
                        {(["all", "wl", "event", "birthday", "other"] as const).map((cat) => (
                            <Chip
                                key={cat}
                                variant="filter"
                                selected={category === cat}
                                onClick={() => setCategory(cat)}
                            >
                                {t(`page.honorMaker.modals.frameCategories.${cat}`)}
                            </Chip>
                        ))}
                    </div>
                    <div className="min-w-[200px] flex-1">
                        <TextField
                            value={query}
                            onValueChange={setQuery}
                            placeholder={t("page.honorMaker.modals.searchFramePlaceholder")}
                            icon={mdSearch}
                            clearable
                        />
                    </div>
                </div>

                {filtered.length === 0 ? (
                    <EmptyState title={t("page.honorMaker.modals.noResults")} />
                ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {filtered.map((entry) => {
                            const selected = selectedFrame === entry.frameName;
                            const previewRarity: HonorRarity =
                                entry.category === "birthday"
                                    ? rarity === "low" ? "middle" : rarity
                                    : rarity === "low" || rarity === "middle"
                                        ? "high"
                                        : rarity;
                            const url = getSpecialFramePreviewUrl(
                                entry.frameName,
                                previewRarity,
                                entry.region,
                                assetSource,
                            );
                            return (
                                <button
                                    key={entry.frameName}
                                    type="button"
                                    onClick={() => {
                                        onSelect(entry);
                                        onClose();
                                    }}
                                    className={cn(
                                        "state-layer focus-ring flex flex-col gap-2 rounded-md3-md border p-3 text-left transition-colors",
                                        selected
                                            ? "border-primary bg-primary-container text-on-primary-container"
                                            : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                    )}
                                >
                                    <div className="flex h-14 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 px-2">
                                        <img
                                            src={url}
                                            alt={entry.frameName}
                                            className="max-h-12 max-w-full object-contain"
                                            loading="lazy"
                                        />
                                    </div>
                                    <div className="min-w-0">
                                        <div className="truncate type-label-l">{entry.sampleTitle || entry.frameName}</div>
                                        <div className="truncate type-label-s text-on-surface-variant">
                                            {entry.frameName}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        </Dialog>
    );
}
