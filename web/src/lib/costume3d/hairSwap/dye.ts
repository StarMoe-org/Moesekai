/**
 * Spatial-aware 3-zone OKLab hair dyeing + donor Acc contact-shadow cleanup.
 *
 * Faithful pure-TypeScript port of SekaiGachaCostume's `dye_hair_texture_oklab`.
 */
import {
    clamp,
    fillTriangleU8,
    gaussianBlurF32,
    gaussianBlurU8ToFloat01,
    maxFilterU8,
    median,
    percentile,
    posMod,
    resizeBilinearF32,
    smoothstepScalar,
} from "./raster.ts";
import type { ExtractedMesh, HairDyeModeTag, HairSwapDyeResult, HairSwapSwatches, RgbaImage } from "./types.ts";

function srgbToLinear(c: number): number {
    return c <= 0.04045 ? c / 12.92 : Math.pow(Math.max((c + 0.055) / 1.055, 0), 2.4);
}

function linearToSrgb(c: number): number {
    const clamped = clamp(c, 0, 1);
    return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function srgbToOklab(r01: number, g01: number, b01: number): [number, number, number] {
    const r = srgbToLinear(r01);
    const g = srgbToLinear(g01);
    const b = srgbToLinear(b01);
    const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b));
    const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b));
    const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b));
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

export function oklabToSrgb(L: number, a: number, b: number): [number, number, number] {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    return [
        linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
}

function oklabToHex(lab: readonly [number, number, number]): string {
    const [r, g, b] = oklabToSrgb(lab[0], lab[1], lab[2]);
    const h = (v: number) => clamp(Math.floor(v * 255 + 0.5), 0, 255).toString(16).padStart(2, "0");
    return `#${h(r)}${h(g)}${h(b)}`;
}

function imageToOklab(img: RgbaImage): Float32Array {
    const n = img.width * img.height;
    const out = new Float32Array(n * 3);
    const data = img.data;
    for (let i = 0; i < n; i++) {
        const [L, a, b] = srgbToOklab(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255);
        out[i * 3] = L;
        out[i * 3 + 1] = a;
        out[i * 3 + 2] = b;
    }
    return out;
}

function rasterizeMeshUvMask(
    mesh: ExtractedMesh | null,
    width: number,
    height: number,
    dilatePx: number,
): Uint8Array | null {
    if (!mesh || mesh.uv0.length === 0 || mesh.submeshes.length === 0) return null;
    let buf: Uint8Array = new Uint8Array(width * height);
    const uv = mesh.uv0;
    for (const sm of mesh.submeshes) {
        const idx = sm.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            const u0 = posMod(uv[i0 * 2], 1);
            const v0 = posMod(uv[i0 * 2 + 1], 1);
            const u1 = posMod(uv[i1 * 2], 1);
            const v1 = posMod(uv[i1 * 2 + 1], 1);
            const u2 = posMod(uv[i2 * 2], 1);
            const v2 = posMod(uv[i2 * 2 + 1], 1);
            if (Math.max(Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u0 - u2)) > 0.45) continue;
            if (Math.max(Math.abs(v0 - v1), Math.abs(v1 - v2), Math.abs(v0 - v2)) > 0.45) continue;
            fillTriangleU8(
                buf,
                width,
                height,
                u0 * width,
                (1 - v0) * height,
                u1 * width,
                (1 - v1) * height,
                u2 * width,
                (1 - v2) * height,
                255,
            );
        }
    }
    if (dilatePx > 0) {
        buf = maxFilterU8(buf, width, height, dilatePx);
    }
    let count = 0;
    for (let i = 0; i < buf.length; i++) {
        if (buf[i] > 127) {
            buf[i] = 1;
            count++;
        } else {
            buf[i] = 0;
        }
    }
    return count >= 50 ? buf : null;
}

