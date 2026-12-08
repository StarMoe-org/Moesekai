"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Button,
    Chip,
    Icon,
    SectionCard,
    SegmentedButton,
    Slider,
    Switch,
    cn,
} from "@/components/md3";
import {
    mdKeyboardArrowDown,
    mdKeyboardArrowUp,
    mdSearch,
    mdSwapHoriz,
    mdUpload,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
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
    SplitMode,
} from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";
import CharacterPicker from "./CharacterPicker";
import SpecialFrameModal from "./SpecialFrameModal";
import StampPickerModal from "./StampPickerModal";
import WordControls from "./WordControls";

interface BondsStudioProps {
    config: BondsRenderConfig;
    onChange: (next: BondsRenderConfig) => void;
    specialFrames: readonly SpecialFrameEntry[];
    onNotify: (msg: string) => void;
}

const RARITIES: readonly HonorRarity[] = ["low", "middle", "high", "highest"];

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

    const charLabel = (unitId: number) => {
        const cid = characterUnitToBaseId(unitId);
        const base = VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");
        if (unitId >= 27) {
            const u = UNIT_META[characterUnitToUnit(unitId)]?.short ?? "";
            return `${base} (${u})`;
        }
        return base;
    };

    return (
        <div className="space-y-4">
            {/* Section 1: Left & Right Characters and Split Background */}
            <SectionCard
                title={t("page.honorMaker.bonds.sectionCharacters")}
                actions={
                    <Button size="xs" variant="tonal" icon={mdSwapHoriz} onClick={swapSides}>
                        {t("page.honorMaker.bonds.swapSides")}
                    </Button>
                }
            >
                <div className="space-y-4">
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

                    {/* Split seam controls */}
                    <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-label-m text-on-surface-variant">
                                {t("page.honorMaker.bonds.splitMode")}
                            </span>
                            <SegmentedButton<SplitMode>
                                density={-2}
                                className="w-auto"
                                value={config.split_mode}
                                onValueChange={(v) => patch({ split_mode: v })}
                                options={[
                                    { value: "sharp", label: t("page.honorMaker.bonds.splits.sharp") },
                                    { value: "diagonal", label: t("page.honorMaker.bonds.splits.diagonal") },
                                    { value: "soft", label: t("page.honorMaker.bonds.splits.soft") },
                                ]}
                            />
                        </div>
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>{t("page.honorMaker.bonds.splitPosition")}</span>
                                <span>{Math.round(config.split_position * 100)}%</span>
                            </div>
                            <Slider
                                min={0.25}
                                max={0.75}
                                step={0.01}
                                value={config.split_position}
                                onValueChange={(v) => patch({ split_position: Math.round(v * 100) / 100 })}
                            />
                        </div>
                    </div>
                </div>
            </SectionCard>

            {/* Section 2: Typography / Word */}
            <SectionCard title={t("page.honorMaker.bonds.sectionWord")}>
                <WordControls
                    word={config.word}
                    rarity={config.rarity}
                    onChange={(word) => patch({ word })}
                    showSubToggle
                    showWordOnSub={config.show_word_on_sub}
                    onShowWordOnSubChange={(v) => patch({ show_word_on_sub: v })}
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

            {/* Section 3: Rarity, Special Frame & Level Stars */}
            <SectionCard title={t("page.honorMaker.bonds.sectionFrame")}>
                <div className="space-y-4">
                    <div className="space-y-1.5">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.common.rarityLabel")}
                        </span>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {RARITIES.map((r) => (
                                <button
                                    key={r}
                                    type="button"
                                    onClick={() => patch({ rarity: r })}
                                    className={cn(
                                        "state-layer focus-ring rounded-md3-md border px-3 py-2 text-center type-label-l transition-colors",
                                        config.rarity === r
                                            ? "border-primary bg-primary-container text-on-primary-container"
                                            : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                    )}
                                >
                                    {t(`page.honorMaker.rarities.${r}`)}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.common.frameKindLabel")}
                        </span>
                        <SegmentedButton<FrameKind>
                            density={-1}
                            value={config.frame_kind}
                            onValueChange={(v) => {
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
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low px-3 py-2">
                                <span className="truncate type-body-s text-on-surface-variant">
                                    {config.special_frame_name || t("page.honorMaker.frames.unselected")}
                                </span>
                                <Button
                                    size="xs"
                                    variant="tonal"
                                    icon={mdSearch}
                                    onClick={() => setFrameModalOpen(true)}
                                >
                                    {t("page.honorMaker.frames.chooseSpecial")}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Switch
                            checked={config.show_stars}
                            onCheckedChange={(v) => patch({ show_stars: v })}
                            label={t("page.honorMaker.bonds.showStars")}
                        />
                        {config.show_stars && (
                            <div className="flex flex-wrap gap-1.5">
                                {Array.from({ length: 11 }, (_, lv) => (
                                    <Chip
                                        key={lv}
                                        variant="filter"
                                        selected={config.level === lv}
                                        onClick={() => patch({ level: lv })}
                                        className={cn(
                                            "h-8 min-w-9 justify-center px-2.5 type-label-m",
                                            lv > 5 && config.level !== lv && "border-tertiary/50 text-tertiary",
                                        )}
                                    >
                                        {lv === 0 ? "0" : `Lv.${lv}`}
                                    </Chip>
                                ))}
                            </div>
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
    const [fineOpen, setFineOpen] = useState(false);
    const avatarInputRef = useRef<HTMLInputElement>(null);
    const bgInputRef = useRef<HTMLInputElement>(null);

    const avatarCid = characterUnitToBaseId(side.character_unit_id);
    const bgCid = side.bg_character_id ?? avatarCid;
    const activeStampPath = side.blank_stamp_path || getDefaultBlankStampPath(bgCid);
    const hasTransformChanges =
        side.scale !== 1
        || side.offset_x !== 0
        || side.offset_y !== 0
        || side.flip_x
        || !side.clip_center;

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

    const sourceTypes: readonly BondsSideConfig["source_type"][] = useMemo(
        () => ["character", "blank_stamp", "upload", "none"],
        [],
    );

    const bgTypes: readonly BondsBgType[] = useMemo(
        () => ["character", "solid", "gradient", "auto_avatar", "upload"],
        [],
    );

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
        <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
            <div className="flex items-center justify-between">
                <span className="type-title-s text-on-surface">
                    {t(`page.honorMaker.bonds.sides.${sideKey}`)}
                </span>
            </div>

            <div className="flex flex-wrap gap-1">
                {sourceTypes.map((st) => (
                    <Chip
                        key={st}
                        variant="filter"
                        selected={side.source_type === st}
                        onClick={() => handleSourceChange(st)}
                        className="h-7 px-2.5 type-label-s"
                    >
                        {t(`page.honorMaker.bonds.sources.${st}`)}
                    </Chip>
                ))}
            </div>

            {side.source_type === "character" && (
                <button
                    type="button"
                    onClick={onPickAvatar}
                    className="state-layer focus-ring flex w-full items-center gap-2.5 rounded-md3-md border border-outline-variant bg-surface-container p-2 text-left"
                >
                    <img
                        src={getCharacterIconUrl(avatarCid)}
                        alt={charLabel(side.character_unit_id)}
                        className="size-9 rounded-full object-cover"
                    />
                    <div className="min-w-0 flex-1">
                        <div className="truncate type-label-l text-on-surface">
                            {charLabel(side.character_unit_id)}
                        </div>
                        <div className="type-label-s text-on-surface-variant">
                            {t("page.honorMaker.bonds.clickToChangeChar")}
                        </div>
                    </div>
                </button>
            )}

            {side.source_type === "blank_stamp" && (
                <div className="space-y-2">
                    <button
                        type="button"
                        onClick={onPickStamp}
                        className="state-layer focus-ring flex w-full items-center gap-2.5 rounded-md3-md border border-outline-variant bg-surface-container p-2 text-left"
                    >
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 p-0.5">
                            <img
                                src={getBlankStampUrl(activeStampPath)}
                                alt={activeStampPath}
                                className="max-h-9 max-w-9 object-contain"
                            />
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="truncate type-label-l text-on-surface">
                                {activeStampPath}
                            </div>
                            <div className="type-label-s text-on-surface-variant">
                                {t("page.honorMaker.bonds.clickToChangeStamp")}
                            </div>
                        </div>
                    </button>
                    <Switch
                        checked={side.strip_white_outline ?? true}
                        onCheckedChange={(v) => onPatch({ strip_white_outline: v })}
                        label={t("page.honorMaker.custom.stripWhiteOutline")}
                    />
                </div>
            )}

            {side.source_type === "upload" && (
                <div className="space-y-2">
                    <Button
                        size="xs"
                        variant="tonal"
                        icon={mdUpload}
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
                    <div className="flex flex-wrap gap-3">
                        <Switch
                            checked={side.circle_crop}
                            onCheckedChange={(v) => onPatch({ circle_crop: v })}
                            label={t("page.honorMaker.common.circleCrop")}
                        />
                        {!side.circle_crop && (
                            <>
                                <Switch
                                    checked={side.auto_trim}
                                    onCheckedChange={(v) => onPatch({ auto_trim: v })}
                                    label={t("page.honorMaker.common.autoTrim")}
                                />
                                <Switch
                                    checked={Boolean(side.strip_white_outline)}
                                    onCheckedChange={(v) => onPatch({ strip_white_outline: v })}
                                    label={t("page.honorMaker.custom.stripWhiteOutline")}
                                />
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* Side background */}
            <div className="space-y-2 border-t border-outline-variant pt-2.5">
                <span className="block type-label-s text-on-surface-variant">
                    {t("page.honorMaker.bonds.sideBgLabel")}
                </span>
                <div className="flex flex-wrap gap-1">
                    {bgTypes.map((bt) => (
                        <Chip
                            key={bt}
                            variant="filter"
                            selected={side.bg_type === bt}
                            onClick={() => onPatch({ bg_type: bt })}
                            className="h-7 px-2.5 type-label-s"
                        >
                            {t(`page.honorMaker.bonds.bgTypes.${bt}`)}
                        </Chip>
                    ))}
                </div>

                {side.bg_type === "character" && (
                    <Button size="xs" variant="outlined" onClick={onPickBgChar} className="w-full">
                        {t("page.honorMaker.bonds.bgCharacterBtn", { name: charLabel(bgCid) })}
                    </Button>
                )}

                {(side.bg_type === "solid" || side.bg_type === "gradient") && (
                    <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 type-label-s text-on-surface">
                            <input
                                type="color"
                                value={side.bg_color}
                                onChange={(e) => onPatch({ bg_color: e.target.value })}
                                className="size-7 cursor-pointer rounded border border-outline bg-transparent"
                            />
                            {t("page.honorMaker.common.primaryColor")}
                        </label>
                        {side.bg_type === "gradient" && (
                            <label className="flex items-center gap-1.5 type-label-s text-on-surface">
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
                            icon={mdUpload}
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

                {side.bg_type !== "character" && (
                    <div>
                        <div className="flex justify-between type-label-s text-on-surface-variant">
                            <span>{t("page.honorMaker.common.textureOpacity")}</span>
                            <span>{Math.round(side.bg_texture_opacity * 100)}%</span>
                        </div>
                        <Slider
                            min={0}
                            max={1}
                            step={0.05}
                            value={side.bg_texture_opacity}
                            onValueChange={(v) => onPatch({ bg_texture_opacity: v })}
                        />
                    </div>
                )}
            </div>

            {/* Collapsible transform controls */}
            {side.source_type !== "none" && (
                <div className="border-t border-outline-variant pt-2">
                    <button
                        type="button"
                        onClick={() => setFineOpen((v) => !v)}
                        className="state-layer flex w-full items-center justify-between rounded-md3-sm px-1.5 py-1 type-label-m text-on-surface-variant"
                    >
                        <span>{t("page.honorMaker.bonds.positionFineTune")}</span>
                        <Icon path={fineOpen ? mdKeyboardArrowUp : mdKeyboardArrowDown} size={18} />
                    </button>
                    {fineOpen && (
                        <div className="mt-2 space-y-2.5">
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.common.scale")}</span>
                                    <span>{side.scale.toFixed(2)}×</span>
                                </div>
                                <Slider
                                    min={0.4}
                                    max={2.2}
                                    step={0.05}
                                    value={side.scale}
                                    onValueChange={(v) => onPatch({ scale: Math.round(v * 100) / 100 })}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <div className="flex justify-between type-label-s text-on-surface-variant">
                                        <span>X</span>
                                        <span>{side.offset_x}</span>
                                    </div>
                                    <Slider
                                        min={-120}
                                        max={120}
                                        step={1}
                                        value={side.offset_x}
                                        onValueChange={(v) => onPatch({ offset_x: v })}
                                    />
                                </div>
                                <div>
                                    <div className="flex justify-between type-label-s text-on-surface-variant">
                                        <span>Y</span>
                                        <span>{side.offset_y}</span>
                                    </div>
                                    <Slider
                                        min={-60}
                                        max={60}
                                        step={1}
                                        value={side.offset_y}
                                        onValueChange={(v) => onPatch({ offset_y: v })}
                                    />
                                </div>
                            </div>
                            <Switch
                                checked={side.flip_x}
                                onCheckedChange={(v) => onPatch({ flip_x: v })}
                                label={t("page.honorMaker.common.flipX")}
                            />
                            <Switch
                                checked={side.clip_center}
                                onCheckedChange={(v) => onPatch({ clip_center: v })}
                                label={t("page.honorMaker.bonds.clipCenter")}
                            />
                            {hasTransformChanges && (
                                <Button
                                    size="xs"
                                    variant="text"
                                    onClick={() =>
                                        onPatch({
                                            scale: 1,
                                            offset_x: 0,
                                            offset_y: 0,
                                            flip_x: false,
                                            clip_center: true,
                                        })
                                    }
                                >
                                    {t("page.honorMaker.bonds.resetTransform")}
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
