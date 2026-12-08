import type { AssetSourceType } from "@/contexts/ThemeContext";
import { ensureWordFontStack } from "./fonts";
import type { GradientMode, HonorRarity, WordConfig, WordStyle } from "./types";
import {
    JP_BONDS_PRESETS,
    JP_SINGLE_PRESETS,
    STAR_METALLIC_STOPS,
    offsetHighresMask,
    parseHexRgb,
    resolveEffectiveWordStyle,
    sealThinHoles,
    splitWordLines,
    type GradientStop,
    type WordStylePreset,
} from "./word-math";
export {
    JP_BONDS_PRESETS,
    JP_SINGLE_PRESETS,
    STAR_METALLIC_STOPS,
    euclideanDistanceTransform2D,
    offsetHighresMask,
    parseHexRgb,
    resolveEffectiveWordStyle,
    sealThinHoles,
    splitWordLines,
    type GradientStop,
    type WordStylePreset,
} from "./word-math";

/**
 * Area-average (BOX) downsample of a single-channel mask from (outW * ratio, outH * ratio) -> (outW, outH),
 * optionally applying the 0..8 -> 0 anti-ringing LUT cleanup.
 */
function downsampleMaskBox(
    src: Uint8Array,
    srcW: number,
    srcH: number,
    outW: number,
    outH: number,
    applyLut: boolean,
): Uint8Array {
    const out = new Uint8Array(outW * outH);
    const scaleX = srcW / outW;
    const scaleY = srcH / outH;

    for (let oy = 0; oy < outH; oy++) {
        const y0 = Math.floor(oy * scaleY);
        const y1 = Math.max(y0 + 1, Math.min(srcH, Math.round((oy + 1) * scaleY)));
        for (let ox = 0; ox < outW; ox++) {
            const x0 = Math.floor(ox * scaleX);
            const x1 = Math.max(x0 + 1, Math.min(srcW, Math.round((ox + 1) * scaleX)));
            let sum = 0;
            let count = 0;
            for (let y = y0; y < y1; y++) {
                const rowOff = y * srcW;
                for (let x = x0; x < x1; x++) {
                    sum += src[rowOff + x];
                    count++;
                }
            }
            let val = count > 0 ? Math.round(sum / count) : 0;
            if (applyLut) {
                val = val <= 8 ? 0 : Math.min(255, Math.round(((val - 9) * 255) / 246));
            }
            out[oy * outW + ox] = val;
        }
    }
    return out;
}

function sampleStops(stops: readonly GradientStop[], t: number): [number, number, number] {
    if (stops.length === 0) return [255, 255, 255];
    if (stops.length === 1 || t <= stops[0].pos) return stops[0].rgb;
    const last = stops[stops.length - 1];
    if (t >= last.pos) return last.rgb;

    for (let i = 0; i < stops.length - 1; i++) {
        const a = stops[i];
        const b = stops[i + 1];
        if (t >= a.pos && t <= b.pos) {
            const span = Math.max(1e-6, b.pos - a.pos);
            const u = (t - a.pos) / span;
            return [
                Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * u),
                Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * u),
                Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * u),
            ];
        }
    }
    return last.rgb;
}

function alphaOverPixel(
    dst: Uint8ClampedArray,
    off: number,
    sr: number,
    sg: number,
    sb: number,
    saByte: number,
): void {
    if (saByte <= 0) return;
    const sa = saByte / 255;
    if (sa >= 0.999) {
        dst[off] = sr;
        dst[off + 1] = sg;
        dst[off + 2] = sb;
        dst[off + 3] = 255;
        return;
    }
    const da = dst[off + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 1e-6) {
        dst[off + 3] = 0;
        return;
    }
    dst[off] = Math.round((sr * sa + dst[off] * da * (1 - sa)) / outA);
    dst[off + 1] = Math.round((sg * sa + dst[off + 1] * da * (1 - sa)) / outA);
    dst[off + 2] = Math.round((sb * sa + dst[off + 2] * da * (1 - sa)) / outA);
    dst[off + 3] = Math.round(outA * 255);
}

