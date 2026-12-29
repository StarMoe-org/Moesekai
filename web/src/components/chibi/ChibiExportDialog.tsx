"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    Banner,
    Button,
    Dialog,
    LinearProgress,
    SegmentedButton,
    Switch,
    Tabs,
    TextField,
} from "@/components/md3";
import { mdDownload, mdMovie, mdPhotoCamera } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import {
    canEncodeWebpCanvas,
    downloadBlob,
    formatExportTimestamp,
    getExportExtension,
    getSupportedWebmMimeType,
    type ChibiStageController,
} from "@/lib/chibi";
import type {
    ChibiAnimationExportFormat,
    ChibiExportProgress,
    ChibiStageInstance,
} from "@/types/chibi";

type ExportTab = "png" | "animation";
type ExportTarget = "stage" | "selected";

export interface ChibiExportDialogProps {
    isOpen: boolean;
    onClose: () => void;
    controller: ChibiStageController | null;
    instances: readonly ChibiStageInstance[];
    selectedInstance: ChibiStageInstance | null;
    onNotify: (message: string) => void;
}

export function ChibiExportDialog({
    isOpen,
    onClose,
    controller,
    instances,
    selectedInstance,
    onNotify,
}: ChibiExportDialogProps) {
    const { t } = useI18n();

    const [tab, setTab] = useState<ExportTab>("png");
    const [target, setTarget] = useState<ExportTarget>("stage");

    // PNG options
    const [pngResolution, setPngResolution] = useState<"1" | "2" | "3">("2");
    const [autoCrop, setAutoCrop] = useState(true);
    const [pngTransparent, setPngTransparent] = useState(true);
    const [pngIncludeShadow, setPngIncludeShadow] = useState(true);

    // Animation options
    const webmSupported = useMemo(() => Boolean(getSupportedWebmMimeType()), []);
    const webpSupported = useMemo(() => canEncodeWebpCanvas(), []);
    const [animFormat, setAnimFormat] = useState<ChibiAnimationExportFormat>(
        webmSupported ? "webm" : "gif"
    );
    const [fps, setFps] = useState<"15" | "24" | "30" | "60">("30");
    const [dimension, setDimension] = useState<"256" | "512" | "768" | "1024">("512");
    const [durationText, setDurationText] = useState("2.5");
    const [animTransparent, setAnimTransparent] = useState(true);
    const [animIncludeShadow, setAnimIncludeShadow] = useState(true);

    // Execution state
    const [exporting, setExporting] = useState(false);
    const [progress, setProgress] = useState<ChibiExportProgress | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    // Reset error and sync sensible default duration when dialog opens
    useEffect(() => {
        if (!isOpen) return;
        setErrorMessage(null);
        setProgress(null);
        if (selectedInstance && selectedInstance.animationDuration > 0) {
            setDurationText(selectedInstance.animationDuration.toFixed(2));
        }
    }, [isOpen, selectedInstance]);

    const hasAnyChibi = instances.some((inst) => inst.status === "ready");
    const hasSelectedReady = selectedInstance?.status === "ready";
    const effectiveTarget: ExportTarget =
        target === "selected" && !hasSelectedReady ? "stage" : target;

    const handleCancelOrClose = () => {
        if (exporting) {
            abortRef.current?.abort();
            return;
        }
        onClose();
    };

    const handleStartExport = async () => {
        if (!controller || exporting) return;
        if (!hasAnyChibi) {
            setErrorMessage(t("page.chibi.export.noChibisOnStage"));
            return;
        }
        if (target === "selected" && !hasSelectedReady) {
            setErrorMessage(t("page.chibi.export.noSelectedChibi"));
            return;
        }
        if (tab === "animation" && animFormat === "webm" && !webmSupported) {
            setErrorMessage(t("page.chibi.export.webmUnsupported"));
            return;
        }

        setExporting(true);
        setErrorMessage(null);
        const abortController = new AbortController();
        abortRef.current = abortController;

        try {
            const stamp = formatExportTimestamp();
            const prefix =
                effectiveTarget === "selected" && selectedInstance
                    ? selectedInstance.modelName
                    : "chibi_stage";

            if (tab === "png") {
                setProgress({ phase: "capturing", current: 0, total: 1, ratio: 0.4 });
                const blob = await controller.exportPng({
                    target: effectiveTarget,
                    instanceId:
                        effectiveTarget === "selected"
                            ? selectedInstance?.instanceId
                            : undefined,
                    resolution: Number(pngResolution) as 1 | 2 | 3,
                    autoCrop,
                    transparent: pngTransparent,
                    includeShadow: pngIncludeShadow,
                });
                if (!blob) {
                    throw new Error(t("page.chibi.export.noChibisOnStage"));
                }
                setProgress({ phase: "done", current: 1, total: 1, ratio: 1 });
                downloadBlob(blob, `${prefix}_${stamp}.png`);
                onNotify(t("page.chibi.export.exportSuccess"));
                onClose();
            } else {
                const parsedDuration = Number(durationText);
                const duration =
                    Number.isFinite(parsedDuration) && parsedDuration > 0
                        ? parsedDuration
                        : undefined;
                const blob = await controller.exportAnimation({
                    format: animFormat,
                    target: effectiveTarget,
                    instanceId:
                        effectiveTarget === "selected"
                            ? selectedInstance?.instanceId
                            : undefined,
                    fps: Number(fps),
                    duration,
                    dimension: Number(dimension),
                    transparent: animTransparent,
                    includeShadow: animIncludeShadow,
                    signal: abortController.signal,
                    onProgress: (next) => setProgress(next),
                });
                const ext = getExportExtension(animFormat);
                downloadBlob(blob, `${prefix}_${stamp}.${ext}`);
                onNotify(t("page.chibi.export.exportSuccess"));
                onClose();
            }
        } catch (error) {
            if (abortController.signal.aborted) {
                setProgress(null);
            } else {
                const message = error instanceof Error ? error.message : String(error);
                setErrorMessage(t("page.chibi.export.exportFailed", { message }));
            }
        } finally {
            abortRef.current = null;
            setExporting(false);
        }
    };

    const formatOptions: {
        value: ChibiAnimationExportFormat;
        label: string;
        disabled?: boolean;
    }[] = [
        {
            value: "webm",
            label: t("page.chibi.export.formats.webm"),
            disabled: !webmSupported,
        },
        { value: "gif", label: t("page.chibi.export.formats.gif") },
        {
            value: "webp",
            label: t("page.chibi.export.formats.webp"),
            disabled: !webpSupported,
        },
        { value: "png-zip", label: t("page.chibi.export.formats.pngZip") },
    ];

    const canStart =
        !exporting &&
        hasAnyChibi &&
        (target === "stage" || hasSelectedReady) &&
        !(tab === "animation" && animFormat === "webm" && !webmSupported);

    return (
        <Dialog
            isOpen={isOpen}
            onClose={handleCancelOrClose}
            title={t("page.chibi.export.title")}
            size="md"
            fullscreenOnMobile
            dismissible={!exporting}
            actions={
                <>
                    <Button variant="text" onClick={handleCancelOrClose}>
                        {t("page.chibi.export.cancelExport")}
                    </Button>
                    <Button
                        variant="filled"
                        icon={mdDownload}
                        disabled={!canStart}
                        onClick={() => void handleStartExport()}
                    >
                        {t("page.chibi.export.startExport")}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <Tabs
                    value={tab}
                    onValueChange={(next) => {
                        if (!exporting) setTab(next);
                    }}
                    items={[
                        {
                            value: "png" as const,
                            label: t("page.chibi.export.tabPng"),
                            icon: mdPhotoCamera,
                        },
                        {
                            value: "animation" as const,
                            label: t("page.chibi.export.tabAnimation"),
                            icon: mdMovie,
                        },
                    ]}
                />

                {!hasAnyChibi && (
                    <Banner tone="warning">{t("page.chibi.export.noChibisOnStage")}</Banner>
                )}

                {/* Target selector */}
                <div className="space-y-1.5">
                    <p className="type-label-m text-on-surface-variant">
                        {t("page.chibi.export.targetLabel")}
                    </p>
                    <SegmentedButton<ExportTarget>
                        value={target}
                        onValueChange={setTarget}
                        aria-label={t("page.chibi.export.targetLabel")}
                        options={[
                            { value: "stage", label: t("page.chibi.export.targets.stage") },
                            {
                                value: "selected",
                                label: t("page.chibi.export.targets.selected"),
                                disabled: !hasSelectedReady,
                            },
                        ]}
                    />
                    {!hasSelectedReady && hasAnyChibi && (
                        <p className="type-body-s text-on-surface-variant">
                            {t("page.chibi.export.noSelectedChibi")}
                        </p>
                    )}
                </div>

                {tab === "png" ? (
                    <div className="space-y-4">
                        <div className="space-y-1.5">
                            <p className="type-label-m text-on-surface-variant">
                                {t("page.chibi.export.scaleLabel")}
                            </p>
                            <SegmentedButton<"1" | "2" | "3">
                                value={pngResolution}
                                onValueChange={setPngResolution}
                                aria-label={t("page.chibi.export.scaleLabel")}
                                options={[
                                    { value: "1", label: "1x" },
                                    { value: "2", label: "2x" },
                                    { value: "3", label: "3x" },
                                ]}
                            />
                        </div>

                        <div className="space-y-2.5">
                            <Switch
                                checked={autoCrop}
                                onCheckedChange={setAutoCrop}
                                label={t("page.chibi.export.autoCrop")}
                            />
                            <Switch
                                checked={pngTransparent}
                                onCheckedChange={setPngTransparent}
                                label={t("page.chibi.export.transparentBg")}
                            />
                            <Switch
                                checked={pngIncludeShadow}
                                onCheckedChange={setPngIncludeShadow}
                                label={t("page.chibi.export.includeShadow")}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {!webmSupported && (
                            <Banner tone="warning">
                                {t("page.chibi.export.webmUnsupported")}
                            </Banner>
                        )}

                        <div className="space-y-1.5">
                            <p className="type-label-m text-on-surface-variant">
                                {t("page.chibi.export.formatLabel")}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                                {formatOptions.map((opt) => {
                                    const active = animFormat === opt.value;
                                    return (
                                        <Button
                                            key={opt.value}
                                            variant={active ? "tonal" : "outlined"}
                                            size="s"
                                            shape="square"
                                            selected={active}
                                            disabled={opt.disabled || exporting}
                                            onClick={() => setAnimFormat(opt.value)}
                                        >
                                            {opt.label}
                                        </Button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <p className="type-label-m text-on-surface-variant">
                                {t("page.chibi.export.fpsLabel")}
                            </p>
                            <SegmentedButton<"15" | "24" | "30" | "60">
                                value={fps}
                                onValueChange={setFps}
                                aria-label={t("page.chibi.export.fpsLabel")}
                                options={[
                                    { value: "15", label: "15" },
                                    { value: "24", label: "24" },
                                    { value: "30", label: "30" },
                                    { value: "60", label: "60" },
                                ]}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <p className="type-label-m text-on-surface-variant">
                                {t("page.chibi.export.scaleLabel")}
                            </p>
                            <SegmentedButton<"256" | "512" | "768" | "1024">
                                value={dimension}
                                onValueChange={setDimension}
                                aria-label={t("page.chibi.export.scaleLabel")}
                                options={[
                                    { value: "256", label: "256px" },
                                    { value: "512", label: "512px" },
                                    { value: "768", label: "768px" },
                                    { value: "1024", label: "1024px" },
                                ]}
                            />
                        </div>

                        <div className="space-y-2">
                            <TextField
                                type="number"
                                variant="filled"
                                min={0.4}
                                max={30}
                                step={0.1}
                                value={durationText}
                                onValueChange={setDurationText}
                                label={t("page.chibi.export.durationLabel")}
                                disabled={exporting}
                            />
                            {selectedInstance && selectedInstance.animationDuration > 0 && (
                                <Button
                                    variant="text"
                                    size="xs"
                                    disabled={exporting}
                                    onClick={() =>
                                        setDurationText(
                                            selectedInstance.animationDuration.toFixed(2)
                                        )
                                    }
                                >
                                    {t("page.chibi.export.useAnimDuration", {
                                        seconds: selectedInstance.animationDuration.toFixed(2),
                                    })}
                                </Button>
                            )}
                        </div>

                        <div className="space-y-2.5">
                            <Switch
                                checked={animTransparent}
                                disabled={exporting}
                                onCheckedChange={setAnimTransparent}
                                label={t("page.chibi.export.transparentBg")}
                            />
                            <Switch
                                checked={animIncludeShadow}
                                disabled={exporting}
                                onCheckedChange={setAnimIncludeShadow}
                                label={t("page.chibi.export.includeShadow")}
                            />
                        </div>
                    </div>
                )}

                {exporting && progress && (
                    <div className="space-y-1.5 rounded-md3-md bg-surface-container p-3">
                        <div className="flex items-center justify-between type-label-m text-on-surface">
                            <span>
                                {progress.phase === "encoding"
                                    ? t("page.chibi.export.encodingLabel")
                                    : t("page.chibi.export.progressLabel", {
                                          percent: Math.round(progress.ratio * 100),
                                      })}
                            </span>
                            {progress.total > 0 && (
                                <span className="font-mono type-label-s text-on-surface-variant">
                                    {progress.current}/{progress.total}
                                </span>
                            )}
                        </div>
                        <LinearProgress value={progress.ratio} wavy={progress.phase !== "done"} />
                    </div>
                )}

                {errorMessage && <Banner tone="error">{errorMessage}</Banner>}

                <p className="pt-1 type-label-s text-on-surface-variant">
                    {t("page.chibi.spineAttribution")}
                </p>
            </div>
        </Dialog>
    );
}