function rasterizeHairSpatialMaps(
    mesh: ExtractedMesh | null,
    width: number,
    height: number,
): { xMap: Float32Array | null; tyMap: Float32Array | null } {
    if (!mesh || mesh.uv0.length === 0 || mesh.submeshes.length === 0) {
        return { xMap: null, tyMap: null };
    }
    const sw = 256;
    const sh = 256;
    const xBuf = new Uint8Array(sw * sh).fill(128);
    const tyBuf = new Uint8Array(sw * sh).fill(128);

    const v = mesh.positionsUnity;
    const uv = mesh.uv0;
    const nVerts = Math.floor(v.length / 3);
    const ys = new Float64Array(nVerts);
    for (let i = 0; i < nVerts; i++) ys[i] = v[i * 3 + 1];
    const yMax = percentile(ys, 98);
    const yMin = percentile(ys, 2);
    const ySpan = Math.max(yMax - yMin, 0.08);

    for (const sm of mesh.submeshes) {
        const idx = sm.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            const u0 = posMod(uv[i0 * 2], 1);
            const v0 = posMod(uv[i0 * 2 + 1], 1);
            const u1 = posMod(uv[i1 * 2], 1);
            const v1 = posMod(uv[i1 * 2 + 1], 1);
            const u2 = posMod(uv[i2 * 2], 1);
            const v2 = posMod(uv[i2 * 2 + 1], 1);
            if (Math.max(Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u0 - u2)) > 0.45) continue;
            if (Math.max(Math.abs(v0 - v1), Math.abs(v1 - v2), Math.abs(v0 - v2)) > 0.45) continue;
            const xm = (v[i0 * 3] + v[i1 * 3] + v[i2 * 3]) / 3;
            const ym = (v[i0 * 3 + 1] + v[i1 * 3 + 1] + v[i2 * 3 + 1]) / 3;
            const xByte = clamp(Math.floor(((xm / 0.15) * 0.5 + 0.5) * 255), 0, 255);
            const tyByte = clamp(Math.round(clamp((yMax - ym) / ySpan, 0, 1) * 255), 0, 255);
            const x0p = u0 * sw;
            const y0p = (1 - v0) * sh;
            const x1p = u1 * sw;
            const y1p = (1 - v1) * sh;
            const x2p = u2 * sw;
            const y2p = (1 - v2) * sh;
            fillTriangleU8(xBuf, sw, sh, x0p, y0p, x1p, y1p, x2p, y2p, xByte);
            fillTriangleU8(tyBuf, sw, sh, x0p, y0p, x1p, y1p, x2p, y2p, tyByte);
        }
    }

    const xBlur = gaussianBlurU8ToFloat01(xBuf, sw, sh, 1.5);
    const tyBlur = gaussianBlurU8ToFloat01(tyBuf, sw, sh, 1.8);
    const xResized = resizeBilinearF32(xBlur, sw, sh, width, height);
    const tyResized = resizeBilinearF32(tyBlur, sw, sh, width, height);
    for (let i = 0; i < xResized.length; i++) {
        xResized[i] = (xResized[i] - 0.5) * 0.3;
    }
    return { xMap: xResized, tyMap: tyResized };
}

function extractHairRegionMask(
    img: RgbaImage,
    hairMesh: ExtractedMesh | null,
): { sampleMask: Uint8Array; applyMask: Uint8Array; sampleCount: number } {
    const { width, height, data } = img;
    const total = width * height;
    const uvExact = rasterizeMeshUvMask(hairMesh, width, height, 0);
    const uvDilated = rasterizeMeshUvMask(hairMesh, width, height, 6);

    const sampleMask = new Uint8Array(total);
    let applyMask: Uint8Array;
    if (uvExact && uvDilated) {
        applyMask = uvDilated;
        let sampleCount = 0;
        for (let i = 0; i < total; i++) {
            const alphaOk = data[i * 4 + 3] > 20;
            const rgbSum = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2];
            if (uvExact[i] && alphaOk && rgbSum > 12) {
                sampleMask[i] = 1;
                sampleCount++;
            }
        }
        return { sampleMask, applyMask, sampleCount };
    }

    // Fallback: right half of texture (standard Sekai hair UV half).
    applyMask = new Uint8Array(total);
    const halfW = width >> 1;
    let sampleCount = 0;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = halfW; x < width; x++) {
            const i = row + x;
            applyMask[i] = 1;
            const alphaOk = data[i * 4 + 3] > 20;
            const rgbSum = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2];
            if (alphaOk && rgbSum > 12) {
                sampleMask[i] = 1;
                sampleCount++;
            }
        }
    }
    return { sampleMask, applyMask, sampleCount };
}

