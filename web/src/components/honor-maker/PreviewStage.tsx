"use client";

import React, { useEffect, useRef, useState } from "react";
import {
    Button,
    Card,
    CircularProgress,
    Dialog,
} from "@/components/md3";
import {
    mdDownload,
    mdOpenInNew,
    mdTune,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
    renderBondsHonorLayered,
    renderCustomPlateLayered,
} from "@/lib/honor-maker/compositor";
import { sanitizeFileStem } from "@/lib/honor-maker/storage";
import { ChoiceGroup } from "./StudioControls";
import type {
    BondsRenderConfig,
    CustomPlateRenderConfig,
    PreviewBackdrop,
    SlotKind,
} from "@/lib/honor-maker/types";
import { canvasToPngBlob, saveBlob } from "@/lib/imageActions";

interface PreviewStageProps {
    mode: "bonds" | "custom";
    bondsConfig?: BondsRenderConfig;
    customConfig?: CustomPlateRenderConfig;
    plateName: string;
    /** Target slot on the player-frame preview when arriving from that page (0|1|2), else null. */
    frameTargetSlot: number | null;
    onApplyToFrame: (targetSlot: number) => void;
    onBackToFrame: () => void;
    onOpenAdvanced: () => void;
    onNotify: (msg: string) => void;
}

const ZOOM_OPTIONS = [
    { value: "0.8", scale: 0.8, label: "0.8×" },
    { value: "1", scale: 1, label: "1×" },
    { value: "1.45", scale: 1.45, label: "1.5×" },
    { value: "2", scale: 2, label: "2×" },
] as const;

const EXPORT_SCALES = [
    { value: "1", label: "1×" },
    { value: "2", label: "2×" },
    { value: "4", label: "4×" },
] as const;

function getBackdropStyle(backdrop: PreviewBackdrop): React.CSSProperties {
    if (backdrop === "light") {
        return { backgroundColor: "#F8FAFC" };
    }
    if (backdrop === "game") {
        return { backgroundColor: "#ECEFF7" };
    }
    if (backdrop === "dark") {
        return {
            backgroundColor: "#1B1F2E",
            backgroundImage:
                "linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), "
                + "linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), "
                + "linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), "
                + "linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)",
            backgroundSize: "16px 16px",
            backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
        };
    }
    return {
        backgroundColor: "var(--md-sys-color-surface-container-low)",
        backgroundImage:
            "linear-gradient(45deg, color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent) 25%, transparent 25%), "
            + "linear-gradient(-45deg, color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent) 25%, transparent 25%), "
            + "linear-gradient(45deg, transparent 75%, color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent) 75%), "
            + "linear-gradient(-45deg, transparent 75%, color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent) 75%)",
        backgroundSize: "16px 16px",
        backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
    };
}

function slotLabel(t: (key: string) => string, slot: number): string {
    if (slot === 0) return t("page.honorMaker.preview.slots.main");
    if (slot === 1) return t("page.honorMaker.preview.slots.sub1");
    return t("page.honorMaker.preview.slots.sub2");
}

