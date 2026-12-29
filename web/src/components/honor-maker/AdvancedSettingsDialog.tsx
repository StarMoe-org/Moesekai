"use client";

import React, { useRef, useState } from "react";
import {
    Badge,
    Button,
    Dialog,
    Tabs,
    TextField,
} from "@/components/md3";
import {
    mdDelete,
    mdDownload,
    mdTextFields,
    mdUploadFile,
    mdViewQuilt,
    mdWallpaper,
    mdWandStars,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { parseSavedPresetsArray, sanitizeFileStem } from "@/lib/honor-maker/storage";
import type {
    BondsRenderConfig,
    CustomPlateRenderConfig,
    SavedPreset,
} from "@/lib/honor-maker/types";
import { saveBlob } from "@/lib/imageActions";
import {
    BondsAdvancedBackgroundFields,
    BondsAdvancedSpriteFields,
    CustomAdvancedBackgroundFields,
    CustomAdvancedSpriteFields,
} from "./AdvancedFields";
import CustomHonorThumbnail from "./CustomHonorThumbnail";
import WordControls from "./WordControls";

type AdvancedTab = "typography" | "sprites" | "background" | "presets";

interface AdvancedSettingsDialogProps {
    isOpen: boolean;
    onClose: () => void;
    mode: "bonds" | "custom";
    bondsConfig: BondsRenderConfig;
    onChangeBonds: (next: BondsRenderConfig) => void;
    customConfig: CustomPlateRenderConfig;
    onChangeCustom: (next: CustomPlateRenderConfig) => void;
    presets: readonly SavedPreset[];
    onPresetsChange: (next: SavedPreset[]) => void;
    onLoadPreset: (preset: SavedPreset) => void;
    onSaveCurrentAsPreset: (name: string) => void;
    onNotify: (msg: string) => void;
}

export default function AdvancedSettingsDialog({
    isOpen,
    onClose,
    mode,
    bondsConfig,
    onChangeBonds,
    customConfig,
    onChangeCustom,
    presets,
    onPresetsChange,
    onLoadPreset,
    onSaveCurrentAsPreset,
    onNotify,
}: AdvancedSettingsDialogProps) {
    const { t } = useI18n();
    const [activeTab, setActiveTab] = useState<AdvancedTab>("typography");
    const [presetName, setPresetName] = useState("");
    const importInputRef = useRef<HTMLInputElement>(null);

    const currentWordText = mode === "bonds" ? bondsConfig.word.text : customConfig.word.text;

    const handleSavePreset = () => {
        const name = presetName.trim() || currentWordText.trim() || t("page.honorMaker.preview.defaultPresetName");
        onSaveCurrentAsPreset(name);
        setPresetName("");
    };

    const handleExportJson = async () => {
        const blob = new Blob([JSON.stringify(presets, null, 2)], { type: "application/json" });
        const saved = await saveBlob(blob, `${sanitizeFileStem("moesekai_honor_presets", "presets")}.json`);
        if (saved) onNotify(t("page.honorMaker.toast.presetsExported"));
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const parsed = JSON.parse(await file.text());
            if (!Array.isArray(parsed)) throw new Error("Invalid format");
            const valid = parseSavedPresetsArray(parsed);
            if (valid.length === 0) {
                onNotify(t("page.honorMaker.errors.invalidPresetsFile"));
                return;
            }
            const merged = [...valid, ...presets];
            const deduped = Array.from(new Map(merged.map((item) => [item.id, item])).values());
            onPresetsChange(deduped);
            onNotify(t("page.honorMaker.toast.presetsImported", { count: String(valid.length) }));
        } catch {
            onNotify(t("page.honorMaker.errors.invalidPresetsFile"));
        }
    };

    const handleDeletePreset = (id: string) => {
        onPresetsChange(presets.filter((item) => item.id !== id));
        onNotify(t("page.honorMaker.toast.presetDeleted"));
    };

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.honorMaker.advanced.title")}
            size="lg"
            syncHistory={false}
            actions={
                <Button variant="filled" onClick={onClose}>
                    {t("page.honorMaker.advanced.done")}
                </Button>
            }
        >
            <div className="space-y-4">
                {/* Compact live mini preview */}
                <div className="flex items-center gap-3 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
                    <div className="w-56 max-w-[55%] shrink-0">
                        <CustomHonorThumbnail
                            mode={mode}
                            bonds={bondsConfig}
                            custom={customConfig}
                            sub={false}
                            alt={currentWordText || t("page.honorMaker.preview.mainLabel")}
                        />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="type-body-s text-on-surface-variant">
                            {t("page.honorMaker.preview.mainLabel")} · {t(`page.honorMaker.tabs.${mode}`)}
                        </p>
                        <p className="mt-0.5 truncate type-title-s text-on-surface">
                            {currentWordText || t("page.honorMaker.preview.defaultPresetName")}
                        </p>
                    </div>
                </div>

                <Tabs<AdvancedTab>
                    value={activeTab}
                    onValueChange={setActiveTab}
                    scrollable
                    aria-label={t("page.honorMaker.advanced.title")}
                    items={[
                        { value: "typography", label: t("page.honorMaker.advanced.tabs.typography"), icon: mdTextFields },
                        { value: "sprites", label: t("page.honorMaker.advanced.tabs.sprites"), icon: mdViewQuilt },
                        { value: "background", label: t("page.honorMaker.advanced.tabs.background"), icon: mdWallpaper },
                        {
                            value: "presets",
                            label: t("page.honorMaker.advanced.tabs.presets"),
                            icon: mdWandStars,
                            badge: presets.length > 0 ? <Badge value={String(presets.length)} /> : undefined,
                        },
                    ]}
                />

                {activeTab === "typography" && (
                    mode === "bonds" ? (
                        <WordControls
                            variant="advanced"
                            word={bondsConfig.word}
                            rarity={bondsConfig.rarity}
                            onChange={(word) => onChangeBonds({ ...bondsConfig, word })}
                            showSubToggle
                            showWordOnSub={bondsConfig.show_word_on_sub}
                            onShowWordOnSubChange={(v) => onChangeBonds({ ...bondsConfig, show_word_on_sub: v })}
                            defaultModalKind="bonds"
                            defaultRegion={bondsConfig.word.engine === "cn" ? "cn" : "jp"}
                            onNotify={onNotify}
                        />
                    ) : (
                        <WordControls
                            variant="advanced"
                            word={customConfig.word}
                            rarity={customConfig.rarity}
                            onChange={(word) => onChangeCustom({ ...customConfig, word })}
                            showCenterX
                            showSubToggle
                            showWordOnSub={customConfig.show_word_on_sub}
                            onShowWordOnSubChange={(v) => onChangeCustom({ ...customConfig, show_word_on_sub: v })}
                            showWordAboveFrame
                            wordAboveFrame={customConfig.word_above_frame}
                            onWordAboveFrameChange={(v) => onChangeCustom({ ...customConfig, word_above_frame: v })}
                            defaultModalKind="single"
                            defaultRegion="jp"
                            onNotify={onNotify}
                        />
                    )
                )}

                {activeTab === "sprites" && (
                    mode === "bonds" ? (
                        <BondsAdvancedSpriteFields
                            config={bondsConfig}
                            onChange={onChangeBonds}
                        />
                    ) : (
                        <CustomAdvancedSpriteFields
                            config={customConfig}
                            onChange={onChangeCustom}
                            onNotify={onNotify}
                        />
                    )
                )}

                {activeTab === "background" && (
                    mode === "bonds" ? (
                        <BondsAdvancedBackgroundFields config={bondsConfig} onChange={onChangeBonds} />
                    ) : (
                        <CustomAdvancedBackgroundFields config={customConfig} onChange={onChangeCustom} />
                    )
                )}

                {activeTab === "presets" && (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-end gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low p-3">
                            <div className="min-w-[180px] flex-1">
                                <TextField
                                    label={t("page.honorMaker.preview.presetNameLabel")}
                                    placeholder={currentWordText || t("page.honorMaker.preview.defaultPresetName")}
                                    value={presetName}
                                    maxLength={64}
                                    onValueChange={setPresetName}
                                />
                            </div>
                            <Button variant="filled" size="s" icon={mdWandStars} onClick={handleSavePreset}>
                                {t("page.honorMaker.preview.savePreset")}
                            </Button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-label-l text-on-surface">
                                {t("page.honorMaker.deck.presetsTitle", { count: String(presets.length) })}
                            </span>
                            <div className="flex gap-2">
                                <Button
                                    size="xs"
                                    variant="outlined"
                                    icon={mdDownload}
                                    disabled={presets.length === 0}
                                    onClick={() => void handleExportJson()}
                                >
                                    {t("page.honorMaker.deck.exportPresets")}
                                </Button>
                                <Button
                                    size="xs"
                                    variant="outlined"
                                    icon={mdUploadFile}
                                    onClick={() => importInputRef.current?.click()}
                                >
                                    {t("page.honorMaker.deck.importPresets")}
                                </Button>
                                <input
                                    ref={importInputRef}
                                    type="file"
                                    accept="application/json,.json"
                                    onChange={(e) => void handleImportFile(e)}
                                    className="hidden"
                                />
                            </div>
                        </div>

                        {presets.length === 0 ? (
                            <p className="rounded-md3-md border border-dashed border-outline-variant px-3 py-6 text-center type-body-s text-on-surface-variant">
                                {t("page.honorMaker.deck.noPresets")}
                            </p>
                        ) : (
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                {presets.map((preset) => (
                                    <div
                                        key={preset.id}
                                        className="space-y-2 rounded-md3-md border border-outline-variant bg-surface-container-low p-2.5"
                                    >
                                        <CustomHonorThumbnail
                                            mode={preset.mode}
                                            bonds={preset.bonds}
                                            custom={preset.custom}
                                            sub={false}
                                            alt={preset.name}
                                        />
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="truncate type-label-m text-on-surface">{preset.name}</div>
                                                <div className="type-label-s text-on-surface-variant">
                                                    {t(`page.honorMaker.tabs.${preset.mode}`)}
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1">
                                                <Button
                                                    size="xs"
                                                    variant="tonal"
                                                    onClick={() => onLoadPreset(preset)}
                                                >
                                                    {t("page.honorMaker.deck.loadPreset")}
                                                </Button>
                                                <Button
                                                    size="xs"
                                                    variant="text"
                                                    color="error"
                                                    icon={mdDelete}
                                                    aria-label={t("page.honorMaker.deck.deletePreset")}
                                                    onClick={() => handleDeletePreset(preset.id)}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </Dialog>
    );
}
