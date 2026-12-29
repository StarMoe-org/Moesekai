import { STICKER_KEY_TO_CHAR_ID } from "./constants.ts";
import type { BlankStampEntry } from "./types";

export const STICKER_MAKER_CDN_BASE = "https://moe.exmeaning.com/sticker-maker";

interface RawStickerCharacter {
    id?: string | number;
    name?: string;
    character?: string;
    img?: string;
    color?: string;
    defaultText?: {
        text?: string;
    };
}

let catalogPromise: Promise<BlankStampEntry[]> | null = null;
const processedStampCache = new Map<string, HTMLCanvasElement>();

export function getBlankStampUrl(imgPath: string): string {
    const cleaned = imgPath.replace(/^\/+/, "");
    return `${STICKER_MAKER_CDN_BASE}/img/${cleaned}`;
}

export async function fetchBlankStampCatalog(): Promise<BlankStampEntry[]> {
    if (catalogPromise) return catalogPromise;
    catalogPromise = (async () => {
        try {
            const res = await fetch(`${STICKER_MAKER_CDN_BASE}/characters.json`);
            if (!res.ok) {
                catalogPromise = null;
                return [];
            }
            const raw = (await res.json()) as RawStickerCharacter[];
            if (!Array.isArray(raw)) {
                catalogPromise = null;
                return [];
            }
            const out: BlankStampEntry[] = [];
            for (let i = 0; i < raw.length; i++) {
                const item = raw[i];
                if (!item || !item.img) continue;
                const characterKey = String(item.character ?? item.img.split("/")[0] ?? "").toLowerCase();
                const characterId = STICKER_KEY_TO_CHAR_ID[characterKey] ?? 0;
                const rawTag = String(item.defaultText?.text ?? "").trim();
                const lowerTag = rawTag.toLowerCase();
                const tag = rawTag && lowerTag !== "something" && lowerTag !== "text" ? rawTag : "";
                out.push({
                    id: String(item.id ?? i + 1),
                    characterId,
                    characterKey,
                    img: item.img,
                    name: String(item.name ?? item.img),
                    tag,
                    color: String(item.color ?? "#33CCBB"),
                });
            }
            return out;
        } catch {
            catalogPromise = null;
            return [];
        }
    })();
    return catalogPromise;
}

/**
 * Pure-pixel white sticker outline stripper.
 * Flood-fills strictly from the top/left/right outer borders and transparent pixels
 * (never from the bottom edge y = h - 1 so cropped clothing/necklines stay intact),
 * then applies 1px anti-aliased white un-premultiplication.
 *
 * Kept as a clean standalone pixel processor so a future on-device segmentation
 * model can replace or augment this stage without changing callers.
 */
