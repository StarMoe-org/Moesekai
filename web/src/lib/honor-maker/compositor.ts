import type { AssetSourceType } from "@/contexts/ThemeContext";
import { ACHIEVEMENT_LEVEL_WHITELIST } from "@/lib/honor-art";
import {
    loadBgTexture,
    loadBirthdayLevelIcon,
    loadBondsCharacterSd,
    loadCorsImage,
    loadFcapScroll,
    loadHonorBackgroundAsset,
    loadHonorMaskCanvas,
    loadLevelStar,
    loadMedalSprite,
    loadOfficialHonorBg,
    loadOfficialHonorRank,
    loadOfficialWordAsset,
    loadSingleStyleBackground,
    loadSpecialFrame,
    loadStandardFrame,
    loadWhiteFrame,
} from "./assets";
import { getBlankStampUrl, preprocessStickerImage } from "./blank-stamp";
import {
    DEFAULT_FCAP_SCROLL_ASSET,
    HONOR_CANVAS_SIZE,
    HONOR_FCAP_MISSION_IDS,
    HONOR_MEDAL_BOX,
    RARITY_INDEX,
    characterUnitToBaseId,
    getCharacterColor,
    getDefaultBlankStampPath,
    getSingleWordStrokeColor,
} from "./constants";
import { ensureRodinDbFont } from "./fonts";
import {
    loadJpStyleMaster,
    loadRegionHonorMaster,
    resolveOfficialBondsUnitIds,
    type HonorMakerJpStyleMaster,
    type HonorMakerRegionMaster,
} from "./master";
import { loadUploadedImage } from "./storage";
import {
    DEFAULT_BONDS_CONFIG,
    DEFAULT_BONDS_WORD,
    DEFAULT_CUSTOM_CONFIG,
    DEFAULT_SINGLE_WORD,
    cloneConfig,
    type BgFitMode,
    type BgGradientAngle,
    type BondsRenderConfig,
    type BondsSideConfig,
    type CustomPlateRenderConfig,
    type CustomSpriteConfig,
    type DeckRenderConfig,
    type DeckSlotItem,
    type FrameKind,
    type HonorRarity,
    type HonorRegion,
    type OfficialRenderConfig,
    type RemixDraft,
    type SlotKind,
    type SplitMode,
    type WordConfig,
} from "./types";
import { renderWordLayerCanvas } from "./word-renderer";

export interface LayeredRenderResult {
    finalCanvas: HTMLCanvasElement;
    degreeBase1x: HTMLCanvasElement;
    rankOverlay1x: HTMLCanvasElement;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(width));
    c.height = Math.max(1, Math.round(height));
    return c;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d > 1e-6) {
        if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        else if (max === gn) h = ((bn - rn) / d + 2) / 6;
        else h = ((rn - gn) / d + 4) / 6;
    }
    const s = max <= 1e-6 ? 0 : d / max;
    return [h, s, max];
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    let r = 0;
    let g = 0;
    let b = 0;
    switch (i % 6) {
        case 0: r = v; g = t; b = p; break;
        case 1: r = q; g = v; b = p; break;
        case 2: r = p; g = v; b = t; break;
        case 3: r = p; g = q; b = v; break;
        case 4: r = t; g = p; b = v; break;
        default: r = v; g = p; b = q; break;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function rgbToHex(r: number, g: number, b: number): string {
    return (
        "#"
        + [r, g, b]
            .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase()
    );
}

/**
 * Median-Cut theme color extractor matching SekaiHonorMaker's `extract_theme_color`:
 * shrinks to <=64px, filters a<64 / v<0.12 / v>0.94 / s<0.16, quantizes to 8 buckets,
 * scores by count * (0.65 + s) * (1 - min(|v - 0.58|, 0.58) * 0.5), clamps s in [0.46, 0.82] & v in [0.44, 0.72].
 */
export function extractThemeColorFromSource(
    source: HTMLImageElement | HTMLCanvasElement | null,
): string {
    if (!source || typeof document === "undefined") return "#33CCBB";
    const sw = "naturalWidth" in source ? source.naturalWidth || source.width : source.width;
    const sh = "naturalHeight" in source ? source.naturalHeight || source.height : source.height;
    if (sw <= 0 || sh <= 0) return "#33CCBB";

    const scale = Math.min(1, 64 / Math.max(sw, sh));
    const tw = Math.max(1, Math.round(sw * scale));
    const th = Math.max(1, Math.round(sh * scale));
    const canvas = createCanvas(tw, th);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return "#33CCBB";
    ctx.drawImage(source, 0, 0, tw, th);
    const data = ctx.getImageData(0, 0, tw, th).data;

    const pixels: Array<[number, number, number]> = [];
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 64) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const [, s, v] = rgbToHsv(r, g, b);
        if (v < 0.12 || v > 0.94 || s < 0.16) continue;
        pixels.push([r, g, b]);
    }
    if (pixels.length === 0) return "#33CCBB";

    // Recursive median-cut into up to 8 buckets
    const buckets: Array<Array<[number, number, number]>> = [pixels];
    while (buckets.length < 8) {
        let splitIdx = -1;
        let maxRange = -1;
        let splitChan = 0;
        for (let bi = 0; bi < buckets.length; bi++) {
            const bkt = buckets[bi];
            if (bkt.length < 2) continue;
            for (let ch = 0; ch < 3; ch++) {
                let lo = 255;
                let hi = 0;
                for (const p of bkt) {
                    if (p[ch] < lo) lo = p[ch];
                    if (p[ch] > hi) hi = p[ch];
                }
                const range = hi - lo;
                if (range > maxRange) {
                    maxRange = range;
                    splitIdx = bi;
                    splitChan = ch;
                }
            }
        }
        if (splitIdx < 0 || maxRange <= 0) break;
        const target = buckets[splitIdx];
        target.sort((a, b) => a[splitChan] - b[splitChan]);
        const mid = Math.floor(target.length / 2);
        buckets.splice(splitIdx, 1, target.slice(0, mid), target.slice(mid));
    }

    let bestScore = -1;
    let bestHsv: [number, number, number] = [0.48, 0.7, 0.6];
    for (const bkt of buckets) {
        if (bkt.length === 0) continue;
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (const p of bkt) {
            sr += p[0];
            sg += p[1];
            sb += p[2];
        }
        const ar = sr / bkt.length;
        const ag = sg / bkt.length;
        const ab = sb / bkt.length;
        const [h, s, v] = rgbToHsv(ar, ag, ab);
        const score = bkt.length * (0.65 + s) * (1.0 - Math.min(Math.abs(v - 0.58), 0.58) * 0.5);
        if (score > bestScore) {
            bestScore = score;
            bestHsv = [h, s, v];
        }
    }

    const clampedS = Math.max(0.46, Math.min(0.82, bestHsv[1]));
    const clampedV = Math.max(0.44, Math.min(0.72, bestHsv[2]));
    const [r, g, b] = hsvToRgb(bestHsv[0], clampedS, clampedV);
    return rgbToHex(r, g, b);
}

/** Multiply existing alpha by mask alpha (capsule mask or circular mask). */
function applyAlphaMask(target: HTMLCanvasElement, mask: HTMLCanvasElement): void {
    const ctx = target.getContext("2d", { willReadFrequently: true });
    const mCtx = mask.getContext("2d", { willReadFrequently: true });
    if (!ctx || !mCtx) return;
    const w = target.width;
    const h = target.height;
    const tData = ctx.getImageData(0, 0, w, h);
    const mData = mCtx.getImageData(0, 0, w, h).data;
    const d = tData.data;
    for (let i = 3; i < d.length; i += 4) {
        d[i] = Math.round((d[i] * mData[i]) / 255);
    }
    ctx.putImageData(tData, 0, 0);
}

/** Fallback capsule clip path when mask sprite fails to load. */
function applyFallbackCapsuleMask(target: HTMLCanvasElement): void {
    const w = target.width;
    const h = target.height;
    const mask = createCanvas(w, h);
    const ctx = mask.getContext("2d");
    if (!ctx) return;
    const inset = 10;
    const r = h / 2;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(inset, 0, w - inset * 2, h, r);
    ctx.fill();
    applyAlphaMask(target, mask);
}

function drawGradientBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    color1: string,
    color2: string,
    angle: BgGradientAngle,
): void {
    let grad: CanvasGradient;
    if (angle === "horizontal") {
        grad = ctx.createLinearGradient(0, 0, width, 0);
    } else if (angle === "vertical") {
        grad = ctx.createLinearGradient(0, 0, 0, height);
    } else {
        // diagonal: t = 0.65*xs + 0.35*ys
        grad = ctx.createLinearGradient(0, 0, width * 0.85, height * 0.85);
    }
    grad.addColorStop(0, color1);
    grad.addColorStop(1, color2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
}

function drawFittedUploadBg(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    width: number,
    height: number,
    fit: BgFitMode,
    scale: number,
    offsetX: number,
    offsetY: number,
): void {
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (sw <= 0 || sh <= 0) return;

    let rw = width;
    let rh = height;
    if (fit === "stretch") {
        rw = Math.max(1, Math.round(width * scale));
        rh = Math.max(1, Math.round(height * scale));
    } else if (fit === "contain") {
        const s = Math.min(width / sw, height / sh) * scale;
        rw = Math.max(1, Math.round(sw * s));
        rh = Math.max(1, Math.round(sh * s));
    } else {
        const s = Math.max(width / sw, height / sh) * scale;
        rw = Math.max(1, Math.round(sw * s));
        rh = Math.max(1, Math.round(sh * s));
    }

    const px = Math.round((width - rw) / 2 + offsetX);
    const py = Math.round((height - rh) / 2 + offsetY);
    ctx.drawImage(img, px, py, rw, rh);
}

function overlayBgTexture(
    ctx: CanvasRenderingContext2D,
    texture: HTMLImageElement | null,
    width: number,
    height: number,
    opacity: number,
): void {
    if (!texture || opacity <= 0.005) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
    ctx.drawImage(texture, 0, 0, width, height);
    ctx.restore();
}

function mergeTwoBackgrounds(
    leftCanvas: HTMLCanvasElement,
    rightCanvas: HTMLCanvasElement,
    splitMode: SplitMode,
    splitPosition: number,
): HTMLCanvasElement {
    const w = leftCanvas.width;
    const h = leftCanvas.height;
    const out = createCanvas(w, h);
    const ctx = out.getContext("2d", { willReadFrequently: true });
    const lCtx = leftCanvas.getContext("2d", { willReadFrequently: true });
    const rCtx = rightCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || !lCtx || !rCtx) return leftCanvas;

    const splitX = Math.round(w * Math.max(0.2, Math.min(0.8, splitPosition)));
    if (splitMode === "sharp") {
        ctx.drawImage(leftCanvas, 0, 0, splitX, h, 0, 0, splitX, h);
        ctx.drawImage(rightCanvas, splitX, 0, w - splitX, h, splitX, 0, w - splitX, h);
        return out;
    }

    const lData = lCtx.getImageData(0, 0, w, h).data;
    const rData = rCtx.getImageData(0, 0, w, h).data;
    const outImg = ctx.createImageData(w, h);
    const dst = outImg.data;
    const feather = Math.max(16.0, w * 0.1);

    for (let y = 0; y < h; y++) {
        const skew = (y / Math.max(1, h - 1) - 0.5) * 24.0;
        const rowOff = y * w;
        for (let x = 0; x < w; x++) {
            let alphaRight = 0;
            if (splitMode === "diagonal") {
                alphaRight = Math.max(0, Math.min(1, (x - (splitX - skew) + 1.0) / 2.0));
            } else {
                alphaRight = Math.max(0, Math.min(1, (x - (splitX - feather / 2)) / feather));
            }
            const inv = 1 - alphaRight;
            const off = (rowOff + x) * 4;
            dst[off] = Math.round(lData[off] * inv + rData[off] * alphaRight);
            dst[off + 1] = Math.round(lData[off + 1] * inv + rData[off + 1] * alphaRight);
            dst[off + 2] = Math.round(lData[off + 2] * inv + rData[off + 2] * alphaRight);
            dst[off + 3] = Math.round(lData[off + 3] * inv + rData[off + 3] * alphaRight);
        }
    }
    ctx.putImageData(outImg, 0, 0);
    return out;
}

function cropCircleCanvas(img: HTMLImageElement | HTMLCanvasElement, size: number): HTMLCanvasElement {
    const sw = "naturalWidth" in img ? img.naturalWidth || img.width : img.width;
    const sh = "naturalHeight" in img ? img.naturalHeight || img.height : img.height;
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    ctx.restore();
    return canvas;
}

function trimTransparentCanvas(img: HTMLImageElement | HTMLCanvasElement): HTMLCanvasElement {
    const sw = "naturalWidth" in img ? img.naturalWidth || img.width : img.width;
    const sh = "naturalHeight" in img ? img.naturalHeight || img.height : img.height;
    const src = createCanvas(sw, sh);
    const ctx = src.getContext("2d", { willReadFrequently: true });
    if (!ctx) return src;
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    let minX = sw;
    let minY = sh;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
            if (data[(y * sw + x) * 4 + 3] > 0) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < minX || maxY < minY) return src;
    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    const out = createCanvas(cw, ch);
    const oCtx = out.getContext("2d");
    if (oCtx) oCtx.drawImage(src, minX, minY, cw, ch, 0, 0, cw, ch);
    return out;
}

function scaleToFitCanvas(
    src: HTMLImageElement | HTMLCanvasElement,
    maxW: number,
    maxH: number,
): HTMLCanvasElement {
    const sw = "naturalWidth" in src ? src.naturalWidth || src.width : src.width;
    const sh = "naturalHeight" in src ? src.naturalHeight || src.height : src.height;
    const ratio = Math.min(maxW / Math.max(1, sw), maxH / Math.max(1, sh));
    const dw = Math.max(1, Math.round(sw * ratio));
    const dh = Math.max(1, Math.round(sh * ratio));
    const out = createCanvas(dw, dh);
    const ctx = out.getContext("2d");
    if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(src, 0, 0, dw, dh);
    }
    return out;
}

function flipHorizontalCanvas(src: HTMLImageElement | HTMLCanvasElement): HTMLCanvasElement {
    const sw = "naturalWidth" in src ? src.naturalWidth || src.width : src.width;
    const sh = "naturalHeight" in src ? src.naturalHeight || src.height : src.height;
    const out = createCanvas(sw, sh);
    const ctx = out.getContext("2d");
    if (ctx) {
        ctx.translate(sw, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(src, 0, 0, sw, sh);
    }
    return out;
}

function scaleCanvas(src: HTMLCanvasElement, scaleOut: number): HTMLCanvasElement {
    if (scaleOut === 1) {
        const copy = createCanvas(src.width, src.height);
        copy.getContext("2d")?.drawImage(src, 0, 0);
        return copy;
    }
    const out = createCanvas(src.width * scaleOut, src.height * scaleOut);
    const ctx = out.getContext("2d");
    if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(src, 0, 0, out.width, out.height);
    }
    return out;
}

/**
 * Draws the rarity/special frame layer onto `ctx` (at 1x base coordinates).
 * Tier-1 standard frames (364x80 / 164x80) and narrow tier-1 special frames are offset at (8, 0).
 */
async function drawFrameLayer(params: {
    ctx: CanvasRenderingContext2D;
    width: number;
    height: number;
    slot: SlotKind;
    rarity: HonorRarity;
    frameKind: FrameKind;
    specialFrameName: string | null;
    specialFrameRegion: HonorRegion;
    source: AssetSourceType;
    strictOfficial: boolean;
    birthdayLevel: number;
}): Promise<void> {
    const {
        ctx,
        width,
        height,
        slot,
        rarity,
        frameKind,
        specialFrameName,
        specialFrameRegion,
        source,
        strictOfficial,
        birthdayLevel,
    } = params;

    if (frameKind === "none") return;

    let frameImg: HTMLImageElement | null = null;
    let resolvedTier: number = RARITY_INDEX[rarity];

    if (frameKind === "white") {
        frameImg = await loadWhiteFrame(slot, source);
        resolvedTier = slot === "sub" ? 1 : 0;
    } else if (frameKind === "special" && specialFrameName) {
        const loaded = await loadSpecialFrame(
            specialFrameName,
            rarity,
            slot,
            specialFrameRegion,
            source,
            strictOfficial,
        );
        if (loaded) {
            frameImg = loaded.image;
            resolvedTier = loaded.tier;
        } else {
            frameImg = await loadStandardFrame(rarity, slot, source);
        }
    } else {
        frameImg = await loadStandardFrame(rarity, slot, source);
    }

    if (frameImg) {
        const fw = frameImg.naturalWidth || frameImg.width;
        const fh = frameImg.naturalHeight || frameImg.height;
        const drawX = resolvedTier === 1 && fw < width ? 8 : 0;
        const drawW = fw < width ? fw : width;
        const drawH = fh === height ? fh : height;
        ctx.drawImage(frameImg, drawX, 0, drawW, drawH);
    }

    // Birthday flower level icons
    if (
        frameKind === "special"
        && specialFrameName
        && specialFrameName.startsWith("honor_frame_birthday")
        && birthdayLevel > 0
    ) {
        const flower = await loadBirthdayLevelIcon(
            specialFrameName,
            rarity,
            specialFrameRegion,
            source,
            strictOfficial,
        );
        if (flower) {
            const count = Math.min(Math.max(birthdayLevel, 1), 10);
            const iconSize = 18;
            const startX = Math.floor(width / 2 - (iconSize * count) / 2);
            const y = height - iconSize;
            for (let i = 0; i < count; i++) {
                ctx.drawImage(flower, startX + i * iconSize, y, iconSize, iconSize);
            }
        }
    }
}

/**
 * Draws CR180+ golden note medal at Unity UIPartsHonorMedal prefab coordinates:
 * top-left (0, 0), main 64x72 / sub 52x58.
 */
async function drawMedalLayer(
    ctx: CanvasRenderingContext2D,
    slot: SlotKind,
    tier: number,
    source: AssetSourceType,
): Promise<void> {
    const medal = await loadMedalSprite(tier, source);
    if (!medal) return;
    const box = HONOR_MEDAL_BOX[slot];
    ctx.drawImage(medal, box.x, box.y, box.width, box.height);
}

