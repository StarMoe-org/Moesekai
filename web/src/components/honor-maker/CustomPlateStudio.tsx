"use client";

import React, { useEffect, useRef, useState } from "react";
import {
    Button,
    Chip,
    SectionCard,
    SegmentedButton,
    Slider,
    Switch,
    TextField,
    cn,
} from "@/components/md3";
import {
    mdClose,
    mdSearch,
    mdUpload,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import {
    OSHI_LEVEL_CR_HINTS,
    VIRTUAL_SINGER_ROMAJI,
    getCharacterColor,
    getDefaultBlankStampPath,
    getSingleHonorDefaultText,
    getSingleWordStrokeColor,
} from "@/lib/honor-maker/constants";
import { loadJpStyleMaster, type HonorMakerJpStyleMaster } from "@/lib/honor-maker/master";
import { saveUploadedImage } from "@/lib/honor-maker/storage";
import type {
    BgFitMode,
    BgGradientAngle,
    CustomBgType,
    CustomPlateRenderConfig,
    CustomPresetKind,
    FrameKind,
    HonorRarity,
    LevelDisplayKind,
    SpecialFrameEntry,
} from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";
import CharacterPicker from "./CharacterPicker";
import SpecialFrameModal from "./SpecialFrameModal";
import SpriteEditorCard from "./SpriteEditorCard";
import StampPickerModal from "./StampPickerModal";
import WordControls from "./WordControls";

interface CustomPlateStudioProps {
    config: CustomPlateRenderConfig;
    onChange: (next: CustomPlateRenderConfig) => void;
    specialFrames: readonly SpecialFrameEntry[];
    onNotify: (msg: string) => void;
}

const RARITIES: readonly HonorRarity[] = ["low", "middle", "high", "highest"];

export default function CustomPlateStudio({
    config,
    onChange,
    specialFrames,
    onNotify,
}: CustomPlateStudioProps) {
    const { t } = useI18n();
    const [jpStyles, setJpStyles] = useState<HonorMakerJpStyleMaster | null>(null);
    const [charPickerTarget, setCharPickerTarget] = useState<
        "bg" | "sprite" | "secondary_sprite" | null
    >(null);
    const [stampPickerTarget, setStampPickerTarget] = useState<"sprite" | "secondary_sprite" | null>(
        null,
    );
    const [frameModalOpen, setFrameModalOpen] = useState(false);
    const bgFileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        let cancelled = false;
        void loadJpStyleMaster().then((data) => {
            if (!cancelled) setJpStyles(data);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const patch = (partial: Partial<CustomPlateRenderConfig>) => {
        onChange({ ...config, ...partial });
    };

    const charName = (cid: number) => VIRTUAL_SINGER_ROMAJI[cid] ?? getCharacterName(t, cid, "short");

    const charSingleWords = jpStyles?.singleWordsByChar.get(config.bg_character_id) ?? [];

    /** Switching character syncs stroke color, default stamp, SD unit, and matching single official word. */
    const handleSelectBgCharacter = (cid: number) => {
        const nextStroke = getSingleWordStrokeColor(cid);
        const nextColor = getCharacterColor(cid);
        const nextWords = jpStyles?.singleWordsByChar.get(cid) ?? [];
        let nextWord = {
            ...config.word,
            stroke_color: nextStroke,
        };
        if (config.word.official_word_asset && config.word.official_word_kind === "single") {
            const wantsOshi =
                config.preset === "single_oshi"
                || config.level >= 11
                || /_02(?:_0[1-4])?$/.test(config.word.official_word_asset);
            const matched =
                nextWords.find((w) => w.isOshi === wantsOshi)
                ?? nextWords[0];
            if (matched) {
                nextWord = {
                    ...nextWord,
                    official_word_asset: matched.assetbundleName,
                    text: matched.name,
                };
            }
        }
        patch({
            bg_character_id: cid,
            bg_color: nextColor,
            sprite: {
                ...config.sprite,
                character_unit_id: cid,
                blank_stamp_path: getDefaultBlankStampPath(cid),
            },
            word: nextWord,
        });
    };

    const handleBgTypeChange = (nextBgType: CustomBgType) => {
        const isNativeStyle = nextBgType === "official_style_1" || nextBgType === "official_style_2";
        const wasNativeStyle =
            config.bg_type === "official_style_1" || config.bg_type === "official_style_2";
        const nextSprite = isNativeStyle
            ? { ...config.sprite, enabled: false }
            : wasNativeStyle
                ? { ...config.sprite, enabled: true }
                : config.sprite;
        patch({ bg_type: nextBgType, sprite: nextSprite });
    };

    const applyPreset = (preset: CustomPresetKind) => {
        const cid = config.bg_character_id || 21;
        const stroke = getSingleWordStrokeColor(cid);
        const color = getCharacterColor(cid);

        if (preset === "single_oshi") {
            patch({
                preset,
                rarity: "highest",
                level: Math.max(11, config.level),
                level_display: "stars",
                show_medal: true,
                medal_tier: 1,
                bg_type: "official_style_2",
                bg_color: color,
                apply_mask: true,
                frame_kind: "standard",
                special_frame_name: null,
                official_rank_asset: null,
                sprite: { ...config.sprite, enabled: false },
                word_above_frame: false,
                word: {
                    ...config.word,
                    layout_mode: "single",
                    text: getSingleHonorDefaultText(cid, "oshi"),
                    stroke_color: stroke,
                    center_x: 136.5,
                    max_width: 215,
                    official_word_asset: null,
                    official_word_kind: "single",
                },
            });
            return;
        }

        if (preset === "single_fan") {
            patch({
                preset,
                rarity: "high",
                level: 5,
                level_display: "stars",
                show_medal: false,
                bg_type: "official_style_1",
                bg_color: color,
                apply_mask: true,
                frame_kind: "standard",
                special_frame_name: null,
                official_rank_asset: null,
                sprite: { ...config.sprite, enabled: false },
                word_above_frame: false,
                word: {
                    ...config.word,
                    layout_mode: "single",
                    text: getSingleHonorDefaultText(cid, "fan"),
                    stroke_color: stroke,
                    center_x: 136.5,
                    max_width: 215,
                    official_word_asset: null,
                    official_word_kind: "single",
                },
            });
            return;
        }

        if (preset === "event_wl") {
            const defaultWlFrame =
                specialFrames.find((f) => f.frameName === "event_wl_2nd_piapro_cp2")?.frameName
                ?? specialFrames.find((f) => f.category === "wl")?.frameName
                ?? null;
            patch({
                preset,
                rarity: "highest",
                level: 0,
                level_display: "none",
                show_medal: false,
                bg_type: "gradient",
                bg_color: color,
                apply_mask: true,
                frame_kind: defaultWlFrame ? "special" : "standard",
                special_frame_name: defaultWlFrame,
                special_frame_region: "jp",
                sprite: { ...config.sprite, enabled: true },
                word_above_frame: true,
                word: {
                    ...config.word,
                    layout_mode: "single",
                    stroke_color: stroke,
                    center_x: 136.5,
                    max_width: 215,
                    official_word_asset: null,
                },
            });
            return;
        }

        if (preset === "birthday") {
            const bdayFrame =
                specialFrames.find((f) => f.category === "birthday")?.frameName ?? null;
            patch({
                preset,
                rarity: "high",
                level: 3,
                level_display: "birthday",
                show_medal: false,
                bg_type: "character",
                bg_color: color,
                apply_mask: true,
                frame_kind: bdayFrame ? "special" : "standard",
                special_frame_name: bdayFrame,
                special_frame_region: "jp",
                sprite: { ...config.sprite, enabled: true },
                word_above_frame: false,
                word: {
                    ...config.word,
                    layout_mode: "single",
                    text: `HAPPY BIRTHDAY ${charName(cid)}`,
                    stroke_color: stroke,
                    center_x: 136.5,
                    max_width: 215,
                    official_word_asset: null,
                },
            });
            return;
        }

        // free / FC-AP
        patch({
            preset: "free",
            rarity: "highest",
            level: 10,
            level_display: "fcap",
            show_medal: false,
            bg_type: "character",
            bg_color: color,
            apply_mask: true,
            frame_kind: "standard",
            special_frame_name: null,
            sprite: { ...config.sprite, enabled: false },
            word_above_frame: false,
            word: {
                ...config.word,
                layout_mode: "single",
                text: "ALL PERFECT",
                stroke_color: stroke,
                center_x: 120,
                max_width: 190,
                official_word_asset: null,
            },
        });
    };

    const handleUploadBg = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const saved = await saveUploadedImage(file);
            patch({ bg_type: "upload", bg_upload_id: saved.uploadId });
            onNotify(t("page.honorMaker.toast.imageUploaded"));
        } catch {
            onNotify(t("page.honorMaker.errors.uploadFailed"));
        }
    };

    const bgTypes: CustomBgType[] = [
        "official_style_1",
        "official_style_2",
        "character",
        "solid",
        "gradient",
        "auto_sprite",
        "upload",
        ...(config.official_bg_asset ? (["official_honor"] as const) : []),
    ];

    const isOshiMode =
        config.rarity === "highest" && (config.show_medal || config.level >= 11);

    return (
        <div className="space-y-4">
            {/* Top 5 Quick Mode Presets */}
            <div className="flex flex-wrap gap-1.5">
                {(
                    ["single_oshi", "single_fan", "event_wl", "birthday", "free"] as const
                ).map((presetKey) => (
                    <Chip
                        key={presetKey}
                        variant="filter"
                        selected={config.preset === presetKey}
                        onClick={() => applyPreset(presetKey)}
                    >
                        {t(`page.honorMaker.custom.presets.${presetKey}`)}
                    </Chip>
                ))}
            </div>

            {/* Section 1: Background */}
            <SectionCard
                title={t("page.honorMaker.custom.sectionBg")}
                actions={
                    <Switch
                        checked={config.apply_mask}
                        onCheckedChange={(v) => patch({ apply_mask: v })}
                        label={t("page.honorMaker.custom.applyMask")}
                    />
                }
            >
                <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                        {bgTypes.map((bt) => (
                            <Chip
                                key={bt}
                                variant="filter"
                                selected={config.bg_type === bt}
                                onClick={() => handleBgTypeChange(bt)}
                            >
                                {t(`page.honorMaker.custom.bgTypes.${bt}`)}
                            </Chip>
                        ))}
                    </div>

                    {(config.bg_type === "official_style_1"
                        || config.bg_type === "official_style_2"
                        || config.bg_type === "character") && (
                        <button
                            type="button"
                            onClick={() => setCharPickerTarget("bg")}
                            className="state-layer focus-ring flex w-full items-center gap-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-2.5 text-left"
                        >
                            <img
                                src={getCharacterIconUrl(config.bg_character_id)}
                                alt={charName(config.bg_character_id)}
                                className="size-10 rounded-full object-cover"
                            />
                            <div className="min-w-0 flex-1">
                                <div className="type-label-l text-on-surface">
                                    {charName(config.bg_character_id)}
                                </div>
                                <div className="type-label-s text-on-surface-variant">
                                    {t("page.honorMaker.custom.clickToChangeBgChar")}
                                </div>
                            </div>
                        </button>
                    )}

                    {(config.bg_type === "solid" || config.bg_type === "gradient") && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-4">
                                <label className="flex items-center gap-2 type-label-m text-on-surface">
                                    <input
                                        type="color"
                                        value={config.bg_color}
                                        onChange={(e) => patch({ bg_color: e.target.value })}
                                        className="size-8 cursor-pointer rounded border border-outline bg-transparent"
                                    />
                                    {t("page.honorMaker.common.primaryColor")}
                                </label>
                                {config.bg_type === "gradient" && (
                                    <label className="flex items-center gap-2 type-label-m text-on-surface">
                                        <input
                                            type="color"
                                            value={config.bg_color_2}
                                            onChange={(e) => patch({ bg_color_2: e.target.value })}
                                            className="size-8 cursor-pointer rounded border border-outline bg-transparent"
                                        />
                                        {t("page.honorMaker.common.secondaryColor")}
                                    </label>
                                )}
                            </div>
                            {config.bg_type === "gradient" && (
                                <SegmentedButton<BgGradientAngle>
                                    density={-2}
                                    value={config.bg_gradient_angle}
                                    onValueChange={(v) => patch({ bg_gradient_angle: v })}
                                    options={[
                                        { value: "horizontal", label: t("page.honorMaker.custom.angles.horizontal") },
                                        { value: "vertical", label: t("page.honorMaker.custom.angles.vertical") },
                                        { value: "diagonal", label: t("page.honorMaker.custom.angles.diagonal") },
                                    ]}
                                />
                            )}
                        </div>
                    )}

                    {config.bg_type === "upload" && (
                        <div className="space-y-3">
                            <Button
                                size="xs"
                                variant="tonal"
                                icon={mdUpload}
                                onClick={() => bgFileRef.current?.click()}
                            >
                                {config.bg_upload_id
                                    ? t("page.honorMaker.common.replaceBgImage")
                                    : t("page.honorMaker.common.uploadBgImage")}
                            </Button>
                            <input
                                ref={bgFileRef}
                                type="file"
                                accept="image/*"
                                onChange={(e) => void handleUploadBg(e)}
                                className="hidden"
                            />
                            <SegmentedButton<BgFitMode>
                                density={-2}
                                value={config.bg_fit}
                                onValueChange={(v) => patch({ bg_fit: v })}
                                options={[
                                    { value: "cover", label: t("page.honorMaker.custom.fits.cover") },
                                    { value: "contain", label: t("page.honorMaker.custom.fits.contain") },
                                    { value: "stretch", label: t("page.honorMaker.custom.fits.stretch") },
                                ]}
                            />
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <div>
                                    <div className="flex justify-between type-label-s text-on-surface-variant">
                                        <span>{t("page.honorMaker.common.scale")}</span>
                                        <span>{config.bg_scale.toFixed(2)}×</span>
                                    </div>
                                    <Slider
                                        min={0.5}
                                        max={2.5}
                                        step={0.05}
                                        value={config.bg_scale}
                                        onValueChange={(v) => patch({ bg_scale: Math.round(v * 100) / 100 })}
                                    />
                                </div>
                                <div>
                                    <div className="flex justify-between type-label-s text-on-surface-variant">
                                        <span>X</span>
                                        <span>{config.bg_offset_x}</span>
                                    </div>
                                    <Slider
                                        min={-150}
                                        max={150}
                                        step={1}
                                        value={config.bg_offset_x}
                                        onValueChange={(v) => patch({ bg_offset_x: v })}
                                    />
                                </div>
                                <div>
                                    <div className="flex justify-between type-label-s text-on-surface-variant">
                                        <span>Y</span>
                                        <span>{config.bg_offset_y}</span>
                                    </div>
                                    <Slider
                                        min={-80}
                                        max={80}
                                        step={1}
                                        value={config.bg_offset_y}
                                        onValueChange={(v) => patch({ bg_offset_y: v })}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {(config.bg_type === "solid"
                        || config.bg_type === "gradient"
                        || config.bg_type === "auto_sprite"
                        || config.bg_type === "upload") && (
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>{t("page.honorMaker.common.textureOpacity")}</span>
                                <span>{Math.round(config.bg_texture_opacity * 100)}%</span>
                            </div>
                            <Slider
                                min={0}
                                max={1}
                                step={0.05}
                                value={config.bg_texture_opacity}
                                onValueChange={(v) => patch({ bg_texture_opacity: v })}
                            />
                        </div>
                    )}
                </div>
            </SectionCard>

            {/* Section 2: Foreground Sprites (Primary & Secondary) */}
            <SectionCard title={t("page.honorMaker.custom.sectionSprites")}>
                <div className="space-y-4">
                    <SpriteEditorCard
                        title={t("page.honorMaker.custom.primarySprite")}
                        sprite={config.sprite}
                        onChange={(sprite) => patch({ sprite })}
                        onOpenStampPicker={() => setStampPickerTarget("sprite")}
                        onOpenCharPicker={() => setCharPickerTarget("sprite")}
                        onNotify={onNotify}
                    />
                    <SpriteEditorCard
                        title={t("page.honorMaker.custom.secondarySprite")}
                        sprite={config.secondary_sprite}
                        onChange={(secondary_sprite) => patch({ secondary_sprite })}
                        onOpenStampPicker={() => setStampPickerTarget("secondary_sprite")}
                        onOpenCharPicker={() => setCharPickerTarget("secondary_sprite")}
                        onNotify={onNotify}
                    />
                </div>
            </SectionCard>

            {/* Section 3: Independent Word Layer */}
            <SectionCard title={t("page.honorMaker.custom.sectionWord")}>
                <div className="space-y-3">
                    {config.official_rank_asset && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low px-3 py-2">
                            <span className="truncate type-body-s text-on-surface-variant">
                                {t("page.honorMaker.custom.rankRibbonAttached", {
                                    asset: config.official_rank_asset,
                                })}
                            </span>
                            <Button
                                size="xs"
                                variant="text"
                                color="error"
                                icon={mdClose}
                                onClick={() => patch({ official_rank_asset: null })}
                            >
                                {t("page.honorMaker.custom.removeRankRibbon")}
                            </Button>
                        </div>
                    )}

                    <WordControls
                        word={config.word}
                        rarity={config.rarity}
                        onChange={(word) => patch({ word })}
                        showCenterX
                        showSubToggle
                        showWordOnSub={config.show_word_on_sub}
                        onShowWordOnSubChange={(v) => patch({ show_word_on_sub: v })}
                        showWordAboveFrame
                        wordAboveFrame={config.word_above_frame}
                        onWordAboveFrameChange={(v) => patch({ word_above_frame: v })}
                        officialStrokeColor={getSingleWordStrokeColor(config.bg_character_id)}
                        singleQuickWords={charSingleWords}
                        defaultModalKind="single"
                        defaultModalCharId={config.bg_character_id}
                        defaultRegion="jp"
                        onNotify={onNotify}
                    />
                </div>
            </SectionCard>

            {/* Section 4: Frame, CR180+ Oshi Medal & Level Display */}
            <SectionCard title={t("page.honorMaker.custom.sectionFrame")}>
                <div className="space-y-4">
                    {/* 4 Rarity Tiers + Golden CR180+ Oshi Shortcut */}
                    <div className="space-y-1.5">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.common.rarityLabel")}
                        </span>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                            {RARITIES.map((r) => {
                                const selected = config.rarity === r && !(r === "highest" && isOshiMode);
                                return (
                                    <button
                                        key={r}
                                        type="button"
                                        onClick={() =>
                                            patch({
                                                rarity: r,
                                                show_medal: false,
                                                level: Math.min(config.level, 10),
                                            })
                                        }
                                        className={cn(
                                            "state-layer focus-ring rounded-md3-md border px-2.5 py-2 text-center type-label-m transition-colors",
                                            selected
                                                ? "border-primary bg-primary-container text-on-primary-container"
                                                : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                        )}
                                    >
                                        {t(`page.honorMaker.rarities.${r}`)}
                                    </button>
                                );
                            })}
                            <button
                                type="button"
                                onClick={() =>
                                    patch({
                                        rarity: "highest",
                                        show_medal: true,
                                        level_display: "stars",
                                        level: Math.max(11, config.level),
                                        bg_type:
                                            config.bg_type === "official_style_1"
                                                ? "official_style_2"
                                                : config.bg_type,
                                    })
                                }
                                className={cn(
                                    "state-layer focus-ring rounded-md3-md border px-2.5 py-2 text-center type-label-m transition-colors",
                                    isOshiMode
                                        ? "border-tertiary bg-tertiary-container text-on-tertiary-container"
                                        : "border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container",
                                )}
                            >
                                {t("page.honorMaker.custom.oshiTierBtn")}
                            </button>
                        </div>
                    </div>

                    {/* Frame kind */}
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

                    {/* Level display type */}
                    <div className="space-y-2.5">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.custom.levelDisplayLabel")}
                        </span>
                        <SegmentedButton<LevelDisplayKind>
                            density={-1}
                            value={config.level_display}
                            onValueChange={(v) => patch({ level_display: v })}
                            options={[
                                { value: "stars", label: t("page.honorMaker.custom.levelDisplays.stars") },
                                { value: "birthday", label: t("page.honorMaker.custom.levelDisplays.birthday") },
                                { value: "fcap", label: t("page.honorMaker.custom.levelDisplays.fcap") },
                                { value: "none", label: t("page.honorMaker.custom.levelDisplays.none") },
                            ]}
                        />

                        {config.level_display === "stars" && (
                            <div className="space-y-2.5">
                                <Switch
                                    checked={config.show_medal}
                                    onCheckedChange={(v) => patch({ show_medal: v })}
                                    label={t("page.honorMaker.custom.showMedal")}
                                />
                                <div className="space-y-1.5">
                                    <span className="block type-label-s text-on-surface-variant">
                                        {t("page.honorMaker.custom.normalLevels")}
                                    </span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {Array.from({ length: 11 }, (_, lv) => (
                                            <Chip
                                                key={lv}
                                                variant="filter"
                                                selected={config.level === lv}
                                                onClick={() =>
                                                    patch({
                                                        level: lv,
                                                        show_medal: lv >= 11 ? true : config.show_medal,
                                                    })
                                                }
                                                className="h-8 px-2.5 type-label-m"
                                            >
                                                {lv === 0 ? "0" : `Lv.${lv}`}
                                            </Chip>
                                        ))}
                                    </div>
                                </div>
                                <div className="space-y-1.5">
                                    <span className="block type-label-s text-on-surface-variant">
                                        {t("page.honorMaker.custom.oshiLevels")}
                                    </span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[11, 12, 13, 14, 15, 16].map((lv) => (
                                            <Chip
                                                key={lv}
                                                variant="filter"
                                                selected={config.level === lv}
                                                onClick={() =>
                                                    patch({
                                                        level: lv,
                                                        rarity: "highest",
                                                        show_medal: true,
                                                    })
                                                }
                                                title={OSHI_LEVEL_CR_HINTS[lv]}
                                                className="h-8 px-2.5 type-label-m"
                                            >
                                                Lv.{lv} ({OSHI_LEVEL_CR_HINTS[lv]})
                                            </Chip>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {config.level_display === "birthday" && (
                            <div className="flex flex-wrap gap-1.5">
                                {Array.from({ length: 10 }, (_, idx) => idx + 1).map((lv) => (
                                    <Chip
                                        key={lv}
                                        variant="filter"
                                        selected={config.level === lv}
                                        onClick={() => patch({ level: lv })}
                                        className="h-8 px-2.5 type-label-m"
                                    >
                                        {lv}
                                    </Chip>
                                ))}
                            </div>
                        )}

                        {config.level_display === "fcap" && (
                            <TextField
                                label={t("page.honorMaker.custom.fcapCountLabel")}
                                value={config.fcap_value}
                                maxLength={12}
                                onValueChange={(v) => patch({ fcap_value: v })}
                            />
                        )}
                    </div>
                </div>
            </SectionCard>

            <CharacterPicker
                isOpen={charPickerTarget !== null}
                onClose={() => setCharPickerTarget(null)}
                mode={charPickerTarget === "bg" ? "base26" : "unit56"}
                selectedId={
                    charPickerTarget === "bg"
                        ? config.bg_character_id
                        : charPickerTarget === "sprite"
                            ? config.sprite.character_unit_id
                            : config.secondary_sprite.character_unit_id
                }
                onSelect={(id) => {
                    if (charPickerTarget === "bg") {
                        handleSelectBgCharacter(id);
                    } else if (charPickerTarget === "sprite") {
                        patch({ sprite: { ...config.sprite, character_unit_id: id } });
                    } else if (charPickerTarget === "secondary_sprite") {
                        patch({
                            secondary_sprite: { ...config.secondary_sprite, character_unit_id: id },
                        });
                    }
                }}
            />

            <StampPickerModal
                isOpen={stampPickerTarget !== null}
                onClose={() => setStampPickerTarget(null)}
                selectedPath={
                    stampPickerTarget === "sprite"
                        ? config.sprite.blank_stamp_path
                        : config.secondary_sprite.blank_stamp_path
                }
                defaultCharacterId={config.bg_character_id}
                onSelect={(imgPath) => {
                    if (stampPickerTarget === "sprite") {
                        patch({ sprite: { ...config.sprite, blank_stamp_path: imgPath } });
                    } else if (stampPickerTarget === "secondary_sprite") {
                        patch({
                            secondary_sprite: { ...config.secondary_sprite, blank_stamp_path: imgPath },
                        });
                    }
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
                        level_display:
                            entry.category === "birthday" ? "birthday" : config.level_display,
                    })
                }
            />
        </div>
    );
}
