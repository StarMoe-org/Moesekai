"use client";

import { isAppleMobile } from "@/lib/platform";

const EXTENSION_BY_MIME: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/svg+xml": "svg",
    "image/avif": "avif",
};

function sanitizeFileName(fileName: string): string {
    const trimmed = fileName.trim();
    const fallback = "image";
    const safeBase = (trimmed || fallback)
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .replace(/\s+/g, "_")
        .replace(/^\.+/, "")
        .slice(0, 120);

    return safeBase || fallback;
}

function ensureFileExtension(fileName: string, mimeType: string): string {
    const ext = EXTENSION_BY_MIME[mimeType];
    // The page's WebP stands in when the PNG cannot be loaded: the name says what the file is.
    if (ext && /\.(png|jpe?g|webp|gif|avif)$/i.test(fileName)) return fileName.replace(/\.[a-z]+$/i, `.${ext}`);
    if (/\.[a-zA-Z0-9]+$/.test(fileName)) return fileName;
    return `${fileName}.${ext ?? "png"}`;
}

function toAbsoluteUrl(imageUrl: string): string {
    return new URL(imageUrl, window.location.href).toString();
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === "string") {
                resolve(reader.result);
                return;
            }
            reject(new Error("Failed to read image blob"));
        };
        reader.onerror = () => reject(reader.error || new Error("Failed to read image blob"));
        reader.readAsDataURL(blob);
    });
}

async function fetchImageBlobDirect(url: string): Promise<Blob> {
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Image request failed: ${res.status}`);
    }

    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) {
        throw new Error("Response is not an image");
    }

    return blob;
}

export async function fetchImageBlob(imageUrl: string): Promise<Blob> {
    if (typeof window === "undefined") {
        throw new Error("Image actions are only available in browser");
    }

    const absoluteUrl = toAbsoluteUrl(imageUrl);
    return fetchImageBlobDirect(absoluteUrl);
}

export async function createSvgImageBlob(svgElement: SVGSVGElement): Promise<Blob> {
    const clonedSvg = svgElement.cloneNode(true) as SVGSVGElement;
    clonedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clonedSvg.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");

    if (!clonedSvg.getAttribute("width") || !clonedSvg.getAttribute("height")) {
        const viewBox = svgElement.viewBox.baseVal;
        if (viewBox?.width && viewBox?.height) {
            clonedSvg.setAttribute("width", String(viewBox.width));
            clonedSvg.setAttribute("height", String(viewBox.height));
        }
    }

    const imageNodes = Array.from(clonedSvg.querySelectorAll("image"));
    await Promise.all(imageNodes.map(async imageNode => {
        const href = imageNode.getAttribute("href")
            || imageNode.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (!href || href.startsWith("data:")) {
            return;
        }

        const absoluteUrl = toAbsoluteUrl(href);
        try {
            const blob = await fetchImageBlobDirect(absoluteUrl);
            const dataUrl = await blobToDataUrl(blob);
            imageNode.setAttribute("href", dataUrl);
            imageNode.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", dataUrl);
        } catch {
            imageNode.setAttribute("href", absoluteUrl);
            imageNode.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", absoluteUrl);
        }
    }));

    const serializedSvg = new XMLSerializer().serializeToString(clonedSvg);
    return new Blob([serializedSvg], { type: "image/svg+xml" });
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("Failed to load image"));
        };
        image.src = objectUrl;
    });
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (!blob) {
                reject(new Error("Failed to export png"));
                return;
            }
            resolve(blob);
        }, "image/png");
    });
}

async function rasterizeToPng(imageBlob: Blob): Promise<Blob> {
    const image = await loadImageFromBlob(imageBlob);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) {
        throw new Error("Invalid image size");
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Canvas 2D context is not available");
    }

    context.drawImage(image, 0, 0, width, height);
    return canvasToPngBlob(canvas);
}

export async function createSvgPreviewBlob(svgElement: SVGSVGElement): Promise<Blob> {
    const svgBlob = await createSvgImageBlob(svgElement);

    try {
        return await rasterizeToPng(svgBlob);
    } catch {
        return svgBlob;
    }
}

/**
 * Saves an image, or any other file; false when the reader closed the share sheet without choosing anything.
 *
 * On an iPhone or iPad a download goes to the Files app, so the system's share sheet is offered
 * instead: it saves to Photos and sends to other apps. It only opens shortly after a tap; when it
 * cannot, the image is downloaded as everywhere else.
 */
export async function saveBlob(blob: Blob, fileName: string): Promise<boolean> {
    const safeName = ensureFileExtension(sanitizeFileName(fileName), blob.type);

    if (isAppleMobile()) {
        const files = [new File([blob], safeName, { type: blob.type })];
        if (navigator.canShare?.({ files })) {
            try {
                await navigator.share({ files });
                return true;
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return false;
            }
        }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
        const link = document.createElement("a");
        link.href = objectUrl;
        link.download = safeName;
        link.click();
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
    return true;
}

/**
 * Copies an image to the clipboard as PNG, the one image type every browser writes (assets are
 * mostly WebP). The clipboard item is created at once from a promise of the image, because Safari
 * only allows a write that starts inside the click: call this before the handler's first await.
 */
export function copyImageBlob(image: Blob | Promise<Blob>): Promise<void> {
    if (!navigator.clipboard?.write) {
        return Promise.reject(new Error("Clipboard API is not supported"));
    }

    type ClipboardItemConstructor = new (items: Record<string, Blob | Promise<Blob>>) => ClipboardItem;
    const ClipboardItemCtor = (window as Window & { ClipboardItem?: ClipboardItemConstructor }).ClipboardItem;
    if (!ClipboardItemCtor) {
        return Promise.reject(new Error("ClipboardItem is not supported"));
    }

    const png = Promise.resolve(image).then(blob => blob.type === "image/png" ? blob : rasterizeToPng(blob));
    // A refused write settles first; the image's own failure is then reported by the write.
    png.catch(() => {});
    return navigator.clipboard.write([
        new ClipboardItemCtor({ "image/png": png }),
    ]);
}

export async function saveImageFromUrl(
    imageUrl: string,
    fileName: string,
): Promise<boolean> {
    const blob = await fetchImageBlob(imageUrl);
    return saveBlob(blob, fileName);
}

export function copyImageFromUrl(imageUrl: string): Promise<void> {
    return copyImageBlob(fetchImageBlob(imageUrl));
}