function compositeSolidMask(
    dst: Uint8ClampedArray,
    mask: Uint8Array,
    rgb: [number, number, number],
): void {
    const [r, g, b] = rgb;
    for (let i = 0; i < mask.length; i++) {
        const a = mask[i];
        if (a > 0) {
            alphaOverPixel(dst, i * 4, r, g, b, a);
        }
    }
}

function maskVerticalBounds(mask: Uint8Array, width: number, height: number): { minY: number; maxY: number } | null {
    let minY = height;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            if (mask[rowOff + x] > 4) {
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                break;
            }
        }
    }
    return maxY >= minY ? { minY, maxY } : null;
}

function compositeVerticalGradientMask(
    dst: Uint8ClampedArray,
    mask: Uint8Array,
    width: number,
    height: number,
    stops: readonly GradientStop[],
): void {
    const bounds = maskVerticalBounds(mask, width, height);
    if (!bounds) return;
    const span = Math.max(1, bounds.maxY - bounds.minY);
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
        const t = (y - bounds.minY) / span;
        const [r, g, b] = sampleStops(stops, t);
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            const a = mask[rowOff + x];
            if (a > 0) {
                alphaOverPixel(dst, (rowOff + x) * 4, r, g, b, a);
            }
        }
    }
}

function measureLineWithTracking(
    ctx: CanvasRenderingContext2D,
    line: string,
    tracking: number,
): number {
    if (!line) return 0;
    const chars = Array.from(line);
    let total = 0;
    for (let i = 0; i < chars.length; i++) {
        total += ctx.measureText(chars[i]).width;
        if (i < chars.length - 1) total += tracking;
    }
    return total;
}

function renderMaskCanvasToAlpha(canvas: HTMLCanvasElement): Uint8Array {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return new Uint8Array(canvas.width * canvas.height);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const alpha = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < alpha.length; i++) {
        alpha[i] = rgba[i * 4 + 3];
    }
    return alpha;
}

export async function renderWordLayerCanvas(options: {
    word: WordConfig;
    rarity: HonorRarity;
    width: number;
    height: number;
    scaleOut: number;
    assetSource: AssetSourceType;
}): Promise<HTMLCanvasElement | null> {
    if (typeof document === "undefined") return null;
    const { word, rarity, width, height, scaleOut, assetSource } = options;
    const text = word.text.trim();
    if (!text) return null;

    const isSingle = word.layout_mode === "single";
    const effStyle = resolveEffectiveWordStyle(word.style, rarity, word.layout_mode);
    const fontInfo = await ensureWordFontStack(word.engine, word.cn_preset, word.font_id, assetSource);

    const outW = Math.max(1, Math.round(width * scaleOut));
    const outH = Math.max(1, Math.round(height * scaleOut));

    // Measure helper canvas
    const measureCanvas = document.createElement("canvas");
    measureCanvas.width = 4;
    measureCanvas.height = 4;
    const mCtx = measureCanvas.getContext("2d");
    if (!mCtx) return null;

    const strokeRgb = parseHexRgb(
        isSingle || word.style === "custom" ? word.stroke_color : "#666688",
        [102, 102, 136],
    );
    const haloRgb = parseHexRgb(word.halo_color, [255, 255, 255]);
    const customTopRgb = parseHexRgb(word.fill_top, [255, 255, 255]);
    const customBotRgb = parseHexRgb(word.fill_bottom, [255, 236, 158]);
    const customStops: GradientStop[] = [
        { pos: 0, rgb: customTopRgb },
        { pos: 1, rgb: customBotRgb },
    ];

    const centerX = word.center_x ?? (isSingle ? 136.5 : width / 2);

    if (word.engine === "cn") {
        return renderCnWordCanvas({
            mCtx,
            text,
            word,
            effStyle,
            isSingle,
            fontInfo,
            width,
            height,
            outW,
            outH,
            scaleOut,
            centerX,
            strokeRgb,
            haloRgb,
            customStops,
        });
    }

    return renderJpWordCanvas({
        mCtx,
        text,
        word,
        effStyle,
        isSingle,
        fontInfo,
        width,
        height,
        outW,
        outH,
        scaleOut,
        centerX,
        strokeRgb,
        haloRgb,
        customStops,
    });
}

