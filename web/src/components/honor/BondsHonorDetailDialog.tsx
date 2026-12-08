"use client";
import React, { useEffect, useId, useRef, useState } from "react";
import Modal from "@/components/common/Modal";
import { Button, Radio, SegmentedButton } from "@/components/md3";
import { mdSwapHoriz, mdWandStars } from "@/components/md3/icons";
import { getAssetRegion } from "@/lib/assets";
import { IBondsHonor, IBondsHonorWord, IGameCharaUnit } from "@/types/honor";
import BondsDegreeImage from "./BondsDegreeImage";
import HonorLevelPicker, { useHonorLevelPreview } from "./HonorLevelPicker";
import { AssetSourceType } from "@/contexts/ThemeContext";
import { useSvgPreviewActions } from "@/hooks/useSvgPreviewActions";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterName } from "@/lib/i18n";

type HonorBadgeVariant = "main" | "sub";

interface BondsHonorDetailDialogProps {
    open: boolean;
    onClose: () => void;
    bondsHonor?: IBondsHonor;
    bondsHonorWords?: readonly IBondsHonorWord[];
    gameCharaUnits: IGameCharaUnit[];
    source?: AssetSourceType;
    /** The plate the caller already shows, so the dialog opens on it instead of the group's first word. */
    initialLevel?: number;
    initialWordId?: number;
    initialReversed?: boolean;
    /** The badge size the caller already shows; the frame preview opens a sub slot on the sub badge. */
    initialBadgeVariant?: HonorBadgeVariant;
    /**
     * Report the values back while the dialog is open. The encyclopedia passes nothing and keeps the
     * preview to itself; the player-frame preview mirrors them into the slot it is filling.
     */
    onLevelChange?: (level: number) => void;
    onWordChange?: (wordId: number) => void;
    onViewChange?: (viewType: "normal" | "reverse") => void;
    /** A footer button that closes the dialog; the encyclopedia passes nothing and uses the header X. */
    doneLabel?: string;
    /** A footer back button, for a caller that stepped in from a list of its own. */
    onBack?: () => void;
    /** Label for that footer back button; without it no back button is drawn. */
    backLabel?: string;
    /** Hide the copy/download header actions where the badge is not the thing being exported. */
    showPreviewActions?: boolean;
}

