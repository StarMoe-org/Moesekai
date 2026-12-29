"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import { ChibiCatalogPanel } from "@/components/chibi/ChibiCatalogPanel";
import { ChibiExportDialog } from "@/components/chibi/ChibiExportDialog";
import { ChibiInspector } from "@/components/chibi/ChibiInspector";
import { ChibiSceneList } from "@/components/chibi/ChibiSceneList";
import { ChibiStage } from "@/components/chibi/ChibiStage";
import {
    Badge,
    ErrorState,
    LoadingState,
    PageContainer,
    PageHeader,
    Snackbar,
    Surface,
    Tabs,
} from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import { type AssetSourceType, useTheme } from "@/contexts/ThemeContext";
import { getAssetLine, getBackgroundImageUrl } from "@/lib/assets";
import {
    ChibiStageController,
    downloadBlob,
    formatExportTimestamp,
    loadChibiCatalog,
    pickDefaultChibiModel,
} from "@/lib/chibi";
import type {
    ChibiBackgroundConfig,
    ChibiCatalogData,
    ChibiCatalogItem,
    ChibiStageState,
} from "@/types/chibi";

type SideTab = "catalog" | "scene" | "inspector";

const INITIAL_STAGE_STATE: ChibiStageState = {
    instances: [],
    selectedInstanceId: null,
    globalPlaying: true,
    background: { mode: "transparent", customColor: "#1f2937" },
    webglSupported: true,
    stageWidth: 640,
    stageHeight: 480,
};

const VALID_BG_NAME_RE = /^[a-zA-Z0-9_-]+$/;

function pickCharacterDefaultModel(
    items: readonly ChibiCatalogItem[],
    characterId: number
): ChibiCatalogItem | null {
    const matches = items.filter((item) => item.characterId === characterId);
    if (matches.length === 0) return null;
    return (
        matches.find((item) => item.family === "v2" && !item.isArchive) ??
        matches.find((item) => item.family === "main" && !item.isArchive) ??
        matches.find((item) => !item.isArchive) ??
        matches[0]
    );
}