function renderJpWordCanvas(params: {
    mCtx: CanvasRenderingContext2D;
    text: string;
    word: WordConfig;
    effStyle: Exclude<WordStyle, "auto">;
    isSingle: boolean;
    fontInfo: { fontFamily: string; fontWeight: string };
    width: number;
    height: number;
    outW: number;
    outH: number;
    scaleOut: number;
    centerX: number;
    strokeRgb: [number, number, number];
    haloRgb: [number, number, number];
    customStops: GradientStop[];
}): HTMLCanvasElement {
    const {
        mCtx,
        text,
        word,
        effStyle,
        isSingle,
        fontInfo,
        width,
        height,
        outW,
        outH,
        scaleOut,
        centerX,
        strokeRgb,
        haloRgb,
        customStops,
    } = params;

    const presetTable = isSingle ? JP_SINGLE_PRESETS : JP_BONDS_PRESETS;
    const preset: WordStylePreset =
        effStyle === "custom" ? presetTable.flower : presetTable[effStyle];

    const tracking = word.tracking ?? (isSingle ? -0.5 : 0.5);
    let fontSize = word.font_size ?? (isSingle ? 27.0 : 21.5);
    const baseLineHeight = word.line_height ?? (isSingle ? 29.0 : 25.0);

    const setMeasureFont = (sz: number) => {
        mCtx.font = `${fontInfo.fontWeight} ${sz}px ${fontInfo.fontFamily}`;
    };

    setMeasureFont(fontSize);
    const lines = splitWordLines(text, word.max_width, (line) =>
        measureLineWithTracking(mCtx, line, tracking),
    );

    if (word.auto_shrink) {
        while (fontSize > 13.0) {
            setMeasureFont(fontSize);
            const widest = Math.max(...lines.map((line) => measureLineWithTracking(mCtx, line, tracking)));
            if (widest <= word.max_width) break;
            fontSize = Math.max(13.0, Math.round((fontSize - 0.5) * 100) / 100);
        }
    }

    const baseSize = isSingle ? 27.0 : 21.5;
    const lineHeight = word.line_height ?? (baseLineHeight * (fontSize / baseSize));

    // Supersampling factor: 4x for 1x/2x, capped at 6x for 4x export to keep browser EDT crisp & snappy
    const ss = scaleOut >= 4 ? 6 : 4;
    const hiW = Math.round(width * ss);
    const hiH = Math.round(height * ss);

    setMeasureFont(fontSize);
    const metricsList = lines.map((line) => {
        const m = mCtx.measureText(line);
        const ascent = m.actualBoundingBoxAscent || fontSize * 0.8;
        const descent = m.actualBoundingBoxDescent || fontSize * 0.16;
        return { ascent, descent, width: measureLineWithTracking(mCtx, line, tracking) };
    });

    const firstMetric = metricsList[0] ?? { ascent: fontSize * 0.8, descent: fontSize * 0.16, width: 0 };
    const blockHeight = (lines.length - 1) * lineHeight + (firstMetric.ascent + firstMetric.descent);
    const firstTop = (height - blockHeight) / 2 + word.offset_y;

    const lineMasksHi: Uint8Array[] = [];
    const combinedHi = new Uint8Array(hiW * hiH);

    const scratch = document.createElement("canvas");
    scratch.width = hiW;
    scratch.height = hiH;
    const sCtx = scratch.getContext("2d", { willReadFrequently: true });

    if (sCtx) {
        sCtx.fillStyle = "#FFFFFF";
        sCtx.textBaseline = "alphabetic";
        sCtx.textAlign = "left";
        sCtx.font = `${fontInfo.fontWeight} ${fontSize * ss}px ${fontInfo.fontFamily}`;

        for (let li = 0; li < lines.length; li++) {
            sCtx.clearRect(0, 0, hiW, hiH);
            const line = lines[li];
            const m = metricsList[li];
            const baselineY = (firstTop + li * lineHeight + m.ascent) * ss;
            let cursorX = (centerX + word.offset_x - m.width / 2) * ss;

            const chars = Array.from(line);
            for (let ci = 0; ci < chars.length; ci++) {
                const ch = chars[ci];
                sCtx.fillText(ch, cursorX, baselineY);
                cursorX += (mCtx.measureText(ch).width + tracking) * ss;
            }

            const alpha = renderMaskCanvasToAlpha(scratch);
            lineMasksHi.push(alpha);
            for (let i = 0; i < alpha.length; i++) {
                if (alpha[i] > combinedHi[i]) combinedHi[i] = alpha[i];
            }
        }
    }

    const fillWeight = word.fill_weight ?? preset.fillWeight;
    const outerBold = word.fill_weight !== null ? Math.max(preset.outerBold, fillWeight + 0.35) : preset.outerBold;
    const strokeW = word.stroke_width ?? preset.strokeWidth;
    const haloW = word.halo_width ?? preset.haloWidth;

    const fillPadHi = fillWeight * ss;
    const strokePadHi = (outerBold + strokeW) * ss;
    const haloPadHi = (outerBold + strokeW + haloW) * ss;

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) return outCanvas;

    const outImageData = outCtx.createImageData(outW, outH);
    const dst = outImageData.data;

    // 1. Outer halo layer
    if (haloW > 0.01) {
        const haloHi = sealThinHoles(offsetHighresMask(combinedHi, hiW, hiH, haloPadHi), hiW, hiH, ss);
        const haloOut = downsampleMaskBox(haloHi, hiW, hiH, outW, outH, true);
        compositeSolidMask(dst, haloOut, haloRgb);
    }

    // 2. Stroke layer
    if (strokeW > 0.01) {
        const strokeHi = sealThinHoles(offsetHighresMask(combinedHi, hiW, hiH, strokePadHi), hiW, hiH, ss);
        const strokeOut = downsampleMaskBox(strokeHi, hiW, hiH, outW, outH, true);
        compositeSolidMask(dst, strokeOut, strokeRgb);
    }

    // 3. Fill layer
    const stops = effStyle === "custom" ? customStops : preset.stops;
    const gradMode: Exclude<GradientMode, "auto"> =
        word.gradient_mode !== "auto"
            ? word.gradient_mode
            : effStyle === "custom"
                ? "per_line"
                : preset.gradientMode;

    if (gradMode === "per_line" && lineMasksHi.length > 0) {
        for (const lm of lineMasksHi) {
            const fillHi = offsetHighresMask(lm, hiW, hiH, fillPadHi);
            const fillOut = downsampleMaskBox(fillHi, hiW, hiH, outW, outH, true);
            compositeVerticalGradientMask(dst, fillOut, outW, outH, stops);
        }
    } else {
        const fillHi = offsetHighresMask(combinedHi, hiW, hiH, fillPadHi);
        const fillOut = downsampleMaskBox(fillHi, hiW, hiH, outW, outH, true);
        if (gradMode === "solid") {
            compositeSolidMask(dst, fillOut, stops[0]?.rgb ?? [255, 255, 255]);
        } else {
            compositeVerticalGradientMask(dst, fillOut, outW, outH, stops);
        }
    }

    outCtx.putImageData(outImageData, 0, 0);
    return outCanvas;
}

