"use client";

import React, { useRef } from "react";
import {
    Button,
    SegmentedButton,
    Slider,
    Switch,
} from "@/components/md3";
import {
    mdSearch,
    mdUpload,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import {
    UNIT_META,
    VIRTUAL_SINGER_ROMAJI,
    characterUnitToBaseId,
    characterUnitToUnit,
} from "@/lib/honor-maker/constants";
import { saveUploadedImage } from "@/lib/honor-maker/storage";
import type { CustomSpriteConfig } from "@/lib/honor-maker/types";
import { getCharacterName } from "@/lib/i18n";

export interface SpriteEditorCardProps {
    title: string;
    sprite: CustomSpriteConfig;
    onChange: (next: CustomSpriteConfig) => void;
    onOpenStampPicker: () => void;
    onOpenCharPicker: () => void;
    onNotify: (msg: string) => void;
}

export default function SpriteEditorCard({
    title,
    sprite,
    onChange,
    onOpenStampPicker,
    onOpenCharPicker,
    onNotify,
}: SpriteEditorCardProps) {
    const { t } = useI18n();
    const fileRef = useRef<HTMLInputElement>(null);

    const patch = (partial: Partial<CustomSpriteConfig>) => {
        onChange({ ...sprite, ...partial });
    };

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const saved = await saveUploadedImage(file);
            patch({ upload_id: saved.uploadId });
            onNotify(t("page.honorMaker.toast.imageUploaded"));
        } catch {
            onNotify(t("page.honorMaker.errors.uploadFailed"));
        }
    };

    const charCid = characterUnitToBaseId(sprite.character_unit_id);
    const charLabel = (() => {
        const base = VIRTUAL_SINGER_ROMAJI[charCid] ?? getCharacterName(t, charCid, "short");
        if (sprite.character_unit_id >= 27) {
            return `${base} (${UNIT_META[characterUnitToUnit(sprite.character_unit_id)]?.short ?? ""})`;
        }
        return base;
    })();

    return (
        <div className="space-y-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
            <Switch
                checked={sprite.enabled}
                onCheckedChange={(v) => patch({ enabled: v })}
                label={title}
            />

            {sprite.enabled && (
                <div className="space-y-3 border-t border-outline-variant pt-3">
                    <SegmentedButton<"blank_stamp" | "character" | "upload">
                        density={-2}
                        value={sprite.source_type}
                        onValueChange={(v) => patch({ source_type: v })}
                        options={[
                            { value: "blank_stamp", label: t("page.honorMaker.custom.spriteSources.blank_stamp") },
                            { value: "character", label: t("page.honorMaker.custom.spriteSources.character") },
                            { value: "upload", label: t("page.honorMaker.custom.spriteSources.upload") },
                        ]}
                    />

                    {sprite.source_type === "blank_stamp" && (
                        <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="truncate type-body-s text-on-surface-variant">
                                    {sprite.blank_stamp_path || t("page.honorMaker.custom.noStampSelected")}
                                </span>
                                <Button size="xs" variant="tonal" icon={mdSearch} onClick={onOpenStampPicker}>
                                    {t("page.honorMaker.custom.chooseStamp")}
                                </Button>
                            </div>
                            <Switch
                                checked={sprite.strip_white_outline}
                                onCheckedChange={(v) => patch({ strip_white_outline: v })}
                                label={t("page.honorMaker.custom.stripWhiteOutline")}
                            />
                        </div>
                    )}

                    {sprite.source_type === "character" && (
                        <Button size="xs" variant="tonal" onClick={onOpenCharPicker}>
                            {t("page.honorMaker.custom.selectedSdChar", { name: charLabel })}
                        </Button>
                    )}

                    {sprite.source_type === "upload" && (
                        <div className="space-y-2">
                            <Button
                                size="xs"
                                variant="tonal"
                                icon={mdUpload}
                                onClick={() => fileRef.current?.click()}
                            >
                                {sprite.upload_id
                                    ? t("page.honorMaker.common.replaceImage")
                                    : t("page.honorMaker.common.uploadImage")}
                            </Button>
                            <input
                                ref={fileRef}
                                type="file"
                                accept="image/*"
                                onChange={(e) => void handleUpload(e)}
                                className="hidden"
                            />
                            <div className="flex flex-wrap gap-3">
                                <Switch
                                    checked={sprite.circle_crop}
                                    onCheckedChange={(v) => patch({ circle_crop: v })}
                                    label={t("page.honorMaker.common.circleCrop")}
                                />
                                <Switch
                                    checked={sprite.strip_white_outline}
                                    onCheckedChange={(v) => patch({ strip_white_outline: v })}
                                    label={t("page.honorMaker.custom.stripWhiteOutline")}
                                />
                            </div>
                        </div>
                    )}

                    {/* Main position & scale */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>{t("page.honorMaker.common.scale")}</span>
                                <span>{sprite.scale.toFixed(2)}×</span>
                            </div>
                            <Slider
                                min={0.3}
                                max={2.4}
                                step={0.05}
                                value={sprite.scale}
                                onValueChange={(v) => patch({ scale: Math.round(v * 100) / 100 })}
                            />
                        </div>
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>X</span>
                                <span>{sprite.x}</span>
                            </div>
                            <Slider
                                min={-40}
                                max={420}
                                step={1}
                                value={sprite.x}
                                onValueChange={(v) => patch({ x: v })}
                            />
                        </div>
                        <div>
                            <div className="flex justify-between type-label-s text-on-surface-variant">
                                <span>Y</span>
                                <span>{sprite.y}</span>
                            </div>
                            <Slider
                                min={-20}
                                max={100}
                                step={1}
                                value={sprite.y}
                                onValueChange={(v) => patch({ y: v })}
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                            size="xs"
                            variant="text"
                            onClick={() => patch({ x: 294, y: 38, scale: 1 })}
                        >
                            {t("page.honorMaker.custom.alignOfficialSingle")}
                        </Button>
                        <Switch
                            checked={sprite.flip_x}
                            onCheckedChange={(v) => patch({ flip_x: v })}
                            label={t("page.honorMaker.common.flipX")}
                        />
                    </div>

                    <Switch
                        checked={sprite.sub_auto_center}
                        onCheckedChange={(v) => patch({ sub_auto_center: v })}
                        label={t("page.honorMaker.custom.subAutoCenter")}
                    />

                    {!sprite.sub_auto_center && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>{t("page.honorMaker.custom.subScale")}</span>
                                    <span>{sprite.sub_scale.toFixed(2)}×</span>
                                </div>
                                <Slider
                                    min={0.3}
                                    max={2.4}
                                    step={0.05}
                                    value={sprite.sub_scale}
                                    onValueChange={(v) => patch({ sub_scale: Math.round(v * 100) / 100 })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>Sub X</span>
                                    <span>{sprite.sub_x}</span>
                                </div>
                                <Slider
                                    min={-20}
                                    max={200}
                                    step={1}
                                    value={sprite.sub_x}
                                    onValueChange={(v) => patch({ sub_x: v })}
                                />
                            </div>
                            <div>
                                <div className="flex justify-between type-label-s text-on-surface-variant">
                                    <span>Sub Y</span>
                                    <span>{sprite.sub_y}</span>
                                </div>
                                <Slider
                                    min={-20}
                                    max={100}
                                    step={1}
                                    value={sprite.sub_y}
                                    onValueChange={(v) => patch({ sub_y: v })}
                                />
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
