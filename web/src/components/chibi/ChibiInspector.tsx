"use client";

import { useMemo, useState } from "react";
import {
    Button,
    Chip,
    Divider,
    EmptyState,
    Icon,
    Slider,
    Switch,
    TextField,
    cn,
} from "@/components/md3";
import {
    mdDescription,
    mdEmojiPeople,
    mdImage,
    mdPause,
    mdPhotoCamera,
    mdPlayArrowFill,
    mdRestartAlt,
    mdSearch,
    mdTune,
} from "@/components/md3/icons";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterIconUrl } from "@/lib/assets";
import {
    categorizeChibiAnimation,
    downloadRawAtlasPng,
    downloadRawAtlasText,
    formatChibiDisplayName,
} from "@/lib/chibi";
import { getCharacterName } from "@/lib/i18n";
import type { ChibiStageInstance } from "@/types/chibi";

type AnimFilterCategory = "all" | "pose" | "walk" | "emotion";

export interface ChibiInspectorProps {
    instance: ChibiStageInstance | null;
    assetSource: AssetSourceType;
    isExportingPng: boolean;
    onExportSinglePng: (instanceId: string) => void;
    onSelectAnimation: (instanceId: string, animation: string) => void;
    onUpdatePlayback: (
        instanceId: string,
        patch: { playing?: boolean; loop?: boolean; speed?: number }
    ) => void;
    onUpdateTransform: (
        instanceId: string,
        patch: { x?: number; y?: number; scale?: number; rotation?: number; flipX?: boolean }
    ) => void;
    onResetTransform: (instanceId: string) => void;
    onToggleVisible: (instanceId: string, visible: boolean) => void;
    onToggleShadow: (instanceId: string, shadow: boolean) => void;
    onNotify: (message: string) => void;
}