function renderCnWordCanvas(params: {
    mCtx: CanvasRenderingContext2D;
    text: string;
    word: WordConfig;
    effStyle: Exclude<WordStyle, "auto">;
    isSingle: boolean;
    fontInfo: { fontFamily: string; fontWeight: string };
    width: number;
    height: number;
    outW: number;
    outH: number;
    scaleOut: number;
    centerX: number;
    strokeRgb: [number, number, number];
    haloRgb: [number, number, number];
    customStops: GradientStop[];
}): HTMLCanvasElement {
    const {
        mCtx,
        text,
        word,
        effStyle,
        isSingle,
        fontInfo,
        width,
        height,
        outW,
        outH,
        scaleOut,
        centerX,
        strokeRgb,
        haloRgb,
        customStops,
    } = params;

    const presetSize = word.cn_preset === "game-sourcehan" ? 21.25 : 19.75;
    const presetFillExpand = 0.375;
    const presetDx = word.cn_preset === "game-sourcehan" ? 0.0 : 0.25;
    const presetSingleBase = word.cn_preset === "game-sourcehan" ? 48.0 : 46.75;

    let fontSize = word.font_size ?? (isSingle ? 25.0 : presetSize);
    const advanceRatio = isSingle ? 1.22 : 1.0;

    const measureCnLine = (line: string, sz: number): number => {
        mCtx.font = `${fontInfo.fontWeight} ${sz}px ${fontInfo.fontFamily}`;
        const adv = (22.5 * advanceRatio) * (sz / (isSingle ? 25.0 : presetSize));
        let sum = 0;
        for (const ch of Array.from(line)) {
            if (ch.charCodeAt(0) > 127) {
                sum += adv;
            } else {
                sum += mCtx.measureText(ch).width + Math.max(0, adv - sz);
            }
        }
        return sum;
    };

    const lines = splitWordLines(text, word.max_width, (line) => measureCnLine(line, fontSize));
    if (word.auto_shrink) {
        while (fontSize > 13.0) {
            const widest = Math.max(...lines.map((line) => measureCnLine(line, fontSize)));
            if (widest <= word.max_width) break;
            fontSize = Math.max(13.0, Math.round((fontSize - 0.5) * 100) / 100);
        }
    }

    const ss = Math.min(8, Math.max(4, scaleOut * 4));
    const hiW = Math.round(width * ss);
    const hiH = Math.round(height * ss);

    const lineHeight = word.line_height ?? (isSingle ? 29.0 : 25.0);
    const singleBaseline = presetSingleBase + 2.5;
    const baselines: number[] =
        lines.length === 1
            ? [singleBaseline + word.offset_y]
            : [
                singleBaseline - lineHeight * 0.5 + word.offset_y,
                singleBaseline + lineHeight * 0.5 + word.offset_y,
            ];

    const extraFill = effStyle === "star" ? 0.28 : effStyle === "flower" ? 0.22 : 0.0;
    const fillExpand = word.fill_weight ?? (presetFillExpand + extraFill);
    const strokeW = word.stroke_width ?? (effStyle === "flower" || effStyle === "star" ? 4.2 : 4.0);
    const defaultHalo = isSingle && (effStyle === "flower" || effStyle === "star") ? 3.0 : 0.0;
    const haloW = word.halo_width ?? defaultHalo;

    const scratch = document.createElement("canvas");
    scratch.width = hiW;
    scratch.height = hiH;
    const sCtx = scratch.getContext("2d", { willReadFrequently: true });

    const renderStrokePass = (lineIdxList: number[], expandPx: number): Uint8Array => {
        if (!sCtx) return new Uint8Array(outW * outH);
        sCtx.clearRect(0, 0, hiW, hiH);
        sCtx.font = `${fontInfo.fontWeight} ${fontSize * ss}px ${fontInfo.fontFamily}`;
        sCtx.fillStyle = "#FFFFFF";
        sCtx.strokeStyle = "#FFFFFF";
        sCtx.lineJoin = "round";
        sCtx.lineCap = "round";
        sCtx.textBaseline = "alphabetic";
        sCtx.textAlign = "center";

        const strokePx = Math.max(0, expandPx * 2 * ss);
        const adv = (22.5 * advanceRatio) * (fontSize / (isSingle ? 25.0 : presetSize));
        mCtx.font = `${fontInfo.fontWeight} ${fontSize}px ${fontInfo.fontFamily}`;

        for (const li of lineIdxList) {
            const line = lines[li];
            const lineW = measureCnLine(line, fontSize);
            let cursorX = centerX + word.offset_x + presetDx - lineW / 2;
            const by = baselines[li] * ss;
            for (const ch of Array.from(line)) {
                const slotW =
                    ch.charCodeAt(0) > 127
                        ? adv
                        : mCtx.measureText(ch).width + Math.max(0, adv - fontSize);
                const cx = (cursorX + slotW / 2) * ss;
                if (strokePx > 0.5) {
                    sCtx.lineWidth = strokePx;
                    sCtx.strokeText(ch, cx, by);
                }
                sCtx.fillText(ch, cx, by);
                cursorX += slotW;
            }
        }
        const hiAlpha = renderMaskCanvasToAlpha(scratch);
        return downsampleMaskBox(hiAlpha, hiW, hiH, outW, outH, false);
    };

    const allIndices = lines.map((_, idx) => idx);
    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d");
    if (!outCtx) return outCanvas;
    const outImageData = outCtx.createImageData(outW, outH);
    const dst = outImageData.data;

    if (haloW > 0.01) {
        const haloMask = renderStrokePass(allIndices, fillExpand + strokeW + haloW);
        compositeSolidMask(dst, haloMask, haloRgb);
    }

    if (strokeW > 0.01) {
        const strokeMask = renderStrokePass(allIndices, fillExpand + strokeW);
        compositeSolidMask(dst, strokeMask, strokeRgb);
    }

    if (effStyle === "star" || effStyle === "custom") {
        const stops = effStyle === "custom" ? customStops : STAR_METALLIC_STOPS;
        const gradMode: Exclude<GradientMode, "auto"> =
            word.gradient_mode !== "auto" ? word.gradient_mode : "per_line";
        if (gradMode === "per_line") {
            for (let li = 0; li < lines.length; li++) {
                const mask = renderStrokePass([li], fillExpand);
                compositeVerticalGradientMask(dst, mask, outW, outH, stops);
            }
        } else {
            const mask = renderStrokePass(allIndices, fillExpand);
            if (gradMode === "solid") {
                compositeSolidMask(dst, mask, stops[0]?.rgb ?? [255, 255, 255]);
            } else {
                compositeVerticalGradientMask(dst, mask, outW, outH, stops);
            }
        }
    } else if (effStyle === "normal") {
        const fillMask = renderStrokePass(allIndices, fillExpand);
        compositeSolidMask(dst, fillMask, [255, 255, 255]);
    } else {
        // Coordinate-based CN flower / feather gradients matching SekaiHonorMaker
        const fillMask = renderStrokePass(allIndices, fillExpand);
        const oy = word.offset_y;
        const twoLines = lines.length >= 2;
        for (let y = 0; y < outH; y++) {
            const y1x = y / scaleOut;
            let rgb: [number, number, number];
            if (effStyle === "flower") {
                const center = twoLines ? (y1x < 40 + oy ? 27.5 + oy : 52.5 + oy) : 40.0 + oy;
                const t = Math.max(0, Math.min(1, (y1x - center) / 2.0 + 0.1));
                rgb = [
                    255,
                    Math.round(255 + (236 - 255) * t),
                    Math.round(228 + (158 - 228) * t),
                ];
            } else {
                const yStart = twoLines ? 36 + oy : 37 + oy;
                const yEnd = twoLines ? 53 + oy : 45 + oy;
                const t = Math.max(0, Math.min(1, (y1x - yStart) / Math.max(1, yEnd - yStart)));
                rgb = [
                    255,
                    Math.round(255 + (248 - 255) * t),
                    Math.round(255 + (224 - 255) * t),
                ];
            }
            const rowOff = y * outW;
            for (let x = 0; x < outW; x++) {
                const a = fillMask[rowOff + x];
                if (a > 0) {
                    alphaOverPixel(dst, (rowOff + x) * 4, rgb[0], rgb[1], rgb[2], a);
                }
            }
        }
    }

    outCtx.putImageData(outImageData, 0, 0);
    return outCanvas;
}
