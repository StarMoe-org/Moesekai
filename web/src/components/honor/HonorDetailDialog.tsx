"use client";
import React, { useEffect, useRef, useState } from "react";
import Modal from "@/components/common/Modal";
import { Button, SegmentedButton } from "@/components/md3";
import { mdWandStars } from "@/components/md3/icons";
import { getAssetRegion } from "@/lib/assets";
import { IHonorInfo, IHonorGroup, IHonorMission } from "@/types/honor";
import DegreeImage from "./DegreeImage";
import HonorLevelPicker, { useHonorLevelPreview } from "./HonorLevelPicker";
import { AssetSourceType } from "@/contexts/ThemeContext";
import { useSvgPreviewActions } from "@/hooks/useSvgPreviewActions";
import { getHonorLevelSongRequirement } from "@/lib/honor-level-descriptions";
import { useI18n } from "@/contexts/I18nContext";
import { useCharacterHonorStyles } from "@/hooks/useCharacterHonorStyles";
import { characterHonorStyleOptions, getCharacterHonorStyleRequiredLevel } from "@/lib/character-honor-styles";
import { supportsHonorStyle } from "@/lib/honor-art";

type HonorBadgeVariant = "main" | "sub";

interface HonorDetailDialogProps {
    open: boolean;
    onClose: () => void;
    honor?: IHonorInfo;
    honorGroup?: IHonorGroup;
    source?: AssetSourceType;
    honorMissions: readonly IHonorMission[];
    levelDescriptions?: readonly string[];
    initialLevel?: number;
    initialBackgroundId?: number;
    initialWordId?: number;
    /** The badge size the caller already shows; the frame preview opens a sub slot on the sub badge. */
    initialBadgeVariant?: HonorBadgeVariant;
    /**
     * Report the values back while the dialog is open. The encyclopedia passes nothing and keeps the
     * preview to itself; the player-frame preview mirrors them into the slot it is filling, so the
     * frame there draws exactly what this dialog shows.
     */
    onLevelChange?: (level: number) => void;
    onStyleChange?: (style: { backgroundId?: number; wordId?: number }) => void;
    /** A footer button that closes the dialog; the encyclopedia passes nothing and uses the header X. */
    doneLabel?: string;
    /** A footer back button, for a caller that stepped in from a list of its own. */
    onBack?: () => void;
    /** Label for that footer back button; without it no back button is drawn. */
    backLabel?: string;
    /** Hide the copy/download header actions where the badge is not the thing being exported. */
    showPreviewActions?: boolean;
}