/**
 * Draws level stars at (50 + 16*i, 61) with cyclic count ((level - 1) % 10) + 1 for Lv 11..20.
 */
async function drawLevelStars(
    ctx: CanvasRenderingContext2D,
    level: number,
    source: AssetSourceType,
): Promise<void> {
    if (level <= 0) return;
    const lv = ((level - 1) % 10) + 1;
    const darkCount = Math.max(0, lv - 5);
    const total = Math.min(lv, 5);

    const [lightStar, darkStar] = await Promise.all([
        loadLevelStar(false, source),
        darkCount > 0 ? loadLevelStar(true, source) : Promise.resolve(null),
    ]);

    for (let i = 0; i < total; i++) {
        const icon = i < darkCount ? (darkStar ?? lightStar) : lightStar;
        if (icon) {
            ctx.drawImage(icon, 50 + 16 * i, 61, 16, 16);
        }
    }
}

/**
 * Draws FC/AP scroll and white 22px count at (215, 3) main / (37, 3) sub.
 */
async function drawFcapOverlay(
    ctx: CanvasRenderingContext2D,
    slot: SlotKind,
    scrollAsset: string | null,
    fcapValue: string,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<void> {
    const isMain = slot === "main";
    const offset = isMain ? 215 : 37;
    const scroll = await loadFcapScroll(scrollAsset || DEFAULT_FCAP_SCROLL_ASSET, region, source);
    if (scroll) {
        ctx.drawImage(scroll, offset, 3, scroll.naturalWidth || 101, scroll.naturalHeight || 75);
    }

    const valueText = fcapValue.trim();
    if (!valueText) return;
    const fontFamily = await ensureRodinDbFont(source);
    ctx.save();
    ctx.font = `700 22px ${fontFamily}`;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    // Baseline 67 aligns with Pillow anchor="la" at y=46 with 22px Rodin DB.
    ctx.fillText(valueText, offset + 50, 67);
    ctx.restore();
}

/**
 * Resolves either an official word PNG asset or renders custom fitted typography at `scaleOut`.
 */
async function resolveWordCanvas(params: {
    word: WordConfig;
    rarity: HonorRarity;
    slot: SlotKind;
    scaleOut: number;
    source: AssetSourceType;
}): Promise<HTMLCanvasElement | null> {
    const { word, rarity, slot, scaleOut, source } = params;
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    const isMain = slot === "main";

    if (word.official_word_asset) {
        const assetImg = await loadOfficialWordAsset(
            word.official_word_asset,
            word.official_word_kind,
            rarity,
            word.official_word_tier,
            word.official_word_region,
            source,
        );
        if (assetImg) {
            const out = createCanvas(width * scaleOut, height * scaleOut);
            const ctx = out.getContext("2d");
            if (ctx) {
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = "high";
                if (isMain) {
                    const iw = assetImg.naturalWidth || assetImg.width;
                    const ih = assetImg.naturalHeight || assetImg.height;
                    const px = Math.round(width / 2 - iw / 2 + word.offset_x);
                    const py = Math.round(height / 2 - ih / 2 + word.offset_y);
                    ctx.drawImage(assetImg, px * scaleOut, py * scaleOut, iw * scaleOut, ih * scaleOut);
                } else {
                    const trimmed = trimTransparentCanvas(assetImg);
                    const fitted = scaleToFitCanvas(trimmed, 150 * scaleOut, 62 * scaleOut);
                    const px = Math.round((out.width - fitted.width) / 2);
                    const py = Math.round((out.height - fitted.height) / 2);
                    ctx.drawImage(fitted, px, py);
                }
            }
            return out;
        }
    }

    if (!word.text.trim()) return null;

    const effectiveWord: WordConfig = isMain
        ? word
        : {
            ...word,
            center_x: 90,
            max_width: Math.min(word.max_width, 136),
            font_size: word.font_size ?? 15.5,
        };

    return renderWordLayerCanvas({
        word: effectiveWord,
        rarity,
        width,
        height,
        scaleOut,
        assetSource: source,
    });
}

async function buildBondsSideBackground(
    side: BondsSideConfig,
    slot: SlotKind,
    texture: HTMLImageElement | null,
    avatarForColor: HTMLImageElement | HTMLCanvasElement | null,
): Promise<HTMLCanvasElement> {
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;

    if (side.bg_type === "upload") {
        const up = await loadUploadedImage(side.bg_upload_id);
        if (up) {
            drawFittedUploadBg(ctx, up, width, height, "cover", 1, 0, 0);
            overlayBgTexture(ctx, texture, width, height, side.bg_texture_opacity * 0.4);
            return canvas;
        }
    }

    if (side.bg_type === "solid") {
        ctx.fillStyle = side.bg_color;
        ctx.fillRect(0, 0, width, height);
        overlayBgTexture(ctx, texture, width, height, side.bg_texture_opacity);
        return canvas;
    }

    if (side.bg_type === "gradient") {
        drawGradientBackground(ctx, width, height, side.bg_color, side.bg_color_2, "vertical");
        overlayBgTexture(ctx, texture, width, height, side.bg_texture_opacity);
        return canvas;
    }

    if (side.bg_type === "auto_avatar") {
        const themeColor = extractThemeColorFromSource(avatarForColor);
        ctx.fillStyle = themeColor;
        ctx.fillRect(0, 0, width, height);
        overlayBgTexture(ctx, texture, width, height, side.bg_texture_opacity);
        return canvas;
    }

    // Default "character": authentic client composition (character color + white oblique pattern).
    const cid = side.bg_character_id ?? characterUnitToBaseId(side.character_unit_id);
    ctx.fillStyle = getCharacterColor(cid);
    ctx.fillRect(0, 0, width, height);
    overlayBgTexture(ctx, texture, width, height, 1.0);
    return canvas;
}

async function loadBondsSideSource(
    side: BondsSideConfig,
    source: AssetSourceType,
): Promise<HTMLImageElement | HTMLCanvasElement | null> {
    if (side.source_type === "none") return null;
    if (side.source_type === "character") {
        return loadBondsCharacterSd(side.character_unit_id, "jp", source);
    }
    if (side.source_type === "blank_stamp") {
        const fallbackCid = side.bg_character_id ?? characterUnitToBaseId(side.character_unit_id);
        const path = side.blank_stamp_path || getDefaultBlankStampPath(fallbackCid);
        const url = getBlankStampUrl(path);
        const raw = await loadCorsImage(url);
        if (!raw) return null;
        return (
            preprocessStickerImage(raw, {
                stripWhiteOutline: side.strip_white_outline ?? true,
                autoTrim: side.auto_trim ?? true,
                cacheKey: url,
            }) ?? raw
        );
    }
    if (side.source_type === "upload") {
        const raw = await loadUploadedImage(side.upload_id);
        if (!raw) return null;
        if (!side.circle_crop && (side.strip_white_outline || side.auto_trim)) {
            return (
                preprocessStickerImage(raw, {
                    stripWhiteOutline: Boolean(side.strip_white_outline),
                    autoTrim: side.auto_trim,
                    cacheKey: side.upload_id ? `upload:${side.upload_id}` : undefined,
                }) ?? raw
            );
        }
        return raw;
    }
    return null;
}

async function drawBondsSideAvatar(params: {
    ctx: CanvasRenderingContext2D;
    side: BondsSideConfig;
    isLeft: boolean;
    slot: SlotKind;
    splitMode: SplitMode;
    splitPosition: number;
    source: AssetSourceType;
    preloadedSource: HTMLImageElement | HTMLCanvasElement | null;
}): Promise<void> {
    const { ctx, side, isLeft, slot, splitMode, splitPosition, source, preloadedSource } = params;
    if (side.source_type === "none") return;

    const { width: w, height: h } = HONOR_CANVAS_SIZE[slot];
    const isMain = slot === "main";
    const mid = Math.round(w * Math.max(0.2, Math.min(0.8, splitPosition)));

    let spriteCanvas: HTMLCanvasElement | null = null;
    let drawX = 0;
    let drawY = 0;

    if (side.source_type === "character") {
        const img = preloadedSource ?? (await loadBondsCharacterSd(side.character_unit_id, "jp", source));
        if (!img) return;
        let working: HTMLImageElement | HTMLCanvasElement = img;
        if (side.flip_x) working = flipHorizontalCanvas(working);
        const origW = "naturalWidth" in working ? working.naturalWidth || working.width : working.width;
        const origH = "naturalHeight" in working ? working.naturalHeight || working.height : working.height;
        const targetW = Math.max(1, Math.round(origW * 0.8 * side.scale));
        const targetH = Math.max(1, Math.round(origH * 0.8 * side.scale));
        spriteCanvas = createCanvas(targetW, targetH);
        const sCtx = spriteCanvas.getContext("2d");
        if (sCtx) {
            sCtx.imageSmoothingEnabled = true;
            sCtx.imageSmoothingQuality = "high";
            sCtx.drawImage(working, 0, 0, targetW, targetH);
        }

        const offsetToMid = isMain ? 120 : 30;
        const scaleXRatio = isMain ? 1.0 : 0.55;
        const faceX = Math.round(
            (isLeft ? w / 2 - offsetToMid : w / 2 + offsetToMid) + side.offset_x * scaleXRatio,
        );
        drawX = Math.round(faceX - targetW / 2);
        drawY = Math.round(h - targetH + side.offset_y);
    } else if (side.source_type === "blank_stamp") {
        const resolved = preloadedSource ?? (await loadBondsSideSource(side, source));
        if (!resolved) return;
        let working: HTMLImageElement | HTMLCanvasElement = resolved;
        if (side.flip_x) working = flipHorizontalCanvas(working);

        const maxW = Math.max(8, Math.round((isMain ? 124 : 92) * side.scale));
        const maxH = Math.max(8, Math.round((isMain ? 92 : 82) * side.scale));
        spriteCanvas = scaleToFitCanvas(working, maxW, maxH);

        const offsetToMid = isMain ? 120 : 36;
        const scaleXRatio = isMain ? 1.0 : 0.55;
        const centerX = Math.round(
            (isLeft ? w / 2 - offsetToMid : w / 2 + offsetToMid) + side.offset_x * scaleXRatio,
        );
        const centerY = Math.round((isMain ? 38 : 39) + side.offset_y);
        drawX = Math.round(centerX - spriteCanvas.width / 2);
        drawY = Math.round(centerY - spriteCanvas.height / 2);
    } else if (side.source_type === "upload") {
        const resolved = preloadedSource ?? (await loadBondsSideSource(side, source));
        if (!resolved) return;
        let working: HTMLImageElement | HTMLCanvasElement = resolved;
        if (side.flip_x) working = flipHorizontalCanvas(working);

        if (side.circle_crop) {
            const baseSize = isMain ? 70 : 58;
            spriteCanvas = cropCircleCanvas(working, Math.max(4, Math.round(baseSize * side.scale)));
        } else {
            const maxW = (isMain ? 110 : 72) * side.scale;
            const maxH = 76 * side.scale;
            spriteCanvas = scaleToFitCanvas(working, maxW, maxH);
        }

        const sw = spriteCanvas.width;
        const sh = spriteCanvas.height;
        const defaultX = isLeft
            ? (isMain ? 38 : 18)
            : w - (isMain ? 38 : 18) - sw;
        const scaleXRatio = isMain ? 1.0 : 0.55;
        drawX = Math.round(defaultX + side.offset_x * scaleXRatio);
        drawY = Math.round((h - sh) / 2 + side.offset_y);
    }

    if (!spriteCanvas) return;

    ctx.save();
    if (side.clip_center) {
        ctx.beginPath();
        if (splitMode === "diagonal") {
            const topSplit = mid + 12;
            const botSplit = mid - 12;
            if (isLeft) {
                ctx.moveTo(0, 0);
                ctx.lineTo(topSplit, 0);
                ctx.lineTo(botSplit, h);
                ctx.lineTo(0, h);
            } else {
                ctx.moveTo(topSplit, 0);
                ctx.lineTo(w, 0);
                ctx.lineTo(w, h);
                ctx.lineTo(botSplit, h);
            }
            ctx.closePath();
        } else if (isLeft) {
            ctx.rect(0, 0, mid, h);
        } else {
            ctx.rect(mid, 0, w - mid, h);
        }
        ctx.clip();
    }
    ctx.drawImage(spriteCanvas, drawX, drawY);
    ctx.restore();
}

export async function renderBondsHonorLayered(
    config: BondsRenderConfig,
    source: AssetSourceType,
    strictOfficial = false,
): Promise<LayeredRenderResult> {
    const slot = config.slot;
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    const scaleOut = Math.max(1, Math.min(4, Math.round(config.scale_out)));

    const [texture, maskCanvas, leftSource, rightSource] = await Promise.all([
        loadBgTexture(slot, source),
        loadHonorMaskCanvas(slot, source),
        loadBondsSideSource(config.left, source),
        loadBondsSideSource(config.right, source),
    ]);

    const [leftBg, rightBg] = await Promise.all([
        buildBondsSideBackground(config.left, slot, texture, leftSource),
        buildBondsSideBackground(config.right, slot, texture, rightSource),
    ]);

    const degreeBase1x = mergeTwoBackgrounds(leftBg, rightBg, config.split_mode, config.split_position);
    const baseCtx = degreeBase1x.getContext("2d");
    if (baseCtx) {
        await drawBondsSideAvatar({
            ctx: baseCtx,
            side: config.left,
            isLeft: true,
            slot,
            splitMode: config.split_mode,
            splitPosition: config.split_position,
            source,
            preloadedSource: leftSource,
        });
        await drawBondsSideAvatar({
            ctx: baseCtx,
            side: config.right,
            isLeft: false,
            slot,
            splitMode: config.split_mode,
            splitPosition: config.split_position,
            source,
            preloadedSource: rightSource,
        });
    }

    if (maskCanvas) {
        applyAlphaMask(degreeBase1x, maskCanvas);
    } else {
        applyFallbackCapsuleMask(degreeBase1x);
    }

    // Frame at 1x
    const framed1x = scaleCanvas(degreeBase1x, 1);
    const framedCtx = framed1x.getContext("2d");
    if (framedCtx) {
        await drawFrameLayer({
            ctx: framedCtx,
            width,
            height,
            slot,
            rarity: config.rarity,
            frameKind: config.frame_kind,
            specialFrameName: config.special_frame_name,
            specialFrameRegion: config.special_frame_region,
            source,
            strictOfficial,
            birthdayLevel: 0,
        });
    }

    const shouldDrawWord = slot === "main" || config.show_word_on_sub;
    const rankOverlay1x = createCanvas(width, height);
    let wordScaled: HTMLCanvasElement | null = null;

    if (shouldDrawWord) {
        wordScaled = await resolveWordCanvas({
            word: config.word,
            rarity: config.rarity,
            slot,
            scaleOut,
            source,
        });
        if (wordScaled) {
            const rCtx = rankOverlay1x.getContext("2d");
            if (rCtx) {
                rCtx.imageSmoothingEnabled = true;
                rCtx.imageSmoothingQuality = "high";
                rCtx.drawImage(wordScaled, 0, 0, width, height);
            }
        }
    }

    const finalCanvas = scaleCanvas(framed1x, scaleOut);
    const finalCtx = finalCanvas.getContext("2d");
    if (finalCtx) {
        if (wordScaled) {
            finalCtx.drawImage(wordScaled, 0, 0, finalCanvas.width, finalCanvas.height);
        }
        if (config.show_stars && config.level > 0) {
            const stars1x = createCanvas(width, height);
            const stCtx = stars1x.getContext("2d");
            if (stCtx) {
                await drawLevelStars(stCtx, config.level, source);
                finalCtx.drawImage(stars1x, 0, 0, finalCanvas.width, finalCanvas.height);
            }
        }
    }

    return { finalCanvas, degreeBase1x, rankOverlay1x };
}

async function resolveCustomSprite(
    sprite: CustomSpriteConfig,
    slot: SlotKind,
    source: AssetSourceType,
): Promise<{ canvas: HTMLCanvasElement; rawForColor: HTMLImageElement | HTMLCanvasElement } | null> {
    if (!sprite.enabled) return null;
    const isMain = slot === "main";
    const activeScale = isMain
        ? sprite.scale
        : sprite.sub_auto_center
            ? sprite.scale
            : sprite.sub_scale;

    let rawImg: HTMLImageElement | null = null;
    let cacheKey: string | undefined;

    if (sprite.source_type === "blank_stamp") {
        const path = sprite.blank_stamp_path || getDefaultBlankStampPath(21);
        const url = getBlankStampUrl(path);
        rawImg = await loadCorsImage(url);
        cacheKey = url;
    } else if (sprite.source_type === "character") {
        rawImg = await loadBondsCharacterSd(sprite.character_unit_id, "jp", source);
    } else if (sprite.source_type === "upload") {
        rawImg = await loadUploadedImage(sprite.upload_id);
        cacheKey = sprite.upload_id ? `upload:${sprite.upload_id}` : undefined;
    }

    if (!rawImg) return null;

    let working: HTMLImageElement | HTMLCanvasElement = rawImg;
    if (sprite.source_type === "blank_stamp") {
        const processed = preprocessStickerImage(rawImg, {
            stripWhiteOutline: sprite.strip_white_outline,
            autoTrim: sprite.auto_trim,
            cacheKey,
        });
        if (processed) working = processed;
    } else if (sprite.source_type === "upload") {
        if (sprite.strip_white_outline || sprite.auto_trim) {
            const processed = preprocessStickerImage(rawImg, {
                stripWhiteOutline: sprite.strip_white_outline,
                autoTrim: sprite.auto_trim,
                cacheKey,
            });
            if (processed) working = processed;
        }
    }

    const rawForColor = working;
    if (sprite.flip_x) working = flipHorizontalCanvas(working);

    let sized: HTMLCanvasElement;
    if (sprite.source_type === "blank_stamp") {
        const maxW = Math.round((isMain ? 136 : 132) * activeScale);
        const maxH = Math.round(96 * activeScale);
        sized = scaleToFitCanvas(working, maxW, maxH);
    } else if (sprite.source_type === "character") {
        const targetH = Math.max(4, Math.round(78 * activeScale));
        const sw = "naturalWidth" in working ? working.naturalWidth || working.width : working.width;
        const sh = "naturalHeight" in working ? working.naturalHeight || working.height : working.height;
        const targetW = Math.max(4, Math.round((sw / Math.max(1, sh)) * targetH));
        sized = createCanvas(targetW, targetH);
        const ctx = sized.getContext("2d");
        if (ctx) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(working, 0, 0, targetW, targetH);
        }
    } else {
        if (sprite.circle_crop) {
            const d = Math.max(8, Math.round((isMain ? 72 : 68) * activeScale));
            sized = cropCircleCanvas(working, d);
        } else {
            sized = scaleToFitCanvas(working, (isMain ? 142 : 136) * activeScale, 78 * activeScale);
        }
    }

    return { canvas: sized, rawForColor };
}

