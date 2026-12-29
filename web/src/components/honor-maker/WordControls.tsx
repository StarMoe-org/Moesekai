"use client";

import React, { useRef, useState } from "react";
import {
    Button,
    Chip,
    Icon,
    Select,
    SegmentedButton,
    Slider,
    Switch,
} from "@/components/md3";
import {
    mdClose,
    mdKeyboardArrowDown,
    mdKeyboardArrowUp,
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

interface WordControlsProps {
    word: WordConfig;
    rarity: HonorRarity;
    onChange: (next: WordConfig) => void;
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
    const [advancedOpen, setAdvancedOpen] = useState(false);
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

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                    size="xs"
                    variant="tonal"
                    icon={mdSearch}
                    onClick={() => setWordModalOpen(true)}
                >
                    {t("page.honorMaker.word.browseOfficialLibrary")}
                </Button>
                {usingOfficialAsset && (
                    <Button
                        size="xs"
                        variant="outlined"
                        color="error"
                        icon={mdClose}
                        onClick={() => patch({ official_word_asset: null })}
                    >
                        {t("page.honorMaker.word.switchToCustomText")}
                    </Button>
                )}
            </div>

            {/* Branch A: Official Word Asset */}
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
                    <div className="type-label-s text-on-surface-variant">
                        {word.official_word_asset}
                    </div>
                    <div className="space-y-1.5">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.word.officialTierOverride")}
                        </span>
                        <SegmentedButton<string>
                            density={-2}
                            value={word.official_word_tier ?? "auto"}
                            onValueChange={(v) =>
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
            ) : (
                /* Branch B: Custom Fitted Typography */
                <div className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.word.textInputLabel")}
                        </label>
                        <textarea
                            rows={2}
                            maxLength={120}
                            value={word.text}
                            onChange={(e) => patch({ text: e.target.value })}
                            placeholder={t("page.honorMaker.word.textPlaceholder")}
                            className="focus-ring w-full rounded-md3-md border border-outline bg-surface-container-lowest px-3 py-2 type-body-m text-on-surface placeholder:text-on-surface-variant/70"
                        />
                    </div>

                    {/* Quick Official Single Words */}
                    {singleQuickWords.length > 0 && (
                        <div className="space-y-1.5">
                            <span className="block type-label-s text-on-surface-variant">
                                {t("page.honorMaker.word.quickSingleWords")}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                                {singleQuickWords.map((item) => (
                                    <div
                                        key={item.id}
                                        className="inline-flex overflow-hidden rounded-full border border-outline-variant bg-surface-container-low"
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                patch({
                                                    official_word_asset: item.assetbundleName,
                                                    official_word_kind: "single",
                                                    official_word_region: "jp",
                                                    text: item.name,
                                                })
                                            }
                                            className="state-layer px-2.5 py-1 type-label-s text-on-surface"
                                            title={t("page.honorMaker.modals.useOfficialAsset")}
                                        >
                                            {item.name}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                patch({
                                                    official_word_asset: null,
                                                    text: item.name,
                                                })
                                            }
                                            className="state-layer border-l border-outline-variant px-2 py-1 type-label-s text-primary"
                                            title={t("page.honorMaker.modals.useTextOnly")}
                                        >
                                            T
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Quick Official Bonds Words */}
                    {bondsQuickWords.length > 0 && (
                        <div className="space-y-1.5">
                            <span className="block type-label-s text-on-surface-variant">
                                {t("page.honorMaker.word.quickBondsWords")}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                                {bondsQuickWords.slice(0, 8).map((item) => (
                                    <div
                                        key={item.id}
                                        className="inline-flex overflow-hidden rounded-full border border-outline-variant bg-surface-container-low"
                                    >
                                        <button
                                            type="button"
                                            onClick={() =>
                                                patch({
                                                    official_word_asset: item.assetbundleName,
                                                    official_word_kind: "bonds",
                                                    official_word_region: item.region,
                                                    text: item.name,
                                                })
                                            }
                                            className="state-layer px-2.5 py-1 type-label-s text-on-surface"
                                            title={t("page.honorMaker.modals.useOfficialAsset")}
                                        >
                                            {item.name}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                patch({
                                                    official_word_asset: null,
                                                    text: item.name,
                                                })
                                            }
                                            className="state-layer border-l border-outline-variant px-2 py-1 type-label-s text-primary"
                                            title={t("page.honorMaker.modals.useTextOnly")}
                                        >
                                            T
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Engine Selector */}
                    <div className="space-y-2">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.word.engineLabel")}
                        </span>
                        <SegmentedButton<WordEngine>
                            density={-1}
                            value={word.engine}
                            onValueChange={(v) => patch({ engine: v })}
                            options={[
                                { value: "jp", label: t("page.honorMaker.word.engines.jp") },
                                { value: "cn", label: t("page.honorMaker.word.engines.cn") },
                                { value: "custom", label: t("page.honorMaker.word.engines.custom") },
                            ]}
                        />

                        {word.engine === "cn" && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <SegmentedButton<CnPreset>
                                    density={-2}
                                    className="w-auto flex-1"
                                    value={word.cn_preset}
                                    onValueChange={(v) => patch({ cn_preset: v })}
                                    options={[
                                        { value: "game-lanting", label: t("page.honorMaker.word.cnPresets.lanting") },
                                        { value: "game-sourcehan", label: t("page.honorMaker.word.cnPresets.sourcehan") },
                                    ]}
                                />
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
                            <div className="flex flex-wrap items-center gap-2 pt-1">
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
                        <input
                            ref={fontInputRef}
                            type="file"
                            accept=".ttf,.otf,.woff,.woff2"
                            onChange={(e) => void handleFontUpload(e)}
                            className="hidden"
                        />
                    </div>

                    {/* Word Style */}
                    <div className="space-y-2">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.honorMaker.word.styleLabel")}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {(["auto", "normal", "feather", "flower", "star", "custom"] as const).map((st) => (
                                <Chip
                                    key={st}
                                    variant="filter"
                                    selected={word.style === st}
                                    onClick={() => patch({ style: st as WordStyle })}
                                >
                                    {t(`page.honorMaker.word.styles.${st}`)}
                                </Chip>
                            ))}
                        </div>
                    </div>

                    {/* Stroke color for single mode (non-custom) */}
                    {word.layout_mode === "single" && word.style !== "custom" && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low px-3 py-2">
                            <div className="flex items-center gap-2">
                                <input
                                    type="color"
                                    value={word.stroke_color}
                                    onChange={(e) => patch({ stroke_color: e.target.value })}
                                    className="size-7 cursor-pointer rounded border border-outline bg-transparent"
                                />
                                <span className="type-label-m text-on-surface">
                                    {t("page.honorMaker.word.strokeColor")} ({word.stroke_color.toUpperCase()})
                                </span>
                            </div>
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

                    {/* Custom style colors */}
                    {word.style === "custom" && (
                        <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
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
                            <SegmentedButton<GradientMode>
                                density={-2}
                                value={word.gradient_mode}
                                onValueChange={(v) => patch({ gradient_mode: v })}
                                options={[
                                    { value: "auto", label: t("page.honorMaker.word.gradients.auto") },
                                    { value: "solid", label: t("page.honorMaker.word.gradients.solid") },
                                    { value: "whole", label: t("page.honorMaker.word.gradients.whole") },
                                    { value: "per_line", label: t("page.honorMaker.word.gradients.per_line") },
                                ]}
                            />
                        </div>
                    )}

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

                    {/* Collapsible Advanced Typography Controls */}
                    <div className="rounded-md3-md border border-outline-variant bg-surface-container-low">
                        <button
                            type="button"
                            onClick={() => setAdvancedOpen((v) => !v)}
                            className="state-layer flex w-full items-center justify-between px-3 py-2.5 type-label-l text-on-surface"
                        >
                            <span>{t("page.honorMaker.word.advancedTitle")}</span>
                            <Icon path={advancedOpen ? mdKeyboardArrowUp : mdKeyboardArrowDown} size={20} />
                        </button>
                        {advancedOpen && (
                            <div className="space-y-3 border-t border-outline-variant p-3">
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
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
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Shared switches */}
            <div className="flex flex-col gap-2">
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
        </div>
    );
}