interface OklabAnchors {
    dark: [number, number, number];
    base: [number, number, number];
    hi: [number, number, number];
}

function computeOklabAnchors(labPixels: Float32Array, count: number): OklabAnchors {
    if (count === 0) {
        return { dark: [0.3, 0, 0], base: [0.5, 0, 0], hi: [0.7, 0, 0] };
    }
    const hist = new Float64Array(64);
    const allL = new Float64Array(count);
    for (let i = 0; i < count; i++) {
        const L = labPixels[i * 3];
        allL[i] = L;
        const bin = clamp(Math.floor(L * 64), 0, 63);
        hist[bin] += 1;
    }
    const kernel = [1, 2, 3, 2, 1];
    const smooth = new Float64Array(64);
    for (let i = 0; i < 64; i++) {
        let acc = 0;
        for (let k = -2; k <= 2; k++) {
            const idx = i + k;
            if (idx >= 0 && idx < 64) acc += hist[idx] * kernel[k + 2];
        }
        smooth[i] = acc;
    }
    let peakIdx = 4;
    let peakVal = -1;
    for (let i = 4; i < 62; i++) {
        if (smooth[i] > peakVal) {
            peakVal = smooth[i];
            peakIdx = i;
        }
    }
    const baseLEst = (peakIdx + 0.5) / 64;

    const medianOfSubset = (predicate: (L: number) => boolean, minCount: number, fallback: [number, number, number]): [number, number, number] => {
        const ls: number[] = [];
        const as: number[] = [];
        const bs: number[] = [];
        for (let i = 0; i < count; i++) {
            const L = labPixels[i * 3];
            if (predicate(L)) {
                ls.push(L);
                as.push(labPixels[i * 3 + 1]);
                bs.push(labPixels[i * 3 + 2]);
            }
        }
        if (ls.length < minCount) return [fallback[0], fallback[1], fallback[2]];
        return [median(ls), median(as), median(bs)];
    };

    const allMedian = (): [number, number, number] => {
        const as = new Float64Array(count);
        const bs = new Float64Array(count);
        for (let i = 0; i < count; i++) {
            as[i] = labPixels[i * 3 + 1];
            bs[i] = labPixels[i * 3 + 2];
        }
        return [median(allL), median(as), median(bs)];
    };

    const fallbackAll = allMedian();
    const base = medianOfSubset(L => Math.abs(L - baseLEst) <= 0.045, 40, fallbackAll);
    const p12 = percentile(allL, 12);
    const p90 = percentile(allL, 90);
    const dark = medianOfSubset(L => L <= p12, 10, base);
    const hi = medianOfSubset(L => L >= p90, 10, base);
    dark[0] = Math.min(dark[0], base[0] - 0.015);
    hi[0] = Math.max(hi[0], base[0] + 0.015);
    return { dark, base, hi };
}

function gatherLabByMask(labAll: Float32Array, mask: Uint8Array, extra?: (idx: number) => boolean): { pixels: Float32Array; count: number } {
    const indices: number[] = [];
    for (let i = 0; i < mask.length; i++) {
        if (mask[i] && (!extra || extra(i))) indices.push(i);
    }
    const pixels = new Float32Array(indices.length * 3);
    for (let k = 0; k < indices.length; k++) {
        const i = indices[k];
        pixels[k * 3] = labAll[i * 3];
        pixels[k * 3 + 1] = labAll[i * 3 + 1];
        pixels[k * 3 + 2] = labAll[i * 3 + 2];
    }
    return { pixels, count: indices.length };
}

interface SpatialProfile {
    global: OklabAnchors;
    isSplitLR: boolean;
    negX: OklabAnchors;
    posX: OklabAnchors;
    isGradientY: boolean;
    bandCenters: readonly number[];
    bandDeltas: Array<[number, number, number]>;
    bandBaseL: number[];
}

const BAND_CENTERS = [0.08, 0.3, 0.52, 0.74, 0.92] as const;
const BAND_EDGES: ReadonlyArray<[number, number]> = [
    [0.0, 0.22],
    [0.2, 0.42],
    [0.4, 0.64],
    [0.62, 0.84],
    [0.8, 1.01],
];