function ChibiPageContent() {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const searchParams = useSearchParams();

    // Capture initial URL params once for initial load
    const initialParamsRef = useRef<{
        model: string | null;
        character: number | null;
        anim: string | null;
        bg: string | null;
    } | null>(null);
    if (initialParamsRef.current === null) {
        const rawChar = searchParams.get("character");
        const parsedChar = rawChar ? Number.parseInt(rawChar, 10) : NaN;
        const rawBg = searchParams.get("bg")?.trim() || null;
        initialParamsRef.current = {
            model: searchParams.get("model")?.trim() || null,
            character: Number.isInteger(parsedChar) && parsedChar >= 1 && parsedChar <= 26 ? parsedChar : null,
            anim: searchParams.get("anim")?.trim() || null,
            bg: rawBg && VALID_BG_NAME_RE.test(rawBg) ? rawBg : null,
        };
    }

    // Catalog loading state
    const [catalog, setCatalog] = useState<ChibiCatalogData | null>(null);
    const [catalogError, setCatalogError] = useState<string | null>(null);
    const [catalogAttempt, setCatalogAttempt] = useState(0);

    // Stage controller & synced state
    const hostRef = useRef<HTMLDivElement | null>(null);
    const sideScrollRef = useRef<HTMLDivElement | null>(null);
    const controllerRef = useRef<ChibiStageController | null>(null);
    const [stageReady, setStageReady] = useState(false);
    const [stageState, setStageState] = useState<ChibiStageState>(INITIAL_STAGE_STATE);
    const initialModelLoadedRef = useRef(false);

    // UI state
    const [activeTab, setActiveTab] = useState<SideTab>("catalog");
    const [exportDialogOpen, setExportDialogOpen] = useState(false);
    const [isQuickExporting, setIsQuickExporting] = useState(false);
    const [exportingInstanceId, setExportingInstanceId] = useState<string | null>(null);
    const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);

    const notify = useCallback((message: string) => {
        setSnackbarMessage(message);
    }, []);

    // Load catalog
    useEffect(() => {
        let cancelled = false;
        setCatalogError(null);
        loadChibiCatalog(assetSource)
            .then((data) => {
                if (!cancelled) setCatalog(data);
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    setCatalogError(error instanceof Error ? error.message : String(error));
                }
            });
        return () => {
            cancelled = true;
        };
    }, [assetSource, catalogAttempt]);

    // Mount PixiJS stage controller once catalog container is mounted
    const hasCatalog = catalog !== null;
    useEffect(() => {
        if (!hasCatalog) return;
        const host = hostRef.current;
        if (!host) return;

        const controller = new ChibiStageController(host, assetSource);
        controllerRef.current = controller;
        const unsubscribe = controller.subscribe((next) => {
            setStageState(next);
        });

        let active = true;
        void controller.init().then((supported) => {
            if (!active) return;
            setStageState(controller.getState());
            setStageReady(supported);
        });

        return () => {
            active = false;
            unsubscribe();
            controller.destroy();
            controllerRef.current = null;
            setStageReady(false);
        };
        // assetSource updates are pushed via setAssetSource below to avoid destroying stage
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasCatalog]);

    // Keep controller asset source (and any active image background URL) synced with user setting
    useEffect(() => {
        const controller = controllerRef.current;
        if (!controller) return;
        controller.setAssetSource(assetSource);
        const bg = controller.getState().background;
        if (bg.mode === "image" && bg.imageName) {
            const bgAssetSource = `${getAssetLine(assetSource)}-jp` as AssetSourceType;
            const nextUrl = getBackgroundImageUrl(bg.imageName, bgAssetSource);
            if (bg.imageUrl !== nextUrl) {
                controller.setBackground({ ...bg, imageUrl: nextUrl });
            }
        }
    }, [assetSource]);

    // Auto-load initial default chibi (or URL-requested model/character) and optional ?bg=<bgName>
    useEffect(() => {
        if (!catalog || !stageReady || initialModelLoadedRef.current) return;
        const controller = controllerRef.current;
        if (!controller) return;

        initialModelLoadedRef.current = true;
        const { model, character, anim, bg } = initialParamsRef.current ?? {
            model: null,
            character: null,
            anim: null,
            bg: null,
        };

        if (bg) {
            const bgAssetSource = `${getAssetLine(assetSource)}-jp` as AssetSourceType;
            controller.setBackground({
                ...controller.getState().background,
                mode: "image",
                imageName: bg,
                customImageName: null,
                imageUrl: getBackgroundImageUrl(bg, bgAssetSource),
            });
        }

        let targetItem: ChibiCatalogItem | null = null;
        if (model) {
            targetItem = catalog.items.find((item) => item.modelName === model) ?? null;
        }
        if (!targetItem && character !== null) {
            targetItem = pickCharacterDefaultModel(catalog.items, character);
        }
        if (!targetItem) {
            targetItem = pickDefaultChibiModel(catalog.items);
        }
        if (!targetItem) return;

        void controller.addChibi(targetItem, {
            initialAnimation: anim ?? undefined,
        });
    }, [assetSource, catalog, stageReady]);

    const selectedInstance = useMemo(
        () =>
            stageState.instances.find(
                (inst) => inst.instanceId === stageState.selectedInstanceId
            ) ?? null,
        [stageState.instances, stageState.selectedInstanceId]
    );

    // Sync selected chibi, active animation, and asset background to URL query params via replaceState
    useEffect(() => {
        if (!initialModelLoadedRef.current) return;
        if (selectedInstance && selectedInstance.status !== "ready") return;

        const url = new URL(window.location.href);
        const before = url.search;
        if (selectedInstance) {
            url.searchParams.set("model", selectedInstance.modelName);
            if (selectedInstance.characterId !== null) {
                url.searchParams.set("character", String(selectedInstance.characterId));
            } else {
                url.searchParams.delete("character");
            }
            if (selectedInstance.animation) {
                url.searchParams.set("anim", selectedInstance.animation);
            } else {
                url.searchParams.delete("anim");
            }
        } else {
            url.searchParams.delete("model");
            url.searchParams.delete("character");
            url.searchParams.delete("anim");
        }
        if (stageState.background.mode === "image" && stageState.background.imageName) {
            url.searchParams.set("bg", stageState.background.imageName);
        } else {
            url.searchParams.delete("bg");
        }
        if (url.search !== before) {
            window.history.replaceState({}, "", url.toString());
        }
    }, [selectedInstance, stageState.background.mode, stageState.background.imageName]);

    // Stage callbacks
    const handleAddChibi = useCallback((item: ChibiCatalogItem) => {
        const controller = controllerRef.current;
        if (!controller) return;
        void controller.addChibi(item);
    }, []);

    const handleReplaceSelected = useCallback((item: ChibiCatalogItem) => {
        const controller = controllerRef.current;
        if (!controller) return;
        void controller.addChibi(item, { replaceSelected: true });
    }, []);

    const handleBackgroundChange = useCallback((config: ChibiBackgroundConfig) => {
        controllerRef.current?.setBackground(config);
    }, []);

    const handleToggleGlobalPlay = useCallback(() => {
        const controller = controllerRef.current;
        if (!controller) return;
        controller.setGlobalPlaying(!controller.getState().globalPlaying);
    }, []);

    const handleResetLayout = useCallback(() => {
        controllerRef.current?.fitAllChibis();
    }, []);

    const handleClearStage = useCallback(() => {
        controllerRef.current?.clearStage();
    }, []);

    const handleRetryErrorModel = useCallback(
        (instanceId: string) => {
            const controller = controllerRef.current;
            if (!controller || !catalog) return;
            const failed = controller
                .getState()
                .instances.find((inst) => inst.instanceId === instanceId);
            if (!failed) return;
            const catalogItem = catalog.items.find(
                (item) => item.modelName === failed.modelName
            );
            controller.removeChibi(instanceId);
            if (catalogItem) {
                void controller.addChibi(catalogItem);
            }
        },
        [catalog]
    );

    const handleQuickExportStagePng = useCallback(async () => {
        const controller = controllerRef.current;
        if (!controller || isQuickExporting) return;
        setIsQuickExporting(true);
        try {
            const blob = await controller.exportPng({
                target: "stage",
                resolution: 2,
                autoCrop: true,
                transparent: controller.getState().background.mode === "transparent",
            });
            if (!blob) {
                notify(t("page.chibi.export.noChibisOnStage"));
                return;
            }
            downloadBlob(blob, `chibi_stage_${formatExportTimestamp()}.png`);
            notify(t("page.chibi.export.exportSuccess"));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            notify(t("page.chibi.export.exportFailed", { message }));
        } finally {
            setIsQuickExporting(false);
        }
    }, [isQuickExporting, notify, t]);

    const handleExportSinglePng = useCallback(
        async (instanceId: string) => {
            const controller = controllerRef.current;
            if (!controller || exportingInstanceId) return;
            const targetInst = controller
                .getState()
                .instances.find((inst) => inst.instanceId === instanceId);
            if (!targetInst) return;

            setExportingInstanceId(instanceId);
            try {
                const blob = await controller.exportPng({
                    target: "selected",
                    instanceId,
                    resolution: 3,
                    autoCrop: true,
                    transparent: true,
                    includeShadow: targetInst.shadow,
                });
                if (!blob) {
                    notify(t("page.chibi.export.noSelectedChibi"));
                    return;
                }
                downloadBlob(
                    blob,
                    `${targetInst.modelName}_${formatExportTimestamp()}.png`
                );
                notify(t("page.chibi.export.exportSuccess"));
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                notify(t("page.chibi.export.exportFailed", { message }));
            } finally {
                setExportingInstanceId(null);
            }
        },
        [exportingInstanceId, notify, t]
    );

    const handleSelectLayer = useCallback((instanceId: string) => {
        controllerRef.current?.selectChibi(instanceId);
        setActiveTab("inspector");
    }, []);

    const handleSelectChibiOnly = useCallback((instanceId: string) => {
        controllerRef.current?.selectChibi(instanceId);
    }, []);

    const handleHitTestChibi = useCallback((clientX: number, clientY: number) => {
        return controllerRef.current?.hitTestAtClientPoint(clientX, clientY) ?? null;
    }, []);

    const handleMoveLayer = useCallback((instanceId: string, direction: "up" | "down") => {
        controllerRef.current?.moveChibiLayer(instanceId, direction);
    }, []);

    const handleToggleVisible = useCallback((instanceId: string, visible: boolean) => {
        controllerRef.current?.setVisible(instanceId, visible);
    }, []);

    const handleDuplicate = useCallback((instanceId: string) => {
        void controllerRef.current?.duplicateChibi(instanceId);
    }, []);

    const handleRemove = useCallback((instanceId: string) => {
        controllerRef.current?.removeChibi(instanceId);
    }, []);

    const handleSelectAnimation = useCallback((instanceId: string, anim: string) => {
        controllerRef.current?.setAnimation(instanceId, anim);
    }, []);

    const handleUpdatePlayback = useCallback(
        (instanceId: string, patch: { playing?: boolean; loop?: boolean; speed?: number }) => {
            controllerRef.current?.setPlayback(instanceId, patch);
        },
        []
    );

    const handleUpdateTransform = useCallback(
        (
            instanceId: string,
            patch: { x?: number; y?: number; scale?: number; rotation?: number; flipX?: boolean }
        ) => {
            controllerRef.current?.setTransform(instanceId, patch);
        },
        []
    );

    const handleResetTransform = useCallback((instanceId: string) => {
        controllerRef.current?.resetTransform(instanceId);
    }, []);

    const handleToggleShadow = useCallback((instanceId: string, shadow: boolean) => {
        controllerRef.current?.setShadow(instanceId, shadow);
    }, []);

    const sideTabs = useMemo(
        () => [
            { value: "catalog" as const, label: t("page.chibi.tabs.catalog") },
            {
                value: "scene" as const,
                label: t("page.chibi.tabs.scene"),
                badge:
                    stageState.instances.length > 0 ? (
                        <Badge value={stageState.instances.length} />
                    ) : undefined,
            },
            {
                value: "inspector" as const,
                label: t("page.chibi.tabs.inspector"),
            },
        ],
        [t, stageState.instances.length]
    );

    const initialCatalogCharacterId =
        initialParamsRef.current?.model === null ? initialParamsRef.current.character : null;

    return (
        <PageContainer wide>
            <PageHeader
                title={t("page.chibi.title")}
                description={
                    <span className="hidden sm:inline">{t("page.chibi.description")}</span>
                }
                className="mb-3 sm:mb-4"
            />

            {catalogError ? (
                <ErrorState
                    title={t("page.chibi.loadFailed")}
                    message={catalogError}
                    retryLabel={t("common.action.retry")}
                    onRetry={() => setCatalogAttempt((prev) => prev + 1)}
                />
            ) : !catalog ? (
                <LoadingState label={t("page.chibi.loadingCatalog")} />
            ) : (
                <div className="@container">
                    <div className="grid gap-3 @4xl:h-[clamp(38rem,calc(100svh-12.5rem),66rem)] @4xl:grid-cols-[minmax(0,1fr)_25rem] @6xl:grid-cols-[minmax(0,1fr)_27rem]">
                        <ChibiStage
                            hostRef={hostRef}
                            stageState={stageState}
                            isQuickExporting={isQuickExporting}
                            exportingInstanceId={exportingInstanceId}
                            onToggleGlobalPlay={handleToggleGlobalPlay}
                            onResetLayout={handleResetLayout}
                            onClearStage={handleClearStage}
                            onQuickExportPng={() => void handleQuickExportStagePng()}
                            onOpenExportStudio={() => setExportDialogOpen(true)}
                            onRetryErrorModel={handleRetryErrorModel}
                            onHitTestChibi={handleHitTestChibi}
                            onSelectChibi={handleSelectChibiOnly}
                            onEditChibi={handleSelectLayer}
                            onMoveLayer={handleMoveLayer}
                            onToggleVisible={handleToggleVisible}
                            onExportSinglePng={(id) => void handleExportSinglePng(id)}
                            onDuplicateChibi={handleDuplicate}
                            onRemoveChibi={handleRemove}
                            className="h-[min(58svh,34rem)] min-h-80 @4xl:h-full"
                        />

                        <Surface
                            as="aside"
                            tone="low"
                            radius="xl"
                            aria-label={t("page.chibi.title")}
                            className="flex flex-col overflow-hidden border border-outline-variant/70 @4xl:min-h-0 @4xl:h-full"
                        >
                            <Tabs
                                items={sideTabs}
                                value={activeTab}
                                onValueChange={setActiveTab}
                                aria-label={t("page.chibi.title")}
                                className="shrink-0"
                            />
                            <div
                                ref={sideScrollRef}
                                className="p-3 @4xl:min-h-0 @4xl:flex-1 @4xl:overflow-y-auto"
                            >
                                <div className={activeTab === "catalog" ? undefined : "hidden"}>
                                    <ChibiCatalogPanel
                                        catalog={catalog}
                                        assetSource={assetSource}
                                        hasSelectedChibi={Boolean(selectedInstance)}
                                        initialCharacterId={initialCatalogCharacterId}
                                        scrollContainerRef={sideScrollRef}
                                        onAddChibi={handleAddChibi}
                                        onReplaceSelected={handleReplaceSelected}
                                        onNotify={notify}
                                    />
                                </div>
                                {activeTab === "scene" && (
                                    <ChibiSceneList
                                        instances={stageState.instances}
                                        selectedInstanceId={stageState.selectedInstanceId}
                                        exportingInstanceId={exportingInstanceId}
                                        assetSource={assetSource}
                                        background={stageState.background}
                                        onBackgroundChange={handleBackgroundChange}
                                        onSelect={handleSelectLayer}
                                        onMoveLayer={handleMoveLayer}
                                        onToggleVisible={handleToggleVisible}
                                        onDuplicate={handleDuplicate}
                                        onRemove={handleRemove}
                                        onExportSinglePng={(id) => void handleExportSinglePng(id)}
                                    />
                                )}
                                {activeTab === "inspector" && (
                                    <ChibiInspector
                                        instance={selectedInstance}
                                        assetSource={assetSource}
                                        isExportingPng={Boolean(exportingInstanceId)}
                                        onExportSinglePng={(id) => void handleExportSinglePng(id)}
                                        onSelectAnimation={handleSelectAnimation}
                                        onUpdatePlayback={handleUpdatePlayback}
                                        onUpdateTransform={handleUpdateTransform}
                                        onResetTransform={handleResetTransform}
                                        onToggleVisible={handleToggleVisible}
                                        onToggleShadow={handleToggleShadow}
                                        onNotify={notify}
                                    />
                                )}
                            </div>
                        </Surface>
                    </div>

                    <p className="mt-2 px-1 type-label-s text-on-surface-variant">
                        {t("page.chibi.spineAttribution")}
                    </p>
                </div>
            )}

            <ChibiExportDialog
                isOpen={exportDialogOpen}
                onClose={() => setExportDialogOpen(false)}
                controller={controllerRef.current}
                instances={stageState.instances}
                selectedInstance={selectedInstance}
                onNotify={notify}
            />

            <Snackbar
                open={Boolean(snackbarMessage)}
                message={snackbarMessage}
                onClose={() => setSnackbarMessage(null)}
            />
        </PageContainer>
    );
}

export default function ChibiClient() {
    return (
        <MainLayout>
            <Suspense fallback={<LoadingState />}>
                <ChibiPageContent />
            </Suspense>
        </MainLayout>
    );
}