export default function HonorDetailDialog({
    open,
    onClose,
    honor,
    honorGroup,
    source = "main-jp",
    honorMissions,
    levelDescriptions,
    initialLevel,
    initialBackgroundId,
    initialWordId,
    initialBadgeVariant = "main",
    onLevelChange,
    onStyleChange,
    doneLabel,
    onBack,
    backLabel,
    showPreviewActions = true,
}: HonorDetailDialogProps) {
    const { t } = useI18n();
    const previewRef = useRef<HTMLDivElement>(null);
    // The compact badge is the same title in the 180x80 slot; it carries no word, so the look's
    // background is kept and only the word is dropped.
    const [badgeVariant, setBadgeVariant] = useState<HonorBadgeVariant>(initialBadgeVariant);
    const isSub = badgeVariant === "sub";
    const [backgroundId, setBackgroundId] = useState(initialBackgroundId?.toString() ?? "");
    const [wordId, setWordId] = useState(initialWordId?.toString() ?? "");
    const levels = honor?.levels;
    const { level, levelIndex, selectLevel, pickerProps } = useHonorLevelPreview(levels, initialLevel);
    const resolvedDescriptions = levelDescriptions?.length === levels?.length ? levelDescriptions : undefined;
    const description = resolvedDescriptions?.[levelIndex] ?? level?.description;
    const currentLevel = level?.level ?? 0;
    const requirement = honor && level ? getHonorLevelSongRequirement(honor, level, honorMissions) : undefined;
    const styleTables = useCharacterHonorStyles(undefined, open && supportsHonorStyle(honor, honorGroup));
    const styles = honor && styleTables ? characterHonorStyleOptions(styleTables, honor.groupId) : undefined;

    function styleSegments(rows: readonly { id: number; name: string; seq: number; description: string }[]) {
        return rows.map((row) => ({
            value: String(row.id),
            label: row.name,
            requiredLevel: getCharacterHonorStyleRequiredLevel(levels, row),
        }));
    }

    const backgrounds = styleSegments(styles?.backgrounds ?? []);
    const words = styleSegments(styles?.words ?? []);
    const background = backgrounds.find((option) => option.value === backgroundId && (option.requiredLevel ?? 0) <= currentLevel) ?? backgrounds[0];
    const word = words.find((option) => option.value === wordId && (option.requiredLevel ?? 0) <= currentLevel) ?? words[0];

    function changeStyle(value: string, options: typeof backgrounds, setStyleId: (id: string) => void) {
        const requiredLevel = options.find((option) => option.value === value)?.requiredLevel;
        if (requiredLevel !== undefined && requiredLevel > currentLevel) {
            selectLevel(requiredLevel);
        }
        setStyleId(value);
    }

    // Mirror what the dialog shows into whoever asked for it (the player-frame preview's slot). Both
    // effects report the *resolved* values, so a style the level has not unlocked reports the
    // fallback the badge itself is drawn with instead of the stored choice.
    useEffect(() => {
        if (open && level?.level) onLevelChange?.(level.level);
    }, [open, level?.level, onLevelChange]);
    useEffect(() => {
        if (!open) return;
        onStyleChange?.({
            backgroundId: background ? Number(background.value) : undefined,
            wordId: word ? Number(word.value) : undefined,
        });
        // `background` / `word` are rebuilt on every render; their ids are what actually changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, background?.value, word?.value, onStyleChange]);

    const styleSuffix = background
        ? `_${background.value}${isSub || !word ? "" : `-${word.value}`}`
        : "";

    const { headerActions, errorMessage } = useSvgPreviewActions({
        isOpen: open,
        previewRef,
        fileName: honor ? `${honor.name}_${honor.id}${styleSuffix}${isSub ? "_sub" : ""}` : "honor",
    });

    const remixHref = (() => {
        if (!honor) return undefined;
        const params = new URLSearchParams();
        params.set("remix", "normal");
        params.set("id", String(honor.id));
        params.set("region", getAssetRegion(source));
        if (currentLevel > 0) params.set("level", String(currentLevel));
        if (background) params.set("bgId", background.value);
        if (word) params.set("wordId", word.value);
        if (requirement !== undefined) params.set("fcap", String(requirement));
        return `/honor-maker?${params.toString()}`;
    })();

    const showRemixAction = showPreviewActions && Boolean(remixHref);

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={honor?.name ?? t("page.honors.normalDetailTitle")}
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
            {honor ? (
                <div className="space-y-5">
                    <div className="flex flex-col items-center gap-3">
                        <div className="flex min-h-[80px] w-full items-center justify-center">
                            <div ref={previewRef} className={isSub ? "w-full max-w-[180px]" : "w-full max-w-[380px]"}>
                                <DegreeImage
                                    honor={honor}
                                    honorGroup={honorGroup}
                                    honorLevel={level?.level}
                                    fcapCount={requirement}
                                    sub={isSub}
                                    source={source}
                                    honorBackgroundId={background ? Number(background.value) : undefined}
                                    honorWordId={isSub || !word ? undefined : Number(word.value)}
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
                        <InfoRow label="ID" value={String(honor.id)} />
                        <InfoRow label={t("common.field.name")} value={honor.name} />
                        {honorGroup && (
                            <InfoRow label={t("common.field.honorGroup")} value={honorGroup.name} />
                        )}
                        {honorGroup && (
                            <InfoRow label={t("common.field.type")} value={t(`common.honor.types.${honorGroup.honorType}`) === `common.honor.types.${honorGroup.honorType}` ? honorGroup.honorType.replace(/_/g, " ") : t(`common.honor.types.${honorGroup.honorType}`)} />
                        )}
                        {honor.honorRarity && (
                            <InfoRow label={t("common.field.rarity")} value={t(`common.honor.rarities.${honor.honorRarity}`) === `common.honor.rarities.${honor.honorRarity}` ? honor.honorRarity : t(`common.honor.rarities.${honor.honorRarity}`)} />
                        )}
                    </div>

                    {level && (
                        <div className="space-y-2">
                            <HonorLevelPicker {...pickerProps} />
                            {description && <p className="type-body-m text-on-surface-variant">{description}</p>}
                        </div>
                    )}

                    {(backgrounds.length > 1 || (!isSub && words.length > 1)) && (
                        <div className="grid gap-3">
                            {background && backgrounds.length > 1 && (
                                <div className="space-y-1.5">
                                    <p className="type-label-l text-on-surface-variant">{t("page.honors.characterStyle.background")}</p>
                                    <SegmentedButton
                                        density={-1}
                                        aria-label={t("page.honors.characterStyle.background")}
                                        value={background.value}
                                        onValueChange={(value) => changeStyle(value, backgrounds, setBackgroundId)}
                                        options={backgrounds}
                                    />
                                </div>
                            )}
                            {!isSub && word && words.length > 1 && (
                                <div className="space-y-1.5">
                                    <p className="type-label-l text-on-surface-variant">{t("page.honors.characterStyle.word")}</p>
                                    <SegmentedButton
                                        density={-1}
                                        aria-label={t("page.honors.characterStyle.word")}
                                        value={word.value}
                                        onValueChange={(value) => changeStyle(value, words, setWordId)}
                                        options={words}
                                    />
                                </div>
                            )}
                        </div>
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