function analyzeSpatialProfile(
    labAll: Float32Array,
    width: number,
    height: number,
    sampleMask: Uint8Array,
    hairMesh: ExtractedMesh | null,
    xMap: Float32Array | null,
    tyMap: Float32Array | null,
): SpatialProfile {
    const globalGathered = gatherLabByMask(labAll, sampleMask);
    const globalAnc = computeOklabAnchors(globalGathered.pixels, globalGathered.count);

    const info: SpatialProfile = {
        global: globalAnc,
        isSplitLR: false,
        negX: globalAnc,
        posX: globalAnc,
        isGradientY: false,
        bandCenters: BAND_CENTERS,
        bandDeltas: [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
        ],
        bandBaseL: [globalAnc.base[0], globalAnc.base[0], globalAnc.base[0], globalAnc.base[0], globalAnc.base[0]],
    };

    if (hairMesh && hairMesh.positionsUnity.length / 3 > 30) {
        const nVerts = Math.floor(hairMesh.positionsUnity.length / 3);
        const v = hairMesh.positionsUnity;
        const uv = hairMesh.uv0;
        const negList: number[] = [];
        const posList: number[] = [];
        for (let i = 0; i < nVerts; i++) {
            const x = v[i * 3];
            const px = clamp(Math.floor(posMod(uv[i * 2], 1) * width), 0, width - 1);
            const py = clamp(Math.floor((1 - posMod(uv[i * 2 + 1], 1)) * height), 0, height - 1);
            const pIdx = py * width + px;
            if (x < -0.015) {
                negList.push(labAll[pIdx * 3], labAll[pIdx * 3 + 1], labAll[pIdx * 3 + 2]);
            } else if (x > 0.015) {
                posList.push(labAll[pIdx * 3], labAll[pIdx * 3 + 1], labAll[pIdx * 3 + 2]);
            }
        }
        const nNeg = negList.length / 3;
        const nPos = posList.length / 3;
        if (nNeg >= 30 && nPos >= 30) {
            const ancN = computeOklabAnchors(Float32Array.from(negList), nNeg);
            const ancP = computeOklabAnchors(Float32Array.from(posList), nPos);
            const de = Math.hypot(
                ancN.base[0] - ancP.base[0],
                ancN.base[1] - ancP.base[1],
                ancN.base[2] - ancP.base[2],
            );
            if (de > 0.14) {
                info.isSplitLR = true;
                info.negX = ancN;
                info.posX = ancP;
            }
        }
    }

    if (!xMap || !tyMap) return info;

    const bandMedians: Array<[number, number, number]> = [];
    for (let k = 0; k < BAND_EDGES.length; k++) {
        const [lo, hi] = BAND_EDGES[k];
        const gathered = gatherLabByMask(labAll, sampleMask, i => tyMap[i] >= lo && tyMap[i] < hi);
        if (gathered.count >= 80) {
            bandMedians.push(computeOklabAnchors(gathered.pixels, gathered.count).base);
        } else {
            bandMedians.push([globalAnc.base[0], globalAnc.base[1], globalAnc.base[2]]);
        }
    }
    const deY = Math.hypot(
        bandMedians[0][0] - bandMedians[4][0],
        bandMedians[0][1] - bandMedians[4][1],
        bandMedians[0][2] - bandMedians[4][2],
    );
    const chromaDeY = Math.hypot(
        bandMedians[0][1] - bandMedians[4][1],
        bandMedians[0][2] - bandMedians[4][2],
    );
    info.bandBaseL = bandMedians.map(b => b[0]);
    if ((deY > 0.065 || chromaDeY > 0.032) && !info.isSplitLR) {
        info.isGradientY = true;
        info.bandDeltas = bandMedians.map(b => [
            clamp(b[0] - globalAnc.base[0], -0.14, 0.11),
            b[1] - globalAnc.base[1],
            b[2] - globalAnc.base[2],
        ]);
    }
    return info;
}

function interp1d(x: number, xs: readonly number[], ys: readonly number[]): number {
    if (x <= xs[0]) return ys[0];
    const last = xs.length - 1;
    if (x >= xs[last]) return ys[last];
    for (let i = 0; i < last; i++) {
        if (x >= xs[i] && x <= xs[i + 1]) {
            const t = (x - xs[i]) / Math.max(xs[i + 1] - xs[i], 1e-8);
            return ys[i] + (ys[i + 1] - ys[i]) * t;
        }
    }
    return ys[last];
}

