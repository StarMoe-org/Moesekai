"use client";

import React, { useEffect, useState } from "react";
import {
    Button,
    SectionCard,
    Switch,
} from "@/components/md3";
import {
    mdClose,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import {
    getCharacterColor,
    getDefaultBlankStampPath,
    getSingleHonorDefaultText,
    getSingleWordStrokeColor,
} from "@/lib/honor-maker/constants";
import { loadJpStyleMaster, type HonorMakerJpStyleMaster } from "@/lib/honor-maker/master";
import { saveUploadedImage } from "@/lib/honor-maker/storage";
import type {
    CustomBgType,
    CustomPlateRenderConfig,
    CustomPresetKind,
    FrameKind,
    LevelDisplayKind,
    SpecialFrameEntry,
} from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";
import { VIRTUAL_SINGER_ROMAJI } from "@/lib/honor-maker/constants";
import CharacterPicker from "./CharacterPicker";
import SpecialFrameModal from "./SpecialFrameModal";
import SpriteEditorCard from "./SpriteEditorCard";
import StampPickerModal from "./StampPickerModal";
import { CharacterTrigger, ChoiceGroup, FieldLabel, NumberStepper } from "./StudioControls";
import WordControls from "./WordControls";

interface CustomPlateStudioProps {
    config: CustomPlateRenderConfig;
    onChange: (next: CustomPlateRenderConfig) => void;
    specialFrames: readonly SpecialFrameEntry[];
    onNotify: (msg: string) => void;
}

type RarityChoice = "low" | "middle" | "high" | "highest" | "oshi";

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
    const bgFileRef = React.useRef<HTMLInputElement>(null);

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
    const rarityChoice: RarityChoice = isOshiMode ? "oshi" : config.rarity;

    const handleRarityChoice = (choice: RarityChoice) => {
        if (choice === "oshi") {
            patch({
                rarity: "highest",
                show_medal: true,
                level_display: "stars",
                level: Math.max(11, config.level),
                bg_type:
                    config.bg_type === "official_style_1"
                        ? "official_style_2"
                        : config.bg_type,
            });
            return;
        }
        patch({
            rarity: choice,
            show_medal: false,
            level: Math.min(config.level, 10),
        });
    };

    return (
        <div className="space-y-4">
            {/* Preset Templates */}
            <ChoiceGroup<CustomPresetKind>
                value={config.preset}
                onChange={applyPreset}
                label={t("page.honorMaker.custom.presetsLabel")}
                options={(["single_oshi", "single_fan", "event_wl", "birthday", "free"] as const).map((presetKey) => ({
                    value: presetKey,
                    label: t(`page.honorMaker.custom.presets.${presetKey}`),
                }))}
            />

            {/* Section 1: Background */}
            <SectionCard title={t("page.honorMaker.custom.sectionBg")}>
                <div className="space-y-3">
                    <ChoiceGroup<CustomBgType>
                        value={config.bg_type}
                        onChange={handleBgTypeChange}
                        options={bgTypes.map((bt) => ({
                            value: bt,
                            label: t(`page.honorMaker.custom.bgTypes.${bt}`),
                        }))}
                    />

                    {(config.bg_type === "official_style_1"
                        || config.bg_type === "official_style_2"
                        || config.bg_type === "character") && (
                        <CharacterTrigger
                            characterId={config.bg_character_id}
                            label={charName(config.bg_character_id)}
                            actionLabel={t("page.honorMaker.common.change")}
                            onClick={() => setCharPickerTarget("bg")}
                        />
                    )}

                    {(config.bg_type === "solid" || config.bg_type === "gradient") && (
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
                    )}

                    {config.bg_type === "upload" && (
                        <div>
                            <Button
                                size="s"
                                variant="outlined"
                                className="w-full"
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
                        </div>
                    )}
                </div>
            </SectionCard>

            {/* Section 2: Foreground Sprites */}
            <SectionCard title={t("page.honorMaker.custom.sectionSprites")}>
                <div className="space-y-3">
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

            {/* Section 3: Word Layer */}
            <SectionCard title={t("page.honorMaker.custom.sectionWord")}>
                <div className="space-y-3">
                    {config.official_rank_asset && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md3-md bg-surface-container-low px-3 py-2">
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
                        variant="basic"
                        officialStrokeColor={getSingleWordStrokeColor(config.bg_character_id)}
                        singleQuickWords={charSingleWords}
                        defaultModalKind="single"
                        defaultModalCharId={config.bg_character_id}
                        defaultRegion="jp"
                        onNotify={onNotify}
                    />
                </div>
            </SectionCard>

            {/* Section 4: Rarity, Frame, Level Badge — clean compact layout */}
            <SectionCard title={t("page.honorMaker.custom.sectionFrame")}>
                <div className="space-y-4">
                    <div>
                        <FieldLabel>{t("page.honorMaker.common.rarityLabel")}</FieldLabel>
                        <ChoiceGroup<RarityChoice>
                            value={rarityChoice}
                            onChange={handleRarityChoice}
                            options={[
                                { value: "low", label: t("page.honorMaker.rarities.low") },
                                { value: "middle", label: t("page.honorMaker.rarities.middle") },
                                { value: "high", label: t("page.honorMaker.rarities.high") },
                                { value: "highest", label: t("page.honorMaker.rarities.highest") },
                                {
                                    value: "oshi",
                                    label: t("page.honorMaker.custom.oshiTierBtn"),
                                },
                            ]}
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

                    <div>
                        <FieldLabel>{t("page.honorMaker.custom.levelDisplayLabel")}</FieldLabel>
                        <ChoiceGroup<LevelDisplayKind>
                            value={config.level_display}
                            onChange={(v) => patch({ level_display: v })}
                            options={[
                                { value: "stars", label: t("page.honorMaker.custom.levelDisplays.stars") },
                                { value: "birthday", label: t("page.honorMaker.custom.levelDisplays.birthday") },
                                { value: "fcap", label: t("page.honorMaker.custom.levelDisplays.fcap") },
                                { value: "none", label: t("page.honorMaker.custom.levelDisplays.none") },
                            ]}
                        />
                    </div>

                    {config.level_display === "stars" && (
                        <div className="space-y-3 rounded-md3-md bg-surface-container-low p-3.5">
                            <Switch
                                checked={config.show_medal}
                                onCheckedChange={(v) =>
                                    patch({
                                        show_medal: v,
                                        ...(v
                                            ? (() => {
                                                const lv = Math.max(11, config.level);
                                                return {
                                                    rarity: "highest" as const,
                                                    level: lv,
                                                    medal_tier: Math.min(9, Math.floor((lv - 1) / 10)),
                                                };
                                            })()
                                            : {
                                                level: Math.min(10, config.level),
                                            }),
                                    })
                                }
                                label={t("page.honorMaker.custom.showMedal")}
                            />
                            <div className="flex flex-wrap items-end justify-between gap-3">
                                <NumberStepper
                                    label={t("page.honorMaker.levelLabel")}
                                    value={config.level}
                                    min={0}
                                    max={config.show_medal ? 200 : 10}
                                    onChange={(level) =>
                                        patch({
                                            level,
                                            ...(level >= 11 || config.show_medal
                                                ? {
                                                    show_medal: level >= 11 || config.show_medal,
                                                    rarity: "highest" as const,
                                                    medal_tier: Math.min(9, Math.floor((Math.max(1, level) - 1) / 10)),
                                                }
                                                : {}),
                                        })
                                    }
                                />
                                {config.show_medal && (
                                    <span className="rounded-full bg-tertiary-container px-3 py-1 type-label-m text-on-tertiary-container">
                                        {t("page.honorMaker.custom.oshiCrSuffix", {
                                            cr: 125 + Math.max(11, config.level) * 5,
                                        })}
                                    </span>
                                )}
                            </div>
                        </div>
                    )}

                    {config.level_display === "birthday" && (
                        <NumberStepper
                            label={t("page.honorMaker.custom.birthdayCountLabel")}
                            value={config.level}
                            min={1}
                            max={10}
                            onChange={(level) => patch({ level })}
                        />
                    )}

                    {config.level_display === "fcap" && (
                        <NumberStepper
                            label={t("page.honorMaker.custom.fcapCountLabel")}
                            value={Number(config.fcap_value) || 0}
                            min={0}
                            max={999}
                            onChange={(n) => patch({ fcap_value: String(n) })}
                        />
                    )}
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
