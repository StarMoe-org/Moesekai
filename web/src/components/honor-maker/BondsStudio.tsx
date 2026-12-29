"use client";

import React, { useEffect, useState } from "react";
import {
    Button,
    SectionCard,
    Switch,
} from "@/components/md3";
import { mdSwapHoriz } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { getBlankStampUrl } from "@/lib/honor-maker/blank-stamp";
import {
    UNIT_META,
    VIRTUAL_SINGER_ROMAJI,
    characterUnitToBaseId,
    characterUnitToUnit,
    getCharacterColor,
    getDefaultBlankStampPath,
} from "@/lib/honor-maker/constants";
import { getBondsGroupIdForPair, loadRegionHonorMaster } from "@/lib/honor-maker/master";
import { saveUploadedImage } from "@/lib/honor-maker/storage";
import type {
    BondsBgType,
    BondsRenderConfig,
    BondsSideConfig,
    BondsWordEntry,
    FrameKind,
    HonorRarity,
    SpecialFrameEntry,
} from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";
import CharacterPicker from "./CharacterPicker";
import SpecialFrameModal from "./SpecialFrameModal";
import StampPickerModal from "./StampPickerModal";
import { CharacterTrigger, ChoiceGroup, FieldLabel, NumberStepper } from "./StudioControls";
import WordControls from "./WordControls";

interface BondsStudioProps {
    config: BondsRenderConfig;
    onChange: (next: BondsRenderConfig) => void;
    specialFrames: readonly SpecialFrameEntry[];
    onNotify: (msg: string) => void;
}

const RARITIES: readonly HonorRarity[] = ["low", "middle", "high", "highest"];

export function characterShortLabel(t: (key: string) => string, unitId: number): string {
    const cid = characterUnitToBaseId(unitId);
    const base = VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");
    if (unitId >= 27) {
        const u = UNIT_META[characterUnitToUnit(unitId)]?.short ?? "";
        return `${base} (${u})`;
    }
    return base;
}

