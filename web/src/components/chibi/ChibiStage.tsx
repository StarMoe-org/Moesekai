"use client";

import {
    type CSSProperties,
    type MouseEvent as ReactMouseEvent,
    type RefObject,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";
import { Button, EmptyState, Icon, IconButton, LoadingIndicator, cn } from "@/components/md3";
import {
    mdArrowDownward,
    mdArrowUpward,
    mdContentCopy,
    mdDelete,
    mdDownload,
    mdEmojiPeople,
    mdFitScreen,
    mdPause,
    mdPhotoCamera,
    mdPlayArrowFill,
    mdTune,
    mdVisibility,
    mdVisibilityOff,
    mdWarning,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import { formatChibiDisplayName } from "@/lib/chibi";
import { getCharacterName } from "@/lib/i18n";
import type { ChibiStageState } from "@/types/chibi";

const CHECKERBOARD_STYLE: CSSProperties = {
    backgroundColor: "var(--md-sys-color-surface-container-low)",
    backgroundImage:
        "linear-gradient(45deg, var(--md-sys-color-surface-container-high) 25%, transparent 25%), " +
        "linear-gradient(-45deg, var(--md-sys-color-surface-container-high) 25%, transparent 25%), " +
        "linear-gradient(45deg, transparent 75%, var(--md-sys-color-surface-container-high) 75%), " +
        "linear-gradient(-45deg, transparent 75%, var(--md-sys-color-surface-container-high) 75%)",
    backgroundSize: "24px 24px",
    backgroundPosition: "0 0, 0 12px, 12px -12px, -12px 0",
};

interface StageContextMenuState {
    instanceId: string;
    x: number;
    y: number;
}

export interface ChibiStageProps {
    hostRef: RefObject<HTMLDivElement | null>;
    stageState: ChibiStageState;
    isQuickExporting: boolean;
    exportingInstanceId: string | null;
    onToggleGlobalPlay: () => void;
    onResetLayout: () => void;
    onClearStage: () => void;
    onQuickExportPng: () => void;
    onOpenExportStudio: () => void;
    onRetryErrorModel: (instanceId: string) => void;
    onHitTestChibi: (clientX: number, clientY: number) => string | null;
    onSelectChibi: (instanceId: string) => void;
    onEditChibi: (instanceId: string) => void;
    onMoveLayer: (instanceId: string, direction: "up" | "down") => void;
    onToggleVisible: (instanceId: string, visible: boolean) => void;
    onExportSinglePng: (instanceId: string) => void;
    onDuplicateChibi: (instanceId: string) => void;
    onRemoveChibi: (instanceId: string) => void;
    className?: string;
}

export function ChibiStage({
    hostRef,
    stageState,
    isQuickExporting,
    exportingInstanceId,
    onToggleGlobalPlay,
    onResetLayout,
    onClearStage,
    onQuickExportPng,
    onOpenExportStudio,
    onRetryErrorModel,
    onHitTestChibi,
    onSelectChibi,
    onEditChibi,
    onMoveLayer,
    onToggleVisible,
    onExportSinglePng,
    onDuplicateChibi,
    onRemoveChibi,
    className,
}: ChibiStageProps) {
    const { t } = useI18n();
    const { instances, selectedInstanceId, globalPlaying, background, webglSupported } = stageState;

    const [contextMenu, setContextMenu] = useState<StageContextMenuState | null>(null);
    const [menuPos, setMenuPos] = useState<{ left: number; top: number } | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);

    const hasInstances = instances.length > 0;
    const isLoadingAny = instances.some((inst) => inst.status === "loading");
    const selectedInstance = instances.find((inst) => inst.instanceId === selectedInstanceId) ?? null;
    const errorInstance =
        (selectedInstance?.status === "error" ? selectedInstance : null) ??
        instances.find((inst) => inst.status === "error") ??
        null;

    const contextTargetIndex = contextMenu
        ? instances.findIndex((inst) => inst.instanceId === contextMenu.instanceId)
        : -1;
    const contextTarget = contextTargetIndex >= 0 ? instances[contextTargetIndex] : null;
    const contextIsTop = contextTargetIndex === instances.length - 1;
    const contextIsBottom = contextTargetIndex === 0;

    const closeContextMenu = useCallback(() => {
        setContextMenu(null);
        setMenuPos(null);
    }, []);

    const handleStageContextMenu = useCallback(
        (event: ReactMouseEvent<HTMLDivElement>) => {
            const hitId = onHitTestChibi(event.clientX, event.clientY);
            if (!hitId) {
                closeContextMenu();
                return;
            }
            event.preventDefault();
            onSelectChibi(hitId);
            setContextMenu({ instanceId: hitId, x: event.clientX, y: event.clientY });
        },
        [closeContextMenu, onHitTestChibi, onSelectChibi]
    );

    const handleStageDoubleClick = useCallback(
        (event: ReactMouseEvent<HTMLDivElement>) => {
            const hitId = onHitTestChibi(event.clientX, event.clientY);
            if (!hitId) return;
            closeContextMenu();
            onEditChibi(hitId);
        },
        [closeContextMenu, onEditChibi, onHitTestChibi]
    );

    // Clamp menu position inside viewport once rendered
    useLayoutEffect(() => {
        if (!contextMenu || !contextTarget) return;
        const margin = 8;
        const el = menuRef.current;
        const width = el?.offsetWidth || 224;
        const height = el?.offsetHeight || 340;
        const left = Math.max(margin, Math.min(contextMenu.x, window.innerWidth - width - margin));
        const top = Math.max(margin, Math.min(contextMenu.y, window.innerHeight - height - margin));
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMenuPos({ left, top });
    }, [contextMenu, contextTarget]);

    // Dismiss context menu on outside pointerdown, Escape, scroll, or resize
    useEffect(() => {
        if (!contextMenu || !contextTarget) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (target && menuRef.current?.contains(target)) return;
            closeContextMenu();
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                closeContextMenu();
            }
        };
        const handleViewportChange = () => {
            closeContextMenu();
        };

        document.addEventListener("pointerdown", handlePointerDown, true);
        document.addEventListener("keydown", handleKeyDown);
        window.addEventListener("scroll", handleViewportChange, true);
        window.addEventListener("resize", handleViewportChange);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown, true);
            document.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("scroll", handleViewportChange, true);
            window.removeEventListener("resize", handleViewportChange);
        };
    }, [closeContextMenu, contextMenu, contextTarget]);

    const contextCharName =
        contextTarget && contextTarget.characterId !== null
            ? getCharacterName(t, contextTarget.characterId)
            : null;
    const contextDisplayName = contextTarget
        ? formatChibiDisplayName(contextTarget.modelName, contextCharName)
        : "";

    return (
        <div
            role="region"
            aria-label={t("page.chibi.title")}
            style={background.mode === "transparent" ? CHECKERBOARD_STYLE : undefined}
            className={cn(
                "@container relative w-full overflow-hidden rounded-md3-xl border border-outline-variant/70 bg-surface-container-low",
                className
            )}
        >
            {/* PixiJS canvas host */}
            <div
                ref={hostRef}
                onContextMenu={handleStageContextMenu}
                onDoubleClick={handleStageDoubleClick}
                className="absolute inset-0"
            />

            {/* WebGL unavailable fallback */}
            {!webglSupported && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface-container-low p-6">
                    <EmptyState
                        icon={mdWarning}
                        title={t("page.chibi.webglUnavailableTitle")}
                        description={t("page.chibi.webglUnavailableMessage")}
                        className="py-8"
                    />
                </div>
            )}

            {/* Empty stage state */}
            {webglSupported && !hasInstances && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
                    <div className="flex max-w-sm flex-col items-center gap-2 rounded-md3-xl bg-surface-container-high/90 px-6 py-5 text-center text-on-surface shadow-elev-1">
                        <span className="flex size-12 items-center justify-center rounded-md3-lg bg-secondary-container text-on-secondary-container">
                            <Icon path={mdEmojiPeople} size={26} />
                        </span>
                        <p className="type-title-m">{t("page.chibi.stage.emptyTitle")}</p>
                        <p className="type-body-s text-on-surface-variant">
                            {t("page.chibi.stage.emptyDescription")}
                        </p>
                    </div>
                </div>
            )}

            {/* Loading indicator overlay */}
            {webglSupported && isLoadingAny && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
                    <div className="flex items-center gap-3 rounded-md3-lg bg-surface-container-high px-4 py-3 text-on-surface shadow-elev-2">
                        <LoadingIndicator size={36} aria-label={t("page.chibi.stage.loadingModel")} />
                        <span className="type-label-l">{t("page.chibi.stage.loadingModel")}</span>
                    </div>
                </div>
            )}

            {/* Model error overlay */}
            {webglSupported && !isLoadingAny && errorInstance && (
                <div className="pointer-events-none absolute inset-x-4 bottom-20 z-20 flex justify-center">
                    <div
                        role="alert"
                        className="pointer-events-auto flex max-w-md flex-wrap items-center gap-3 rounded-md3-lg bg-error-container px-4 py-3 text-on-error-container shadow-elev-2"
                    >
                        <div className="min-w-0 flex-1">
                            <p className="type-title-s">{t("page.chibi.stage.modelLoadError")}</p>
                            {errorInstance.errorMessage && (
                                <p className="truncate font-mono type-label-s opacity-85">
                                    {errorInstance.errorMessage}
                                </p>
                            )}
                        </div>
                        <Button
                            variant="tonal"
                            color="error"
                            size="xs"
                            onClick={() => onRetryErrorModel(errorInstance.instanceId)}
                        >
                            {t("common.action.retry")}
                        </Button>
                    </div>
                </div>
            )}

            {/* Floating bottom toolbar */}
            {webglSupported && (
                <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3">
                    <div
                        role="toolbar"
                        aria-label={t("page.chibi.title")}
                        className="glass pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 rounded-full p-1"
                    >
                        <IconButton
                            icon={globalPlaying ? mdPause : mdPlayArrowFill}
                            size="s"
                            disabled={!hasInstances}
                            label={t(
                                globalPlaying
                                    ? "page.chibi.stage.pauseAll"
                                    : "page.chibi.stage.playAll"
                            )}
                            onClick={onToggleGlobalPlay}
                        />
                        <IconButton
                            icon={mdFitScreen}
                            size="s"
                            disabled={!hasInstances}
                            label={t("page.chibi.stage.resetLayout")}
                            onClick={onResetLayout}
                        />
                        <Button
                            variant="text"
                            color="error"
                            size="xs"
                            icon={mdDelete}
                            disabled={!hasInstances}
                            title={t("page.chibi.stage.clearStage")}
                            onClick={onClearStage}
                        >
                            {t("page.chibi.stage.clearStage")}
                        </Button>
                        <span aria-hidden className="mx-0.5 h-5 w-px bg-outline-variant" />
                        <Button
                            variant="tonal"
                            size="xs"
                            icon={mdPhotoCamera}
                            disabled={!hasInstances || isQuickExporting}
                            onClick={onQuickExportPng}
                        >
                            {t("page.chibi.stage.quickExportPng")}
                        </Button>
                        <Button
                            variant="filled"
                            size="xs"
                            icon={mdDownload}
                            disabled={!hasInstances}
                            onClick={onOpenExportStudio}
                        >
                            {t("page.chibi.stage.openExportStudio")}
                        </Button>
                    </div>
                </div>
            )}

            {/* Right-click context menu for a specific chibi on stage */}
            {contextMenu &&
                contextTarget &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="menu"
                        aria-label={contextDisplayName}
                        onContextMenu={(event) => event.preventDefault()}
                        style={{
                            left: menuPos?.left ?? contextMenu.x,
                            top: menuPos?.top ?? contextMenu.y,
                        }}
                        className="md3-menu-enter fixed z-[300] min-w-[210px] max-w-[260px] overflow-hidden rounded-md3-lg border border-outline-variant/60 bg-surface-container py-1.5 text-on-surface shadow-elev-2"
                    >
                        <div className="flex items-center gap-2 border-b border-outline-variant/60 px-3 pb-2 pt-1">
                            {contextTarget.characterId !== null ? (
                                <img
                                    src={getCharacterIconUrl(contextTarget.characterId)}
                                    alt=""
                                    className="size-6 shrink-0 rounded-full bg-surface-container-highest object-cover"
                                />
                            ) : (
                                <span
                                    aria-hidden
                                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant"
                                >
                                    <Icon path={mdEmojiPeople} size={16} />
                                </span>
                            )}
                            <p className="min-w-0 flex-1 truncate type-label-m text-on-surface-variant">
                                {contextDisplayName}
                            </p>
                        </div>

                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                onEditChibi(contextTarget.instanceId);
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface"
                        >
                            <Icon path={mdTune} size={20} className="text-on-surface-variant" />
                            <span className="truncate">{t("page.chibi.contextMenu.editModel")}</span>
                        </button>

                        <div role="separator" className="my-1 h-px bg-outline-variant/70" />

                        <button
                            type="button"
                            role="menuitem"
                            disabled={contextIsTop}
                            onClick={() => {
                                onMoveLayer(contextTarget.instanceId, "up");
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface disabled:pointer-events-none disabled:opacity-38"
                        >
                            <Icon path={mdArrowUpward} size={20} className="text-on-surface-variant" />
                            <span className="truncate">{t("page.chibi.scene.moveUp")}</span>
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            disabled={contextIsBottom}
                            onClick={() => {
                                onMoveLayer(contextTarget.instanceId, "down");
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface disabled:pointer-events-none disabled:opacity-38"
                        >
                            <Icon path={mdArrowDownward} size={20} className="text-on-surface-variant" />
                            <span className="truncate">{t("page.chibi.scene.moveDown")}</span>
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                onToggleVisible(contextTarget.instanceId, !contextTarget.visible);
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface"
                        >
                            <Icon
                                path={contextTarget.visible ? mdVisibilityOff : mdVisibility}
                                size={20}
                                className="text-on-surface-variant"
                            />
                            <span className="truncate">
                                {t(
                                    contextTarget.visible
                                        ? "page.chibi.scene.hide"
                                        : "page.chibi.scene.show"
                                )}
                            </span>
                        </button>

                        <div role="separator" className="my-1 h-px bg-outline-variant/70" />

                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                onDuplicateChibi(contextTarget.instanceId);
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface"
                        >
                            <Icon path={mdContentCopy} size={20} className="text-on-surface-variant" />
                            <span className="truncate">{t("page.chibi.scene.duplicate")}</span>
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            disabled={
                                contextTarget.status !== "ready" ||
                                exportingInstanceId === contextTarget.instanceId
                            }
                            onClick={() => {
                                onExportSinglePng(contextTarget.instanceId);
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-on-surface disabled:pointer-events-none disabled:opacity-38"
                        >
                            <Icon path={mdPhotoCamera} size={20} className="text-on-surface-variant" />
                            <span className="truncate">{t("page.chibi.scene.exportSinglePng")}</span>
                        </button>

                        <div role="separator" className="my-1 h-px bg-outline-variant/70" />

                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                onRemoveChibi(contextTarget.instanceId);
                                closeContextMenu();
                            }}
                            className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center gap-3 px-3 text-left type-label-l text-error"
                        >
                            <Icon path={mdDelete} size={20} className="text-error" />
                            <span className="truncate">{t("page.chibi.contextMenu.deleteModel")}</span>
                        </button>
                    </div>,
                    document.body
                )}
        </div>
    );
}
