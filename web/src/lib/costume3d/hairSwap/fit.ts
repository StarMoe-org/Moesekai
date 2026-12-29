/**
 * 3D skull spherical envelope fitting, eye-level bang alignment, open-border
 * ear/temple Shepard IDW seam stitching, relative-clearance pushout, and
 * SHFD v1 binary displacement packing (Unity LH space).
 *
 * Faithful pure-TypeScript port of SekaiGachaCostume's `compute_hair_fit_delta`.
 */
import { clamp, percentile, smoothstepScalar } from "./raster.ts";
import type { ExtractedMesh, FaceAnatomyMetrics, HairSwapFitResult } from "./types.ts";

export const SHFD_MAGIC = 0x44464853; // ASCII "SHFD" little-endian
export const SHFD_HEADER_BYTES = 24;
export const SKULL_CENTER: readonly [number, number, number] = [0.0, 0.084, 0.002];

const N_AZ = 72;
const N_EL = 36;

export function extractFaceAnatomy(faceMesh: ExtractedMesh): {
    skinVerts: Float64Array;
    skinCount: number;
    metrics: FaceAnatomyMetrics;
} {
    const v = faceMesh.positionsUnity;
    const nVerts = Math.floor(v.length / 3);
    const skinIdxSet = new Set<number>();
    const eyeYs: number[] = [];
    const browYs: number[] = [];

    for (const sm of faceMesh.submeshes) {
        if (sm.indices.length === 0) continue;
        const unique = new Set<number>();
        for (let i = 0; i < sm.indices.length; i++) {
            const vi = sm.indices[i];
            if (vi < nVerts) unique.add(vi);
        }
        if (unique.size === 0) continue;
        if (sm.materialKind === "face") {
            for (const vi of unique) skinIdxSet.add(vi);
        } else if (sm.materialKind === "eye") {
            let sum = 0;
            for (const vi of unique) sum += v[vi * 3 + 1];
            eyeYs.push(sum / unique.size);
        } else if (sm.materialKind === "eyebrow") {
            let sum = 0;
            for (const vi of unique) sum += v[vi * 3 + 1];
            browYs.push(sum / unique.size);
        }
    }

    const skinIndices = skinIdxSet.size > 0
        ? Array.from(skinIdxSet)
        : Array.from({ length: nVerts }, (_, i) => i);
    const skinCount = skinIndices.length;
    const skinVerts = new Float64Array(skinCount * 3);
    const allY = new Float64Array(skinCount);
    const midAbsX: number[] = [];
    const foreheadZ: number[] = [];
    const allZ = new Float64Array(skinCount);

    for (let i = 0; i < skinCount; i++) {
        const vi = skinIndices[i];
        const x = v[vi * 3];
        const y = v[vi * 3 + 1];
        const z = v[vi * 3 + 2];
        skinVerts[i * 3] = x;
        skinVerts[i * 3 + 1] = y;
        skinVerts[i * 3 + 2] = z;
        allY[i] = y;
        allZ[i] = z;
        if (y >= 0.055 && y <= 0.125) midAbsX.push(Math.abs(x));
        if (y >= 0.095 && y <= 0.145 && Math.abs(x) <= 0.045) foreheadZ.push(z);
    }

    const widthSource = midAbsX.length >= 20
        ? midAbsX
        : Array.from({ length: skinCount }, (_, i) => Math.abs(skinVerts[i * 3]));
    const halfWidth = percentile(widthSource, 98.5);
    const yMax = percentile(allY, 99.5);
    const yMin = percentile(allY, 2.0);
    const zForehead = foreheadZ.length >= 10 ? percentile(foreheadZ, 95.0) : percentile(allZ, 95.0);
    const mean = (arr: number[], fallback: number) =>
        arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback;

    return {
        skinVerts,
        skinCount,
        metrics: {
            halfWidth,
            yMax,
            yMin,
            zForehead,
            eyeY: mean(eyeYs, 0.0785),
            browY: mean(browYs, 0.097),
        },
    };
}

interface SphericalEnvelope {
    grid: Float64Array;
    valid: Float64Array;
    nEl: number;
    nAz: number;
}

