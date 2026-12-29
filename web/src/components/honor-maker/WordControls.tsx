"use client";

import React, { useRef, useState } from "react";
import {
    Button,
    Select,
    Slider,
    Switch,
} from "@/components/md3";
import {
    mdClose,
    mdRestartAlt,
    mdSearch,
    mdUpload,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getOfficialWordPreviewUrl } from "@/lib/honor-maker/assets";
import { listHonorMakerFonts, registerUploadedFont } from "@/lib/honor-maker/fonts";
import type {
    BondsWordEntry,
    CnPreset,
    GradientMode,
    HonorRarity,
    HonorRegion,
    OfficialWordKind,
    SingleHonorWordEntry,
    WordConfig,
    WordEngine,
    WordStyle,
} from "@/lib/honor-maker/types";
import OfficialWordModal from "./OfficialWordModal";
import { ChoiceGroup, FieldLabel } from "./StudioControls";

export interface WordControlsProps {
    word: WordConfig;
    rarity: HonorRarity;
    onChange: (next: WordConfig) => void;
    /** "basic" = text content, official words and colors; "advanced" = engine, typography and placement fine-tuning. */
    variant?: "basic" | "advanced";
    showSubToggle?: boolean;
    showWordOnSub?: boolean;
    onShowWordOnSubChange?: (next: boolean) => void;
    showCenterX?: boolean;
    showWordAboveFrame?: boolean;
    wordAboveFrame?: boolean;
    onWordAboveFrameChange?: (next: boolean) => void;
    officialStrokeColor?: string;
    singleQuickWords?: readonly SingleHonorWordEntry[];
    bondsQuickWords?: readonly BondsWordEntry[];
    defaultModalKind: OfficialWordKind;
    defaultModalCharId?: number;
    defaultModalCharId2?: number;
    defaultRegion?: HonorRegion;
    onNotify: (msg: string) => void;
}