export default function BondsStudio({
    config,
    onChange,
    specialFrames,
    onNotify,
}: BondsStudioProps) {
    const { t } = useI18n();
    const [pickerTarget, setPickerTarget] = useState<
        { side: "left" | "right"; purpose: "avatar" | "bg" } | null
    >(null);
    const [stampSideTarget, setStampSideTarget] = useState<"left" | "right" | null>(null);
    const [frameModalOpen, setFrameModalOpen] = useState(false);
    const [pairWords, setPairWords] = useState<BondsWordEntry[]>([]);

    const leftCid =
        config.left.source_type === "blank_stamp"
            ? (config.left.bg_character_id ?? characterUnitToBaseId(config.left.character_unit_id))
            : characterUnitToBaseId(config.left.character_unit_id);
    const rightCid =
        config.right.source_type === "blank_stamp"
            ? (config.right.bg_character_id ?? characterUnitToBaseId(config.right.character_unit_id))
            : characterUnitToBaseId(config.right.character_unit_id);

    const hasDistinctCharPair =
        (config.left.source_type === "character" || config.left.source_type === "blank_stamp")
        && (config.right.source_type === "character" || config.right.source_type === "blank_stamp")
        && leftCid !== rightCid;

    useEffect(() => {
        if (!hasDistinctCharPair) return;
        let cancelled = false;
        const region = config.word.engine === "cn" ? "cn" : "jp";
        const groupId = getBondsGroupIdForPair(leftCid, rightCid);
        void loadRegionHonorMaster(region).then((master) => {
            if (!cancelled) {
                setPairWords(master.bondsWordsByGroup.get(groupId) ?? []);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [hasDistinctCharPair, leftCid, rightCid, config.word.engine]);

    const visiblePairWords = hasDistinctCharPair ? pairWords : [];

    const patch = (partial: Partial<BondsRenderConfig>) => {
        onChange({ ...config, ...partial });
    };

    const patchSide = (side: "left" | "right", partial: Partial<BondsSideConfig>) => {
        onChange({
            ...config,
            [side]: { ...config[side], ...partial },
        });
    };

    const swapSides = () => {
        onChange({
            ...config,
            left: { ...config.right },
            right: { ...config.left },
        });
    };

    const charLabel = (unitId: number) => characterShortLabel(t, unitId);

    return (
        <div className="space-y-4">
            {/* Section 1: Left & Right Characters and Split Background */}
            <SectionCard
                title={t("page.honorMaker.bonds.sectionCharacters")}
                actions={
                    <Button size="xs" variant="outlined" icon={mdSwapHoriz} onClick={swapSides}>
                        {t("page.honorMaker.bonds.swapSides")}
                    </Button>
                }
            >
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                    {(["left", "right"] as const).map((sideKey) => (
                        <BondsSideEditor
                            key={sideKey}
                            sideKey={sideKey}
                            side={config[sideKey]}
                            charLabel={charLabel}
                            onPatch={(p) => patchSide(sideKey, p)}
                            onPickAvatar={() =>
                                setPickerTarget({ side: sideKey, purpose: "avatar" })
                            }
                            onPickStamp={() => setStampSideTarget(sideKey)}
                            onPickBgChar={() =>
                                setPickerTarget({ side: sideKey, purpose: "bg" })
                            }
                            onNotify={onNotify}
                        />
                    ))}
                </div>
            </SectionCard>

            {/* Section 2: Typography / Word */}
            <SectionCard title={t("page.honorMaker.bonds.sectionWord")}>
                <WordControls
                    word={config.word}
                    rarity={config.rarity}
                    onChange={(word) => patch({ word })}
                    variant="basic"
                    bondsQuickWords={visiblePairWords}
                    defaultModalKind="bonds"
                    defaultModalCharId={
                        config.left.source_type === "character" || config.left.source_type === "blank_stamp"
                            ? leftCid
                            : undefined
                    }
                    defaultModalCharId2={
                        config.right.source_type === "character" || config.right.source_type === "blank_stamp"
                            ? rightCid
                            : undefined
                    }
                    defaultRegion={config.word.engine === "cn" ? "cn" : "jp"}
                    onNotify={onNotify}
                />
            </SectionCard>

            {/* Section 3: Rarity, Frame & Level Stars */}
            <SectionCard title={t("page.honorMaker.bonds.sectionFrame")}>
                <div className="space-y-4">
                    <div>
                        <FieldLabel>{t("page.honorMaker.common.rarityLabel")}</FieldLabel>
                        <ChoiceGroup<HonorRarity>
                            value={config.rarity}
                            onChange={(rarity) => patch({ rarity })}
                            options={RARITIES.map((r) => ({
                                value: r,
                                label: t(`page.honorMaker.rarities.${r}`),
                            }))}
                        />
                    </div>

                    <div>
                        <FieldLabel>{t("page.honorMaker.common.frameKindLabel")}</FieldLabel>
                        <ChoiceGroup<FrameKind>
                            value={config.frame_kind}
                            onChange={(v) => {
                                patch({ frame_kind: v });
                                if (v === "special") setFrameModalOpen(true);
                            }}
                            options={[
                                { value: "standard", label: t("page.honorMaker.frames.standard") },
                                { value: "white", label: t("page.honorMaker.frames.white") },
                                { value: "special", label: t("page.honorMaker.frames.special") },
                                { value: "none", label: t("page.honorMaker.frames.none") },
                            ]}
                        />
                        {config.frame_kind === "special" && (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md3-md bg-surface-container-low px-3 py-2">
                                <span className="truncate type-body-s text-on-surface-variant">
                                    {config.special_frame_name || t("page.honorMaker.frames.unselected")}
                                </span>
                                <Button
                                    size="xs"
                                    variant="tonal"
                                    onClick={() => setFrameModalOpen(true)}
                                >
                                    {t("page.honorMaker.frames.chooseSpecial")}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="space-y-3 rounded-md3-md bg-surface-container-low p-3">
                        <Switch
                            checked={config.show_stars}
                            onCheckedChange={(v) => patch({ show_stars: v })}
                            label={t("page.honorMaker.bonds.showStars")}
                        />
                        {config.show_stars && (
                            <NumberStepper
                                label={t("page.honorMaker.levelLabel")}
                                value={config.level}
                                min={0}
                                max={10}
                                onChange={(level) => patch({ level })}
                            />
                        )}
                    </div>
                </div>
            </SectionCard>

            <CharacterPicker
                isOpen={pickerTarget !== null}
                onClose={() => setPickerTarget(null)}
                mode={pickerTarget?.purpose === "bg" ? "base26" : "unit56"}
                selectedId={
                    pickerTarget
                        ? pickerTarget.purpose === "bg"
                            ? config[pickerTarget.side].bg_character_id
                                ?? characterUnitToBaseId(config[pickerTarget.side].character_unit_id)
                            : config[pickerTarget.side].character_unit_id
                        : 1
                }
                onSelect={(id) => {
                    if (!pickerTarget) return;
                    if (pickerTarget.purpose === "bg") {
                        patchSide(pickerTarget.side, {
                            bg_character_id: id,
                            bg_color: getCharacterColor(id),
                        });
                    } else {
                        const cid = characterUnitToBaseId(id);
                        patchSide(pickerTarget.side, {
                            character_unit_id: id,
                            bg_character_id: null,
                            bg_color: getCharacterColor(cid),
                        });
                    }
                }}
            />

            <StampPickerModal
                isOpen={stampSideTarget !== null}
                onClose={() => setStampSideTarget(null)}
                selectedPath={
                    stampSideTarget ? (config[stampSideTarget].blank_stamp_path ?? null) : null
                }
                defaultCharacterId={
                    stampSideTarget
                        ? config[stampSideTarget].bg_character_id
                            ?? characterUnitToBaseId(config[stampSideTarget].character_unit_id)
                        : leftCid
                }
                onSelect={(imgPath, entry) => {
                    if (!stampSideTarget) return;
                    patchSide(stampSideTarget, {
                        blank_stamp_path: imgPath,
                        ...(entry && entry.characterId > 0
                            ? {
                                bg_character_id: entry.characterId,
                                bg_color: getCharacterColor(entry.characterId),
                            }
                            : {}),
                    });
                }}
            />

            <SpecialFrameModal
                isOpen={frameModalOpen}
                onClose={() => setFrameModalOpen(false)}
                frames={specialFrames}
                selectedFrame={config.special_frame_name}
                rarity={config.rarity}
                onSelect={(entry) =>
                    patch({
                        frame_kind: "special",
                        special_frame_name: entry.frameName,
                        special_frame_region: entry.region,
                    })
                }
            />
        </div>
    );
}

interface BondsSideEditorProps {
    sideKey: "left" | "right";
    side: BondsSideConfig;
    charLabel: (unitId: number) => string;
    onPatch: (partial: Partial<BondsSideConfig>) => void;
    onPickAvatar: () => void;
    onPickStamp: () => void;
    onPickBgChar: () => void;
    onNotify: (msg: string) => void;
}

function BondsSideEditor({
    sideKey,
    side,
    charLabel,
    onPatch,
    onPickAvatar,
    onPickStamp,
    onPickBgChar,
    onNotify,
}: BondsSideEditorProps) {
    const { t } = useI18n();
    const avatarInputRef = React.useRef<HTMLInputElement>(null);
    const bgInputRef = React.useRef<HTMLInputElement>(null);

    const avatarCid = characterUnitToBaseId(side.character_unit_id);
    const bgCid = side.bg_character_id ?? avatarCid;
    const activeStampPath = side.blank_stamp_path || getDefaultBlankStampPath(bgCid);

    const handleUpload = async (
        e: React.ChangeEvent<HTMLInputElement>,
        field: "upload_id" | "bg_upload_id",
    ) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const saved = await saveUploadedImage(file);
            onPatch({ [field]: saved.uploadId });
            onNotify(t("page.honorMaker.toast.imageUploaded"));
        } catch {
            onNotify(t("page.honorMaker.errors.uploadFailed"));
        }
    };

    const handleSourceChange = (nextSource: BondsSideConfig["source_type"]) => {
        if (nextSource === "blank_stamp") {
            onPatch({
                source_type: "blank_stamp",
                blank_stamp_path: side.blank_stamp_path || getDefaultBlankStampPath(bgCid),
                strip_white_outline: side.strip_white_outline ?? true,
            });
            return;
        }
        onPatch({ source_type: nextSource });
    };

    return (
        <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3.5">
            <div className="type-title-s text-on-surface">
                {t(`page.honorMaker.bonds.sides.${sideKey}`)}
            </div>

            <ChoiceGroup<BondsSideConfig["source_type"]>
                size="xs"
                value={side.source_type}
                onChange={handleSourceChange}
                label={t(`page.honorMaker.bonds.sides.${sideKey}`)}
                options={(["character", "blank_stamp", "upload", "none"] as const).map((st) => ({
                    value: st,
                    label: t(`page.honorMaker.bonds.sources.${st}`),
                }))}
            />

            {side.source_type === "character" && (
                <CharacterTrigger
                    characterId={avatarCid}
                    label={charLabel(side.character_unit_id)}
                    actionLabel={t("page.honorMaker.common.change")}
                    onClick={onPickAvatar}
                />
            )}

            {side.source_type === "blank_stamp" && (
                <button
                    type="button"
                    onClick={onPickStamp}
                    className="state-layer focus-ring flex w-full items-center gap-3 rounded-md3-md border border-outline-variant bg-surface-container p-2.5 text-left hover:bg-surface-container-high"
                >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 p-0.5">
                        <img
                            src={getBlankStampUrl(activeStampPath)}
                            alt={activeStampPath}
                            className="max-h-9 max-w-9 object-contain"
                        />
                    </span>
                    <span className="min-w-0 flex-1 truncate type-label-l text-on-surface">
                        {charLabel(side.character_unit_id)}
                    </span>
                    <span className="shrink-0 rounded-md3-sm bg-secondary-container px-2.5 py-1 type-label-s text-on-secondary-container">
                        {t("page.honorMaker.common.change")}
                    </span>
                </button>
            )}

            {side.source_type === "upload" && (
                <div>
                    <Button
                        size="s"
                        variant="outlined"
                        className="w-full"
                        onClick={() => avatarInputRef.current?.click()}
                    >
                        {side.upload_id
                            ? t("page.honorMaker.common.replaceImage")
                            : t("page.honorMaker.common.uploadImage")}
                    </Button>
                    <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleUpload(e, "upload_id")}
                        className="hidden"
                    />
                </div>
            )}

            {/* Side background */}
            <div className="space-y-2.5 border-t border-outline-variant pt-3">
                <FieldLabel>{t("page.honorMaker.bonds.sideBgLabel")}</FieldLabel>
                <ChoiceGroup<BondsBgType>
                    size="xs"
                    value={side.bg_type}
                    onChange={(bt) => onPatch({ bg_type: bt })}
                    options={(["character", "solid", "gradient", "auto_avatar", "upload"] as const).map((bt) => ({
                        value: bt,
                        label: t(`page.honorMaker.bonds.bgTypes.${bt}`),
                    }))}
                />

                {side.bg_type === "character" && (
                    <CharacterTrigger
                        characterId={bgCid}
                        label={charLabel(bgCid)}
                        actionLabel={t("page.honorMaker.common.change")}
                        onClick={onPickBgChar}
                    />
                )}

                {(side.bg_type === "solid" || side.bg_type === "gradient") && (
                    <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-1.5 type-label-m text-on-surface">
                            <input
                                type="color"
                                value={side.bg_color}
                                onChange={(e) => onPatch({ bg_color: e.target.value })}
                                className="size-7 cursor-pointer rounded border border-outline bg-transparent"
                            />
                            {t("page.honorMaker.common.primaryColor")}
                        </label>
                        {side.bg_type === "gradient" && (
                            <label className="flex items-center gap-1.5 type-label-m text-on-surface">
                                <input
                                    type="color"
                                    value={side.bg_color_2}
                                    onChange={(e) => onPatch({ bg_color_2: e.target.value })}
                                    className="size-7 cursor-pointer rounded border border-outline bg-transparent"
                                />
                                {t("page.honorMaker.common.secondaryColor")}
                            </label>
                        )}
                    </div>
                )}

                {side.bg_type === "upload" && (
                    <div>
                        <Button
                            size="xs"
                            variant="outlined"
                            className="w-full"
                            onClick={() => bgInputRef.current?.click()}
                        >
                            {side.bg_upload_id
                                ? t("page.honorMaker.common.replaceBgImage")
                                : t("page.honorMaker.common.uploadBgImage")}
                        </Button>
                        <input
                            ref={bgInputRef}
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleUpload(e, "bg_upload_id")}
                            className="hidden"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