export function ChibiInspector({
    instance,
    assetSource,
    isExportingPng,
    onExportSinglePng,
    onSelectAnimation,
    onUpdatePlayback,
    onUpdateTransform,
    onResetTransform,
    onToggleVisible,
    onToggleShadow,
    onNotify,
}: ChibiInspectorProps) {
    const { t } = useI18n();
    const [animSearch, setAnimSearch] = useState("");
    const [animCategory, setAnimCategory] = useState<AnimFilterCategory>("all");
    const [busyAtlas, setBusyAtlas] = useState<"png" | "txt" | null>(null);

    const filteredAnimations = useMemo(() => {
        if (!instance) return [];
        const q = animSearch.trim().toLowerCase();
        return instance.animations.filter((anim) => {
            if (animCategory !== "all") {
                const cat = categorizeChibiAnimation(anim);
                if (cat !== animCategory) return false;
            }
            if (q && !anim.toLowerCase().includes(q)) {
                return false;
            }
            return true;
        });
    }, [instance, animSearch, animCategory]);

    if (!instance) {
        return (
            <EmptyState
                icon={mdTune}
                title={t("page.chibi.inspector.noSelectionTitle")}
                description={t("page.chibi.inspector.noSelectionDescription")}
                className="py-12"
            />
        );
    }

    const charName = instance.characterId ? getCharacterName(t, instance.characterId) : null;
    const displayName = formatChibiDisplayName(instance.modelName, charName);
    const isReady = instance.status === "ready";

    const handleDownloadAtlasPng = async () => {
        if (busyAtlas) return;
        setBusyAtlas("png");
        try {
            await downloadRawAtlasPng(instance.modelName, instance.sourceRegion, assetSource);
            onNotify(t("page.chibi.export.exportSuccess"));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onNotify(t("page.chibi.export.exportFailed", { message }));
        } finally {
            setBusyAtlas(null);
        }
    };

    const handleDownloadAtlasTxt = async () => {
        if (busyAtlas) return;
        setBusyAtlas("txt");
        try {
            await downloadRawAtlasText(instance.modelName, instance.sourceRegion, assetSource);
            onNotify(t("page.chibi.export.exportSuccess"));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onNotify(t("page.chibi.export.exportFailed", { message }));
        } finally {
            setBusyAtlas(null);
        }
    };

    const categories: readonly { value: AnimFilterCategory; labelKey: string }[] = [
        { value: "all", labelKey: "page.chibi.inspector.animationCategories.all" },
        { value: "pose", labelKey: "page.chibi.inspector.animationCategories.pose" },
        { value: "walk", labelKey: "page.chibi.inspector.animationCategories.walk" },
        { value: "emotion", labelKey: "page.chibi.inspector.animationCategories.emotion" },
    ];

    return (
        <div className="flex flex-col gap-4">
            {/* Selected model summary */}
            <div className="flex items-center gap-3 rounded-md3-md border border-outline-variant/70 bg-surface-card p-3">
                {instance.characterId !== null ? (
                    <img
                        src={getCharacterIconUrl(instance.characterId)}
                        alt=""
                        className="size-11 shrink-0 rounded-full bg-surface-container-highest object-cover"
                    />
                ) : (
                    <span
                        aria-hidden
                        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary-container text-on-secondary-container"
                    >
                        <Icon path={mdEmojiPeople} size={22} />
                    </span>
                )}
                <div className="min-w-0 flex-1">
                    <p className="truncate type-title-s text-on-surface">{displayName}</p>
                    <p className="truncate font-mono type-label-s text-on-surface-variant">
                        {instance.modelName}
                    </p>
                </div>
            </div>

            {/* Quick Export & Raw Assets */}
            <section className="space-y-2.5">
                <h3 className="type-title-s text-on-surface">
                    {t("page.chibi.inspector.quickExportTitle")}
                </h3>
                <div className="flex flex-col gap-2">
                    <Button
                        variant="filled"
                        size="s"
                        icon={mdPhotoCamera}
                        fullWidth
                        disabled={!isReady || isExportingPng}
                        onClick={() => onExportSinglePng(instance.instanceId)}
                    >
                        {t("page.chibi.inspector.exportSinglePng")}
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            variant="tonal"
                            size="xs"
                            icon={mdImage}
                            disabled={Boolean(busyAtlas)}
                            onClick={() => void handleDownloadAtlasPng()}
                        >
                            {t("page.chibi.inspector.downloadAtlasPng")}
                        </Button>
                        <Button
                            variant="outlined"
                            size="xs"
                            icon={mdDescription}
                            disabled={Boolean(busyAtlas)}
                            onClick={() => void handleDownloadAtlasTxt()}
                        >
                            {t("page.chibi.inspector.downloadAtlasTxt")}
                        </Button>
                    </div>
                </div>
            </section>

            <Divider />

            {/* Animation Selector & Playback */}
            <section className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="type-title-s text-on-surface">
                        {t("page.chibi.inspector.animationTitle")}
                    </h3>
                    <div className="flex items-center gap-2 type-label-s text-on-surface-variant">
                        <span>
                            {t("page.chibi.inspector.animationCount", {
                                count: filteredAnimations.length,
                            })}
                        </span>
                        {instance.animationDuration > 0 && (
                            <span className="font-mono">
                                {t("page.chibi.inspector.duration", {
                                    seconds: instance.animationDuration.toFixed(2),
                                })}
                            </span>
                        )}
                    </div>
                </div>

                {/* Playback controls */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                        variant="tonal"
                        size="xs"
                        icon={instance.playing ? mdPause : mdPlayArrowFill}
                        disabled={!isReady}
                        onClick={() =>
                            onUpdatePlayback(instance.instanceId, {
                                playing: !instance.playing,
                            })
                        }
                    >
                        {t(
                            instance.playing
                                ? "page.chibi.inspector.pause"
                                : "page.chibi.inspector.play"
                        )}
                    </Button>
                    <Switch
                        checked={instance.loop}
                        disabled={!isReady}
                        onCheckedChange={(loop) =>
                            onUpdatePlayback(instance.instanceId, { loop })
                        }
                        label={t("page.chibi.inspector.loop")}
                    />
                </div>

                {/* Speed slider */}
                <div className="space-y-0.5">
                    <div className="flex items-center justify-between type-label-m text-on-surface-variant">
                        <span>{t("page.chibi.inspector.speed")}</span>
                        <span className="font-mono text-on-surface">
                            {instance.speed.toFixed(2)}x
                        </span>
                    </div>
                    <Slider
                        min={0.25}
                        max={2}
                        step={0.05}
                        value={instance.speed}
                        disabled={!isReady}
                        aria-label={t("page.chibi.inspector.speed")}
                        formatValue={(v) => `${v.toFixed(2)}x`}
                        onValueChange={(speed) =>
                            onUpdatePlayback(instance.instanceId, { speed })
                        }
                    />
                </div>

                {/* Animation search + category filter */}
                <TextField
                    value={animSearch}
                    onValueChange={setAnimSearch}
                    icon={mdSearch}
                    placeholder={t("page.chibi.inspector.animationSearchPlaceholder")}
                    clearable
                    disabled={!isReady}
                />

                <div className="flex flex-wrap gap-1.5">
                    {categories.map((cat) => (
                        <Chip
                            key={cat.value}
                            variant="filter"
                            showCheckmark={false}
                            selected={animCategory === cat.value}
                            disabled={!isReady}
                            onClick={() => setAnimCategory(cat.value)}
                        >
                            {t(cat.labelKey)}
                        </Chip>
                    ))}
                </div>

                {/* Animation list */}
                <div className="max-h-56 overflow-y-auto rounded-md3-md border border-outline-variant/70 bg-surface-card p-1">
                    {filteredAnimations.length === 0 ? (
                        <p className="px-3 py-6 text-center type-body-s text-on-surface-variant">
                            {t("page.chibi.inspector.noAnimations")}
                        </p>
                    ) : (
                        <div className="space-y-0.5">
                            {filteredAnimations.map((anim) => {
                                const active = instance.animation === anim;
                                return (
                                    <button
                                        key={anim}
                                        type="button"
                                        onClick={() => onSelectAnimation(instance.instanceId, anim)}
                                        className={cn(
                                            "state-layer focus-ring flex w-full cursor-pointer items-center justify-between gap-2 rounded-md3-sm px-2.5 py-2 text-left font-mono type-label-m transition-colors duration-150 ease-md3-standard",
                                            active
                                                ? "bg-primary-container text-on-primary-container"
                                                : "text-on-surface hover:bg-surface-container-high"
                                        )}
                                    >
                                        <span className="truncate">{anim}</span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </section>

            <Divider />

            {/* Transform & Display */}
            <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="type-title-s text-on-surface">
                        {t("page.chibi.inspector.transformTitle")}
                    </h3>
                    <Button
                        variant="text"
                        size="xs"
                        icon={mdRestartAlt}
                        disabled={!isReady}
                        onClick={() => onResetTransform(instance.instanceId)}
                    >
                        {t("page.chibi.inspector.resetTransform")}
                    </Button>
                </div>

                {/* Scale */}
                <div className="space-y-0.5">
                    <div className="flex items-center justify-between type-label-m text-on-surface-variant">
                        <span>{t("page.chibi.inspector.scale")}</span>
                        <span className="font-mono text-on-surface">
                            {instance.scale.toFixed(2)}x
                        </span>
                    </div>
                    <Slider
                        min={0.1}
                        max={3}
                        step={0.05}
                        value={instance.scale}
                        disabled={!isReady}
                        aria-label={t("page.chibi.inspector.scale")}
                        formatValue={(v) => `${v.toFixed(2)}x`}
                        onValueChange={(scale) =>
                            onUpdateTransform(instance.instanceId, { scale })
                        }
                    />
                </div>

                {/* Rotation */}
                <div className="space-y-0.5">
                    <div className="flex items-center justify-between type-label-m text-on-surface-variant">
                        <span>{t("page.chibi.inspector.rotation")}</span>
                        <span className="font-mono text-on-surface">
                            {Math.round(instance.rotation)}&deg;
                        </span>
                    </div>
                    <Slider
                        min={-180}
                        max={180}
                        step={1}
                        value={instance.rotation}
                        disabled={!isReady}
                        aria-label={t("page.chibi.inspector.rotation")}
                        formatValue={(v) => `${Math.round(v)}\u00b0`}
                        onValueChange={(rotation) =>
                            onUpdateTransform(instance.instanceId, { rotation })
                        }
                    />
                </div>

                {/* Position X & Y */}
                <div className="grid grid-cols-2 gap-2">
                    <TextField
                        type="number"
                        variant="filled"
                        label={t("page.chibi.inspector.posX")}
                        value={String(Math.round(instance.x))}
                        disabled={!isReady}
                        onValueChange={(val) => {
                            const num = Number(val);
                            if (Number.isFinite(num)) {
                                onUpdateTransform(instance.instanceId, { x: num });
                            }
                        }}
                    />
                    <TextField
                        type="number"
                        variant="filled"
                        label={t("page.chibi.inspector.posY")}
                        value={String(Math.round(instance.y))}
                        disabled={!isReady}
                        onValueChange={(val) => {
                            const num = Number(val);
                            if (Number.isFinite(num)) {
                                onUpdateTransform(instance.instanceId, { y: num });
                            }
                        }}
                    />
                </div>

                {/* Visibility / Flip / Shadow switches */}
                <div className="space-y-2.5 pt-1">
                    <Switch
                        checked={instance.visible}
                        onCheckedChange={(visible) =>
                            onToggleVisible(instance.instanceId, visible)
                        }
                        label={t("page.chibi.inspector.visible")}
                    />
                    <Switch
                        checked={instance.flipX}
                        disabled={!isReady}
                        onCheckedChange={(flipX) =>
                            onUpdateTransform(instance.instanceId, { flipX })
                        }
                        label={t("page.chibi.inspector.flipX")}
                    />
                    <Switch
                        checked={instance.shadow}
                        disabled={!isReady}
                        onCheckedChange={(shadow) =>
                            onToggleShadow(instance.instanceId, shadow)
                        }
                        label={t("page.chibi.inspector.shadow")}
                    />
                </div>
            </section>
        </div>
    );
}
