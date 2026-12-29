"use client";

import React, { useEffect, useRef, useState } from "react";
import {
    Button,
    Card,
    Chip,
    CircularProgress,
    SegmentedButton,
} from "@/components/md3";
import {
    mdBookmarkAdd,
    mdCheck,
    mdDownload,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
    renderBondsHonorLayered,
    renderCustomPlateLayered,
} from "@/lib/honor-maker/compositor";
import { sanitizeFileStem } from "@/lib/honor-maker/storage";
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
    onEquipSlot: (slot: "main" | "sub1" | "sub2") => void;
    onSavePreset: () => void;
    onNotify: (msg: string) => void;
}

const ZOOM_OPTIONS = [
    { value: "0.8", scale: 0.8, label: "0.8\u00d7" },
    { value: "1", scale: 1, label: "1\u00d7" },
    { value: "1.45", scale: 1.45, label: "1.5\u00d7" },
    { value: "2", scale: 2, label: "2\u00d7" },
] as const;

const EXPORT_SCALES = [
    { value: "1", label: "1\u00d7" },
    { value: "2", label: "2\u00d7" },
    { value: "4", label: "4\u00d7" },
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

export default function PreviewStage({
    mode,
    bondsConfig,
    customConfig,
    plateName,
    onEquipSlot,
    onSavePreset,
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
    const [equippedFlash, setEquippedFlash] = useState<"main" | "sub1" | "sub2" | null>(null);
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

    const handleEquip = (slot: "main" | "sub1" | "sub2") => {
        onEquipSlot(slot);
        setEquippedFlash(slot);
        window.setTimeout(() => {
            setEquippedFlash((curr) => (curr === slot ? null : curr));
        }, 1300);
    };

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
                <div className="flex flex-wrap items-center gap-1.5">
                    {(["checker", "light", "game", "dark"] as const).map((bg) => (
                        <Chip
                            key={bg}
                            variant="filter"
                            selected={backdrop === bg}
                            onClick={() => setBackdrop(bg)}
                            className="h-7 px-2.5 type-label-s"
                        >
                            {t(`page.honorMaker.preview.backdrops.${bg}`)}
                        </Chip>
                    ))}
                </div>
            </div>

            {/* Live Stage */}
            <div
                className="flex min-h-[210px] flex-col items-center justify-center gap-5 overflow-x-auto rounded-md3-lg border border-outline-variant p-5"
                style={getBackdropStyle(backdrop)}
            >
                <div className="flex flex-col items-center gap-1.5">
                    <span className="rounded-full bg-surface-container-highest/85 px-2.5 py-0.5 type-label-s text-on-surface-variant">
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
                    <span className="rounded-full bg-surface-container-highest/85 px-2.5 py-0.5 type-label-s text-on-surface-variant">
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

            {/* View Zoom */}
            <div className="flex items-center justify-between gap-3">
                <span className="type-label-m text-on-surface-variant">{t("page.honorMaker.preview.viewZoom")}</span>
                <SegmentedButton
                    density={-2}
                    className="w-auto"
                    value={zoomKey}
                    onValueChange={setZoomKey}
                    options={ZOOM_OPTIONS.map((item) => ({ value: item.value, label: item.label }))}
                />
            </div>

            {/* Equip to Deck + Save Preset */}
            <div className="space-y-2 border-t border-outline-variant pt-3">
                <span className="block type-label-m text-on-surface-variant">
                    {t("page.honorMaker.preview.equipToDeck")}
                </span>
                <div className="grid grid-cols-3 gap-2">
                    {(["main", "sub1", "sub2"] as const).map((slot) => {
                        const flashed = equippedFlash === slot;
                        return (
                            <Button
                                key={slot}
                                size="xs"
                                variant={flashed ? "filled" : "tonal"}
                                color={flashed ? "tertiary" : "secondary"}
                                icon={flashed ? mdCheck : undefined}
                                onClick={() => handleEquip(slot)}
                                className="w-full"
                            >
                                {t(`page.honorMaker.preview.slots.${slot}`)}
                            </Button>
                        );
                    })}
                </div>
                <Button
                    size="xs"
                    variant="outlined"
                    icon={mdBookmarkAdd}
                    onClick={onSavePreset}
                    className="w-full"
                >
                    {t("page.honorMaker.preview.savePreset")}
                </Button>
            </div>

            {/* Export Controls */}
            <div className="space-y-2.5 border-t border-outline-variant pt-3">
                <div className="flex items-center justify-between gap-3">
                    <span className="type-label-m text-on-surface-variant">
                        {t("page.honorMaker.preview.exportScale")}
                    </span>
                    <SegmentedButton
                        density={-2}
                        className="w-auto"
                        value={exportScaleKey}
                        onValueChange={setExportScaleKey}
                        options={EXPORT_SCALES.map((item) => ({ value: item.value, label: item.label }))}
                    />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    <Button
                        size="s"
                        variant="filled"
                        icon={mdDownload}
                        disabled={exporting !== null}
                        onClick={() => void handleDownloadPng("main")}
                        className="w-full"
                    >
                        {t("page.honorMaker.preview.exportMain")}
                    </Button>
                    <Button
                        size="s"
                        variant="tonal"
                        icon={mdDownload}
                        disabled={exporting !== null}
                        onClick={() => void handleDownloadPng("sub")}
                        className="w-full"
                    >
                        {t("page.honorMaker.preview.exportSub")}
                    </Button>
                </div>
            </div>
        </Card>
    );
}