function buildSphericalSkullEnvelope(
    faceVerts: Float64Array,
    vertCount: number,
    center: readonly [number, number, number] = SKULL_CENTER,
    nAz = N_AZ,
    nEl = N_EL,
): SphericalEnvelope {
    const size = nEl * nAz;
    const grid = new Float64Array(size);
    const valid = new Float64Array(size);
    const cx = center[0];
    const cy = center[1];
    const cz = center[2];

    for (let i = 0; i < vertCount; i++) {
        const rx = faceVerts[i * 3] - cx;
        const ry = faceVerts[i * 3 + 1] - cy;
        const rz = faceVerts[i * 3 + 2] - cz;
        const r = Math.hypot(rx, ry, rz);
        const az = Math.atan2(rx, rz);
        const el = Math.asin(clamp(ry / Math.max(r, 1e-7), -1, 1));
        const aIdx = clamp(Math.floor(((az + Math.PI) / (2 * Math.PI)) * nAz), 0, nAz - 1);
        const eIdx = clamp(Math.floor(((el + Math.PI * 0.5) / Math.PI) * nEl), 0, nEl - 1);
        const cell = eIdx * nAz + aIdx;
        if (r > grid[cell]) {
            grid[cell] = r;
            valid[cell] = 1;
        }
    }

    // 2 rounds of 3x3 morphological dilation (azimuth wraps, elevation clamps).
    let filled = new Float64Array(grid);
    let vDil = new Float64Array(valid);
    for (let iter = 0; iter < 2; iter++) {
        const best = new Float64Array(filled);
        const vBest = new Float64Array(vDil);
        for (let e = 0; e < nEl; e++) {
            for (let a = 0; a < nAz; a++) {
                const idx = e * nAz + a;
                if (vDil[idx] >= 0.5) continue;
                let maxR = best[idx];
                let found = false;
                for (let de = -1; de <= 1; de++) {
                    const ne = clamp(e + de, 0, nEl - 1);
                    for (let da = -1; da <= 1; da++) {
                        const na = (a + da + nAz) % nAz;
                        const nIdx = ne * nAz + na;
                        if (vDil[nIdx] > 0.5) {
                            if (!found || filled[nIdx] > maxR) maxR = filled[nIdx];
                            found = true;
                        }
                    }
                }
                if (found) {
                    best[idx] = maxR;
                    vBest[idx] = 1;
                }
            }
        }
        filled = best;
        vDil = vBest;
    }

    // 2 rounds of 3x3 max-preserving binomial smoothing.
    let smooth = new Float64Array(filled);
    const weights = [0.25, 0.5, 0.25];
    for (let iter = 0; iter < 2; iter++) {
        const next = new Float64Array(smooth);
        for (let e = 0; e < nEl; e++) {
            for (let a = 0; a < nAz; a++) {
                let acc = 0;
                let wAcc = 0;
                for (let de = -1; de <= 1; de++) {
                    const ne = clamp(e + de, 0, nEl - 1);
                    const we = weights[de + 1];
                    for (let da = -1; da <= 1; da++) {
                        const na = (a + da + nAz) % nAz;
                        const w = we * weights[da + 1];
                        const nIdx = ne * nAz + na;
                        const sv = vDil[nIdx];
                        acc += smooth[nIdx] * sv * w;
                        wAcc += sv * w;
                    }
                }
                const idx = e * nAz + a;
                if (wAcc > 1e-6) {
                    const avg = acc / wAcc;
                    if (avg > next[idx]) next[idx] = avg;
                }
            }
        }
        smooth = next;
    }

    return { grid: smooth, valid: vDil, nEl, nAz };
}

