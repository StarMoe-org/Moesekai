/**
 * Pure TypeScript 2D rasterization, image filtering, and numerical utilities
 * used by the hair-swap fitting, OKLab dyeing, and forehead shadow rebaking
 * stages. Runs identically in browser and Node.js without DOM dependencies.
 */

export function posMod(x: number, m: number): number {
    const r = x % m;
    return r < 0 ? r + m : r;
}

export function clamp(x: number, lo: number, hi: number): number {
    return x < lo ? lo : x > hi ? hi : x;
}

export function smoothstepScalar(edge0: number, edge1: number, x: number): number {
    const denom = Math.max(edge1 - edge0, 1e-6);
    const t = clamp((x - edge0) / denom, 0, 1);
    return t * t * (3 - 2 * t);
}

/** Linear-interpolated percentile matching `numpy.percentile`. */
export function percentile(values: ArrayLike<number>, q: number): number {
    const n = values.length;
    if (n === 0) return 0;
    const sorted = new Float64Array(n);
    for (let i = 0; i < n; i++) sorted[i] = values[i];
    sorted.sort();
    const pos = clamp(q / 100, 0, 1) * (n - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(n - 1, lo + 1);
    const frac = pos - lo;
    return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

export function median(values: ArrayLike<number>): number {
    return percentile(values, 50);
}

/**
 * Rasterizes a filled triangle with constant byte value onto an `L` (`Uint8Array`)
 * buffer of size `width * height`. Uses overwrite (`max` or direct fill) matching
 * Pillow `ImageDraw.polygon`.
 */
export function fillTriangleU8(
    buf: Uint8Array,
    width: number,
    height: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    value: number,
    mode: "set" | "max" = "set",
): void {
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) return;

    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-8) return;
    const sign = area > 0 ? 1 : -1;

    const e01a = (y0 - y1) * sign;
    const e01b = (x1 - x0) * sign;
    const e12a = (y1 - y2) * sign;
    const e12b = (x2 - x1) * sign;
    const e20a = (y2 - y0) * sign;
    const e20b = (x0 - x2) * sign;

    const startPx = minX + 0.5;
    let w0Row = (x1 - x0) * (minY + 0.5 - y0) - (y1 - y0) * (startPx - x0);
    let w1Row = (x2 - x1) * (minY + 0.5 - y1) - (y2 - y1) * (startPx - x1);
    let w2Row = (x0 - x2) * (minY + 0.5 - y2) - (y0 - y2) * (startPx - x2);
    w0Row *= sign;
    w1Row *= sign;
    w2Row *= sign;

    for (let y = minY; y <= maxY; y++) {
        let w0 = w0Row;
        let w1 = w1Row;
        let w2 = w2Row;
        const rowOff = y * width;
        for (let x = minX; x <= maxX; x++) {
            if (w0 >= -1e-5 && w1 >= -1e-5 && w2 >= -1e-5) {
                const idx = rowOff + x;
                if (mode === "max") {
                    if (value > buf[idx]) buf[idx] = value;
                } else {
                    buf[idx] = value;
                }
            }
            w0 += e01a;
            w1 += e12a;
            w2 += e20a;
        }
        w0Row += e01b;
        w1Row += e12b;
        w2Row += e20b;
    }
}

/** Separable 2D Gaussian blur on a single-channel `Float32Array` buffer. */
export function gaussianBlurF32(
    src: Float32Array,
    width: number,
    height: number,
    radius: number,
): Float32Array {
    if (radius <= 0.1 || width <= 0 || height <= 0) return new Float32Array(src);
    const sigma = Math.max(radius * 0.5, 0.5);
    const half = Math.max(1, Math.ceil(radius * 1.5));
    const kLen = half * 2 + 1;
    const kernel = new Float32Array(kLen);
    let sum = 0;
    const inv2s2 = 1 / (2 * sigma * sigma);
    for (let i = -half; i <= half; i++) {
        const w = Math.exp(-i * i * inv2s2);
        kernel[i + half] = w;
        sum += w;
    }
    for (let i = 0; i < kLen; i++) kernel[i] /= sum;

    const tmp = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            let acc = 0;
            for (let k = -half; k <= half; k++) {
                const sx = x + k < 0 ? 0 : x + k >= width ? width - 1 : x + k;
                acc += src[rowOff + sx] * kernel[k + half];
            }
            tmp[rowOff + x] = acc;
        }
    }

    const out = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            let acc = 0;
            for (let k = -half; k <= half; k++) {
                const sy = y + k < 0 ? 0 : y + k >= height ? height - 1 : y + k;
                acc += tmp[sy * width + x] * kernel[k + half];
            }
            out[rowOff + x] = acc;
        }
    }
    return out;
}

export function gaussianBlurU8ToFloat01(
    src: Uint8Array,
    width: number,
    height: number,
    radius: number,
): Float32Array {
    const f = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) f[i] = src[i] / 255;
    return gaussianBlurF32(f, width, height, radius);
}

/** Separable square MaxFilter dilation on a binary/byte mask (`radius` in pixels). */
export function maxFilterU8(
    src: Uint8Array,
    width: number,
    height: number,
    radius: number,
): Uint8Array {
    if (radius <= 0) return new Uint8Array(src);
    const r = Math.min(radius, 7);
    const tmp = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            const lo = Math.max(0, x - r);
            const hi = Math.min(width - 1, x + r);
            let m = 0;
            for (let sx = lo; sx <= hi; sx++) {
                const v = src[rowOff + sx];
                if (v > m) {
                    m = v;
                    if (m === 255) break;
                }
            }
            tmp[rowOff + x] = m;
        }
    }
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const lo = Math.max(0, y - r);
        const hi = Math.min(height - 1, y + r);
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            let m = 0;
            for (let sy = lo; sy <= hi; sy++) {
                const v = tmp[sy * width + x];
                if (v > m) {
                    m = v;
                    if (m === 255) break;
                }
            }
            out[rowOff + x] = m;
        }
    }
    return out;
}

/** Bilinear resize of a single-channel `Float32Array` map. */
export function resizeBilinearF32(
    src: Float32Array,
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number,
): Float32Array {
    if (srcW === dstW && srcH === dstH) return new Float32Array(src);
    const out = new Float32Array(dstW * dstH);
    const scaleX = srcW / dstW;
    const scaleY = srcH / dstH;
    for (let y = 0; y < dstH; y++) {
        const fy = (y + 0.5) * scaleY - 0.5;
        const y0 = clamp(Math.floor(fy), 0, srcH - 1);
        const y1 = clamp(y0 + 1, 0, srcH - 1);
        const ty = clamp(fy - y0, 0, 1);
        const row0 = y0 * srcW;
        const row1 = y1 * srcW;
        const dstRow = y * dstW;
        for (let x = 0; x < dstW; x++) {
            const fx = (x + 0.5) * scaleX - 0.5;
            const x0 = clamp(Math.floor(fx), 0, srcW - 1);
            const x1 = clamp(x0 + 1, 0, srcW - 1);
            const tx = clamp(fx - x0, 0, 1);
            const v00 = src[row0 + x0];
            const v01 = src[row0 + x1];
            const v10 = src[row1 + x0];
            const v11 = src[row1 + x1];
            const top = v00 + (v01 - v00) * tx;
            const bot = v10 + (v11 - v10) * tx;
            out[dstRow + x] = top + (bot - top) * ty;
        }
    }
    return out;
}
