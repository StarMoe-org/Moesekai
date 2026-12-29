"use client";

import { type ChangeEvent, type CSSProperties, useRef, useState } from "react";
import { Live2DBackgroundGrid } from "@/components/live2d/Live2DBackgroundGrid";
import {
    Button,
    Dialog,
    EmptyState,
    Icon,
    IconButton,
    LoadingIndicator,
    cn,
} from "@/components/md3";
import {
    mdArrowDownward,
    mdArrowUpward,
    mdClose,
    mdContentCopy,
    mdDelete,
    mdEmojiPeople,
    mdLandscape,
    mdLayers,
    mdPhotoCamera,
    mdUpload,
    mdVisibility,
    mdVisibilityOff,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { getAssetLine, getBackgroundImageUrl, getCharacterIconUrl } from "@/lib/assets";
import { formatChibiDisplayName } from "@/lib/chibi";
import { getCharacterName } from "@/lib/i18n";
import type {
    ChibiBackgroundConfig,
    ChibiBackgroundMode,
    ChibiStageInstance,
} from "@/types/chibi";

type BackgroundOptionKey = ChibiBackgroundMode | "customImage";

const BG_MODES: readonly { key: BackgroundOptionKey; labelKey: string }[] = [
    { key: "transparent", labelKey: "page.chibi.stage.backgrounds.transparent" },
    { key: "light", labelKey: "page.chibi.stage.backgrounds.light" },
    { key: "dark", labelKey: "page.chibi.stage.backgrounds.dark" },
    { key: "green", labelKey: "page.chibi.stage.backgrounds.green" },
    { key: "custom", labelKey: "page.chibi.stage.backgrounds.custom" },
    { key: "customImage", labelKey: "page.chibi.stage.backgrounds.customImage" },
    { key: "image", labelKey: "page.chibi.stage.backgrounds.image" },
];

const CHECKERBOARD_SWATCH_STYLE: CSSProperties = {
    backgroundColor: "var(--md-sys-color-surface-container-low)",
    backgroundImage:
        "linear-gradient(45deg, var(--md-sys-color-surface-container-highest) 25%, transparent 25%), " +
        "linear-gradient(-45deg, var(--md-sys-color-surface-container-highest) 25%, transparent 25%), " +
        "linear-gradient(45deg, transparent 75%, var(--md-sys-color-surface-container-highest) 75%), " +
        "linear-gradient(-45deg, transparent 75%, var(--md-sys-color-surface-container-highest) 75%)",
    backgroundSize: "10px 10px",
    backgroundPosition: "0 0, 0 5px, 5px -5px, -5px 0",
};

function getBackgroundSwatchStyle(background: ChibiBackgroundConfig): CSSProperties {
    switch (background.mode) {
        case "transparent":
            return CHECKERBOARD_SWATCH_STYLE;
        case "light":
            return { backgroundColor: "#f4f6f9" };
        case "dark":
            return { backgroundColor: "#1a1e26" };
        case "green":
            return { backgroundColor: "#00b140" };
        case "custom":
            return { backgroundColor: background.customColor };
        case "image":
            return CHECKERBOARD_SWATCH_STYLE;
    }
}

export interface ChibiSceneListProps {
    instances: readonly ChibiStageInstance[];
    selectedInstanceId: string | null;
    exportingInstanceId: string | null;
    assetSource: AssetSourceType;
    background: ChibiBackgroundConfig;
    onBackgroundChange: (config: ChibiBackgroundConfig) => void;
    onSelect: (instanceId: string) => void;
    onMoveLayer: (instanceId: string, direction: "up" | "down") => void;
    onToggleVisible: (instanceId: string, visible: boolean) => void;
    onDuplicate: (instanceId: string) => void;
    onRemove: (instanceId: string) => void;
    onExportSinglePng: (instanceId: string) => void;
}

export function ChibiSceneList({
    instances,
    selectedInstanceId,
    exportingInstanceId,
    assetSource,
    background,
    onBackgroundChange,
    onSelect,
    onMoveLayer,
    onToggleVisible,
    onDuplicate,
    onRemove,
    onExportSinglePng,
}: ChibiSceneListProps) {
    const { t } = useI18n();
    const [bgDialogOpen, setBgDialogOpen] = useState(false);
    const [customImageError, setCustomImageError] = useState<string | null>(null);
    const customImageInputRef = useRef<HTMLInputElement | null>(null);

    const bgAssetLine = getAssetLine(assetSource);
    const bgAssetSource = `${bgAssetLine}-jp` as AssetSourceType;

    const isAssetImage = background.mode === "image" && Boolean(background.imageName);
    const isCustomImage =
        background.mode === "image" && !background.imageName && Boolean(background.imageUrl);

    const isModeActive = (key: BackgroundOptionKey) => {
        if (key === "customImage") return isCustomImage;
        if (key === "image") return isAssetImage;
        return background.mode === key;
    };

    const handleModeClick = (key: BackgroundOptionKey) => {
        if (key === "customImage") {
            if (
                background.mode !== "image" &&
                background.customImageName &&
                background.imageUrl &&
                !background.imageName
            ) {
                onBackgroundChange({ ...background, mode: "image" });
            } else {
                customImageInputRef.current?.click();
            }
            return;
        }
        if (key === "image") {
            if (background.mode !== "image" && background.imageName && background.imageUrl) {
                onBackgroundChange({
                    ...background,
                    mode: "image",
                });
            } else {
                setBgDialogOpen(true);
            }
            return;
        }
        onBackgroundChange({
            ...background,
            mode: key,
        });
    };

    const handleSelectAssetBackground = (bgName: string | null) => {
        setCustomImageError(null);
        if (!bgName) {
            onBackgroundChange({
                ...background,
                mode: "transparent",
                imageName: null,
                customImageName: null,
                imageUrl: null,
            });
            setBgDialogOpen(false);
            return;
        }
        onBackgroundChange({
            ...background,
            mode: "image",
            imageName: bgName,
            customImageName: null,
            imageUrl: getBackgroundImageUrl(bgName, bgAssetSource),
        });
        setBgDialogOpen(false);
    };

    const handleClearAssetBackground = () => {
        setCustomImageError(null);
        onBackgroundChange({
            ...background,
            mode: "transparent",
            imageName: null,
            customImageName: null,
            imageUrl: null,
        });
    };

    const handleCustomImageFileChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            setCustomImageError(t("page.chibi.scene.customImageLoadFailed"));
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") {
                setCustomImageError(t("page.chibi.scene.customImageLoadFailed"));
                return;
            }
            setCustomImageError(null);
            onBackgroundChange({
                ...background,
                mode: "image",
                imageName: null,
                customImageName: file.name,
                imageUrl: reader.result,
            });
        };
        reader.onerror = () => {
            setCustomImageError(t("page.chibi.scene.customImageLoadFailed"));
        };
        reader.readAsDataURL(file);
    };

    // Display frontmost layer at top so "Bring forward" moves upward visually.
    const ordered = [...instances].map((item, index) => ({ item, index })).reverse();

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <h2 className="type-title-s text-on-surface">{t("page.chibi.scene.title")}</h2>
                <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 type-label-s text-on-surface-variant">
                    {t("page.chibi.scene.count", { count: instances.length })}
                </span>
            </div>

            {instances.length === 0 ? (
                <EmptyState
                    icon={mdLayers}
                    title={t("page.chibi.scene.empty")}
                    className="py-8"
                />
            ) : (
                <div className="space-y-2">
                    {ordered.map(({ item, index }) => {
                        const selected = item.instanceId === selectedInstanceId;
                        const isTop = index === instances.length - 1;
                        const isBottom = index === 0;
                        const charName = item.characterId
                            ? getCharacterName(t, item.characterId)
                            : null;
                        const displayName = formatChibiDisplayName(item.modelName, charName);

                        return (
                            <div
                                key={item.instanceId}
                                className={cn(
                                    "rounded-md3-md border p-2.5 transition-colors duration-150 ease-md3-standard",
                                    selected
                                        ? "border-primary bg-secondary-container/60"
                                        : "border-outline-variant/70 bg-surface-card"
                                )}
                            >
                                <div className="flex items-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => onSelect(item.instanceId)}
                                        className="state-layer focus-ring flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md3-sm p-1 text-left"
                                    >
                                        {item.characterId !== null ? (
                                            <img
                                                src={getCharacterIconUrl(item.characterId)}
                                                alt=""
                                                className={cn(
                                                    "size-9 shrink-0 rounded-full bg-surface-container-highest object-cover",
                                                    !item.visible && "opacity-45"
                                                )}
                                            />
                                        ) : (
                                            <span
                                                aria-hidden
                                                className={cn(
                                                    "flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-on-surface-variant",
                                                    !item.visible && "opacity-45"
                                                )}
                                            >
                                                <Icon path={mdEmojiPeople} size={20} />
                                            </span>
                                        )}
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <p className="truncate type-label-l text-on-surface">
                                                    {displayName}
                                                </p>
                                                {selected && (
                                                    <span className="shrink-0 rounded-full bg-primary-container px-2 py-0.5 type-label-s text-on-primary-container">
                                                        {t("page.chibi.scene.selectedBadge")}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="mt-0.5 flex items-center gap-1.5 type-label-s text-on-surface-variant">
                                                {item.status === "loading" ? (
                                                    <>
                                                        <LoadingIndicator size={16} />
                                                        <span className="truncate">
                                                            {t("page.chibi.stage.loadingModel")}
                                                        </span>
                                                    </>
                                                ) : item.status === "error" ? (
                                                    <span className="truncate text-error">
                                                        {t("page.chibi.stage.modelLoadError")}
                                                    </span>
                                                ) : (
                                                    <span className="truncate font-mono">
                                                        {item.animation || item.modelName}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </button>
                                </div>

                                <div className="mt-2 flex flex-wrap items-center justify-end gap-0.5 border-t border-outline-variant/50 pt-1.5">
                                    <IconButton
                                        icon={mdArrowUpward}
                                        size="xs"
                                        disabled={isTop}
                                        label={t("page.chibi.scene.moveUp")}
                                        onClick={() => onMoveLayer(item.instanceId, "up")}
                                    />
                                    <IconButton
                                        icon={mdArrowDownward}
                                        size="xs"
                                        disabled={isBottom}
                                        label={t("page.chibi.scene.moveDown")}
                                        onClick={() => onMoveLayer(item.instanceId, "down")}
                                    />
                                    <IconButton
                                        icon={item.visible ? mdVisibility : mdVisibilityOff}
                                        size="xs"
                                        selected={!item.visible}
                                        label={t(
                                            item.visible
                                                ? "page.chibi.scene.hide"
                                                : "page.chibi.scene.show"
                                        )}
                                        onClick={() =>
                                            onToggleVisible(item.instanceId, !item.visible)
                                        }
                                    />
                                    <IconButton
                                        icon={mdContentCopy}
                                        size="xs"
                                        label={t("page.chibi.scene.duplicate")}
                                        onClick={() => onDuplicate(item.instanceId)}
                                    />
                                    <IconButton
                                        icon={mdPhotoCamera}
                                        size="xs"
                                        variant="tonal"
                                        disabled={
                                            item.status !== "ready" ||
                                            exportingInstanceId === item.instanceId
                                        }
                                        label={t("page.chibi.scene.exportSinglePng")}
                                        onClick={() => onExportSinglePng(item.instanceId)}
                                    />
                                    <IconButton
                                        icon={mdDelete}
                                        size="xs"
                                        label={t("page.chibi.scene.remove")}
                                        onClick={() => onRemove(item.instanceId)}
                                    />
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Dedicated Stage Background layer pinned at the bottom of the layer stack */}
            <div className="rounded-md3-md border border-outline-variant/70 bg-surface-card p-2.5">
                <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                        <span
                            aria-hidden
                            className="flex size-8 shrink-0 items-center justify-center rounded-md3-sm bg-surface-container-high text-on-surface-variant"
                        >
                            <Icon path={mdLandscape} size={18} />
                        </span>
                        <span className="truncate type-label-l text-on-surface">
                            {t("page.chibi.scene.stageBackgroundLayer")}
                        </span>
                    </div>
                    {background.mode === "image" && background.imageUrl ? (
                        <img
                            src={background.imageUrl}
                            alt=""
                            className="h-6 w-10 shrink-0 rounded-md3-xs border border-outline-variant bg-surface-container-highest object-cover"
                        />
                    ) : (
                        <span
                            aria-hidden
                            style={getBackgroundSwatchStyle(background)}
                            className="size-6 shrink-0 rounded-md3-xs border border-outline-variant"
                        />
                    )}
                </div>

                <div
                    role="group"
                    aria-label={t("page.chibi.stage.backgroundLabel")}
                    className="mt-2.5 flex flex-wrap items-center gap-1.5"
                >
                    {BG_MODES.map((entry) => {
                        const active = isModeActive(entry.key);
                        return (
                            <button
                                key={entry.key}
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleModeClick(entry.key)}
                                className={cn(
                                    "state-layer focus-ring inline-flex min-h-8 cursor-pointer items-center rounded-md3-sm px-2.5 py-1 type-label-m transition-colors duration-150 ease-md3-standard",
                                    active
                                        ? "bg-primary-container text-on-primary-container"
                                        : "bg-surface-container-high text-on-surface-variant hover:text-on-surface"
                                )}
                            >
                                {t(entry.labelKey)}
                            </button>
                        );
                    })}
                </div>

                {background.mode === "custom" && (
                    <label className="mt-2.5 flex cursor-pointer items-center justify-between gap-2 rounded-md3-sm bg-surface-container px-2.5 py-1.5">
                        <span className="type-label-m text-on-surface-variant">
                            {t("page.chibi.stage.customColorLabel")}
                        </span>
                        <span className="flex items-center gap-2">
                            <span className="font-mono type-label-s text-on-surface">
                                {background.customColor.toUpperCase()}
                            </span>
                            <span className="relative inline-flex size-6 overflow-hidden rounded-full border border-outline-variant">
                                <input
                                    type="color"
                                    value={background.customColor}
                                    aria-label={t("page.chibi.stage.customColorLabel")}
                                    onChange={(event) =>
                                        onBackgroundChange({
                                            ...background,
                                            mode: "custom",
                                            customColor: event.target.value,
                                        })
                                    }
                                    className="absolute -inset-2 h-10 w-10 cursor-pointer border-0 bg-transparent p-0"
                                />
                            </span>
                        </span>
                    </label>
                )}

                {background.mode === "image" && (
                    <div className="mt-2.5 rounded-md3-sm bg-surface-container p-2">
                        <div className="flex items-center gap-2">
                            {background.imageUrl ? (
                                <img
                                    src={background.imageUrl}
                                    alt={background.imageName ?? background.customImageName ?? ""}
                                    className="h-11 w-18 shrink-0 rounded-md3-xs border border-outline-variant/70 bg-surface-container-highest object-cover"
                                />
                            ) : (
                                <span
                                    aria-hidden
                                    className="flex h-11 w-18 shrink-0 items-center justify-center rounded-md3-xs bg-surface-container-high text-on-surface-variant"
                                >
                                    <Icon path={mdLandscape} size={20} />
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <p
                                    className="truncate font-mono type-label-m text-on-surface"
                                    title={background.imageName ?? background.customImageName ?? undefined}
                                >
                                    {background.imageName ??
                                        background.customImageName ??
                                        t("page.chibi.scene.chooseAssetBackground")}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                    <Button
                                        variant="tonal"
                                        size="xs"
                                        onClick={() => setBgDialogOpen(true)}
                                    >
                                        {t("page.chibi.scene.chooseAssetBackground")}
                                    </Button>
                                    <Button
                                        variant="tonal"
                                        size="xs"
                                        icon={mdUpload}
                                        onClick={() => customImageInputRef.current?.click()}
                                    >
                                        {t(
                                            background.customImageName
                                                ? "page.chibi.scene.replaceCustomImage"
                                                : "page.chibi.scene.uploadCustomImage"
                                        )}
                                    </Button>
                                    {(background.imageName || background.customImageName || background.imageUrl) && (
                                        <IconButton
                                            icon={mdClose}
                                            size="xs"
                                            label={t("page.chibi.scene.clearAssetBackground")}
                                            onClick={handleClearAssetBackground}
                                        />
                                    )}
                                </div>
                            </div>
                        </div>
                        {customImageError && (
                            <p role="alert" className="mt-1.5 type-label-s text-error">
                                {customImageError}
                            </p>
                        )}
                    </div>
                )}

                <input
                    ref={customImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    aria-label={t("page.chibi.scene.uploadCustomImage")}
                    onChange={handleCustomImageFileChange}
                />
            </div>

            <Dialog
                isOpen={bgDialogOpen}
                onClose={() => setBgDialogOpen(false)}
                title={t("page.chibi.scene.assetBackgroundDialogTitle")}
                size="lg"
                fullscreenOnMobile
            >
                <Live2DBackgroundGrid
                    region="jp"
                    line={bgAssetLine}
                    current={background.mode === "image" ? (background.imageName ?? null) : null}
                    onSelect={handleSelectAssetBackground}
                />
            </Dialog>
        </div>
    );
}
