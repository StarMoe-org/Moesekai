"use client";

import React from "react";
import {
    Button,
    SectionCard,
    Slider,
    Switch,
} from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import type {
    BgFitMode,
    BgGradientAngle,
    BondsRenderConfig,
    BondsSideConfig,
    CustomPlateRenderConfig,
    SplitMode,
} from "@/lib/honor-maker/types";
import SpriteEditorCard from "./SpriteEditorCard";
import { ChoiceGroup } from "./StudioControls";

/** Bonds left/right character fine-tuning (position, scale, crop toggles, flip). */
export function BondsAdvancedSpriteFields({
    config,
    onChange,
}: {
    config: BondsRenderConfig;
    onChange: (next: BondsRenderConfig) => void;
}) {
    const { t } = useI18n();

    const renderSide = (sideKey: "left" | "right") => {
        const side = config[sideKey];
        const patchSide = (partial: Partial<BondsSideConfig>) =>
            onChange({ ...config, [sideKey]: { ...side, ...partial } });
        const hasChanges =
            side.scale !== 1
            || side.offset_x !== 0
            || side.offset_y !== 0
            || side.flip_x
            || !side.clip_center;

        return (
            <SectionCard key={sideKey} title={t(`page.honorMaker.bonds.sides.${sideKey}`)}>
                {side.source_type !== "none" && (
                    <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
                                    onValueChange={(v) => patchSide({ scale: Math.round(v * 100) / 100 })}
                                />
                            </div>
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
                                    onValueChange={(v) => patchSide({ offset_x: v })}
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
                                    onValueChange={(v) => patchSide({ offset_y: v })}
                                />
                            </div>
                        </div>

                        <div className="flex flex-wrap gap-3">
                            <Switch
                                checked={side.flip_x}
                                onCheckedChange={(v) => patchSide({ flip_x: v })}
                                label={t("page.honorMaker.common.flipX")}
                            />
                            <Switch
                                checked={side.clip_center}
                                onCheckedChange={(v) => patchSide({ clip_center: v })}
                                label={t("page.honorMaker.bonds.clipCenter")}
                            />
                            <Switch
                                checked={side.circle_crop}
                                onCheckedChange={(v) => patchSide({ circle_crop: v })}
                                label={t("page.honorMaker.common.circleCrop")}
                            />
                            {!side.circle_crop && (
                                <Switch
                                    checked={side.auto_trim}
                                    onCheckedChange={(v) => patchSide({ auto_trim: v })}
                                    label={t("page.honorMaker.common.autoTrim")}
                                />
                            )}
                            {(side.source_type === "blank_stamp" || !side.circle_crop) && (
                                <Switch
                                    checked={side.strip_white_outline ?? true}
                                    onCheckedChange={(v) => patchSide({ strip_white_outline: v })}
                                    label={t("page.honorMaker.custom.stripWhiteOutline")}
                                />
                            )}
                        </div>

                        {hasChanges && (
                            <Button
                                size="xs"
                                variant="text"
                                onClick={() =>
                                    patchSide({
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
            </SectionCard>
        );
    };

    return (
        <div className="space-y-4">
            {renderSide("left")}
            {renderSide("right")}
        </div>
    );
}

/** Bonds background seam mode / ratio & texture opacity. */
export function BondsAdvancedBackgroundFields({
    config,
    onChange,
}: {
    config: BondsRenderConfig;
    onChange: (next: BondsRenderConfig) => void;
}) {
    const { t } = useI18n();
    const patch = (partial: Partial<BondsRenderConfig>) => onChange({ ...config, ...partial });
    const patchSide = (side: "left" | "right", partial: Partial<BondsSideConfig>) =>
        onChange({ ...config, [side]: { ...config[side], ...partial } });

    return (
        <div className="space-y-4">
            <SectionCard title={t("page.honorMaker.bonds.splitMode")}>
                <div className="space-y-3">
                    <ChoiceGroup<SplitMode>
                                                value={config.split_mode}
                        onChange={(v) => patch({ split_mode: v })}
                        options={[
                            { value: "sharp", label: t("page.honorMaker.bonds.splits.sharp") },
                            { value: "diagonal", label: t("page.honorMaker.bonds.splits.diagonal") },
                            { value: "soft", label: t("page.honorMaker.bonds.splits.soft") },
                        ]}
                    />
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
            </SectionCard>

            {(["left", "right"] as const).map((sideKey) => (
                <SectionCard key={sideKey} title={t(`page.honorMaker.bonds.sides.${sideKey}`)}>
                    <div className="flex justify-between type-label-s text-on-surface-variant">
                        <span>{t("page.honorMaker.common.textureOpacity")}</span>
                        <span>{Math.round(config[sideKey].bg_texture_opacity * 100)}%</span>
                    </div>
                    <Slider
                        min={0}
                        max={1}
                        step={0.05}
                        value={config[sideKey].bg_texture_opacity}
                        onValueChange={(v) => patchSide(sideKey, { bg_texture_opacity: v })}
                    />
                </SectionCard>
            ))}
        </div>
    );
}

/** Custom plate sprite transforms (main + secondary sprite position/scale/sub-position). */
export function CustomAdvancedSpriteFields({
    config,
    onChange,
    onNotify,
}: {
    config: CustomPlateRenderConfig;
    onChange: (next: CustomPlateRenderConfig) => void;
    onNotify: (msg: string) => void;
}) {
    const { t } = useI18n();
    return (
        <div className="space-y-4">
            <SpriteEditorCard
                variant="transform"
                title={t("page.honorMaker.custom.primarySprite")}
                sprite={config.sprite}
                onChange={(sprite) => onChange({ ...config, sprite })}
                onOpenStampPicker={() => undefined}
                onOpenCharPicker={() => undefined}
                onNotify={onNotify}
            />
            <SpriteEditorCard
                variant="transform"
                title={t("page.honorMaker.custom.secondarySprite")}
                sprite={config.secondary_sprite}
                onChange={(secondary_sprite) => onChange({ ...config, secondary_sprite })}
                onOpenStampPicker={() => undefined}
                onOpenCharPicker={() => undefined}
                onNotify={onNotify}
            />

            {/* Crop toggles for sprites */}
            <SectionCard title={t("page.honorMaker.advanced.cropOptions")}>
                <div className="space-y-3">
                    {(["sprite", "secondary_sprite"] as const).map((key) => {
                        const s = config[key];
                        const title = key === "sprite"
                            ? t("page.honorMaker.custom.primarySprite")
                            : t("page.honorMaker.custom.secondarySprite");
                        return (
                            <div key={key} className="rounded-md3-md bg-surface-container-low p-2.5">
                                <p className="mb-1.5 type-label-m text-on-surface">{title}</p>
                                <div className="flex flex-wrap gap-3">
                                    <Switch
                                        checked={s.circle_crop}
                                        onCheckedChange={(v) =>
                                            onChange({ ...config, [key]: { ...s, circle_crop: v } })
                                        }
                                        label={t("page.honorMaker.common.circleCrop")}
                                    />
                                    <Switch
                                        checked={s.auto_trim}
                                        onCheckedChange={(v) =>
                                            onChange({ ...config, [key]: { ...s, auto_trim: v } })
                                        }
                                        label={t("page.honorMaker.common.autoTrim")}
                                    />
                                    <Switch
                                        checked={s.strip_white_outline}
                                        onCheckedChange={(v) =>
                                            onChange({ ...config, [key]: { ...s, strip_white_outline: v } })
                                        }
                                        label={t("page.honorMaker.custom.stripWhiteOutline")}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </SectionCard>
        </div>
    );
}

/** Custom plate background mask / fit / gradient angle / offsets / opacity / rank ribbon offsets. */
export function CustomAdvancedBackgroundFields({
    config,
    onChange,
}: {
    config: CustomPlateRenderConfig;
    onChange: (next: CustomPlateRenderConfig) => void;
}) {
    const { t } = useI18n();
    const patch = (partial: Partial<CustomPlateRenderConfig>) => onChange({ ...config, ...partial });

    return (
        <div className="space-y-4">
            <SectionCard title={t("page.honorMaker.custom.sectionBg")}>
                <div className="space-y-3">
                    <Switch
                        checked={config.apply_mask}
                        onCheckedChange={(v) => patch({ apply_mask: v })}
                        label={t("page.honorMaker.custom.applyMask")}
                    />

                    {config.bg_type === "gradient" && (
                        <div className="space-y-1.5">
                            <span className="block type-label-m text-on-surface-variant">
                                {t("page.honorMaker.advanced.gradientAngle")}
                            </span>
                            <ChoiceGroup<BgGradientAngle>
                                                                value={config.bg_gradient_angle}
                                onChange={(v) => patch({ bg_gradient_angle: v })}
                                options={[
                                    { value: "horizontal", label: t("page.honorMaker.custom.angles.horizontal") },
                                    { value: "vertical", label: t("page.honorMaker.custom.angles.vertical") },
                                    { value: "diagonal", label: t("page.honorMaker.custom.angles.diagonal") },
                                ]}
                            />
                        </div>
                    )}

                    {config.bg_type === "upload" && (
                        <div className="space-y-3">
                            <ChoiceGroup<BgFitMode>
                                                                value={config.bg_fit}
                                onChange={(v) => patch({ bg_fit: v })}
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

            {config.official_rank_asset && (
                <SectionCard title={t("page.honorMaker.advanced.rankOffsetTitle")}>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>X</span>
                                <span>{config.official_rank_offset_x}</span>
                            </div>
                            <Slider
                                min={-80}
                                max={80}
                                step={1}
                                value={config.official_rank_offset_x}
                                onValueChange={(v) => patch({ official_rank_offset_x: v })}
                            />
                        </div>
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>Y</span>
                                <span>{config.official_rank_offset_y}</span>
                            </div>
                            <Slider
                                min={-40}
                                max={40}
                                step={1}
                                value={config.official_rank_offset_y}
                                onValueChange={(v) => patch({ official_rank_offset_y: v })}
                            />
                        </div>
                    </div>
                </SectionCard>
            )}
        </div>
    );
}
