"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import { PageContainer, PageHeader, Snackbar, Tabs } from "@/components/md3";
import { mdHandshake, mdStyle } from "@/components/md3/icons";
import AdvancedSettingsDialog from "@/components/honor-maker/AdvancedSettingsDialog";
import BondsStudio from "@/components/honor-maker/BondsStudio";
import CustomPlateStudio from "@/components/honor-maker/CustomPlateStudio";
import PreviewStage from "@/components/honor-maker/PreviewStage";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getCurrentServer } from "@/lib/fetch";
import { buildRemixDraftFromMaster } from "@/lib/honor-maker/compositor";
import { ensureFontLoaded } from "@/lib/honor-maker/fonts";
import { loadJpStyleMaster, loadRegionHonorMaster } from "@/lib/honor-maker/master";
import {
    canonicalizeHonorConfig,
    FRAME_RETURN_STORAGE_KEY,
    loadSavedPresets,
    recipeFromPreset,
    savePresetsList,
    upsertCustomHonorEntry,
} from "@/lib/honor-maker/storage";
import {
    DEFAULT_BONDS_CONFIG,
    DEFAULT_CUSTOM_CONFIG,
    cloneConfig,
    type BondsRenderConfig,
    type BondsViewType,
    type CustomPlateRenderConfig,
    type CustomHonorRecipe,
    type HonorRegion,
    type OfficialRenderConfig,
    type SavedPreset,
    type SpecialFrameEntry,
    type WorkspaceTab,
} from "@/lib/honor-maker/types";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";

function parseTabParam(raw: string | null): WorkspaceTab {
    return raw === "custom" ? "custom" : "bonds";
}

function parseRegionParam(raw: string | null, fallback: HonorRegion): HonorRegion {
    if (raw === "jp" || raw === "cn" || raw === "tw" || raw === "en" || raw === "kr") {
        return raw;
    }
    return fallback;
}

function parseSlotParam(raw: string | null): number | null {
    if (raw === null) return null;
    const value = Number(raw);
    return value === 0 || value === 1 || value === 2 ? value : null;
}

function cleanParam(params: URLSearchParams, key: string): void {
    params.delete(key);
}