function cleanupAccContactShadow(
    img: RgbaImage,
    hairMesh: ExtractedMesh,
    accMesh: ExtractedMesh | null,
    baseL: number,
): { image: RgbaImage; contactVerts: number } {
    if (!accMesh || accMesh.positionsUnity.length === 0) {
        return { image: img, contactVerts: 0 };
    }
    const hv = hairMesh.positionsUnity;
    const av = accMesh.positionsUnity;
    const nH = Math.floor(hv.length / 3);
    const nA = Math.floor(av.length / 3);
    const contactV = new Uint8Array(nH);
    let contactCount = 0;
    const thresh2 = 0.0085 * 0.0085;

    for (let i = 0; i < nH; i++) {
        const hx = hv[i * 3];
        const hy = hv[i * 3 + 1];
        const hz = hv[i * 3 + 2];
        for (let j = 0; j < nA; j++) {
            const dx = hx - av[j * 3];
            const dy = hy - av[j * 3 + 1];
            const dz = hz - av[j * 3 + 2];
            if (dx * dx + dy * dy + dz * dz < thresh2) {
                contactV[i] = 1;
                contactCount++;
                break;
            }
        }
    }
    if (contactCount === 0) return { image: img, contactVerts: 0 };

    const { width, height } = img;
    const cBuf = new Uint8Array(width * height);
    const uv = hairMesh.uv0;
    for (const sm of hairMesh.submeshes) {
        const idx = sm.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            if (!(contactV[i0] || contactV[i1] || contactV[i2])) continue;
            const u0 = posMod(uv[i0 * 2], 1);
            const v0 = posMod(uv[i0 * 2 + 1], 1);
            const u1 = posMod(uv[i1 * 2], 1);
            const v1 = posMod(uv[i1 * 2 + 1], 1);
            const u2 = posMod(uv[i2 * 2], 1);
            const v2 = posMod(uv[i2 * 2 + 1], 1);
            if (Math.max(Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u0 - u2)) > 0.45) continue;
            fillTriangleU8(
                cBuf,
                width,
                height,
                u0 * width,
                (1 - v0) * height,
                u1 * width,
                (1 - v1) * height,
                u2 * width,
                (1 - v2) * height,
                255,
            );
        }
    }

    const cMask = gaussianBlurF32(
        Float32Array.from(cBuf, v => v / 255),
        width,
        height,
        4.0,
    );
    const outData = new Uint8ClampedArray(img.data);
    const total = width * height;
    for (let i = 0; i < total; i++) {
        const w = cMask[i];
        if (w <= 1e-4) continue;
        const [L, a, b] = srgbToOklab(outData[i * 4] / 255, outData[i * 4 + 1] / 255, outData[i * 4 + 2] / 255);
        const deficit = clamp(baseL - 0.1 - L, 0, 0.25);
        if (deficit <= 1e-5) continue;
        const newL = clamp(L + deficit * w * 0.72, 0.02, 0.99);
        const [r, g, bOut] = oklabToSrgb(newL, a, b);
        outData[i * 4] = clamp(Math.floor(r * 255 + 0.5), 0, 255);
        outData[i * 4 + 1] = clamp(Math.floor(g * 255 + 0.5), 0, 255);
        outData[i * 4 + 2] = clamp(Math.floor(bOut * 255 + 0.5), 0, 255);
    }
    return { image: { width, height, data: outData }, contactVerts: contactCount };
}

export interface DyeHairOptions {
    srcHairMesh?: ExtractedMesh | null;
    tgtHairMesh?: ExtractedMesh | null;
    srcAccMesh?: ExtractedMesh | null;
    forceTargetSide?: "negX" | "posX" | null;
    strength?: number;
    spatialWeight?: number;
    hueShiftDeg?: number;
    satScale?: number;
    lightShift?: number;
}

