"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import {
    Badge,
    Button,
    Dialog,
    PageContainer,
    PageHeader,
    Snackbar,
    Tabs,
    TextField,
} from "@/components/md3";
import {
    mdHandshake,
    mdPhotoLibrary,
    mdStyle,
    mdViewCarousel,
    mdWandStars,
} from "@/components/md3/icons";
import BondsStudio from "@/components/honor-maker/BondsStudio";
import CustomPlateStudio from "@/components/honor-maker/CustomPlateStudio";
import DeckShowcase from "@/components/honor-maker/DeckShowcase";
import OfficialCatalog from "@/components/honor-maker/OfficialCatalog";
import PreviewStage from "@/components/honor-maker/PreviewStage";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getCurrentServer } from "@/lib/fetch";
import { buildRemixDraftFromMaster } from "@/lib/honor-maker/compositor";
import { ensureFontLoaded } from "@/lib/honor-maker/fonts";
import { loadJpStyleMaster, loadRegionHonorMaster } from "@/lib/honor-maker/master";
import { loadSavedPresets, savePresetsList } from "@/lib/honor-maker/storage";
import {
    DEFAULT_BONDS_CONFIG,
    DEFAULT_CUSTOM_CONFIG,
    DEFAULT_DECK_CONFIG,
    cloneConfig,
    type BondsRenderConfig,
    type BondsViewType,
    type CustomPlateRenderConfig,
    type DeckRenderConfig,
    type HonorRegion,
    type OfficialRenderConfig,
    type RemixDraft,
    type SavedPreset,
    type SpecialFrameEntry,
    type WorkspaceTab,
} from "@/lib/honor-maker/types";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";

function parseTabParam(raw: string | null): WorkspaceTab {
    if (raw === "bonds" || raw === "custom" || raw === "official" || raw === "deck") {
        return raw;
    }
    return "bonds";
}

function parseRegionParam(raw: string | null, fallback: HonorRegion): HonorRegion {
    if (raw === "jp" || raw === "cn" || raw === "tw" || raw === "en" || raw === "kr") {
        return raw;
    }
    return fallback;
}

