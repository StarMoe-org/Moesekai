import type { AssetSourceType } from "@/contexts/ThemeContext";
import {
    getAreaSdAtlasPngUrl,
    getAreaSdAtlasTextUrl,
    getAssetSourceFallbackOrder,
} from "@/lib/assets";
import { createGifEncoder } from "@/lib/chibi/gif-encoder";
import { isWebpBytes, muxAnimatedWebp, type WebpFrame } from "@/lib/chibi/webp-anim";
import { createStoredZip, type ZipEntry } from "@/lib/chibi/zip-store";
import type {
    ChibiAnimationExportFormat,
    ChibiExportProgress,
    ChibiSourceRegion,
} from "@/types/chibi";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy.buffer;
}

/** Triggers a browser file download for a Blob and cleans up its Object URL. */
export function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
}

/** Formats a compact timestamp for export filenames. */
export function formatExportTimestamp(date: Date = new Date()): string {
    const pad = (v: number) => String(v).padStart(2, "0");
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function getExportExtension(format: ChibiAnimationExportFormat): string {
    switch (format) {
        case "webm":
            return "webm";
        case "gif":
            return "gif";
        case "webp":
            return "webp";
        case "png-zip":
            return "zip";
    }
}

export function getSupportedWebmMimeType(): string | null {
    if (typeof MediaRecorder === "undefined") return null;
    const candidates = [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
    ];
    for (const mime of candidates) {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return null;
}

export function canEncodeWebpCanvas(): boolean {
    if (typeof document === "undefined") return false;
    try {
        const canvas = document.createElement("canvas");
        canvas.width = 1;
        canvas.height = 1;
        return canvas.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {
        return false;
    }
}

/** Lists animated export formats supported by the current browser. */
export function getSupportedAnimationExportFormats(): ChibiAnimationExportFormat[] {
    const formats: ChibiAnimationExportFormat[] = [];
    if (getSupportedWebmMimeType()) formats.push("webm");
    formats.push("gif");
    if (canEncodeWebpCanvas()) formats.push("webp");
    formats.push("png-zip");
    return formats;
}

async function fetchAssetBlobWithFallback(urls: readonly string[]): Promise<Blob> {
    let lastError: unknown;
    for (const url of urls) {
        try {
            const response = await fetch(url);
            if (response.ok) return await response.blob();
            lastError = new Error(`HTTP ${response.status} for ${url}`);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError ?? new Error("Failed to download asset");
}

/** Downloads the raw lossless sprite sheet (sekai_atlas.png) directly as <modelName>_atlas.png. */
export async function downloadRawAtlasPng(
    modelName: string,
    region: ChibiSourceRegion,
    source: AssetSourceType = "main-jp"
): Promise<void> {
    const urls = getAssetSourceFallbackOrder(source).map((candidate) =>
        getAreaSdAtlasPngUrl(modelName, region, candidate)
    );
    const blob = await fetchAssetBlobWithFallback(urls);
    downloadBlob(blob, `${modelName}_atlas.png`);
}

/** Downloads the Spine texture atlas descriptor (sekai_atlas.atlas.txt) as <modelName>_atlas.txt. */
export async function downloadRawAtlasText(
    modelName: string,
    region: ChibiSourceRegion,
    source: AssetSourceType = "main-jp"
): Promise<void> {
    const urls = getAssetSourceFallbackOrder(source).map((candidate) =>
        getAreaSdAtlasTextUrl(modelName, region, candidate)
    );
    const blob = await fetchAssetBlobWithFallback(urls);
    downloadBlob(blob, `${modelName}_atlas.txt`);
}

export async function canvasToBytes(
    canvas: HTMLCanvasElement,
    mimeType: "image/png" | "image/webp",
    quality?: number
): Promise<Uint8Array> {
    const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mimeType, quality)
    );
    if (!blob) throw new Error(`Failed to encode frame as ${mimeType}`);
    return new Uint8Array(await blob.arrayBuffer());
}

/** Yields briefly to keep progress UI and abort buttons responsive during multi-frame encoding. */
function yieldFrame(): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export interface FrameSequenceEncodeParams {
    format: Exclude<ChibiAnimationExportFormat, "webm">;
    width: number;
    height: number;
    fps: number;
    totalFrames: number;
    renderFrame: (frameIndex: number) => HTMLCanvasElement;
    signal?: AbortSignal;
    onProgress?: (progress: ChibiExportProgress) => void;
}

/**
 * Encodes deterministically stepped canvas frames into GIF, Animated WebP, or a PNG-sequence ZIP
 * entirely in the browser with zero FFmpeg WASM overhead.
 */
export async function encodeFrameSequence({
    format,
    width,
    height,
    fps,
    totalFrames,
    renderFrame,
    signal,
    onProgress,
}: FrameSequenceEncodeParams): Promise<Blob> {
    const delayMs = 1000 / Math.max(1, fps);
    const safeTotal = Math.max(1, totalFrames);

    if (format === "gif") {
        const encoder = createGifEncoder(width, height);
        for (let i = 0; i < safeTotal; i += 1) {
            signal?.throwIfAborted();
            const canvas = renderFrame(i);
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (!ctx) throw new Error("2D canvas context unavailable");
            const rgba = ctx.getImageData(0, 0, width, height).data;
            encoder.addFrame(rgba, delayMs);
            onProgress?.({
                phase: "capturing",
                current: i + 1,
                total: safeTotal,
                ratio: (i + 1) / (safeTotal + 1),
            });
            await yieldFrame();
        }
        onProgress?.({ phase: "encoding", current: safeTotal, total: safeTotal, ratio: 0.96 });
        const bytes = encoder.finish();
        onProgress?.({ phase: "done", current: safeTotal, total: safeTotal, ratio: 1 });
        return new Blob([toArrayBuffer(bytes)], { type: "image/gif" });
    }

    if (format === "webp") {
        const frames: WebpFrame[] = [];
        for (let i = 0; i < safeTotal; i += 1) {
            signal?.throwIfAborted();
            const canvas = renderFrame(i);
            const webp = await canvasToBytes(canvas, "image/webp", 0.92);
            if (!isWebpBytes(webp)) {
                throw new Error("Browser canvas does not support WebP encoding");
            }
            frames.push({ webp, durationMs: delayMs });
            onProgress?.({
                phase: "capturing",
                current: i + 1,
                total: safeTotal,
                ratio: (i + 1) / (safeTotal + 1),
            });
            await yieldFrame();
        }
        onProgress?.({ phase: "encoding", current: safeTotal, total: safeTotal, ratio: 0.96 });
        const bytes = muxAnimatedWebp(width, height, frames);
        onProgress?.({ phase: "done", current: safeTotal, total: safeTotal, ratio: 1 });
        return new Blob([toArrayBuffer(bytes)], { type: "image/webp" });
    }

    // PNG sequence packaged in an uncompressed ZIP archive
    const zipEntries: ZipEntry[] = [];
    for (let i = 0; i < safeTotal; i += 1) {
        signal?.throwIfAborted();
        const canvas = renderFrame(i);
        const png = await canvasToBytes(canvas, "image/png");
        zipEntries.push({
            name: `frame_${String(i + 1).padStart(4, "0")}.png`,
            data: png,
        });
        onProgress?.({
            phase: "capturing",
            current: i + 1,
            total: safeTotal,
            ratio: (i + 1) / (safeTotal + 1),
        });
        await yieldFrame();
    }
    onProgress?.({ phase: "encoding", current: safeTotal, total: safeTotal, ratio: 0.96 });
    const zipBytes = createStoredZip(zipEntries);
    onProgress?.({ phase: "done", current: safeTotal, total: safeTotal, ratio: 1 });
    return new Blob([toArrayBuffer(zipBytes)], { type: "application/zip" });
}