export default function PreviewStage({
    mode,
    bondsConfig,
    customConfig,
    plateName,
    frameTargetSlot,
    onApplyToFrame,
    onBackToFrame,
    onOpenAdvanced,
    onNotify,
}: PreviewStageProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const [backdrop, setBackdrop] = useState<PreviewBackdrop>("checker");
    const [zoomKey, setZoomKey] = useState<string>("1");
    const [exportScaleKey, setExportScaleKey] = useState<string>("2");
    const [mainUrl, setMainUrl] = useState<string | null>(null);
    const [subUrl, setSubUrl] = useState<string | null>(null);
    const [rendering, setRendering] = useState<boolean>(false);
    const [exporting, setExporting] = useState<string | null>(null);
    const [slotDialogOpen, setSlotDialogOpen] = useState(false);
    const renderSeqRef = useRef(0);
    const mainUrlRef = useRef<string | null>(null);
    const subUrlRef = useRef<string | null>(null);

    const activeConfig = mode === "bonds" ? bondsConfig : customConfig;
    const configKey = JSON.stringify(activeConfig ?? null);
    const zoomScale = ZOOM_OPTIONS.find((item) => item.value === zoomKey)?.scale ?? 1;
    const exportScale = Number(exportScaleKey) || 2;

    useEffect(() => {
        if (!activeConfig) return;
        const seq = ++renderSeqRef.current;
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            setRendering(true);
            try {
                const [mainRes, subRes] =
                    mode === "bonds" && bondsConfig
                        ? await Promise.all([
                            renderBondsHonorLayered({ ...bondsConfig, slot: "main", scale_out: 2 }, assetSource),
                            renderBondsHonorLayered({ ...bondsConfig, slot: "sub", scale_out: 2 }, assetSource),
                        ])
                        : customConfig
                            ? await Promise.all([
                                renderCustomPlateLayered({ ...customConfig, slot: "main", scale_out: 2 }, assetSource),
                                renderCustomPlateLayered({ ...customConfig, slot: "sub", scale_out: 2 }, assetSource),
                            ])
                            : [null, null];

                if (cancelled || seq !== renderSeqRef.current || !mainRes || !subRes) return;
                const [mainBlob, subBlob] = await Promise.all([
                    canvasToPngBlob(mainRes.finalCanvas),
                    canvasToPngBlob(subRes.finalCanvas),
                ]);
                if (cancelled || seq !== renderSeqRef.current) return;

                const nextMainUrl = URL.createObjectURL(mainBlob);
                const nextSubUrl = URL.createObjectURL(subBlob);
                if (mainUrlRef.current) URL.revokeObjectURL(mainUrlRef.current);
                if (subUrlRef.current) URL.revokeObjectURL(subUrlRef.current);
                mainUrlRef.current = nextMainUrl;
                subUrlRef.current = nextSubUrl;
                setMainUrl(nextMainUrl);
                setSubUrl(nextSubUrl);
            } catch {
                // Keep previous preview on transient asset failure.
            } finally {
                if (!cancelled && seq === renderSeqRef.current) setRendering(false);
            }
        }, 140);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, configKey, assetSource]);

    useEffect(() => {
        return () => {
            if (mainUrlRef.current) URL.revokeObjectURL(mainUrlRef.current);
            if (subUrlRef.current) URL.revokeObjectURL(subUrlRef.current);
        };
    }, []);

    const renderForExport = async (slot: SlotKind) => {
        if (mode === "bonds" && bondsConfig) {
            return renderBondsHonorLayered({ ...bondsConfig, slot, scale_out: exportScale }, assetSource);
        }
        if (mode === "custom" && customConfig) {
            return renderCustomPlateLayered({ ...customConfig, slot, scale_out: exportScale }, assetSource);
        }
        throw new Error("Missing config");
    };

    const handleDownloadPng = async (slot: SlotKind) => {
        setExporting(slot);
        try {
            const res = await renderForExport(slot);
            const blob = await canvasToPngBlob(res.finalCanvas);
            const stem = sanitizeFileStem(plateName, "custom_honor");
            const saved = await saveBlob(blob, `${stem}_${slot}_${exportScale}x.png`);
            if (saved) onNotify(t("page.honorMaker.toast.exportedPng"));
        } catch {
            onNotify(t("page.honorMaker.errors.exportFailed"));
        } finally {
            setExporting(null);
        }
    };

    return (
        <Card variant="outlined" className="space-y-4 p-4 sm:p-5 lg:sticky lg:top-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <h2 className="type-title-m text-on-surface">{t("page.honorMaker.preview.title")}</h2>
                    {rendering && <CircularProgress size={16} />}
                </div>
                <Button size="xs" variant="filled" color="primary" icon={mdTune} onClick={onOpenAdvanced}>
                    {t("page.honorMaker.advanced.title")}
                </Button>
            </div>

            {/* Live Stage */}
            <div
                className="flex min-h-[210px] flex-col items-center justify-center gap-5 overflow-x-auto rounded-md3-lg border border-outline-variant p-5"
                style={getBackdropStyle(backdrop)}
            >
                <div className="flex flex-col items-center gap-1.5">
                    <span className="type-label-s text-on-surface-variant">
                        {t("page.honorMaker.preview.mainLabel")} (380×80)
                    </span>
                    <div
                        className="flex items-center justify-center transition-transform duration-150"
                        style={{
                            width: Math.round(380 * zoomScale),
                            height: Math.round(80 * zoomScale),
                        }}
                    >
                        {mainUrl ? (
                            <img
                                src={mainUrl}
                                alt={t("page.honorMaker.preview.mainLabel")}
                                className="h-full w-full object-contain"
                                draggable={false}
                            />
                        ) : (
                            <div className="flex h-full w-full items-center justify-center rounded-full border border-dashed border-outline-variant type-body-s text-on-surface-variant">
                                {t("page.honorMaker.preview.rendering")}
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                    <span className="type-label-s text-on-surface-variant">
                        {t("page.honorMaker.preview.subLabel")} (180×80)
                    </span>
                    <div
                        className="flex items-center justify-center transition-transform duration-150"
                        style={{
                            width: Math.round(180 * zoomScale),
                            height: Math.round(80 * zoomScale),
                        }}
                    >
                        {subUrl ? (
                            <img
                                src={subUrl}
                                alt={t("page.honorMaker.preview.subLabel")}
                                className="h-full w-full object-contain"
                                draggable={false}
                            />
                        ) : (
                            <div className="flex h-full w-full items-center justify-center rounded-full border border-dashed border-outline-variant type-body-s text-on-surface-variant">
                                {t("page.honorMaker.preview.rendering")}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <div className="space-y-2.5">
                <ChoiceGroup<PreviewBackdrop>
                    size="xs"
                    value={backdrop}
                    onChange={setBackdrop}
                    options={(["checker", "light", "game", "dark"] as const).map((bg) => ({
                        value: bg,
                        label: t(`page.honorMaker.preview.backdrops.${bg}`),
                    }))}
                />
                <div className="flex items-center justify-between gap-3">
                    <span className="type-label-s text-on-surface-variant">
                        {t("page.honorMaker.preview.viewZoom")}
                    </span>
                    <ChoiceGroup<string>
                        size="xs"
                        value={zoomKey}
                        onChange={setZoomKey}
                        options={ZOOM_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
                    />
                </div>
            </div>

            <div className="space-y-2 border-t border-outline-variant pt-3">
                <Button
                    variant="filled"
                    size="s"
                    icon={mdOpenInNew}
                    fullWidth
                    onClick={() => {
                        if (frameTargetSlot !== null) {
                            onApplyToFrame(frameTargetSlot);
                        } else {
                            setSlotDialogOpen(true);
                        }
                    }}
                >
                    {frameTargetSlot !== null
                        ? t("page.honorMaker.preview.applyToFrameSlot", { slot: slotLabel(t, frameTargetSlot) })
                        : t("page.honorMaker.preview.applyToFrame")}
                </Button>
                {frameTargetSlot !== null && (
                    <Button
                        variant="text"
                        size="xs"
                        fullWidth
                        onClick={onBackToFrame}
                    >
                        {t("page.honorMaker.preview.backToFrame")}
                    </Button>
                )}
            </div>

            <div className="space-y-2.5 border-t border-outline-variant pt-3">
                <div className="flex items-center justify-between gap-3">
                    <span className="type-label-m text-on-surface-variant">
                        {t("page.honorMaker.preview.exportScale")}
                    </span>
                    <ChoiceGroup<string>
                        size="xs"
                        value={exportScaleKey}
                        onChange={setExportScaleKey}
                        options={EXPORT_SCALES.map((item) => ({ value: item.value, label: item.label }))}
                    />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <Button
                        size="s"
                        variant="tonal"
                        icon={mdDownload}
                        disabled={exporting !== null}
                        onClick={() => void handleDownloadPng("main")}
                        fullWidth
                    >
                        {t("page.honorMaker.preview.exportMain")}
                    </Button>
                    <Button
                        size="s"
                        variant="tonal"
                        icon={mdDownload}
                        disabled={exporting !== null}
                        onClick={() => void handleDownloadPng("sub")}
                        fullWidth
                    >
                        {t("page.honorMaker.preview.exportSub")}
                    </Button>
                </div>
            </div>

            {/* Slot picker dialog for standalone entry */}
            <Dialog
                isOpen={slotDialogOpen}
                onClose={() => setSlotDialogOpen(false)}
                title={t("page.honorMaker.preview.chooseTargetSlot")}
                supportingText={t("page.honorMaker.preview.chooseTargetSlotDesc")}
                size="sm"
                syncHistory={false}
                actions={
                    <Button variant="text" onClick={() => setSlotDialogOpen(false)}>
                        {t("common.action.cancel")}
                    </Button>
                }
            >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {[0, 1, 2].map((slot) => (
                        <Button
                            key={slot}
                            variant={slot === 0 ? "filled" : "tonal"}
                            onClick={() => {
                                setSlotDialogOpen(false);
                                onApplyToFrame(slot);
                            }}
                        >
                            {slotLabel(t, slot)}
                        </Button>
                    ))}
                </div>
            </Dialog>
        </Card>
    );
}