export function stripWhiteOutlinePixels(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
): { data: Uint8ClampedArray; bbox: { x: number; y: number; width: number; height: number } | null } {
    const out = new Uint8ClampedArray(rgba);
    const total = width * height;
    const isTransparent = new Uint8Array(total);
    const isWhiteBorder = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
        const off = i * 4;
        const a = out[off + 3];
        if (a < 20) {
            isTransparent[i] = 1;
            continue;
        }
        const r = out[off];
        const g = out[off + 1];
        const b = out[off + 2];
        const minC = Math.min(r, g, b);
        const maxC = Math.max(r, g, b);
        if (minC >= 245 && maxC - minC <= 10) {
            isWhiteBorder[i] = 1;
        }
    }

    // Padded (h + 2) x (w + 2) grid; bottom border row (py = h + 1) stays closed.
    const pw = width + 2;
    const ph = height + 2;
    const pTotal = pw * ph;
    const canWalk = new Uint8Array(pTotal);
    const visited = new Uint8Array(pTotal);

    // Top border row
    for (let px = 0; px < pw; px++) canWalk[px] = 1;
    // Left and right border columns except bottom row
    for (let py = 0; py < ph - 1; py++) {
        canWalk[py * pw] = 1;
        canWalk[py * pw + (pw - 1)] = 1;
    }
    for (let y = 0; y < height; y++) {
        const rowOff = (y + 1) * pw + 1;
        const srcOff = y * width;
        for (let x = 0; x < width; x++) {
            const idx = srcOff + x;
            if (isTransparent[idx] || isWhiteBorder[idx]) {
                canWalk[rowOff + x] = 1;
            }
        }
    }

    const queue = new Int32Array(pTotal);
    let head = 0;
    let tail = 0;

    // Seed top border row
    for (let px = 0; px < pw; px++) {
        visited[px] = 1;
        queue[tail++] = px;
    }
    // Seed all originally transparent interior pixels
    for (let y = 0; y < height; y++) {
        const rowOff = (y + 1) * pw + 1;
        const srcOff = y * width;
        for (let x = 0; x < width; x++) {
            if (isTransparent[srcOff + x]) {
                const pIdx = rowOff + x;
                if (!visited[pIdx]) {
                    visited[pIdx] = 1;
                    queue[tail++] = pIdx;
                }
            }
        }
    }

    while (head < tail) {
        const curr = queue[head++];
        const cy = Math.floor(curr / pw);
        const cx = curr - cy * pw;

        if (cy > 0) {
            const n = curr - pw;
            if (canWalk[n] && !visited[n]) {
                visited[n] = 1;
                queue[tail++] = n;
            }
        }
        if (cy + 1 < ph) {
            const n = curr + pw;
            if (canWalk[n] && !visited[n]) {
                visited[n] = 1;
                queue[tail++] = n;
            }
        }
        if (cx > 0) {
            const n = curr - 1;
            if (canWalk[n] && !visited[n]) {
                visited[n] = 1;
                queue[tail++] = n;
            }
        }
        if (cx + 1 < pw) {
            const n = curr + 1;
            if (canWalk[n] && !visited[n]) {
                visited[n] = 1;
                queue[tail++] = n;
            }
        }
    }

    const removedWhite = new Uint8Array(total);
    const exterior = new Uint8Array(total);
    for (let y = 0; y < height; y++) {
        const pRow = (y + 1) * pw + 1;
        const sRow = y * width;
        for (let x = 0; x < width; x++) {
            const idx = sRow + x;
            if (visited[pRow + x]) {
                exterior[idx] = 1;
                if (isWhiteBorder[idx]) removedWhite[idx] = 1;
                out[idx * 4 + 3] = 0;
            }
        }
    }

    // 1px anti-aliased fringe un-premultiply against white
    const fringe = new Uint8Array(total);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (exterior[idx] || out[idx * 4 + 3] === 0) continue;
            let touchesRemoved = false;
            for (let dy = -1; dy <= 1 && !touchesRemoved; dy++) {
                const ny = y + dy;
                if (ny < 0 || ny >= height) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx;
                    if (nx < 0 || nx >= width) continue;
                    if (removedWhite[ny * width + nx]) {
                        touchesRemoved = true;
                        break;
                    }
                }
            }
            if (touchesRemoved) fringe[idx] = 1;
        }
    }

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (!fringe[idx]) continue;
            const off = idx * 4;
            const r = out[off];
            const g = out[off + 1];
            const b = out[off + 2];
            const a = out[off + 3];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum >= 238 && sat <= 16) {
                out[off + 3] = 0;
                continue;
            }
            if (lum < 95) continue;

            let bestLum = 999;
            let bestR = r;
            let bestG = g;
            let bestB = b;
            for (let dy = -1; dy <= 1; dy++) {
                const ny = y + dy;
                if (ny < 0 || ny >= height) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx;
                    if (nx < 0 || nx >= width) continue;
                    const nIdx = ny * width + nx;
                    if (exterior[nIdx] || fringe[nIdx]) continue;
                    const nOff = nIdx * 4;
                    if (out[nOff + 3] <= 200) continue;
                    const nLum = 0.299 * out[nOff] + 0.587 * out[nOff + 1] + 0.114 * out[nOff + 2];
                    if (nLum < bestLum) {
                        bestLum = nLum;
                        bestR = out[nOff];
                        bestG = out[nOff + 1];
                        bestB = out[nOff + 2];
                    }
                }
            }

            if (bestLum < lum - 15) {
                const estAlpha = Math.max(0, Math.min(1, (255 - lum) / Math.max(1, 255 - bestLum)));
                out[off] = bestR;
                out[off + 1] = bestG;
                out[off + 2] = bestB;
                out[off + 3] = Math.round(a * estAlpha);
            }
        }
    }

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (out[(y * width + x) * 4 + 3] > 0) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }

    if (maxX < minX || maxY < minY) return { data: out, bbox: null };
    return {
        data: out,
        bbox: {
            x: minX,
            y: minY,
            width: maxX - minX + 1,
            height: maxY - minY + 1,
        },
    };
}

/**
 * Optional preprocessing stage for blank stamps / uploaded stickers.
 * Cached by cacheKey so repeated preview renders are instantaneous.
 */
export function preprocessStickerImage(
    img: HTMLImageElement,
    options: { stripWhiteOutline: boolean; autoTrim: boolean; cacheKey?: string },
): HTMLCanvasElement | null {
    if (typeof document === "undefined") return null;
    const key = options.cacheKey
        ? `${options.cacheKey}|strip:${options.stripWhiteOutline ? 1 : 0}|trim:${options.autoTrim ? 1 : 0}`
        : null;
    if (key) {
        const hit = processedStampCache.get(key);
        if (hit) return hit;
    }

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w <= 0 || h <= 0) return null;

    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = w;
    srcCanvas.height = h;
    const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
    if (!srcCtx) return null;
    srcCtx.drawImage(img, 0, 0, w, h);

    if (!options.stripWhiteOutline && !options.autoTrim) {
        if (key) processedStampCache.set(key, srcCanvas);
        return srcCanvas;
    }

    const imageData = srcCtx.getImageData(0, 0, w, h);
    let data: Uint8ClampedArray = imageData.data;
    let bbox: { x: number; y: number; width: number; height: number } | null = null;

    if (options.stripWhiteOutline) {
        const res = stripWhiteOutlinePixels(data, w, h);
        data = res.data;
        bbox = res.bbox;
    } else if (options.autoTrim) {
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (data[(y * w + x) * 4 + 3] > 0) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX >= minX && maxY >= minY) {
            bbox = { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
        }
    }

    if (options.stripWhiteOutline) {
        const updated = new ImageData(new Uint8ClampedArray(data), w, h);
        srcCtx.putImageData(updated, 0, 0);
    }

    if (!options.autoTrim || !bbox) {
        if (key) processedStampCache.set(key, srcCanvas);
        return srcCanvas;
    }

    const cropped = document.createElement("canvas");
    cropped.width = bbox.width;
    cropped.height = bbox.height;
    const cropCtx = cropped.getContext("2d");
    if (!cropCtx) return srcCanvas;
    cropCtx.drawImage(srcCanvas, bbox.x, bbox.y, bbox.width, bbox.height, 0, 0, bbox.width, bbox.height);

    if (key) {
        if (processedStampCache.size > 160) {
            const firstKey = processedStampCache.keys().next().value;
            if (firstKey) processedStampCache.delete(firstKey);
        }
        processedStampCache.set(key, cropped);
    }
    return cropped;
}
