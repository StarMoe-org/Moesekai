"use client";

import React, { useMemo, useState } from "react";
import { Chip, Dialog, cn } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import {
    UNIT_META,
    UNIT_ORDER,
    VIRTUAL_SINGER_ROMAJI,
    characterUnitToBaseId,
} from "@/lib/honor-maker/constants";
import { buildCharacterUnitOptions } from "@/lib/honor-maker/master";
import { getCharacterName } from "@/lib/i18n";

interface CharacterPickerProps {
    isOpen: boolean;
    onClose: () => void;
    selectedId: number;
    mode: "base26" | "unit56";
    title?: string;
    onSelect: (id: number) => void;
}

export default function CharacterPicker({
    isOpen,
    onClose,
    selectedId,
    mode,
    title,
    onSelect,
}: CharacterPickerProps) {
    const { t } = useI18n();
    const [unitFilter, setUnitFilter] = useState<string>("all");

    const options = useMemo(() => {
        const all = buildCharacterUnitOptions(
            (cid) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid),
            (cid) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short"),
        );
        return mode === "base26" ? all.filter((item) => item.id <= 26) : all;
    }, [mode, t]);

    const filtered = useMemo(() => {
        if (unitFilter === "all") return options;
        return options.filter((item) => item.unit === unitFilter);
    }, [options, unitFilter]);

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={title ?? t("page.honorMaker.modals.characterTitle")}
            size="lg"
            fullscreenOnMobile
        >
            <div className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                    <Chip
                        variant="filter"
                        selected={unitFilter === "all"}
                        onClick={() => setUnitFilter("all")}
                    >
                        {t("page.honorMaker.modals.allUnits")}
                    </Chip>
                    {UNIT_ORDER.map((uid) => {
                        const meta = UNIT_META[uid];
                        return (
                            <Chip
                                key={uid}
                                variant="filter"
                                selected={unitFilter === uid}
                                onClick={() => setUnitFilter(uid)}
                            >
                                <span
                                    className="mr-1 inline-block size-2 rounded-full"
                                    style={{ backgroundColor: meta.color }}
                                />
                                {meta.short}
                            </Chip>
                        );
                    })}
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {filtered.map((item) => {
                        const isSelected = item.id === selectedId;
                        const baseId = characterUnitToBaseId(item.id);
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                    onSelect(item.id);
                                    onClose();
                                }}
                                className={cn(
                                    "state-layer focus-ring flex items-center gap-2.5 rounded-md3-md border p-2 text-left transition-colors",
                                    isSelected
                                        ? "border-primary bg-primary-container text-on-primary-container"
                                        : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                )}
                            >
                                <img
                                    src={getCharacterIconUrl(baseId)}
                                    alt={item.displayName}
                                    className="size-9 shrink-0 rounded-full object-cover"
                                    loading="lazy"
                                />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate type-label-l">{item.shortName}</div>
                                    <div className="flex items-center gap-1 type-label-s text-on-surface-variant">
                                        <span
                                            className="inline-block size-2 shrink-0 rounded-full"
                                            style={{ backgroundColor: item.color }}
                                        />
                                        <span className="truncate">{item.unitShort}</span>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>
        </Dialog>
    );
}