export default function WordControls({
    word,
    rarity,
    onChange,
    variant = "basic",
    showSubToggle = false,
    showWordOnSub = false,
    onShowWordOnSubChange,
    showCenterX = false,
    showWordAboveFrame = false,
    wordAboveFrame = false,
    onWordAboveFrameChange,
    officialStrokeColor,
    singleQuickWords = [],
    bondsQuickWords = [],
    defaultModalKind,
    defaultModalCharId,
    defaultModalCharId2,
    defaultRegion = "jp",
    onNotify,
}: WordControlsProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [wordModalOpen, setWordModalOpen] = useState(false);
    const [fontVersion, setFontVersion] = useState(0);
    const fontInputRef = useRef<HTMLInputElement>(null);

    const fonts = listHonorMakerFonts();
    void fontVersion;

    const patch = (partial: Partial<WordConfig>) => {
        onChange({ ...word, ...partial });
    };

    const handleFontUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
            const entry = await registerUploadedFont(file);
            setFontVersion((v) => v + 1);
            const keepCnLanting =
                word.engine === "cn" && /lanting|lth|fzlt/i.test(entry.customLabel ?? file.name);
            if (keepCnLanting) {
                patch({ engine: "cn", cn_preset: "game-lanting" });
            } else {
                patch({ engine: "custom", font_id: entry.id });
            }
            onNotify(t("page.honorMaker.toast.fontLoaded", { name: entry.customLabel ?? file.name }));
        } catch {
            onNotify(t("page.honorMaker.errors.fontLoadFailed"));
        }
    };

    const resetTypography = () => {
        patch({
            font_size: null,
            fill_weight: null,
            stroke_width: null,
            halo_width: null,
            tracking: null,
            line_height: null,
            offset_x: 0,
            offset_y: 0,
            max_width: word.layout_mode === "single" ? 215 : 170,
            center_x: word.layout_mode === "single" ? 136.5 : null,
            auto_shrink: true,
        });
    };

    const usingOfficialAsset = Boolean(word.official_word_asset);

    const fontInput = (
        <input
            ref={fontInputRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            onChange={(e) => void handleFontUpload(e)}
            className="hidden"
        />
    );

    const offsetSliders = (
        <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                    <div className="flex justify-between type-label-s text-on-surface-variant">
                        <span>{t("page.honorMaker.word.offsetX")}</span>
                        <span>{word.offset_x}px</span>
                    </div>
                    <Slider
                        min={-120}
                        max={120}
                        step={0.5}
                        value={word.offset_x}
                        onValueChange={(v) => patch({ offset_x: v })}
                    />
                </div>
                <div>
                    <div className="flex justify-between type-label-s text-on-surface-variant">
                        <span>{t("page.honorMaker.word.offsetY")}</span>
                        <span>{word.offset_y}px</span>
                    </div>
                    <Slider
                        min={-30}
                        max={30}
                        step={0.5}
                        value={word.offset_y}
                        onValueChange={(v) => patch({ offset_y: v })}
                    />
                </div>
            </div>
            <Button
                size="xs"
                variant="text"
                icon={mdRestartAlt}
                onClick={() => patch({ offset_x: 0, offset_y: 0 })}
            >
                {t("page.honorMaker.word.resetOffset")}
            </Button>
        </div>
    );

    if (variant === "advanced") {
        return (
            <div className="space-y-4">
                {usingOfficialAsset && word.official_word_asset ? (
                    <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
                        <div className="flex h-16 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 px-2">
                            <img
                                src={getOfficialWordPreviewUrl(
                                    word.official_word_asset,
                                    word.official_word_kind,
                                    rarity,
                                    word.official_word_region,
                                    assetSource,
                                )}
                                alt={word.official_word_asset}
                                className="max-h-14 max-w-full object-contain"
                            />
                        </div>
                        {offsetSliders}
                    </div>
                ) : (
                    <>
                        {/* Engine Selector */}
                        <div>
                            <FieldLabel>{t("page.honorMaker.word.engineLabel")}</FieldLabel>
                            <ChoiceGroup<WordEngine>
                                value={word.engine}
                                onChange={(v) => patch({ engine: v })}
                                options={[
                                    { value: "jp", label: t("page.honorMaker.word.engines.jp") },
                                    { value: "cn", label: t("page.honorMaker.word.engines.cn") },
                                    { value: "custom", label: t("page.honorMaker.word.engines.custom") },
                                ]}
                            />

                            {word.engine === "cn" && (
                                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                    <div className="min-w-[200px] flex-1">
                                        <ChoiceGroup<CnPreset>
                                            size="xs"
                                            value={word.cn_preset}
                                            onChange={(v) => patch({ cn_preset: v })}
                                            options={[
                                                { value: "game-lanting", label: t("page.honorMaker.word.cnPresets.lanting") },
                                                { value: "game-sourcehan", label: t("page.honorMaker.word.cnPresets.sourcehan") },
                                            ]}
                                        />
                                    </div>
                                    <Button
                                        size="xs"
                                        variant="outlined"
                                        icon={mdUpload}
                                        onClick={() => fontInputRef.current?.click()}
                                    >
                                        {t("page.honorMaker.word.uploadFont")}
                                    </Button>
                                </div>
                            )}

                            {word.engine === "custom" && (
                                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                    <div className="min-w-[180px] flex-1">
                                        <Select<string>
                                            value={word.font_id ?? "rodin-eb"}
                                            onValueChange={(v) => patch({ font_id: v })}
                                            options={fonts.map((f) => ({
                                                value: f.id,
                                                label: f.customLabel ?? (f.labelKey ? t(f.labelKey) : f.id),
                                            }))}
                                        />
                                    </div>
                                    <Button
                                        size="xs"
                                        variant="tonal"
                                        icon={mdUpload}
                                        onClick={() => fontInputRef.current?.click()}
                                    >
                                        {t("page.honorMaker.word.uploadFont")}
                                    </Button>
                                </div>
                            )}
                        </div>

                        {/* Center X (single/custom studio) */}
                        {showCenterX && (
                            <div className="space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="type-label-m text-on-surface-variant">
                                        {t("page.honorMaker.word.centerX")} ({(word.center_x ?? 190).toFixed(1)}px)
                                    </span>
                                    <div className="flex gap-1.5">
                                        <Button
                                            size="xs"
                                            variant="text"
                                            onClick={() => patch({ center_x: 136.5 })}
                                        >
                                            {t("page.honorMaker.word.presetSingleCenter")}
                                        </Button>
                                        <Button
                                            size="xs"
                                            variant="text"
                                            onClick={() => patch({ center_x: 190 })}
                                        >
                                            {t("page.honorMaker.word.presetMiddleCenter")}
                                        </Button>
                                    </div>
                                </div>
                                <Slider
                                    min={40}
                                    max={340}
                                    step={0.5}
                                    value={word.center_x ?? 190}
                                    onValueChange={(v) => patch({ center_x: v })}
                                />
                            </div>
                        )}

                        <div className="grid grid-cols-1 gap-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3 sm:grid-cols-2">
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.fontSize")}</span>
                                    <span>{word.font_size ?? t("page.honorMaker.word.autoLabel")}</span>
                                </div>
                                <Slider
                                    min={12}
                                    max={40}
                                    step={0.5}
                                    value={word.font_size ?? (word.layout_mode === "single" ? 27 : 21.5)}
                                    onValueChange={(v) => patch({ font_size: v })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.fillWeight")}</span>
                                    <span>{word.fill_weight ?? t("page.honorMaker.word.autoLabel")}</span>
                                </div>
                                <Slider
                                    min={-0.45}
                                    max={1.2}
                                    step={0.05}
                                    value={word.fill_weight ?? 0.2}
                                    onValueChange={(v) => patch({ fill_weight: Math.round(v * 100) / 100 })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.strokeWidth")}</span>
                                    <span>{word.stroke_width ?? t("page.honorMaker.word.autoLabel")}</span>
                                </div>
                                <Slider
                                    min={0}
                                    max={7}
                                    step={0.2}
                                    value={word.stroke_width ?? 3.5}
                                    onValueChange={(v) => patch({ stroke_width: Math.round(v * 10) / 10 })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.haloWidth")}</span>
                                    <span>{word.halo_width ?? t("page.honorMaker.word.autoLabel")}</span>
                                </div>
                                <Slider
                                    min={0}
                                    max={7}
                                    step={0.2}
                                    value={word.halo_width ?? 3.0}
                                    onValueChange={(v) => patch({ halo_width: Math.round(v * 10) / 10 })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.maxWidth")}</span>
                                    <span>{word.max_width}px</span>
                                </div>
                                <Slider
                                    min={90}
                                    max={340}
                                    step={2}
                                    value={word.max_width}
                                    onValueChange={(v) => patch({ max_width: v })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.word.lineHeight")}</span>
                                    <span>{word.line_height ?? t("page.honorMaker.word.autoLabel")}</span>
                                </div>
                                <Slider
                                    min={16}
                                    max={42}
                                    step={0.5}
                                    value={word.line_height ?? (word.layout_mode === "single" ? 29 : 25)}
                                    onValueChange={(v) => patch({ line_height: v })}
                                />
                            </div>
                        </div>

                        {offsetSliders}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <Switch
                                checked={word.auto_shrink}
                                onCheckedChange={(v) => patch({ auto_shrink: v })}
                                label={t("page.honorMaker.word.autoShrink")}
                            />
                            <Button
                                size="xs"
                                variant="text"
                                icon={mdRestartAlt}
                                onClick={resetTypography}
                            >
                                {t("page.honorMaker.word.resetTypography")}
                            </Button>
                        </div>
                    </>
                )}

                {/* Shared switches */}
                <div className="flex flex-col gap-2 border-t border-outline-variant pt-3">
                    {showSubToggle && onShowWordOnSubChange && (
                        <Switch
                            checked={showWordOnSub}
                            onCheckedChange={onShowWordOnSubChange}
                            label={t("page.honorMaker.word.showOnSub")}
                        />
                    )}
                    {showWordAboveFrame && onWordAboveFrameChange && (
                        <Switch
                            checked={wordAboveFrame}
                            onCheckedChange={onWordAboveFrameChange}
                            label={t("page.honorMaker.word.wordAboveFrame")}
                        />
                    )}
                </div>
            </div>
        );
    }

    // Basic: word content, official word asset & colors
    return (
        <div className="space-y-4">
            {!usingOfficialAsset ? (
                <div>
                    <FieldLabel
                        action={
                            <Button
                                size="xs"
                                variant="tonal"
                                icon={mdSearch}
                                onClick={() => setWordModalOpen(true)}
                            >
                                {t("page.honorMaker.word.browseOfficialLibrary")}
                            </Button>
                        }
                    >
                        {t("page.honorMaker.word.textInputLabel")}
                    </FieldLabel>
                    <textarea
                        rows={2}
                        maxLength={120}
                        value={word.text}
                        onChange={(e) => patch({ text: e.target.value })}
                        placeholder={t("page.honorMaker.word.textPlaceholder")}
                        className="focus-ring w-full rounded-md3-md border border-outline bg-surface-container-lowest px-3 py-2 type-body-m text-on-surface placeholder:text-on-surface-variant/70"
                    />
                </div>
            ) : (
                word.official_word_asset && (
                    <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate type-label-s text-on-surface-variant">
                                {word.official_word_asset}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                    size="xs"
                                    variant="tonal"
                                    icon={mdSearch}
                                    onClick={() => setWordModalOpen(true)}
                                >
                                    {t("page.honorMaker.word.browseOfficialLibrary")}
                                </Button>
                                <Button
                                    size="xs"
                                    variant="text"
                                    icon={mdClose}
                                    onClick={() => patch({ official_word_asset: null })}
                                >
                                    {t("page.honorMaker.word.switchToCustomText")}
                                </Button>
                            </div>
                        </div>
                        <div className="flex h-16 items-center justify-center rounded-md3-sm bg-surface-container-highest/60 px-2">
                            <img
                                src={getOfficialWordPreviewUrl(
                                    word.official_word_asset,
                                    word.official_word_kind,
                                    rarity,
                                    word.official_word_region,
                                    assetSource,
                                )}
                                alt={word.official_word_asset}
                                className="max-h-14 max-w-full object-contain"
                            />
                        </div>
                        <div>
                            <FieldLabel>{t("page.honorMaker.word.officialTierOverride")}</FieldLabel>
                            <ChoiceGroup<string>
                                size="xs"
                                value={word.official_word_tier ?? "auto"}
                                onChange={(v) =>
                                    patch({
                                        official_word_tier:
                                            v === "auto" ? null : (v as "01" | "02" | "03" | "04"),
                                    })
                                }
                                options={[
                                    { value: "auto", label: t("page.honorMaker.word.followFrame") },
                                    { value: "01", label: "01" },
                                    { value: "02", label: "02" },
                                    { value: "03", label: "03" },
                                    ...(word.official_word_kind === "single"
                                        ? [{ value: "04", label: "04" }]
                                        : []),
                                ]}
                            />
                        </div>
                    </div>
                )
            )}

            {!usingOfficialAsset && (singleQuickWords.length > 0 || bondsQuickWords.length > 0) && (
                <div>
                    <FieldLabel>
                        {singleQuickWords.length > 0
                            ? t("page.honorMaker.word.quickSingleWordsShort")
                            : t("page.honorMaker.word.quickBondsWordsShort")}
                    </FieldLabel>
                    <div className="flex flex-wrap gap-2">
                        {(singleQuickWords.length > 0 ? singleQuickWords : bondsQuickWords.slice(0, 8)).map((item) => (
                            <Button
                                key={item.id}
                                type="button"
                                size="xs"
                                variant="outlined"
                                onClick={() =>
                                    patch({
                                        official_word_asset: null,
                                        text: item.name,
                                    })
                                }
                            >
                                {item.name}
                            </Button>
                        ))}
                    </div>
                </div>
            )}

            {!usingOfficialAsset && (
                <div>
                    <FieldLabel>{t("page.honorMaker.word.styleLabel")}</FieldLabel>
                    <ChoiceGroup<WordStyle>
                        value={word.style}
                        onChange={(st) => patch({ style: st })}
                        options={(["auto", "normal", "feather", "flower", "star", "custom"] as const).map((st) => ({
                            value: st,
                            label: t(`page.honorMaker.word.styles.${st}`),
                        }))}
                    />
                </div>
            )}

            {!usingOfficialAsset && word.layout_mode === "single" && word.style !== "custom" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md3-md bg-surface-container-low px-3 py-2">
                    <label className="flex items-center gap-2 type-label-m text-on-surface">
                        <input
                            type="color"
                            value={word.stroke_color}
                            onChange={(e) => patch({ stroke_color: e.target.value })}
                            className="size-7 cursor-pointer rounded border border-outline bg-transparent"
                        />
                        <span>
                            {t("page.honorMaker.word.strokeColor")} ({word.stroke_color.toUpperCase()})
                        </span>
                    </label>
                    {officialStrokeColor && (
                        <Button
                            size="xs"
                            variant="text"
                            onClick={() => patch({ stroke_color: officialStrokeColor })}
                        >
                            {t("page.honorMaker.word.restoreOfficialStroke")}
                        </Button>
                    )}
                </div>
            )}

            {!usingOfficialAsset && word.style === "custom" && (
                <div className="space-y-3 rounded-md3-md bg-surface-container-low p-3">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {(
                            [
                                ["fill_top", "fillTop"],
                                ["fill_bottom", "fillBottom"],
                                ["stroke_color", "strokeColor"],
                                ["halo_color", "haloColor"],
                            ] as const
                        ).map(([field, labelKey]) => (
                            <label key={field} className="flex items-center gap-2 type-label-s text-on-surface">
                                <input
                                    type="color"
                                    value={word[field]}
                                    onChange={(e) => patch({ [field]: e.target.value })}
                                    className="size-7 shrink-0 cursor-pointer rounded border border-outline bg-transparent"
                                />
                                <span className="truncate">{t(`page.honorMaker.word.${labelKey}`)}</span>
                            </label>
                        ))}
                    </div>
                    <ChoiceGroup<GradientMode>
                        size="xs"
                        value={word.gradient_mode}
                        onChange={(v) => patch({ gradient_mode: v })}
                        options={[
                            { value: "auto", label: t("page.honorMaker.word.gradients.auto") },
                            { value: "solid", label: t("page.honorMaker.word.gradients.solid") },
                            { value: "whole", label: t("page.honorMaker.word.gradients.whole") },
                            { value: "per_line", label: t("page.honorMaker.word.gradients.per_line") },
                        ]}
                    />
                </div>
            )}

            <OfficialWordModal
                isOpen={wordModalOpen}
                onClose={() => setWordModalOpen(false)}
                defaultKind={defaultModalKind}
                rarity={rarity}
                defaultRegion={defaultRegion}
                filterCharacterId={defaultModalCharId}
                filterCharacterId2={defaultModalCharId2}
                onPickAsset={({ kind, asset, text, region }) =>
                    patch({
                        official_word_asset: asset,
                        official_word_kind: kind,
                        official_word_region: region,
                        text,
                    })
                }
                onPickTextOnly={(text) =>
                    patch({
                        official_word_asset: null,
                        text,
                    })
                }
            />
            {fontInput}
        </div>
    );
}