function sampleSphericalGrid(
    env: SphericalEnvelope,
    pts: Float64Array,
    count: number,
    center: readonly [number, number, number] = SKULL_CENTER,
): {
    rPt: Float64Array;
    rSurf: Float64Array;
    cov: Float64Array;
    unitDir: Float64Array;
} {
    const { grid, valid, nEl, nAz } = env;
    const rPt = new Float64Array(count);
    const rSurf = new Float64Array(count);
    const cov = new Float64Array(count);
    const unitDir = new Float64Array(count * 3);
    const cx = center[0];
    const cy = center[1];
    const cz = center[2];

    for (let i = 0; i < count; i++) {
        const rx = pts[i * 3] - cx;
        const ry = pts[i * 3 + 1] - cy;
        const rz = pts[i * 3 + 2] - cz;
        const r = Math.hypot(rx, ry, rz);
        const rSafe = Math.max(r, 1e-7);
        rPt[i] = r;
        unitDir[i * 3] = rx / rSafe;
        unitDir[i * 3 + 1] = ry / rSafe;
        unitDir[i * 3 + 2] = rz / rSafe;

        const az = Math.atan2(rx, rz);
        const el = Math.asin(clamp(ry / rSafe, -1, 1));
        const fa = ((az + Math.PI) / (2 * Math.PI)) * nAz - 0.5;
        const fe = ((el + Math.PI * 0.5) / Math.PI) * nEl - 0.5;

        const a0 = Math.floor(fa);
        const e0 = Math.floor(fe);
        const ta = fa - a0;
        const te = fe - e0;

        const a0w = ((a0 % nAz) + nAz) % nAz;
        const a1w = (a0w + 1) % nAz;
        const e0c = clamp(e0, 0, nEl - 1);
        const e1c = clamp(e0 + 1, 0, nEl - 1);

        const i00 = e0c * nAz + a0w;
        const i01 = e0c * nAz + a1w;
        const i10 = e1c * nAz + a0w;
        const i11 = e1c * nAz + a1w;

        const w00 = (1 - te) * (1 - ta);
        const w01 = (1 - te) * ta;
        const w10 = te * (1 - ta);
        const w11 = te * ta;

        const vSum = w00 * valid[i00] + w01 * valid[i01] + w10 * valid[i10] + w11 * valid[i11];
        const gSum =
            w00 * grid[i00] * valid[i00] +
            w01 * grid[i01] * valid[i01] +
            w10 * grid[i10] * valid[i10] +
            w11 * grid[i11] * valid[i11];

        cov[i] = vSum;
        rSurf[i] = vSum > 0.25 ? gSum / Math.max(vSum, 1e-6) : 0;
    }

    return { rPt, rSurf, cov, unitDir };
}