export function dyeHairTextureOklab(
    srcImg: RgbaImage,
    tgtImg: RgbaImage,
    options: DyeHairOptions = {},
): HairSwapDyeResult {
    const srcHairMesh = options.srcHairMesh ?? null;
    const tgtHairMesh = options.tgtHairMesh ?? null;
    const srcAccMesh = options.srcAccMesh ?? null;
    const forceTargetSide = options.forceTargetSide ?? null;
    const strength = options.strength ?? 1.0;
    const spatialWeight = options.spatialWeight ?? 1.0;
    const hueShiftDeg = options.hueShiftDeg ?? 0.0;
    const satScale = options.satScale ?? 1.0;
    const lightShift = options.lightShift ?? 0.0;

    const { sampleMask: srcSampleMask, applyMask: srcApplyMask, sampleCount: srcCount } = extractHairRegionMask(srcImg, srcHairMesh);
    const { sampleMask: tgtSampleMask, sampleCount: tgtCount } = extractHairRegionMask(tgtImg, tgtHairMesh);

    if (srcCount < 50 || tgtCount < 50) {
        return {
            image: { width: srcImg.width, height: srcImg.height, data: new Uint8ClampedArray(srcImg.data) },
            swatches: {
                sourceHex: "#888888",
                targetHex: "#888888",
                resultHex: "#888888",
                modeTag: "fallback",
                targetSplitLR: false,
                targetGradientY: false,
                sourceSplitLR: false,
                accContactVerts: 0,
            },
        };
    }

    const { xMap: srcXMap, tyMap: srcTyMap } = rasterizeHairSpatialMaps(srcHairMesh, srcImg.width, srcImg.height);
    const { xMap: tgtXMap, tyMap: tgtTyMap } = rasterizeHairSpatialMaps(tgtHairMesh, tgtImg.width, tgtImg.height);

    let workingSrc = srcImg;
    let srcLabAll = imageToOklab(workingSrc);
    const tgtLabAll = imageToOklab(tgtImg);

    const profS = analyzeSpatialProfile(srcLabAll, srcImg.width, srcImg.height, srcSampleMask, srcHairMesh, srcXMap, srcTyMap);
    const profT = analyzeSpatialProfile(tgtLabAll, tgtImg.width, tgtImg.height, tgtSampleMask, tgtHairMesh, tgtXMap, tgtTyMap);

    let accContactVerts = 0;
    if (srcAccMesh && srcHairMesh) {
        const cleaned = cleanupAccContactShadow(workingSrc, srcHairMesh, srcAccMesh, profS.global.base[0]);
        workingSrc = cleaned.image;
        accContactVerts = cleaned.contactVerts;
        if (accContactVerts > 0) {
            srcLabAll = imageToOklab(workingSrc);
        }
    }

    const sp = clamp(spatialWeight, 0, 1.5);
    const kSp = Math.min(1, sp);
    const srcChroma = Math.hypot(profS.global.base[1], profS.global.base[2]);
    const tgtChroma = Math.hypot(profT.global.base[1], profT.global.base[2]);
    const resScale = Math.min(0.16, (0.16 * (tgtChroma + 0.015)) / (srcChroma + 0.04));

    const hasHue = Math.abs(hueShiftDeg) > 1e-4;
    const rad = (hueShiftDeg * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const hasSat = Math.abs(satScale - 1) > 1e-4;
    const hasLight = Math.abs(lightShift) > 1e-4;
    const kStrength = clamp(strength, 0, 1);

    const bandDeltaL = profT.bandDeltas.map(d => d[0]);
    const bandDeltaA = profT.bandDeltas.map(d => d[1]);
    const bandDeltaB = profT.bandDeltas.map(d => d[2]);

    const outData = new Uint8ClampedArray(workingSrc.data);
    const total = workingSrc.width * workingSrc.height;

    for (let i = 0; i < total; i++) {
        if (!srcApplyMask[i]) continue;
        const L = srcLabAll[i * 3];
        const a = srcLabAll[i * 3 + 1];
        const b = srcLabAll[i * 3 + 2];

        // Source anchors
        let sDarkL: number;
        let sDarkA: number;
        let sDarkB: number;
        let sBaseL: number;
        let sBaseA: number;
        let sBaseB: number;
        let sHiL: number;
        let sHiA: number;
        let sHiB: number;

        if (profS.isSplitLR && srcXMap) {
            const wx = smoothstepScalar(-0.012, 0.012, srcXMap[i]);
            const inv = 1 - wx;
            sDarkL = profS.negX.dark[0] * inv + profS.posX.dark[0] * wx;
            sDarkA = profS.negX.dark[1] * inv + profS.posX.dark[1] * wx;
            sDarkB = profS.negX.dark[2] * inv + profS.posX.dark[2] * wx;
            sBaseL = profS.negX.base[0] * inv + profS.posX.base[0] * wx;
            sBaseA = profS.negX.base[1] * inv + profS.posX.base[1] * wx;
            sBaseB = profS.negX.base[2] * inv + profS.posX.base[2] * wx;
            sHiL = profS.negX.hi[0] * inv + profS.posX.hi[0] * wx;
            sHiA = profS.negX.hi[1] * inv + profS.posX.hi[1] * wx;
            sHiB = profS.negX.hi[2] * inv + profS.posX.hi[2] * wx;
        } else {
            sDarkL = profS.global.dark[0];
            sDarkA = profS.global.dark[1];
            sDarkB = profS.global.dark[2];
            sBaseL = profS.global.base[0];
            sBaseA = profS.global.base[1];
            sBaseB = profS.global.base[2];
            sHiL = profS.global.hi[0];
            sHiA = profS.global.hi[1];
            sHiB = profS.global.hi[2];
            if (profS.isGradientY && srcTyMap && !profT.isGradientY) {
                const sBandL = interp1d(srcTyMap[i], profS.bandCenters, profS.bandBaseL);
                const deltaSL = clamp(sBandL - profS.global.base[0], -0.1, 0.1) * 0.65;
                sBaseL = clamp(sBaseL + deltaSL, 0.08, 0.94);
            }
        }

        // Target anchors
        let tDarkL: number;
        let tDarkA: number;
        let tDarkB: number;
        let tBaseL: number;
        let tBaseA: number;
        let tBaseB: number;
        let tHiL: number;
        let tHiA: number;
        let tHiB: number;

        if ((forceTargetSide === "negX" || forceTargetSide === "posX") && profT.isSplitLR && sp > 0.01) {
            const side = profT[forceTargetSide];
            const inv = 1 - kSp;
            tDarkL = profT.global.dark[0] * inv + side.dark[0] * kSp;
            tDarkA = profT.global.dark[1] * inv + side.dark[1] * kSp;
            tDarkB = profT.global.dark[2] * inv + side.dark[2] * kSp;
            tBaseL = profT.global.base[0] * inv + side.base[0] * kSp;
            tBaseA = profT.global.base[1] * inv + side.base[1] * kSp;
            tBaseB = profT.global.base[2] * inv + side.base[2] * kSp;
            tHiL = profT.global.hi[0] * inv + side.hi[0] * kSp;
            tHiA = profT.global.hi[1] * inv + side.hi[1] * kSp;
            tHiB = profT.global.hi[2] * inv + side.hi[2] * kSp;
        } else if (profT.isSplitLR && srcXMap && sp > 0.01) {
            const wx = smoothstepScalar(-0.012, 0.012, srcXMap[i]);
            const invX = 1 - wx;
            const invK = 1 - kSp;
            tDarkL = profT.global.dark[0] * invK + (profT.negX.dark[0] * invX + profT.posX.dark[0] * wx) * kSp;
            tDarkA = profT.global.dark[1] * invK + (profT.negX.dark[1] * invX + profT.posX.dark[1] * wx) * kSp;
            tDarkB = profT.global.dark[2] * invK + (profT.negX.dark[2] * invX + profT.posX.dark[2] * wx) * kSp;
            tBaseL = profT.global.base[0] * invK + (profT.negX.base[0] * invX + profT.posX.base[0] * wx) * kSp;
            tBaseA = profT.global.base[1] * invK + (profT.negX.base[1] * invX + profT.posX.base[1] * wx) * kSp;
            tBaseB = profT.global.base[2] * invK + (profT.negX.base[2] * invX + profT.posX.base[2] * wx) * kSp;
            tHiL = profT.global.hi[0] * invK + (profT.negX.hi[0] * invX + profT.posX.hi[0] * wx) * kSp;
            tHiA = profT.global.hi[1] * invK + (profT.negX.hi[1] * invX + profT.posX.hi[1] * wx) * kSp;
            tHiB = profT.global.hi[2] * invK + (profT.negX.hi[2] * invX + profT.posX.hi[2] * wx) * kSp;
        } else {
            tDarkL = profT.global.dark[0];
            tDarkA = profT.global.dark[1];
            tDarkB = profT.global.dark[2];
            tBaseL = profT.global.base[0];
            tBaseA = profT.global.base[1];
            tBaseB = profT.global.base[2];
            tHiL = profT.global.hi[0];
            tHiA = profT.global.hi[1];
            tHiB = profT.global.hi[2];
        }

        if (profT.isGradientY && srcTyMap && sp > 0.01) {
            const ty = srcTyMap[i];
            const dL = interp1d(ty, profT.bandCenters, bandDeltaL) * sp;
            const da = interp1d(ty, profT.bandCenters, bandDeltaA) * sp;
            const db = interp1d(ty, profT.bandCenters, bandDeltaB) * sp;
            tBaseL += dL;
            tBaseA += da;
            tBaseB += db;
            tDarkL += dL * 0.8;
            tDarkA += da * 0.9;
            tDarkB += db * 0.9;
            tHiL += dL * 0.55;
            tHiA += da * 0.7;
            tHiB += db * 0.7;
        }

        const tLo = clamp((L - sBaseL) / Math.max(sBaseL - sDarkL, 0.04), -1.6, 0);
        const tHiC = clamp((L - sBaseL) / Math.max(sHiL - sBaseL, 0.04), 0, 1.5);

        let newL = L <= sBaseL
            ? tBaseL + tLo * Math.max(tBaseL - tDarkL, 0.015)
            : tBaseL + tHiC * Math.max(tHiL - tBaseL, 0.015);

        const wD = clamp(-tLo, 0, 1);
        const wH = clamp(tHiC, 0, 1);
        const refA = L <= sBaseL ? tBaseA + wD * (tDarkA - tBaseA) : tBaseA + wH * (tHiA - tBaseA);
        const refB = L <= sBaseL ? tBaseB + wD * (tDarkB - tBaseB) : tBaseB + wH * (tHiB - tBaseB);
        const sRefA = L <= sBaseL ? sBaseA + wD * (sDarkA - sBaseA) : sBaseA + wH * (sHiA - sBaseA);
        const sRefB = L <= sBaseL ? sBaseB + wD * (sDarkB - sBaseB) : sBaseB + wH * (sHiB - sBaseB);

        let newA = refA + (a - sRefA) * resScale;
        let newB = refB + (b - sRefB) * resScale;

        if (hasHue) {
            const ra = newA * ca - newB * sa;
            const rb = newA * sa + newB * ca;
            newA = ra;
            newB = rb;
        }
        if (hasSat) {
            newA *= satScale;
            newB *= satScale;
        }
        if (hasLight) {
            newL += lightShift;
        }
        newL = clamp(newL, 0.02, 0.99);

        if (kStrength < 0.999) {
            newL = L * (1 - kStrength) + newL * kStrength;
            newA = a * (1 - kStrength) + newA * kStrength;
            newB = b * (1 - kStrength) + newB * kStrength;
        }

        const [rOut, gOut, bOut] = oklabToSrgb(newL, newA, newB);
        outData[i * 4] = clamp(Math.floor(rOut * 255 + 0.5), 0, 255);
        outData[i * 4 + 1] = clamp(Math.floor(gOut * 255 + 0.5), 0, 255);
        outData[i * 4 + 2] = clamp(Math.floor(bOut * 255 + 0.5), 0, 255);
    }

    const outImg: RgbaImage = { width: workingSrc.width, height: workingSrc.height, data: outData };
    const resultLab = imageToOklab(outImg);
    const resultGathered = gatherLabByMask(resultLab, srcSampleMask);
    const ancR = computeOklabAnchors(resultGathered.pixels, resultGathered.count);

    const modeTag: HairDyeModeTag = profT.isSplitLR
        ? "split_lr"
        : profT.isGradientY
            ? "gradient_y"
            : "oklab";

    const swatches: HairSwapSwatches = {
        sourceHex: oklabToHex(profS.global.base),
        targetHex: oklabToHex(profT.global.base),
        resultHex: oklabToHex(ancR.base),
        modeTag,
        targetSplitLR: profT.isSplitLR,
        targetGradientY: profT.isGradientY,
        sourceSplitLR: profS.isSplitLR,
        accContactVerts,
    };

    return { image: outImg, swatches };
}