function drawCustomSpriteOnCanvas(
    ctx: CanvasRenderingContext2D,
    spriteCanvas: HTMLCanvasElement,
    cfg: CustomSpriteConfig,
    slot: SlotKind,
): void {
    const isMain = slot === "main";
    const cx = isMain ? cfg.x : cfg.sub_auto_center ? 90 : cfg.sub_x;
    const cy = isMain
        ? cfg.y
        : cfg.sub_auto_center
            ? (cfg.source_type === "blank_stamp" ? 38 : 40)
            : cfg.sub_y;
    const px = Math.round(cx - spriteCanvas.width / 2);
    const py = Math.round(cy - spriteCanvas.height / 2);
    ctx.drawImage(spriteCanvas, px, py);
}

export async function renderCustomPlateLayered(
    config: CustomPlateRenderConfig,
    source: AssetSourceType,
): Promise<LayeredRenderResult> {
    const slot = config.slot;
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    const isMain = slot === "main";
    const scaleOut = Math.max(1, Math.min(4, Math.round(config.scale_out)));

    const [texture, maskCanvas, mainSpriteRes, secSpriteRes] = await Promise.all([
        loadBgTexture(slot, source),
        loadHonorMaskCanvas(slot, source),
        resolveCustomSprite(config.sprite, slot, source),
        resolveCustomSprite(config.secondary_sprite, slot, source),
    ]);

    const degreeBase1x = createCanvas(width, height);
    const baseCtx = degreeBase1x.getContext("2d");
    let usedOfficialNativeBg = false;

    if (baseCtx) {
        if (config.bg_type === "official_style_1" || config.bg_type === "official_style_2") {
            const styleIdx: 1 | 2 = config.bg_type === "official_style_2" ? 2 : 1;
            const styleImg = await loadSingleStyleBackground(styleIdx, config.bg_character_id, slot, source);
            if (styleImg) {
                baseCtx.drawImage(styleImg, 0, 0, width, height);
                usedOfficialNativeBg = true;
            } else {
                baseCtx.fillStyle = getCharacterColor(config.bg_character_id);
                baseCtx.fillRect(0, 0, width, height);
                overlayBgTexture(baseCtx, texture, width, height, 1.0);
            }
        } else if (config.bg_type === "official_honor" && config.official_bg_asset) {
            const bgImg = await loadOfficialHonorBg(
                config.official_bg_asset,
                config.official_bg_is_rank_match,
                slot,
                config.official_bg_region,
                source,
            );
            if (bgImg) {
                baseCtx.drawImage(bgImg, 0, 0, width, height);
                usedOfficialNativeBg = true;
            } else {
                baseCtx.fillStyle = config.bg_color;
                baseCtx.fillRect(0, 0, width, height);
            }
        } else if (config.bg_type === "upload") {
            const up = await loadUploadedImage(config.bg_upload_id);
            if (up) {
                drawFittedUploadBg(
                    baseCtx,
                    up,
                    width,
                    height,
                    config.bg_fit,
                    config.bg_scale,
                    isMain ? config.bg_offset_x : config.bg_offset_x * 0.5,
                    config.bg_offset_y,
                );
                overlayBgTexture(baseCtx, texture, width, height, config.bg_texture_opacity * 0.35);
            } else {
                baseCtx.fillStyle = config.bg_color;
                baseCtx.fillRect(0, 0, width, height);
                overlayBgTexture(baseCtx, texture, width, height, config.bg_texture_opacity);
            }
        } else if (config.bg_type === "gradient") {
            drawGradientBackground(
                baseCtx,
                width,
                height,
                config.bg_color,
                config.bg_color_2,
                config.bg_gradient_angle,
            );
            overlayBgTexture(baseCtx, texture, width, height, config.bg_texture_opacity);
        } else if (config.bg_type === "auto_sprite") {
            const themeColor = extractThemeColorFromSource(mainSpriteRes?.rawForColor ?? null);
            baseCtx.fillStyle = themeColor;
            baseCtx.fillRect(0, 0, width, height);
            overlayBgTexture(baseCtx, texture, width, height, config.bg_texture_opacity);
        } else if (config.bg_type === "solid") {
            baseCtx.fillStyle = config.bg_color;
            baseCtx.fillRect(0, 0, width, height);
            overlayBgTexture(baseCtx, texture, width, height, config.bg_texture_opacity);
        } else {
            // character
            baseCtx.fillStyle = getCharacterColor(config.bg_character_id);
            baseCtx.fillRect(0, 0, width, height);
            overlayBgTexture(baseCtx, texture, width, height, 1.0);
        }

        // Foreground sprites (secondary first, then primary)
        if (secSpriteRes) {
            drawCustomSpriteOnCanvas(baseCtx, secSpriteRes.canvas, config.secondary_sprite, slot);
        }
        if (mainSpriteRes) {
            drawCustomSpriteOnCanvas(baseCtx, mainSpriteRes.canvas, config.sprite, slot);
        }
    }

    const hasForegroundSprites = Boolean(mainSpriteRes || secSpriteRes);
    const shouldApplyMask = config.apply_mask && !(usedOfficialNativeBg && !hasForegroundSprites);
    if (shouldApplyMask) {
        if (maskCanvas) {
            applyAlphaMask(degreeBase1x, maskCanvas);
        } else {
            applyFallbackCapsuleMask(degreeBase1x);
        }
    }

    // Rank ribbon layer (1x)
    const rankRibbon1x = createCanvas(width, height);
    if (config.official_rank_asset) {
        const rankImg = await loadOfficialHonorRank(
            config.official_rank_asset,
            config.official_rank_is_rank_match,
            slot,
            config.official_rank_region,
            source,
        );
        if (rankImg) {
            const rCtx = rankRibbon1x.getContext("2d");
            if (rCtx) {
                const rw = rankImg.naturalWidth || rankImg.width;
                const rh = rankImg.naturalHeight || rankImg.height;
                let bx = 0;
                let by = 0;
                if (config.official_rank_is_rank_match) {
                    bx = isMain ? 190 : 17;
                    by = isMain ? 0 : 42;
                } else {
                    const isFull =
                        (rw >= width - 8 && rh >= height - 8)
                        || (config.official_rank_asset.includes("event") && config.official_rank_asset.includes("top"));
                    if (isFull) {
                        bx = 0;
                        by = 0;
                    } else {
                        bx = isMain ? 190 : 34;
                        by = isMain ? 0 : 42;
                    }
                }
                rCtx.drawImage(
                    rankImg,
                    Math.round(bx + config.official_rank_offset_x),
                    Math.round(by + config.official_rank_offset_y),
                    rw,
                    rh,
                );
            }
        }
    }

    // Word layer (at scaleOut for razor-sharp 2x/4x exports)
    const shouldDrawWord = isMain || config.show_word_on_sub;
    const wordScaled = shouldDrawWord
        ? await resolveWordCanvas({
            word: config.word,
            rarity: config.rarity,
            slot,
            scaleOut,
            source,
        })
        : null;

    // ZIP rank_main/sub = rank ribbon + word at 1x
    const rankOverlay1x = scaleCanvas(rankRibbon1x, 1);
    if (wordScaled) {
        const roCtx = rankOverlay1x.getContext("2d");
        if (roCtx) {
            roCtx.imageSmoothingEnabled = true;
            roCtx.imageSmoothingQuality = "high";
            roCtx.drawImage(wordScaled, 0, 0, width, height);
        }
    }

    // Frame + Rank + Post overlays (Medal -> Stars / FCAP)
    const frameLayer1x = createCanvas(width, height);
    const fCtx = frameLayer1x.getContext("2d");
    if (fCtx) {
        await drawFrameLayer({
            ctx: fCtx,
            width,
            height,
            slot,
            rarity: config.rarity,
            frameKind: config.frame_kind,
            specialFrameName: config.special_frame_name,
            specialFrameRegion: config.special_frame_region,
            source,
            strictOfficial: false,
            birthdayLevel: config.level_display === "birthday" ? config.level : 0,
        });
    }

    const postOverlay1x = createCanvas(width, height);
    const pCtx = postOverlay1x.getContext("2d");
    if (pCtx) {
        if (config.level_display === "fcap") {
            await drawFcapOverlay(
                pCtx,
                slot,
                config.fcap_scroll_asset,
                config.fcap_value,
                config.official_bg_region,
                source,
            );
        } else if (config.level_display === "stars") {
            const showMedal = config.show_medal || config.level >= 11;
            if (showMedal) {
                const medalTier = Math.max(1, config.medal_tier || Math.min(9, Math.floor((Math.max(11, config.level) - 1) / 10)));
                await drawMedalLayer(pCtx, slot, medalTier, source);
            }
            if (config.level > 0) {
                await drawLevelStars(pCtx, config.level, source);
            }
        } else if (config.show_medal) {
            await drawMedalLayer(pCtx, slot, Math.max(1, config.medal_tier), source);
        }
    }

    // Compose final at scaleOut obeying word_above_frame strictly!
    const finalCanvas = scaleCanvas(degreeBase1x, scaleOut);
    const finalCtx = finalCanvas.getContext("2d");
    if (finalCtx) {
        finalCtx.imageSmoothingEnabled = true;
        finalCtx.imageSmoothingQuality = "high";
        if (!config.word_above_frame) {
            // Single-character official order: base -> word (crisp vector) -> frame -> rank -> medal -> stars
            if (wordScaled) {
                finalCtx.drawImage(wordScaled, 0, 0, finalCanvas.width, finalCanvas.height);
            }
            const top1x = createCanvas(width, height);
            const tCtx = top1x.getContext("2d");
            if (tCtx) {
                tCtx.drawImage(frameLayer1x, 0, 0);
                tCtx.drawImage(rankRibbon1x, 0, 0);
                tCtx.drawImage(postOverlay1x, 0, 0);
                finalCtx.drawImage(top1x, 0, 0, finalCanvas.width, finalCanvas.height);
            }
        } else {
            // WL/Event order: base -> frame -> rank -> word (crisp vector) -> post_overlay
            const mid1x = createCanvas(width, height);
            const mCtx = mid1x.getContext("2d");
            if (mCtx) {
                mCtx.drawImage(frameLayer1x, 0, 0);
                mCtx.drawImage(rankRibbon1x, 0, 0);
                finalCtx.drawImage(mid1x, 0, 0, finalCanvas.width, finalCanvas.height);
            }
            if (wordScaled) {
                finalCtx.drawImage(wordScaled, 0, 0, finalCanvas.width, finalCanvas.height);
            }
            finalCtx.drawImage(postOverlay1x, 0, 0, finalCanvas.width, finalCanvas.height);
        }
    }

    return { finalCanvas, degreeBase1x, rankOverlay1x };
}

