/**
 * Cleans the target character's baked forehead bang shadow and optionally
 * rebakes a soft projected shadow from the fitted donor hair silhouette.
 *
 * Faithful pure-TypeScript port of SekaiGachaCostume's `process_face_forehead_texture`.
 */
import { extractFaceAnatomy } from "./fit.ts";
import { clamp, fillTriangleU8, gaussianBlurU8ToFloat01, median, percentile, posMod } from "./raster.ts";
import type { ExtractedMesh, ForeheadMode, RgbaImage } from "./types.ts";

function hexToRgb255(hexStr: string, fallback: [number, number, number] = [228, 197, 204]): [number, number, number] {
    const s = (hexStr || "").trim().replace(/^#/, "");
    if (s.length === 6) {
        const r = Number.parseInt(s.slice(0, 2), 16);
        const g = Number.parseInt(s.slice(2, 4), 16);
        const b = Number.parseInt(s.slice(4, 6), 16);
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
            return [r, g, b];
        }
    }
    return fallback;
}

export function processFaceForeheadTexture(
    img: RgbaImage,
    faceMesh: ExtractedMesh,
    fittedHairPtsUnity: Float32Array,
    hairMesh: ExtractedMesh,
    skinShadowHex: string,
    mode: ForeheadMode = "rebake",
): RgbaImage {
    const { width: w, height: h, data: srcData } = img;
    if (mode === "raw" || faceMesh.positionsUnity.length === 0 || faceMesh.uv0.length === 0) {
        return { width: w, height: h, data: new Uint8ClampedArray(srcData) };
    }

    const v = faceMesh.positionsUnity;
    const uv = faceMesh.uv0;
    const anat = extractFaceAnatomy(faceMesh);
    const { browY, eyeY, yMax } = anat.metrics;

    const faceTris: Uint32Array[] = [];
    const faceIdxSet = new Set<number>();
    for (const sm of faceMesh.submeshes) {
        if (sm.materialKind !== "face") continue;
        faceTris.push(sm.indices);
        for (let i = 0; i < sm.indices.length; i++) faceIdxSet.add(sm.indices[i]);
    }
    if (faceTris.length === 0) {
        return { width: w, height: h, data: new Uint8ClampedArray(srcData) };
    }

    // Sample clean lit forehead/bridge skin color.
    const sampleIndices: number[] = [];
    for (const vi of faceIdxSet) {
        const vx = v[vi * 3];
        const vy = v[vi * 3 + 1];
        const vz = v[vi * 3 + 2];
        if (vy >= browY - 0.014 && vy <= browY - 0.001 && Math.abs(vx) <= 0.018 && vz >= 0.035) {
            sampleIndices.push(vi);
        }
    }

    let cleanSkin: [number, number, number];
    if (sampleIndices.length >= 4) {
        const lumas = new Float64Array(sampleIndices.length);
        const rs = new Float64Array(sampleIndices.length);
        const gs = new Float64Array(sampleIndices.length);
        const bs = new Float64Array(sampleIndices.length);
        for (let i = 0; i < sampleIndices.length; i++) {
            const vi = sampleIndices[i];
            const px = clamp(Math.floor(posMod(uv[vi * 2], 1) * w), 0, w - 1);
            const py = clamp(Math.floor((1 - posMod(uv[vi * 2 + 1], 1)) * h), 0, h - 1);
            const p = (py * w + px) * 4;
            rs[i] = srcData[p];
            gs[i] = srcData[p + 1];
            bs[i] = srcData[p + 2];
            lumas[i] = 0.299 * rs[i] + 0.587 * gs[i] + 0.114 * bs[i];
        }
        const cut = percentile(lumas, 55);
        const topR: number[] = [];
        const topG: number[] = [];
        const topB: number[] = [];
        for (let i = 0; i < sampleIndices.length; i++) {
            if (lumas[i] >= cut) {
                topR.push(rs[i]);
                topG.push(gs[i]);
                topB.push(bs[i]);
            }
        }
        cleanSkin = topR.length > 0
            ? [median(topR), median(topG), median(topB)]
            : [median(rs), median(gs), median(bs)];
    } else {
        const rs: number[] = [];
        const gs: number[] = [];
        const bs: number[] = [];
        const y0 = Math.floor(0.76 * h);
        const y1 = Math.floor(0.84 * h);
        const x0 = Math.floor(0.2 * w);
        const x1 = Math.floor(0.3 * w);
        for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
                const p = (y * w + x) * 4;
                rs.push(srcData[p]);
                gs.push(srcData[p + 1]);
                bs.push(srcData[p + 2]);
            }
        }
        cleanSkin = rs.length > 0 ? [median(rs), median(gs), median(bs)] : [245, 226, 215];
    }

    // Build forehead cleanup mask in UV space.
    const maskBuf = new Uint8Array(w * h);
    for (const idx of faceTris) {
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            const yMean = (v[i0 * 3 + 1] + v[i1 * 3 + 1] + v[i2 * 3 + 1]) / 3;
            const zMean = (v[i0 * 3 + 2] + v[i1 * 3 + 2] + v[i2 * 3 + 2]) / 3;
            if (yMean <= browY + 0.0015 || zMean < -0.005) continue;
            const s = clamp((yMean - (browY + 0.0015)) / 0.011, 0, 1);
            const val = Math.round(s * s * (3 - 2 * s) * 255);
            if (val <= 0) continue;
            const u0 = posMod(uv[i0 * 2], 1);
            const v0 = posMod(uv[i0 * 2 + 1], 1);
            const u1 = posMod(uv[i1 * 2], 1);
            const v1 = posMod(uv[i1 * 2 + 1], 1);
            const u2 = posMod(uv[i2 * 2], 1);
            const v2 = posMod(uv[i2 * 2 + 1], 1);
            if (Math.max(Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u0 - u2)) > 0.35) continue;
            fillTriangleU8(
                maskBuf,
                w,
                h,
                u0 * w,
                (1 - v0) * h,
                u1 * w,
                (1 - v1) * h,
                u2 * w,
                (1 - v2) * h,
                val,
            );
        }
    }

    const wMap = gaussianBlurU8ToFloat01(maskBuf, w, h, Math.max(3, w * 0.008));
    const total = w * h;
    const cleanRgb = new Float32Array(total * 3);
    const cleanData = new Uint8ClampedArray(srcData);

    for (let i = 0; i < total; i++) {
        const r = srcData[i * 4];
        const g = srcData[i * 4 + 1];
        const b = srcData[i * 4 + 2];
        const diff = Math.hypot(r - cleanSkin[0], g - cleanSkin[1], b - cleanSkin[2]);
        const shadowStrength = clamp((diff - 4) / 18, 0, 1);
        const blend = wMap[i] * shadowStrength * 0.94;
        const cr = r * (1 - blend) + cleanSkin[0] * blend;
        const cg = g * (1 - blend) + cleanSkin[1] * blend;
        const cb = b * (1 - blend) + cleanSkin[2] * blend;
        cleanRgb[i * 3] = cr;
        cleanRgb[i * 3 + 1] = cg;
        cleanRgb[i * 3 + 2] = cb;
        cleanData[i * 4] = clamp(Math.floor(cr + 0.5), 0, 255);
        cleanData[i * 4 + 1] = clamp(Math.floor(cg + 0.5), 0, 255);
        cleanData[i * 4 + 2] = clamp(Math.floor(cb + 0.5), 0, 255);
    }

    if (mode === "clean") {
        return { width: w, height: h, data: cleanData };
    }

    // Project fitted donor bang silhouette onto frontal 256x256 shadow plane.
    const projSize = 256;
    const xMinP = -0.075;
    const xMaxP = 0.075;
    const yMinP = eyeY - 0.006;
    const yMaxP = yMax + 0.025;
    const shiftX = 0.0018;
    const shiftY = -0.005;

    const projBuf = new Uint8Array(projSize * projSize);
    for (const sm of hairMesh.submeshes) {
        const idx = sm.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            const zMean = (fittedHairPtsUnity[i0 * 3 + 2] + fittedHairPtsUnity[i1 * 3 + 2] + fittedHairPtsUnity[i2 * 3 + 2]) / 3;
            const yMean = (fittedHairPtsUnity[i0 * 3 + 1] + fittedHairPtsUnity[i1 * 3 + 1] + fittedHairPtsUnity[i2 * 3 + 1]) / 3;
            if (zMean < 0.018 || yMean < eyeY - 0.005) continue;
            const p0x = ((fittedHairPtsUnity[i0 * 3] + shiftX - xMinP) / (xMaxP - xMinP)) * projSize;
            const p0y = (1 - (fittedHairPtsUnity[i0 * 3 + 1] + shiftY - yMinP) / (yMaxP - yMinP)) * projSize;
            const p1x = ((fittedHairPtsUnity[i1 * 3] + shiftX - xMinP) / (xMaxP - xMinP)) * projSize;
            const p1y = (1 - (fittedHairPtsUnity[i1 * 3 + 1] + shiftY - yMinP) / (yMaxP - yMinP)) * projSize;
            const p2x = ((fittedHairPtsUnity[i2 * 3] + shiftX - xMinP) / (xMaxP - xMinP)) * projSize;
            const p2y = (1 - (fittedHairPtsUnity[i2 * 3 + 1] + shiftY - yMinP) / (yMaxP - yMinP)) * projSize;
            fillTriangleU8(projBuf, projSize, projSize, p0x, p0y, p1x, p1y, p2x, p2y, 255);
        }
    }

    const projArr = gaussianBlurU8ToFloat01(projBuf, projSize, projSize, 5.5);

    const shadUvBuf = new Uint8Array(w * h);
    for (const idx of faceTris) {
        for (let t = 0; t + 2 < idx.length; t += 3) {
            const i0 = idx[t];
            const i1 = idx[t + 1];
            const i2 = idx[t + 2];
            const xMean = (v[i0 * 3] + v[i1 * 3] + v[i2 * 3]) / 3;
            const yMean = (v[i0 * 3 + 1] + v[i1 * 3 + 1] + v[i2 * 3 + 1]) / 3;
            const zMean = (v[i0 * 3 + 2] + v[i1 * 3 + 2] + v[i2 * 3 + 2]) / 3;
            if (yMean < browY - 0.004 || zMean < 0.012) continue;
            const pxF = clamp(Math.floor(((xMean - xMinP) / (xMaxP - xMinP)) * projSize), 0, projSize - 1);
            const pyF = clamp(Math.floor((1 - (yMean - yMinP) / (yMaxP - yMinP)) * projSize), 0, projSize - 1);
            const occ = projArr[pyF * projSize + pxF];
            if (occ <= 0.02) continue;
            const vFade = clamp((yMean - (browY - 0.004)) / 0.012, 0, 1);
            const val = Math.round(occ * vFade * 255);
            if (val <= 2) continue;
            const u0 = posMod(uv[i0 * 2], 1);
            const v0 = posMod(uv[i0 * 2 + 1], 1);
            const u1 = posMod(uv[i1 * 2], 1);
            const v1 = posMod(uv[i1 * 2 + 1], 1);
            const u2 = posMod(uv[i2 * 2], 1);
            const v2 = posMod(uv[i2 * 2 + 1], 1);
            if (Math.max(Math.abs(u0 - u1), Math.abs(u1 - u2), Math.abs(u0 - u2)) > 0.35) continue;
            fillTriangleU8(
                shadUvBuf,
                w,
                h,
                u0 * w,
                (1 - v0) * h,
                u1 * w,
                (1 - v1) * h,
                u2 * w,
                (1 - v2) * h,
                val,
            );
        }
    }

    const shadUv = gaussianBlurU8ToFloat01(shadUvBuf, w, h, Math.max(4, w * 0.007));
    const shadowTint = hexToRgb255(skinShadowHex);
    const cleanLuma = 0.299 * cleanSkin[0] + 0.587 * cleanSkin[1] + 0.114 * cleanSkin[2];
    const tintLuma = 0.299 * shadowTint[0] + 0.587 * shadowTint[1] + 0.114 * shadowTint[2];
    if (cleanLuma < tintLuma * 0.96) {
        const s = (cleanLuma / Math.max(tintLuma, 1)) * 0.9;
        shadowTint[0] *= s;
        shadowTint[1] *= s;
        shadowTint[2] *= s;
    }

    const outData = new Uint8ClampedArray(cleanData);
    for (let i = 0; i < total; i++) {
        const alpha = shadUv[i] * 0.44;
        if (alpha <= 1e-4) continue;
        const rr = cleanRgb[i * 3] * (1 - alpha) + shadowTint[0] * alpha;
        const rg = cleanRgb[i * 3 + 1] * (1 - alpha) + shadowTint[1] * alpha;
        const rb = cleanRgb[i * 3 + 2] * (1 - alpha) + shadowTint[2] * alpha;
        outData[i * 4] = clamp(Math.floor(rr + 0.5), 0, 255);
        outData[i * 4 + 1] = clamp(Math.floor(rg + 0.5), 0, 255);
        outData[i * 4 + 2] = clamp(Math.floor(rb + 0.5), 0, 255);
    }
    return { width: w, height: h, data: outData };
}