function HonorMakerContent() {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const searchParams = useSearchParams();
    const [defaultRegion, setDefaultRegion] = useState<HonorRegion>("cn");

    const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
        parseTabParam(searchParams.get("tab")),
    );
    const [bondsConfig, setBondsConfig] = useState<BondsRenderConfig>(() =>
        cloneConfig(DEFAULT_BONDS_CONFIG),
    );
    const [customConfig, setCustomConfig] = useState<CustomPlateRenderConfig>(() =>
        cloneConfig(DEFAULT_CUSTOM_CONFIG),
    );
    const [deckConfig, setDeckConfig] = useState<DeckRenderConfig>(() =>
        cloneConfig(DEFAULT_DECK_CONFIG),
    );
    const [specialFrames, setSpecialFrames] = useState<SpecialFrameEntry[]>([]);
    const [presets, setPresets] = useState<SavedPreset[]>([]);
    const [saveDialogOpen, setSaveDialogOpen] = useState(false);
    const [presetNameInput, setPresetNameInput] = useState("");
    const [toastMsg, setToastMsg] = useState<string | null>(null);
    const remixHandledRef = useRef<string | null>(null);

    const notify = useCallback((msg: string) => {
        setToastMsg(msg);
    }, []);

    // Sync client server preference + saved presets + JP special frame catalog + warm default Rodin EB font
    useEffect(() => {
        void ensureFontLoaded("rodin-eb", assetSource);
        let cancelled = false;
        void Promise.resolve().then(() => {
            if (!cancelled) {
                setDefaultRegion(getCurrentServer());
                setPresets(loadSavedPresets());
            }
        });
        void loadRegionHonorMaster("jp").then((master) => {
            if (!cancelled) setSpecialFrames(master.specialFrames);
        });
        return () => {
            cancelled = true;
        };
    }, [assetSource]);

    // Sync ?tab= into URL via history.replaceState
    const handleTabChange = useCallback((nextTab: WorkspaceTab) => {
        setActiveTab(nextTab);
        if (typeof window === "undefined") return;
        const params = new URLSearchParams(window.location.search);
        if (nextTab === "bonds") params.delete("tab");
        else params.set("tab", nextTab);
        replaceCurrentUrlSearchParams(params);
    }, []);

    // Handle deep-link remix from /honors detail dialogs (?remix=normal|bonds&id=...&region=...)
    useEffect(() => {
        const remixType = searchParams.get("remix");
        const idRaw = searchParams.get("id");
        if ((remixType !== "normal" && remixType !== "bonds") || !idRaw) return;
        const honorId = Number(idRaw);
        if (!Number.isFinite(honorId) || honorId <= 0) return;

        const sig = searchParams.toString();
        if (remixHandledRef.current === sig) return;
        remixHandledRef.current = sig;

        const region = parseRegionParam(searchParams.get("region"), getCurrentServer());
        const level = Number(searchParams.get("level") ?? "1") || 1;
        const bgIdRaw = searchParams.get("bgId");
        const wordIdRaw = searchParams.get("wordId");
        const bondsWordIdRaw = searchParams.get("bondsWordId");
        const viewRaw = searchParams.get("view");
        const viewType: BondsViewType =
            viewRaw === "reverse"
            || viewRaw === "unit_virtual_singer"
            || viewRaw === "unit_virtual_singer_reverse"
                ? viewRaw
                : "normal";

        const req: OfficialRenderConfig = {
            region,
            profile_honor_type: remixType,
            honor_id: honorId,
            honor_level: level,
            slot: "main",
            rarity_override: null,
            honor_background_id: bgIdRaw ? Number(bgIdRaw) : null,
            honor_word_id: wordIdRaw ? Number(wordIdRaw) : null,
            bonds_honor_word_id: bondsWordIdRaw ? Number(bondsWordIdRaw) : null,
            bonds_honor_view_type: viewType,
            custom_word_override: null,
            fcap_value: searchParams.get("fcap"),
            scale_out: 2,
        };

        let cancelled = false;
        void Promise.all([loadRegionHonorMaster(region), loadJpStyleMaster()]).then(
            ([master, jpStyles]) => {
                if (cancelled) return;
                const draft = buildRemixDraftFromMaster(req, master, jpStyles);
                if (!draft) return;
                if (draft.targetTab === "bonds" && draft.bonds) {
                    setBondsConfig(draft.bonds);
                    handleTabChange("bonds");
                } else if (draft.targetTab === "custom" && draft.custom) {
                    setCustomConfig(draft.custom);
                    handleTabChange("custom");
                }
                notify(t("page.honorMaker.toast.remixLoaded", { name: draft.label }));
                if (typeof window !== "undefined") {
                    const params = new URLSearchParams(window.location.search);
                    params.delete("remix");
                    params.delete("id");
                    params.delete("region");
                    params.delete("level");
                    params.delete("bgId");
                    params.delete("wordId");
                    params.delete("bondsWordId");
                    params.delete("view");
                    params.delete("fcap");
                    replaceCurrentUrlSearchParams(params);
                }
            },
        );
        return () => {
            cancelled = true;
        };
    }, [searchParams, handleTabChange, notify, t]);

    const equippedCount = useMemo(() => {
        return [deckConfig.main, deckConfig.sub1, deckConfig.sub2].filter(
            (item) => item.mode !== "empty",
        ).length;
    }, [deckConfig]);

    const currentPlateName = useMemo(() => {
        if (activeTab === "bonds") {
            return bondsConfig.word.text.trim() || "bonds_honor";
        }
        return customConfig.word.text.trim() || "custom_honor";
    }, [activeTab, bondsConfig.word.text, customConfig.word.text]);

    const handleEquipFromEditor = (slot: "main" | "sub1" | "sub2") => {
        if (activeTab === "bonds") {
            setDeckConfig((prev) => ({
                ...prev,
                [slot]: {
                    mode: "bonds",
                    label: bondsConfig.word.text.trim() || t("page.honorMaker.tabs.bonds"),
                    bonds: cloneConfig(bondsConfig),
                },
            }));
        } else {
            setDeckConfig((prev) => ({
                ...prev,
                [slot]: {
                    mode: "custom",
                    label: customConfig.word.text.trim() || t("page.honorMaker.tabs.custom"),
                    custom: cloneConfig(customConfig),
                },
            }));
        }
        notify(t("page.honorMaker.toast.equippedSlot"));
    };

    const handleEquipOfficial = (
        slot: "main" | "sub1" | "sub2",
        official: OfficialRenderConfig,
        label: string,
    ) => {
        setDeckConfig((prev) => ({
            ...prev,
            [slot]: {
                mode: "official",
                label,
                official: cloneConfig(official),
            },
        }));
    };

    const handleRemix = (draft: RemixDraft) => {
        if (draft.targetTab === "bonds" && draft.bonds) {
            setBondsConfig(draft.bonds);
            handleTabChange("bonds");
        } else if (draft.targetTab === "custom" && draft.custom) {
            setCustomConfig(draft.custom);
            handleTabChange("custom");
        }
        notify(t("page.honorMaker.toast.remixLoaded", { name: draft.label }));
    };

    const openSavePresetDialog = () => {
        setPresetNameInput(currentPlateName);
        setSaveDialogOpen(true);
    };

    const confirmSavePreset = () => {
        const name = presetNameInput.trim() || currentPlateName;
        const mode: "bonds" | "custom" = activeTab === "bonds" ? "bonds" : "custom";
        const nextPreset: SavedPreset = {
            id: `preset-${Date.now().toString(36)}`,
            name,
            mode,
            createdAt: Date.now(),
            bonds: mode === "bonds" ? cloneConfig(bondsConfig) : undefined,
            custom: mode === "custom" ? cloneConfig(customConfig) : undefined,
        };
        const updated = [nextPreset, ...presets];
        setPresets(updated);
        savePresetsList(updated);
        setSaveDialogOpen(false);
        notify(t("page.honorMaker.toast.presetSaved"));
    };

    const handleLoadPreset = (preset: SavedPreset) => {
        if (preset.mode === "bonds" && preset.bonds) {
            setBondsConfig(cloneConfig(preset.bonds));
            handleTabChange("bonds");
        } else if (preset.mode === "custom" && preset.custom) {
            setCustomConfig(cloneConfig(preset.custom));
            handleTabChange("custom");
        }
        notify(t("page.honorMaker.toast.presetLoaded", { name: preset.name }));
    };

    const handleDeletePreset = (id: string) => {
        const updated = presets.filter((p) => p.id !== id);
        setPresets(updated);
        savePresetsList(updated);
        notify(t("page.honorMaker.toast.presetDeleted"));
    };

    const handleImportPresetsJson = (incoming: SavedPreset[]) => {
        const merged = [...incoming, ...presets];
        const deduped = Array.from(new Map(merged.map((item) => [item.id, item])).values());
        setPresets(deduped);
        savePresetsList(deduped);
    };

    return (
        <MainLayout>
            <PageContainer wide>
                <PageHeader
                    eyebrow={t("page.honorMaker.header.eyebrow")}
                    title={t("page.honorMaker.header.title")}
                    highlight={t("page.honorMaker.header.highlight")}
                    description={t("page.honorMaker.header.description")}
                />

                <div className="mb-6">
                    <Tabs<WorkspaceTab>
                        value={activeTab}
                        onValueChange={handleTabChange}
                        scrollable
                        aria-label={t("page.honorMaker.header.title")}
                        items={[
                            {
                                value: "bonds",
                                label: t("page.honorMaker.tabs.bonds"),
                                icon: mdHandshake,
                            },
                            {
                                value: "custom",
                                label: t("page.honorMaker.tabs.custom"),
                                icon: mdStyle,
                            },
                            {
                                value: "official",
                                label: t("page.honorMaker.tabs.official"),
                                icon: mdPhotoLibrary,
                            },
                            {
                                value: "deck",
                                label: t("page.honorMaker.tabs.deck"),
                                icon: mdViewCarousel,
                                badge:
                                    equippedCount > 0 ? (
                                        <Badge value={`${equippedCount}/3`} />
                                    ) : undefined,
                            },
                        ]}
                    />
                </div>

                {activeTab === "bonds" && (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="lg:col-span-5">
                            <PreviewStage
                                mode="bonds"
                                bondsConfig={bondsConfig}
                                plateName={currentPlateName}
                                onEquipSlot={handleEquipFromEditor}
                                onSavePreset={openSavePresetDialog}
                                onNotify={notify}
                            />
                        </div>
                        <div className="lg:col-span-7">
                            <BondsStudio
                                config={bondsConfig}
                                onChange={setBondsConfig}
                                specialFrames={specialFrames}
                                onNotify={notify}
                            />
                        </div>
                    </div>
                )}

                {activeTab === "custom" && (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="lg:col-span-5">
                            <PreviewStage
                                mode="custom"
                                customConfig={customConfig}
                                plateName={currentPlateName}
                                onEquipSlot={handleEquipFromEditor}
                                onSavePreset={openSavePresetDialog}
                                onNotify={notify}
                            />
                        </div>
                        <div className="lg:col-span-7">
                            <CustomPlateStudio
                                config={customConfig}
                                onChange={setCustomConfig}
                                specialFrames={specialFrames}
                                onNotify={notify}
                            />
                        </div>
                    </div>
                )}

                {activeTab === "official" && (
                    <OfficialCatalog
                        defaultRegion={defaultRegion}
                        onRemix={handleRemix}
                        onEquipOfficial={handleEquipOfficial}
                        onNotify={notify}
                    />
                )}

                {activeTab === "deck" && (
                    <DeckShowcase
                        deck={deckConfig}
                        onChangeDeck={setDeckConfig}
                        presets={presets}
                        onLoadPreset={handleLoadPreset}
                        onDeletePreset={handleDeletePreset}
                        onImportPresetsJson={handleImportPresetsJson}
                        onNotify={notify}
                    />
                )}
            </PageContainer>

            <Dialog
                isOpen={saveDialogOpen}
                onClose={() => setSaveDialogOpen(false)}
                title={t("page.honorMaker.preview.savePreset")}
                size="sm"
                actions={
                    <>
                        <Button variant="text" onClick={() => setSaveDialogOpen(false)}>
                            {t("common.action.cancel")}
                        </Button>
                        <Button variant="filled" icon={mdWandStars} onClick={confirmSavePreset}>
                            {t("page.honorMaker.preview.confirmSavePreset")}
                        </Button>
                    </>
                }
            >
                <TextField
                    label={t("page.honorMaker.preview.presetNameLabel")}
                    value={presetNameInput}
                    maxLength={64}
                    onValueChange={setPresetNameInput}
                    autoFocus
                />
            </Dialog>

            <Snackbar
                open={toastMsg !== null}
                message={toastMsg ?? ""}
                duration={2400}
                onClose={() => setToastMsg(null)}
            />
        </MainLayout>
    );
}

export default function HonorMakerClient() {
    return (
        <Suspense fallback={null}>
            <HonorMakerContent />
        </Suspense>
    );
}