function HonorMakerContent() {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const router = useRouter();
    const searchParams = useSearchParams();
    const [, setDefaultRegion] = useState<HonorRegion>("cn");

    const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
        parseTabParam(searchParams.get("tab")),
    );
    const [bondsConfig, setBondsConfig] = useState<BondsRenderConfig>(() =>
        cloneConfig(DEFAULT_BONDS_CONFIG),
    );
    const [customConfig, setCustomConfig] = useState<CustomPlateRenderConfig>(() =>
        cloneConfig(DEFAULT_CUSTOM_CONFIG),
    );
    const [specialFrames, setSpecialFrames] = useState<SpecialFrameEntry[]>([]);
    const [presets, setPresets] = useState<SavedPreset[]>([]);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [toastMsg, setToastMsg] = useState<string | null>(null);
    const remixHandledRef = useRef<string | null>(null);
    const editHandledRef = useRef<string | null>(null);
    const returnCapturedRef = useRef(false);

    const [frameTargetSlot] = useState<number | null>(() =>
        searchParams.get("from") === "player-frames" ? (parseSlotParam(searchParams.get("slot")) ?? 0) : null,
    );

    const notify = useCallback((msg: string) => {
        setToastMsg(msg);
    }, []);

    const updatePresets = useCallback((next: SavedPreset[]) => {
        setPresets(next);
        savePresetsList(next);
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

    // Capture return URL coming from player-frames (query `return` or sessionStorage from before navigation)
    useEffect(() => {
        if (returnCapturedRef.current) return;
        if (searchParams.get("from") !== "player-frames") return;
        returnCapturedRef.current = true;
        const explicitReturn = searchParams.get("return");
        if (explicitReturn && explicitReturn.startsWith("/player-frames")) {
            try {
                sessionStorage.setItem(FRAME_RETURN_STORAGE_KEY, explicitReturn);
            } catch {
                // Ignore sessionStorage errors
            }
        }
    }, [searchParams]);

    // Handle ?edit=<presetId> deep-link to edit an existing custom honor from the local library
    useEffect(() => {
        const editId = searchParams.get("edit");
        if (!editId || editHandledRef.current === editId) return;
        editHandledRef.current = editId;
        const target = loadSavedPresets().find((item) => item.id === editId);
        if (!target) return;
        let cancelled = false;
        void Promise.resolve().then(() => {
            if (cancelled) return;
            if (target.mode === "bonds" && target.bonds) {
                setBondsConfig(cloneConfig(target.bonds));
            } else if (target.mode === "custom" && target.custom) {
                setCustomConfig(cloneConfig(target.custom));
            } else {
                return;
            }
            setActiveTab(target.mode);
            const params = new URLSearchParams(window.location.search);
            cleanParam(params, "edit");
            if (target.mode === "bonds") params.delete("tab");
            else params.set("tab", target.mode);
            replaceCurrentUrlSearchParams(params);
            notify(t("page.honorMaker.toast.presetLoaded", { name: target.name }));
        });
        return () => {
            cancelled = true;
        };
    }, [searchParams, notify, t]);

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
                if (!draft) {
                    notify(t("page.honorMaker.errors.remixFailed"));
                    return;
                }
                const targetTab: WorkspaceTab = draft.targetTab;
                if (targetTab === "bonds" && draft.bonds) {
                    setBondsConfig(draft.bonds);
                } else if (targetTab === "custom" && draft.custom) {
                    setCustomConfig(draft.custom);
                } else {
                    return;
                }
                setActiveTab(targetTab);
                notify(t("page.honorMaker.toast.remixLoaded", { name: draft.label }));
                if (typeof window !== "undefined") {
                    const params = new URLSearchParams(window.location.search);
                    [
                        "remix",
                        "id",
                        "region",
                        "level",
                        "bgId",
                        "wordId",
                        "bondsWordId",
                        "view",
                        "fcap",
                    ].forEach((key) => cleanParam(params, key));
                    if (targetTab === "bonds") params.delete("tab");
                    else params.set("tab", targetTab);
                    replaceCurrentUrlSearchParams(params);
                }
            },
        );
        return () => {
            cancelled = true;
        };
    }, [searchParams, handleTabChange, notify, t]);

    const currentPlateName = useMemo(() => {
        if (activeTab === "bonds") {
            return bondsConfig.word.text.trim() || "bonds_honor";
        }
        return customConfig.word.text.trim() || "custom_honor";
    }, [activeTab, bondsConfig.word.text, customConfig.word.text]);

    const handleLoadPreset = useCallback((preset: SavedPreset) => {
        const recipe = recipeFromPreset(preset);
        if (!recipe) return;
        if (recipe.mode === "bonds") {
            setBondsConfig(cloneConfig(recipe.config));
            handleTabChange("bonds");
        } else {
            setCustomConfig(cloneConfig(recipe.config));
            handleTabChange("custom");
        }
        setAdvancedOpen(false);
        notify(t("page.honorMaker.toast.presetLoaded", { name: preset.name }));
    }, [handleTabChange, notify, t]);

    const handleSaveCurrentAsPreset = useCallback((name: string) => {
        const recipe: CustomHonorRecipe = activeTab === "bonds"
            ? { mode: "bonds", config: bondsConfig }
            : { mode: "custom", config: customConfig };
        const next = upsertCustomHonorEntry(presets, recipe, { name }).list;
        updatePresets(next);
        notify(t("page.honorMaker.toast.presetSaved"));
    }, [activeTab, bondsConfig, customConfig, presets, updatePresets, notify, t]);

    const handleApplyToFrame = useCallback((targetSlot: number) => {
        const recipe: CustomHonorRecipe = activeTab === "bonds"
            ? { mode: "bonds", config: canonicalizeHonorConfig(bondsConfig) }
            : { mode: "custom", config: canonicalizeHonorConfig(customConfig) };
        const defaultName = recipe.config.word.text.trim()
            || (recipe.mode === "bonds"
                ? t("page.honorMaker.tabs.bonds")
                : t("page.honorMaker.tabs.custom"));
        const { list, entry } = upsertCustomHonorEntry(
            loadSavedPresets(),
            recipe,
            { name: defaultName },
        );
        updatePresets(list);

        let returnUrl: string | null = null;
        try {
            const stored = sessionStorage.getItem(FRAME_RETURN_STORAGE_KEY);
            if (stored && stored.startsWith("/player-frames")) returnUrl = stored;
        } catch {
            // Ignore sessionStorage errors
        }
        if (!returnUrl) returnUrl = "/player-frames";

        const target = new URL(returnUrl, window.location.origin);
        target.searchParams.set("customSlot", String(targetSlot));
        target.searchParams.set("customEntry", entry.id);

        try {
            sessionStorage.removeItem(FRAME_RETURN_STORAGE_KEY);
        } catch {
            // Ignore sessionStorage errors
        }
        router.push(`${target.pathname}${target.search}`);
    }, [activeTab, bondsConfig, customConfig, router, updatePresets, t]);

    const handleBackToFrame = useCallback(() => {
        let target = "/player-frames";
        try {
            const stored = sessionStorage.getItem(FRAME_RETURN_STORAGE_KEY);
            if (stored && stored.startsWith("/player-frames")) {
                target = stored;
                sessionStorage.removeItem(FRAME_RETURN_STORAGE_KEY);
            }
        } catch {
            // Ignore sessionStorage errors
        }
        router.push(target);
    }, [router]);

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
                        ]}
                    />
                </div>

                {activeTab === "bonds" ? (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="lg:col-span-5">
                            <PreviewStage
                                mode="bonds"
                                bondsConfig={bondsConfig}
                                plateName={currentPlateName}
                                frameTargetSlot={frameTargetSlot}
                                onApplyToFrame={handleApplyToFrame}
                                onBackToFrame={handleBackToFrame}
                                onOpenAdvanced={() => setAdvancedOpen(true)}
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
                ) : (
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <div className="lg:col-span-5">
                            <PreviewStage
                                mode="custom"
                                customConfig={customConfig}
                                plateName={currentPlateName}
                                frameTargetSlot={frameTargetSlot}
                                onApplyToFrame={handleApplyToFrame}
                                onBackToFrame={handleBackToFrame}
                                onOpenAdvanced={() => setAdvancedOpen(true)}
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
            </PageContainer>

            <AdvancedSettingsDialog
                isOpen={advancedOpen}
                onClose={() => setAdvancedOpen(false)}
                mode={activeTab}
                bondsConfig={bondsConfig}
                onChangeBonds={setBondsConfig}
                customConfig={customConfig}
                onChangeCustom={setCustomConfig}
                presets={presets}
                onPresetsChange={updatePresets}
                onLoadPreset={handleLoadPreset}
                onSaveCurrentAsPreset={handleSaveCurrentAsPreset}
                onNotify={notify}
            />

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