export default function BondsHonorDetailDialog({
    open,
    onClose,
    bondsHonor,
    bondsHonorWords = [],
    gameCharaUnits,
    source = "main-jp",
    initialLevel,
    initialWordId,
    initialReversed,
    initialBadgeVariant = "main",
    onLevelChange,
    onWordChange,
    onViewChange,
    doneLabel,
    onBack,
    backLabel,
    showPreviewActions = true,
}: BondsHonorDetailDialogProps) {
    const { t } = useI18n();
    const [badgeVariant, setBadgeVariant] = useState<HonorBadgeVariant>(initialBadgeVariant);
    const isSub = badgeVariant === "sub";
    const [reversed, setReversed] = useState(initialReversed ?? false);
    const [selectedWordId, setSelectedWordId] = useState<number | undefined>(initialWordId);
    const wordGroupName = useId();
    const previewRef = useRef<HTMLDivElement>(null);
    const { level, pickerProps } = useHonorLevelPreview(bondsHonor?.levels, initialLevel);
    const { headerActions, errorMessage } = useSvgPreviewActions({
        isOpen: open,
        previewRef,
        fileName: bondsHonor ? `${bondsHonor.name}_${bondsHonor.id}${isSub ? "_sub" : ""}` : "bonds_honor",
    });
    const gcu1 = bondsHonor
        ? gameCharaUnits.find(g => g.id === bondsHonor.gameCharacterUnitId1)
        : undefined;
    const gcu2 = bondsHonor
        ? gameCharaUnits.find(g => g.id === bondsHonor.gameCharacterUnitId2)
        : undefined;
    const words = bondsHonorWords.filter(word => word.bondsGroupId === bondsHonor?.bondsGroupId);
    const selectedWord = words.find(word => word.id === selectedWordId) ?? words[0];

    // Mirror the resolved values into whoever asked for them (the player-frame preview's slot).
    useEffect(() => {
        if (open && level?.level) onLevelChange?.(level.level);
    }, [open, level?.level, onLevelChange]);
    useEffect(() => {
        if (open && selectedWord) onWordChange?.(selectedWord.id);
    }, [open, selectedWord, onWordChange]);
    useEffect(() => {
        if (open) onViewChange?.(reversed ? "reverse" : "normal");
    }, [open, reversed, onViewChange]);

    const remixHref = (() => {
        if (!bondsHonor) return undefined;
        const params = new URLSearchParams();
        params.set("remix", "bonds");
        params.set("id", String(bondsHonor.id));
        params.set("region", getAssetRegion(source));
        if (level?.level) params.set("level", String(level.level));
        if (selectedWord) params.set("bondsWordId", String(selectedWord.id));
        if (reversed) params.set("view", "reverse");
        return `/honor-maker?${params.toString()}`;
    })();

    const showRemixAction = showPreviewActions && Boolean(remixHref);

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={bondsHonor?.name ?? t("page.honors.bondsDetailTitle")}
            size="md"
            headerActions={showPreviewActions ? headerActions : null}
            actions={doneLabel || (onBack && backLabel) || showRemixAction ? (
                <>
                    {showRemixAction && remixHref && (
                        <Button variant="tonal" icon={mdWandStars} href={remixHref}>
                            {t("page.honors.remixInMaker")}
                        </Button>
                    )}
                    {onBack && backLabel && (
                        <Button variant="text" onClick={onBack}>{backLabel}</Button>
                    )}
                    {doneLabel && <Button variant="filled" onClick={onClose}>{doneLabel}</Button>}
                </>
            ) : undefined}
        >
            {bondsHonor ? (
                <div className="space-y-5">
                    <div className="flex flex-col items-center gap-3">
                        <Button
                            size="xs"
                            className="h-9 shrink-0"
                            icon={mdSwapHoriz}
                            selected={reversed}
                            onClick={() => setReversed(value => !value)}
                        >
                            {t("page.honors.swapBondsCharacters")}
                        </Button>
                        <div className="flex min-h-[80px] w-full items-center justify-center">
                            <div ref={previewRef} className={isSub ? "w-full max-w-[180px]" : "w-full max-w-[380px]"}>
                                <BondsDegreeImage
                                    bondsHonor={bondsHonor}
                                    gameCharaUnits={gameCharaUnits}
                                    bondsHonorWordAssetbundleName={isSub ? undefined : selectedWord?.assetbundleName}
                                    viewType={reversed ? "reverse" : "normal"}
                                    honorLevel={level?.level}
                                    sub={isSub}
                                    source={source}
                                />
                            </div>
                        </div>
                        <SegmentedButton<HonorBadgeVariant>
                            density={-1}
                            className="w-auto min-w-[12rem]"
                            aria-label={t("page.honors.badgeVariant.label")}
                            value={badgeVariant}
                            onValueChange={setBadgeVariant}
                            options={[
                                { value: "main", label: t("page.honors.badgeVariant.main") },
                                { value: "sub", label: t("page.honors.badgeVariant.sub") },
                            ]}
                        />
                    </div>

                    <div className="space-y-0">
                        <InfoRow label="ID" value={String(bondsHonor.id)} />
                        <InfoRow label={t("common.field.name")} value={bondsHonor.name} />
                        <InfoRow label={t("common.field.rarity")} value={t(`common.honor.rarities.${bondsHonor.honorRarity}`) === `common.honor.rarities.${bondsHonor.honorRarity}` ? bondsHonor.honorRarity : t(`common.honor.rarities.${bondsHonor.honorRarity}`)} />
                        {gcu1 && (
                            <InfoRow label={t("common.filter.character1")} value={getCharacterName(t, gcu1.gameCharacterId)} />
                        )}
                        {gcu2 && (
                            <InfoRow label={t("common.filter.character2")} value={getCharacterName(t, gcu2.gameCharacterId)} />
                        )}
                    </div>

                    {level && (
                        <div className="space-y-2">
                            <HonorLevelPicker {...pickerProps} />
                            {level.description && <p className="type-body-m text-on-surface-variant">{level.description}</p>}
                        </div>
                    )}

                    {!isSub && words.length > 0 && (
                        <fieldset className="min-w-0">
                            <legend className="mb-3 type-title-s text-on-surface">{t("common.field.availableWords")}</legend>
                            <div className="space-y-2">
                                {words.map(word => {
                                    const selected = word.id === selectedWord?.id;
                                    return (
                                        <Radio
                                            key={word.id}
                                            name={wordGroupName}
                                            value={word.id}
                                            checked={selected}
                                            onSelect={() => setSelectedWordId(word.id)}
                                            className={"flex w-full gap-2 rounded-md3-md py-2 pl-2 pr-3 " + (selected
                                                ? "bg-primary-container text-on-primary-container"
                                                : "bg-surface-container hover:bg-surface-container-high")}
                                            label={(
                                                <span className="min-w-0 py-1">
                                                    <span className="block type-body-m">{word.name}</span>
                                                    {word.description && (
                                                        <span className={"mt-1 block type-body-s" + (selected ? "" : " text-on-surface-variant")}>
                                                            {word.description}
                                                        </span>
                                                    )}
                                                </span>
                                            )}
                                        />
                                    );
                                })}
                            </div>
                        </fieldset>
                    )}

                    {errorMessage && <p className="type-body-s text-error">{errorMessage}</p>}
                </div>
            ) : null}
        </Modal>
    );
}

function InfoRow({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex items-center justify-between gap-4 border-b border-outline-variant py-2.5 last:border-0">
            <span className="type-label-l text-on-surface-variant">{label}</span>
            <span className="max-w-[60%] text-right type-body-m text-on-surface">{value}</span>
        </div>
    );
}
