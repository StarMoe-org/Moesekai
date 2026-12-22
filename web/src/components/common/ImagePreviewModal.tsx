"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import ZoomableImage, { type ZoomableImageHandle } from "@/components/common/ZoomableImage";
import { useI18n } from "@/contexts/I18nContext";
import { getLosslessImageUrl } from "@/lib/assets";
import { FIT_ENLARGEMENT, type ImageSize } from "@/lib/image-zoom";
import { copyImageFromUrl, fetchImageBlob, saveImageBlob } from "@/lib/imageActions";
import { isAppleMobile } from "@/lib/platform";
import { Banner, CircularProgress, Dialog, IconButton } from "@/components/md3";
import { cn } from "@/components/md3/cn";
import { mdCheck, mdContentCopy, mdDownload, mdZoomIn, mdZoomOut } from "@/components/md3/icons";

interface ImagePreviewModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    /** The image as the page shows it; the preview shows, copies and saves its lossless PNG when there is one. */
    imageUrl: string;
    alt: string;
    fileName: string;
}

/**
 * The dialog as wide as the picture needs to use the height of the window: 7.5rem is its header
 * and padding above and below the picture, 3rem its padding beside it.
 */
function dialogWidth({ width, height }: ImageSize): string {
    return `max(40rem, min(100rem, (85vh - 7.5rem) * ${width / height} + 3rem, ${width * FIT_ENLARGEMENT}px + 3rem))`;
}

