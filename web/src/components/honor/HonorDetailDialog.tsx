"use client";
import React, { useId, useRef, useState } from "react";
import Modal from "@/components/common/Modal";
import { Button, SegmentedButton, TextField } from "@/components/md3";
import { IHonorInfo, IHonorGroup, IHonorMission } from "@/types/honor";
import DegreeImage from "./DegreeImage";
import { AssetSourceType } from "@/contexts/ThemeContext";
import { useSvgPreviewActions } from "@/hooks/useSvgPreviewActions";
import { getHonorLevelSongRequirement } from "@/lib/honor-level-descriptions";
import { useI18n } from "@/contexts/I18nContext";
import { useCharacterHonorStyles } from "@/hooks/useCharacterHonorStyles";
import { characterHonorStyleOptions } from "@/lib/character-honor-styles";
import { supportsHonorStyle } from "@/lib/honor-art";

type HonorBadgeVariant = "main" | "sub";

interface HonorDetailDialogProps {
    open: boolean;
    onClose: () => void;
    honor?: IHonorInfo;
    honorGroup?: IHonorGroup;
    source?: AssetSourceType;
    honorMissions: readonly IHonorMission[];
}

export default function HonorDetailDialog({
    open,
    onClose,
    honor,
    honorGroup,
    source = "main-jp",
    honorMissions,
}: HonorDetailDialogProps) {
    const { t } = useI18n();
    const previewRef = useRef<HTMLDivElement>(null);
    const levelInputId = useId();
    // The compact badge is the same title in the 180x80 slot; it carries no word, so the look's
    // background is kept and only the word is dropped.
    const [badgeVariant, setBadgeVariant] = useState<HonorBadgeVariant>("main");
    const isSub = badgeVariant === "sub";
    const [previewLevel, setPreviewLevel] = useState<number>();
    const [levelInput, setLevelInput] = useState<string>();
    const [backgroundId, setBackgroundId] = useState("");
    const [wordId, setWordId] = useState("");
    const levels = honor?.levels;
    const levelIndex = Math.max(0, levels?.findIndex((level) => level.level === previewLevel) ?? 0);
    const level = levels?.[levelIndex];
    const currentLevel = level?.level ?? 0;
    const requirement = honor && level ? getHonorLevelSongRequirement(honor, level, honorMissions) : undefined;
    const styleTables = useCharacterHonorStyles(undefined, open && supportsHonorStyle(honor, honorGroup));
    const styles = honor && styleTables ? characterHonorStyleOptions(styleTables, honor.groupId) : undefined;

    function styleSegments(rows: readonly { id: number; name: string; description: string }[]) {
        return rows.map((row, index) => {
            // Both masterdata rows share the rank requirement when a style unlocks at that level.
            const requiredLevel = index > 0 && row.description
                ? levels?.find((entry) => entry.description === row.description)?.level
                : undefined;
            return {
                value: String(row.id),
                label: row.name,
                requiredLevel,
            };
        });
    }

    const backgrounds = styleSegments(styles?.backgrounds ?? []);
    const words = styleSegments(styles?.words ?? []);
    const background = backgrounds.find((option) => option.value === backgroundId && (option.requiredLevel ?? 0) <= currentLevel) ?? backgrounds[0];
    const word = words.find((option) => option.value === wordId && (option.requiredLevel ?? 0) <= currentLevel) ?? words[0];

    function changeStyle(value: string, options: typeof backgrounds, setStyleId: (id: string) => void) {
        const requiredLevel = options.find((option) => option.value === value)?.requiredLevel;
        if (requiredLevel !== undefined && requiredLevel > currentLevel) {
            setPreviewLevel(requiredLevel);
            setLevelInput(undefined);
        }
        setStyleId(value);
    }

    function changeLevelInput(value: string) {
        setLevelInput(value);
        if (/^\d+$/.test(value) && levels?.some((entry) => entry.level === Number(value))) {
            setPreviewLevel(Number(value));
        }
    }

    function stepLevel(step: -1 | 1) {
        const next = levels?.[levelIndex + step];
        if (!next) return;
        setPreviewLevel(next.level);
        setLevelInput(undefined);
    }

    const styleSuffix = background
        ? `_${background.value}${isSub || !word ? "" : `-${word.value}`}`
        : "";

    const { headerActions, errorMessage } = useSvgPreviewActions({
        isOpen: open,
        previewRef,
        fileName: honor ? `${honor.name}_${honor.id}${styleSuffix}${isSub ? "_sub" : ""}` : "honor",
    });

    return (
        <Modal
            isOpen={open}
            onClose={onClose}
            title={honor?.name ?? t("page.honors.normalDetailTitle")}
            size="md"
            headerActions={headerActions}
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
                        <div className="flex items-center justify-between gap-3">
                            <label htmlFor={levelInputId} className="shrink-0 type-title-s text-on-surface">
                                {t("page.honors.levelPreview.label")}
                            </label>
                            <div className="flex min-w-0 items-center gap-2">
                                <Button
                                    variant="outlined"
                                    className="shrink-0"
                                    aria-label={t("page.honors.levelPreview.decrease")}
                                    disabled={!levels?.[levelIndex - 1]}
                                    onClick={() => stepLevel(-1)}
                                >
                                    −1
                                </Button>
                                <TextField
                                    id={levelInputId}
                                    className="min-w-0 max-w-28"
                                    type="text"
                                    inputMode="numeric"
                                    prefixText="Lv."
                                    value={levelInput ?? String(level.level)}
                                    onValueChange={changeLevelInput}
                                    onBlur={() => setLevelInput(undefined)}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                            event.preventDefault();
                                            setLevelInput(undefined);
                                        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                                            event.preventDefault();
                                            stepLevel(event.key === "ArrowUp" ? 1 : -1);
                                        }
                                    }}
                                />
                                <Button
                                    variant="outlined"
                                    className="shrink-0"
                                    aria-label={t("page.honors.levelPreview.increase")}
                                    disabled={!levels?.[levelIndex + 1]}
                                    onClick={() => stepLevel(1)}
                                >
                                    +1
                                </Button>
                            </div>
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