export async function renderOfficialHonorLayered(
    config: OfficialRenderConfig,
    source: AssetSourceType,
): Promise<LayeredRenderResult> {
    const [master, jpStyles] = await Promise.all([
        loadRegionHonorMaster(config.region),
        loadJpStyleMaster(),
    ]);
    const slot = config.slot;
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    const isMain = slot === "main";
    const scaleOut = Math.max(1, Math.min(4, Math.round(config.scale_out)));

    if (config.profile_honor_type === "bonds") {
        const bh = master.bondsHonorById.get(config.honor_id);
        if (!bh) {
            const empty = createCanvas(width * scaleOut, height * scaleOut);
            return { finalCanvas: empty, degreeBase1x: createCanvas(width, height), rankOverlay1x: createCanvas(width, height) };
        }
        const resolvedUnits = resolveOfficialBondsUnitIds(
            bh.gameCharacterUnitId1,
            bh.gameCharacterUnitId2,
            config.bonds_honor_view_type,
        );
        const words = master.bondsWordsByGroup.get(bh.bondsGroupId) ?? [];
        const selectedWord =
            (config.bonds_honor_word_id
                ? words.find((w) => w.id === config.bonds_honor_word_id)
                : undefined) ?? words[0];

        const rarity: HonorRarity =
            config.rarity_override
            ?? (bh.honorRarity === "low" || bh.honorRarity === "middle" || bh.honorRarity === "high" || bh.honorRarity === "highest"
                ? bh.honorRarity
                : "low");

        const defaultAsset = (() => {
            const c1 = String(characterUnitToBaseId(bh.gameCharacterUnitId1)).padStart(2, "0");
            const c2 = String(characterUnitToBaseId(bh.gameCharacterUnitId2)).padStart(2, "0");
            const rev =
                config.bonds_honor_view_type === "reverse"
                || config.bonds_honor_view_type === "unit_virtual_singer_reverse";
            const orderPair = rev ? `${c2}${c1}` : `${c1}${c2}`;
            return `honorname_${c1}${c2}_default_${orderPair}`;
        })();

        const bondsCfg: BondsRenderConfig = {
            ...cloneConfig(DEFAULT_BONDS_CONFIG),
            slot,
            rarity,
            level: config.honor_level,
            show_stars: config.honor_level > 0,
            left: {
                ...cloneConfig(DEFAULT_BONDS_CONFIG.left),
                character_unit_id: resolvedUnits.leftUnitId,
                bg_character_id: resolvedUnits.leftBgCid,
            },
            right: {
                ...cloneConfig(DEFAULT_BONDS_CONFIG.right),
                character_unit_id: resolvedUnits.rightUnitId,
                bg_character_id: resolvedUnits.rightBgCid,
            },
            word: config.custom_word_override
                ? cloneConfig(config.custom_word_override)
                : {
                    ...cloneConfig(DEFAULT_BONDS_WORD),
                    text: selectedWord?.name ?? bh.name,
                    engine: config.region === "cn" ? "cn" : "jp",
                    official_word_asset: selectedWord?.assetbundleName || defaultAsset,
                    official_word_kind: "bonds",
                    official_word_region: config.region,
                },
            scale_out: scaleOut,
        };
        return renderBondsHonorLayered(bondsCfg, source, true);
    }

    // Normal official honor
    const honor = master.honorById.get(config.honor_id);
    if (!honor) {
        const empty = createCanvas(width * scaleOut, height * scaleOut);
        return { finalCanvas: empty, degreeBase1x: createCanvas(width, height), rankOverlay1x: createCanvas(width, height) };
    }
    const group = master.honorGroupById.get(honor.groupId);
    const levels = honor.levels ?? [];
    const lvRow =
        levels.find((l) => l.level === config.honor_level)
        ?? levels[levels.length - 1];

    const rawRarity = config.rarity_override ?? lvRow?.honorRarity ?? honor.honorRarity ?? "low";
    const rarity: HonorRarity =
        rawRarity === "low" || rawRarity === "middle" || rawRarity === "high" || rawRarity === "highest"
            ? rawRarity
            : "low";
    const assetName = lvRow?.assetbundleName || honor.assetbundleName || "";
    const gtype = group?.honorType ?? "";
    const isRankMatch = gtype === "rank_match";
    const isChar = gtype === "character" && honor.groupId >= 1 && honor.groupId <= 26;

    // JP 7.x CR180+ automatic style 2 + oshi word resolution
    let bgStyleRow = config.honor_background_id
        ? jpStyles.singleBackgroundById.get(config.honor_background_id) ?? null
        : null;
    let wordStyleRow = config.honor_word_id
        ? jpStyles.singleWordById.get(config.honor_word_id) ?? null
        : null;

    if (isChar && rarity === "highest") {
        const charBgs = jpStyles.singleBackgroundsByChar.get(honor.groupId) ?? [];
        const charWords = jpStyles.singleWordsByChar.get(honor.groupId) ?? [];
        if (config.region === "jp" && config.honor_level >= 11 && !bgStyleRow && !wordStyleRow) {
            bgStyleRow = charBgs[1] ?? charBgs[0] ?? null;
            wordStyleRow = charWords[1] ?? charWords[0] ?? null;
        } else if (bgStyleRow && !wordStyleRow) {
            wordStyleRow = charWords[0] ?? null;
        }
    }

    const degreeBase1x = createCanvas(width, height);
    const baseCtx = degreeBase1x.getContext("2d");
    if (baseCtx) {
        let bgImg: HTMLImageElement | null = null;
        if (bgStyleRow) {
            bgImg = await loadHonorBackgroundAsset(bgStyleRow.assetbundleName, slot, source);
        } else {
            const bgBundle = group?.backgroundAssetbundleName || assetName;
            if (bgBundle) {
                bgImg = await loadOfficialHonorBg(bgBundle, isRankMatch, slot, config.region, source);
            }
        }
        if (bgImg) {
            baseCtx.drawImage(bgImg, 0, 0, width, height);
        }
    }

    // Word layer (single-char JP 7.x word or custom override)
    let wordScaled: HTMLCanvasElement | null = null;
    if (config.custom_word_override && isMain) {
        wordScaled = await resolveWordCanvas({
            word: config.custom_word_override,
            rarity,
            slot,
            scaleOut,
            source,
        });
    } else if (wordStyleRow && isMain) {
        wordScaled = await resolveWordCanvas({
            word: {
                ...cloneConfig(DEFAULT_SINGLE_WORD),
                official_word_asset: wordStyleRow.assetbundleName,
                official_word_kind: "single",
                official_word_region: "jp",
            },
            rarity,
            slot,
            scaleOut,
            source,
        });
    }

    // Frame
    const frameLayer1x = createCanvas(width, height);
    const fCtx = frameLayer1x.getContext("2d");
    const frameName = group?.frameName ?? null;
    const isBirthday = Boolean(frameName && frameName.startsWith("honor_frame_birthday"));
    if (fCtx) {
        await drawFrameLayer({
            ctx: fCtx,
            width,
            height,
            slot,
            rarity,
            frameKind: frameName ? "special" : "standard",
            specialFrameName: frameName,
            specialFrameRegion: config.region,
            source,
            strictOfficial: true,
            birthdayLevel: isBirthday ? config.honor_level : 0,
        });
    }

    // Rank ribbon
    const rankRibbon1x = createCanvas(width, height);
    const shouldTryRank =
        isRankMatch
        || gtype === "event"
        || gtype === "limitevent"
        || gtype === "limitevent_v2"
        || gtype === "sekai_echo"
        || gtype === "world_link";
    if (shouldTryRank && assetName) {
        const rankImg = await loadOfficialHonorRank(assetName, isRankMatch, slot, config.region, source);
        if (rankImg) {
            const rCtx = rankRibbon1x.getContext("2d");
            if (rCtx) {
                const rw = rankImg.naturalWidth || rankImg.width;
                const rh = rankImg.naturalHeight || rankImg.height;
                let bx = 0;
                let by = 0;
                if (isRankMatch) {
                    bx = isMain ? 190 : 17;
                    by = isMain ? 0 : 42;
                } else if (rw >= width - 8 && rh >= height - 8) {
                    bx = 0;
                    by = 0;
                } else {
                    bx = isMain ? 190 : 34;
                    by = isMain ? 0 : 42;
                }
                rCtx.drawImage(rankImg, bx, by, rw, rh);
            }
        }
    }

    const rankOverlay1x = scaleCanvas(rankRibbon1x, 1);
    if (wordScaled) {
        const roCtx = rankOverlay1x.getContext("2d");
        if (roCtx) roCtx.drawImage(wordScaled, 0, 0, width, height);
    }

    // Post overlay: FC/AP or Medal + Stars
    const postOverlay1x = createCanvas(width, height);
    const pCtx = postOverlay1x.getContext("2d");
    if (pCtx) {
        const isFcap = Boolean(HONOR_FCAP_MISSION_IDS[honor.id]);
        const isEventOrRank =
            isRankMatch
            || gtype === "event"
            || gtype === "event_point"
            || gtype === "world_link"
            || gtype === "limitevent"
            || gtype === "limitevent_v2"
            || gtype === "sekai_echo";
        if (isFcap) {
            await drawFcapOverlay(
                pCtx,
                slot,
                assetName || DEFAULT_FCAP_SCROLL_ASSET,
                config.fcap_value ?? String(Math.max(1, config.honor_level) * 10),
                config.region,
                source,
            );
        } else if (!isBirthday && !isEventOrRank) {
            const showMedal = Boolean(group?.isMedalDisplayed) && config.honor_level >= 11;
            if (showMedal) {
                const medalTier = Math.min(9, Math.floor((config.honor_level - 1) / 10));
                await drawMedalLayer(pCtx, slot, medalTier, source);
            }
            const starsAllowedForType =
                gtype !== "achievement" || ACHIEVEMENT_LEVEL_WHITELIST.has(honor.groupId);
            if (starsAllowedForType && config.honor_level > 0 && levels.length > 1) {
                await drawLevelStars(pCtx, config.honor_level, source);
            }
        }
    }

    const finalCanvas = scaleCanvas(degreeBase1x, scaleOut);
    const finalCtx = finalCanvas.getContext("2d");
    if (finalCtx) {
        finalCtx.imageSmoothingEnabled = true;
        finalCtx.imageSmoothingQuality = "high";
        if (wordScaled) {
            finalCtx.drawImage(wordScaled, 0, 0, finalCanvas.width, finalCanvas.height);
        }
        const top1x = createCanvas(width, height);
        const tCtx = top1x.getContext("2d");
        if (tCtx) {
            tCtx.drawImage(frameLayer1x, 0, 0);
            tCtx.drawImage(rankRibbon1x, 0, 0);
            tCtx.drawImage(postOverlay1x, 0, 0);
            finalCtx.drawImage(top1x, 0, 0, finalCanvas.width, finalCanvas.height);
        }
    }

    return { finalCanvas, degreeBase1x, rankOverlay1x };
}