export default function ImagePreviewModal({
    isOpen,
    onClose,
    title,
    imageUrl,
    alt,
    fileName,
}: ImagePreviewModalProps) {
    const { t } = useI18n();
    // The PNG, or the page's image when the PNG cannot be loaded.
    const losslessUrl = getLosslessImageUrl(imageUrl);
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const previewUrl = failedUrl === losslessUrl ? imageUrl : losslessUrl;
    const [isCopying, setIsCopying] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [copySuccess, setCopySuccess] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [saveClickCount, setSaveClickCount] = useState(0);
    const copyResetTimerRef = useRef<number | null>(null);
    const saveResetTimerRef = useRef<number | null>(null);
    const zoomRef = useRef<ZoomableImageHandle>(null);
    const [zoomed, setZoomed] = useState(false);
    const [size, setSize] = useState<ImageSize & { url: string } | null>(null);
    const shownSize = size?.url === imageUrl ? size : null;
    // On an iPhone or iPad the image is kept ready, because the share sheet only opens right after the tap.
    const readyRef = useRef<{ url: string; blob: Blob } | null>(null);

    useEffect(() => {
        return () => {
            if (copyResetTimerRef.current) {
                window.clearTimeout(copyResetTimerRef.current);
            }
            if (saveResetTimerRef.current) {
                window.clearTimeout(saveResetTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!isOpen) {
            setErrorMessage(null);
            setIsCopying(false);
            setIsSaving(false);
            setCopySuccess(false);
            setSaveSuccess(false);
            setSaveClickCount(0);
            setZoomed(false);
            readyRef.current = null;
            if (copyResetTimerRef.current) {
                window.clearTimeout(copyResetTimerRef.current);
                copyResetTimerRef.current = null;
            }
            if (saveResetTimerRef.current) {
                window.clearTimeout(saveResetTimerRef.current);
                saveResetTimerRef.current = null;
            }
        }
    }, [isOpen]);

    const handleCopy = useCallback(async () => {
        setIsCopying(true);
        setErrorMessage(null);
        setCopySuccess(false);
        try {
            await copyImageFromUrl(previewUrl);
            setCopySuccess(true);
            if (copyResetTimerRef.current) {
                window.clearTimeout(copyResetTimerRef.current);
            }
            copyResetTimerRef.current = window.setTimeout(() => {
                setCopySuccess(false);
            }, 1800);
        } catch {
            setErrorMessage(t("common.imageActions.copyFailedUseSave"));
        } finally {
            setIsCopying(false);
        }
    }, [previewUrl, t]);

    const handleSave = useCallback(async () => {
        setIsSaving(true);
        setErrorMessage(null);
        setSaveSuccess(false);
        setSaveClickCount((prev) => prev + 1);
        try {
            const ready = readyRef.current?.url === previewUrl ? readyRef.current.blob : null;
            if (!await saveImageBlob(ready ?? await fetchImageBlob(previewUrl), fileName)) return;
            setSaveSuccess(true);
            if (saveResetTimerRef.current) {
                window.clearTimeout(saveResetTimerRef.current);
            }
            saveResetTimerRef.current = window.setTimeout(() => {
                setSaveSuccess(false);
            }, 1800);
        } catch {
            setErrorMessage(t("common.imageActions.saveFailed"));
        } finally {
            setIsSaving(false);
        }
    }, [fileName, previewUrl, t]);

    const prepareSave = useCallback(async (url: string) => {
        if (!isAppleMobile()) return;
        const blob = await fetchImageBlob(url).catch(() => null);
        if (blob) readyRef.current = { url, blob };
    }, []);

    const copyIcon = copySuccess && !isCopying ? mdCheck : mdContentCopy;
    const saveIcon = saveSuccess && !isSaving ? mdCheck : mdDownload;

    const zoomLabel = t(zoomed ? "common.imageActions.zoomOut" : "common.imageActions.zoomIn");
    const headerActions = (
        <>
            {/* on a phone the fingers do it, and the title needs the room */}
            <IconButton
                icon={zoomed ? mdZoomOut : mdZoomIn}
                onClick={() => zoomRef.current?.toggleZoom()}
                label={zoomLabel}
                className="max-sm:hidden"
            />
            {isCopying ? (
                <span className="inline-flex h-10 w-10 items-center justify-center" aria-label={t("common.imageActions.copying")}>
                    <CircularProgress size={20} strokeWidth={2} />
                </span>
            ) : (
                <IconButton
                    icon={copyIcon}
                    onClick={handleCopy}
                    disabled={isSaving}
                    label={t("common.imageActions.copyImage")}
                    title={copySuccess ? t("common.imageActions.copySuccess") : t("common.imageActions.copyImage")}
                    className={copySuccess ? "text-primary" : undefined}
                />
            )}
            {isSaving ? (
                <span className="inline-flex h-10 w-10 items-center justify-center" aria-label={t("common.imageActions.saving")}>
                    <CircularProgress size={20} strokeWidth={2} />
                </span>
            ) : (
                <IconButton
                    icon={saveIcon}
                    onClick={handleSave}
                    disabled={isCopying}
                    label={t("common.imageActions.saveImage")}
                    title={saveSuccess ? t("common.imageActions.saveSuccess") : t("common.imageActions.saveImage")}
                    className={saveSuccess ? "text-primary" : undefined}
                />
            )}
        </>
    );

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={title}
            size="xl"
            fullscreenOnMobile
            showClose
            headerActions={headerActions}
            // the variable takes effect from `sm` up; a full-screen dialog is as wide as the screen
            className={shownSize ? "sm:max-w-(--preview-width)" : undefined}
            style={shownSize ? { "--preview-width": dialogWidth(shownSize) } as React.CSSProperties : undefined}
            bodyClassName="flex flex-col gap-3 overflow-hidden max-sm:p-0 short:p-0"
        >
            {saveClickCount >= 2 && (
                <Banner tone="info" className="max-sm:mx-4 short:mx-4">
                    {t("common.imageActions.downloadHintPrefix")}<strong className="type-emphasized">{t("common.imageActions.downloadHintAction")}</strong>
                    {/* every browser on an iPhone saves the same way, so another one would not help */}
                    {!isAppleMobile() && (
                        <>
                            {t("common.imageActions.downloadHintSuffix")}
                            <a href="https://www.google.com/chrome/" target="_blank" rel="noopener noreferrer" className="ml-1 underline">Chrome</a>
                            <span className="mx-0.5">/</span>
                            <a href="https://www.firefox.com/" target="_blank" rel="noopener noreferrer" className="underline">Firefox</a>
                        </>
                    )}
                </Banner>
            )}

            {errorMessage && <Banner tone="error" className="max-sm:mx-4 short:mx-4">{errorMessage}</Banner>}

            <ZoomableImage
                key={imageUrl}
                ref={zoomRef}
                src={imageUrl}
                losslessSrc={losslessUrl}
                alt={alt}
                onSize={(natural) => {
                    setSize({ ...natural, url: imageUrl });
                    if (losslessUrl === imageUrl) void prepareSave(imageUrl);
                }}
                onLosslessReady={() => void prepareSave(losslessUrl)}
                onLosslessError={() => {
                    setFailedUrl(losslessUrl);
                    void prepareSave(imageUrl);
                }}
                onZoomedChange={setZoomed}
                // Full screen it takes the room there is; framed it has the picture's own shape, and gives way when the window is low.
                className={cn(
                    "min-h-0 w-full max-sm:flex-1 sm:rounded-md3-lg sm:bg-surface-container short:h-auto short:flex-1 short:rounded-none short:bg-transparent",
                    shownSize ? "sm:aspect-(--preview-shape) short:aspect-auto" : "sm:h-[50vh]",
                )}
                style={shownSize ? { "--preview-shape": `${shownSize.width} / ${shownSize.height}` } as React.CSSProperties : undefined}
            />
            <p className="hidden shrink-0 text-center type-body-s text-on-surface-variant max-sm:pb-4 [@media(pointer:coarse)_and_(min-height:30rem)]:block">
                {t("common.imageActions.zoomHint")}
            </p>
        </Dialog>
    );
}
