"use client";

import Image from "next/image";
import Link from "@/components/LocalizedLink";
import { Button, Checkbox, Chip, Icon, Switch } from "@/components/md3";
import { mdCheckroom, mdOpenInNew, mdSwapHoriz } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import { appendHairSwapParams, costume3dHref } from "@/lib/costume3d/look";
import type { GachaCostumeSelection } from "@/lib/sekaiGacha/costume";
import { getCharacterName } from "@/lib/i18n";
import { UNIT_FIELD_LABEL_KEYS } from "@/types/types";

interface GachaCostumeBarProps {
    selection: GachaCostumeSelection;
    onChange: (next: GachaCostumeSelection) => void;
    onOpenPicker: () => void;
}

export default function GachaCostumeBar({ selection, onChange, onOpenPicker }: GachaCostumeBarProps) {
    const { t } = useI18n();
    const charName = getCharacterName(t, selection.characterId);
    const unitLabel = t(UNIT_FIELD_LABEL_KEYS[selection.unit] ?? selection.unit);
    const donorName = selection.hairSwap.enabled && selection.hairSwap.donorCharacterId > 0
        ? getCharacterName(t, selection.hairSwap.donorCharacterId)
        : null;

    const previewHref = (() => {
        const base = costume3dHref({
            characterId: selection.characterId,
            unit: selection.unit,
            costumeNumber: selection.costumeNumber ?? undefined,
            colorId: selection.colorId,
        });
        if (!selection.hairSwap.enabled) return base;
        const url = new URL(base, "https://pjsk.moe");
        appendHairSwapParams(url.searchParams, selection.hairSwap);
        return `${url.pathname}${url.search}`;
    })();

    return (
        <div className="w-full space-y-3 rounded-md3-lg border border-outline-variant bg-surface-container-low p-3.5">
            <div className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-container text-on-primary-container">
                    <Icon path={mdCheckroom} size={20} />
                </span>
                <Switch
                    checked={selection.enabled}
                    onCheckedChange={checked => onChange({ ...selection, enabled: checked })}
                    label={<span className="type-title-s">{t("page.gachaSimulator.costume.toggle")}</span>}
                    description={
                        <span className="type-body-s">
                            {selection.enabled
                                ? t("page.gachaSimulator.costume.activeHint", { character: charName })
                                : t("page.gachaSimulator.costume.defaultHint")}
                        </span>
                    }
                    className="min-w-0 flex-1"
                />
            </div>

            {selection.enabled && (
                <div className="space-y-2.5 border-t border-outline-variant pt-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-surface-container-high ring-2 ring-primary">
                                <Image
                                    src={getCharacterIconUrl(selection.characterId)}
                                    alt={charName}
                                    width={40}
                                    height={40}
                                    className="h-full w-full object-cover"
                                    unoptimized
                                />
                            </span>
                            <div className="min-w-0">
                                <p className="truncate type-title-s text-on-surface">{charName}</p>
                                <p className="truncate type-label-s text-on-surface-variant">
                                    {unitLabel}
                                    {selection.costumeNumber ? ` · #${selection.costumeNumber}` : ` · ${t("page.gachaSimulator.costume.defaultOutfit")}`}
                                </p>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                            <Button variant="tonal" size="xs" icon={mdCheckroom} onClick={onOpenPicker}>
                                {t("page.gachaSimulator.costume.chooseButton")}
                            </Button>
                            <Link
                                href={previewHref}
                                prefetch={false}
                                className="state-layer focus-ring inline-flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface"
                                title={t("page.gachaSimulator.costume.previewInCostume3d")}
                                aria-label={t("page.gachaSimulator.costume.previewInCostume3d")}
                            >
                                <Icon path={mdOpenInNew} size={18} />
                            </Link>
                        </div>
                    </div>

                    {donorName && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <Chip variant="assist" className="h-7 gap-1 px-2.5 type-label-s">
                                <Icon path={mdSwapHoriz} size={14} className="text-primary" />
                                <span>{t("page.gachaSimulator.costume.hairSwapChip", { character: donorName })}</span>
                            </Chip>
                        </div>
                    )}

                    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
                        <Checkbox
                            checked={selection.normalizeHeight}
                            onCheckedChange={checked => onChange({ ...selection, normalizeHeight: checked })}
                            label={<span className="type-label-m text-on-surface-variant">{t("page.gachaSimulator.costume.normalizeHeight")}</span>}
                        />
                        <Checkbox
                            checked={selection.stripExtraCurves}
                            onCheckedChange={checked => onChange({ ...selection, stripExtraCurves: checked })}
                            label={<span className="type-label-m text-on-surface-variant">{t("page.gachaSimulator.costume.stripExtraCurves")}</span>}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}