/**
 * Pure Remix converter matching SekaiHonorMaker's `build_remix_draft` 3 branches:
 * 1) bonds -> bonds studio
 * 2) single character honor (1..26) -> custom studio with single style/stroke/medal
 * 3) event/WL/birthday/achievement/rank_match -> custom studio with official_honor bg + frame + rank
 */
export function buildRemixDraftFromMaster(
    req: OfficialRenderConfig,
    master: HonorMakerRegionMaster,
    jpStyles: HonorMakerJpStyleMaster,
): RemixDraft | null {
    if (req.profile_honor_type === "bonds") {
        const bh = master.bondsHonorById.get(req.honor_id);
        if (!bh) return null;
        const resolved = resolveOfficialBondsUnitIds(
            bh.gameCharacterUnitId1,
            bh.gameCharacterUnitId2,
            req.bonds_honor_view_type,
        );
        const words = master.bondsWordsByGroup.get(bh.bondsGroupId) ?? [];
        const word =
            (req.bonds_honor_word_id ? words.find((w) => w.id === req.bonds_honor_word_id) : undefined)
            ?? words[0];
        const rarity: HonorRarity =
            req.rarity_override
            ?? (bh.honorRarity === "low" || bh.honorRarity === "middle" || bh.honorRarity === "high" || bh.honorRarity === "highest"
                ? bh.honorRarity
                : "low");

        const bonds: BondsRenderConfig = {
            ...cloneConfig(DEFAULT_BONDS_CONFIG),
            rarity,
            level: Math.min(10, Math.max(0, req.honor_level)),
            show_stars: req.honor_level > 0,
            left: {
                ...cloneConfig(DEFAULT_BONDS_CONFIG.left),
                character_unit_id: resolved.leftUnitId,
                bg_character_id: resolved.leftBgCid,
                bg_color: getCharacterColor(resolved.leftBgCid),
            },
            right: {
                ...cloneConfig(DEFAULT_BONDS_CONFIG.right),
                character_unit_id: resolved.rightUnitId,
                bg_character_id: resolved.rightBgCid,
                bg_color: getCharacterColor(resolved.rightBgCid),
            },
            word: {
                ...cloneConfig(DEFAULT_BONDS_WORD),
                text: word?.name ?? bh.name,
                engine: req.region === "cn" ? "cn" : "jp",
                official_word_asset: word?.assetbundleName ?? null,
                official_word_kind: "bonds",
                official_word_region: req.region,
            },
        };

        return {
            targetTab: "bonds",
            label: word?.name ?? bh.name,
            bonds,
        };
    }

    const honor = master.honorById.get(req.honor_id);
    if (!honor) return null;
    const group = master.honorGroupById.get(honor.groupId);
    const levels = honor.levels ?? [];
    const lvRow = levels.find((l) => l.level === req.honor_level) ?? levels[levels.length - 1];
    const rawRarity = req.rarity_override ?? lvRow?.honorRarity ?? honor.honorRarity ?? "low";
    const rarity: HonorRarity =
        rawRarity === "low" || rawRarity === "middle" || rawRarity === "high" || rawRarity === "highest"
            ? rawRarity
            : "low";
    const gtype = group?.honorType ?? "";
    const assetName = lvRow?.assetbundleName || honor.assetbundleName || "";

    // Branch 2: single character honor (1..26)
    if (gtype === "character" && honor.groupId >= 1 && honor.groupId <= 26) {
        const cid = honor.groupId;
        const charBgs = jpStyles.singleBackgroundsByChar.get(cid) ?? [];
        const charWords = jpStyles.singleWordsByChar.get(cid) ?? [];
        const pickedBg = req.honor_background_id
            ? jpStyles.singleBackgroundById.get(req.honor_background_id) ?? charBgs[0]
            : req.honor_level >= 11
                ? charBgs[1] ?? charBgs[0]
                : charBgs[0];
        const pickedWord = req.honor_word_id
            ? jpStyles.singleWordById.get(req.honor_word_id) ?? charWords[0]
            : req.honor_level >= 11
                ? charWords[1] ?? charWords[0]
                : charWords[0];

        const isOshi = req.honor_level >= 11 || Boolean(pickedWord?.isOshi);
        const custom: CustomPlateRenderConfig = {
            ...cloneConfig(DEFAULT_CUSTOM_CONFIG),
            preset: isOshi ? "single_oshi" : "single_fan",
            rarity,
            level: Math.max(0, Math.min(20, req.honor_level)),
            level_display: "stars",
            show_medal: req.honor_level >= 11,
            medal_tier: 1,
            bg_type: pickedBg?.styleIndex === 2 ? "official_style_2" : "official_style_1",
            bg_character_id: cid,
            bg_color: getCharacterColor(cid),
            sprite: {
                ...cloneConfig(DEFAULT_CUSTOM_CONFIG.sprite),
                enabled: false,
                character_unit_id: cid,
                blank_stamp_path: getDefaultBlankStampPath(cid),
            },
            apply_mask: true,
            frame_kind: group?.frameName ? "special" : "standard",
            special_frame_name: group?.frameName ?? null,
            special_frame_region: req.region,
            word: {
                ...cloneConfig(DEFAULT_SINGLE_WORD),
                text: pickedWord?.name ?? honor.name,
                engine: req.region === "cn" ? "cn" : "jp",
                stroke_color: getSingleWordStrokeColor(cid),
                center_x: 136.5,
                max_width: 215,
                official_word_asset: pickedWord?.assetbundleName ?? null,
                official_word_kind: "single",
                official_word_region: "jp",
            },
            word_above_frame: false,
        };
        return {
            targetTab: "custom",
            label: honor.name,
            custom,
        };
    }

    // Branch 3: WL / Event / Birthday / Achievement / Rank Match
    const frameName = group?.frameName ?? null;
    const isRankMatch = gtype === "rank_match";
    const isBirthday = gtype === "birthday" || Boolean(frameName && frameName.startsWith("honor_frame_birthday"));
    const isFcap = Boolean(HONOR_FCAP_MISSION_IDS[honor.id]);
    const isEventLike =
        isRankMatch
        || gtype === "event"
        || gtype === "limitevent"
        || gtype === "limitevent_v2"
        || gtype === "sekai_echo"
        || gtype === "world_link";

    const custom: CustomPlateRenderConfig = {
        ...cloneConfig(DEFAULT_CUSTOM_CONFIG),
        preset: isBirthday ? "birthday" : isEventLike ? "event_wl" : "free",
        rarity,
        level: Math.max(0, Math.min(20, req.honor_level)),
        level_display: isFcap ? "fcap" : isBirthday ? "birthday" : levels.length > 1 && !isEventLike ? "stars" : "none",
        show_medal: false,
        fcap_value: req.fcap_value ?? "39",
        fcap_scroll_asset: isFcap ? assetName || DEFAULT_FCAP_SCROLL_ASSET : null,
        bg_type: "official_honor",
        official_bg_asset: group?.backgroundAssetbundleName || assetName || null,
        official_bg_is_rank_match: isRankMatch,
        official_bg_region: req.region,
        sprite: {
            ...cloneConfig(DEFAULT_CUSTOM_CONFIG.sprite),
            enabled: false,
        },
        apply_mask: false,
        frame_kind: frameName ? "special" : "standard",
        special_frame_name: frameName,
        special_frame_region: req.region,
        official_rank_asset: isEventLike && assetName ? assetName : null,
        official_rank_is_rank_match: isRankMatch,
        official_rank_region: req.region,
        word: {
            ...cloneConfig(DEFAULT_BONDS_WORD),
            text: "",
            layout_mode: "bonds",
            engine: req.region === "cn" ? "cn" : "jp",
            center_x: 190,
            max_width: 240,
            official_word_asset: null,
        },
        word_above_frame: true,
    };

    return {
        targetTab: "custom",
        label: honor.name,
        custom,
    };
}