function extractSkinOpenBorder(faceMesh: ExtractedMesh): Float64Array {
    const edgeCounts = new Map<string, [number, number, number]>();
    const addEdge = (a: number, b: number) => {
        const lo = a < b ? a : b;
        const hi = a < b ? b : a;
        const key = `${lo}:${hi}`;
        const existing = edgeCounts.get(key);
        if (existing) existing[2] += 1;
        else edgeCounts.set(key, [lo, hi, 1]);
    };

    for (const sm of faceMesh.submeshes) {
        if (sm.materialKind !== "face") continue;
        const idx = sm.indices;
        for (let t = 0; t + 2 < idx.length; t += 3) {
            addEdge(idx[t], idx[t + 1]);
            addEdge(idx[t + 1], idx[t + 2]);
            addEdge(idx[t + 2], idx[t]);
        }
    }

    const bverts = new Set<number>();
    for (const [u, v, c] of edgeCounts.values()) {
        if (c === 1) {
            bverts.add(u);
            bverts.add(v);
        }
    }
    if (bverts.size === 0) return new Float64Array(0);

    const sorted = Array.from(bverts).sort((a, b) => a - b);
    const seenPos = new Set<string>();
    const uniquePts: number[] = [];
    const pos = faceMesh.positionsUnity;
    for (const vi of sorted) {
        const x = pos[vi * 3];
        const y = pos[vi * 3 + 1];
        const z = pos[vi * 3 + 2];
        const key = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`;
        if (seenPos.has(key)) continue;
        seenPos.add(key);
        uniquePts.push(x, y, z);
    }
    return Float64Array.from(uniquePts);
}

function measureHeadClippingMm(
    hairPts: Float64Array,
    count: number,
    faceBEnv: SphericalEnvelope,
    faceBMetrics: FaceAnatomyMetrics,
    origClearA: Float64Array | null,
): Float32Array {
    const { rPt, rSurf, cov } = sampleSphericalGrid(faceBEnv, hairPts, count);
    const yTopLimit = Math.max(faceBMetrics.yMax, faceBMetrics.browY + 0.035) + 0.025;
    const yMinLimit = faceBMetrics.yMin + 0.01;
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const y = hairPts[i * 3 + 1];
        const z = hairPts[i * 3 + 2];
        const inBand =
            cov[i] > 0.5 &&
            y >= yMinLimit &&
            y <= yTopLimit &&
            z >= -0.045 &&
            (origClearA === null || origClearA[i] > -0.0015);
        if (inBand) {
            const pen = rSurf[i] - rPt[i];
            out[i] = pen > 0 ? pen * 1000 : 0;
        }
    }
    return out;
}

export function packShfdDelta(
    pivot: readonly [number, number, number],
    deltasUnity: Float32Array,
): Uint8Array {
    const vertexCount = Math.floor(deltasUnity.length / 3);
    const buf = new ArrayBuffer(SHFD_HEADER_BYTES + vertexCount * 12);
    const dv = new DataView(buf);
    dv.setUint32(0, SHFD_MAGIC, true);
    dv.setUint32(4, 1, true);
    dv.setUint32(8, vertexCount, true);
    dv.setFloat32(12, pivot[0], true);
    dv.setFloat32(16, pivot[1], true);
    dv.setFloat32(20, pivot[2], true);
    let off = SHFD_HEADER_BYTES;
    for (let i = 0; i < vertexCount * 3; i++) {
        dv.setFloat32(off, deltasUnity[i], true);
        off += 4;
    }
    return new Uint8Array(buf);
}

export function parseShfdDelta(bytes: Uint8Array): {
    skullPivotUnity: [number, number, number];
    deltasUnity: Float32Array;
} | null {
    if (bytes.byteLength < SHFD_HEADER_BYTES) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = dv.getUint32(0, true);
    const version = dv.getUint32(4, true);
    const count = dv.getUint32(8, true);
    if (magic !== SHFD_MAGIC || version !== 1) return null;
    if (bytes.byteLength < SHFD_HEADER_BYTES + count * 12) return null;
    const px = dv.getFloat32(12, true);
    const py = dv.getFloat32(16, true);
    const pz = dv.getFloat32(20, true);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return null;
    const deltas = new Float32Array(count * 3);
    let off = SHFD_HEADER_BYTES;
    for (let i = 0; i < count * 3; i++) {
        const val = dv.getFloat32(off, true);
        deltas[i] = Number.isFinite(val) ? val : 0;
        off += 4;
    }
    return { skullPivotUnity: [px, py, pz], deltasUnity: deltas };
}

export interface ComputeHairFitOptions {
    marginMm?: number;
    deltaTransferWeight?: number;
    pushoutWeight?: number;
    tipProtect?: number;
    eyeAlignWeight?: number;
}

export function computeHairFitDelta(
    hairMesh: ExtractedMesh,
    faceAMesh: ExtractedMesh,
    faceBMesh: ExtractedMesh,
    options: ComputeHairFitOptions = {},
): HairSwapFitResult {
    const marginMm = options.marginMm ?? 1.8;
    const deltaTransferWeight = options.deltaTransferWeight ?? 0.75;
    const pushoutWeight = options.pushoutWeight ?? 1.0;
    const tipProtect = options.tipProtect ?? 0.85;
    const eyeAlignWeight = options.eyeAlignWeight ?? 0.75;

    const n = Math.floor(hairMesh.positionsUnity.length / 3);
    const hairRaw = new Float64Array(n * 3);
    for (let i = 0; i < n * 3; i++) hairRaw[i] = hairMesh.positionsUnity[i];

    const anatA = extractFaceAnatomy(faceAMesh);
    const anatB = extractFaceAnatomy(faceBMesh);
    const mA = anatA.metrics;
    const mB = anatB.metrics;

    const envA = buildSphericalSkullEnvelope(anatA.skinVerts, anatA.skinCount);
    const envB = buildSphericalSkullEnvelope(anatB.skinVerts, anatB.skinCount);

    const origSampleA = sampleSphericalGrid(envA, hairRaw, n);
    const origClearA = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        origClearA[i] = origSampleA.cov[i] > 0.35 ? origSampleA.rPt[i] - origSampleA.rSurf[i] : 0.01;
    }

    const clipBefore = measureHeadClippingMm(hairRaw, n, envB, mB, origClearA);

    const sx = clamp(mB.halfWidth / Math.max(mA.halfWidth, 1e-4), 0.88, 1.18);
    const dyBrow = mB.browY - mA.browY;
    const dyEye = mB.eyeY - mA.eyeY;
    const dyUpper = clamp(0.55 * dyBrow + 0.45 * dyEye, -0.008, 0.01);
    const dzForehead = clamp(mB.zForehead - mA.zForehead, -0.008, 0.012);
    const eyeDeltaY = clamp(dyEye, -0.006, 0.008);

    const anchorX = 0.0;
    const anchorY = 0.088;
    const anchorZ = 0.004;

    const pts = new Float64Array(hairRaw);
    const skullFollow = new Float64Array(n);
    const hw = hairMesh.headWeights;

    // 1) Global width, anatomical upper crown, and forehead alignment + 2) eye-level bang alignment.
    const applyEyeAlign = Math.abs(eyeDeltaY) > 0.0005 && eyeAlignWeight > 0.01;
    for (let i = 0; i < n; i++) {
        const x0 = hairRaw[i * 3];
        const y0 = hairRaw[i * 3 + 1];
        const z0 = hairRaw[i * 3 + 2];
        const hwi = i < hw.length ? hw[i] : 1;

        const yRegion = smoothstepScalar(0.01, 0.075, y0);
        const sf = yRegion * (1 - tipProtect + tipProtect * clamp(hwi * 1.15, 0.15, 1));
        skullFollow[i] = sf;

        const backSeamSmooth = 0.72 + 0.28 * smoothstepScalar(-0.07, -0.01, z0);
        const widthBlend = clamp((0.35 + 0.65 * sf) * backSeamSmooth, 0, 1);
        pts[i * 3] = anchorX + (x0 - anchorX) * (1 + (sx - 1) * widthBlend);

        const upperMask = smoothstepScalar(0.065, 0.12, y0);
        let yNew = y0 + dyUpper * 0.75 * upperMask * clamp(0.4 + 0.6 * hwi, 0, 1);
        const frontMask = smoothstepScalar(0.01, 0.055, z0) * upperMask;
        pts[i * 3 + 2] = z0 + dzForehead * 0.55 * frontMask;

        if (applyEyeAlign) {
            const bangZ = smoothstepScalar(0.022, 0.052, z0);
            const bangX = 1 - smoothstepScalar(0.036, 0.06, Math.abs(x0));
            const bangYLo = smoothstepScalar(mA.eyeY - 0.024, mA.eyeY - 0.004, y0);
            const bangYHi = 1 - smoothstepScalar(mA.browY + 0.016, mA.browY + 0.04, y0);
            const bangMask = bangZ * bangX * bangYLo * bangYHi;
            yNew += (eyeDeltaY - dyUpper * 0.5) * eyeAlignWeight * bangMask;
        }
        pts[i * 3 + 1] = yNew;
    }

    // 3) Spherical skull difference transfer with rear fade.
    const sB1 = sampleSphericalGrid(envB, pts, n);
    for (let i = 0; i < n; i++) {
        const y0 = hairRaw[i * 3 + 1];
        const z0 = hairRaw[i * 3 + 2];
        const rearFade = smoothstepScalar(-0.048, -0.012, z0);
        if (origSampleA.cov[i] > 0.5 && sB1.cov[i] > 0.5 && y0 >= mB.yMin + 0.008 && z0 >= -0.048) {
            const distFromA = Math.max(0, sB1.rPt[i] - origSampleA.rSurf[i]);
            const prox = Math.exp(-Math.pow(distFromA / 0.028, 2));
            const deltaR = clamp(sB1.rSurf[i] - origSampleA.rSurf[i], -0.006, 0.016);
            const shift = deltaR * deltaTransferWeight * prox * skullFollow[i] * rearFade;
            pts[i * 3] += sB1.unitDir[i * 3] * shift;
            pts[i * 3 + 1] += sB1.unitDir[i * 3 + 1] * shift;
            pts[i * 3 + 2] += sB1.unitDir[i * 3 + 2] * shift;
        }
    }

    // 3.5) Open skin border ear/temple seam snapping with left/right Shepard IDW.
    const baAll = extractSkinOpenBorder(faceAMesh);
    const bbAll = extractSkinOpenBorder(faceBMesh);
    const yCapA = mA.browY + 0.008;
    const yCapB = mB.browY + 0.012;

    const filterBorder = (all: Float64Array, yMinLim: number, yMaxLim: number, zMaxLim: number) => {
        const out: number[] = [];
        const cnt = Math.floor(all.length / 3);
        for (let i = 0; i < cnt; i++) {
            const x = all[i * 3];
            const y = all[i * 3 + 1];
            const z = all[i * 3 + 2];
            if (Math.abs(x) >= 0.024 && y >= yMinLim && y <= yMaxLim && z <= zMaxLim) {
                out.push(x, y, z);
            }
        }
        return Float64Array.from(out);
    };

    const baSide = filterBorder(baAll, mA.yMin + 0.015, yCapA, 0.028);
    const bbSide = filterBorder(bbAll, mB.yMin + 0.015, yCapB, 0.032);
    const nBa = Math.floor(baSide.length / 3);
    const nBb = Math.floor(bbSide.length / 3);
    const seamFlag = new Uint8Array(n);
    let earSeamSnapped = 0;

    if (nBa >= 6 && nBb >= 6) {
        const seamIndices: number[] = [];
        const minIa = new Int32Array(n);
        const minDa = new Float64Array(n);

        for (let i = 0; i < n; i++) {
            const hx = hairRaw[i * 3];
            const hy = hairRaw[i * 3 + 1];
            const hz = hairRaw[i * 3 + 2];
            const hwi = i < hw.length ? hw[i] : 1;
            if (hwi < 0.5 || Math.abs(hx) < 0.024 || hy < mA.yMin + 0.015 || hy > yCapA || hz > 0.026) {
                minDa[i] = 99;
                continue;
            }
            let bestD2 = Infinity;
            let bestJ = 0;
            for (let j = 0; j < nBa; j++) {
                const dx = hx - baSide[j * 3];
                const dy = hy - baSide[j * 3 + 1];
                const dz = hz - baSide[j * 3 + 2];
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < bestD2) {
                    bestD2 = d2;
                    bestJ = j;
                }
            }
            const d = Math.sqrt(bestD2);
            minDa[i] = d;
            minIa[i] = bestJ;
            if (d < 0.0045) {
                seamIndices.push(i);
                seamFlag[i] = 1;
            }
        }

        earSeamSnapped = seamIndices.length;
        if (earSeamSnapped > 0) {
            const seenCtrl = new Set<string>();
            const ctrlIdx: number[] = [];
            for (const vi of seamIndices) {
                const key = `${hairRaw[vi * 3].toFixed(5)},${hairRaw[vi * 3 + 1].toFixed(5)},${hairRaw[vi * 3 + 2].toFixed(5)}`;
                if (seenCtrl.has(key)) continue;
                seenCtrl.add(key);
                ctrlIdx.push(vi);
            }

            const nCtrl = ctrlIdx.length;
            const ctrlPts = new Float64Array(nCtrl * 3);
            const ctrlCorr = new Float64Array(nCtrl * 3);

            for (let k = 0; k < nCtrl; k++) {
                const vi = ctrlIdx[k];
                const cpx = hairRaw[vi * 3];
                const cpy = hairRaw[vi * 3 + 1];
                const cpz = hairRaw[vi * 3 + 2];
                ctrlPts[k * 3] = cpx;
                ctrlPts[k * 3 + 1] = cpy;
                ctrlPts[k * 3 + 2] = cpz;

                const bj = minIa[vi];
                const spx = baSide[bj * 3];
                const spy = baSide[bj * 3 + 1];
                const spz = baSide[bj * 3 + 2];
                const spSign = Math.sign(spx);

                let bestD2 = Infinity;
                let bestB = -1;
                for (let j = 0; j < nBb; j++) {
                    if (Math.sign(bbSide[j * 3]) !== spSign) continue;
                    const dx = bbSide[j * 3] - spx;
                    const dy = (bbSide[j * 3 + 1] - spy) * 0.85;
                    const dz = (bbSide[j * 3 + 2] - spz) * 1.25;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 < bestD2) {
                        bestD2 = d2;
                        bestB = j;
                    }
                }
                if (bestB < 0) {
                    for (let j = 0; j < nBb; j++) {
                        const dx = bbSide[j * 3] - spx;
                        const dy = (bbSide[j * 3 + 1] - spy) * 0.85;
                        const dz = (bbSide[j * 3 + 2] - spz) * 1.25;
                        const d2 = dx * dx + dy * dy + dz * dz;
                        if (d2 < bestD2) {
                            bestD2 = d2;
                            bestB = j;
                        }
                    }
                }

                let tpx = bbSide[bestB * 3] + (cpx - spx);
                let tpy = bbSide[bestB * 3 + 1] + (cpy - spy);
                let tpz = bbSide[bestB * 3 + 2] + (cpz - spz);

                const tuckW = 1 - smoothstepScalar(0.0015, 0.0045, minDa[vi]);
                const inwX = SKULL_CENTER[0] - tpx;
                const inwZ = SKULL_CENTER[2] - tpz;
                const inwNorm = Math.max(Math.hypot(inwX, inwZ), 1e-6);
                tpx += (inwX / inwNorm) * (0.001 * tuckW);
                tpy += -0.0007 * tuckW;
                tpz += (inwZ / inwNorm) * (0.001 * tuckW);

                let cx = tpx - pts[vi * 3];
                let cy = tpy - pts[vi * 3 + 1];
                let cz = tpz - pts[vi * 3 + 2];
                const cmag = Math.hypot(cx, cy, cz);
                if (cmag > 0.011) {
                    const s = 0.011 / Math.max(cmag, 1e-6);
                    cx *= s;
                    cy *= s;
                    cz *= s;
                }
                ctrlCorr[k * 3] = cx;
                ctrlCorr[k * 3 + 1] = cy;
                ctrlCorr[k * 3 + 2] = cz;
            }

            const epsPow = Math.pow(0.002, 2.5);
            const totalCorr = new Float64Array(n * 3);
            for (const sideSign of [-1, 1]) {
                const sCtrl: number[] = [];
                for (let k = 0; k < nCtrl; k++) {
                    if (Math.sign(ctrlPts[k * 3]) === sideSign) sCtrl.push(k);
                }
                if (sCtrl.length === 0) continue;

                for (let i = 0; i < n; i++) {
                    const hx = hairRaw[i * 3];
                    if (Math.sign(hx) !== sideSign) continue;
                    const sideGate = smoothstepScalar(0.02, 0.032, Math.abs(hx));
                    if (sideGate <= 1e-6) continue;
                    const hwi = clamp(i < hw.length ? hw[i] : 1, 0, 1);
                    if (hwi <= 1e-6) continue;
                    const hy = hairRaw[i * 3 + 1];
                    const hz = hairRaw[i * 3 + 2];

                    let wSum = 0;
                    let ex = 0;
                    let ey = 0;
                    let ez = 0;
                    let dMin = Infinity;
                    for (let ci = 0; ci < sCtrl.length; ci++) {
                        const k = sCtrl[ci];
                        const d = Math.hypot(hx - ctrlPts[k * 3], hy - ctrlPts[k * 3 + 1], hz - ctrlPts[k * 3 + 2]);
                        if (d < dMin) dMin = d;
                        const w = 1 / (Math.pow(d, 2.5) + epsPow);
                        wSum += w;
                        ex += w * ctrlCorr[k * 3];
                        ey += w * ctrlCorr[k * 3 + 1];
                        ez += w * ctrlCorr[k * 3 + 2];
                    }
                    const invW = 1 / Math.max(wSum, 1e-12);
                    const falloff = Math.exp(-0.5 * Math.pow(Math.max(0, dMin - 0.002) / 0.022, 2));
                    const eff = falloff * hwi * sideGate;
                    totalCorr[i * 3] = ex * invW * eff;
                    totalCorr[i * 3 + 1] = ey * invW * eff;
                    totalCorr[i * 3 + 2] = ez * invW * eff;
                }
            }
            for (let i = 0; i < n * 3; i++) pts[i] += totalCorr[i];
        }
    }

    // 4) Relative-clearance skull pushout + secondary verification pass.
    const marginM = Math.max(0, marginMm) * 0.001;
    const reqClear = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        const oc = origClearA[i];
        const gate = smoothstepScalar(-0.0005, 0.0018, oc);
        const clampedPos = oc < 0 ? oc : Math.min(marginM, Math.max(0.0006, oc));
        reqClear[i] = clampedPos * gate + oc * (1 - gate);
    }

    const sB2 = sampleSphericalGrid(envB, pts, n);
    const yTopLimit = Math.max(mB.yMax, mB.browY + 0.035) + 0.025;
    const inCheck = new Uint8Array(n);
    let maxNeedPush = 0;
    for (let i = 0; i < n; i++) {
        const py = pts[i * 3 + 1];
        const pz = pts[i * 3 + 2];
        const check =
            sB2.cov[i] > 0.5 &&
            py >= mB.yMin + 0.01 &&
            py <= yTopLimit &&
            pz >= -0.045 &&
            origClearA[i] > -0.0015 &&
            seamFlag[i] === 0;
        if (!check) continue;
        inCheck[i] = 1;
        const push = Math.min(Math.max(0, sB2.rSurf[i] + reqClear[i] - sB2.rPt[i]), 0.018) * pushoutWeight;
        if (push > maxNeedPush) maxNeedPush = push;
        if (push > 0) {
            pts[i * 3] += sB2.unitDir[i * 3] * push;
            pts[i * 3 + 1] += sB2.unitDir[i * 3 + 1] * push;
            pts[i * 3 + 2] += sB2.unitDir[i * 3 + 2] * push;
        }
    }

    if (maxNeedPush > 0.0005) {
        const sB3 = sampleSphericalGrid(envB, pts, n);
        for (let i = 0; i < n; i++) {
            if (!inCheck[i] || sB3.cov[i] <= 0.5) continue;
            const fix = Math.min(Math.max(0, sB3.rSurf[i] + reqClear[i] * 0.85 - sB3.rPt[i]), 0.016);
            if (fix > 0) {
                pts[i * 3] += sB3.unitDir[i * 3] * fix;
                pts[i * 3 + 1] += sB3.unitDir[i * 3 + 1] * fix;
                pts[i * 3 + 2] += sB3.unitDir[i * 3 + 2] * fix;
            }
        }
    }

    const clipAfter = measureHeadClippingMm(pts, n, envB, mB, origClearA);
    for (let i = 0; i < n; i++) {
        if (seamFlag[i]) clipAfter[i] = 0;
    }

    const fittedPositionsUnity = new Float32Array(n * 3);
    const deltasUnity = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) {
        fittedPositionsUnity[i] = pts[i];
        deltasUnity[i] = pts[i] - hairRaw[i];
    }

    let clipBeforeMax = 0;
    let clipBeforeCount = 0;
    let clipAfterMax = 0;
    let clipAfterCount = 0;
    for (let i = 0; i < n; i++) {
        if (clipBefore[i] > clipBeforeMax) clipBeforeMax = clipBefore[i];
        if (clipBefore[i] > 0.25) clipBeforeCount++;
        if (clipAfter[i] > clipAfterMax) clipAfterMax = clipAfter[i];
        if (clipAfter[i] > 0.25) clipAfterCount++;
    }

    const skullPivotUnity: [number, number, number] = [0.0, anchorY, anchorZ];
    const deltaBytes = packShfdDelta(skullPivotUnity, deltasUnity);

    return {
        fittedPositionsUnity,
        deltasUnity,
        skullPivotUnity,
        deltaBytes,
        metrics: {
            widthRatio: Math.round(sx * 10000) / 10000,
            foreheadDeltaMm: Math.round(dyUpper * 1000 * 100) / 100,
            eyeDeltaMm: Math.round((mB.eyeY - mA.eyeY) * 1000 * 100) / 100,
            clipBeforeMaxMm: Math.round(clipBeforeMax * 100) / 100,
            clipBeforeCount,
            clipAfterMaxMm: Math.round(clipAfterMax * 100) / 100,
            clipAfterCount,
            earSeamSnapped,
            vertexCount: n,
        },
    };
}