async function renderDeckSlot(
    item: DeckSlotItem,
    slot: SlotKind,
    scaleOut: number,
    source: AssetSourceType,
): Promise<HTMLCanvasElement> {
    const { width, height } = HONOR_CANVAS_SIZE[slot];
    if (item.mode === "bonds" && item.bonds) {
        const res = await renderBondsHonorLayered({ ...item.bonds, slot, scale_out: scaleOut }, source);
        return res.finalCanvas;
    }
    if (item.mode === "custom" && item.custom) {
        const res = await renderCustomPlateLayered({ ...item.custom, slot, scale_out: scaleOut }, source);
        return res.finalCanvas;
    }
    if (item.mode === "official" && item.official) {
        const res = await renderOfficialHonorLayered({ ...item.official, slot, scale_out: scaleOut }, source);
        return res.finalCanvas;
    }
    return createCanvas(width * scaleOut, height * scaleOut);
}

/**
 * Renders the 3-honor deck showcase across all 4 layouts (multilive_card / horizontal / profile_row / stacked)
 * and 3 card themes (transparent / light_card / dark_card).
 */
export async function renderDeckShowcaseCanvas(
    config: DeckRenderConfig,
    source: AssetSourceType,
): Promise<HTMLCanvasElement> {
    const s = Math.max(1, Math.min(3, Math.round(config.scale_out)));
    const [mainCanvas, sub1Canvas, sub2Canvas, fontFamily] = await Promise.all([
        renderDeckSlot(config.main, "main", s, source),
        renderDeckSlot(config.sub1, "sub", s, source),
        renderDeckSlot(config.sub2, "sub", s, source),
        ensureRodinDbFont(source),
    ]);

    const isTransparent = config.theme === "transparent";
    const cardBg = config.theme === "dark_card" ? "#181C2A" : "#F8FAFF";
    const cardBorder = config.theme === "dark_card" ? "#404862" : "#DAE0F0";
    const nameColor = config.theme === "dark_card" ? "#EEF2FF" : "#555577";

    const drawCardFrame = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
        if (isTransparent) return;
        const radius = 16 * s;
        const bw = 2 * s;
        ctx.save();
        ctx.fillStyle = cardBg;
        ctx.strokeStyle = cardBorder;
        ctx.lineWidth = bw;
        ctx.beginPath();
        ctx.roundRect(bw / 2, bw / 2, w - bw, h - bw, radius);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    };

    if (config.layout === "multilive_card") {
        const cardW = 340 * s;
        const cardH = (isTransparent ? 168 : 220) * s;
        const out = createCanvas(cardW, cardH);
        const ctx = out.getContext("2d");
        if (!ctx) return out;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        drawCardFrame(ctx, cardW, cardH);

        if (!isTransparent && config.player_name.trim()) {
            ctx.fillStyle = nameColor;
            ctx.font = `700 ${22 * s}px ${fontFamily}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "top";
            ctx.fillText(config.player_name.trim(), cardW / 2, 18 * s);
        }

        const mw = 304 * s;
        const mh = 64 * s;
        const sw = 144 * s;
        const sh = 64 * s;
        const topY = (isTransparent ? 12 : 62) * s;
        const mx = Math.floor((cardW - mw) / 2);
        const gapX = 16 * s;
        const gapY = 12 * s;
        const subY = topY + mh + gapY;

        ctx.drawImage(mainCanvas, mx, topY, mw, mh);
        ctx.drawImage(sub1Canvas, mx, subY, sw, sh);
        ctx.drawImage(sub2Canvas, mx + sw + gapX, subY, sw, sh);
        return out;
    }

    if (config.layout === "horizontal") {
        const pad = (isTransparent ? 6 : 16) * s;
        const gap = 12 * s;
        const totalW = pad * 2 + mainCanvas.width + sub1Canvas.width + sub2Canvas.width + gap * 2;
        const totalH = pad * 2 + mainCanvas.height;
        const out = createCanvas(totalW, totalH);
        const ctx = out.getContext("2d");
        if (!ctx) return out;
        drawCardFrame(ctx, totalW, totalH);

        let x = pad;
        ctx.drawImage(mainCanvas, x, pad);
        x += mainCanvas.width + gap;
        ctx.drawImage(sub1Canvas, x, pad);
        x += sub1Canvas.width + gap;
        ctx.drawImage(sub2Canvas, x, pad);
        return out;
    }

    // profile_row (2-row card with optional player header) vs stacked (compact 2-row stack, no header)
    const isCompactStack = config.layout === "stacked";
    const pad = (isCompactStack ? (isTransparent ? 4 : 10) : (isTransparent ? 6 : 16)) * s;
    const subGap = (isCompactStack ? 8 : 20) * s;
    const gap = (isCompactStack ? 6 : 12) * s;
    const rowW = Math.max(mainCanvas.width, sub1Canvas.width + sub2Canvas.width + subGap);
    const hasHeader = !isCompactStack && !isTransparent && Boolean(config.player_name.trim());
    const headerH = hasHeader ? 36 * s : 0;
    const totalW = pad * 2 + rowW;
    const totalH = pad * 2 + headerH + mainCanvas.height + gap + sub1Canvas.height;
    const out = createCanvas(totalW, totalH);
    const ctx = out.getContext("2d");
    if (!ctx) return out;
    drawCardFrame(ctx, totalW, totalH);

    if (hasHeader) {
        ctx.fillStyle = nameColor;
        ctx.font = `700 ${18 * s}px ${fontFamily}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(config.player_name.trim(), pad + 4 * s, pad + 2 * s);
    }

    const row1Y = pad + headerH;
    const row2Y = row1Y + mainCanvas.height + gap;
    const mainX = pad + Math.floor((rowW - mainCanvas.width) / 2);
    const subsW = sub1Canvas.width + subGap + sub2Canvas.width;
    const subStartX = pad + Math.floor((rowW - subsW) / 2);

    ctx.drawImage(mainCanvas, mainX, row1Y);
    ctx.drawImage(sub1Canvas, subStartX, row2Y);
    ctx.drawImage(sub2Canvas, subStartX + sub1Canvas.width + subGap, row2Y);
    return out;
}
