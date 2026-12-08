import type { GradientMode, HonorRarity, WordLayoutMode, WordStyle } from "./types";

export interface GradientStop {
    pos: number;
    rgb: [number, number, number];
}

export interface WordStylePreset {
    fillWeight: number;
    outerBold: number;
    strokeWidth: number;
    haloWidth: number;
    gradientMode: Exclude<GradientMode, "auto">;
    stops: readonly GradientStop[];
}

export const STAR_METALLIC_STOPS: readonly GradientStop[] = [
    { pos: 0.0, rgb: [247, 222, 123] },
    { pos: 0.22, rgb: [247, 222, 123] },
    { pos: 0.45, rgb: [251, 254, 190] },
    { pos: 0.58, rgb: [251, 254, 190] },
    { pos: 0.78, rgb: [247, 222, 123] },
    { pos: 1.0, rgb: [247, 222, 123] },
];

export const JP_BONDS_PRESETS: Record<Exclude<WordStyle, "auto" | "custom">, WordStylePreset> = {
    normal: {
        fillWeight: -0.12,
        outerBold: 0.25,
        strokeWidth: 3.5,
        haloWidth: 0.0,
        gradientMode: "solid",
        stops: [{ pos: 0, rgb: [255, 255, 255] }],
    },
    feather: {
        fillWeight: 0.08,
        outerBold: 0.45,
        strokeWidth: 3.5,
        haloWidth: 0.0,
        gradientMode: "whole",
        stops: [
            { pos: 0.0, rgb: [255, 255, 255] },
            { pos: 0.2, rgb: [255, 255, 255] },
            { pos: 0.6, rgb: [255, 248, 224] },
            { pos: 1.0, rgb: [255, 248, 224] },
        ],
    },
    flower: {
        fillWeight: 0.22,
        outerBold: 0.7,
        strokeWidth: 3.5,
        haloWidth: 3.2,
        gradientMode: "per_line",
        stops: [
            { pos: 0.0, rgb: [255, 255, 227] },
            { pos: 0.55, rgb: [255, 255, 227] },
            { pos: 0.7, rgb: [255, 236, 158] },
            { pos: 1.0, rgb: [255, 236, 158] },
        ],
    },
    star: {
        fillWeight: 0.3,
        outerBold: 0.72,
        strokeWidth: 3.5,
        haloWidth: 3.2,
        gradientMode: "per_line",
        stops: STAR_METALLIC_STOPS,
    },
};

export const JP_SINGLE_PRESETS: Record<Exclude<WordStyle, "auto" | "custom">, WordStylePreset> = {
    normal: {
        fillWeight: -0.22,
        outerBold: 0.25,
        strokeWidth: 3.6,
        haloWidth: 0.0,
        gradientMode: "solid",
        stops: [{ pos: 0, rgb: [255, 255, 255] }],
    },
    feather: {
        fillWeight: 0.15,
        outerBold: 0.42,
        strokeWidth: 3.6,
        haloWidth: 0.0,
        gradientMode: "whole",
        stops: [
            { pos: 0.0, rgb: [255, 255, 255] },
            { pos: 0.35, rgb: [255, 255, 255] },
            { pos: 0.7, rgb: [255, 247, 223] },
            { pos: 1.0, rgb: [255, 247, 223] },
        ],
    },
    flower: {
        fillWeight: 0.24,
        outerBold: 0.52,
        strokeWidth: 3.6,
        haloWidth: 3.0,
        gradientMode: "per_line",
        stops: [
            { pos: 0.0, rgb: [255, 255, 223] },
            { pos: 0.55, rgb: [255, 255, 223] },
            { pos: 0.72, rgb: [255, 236, 158] },
            { pos: 1.0, rgb: [255, 236, 158] },
        ],
    },
    star: {
        fillWeight: 0.34,
        outerBold: 0.58,
        strokeWidth: 3.6,
        haloWidth: 3.0,
        gradientMode: "per_line",
        stops: STAR_METALLIC_STOPS,
    },
};

const LINE_START_FORBIDDEN = new Set([
    "\u3001", "\u3002", "\uff01", "\uff1f", "\uff09", "\u300d", "\u300f",
    "\uff0c", ",", ".", "!", "?", ")", "]", "}", "\u30fb", "\u30fc",
]);

const PARTICLE_BREAK_AFTER = new Set([
    "\u3092", "\u304c", "\u306f", "\u306b", "\u3067", "\u3068", "\u3078", "\u3082", "\u3084", "\u306e",
    "\u7684", "\u5730", "\u5f97", "\u548c", "\u4e0e",
]);

export function parseHexRgb(hex: string, fallback: [number, number, number] = [255, 255, 255]): [number, number, number] {
    const cleaned = hex.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
        return [
            parseInt(cleaned.slice(0, 2), 16),
            parseInt(cleaned.slice(2, 4), 16),
            parseInt(cleaned.slice(4, 6), 16),
        ];
    }
    if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
        return [
            parseInt(cleaned[0] + cleaned[0], 16),
            parseInt(cleaned[1] + cleaned[1], 16),
            parseInt(cleaned[2] + cleaned[2], 16),
        ];
    }
    return fallback;
}

export function resolveEffectiveWordStyle(
    style: WordStyle,
    rarity: HonorRarity,
    layoutMode: WordLayoutMode,
): Exclude<WordStyle, "auto"> {
    if (style !== "auto") return style;
    if (rarity === "low") return "normal";
    if (rarity === "middle") return "feather";
    if (rarity === "high") return "flower";
    return layoutMode === "single" ? "star" : "flower";
}

function isAsciiLower(ch: string): boolean {
    const code = ch.charCodeAt(0);
    return code >= 97 && code <= 122;
}

function isManualSlashBreak(text: string): number {
    for (let i = 0; i < text.length; i++) {
        if (text[i] !== "/") continue;
        const left = i > 0 ? text[i - 1] : "";
        const right = i + 1 < text.length ? text[i + 1] : "";
        if (!left || !right) continue;
        if (left === " " || right === " ") return i;
        if (isAsciiLower(left) && isAsciiLower(right)) continue;
        return i;
    }
    return -1;
}

export function splitWordLines(
    rawText: string,
    maxWidth: number,
    measure: (line: string) => number,
): string[] {
    const normalized = rawText.replace(/\r\n/g, "\n").trim();
    if (!normalized) return [];

    const explicitLines = normalized
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
    if (explicitLines.length >= 2) {
        return explicitLines.slice(0, 2);
    }

    const single = explicitLines[0] ?? "";
    if (!single) return [];

    const slashIndex = isManualSlashBreak(single);
    if (slashIndex > 0 && slashIndex < single.length - 1) {
        const left = single.slice(0, slashIndex).trim();
        const right = single.slice(slashIndex + 1).trim();
        if (left && right) return [left, right];
    }

    const fanSuffix = "\u30d5\u30a1\u30f3";
    if (
        single.endsWith(fanSuffix)
        && (single.includes("\uff06") || single.includes("&"))
        && measure(single) > maxWidth
    ) {
        const prefix = single.slice(0, -fanSuffix.length).trim();
        if (prefix) return [prefix, fanSuffix];
    }

    if (measure(single) <= maxWidth || single.length < 4) {
        return [single];
    }

    let bestParticle: { lines: [string, string]; diff: number } | null = null;
    let bestGeneral: { lines: [string, string]; diff: number } | null = null;

    for (let i = 2; i <= single.length - 2; i++) {
        const left = single.slice(0, i).trim();
        const right = single.slice(i).trim();
        if (left.length < 2 || right.length < 2) continue;
        if (LINE_START_FORBIDDEN.has(right[0])) continue;

        const lw = measure(left);
        const rw = measure(right);
        if (lw > maxWidth || rw > maxWidth) continue;

        const diff = Math.abs(lw - rw);
        if (PARTICLE_BREAK_AFTER.has(left[left.length - 1])) {
            if (!bestParticle || diff < bestParticle.diff) {
                bestParticle = { lines: [left, right], diff };
            }
        }
        if (!bestGeneral || diff < bestGeneral.diff) {
            bestGeneral = { lines: [left, right], diff };
        }
    }

    if (bestParticle) return bestParticle.lines;
    if (bestGeneral) return bestGeneral.lines;

    let fallback: { lines: [string, string]; maxW: number } | null = null;
    for (let i = 2; i <= single.length - 2; i++) {
        const left = single.slice(0, i).trim();
        const right = single.slice(i).trim();
        if (left.length < 2 || right.length < 2) continue;
        if (LINE_START_FORBIDDEN.has(right[0])) continue;

        const maxW = Math.max(measure(left), measure(right));
        if (!fallback || maxW < fallback.maxW) {
            fallback = { lines: [left, right], maxW };
        }
    }
    return fallback ? fallback.lines : [single];
}

function edt1d(
    f: Float32Array,
    n: number,
    d: Float32Array,
    v: Int32Array,
    z: Float32Array,
): void {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;

    for (let q = 1; q < n; q++) {
        let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) {
            k--;
            s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        }
        k++;
        v[k] = q;
        z[k] = s;
        z[k + 1] = Infinity;
    }

    k = 0;
    for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++;
        const dx = q - v[k];
        d[q] = dx * dx + f[v[k]];
    }
}

export function euclideanDistanceTransform2D(
    binary: Uint8Array,
    width: number,
    height: number,
): Float32Array {
    const INF = 1e12;
    const total = width * height;
    const tmp = new Float32Array(total);
    const out = new Float32Array(total);
    const maxDim = Math.max(width, height);
    const f = new Float32Array(maxDim);
    const d = new Float32Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float32Array(maxDim + 1);

    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
            f[y] = binary[y * width + x] ? INF : 0;
        }
        edt1d(f, height, d, v, z);
        for (let y = 0; y < height; y++) {
            tmp[y * width + x] = d[y];
        }
    }

    for (let y = 0; y < height; y++) {
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
            f[x] = tmp[rowOff + x];
        }
        edt1d(f, width, d, v, z);
        for (let x = 0; x < width; x++) {
            out[rowOff + x] = Math.sqrt(d[x]);
        }
    }

    return out;
}

export function offsetHighresMask(
    mask: Uint8Array,
    width: number,
    height: number,
    offsetPx: number,
): Uint8Array {
    if (Math.abs(offsetPx) < 1e-4) {
        return new Uint8Array(mask);
    }

    const total = width * height;
    const binary = new Uint8Array(total);
    const absOff = Math.abs(offsetPx);
    const rFloor = Math.floor(absOff);
    const rCeil = Math.ceil(absOff);
    const frac = absOff - rFloor;
    const out = new Uint8Array(total);

    if (offsetPx > 0) {
        for (let i = 0; i < total; i++) {
            binary[i] = mask[i] > 127 ? 0 : 1;
        }
        const dist = euclideanDistanceTransform2D(binary, width, height);
        for (let i = 0; i < total; i++) {
            const val = dist[i];
            if (val <= rFloor) out[i] = 255;
            else if (val <= rCeil) out[i] = Math.round(frac * 255);
            else out[i] = 0;
        }
        return out;
    }

    for (let i = 0; i < total; i++) {
        binary[i] = mask[i] > 127 ? 1 : 0;
    }
    const dist = euclideanDistanceTransform2D(binary, width, height);
    for (let i = 0; i < total; i++) {
        const val = dist[i];
        if (val > rCeil) out[i] = 255;
        else if (val > rFloor) out[i] = Math.round((1 - frac) * 255);
        else out[i] = 0;
    }
    return out;
}

export function sealThinHoles(
    mask: Uint8Array,
    width: number,
    height: number,
    supersample: number,
): Uint8Array {
    const total = width * height;
    const fg = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
        if (mask[i] > 127) fg[i] = 1;
    }

    const outside = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const pushIfBg = (idx: number) => {
        if (!fg[idx] && !outside[idx]) {
            outside[idx] = 1;
            queue[tail++] = idx;
        }
    };

    for (let x = 0; x < width; x++) {
        pushIfBg(x);
        pushIfBg((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y++) {
        pushIfBg(y * width);
        pushIfBg(y * width + (width - 1));
    }

    while (head < tail) {
        const curr = queue[head++];
        const cy = Math.floor(curr / width);
        const cx = curr - cy * width;
        if (cy > 0) pushIfBg(curr - width);
        if (cy + 1 < height) pushIfBg(curr + width);
        if (cx > 0) pushIfBg(curr - 1);
        if (cx + 1 < width) pushIfBg(curr + 1);
    }

    const holes = new Uint8Array(total);
    let hasHoles = false;
    for (let i = 0; i < total; i++) {
        if (!fg[i] && !outside[i]) {
            holes[i] = 1;
            hasHoles = true;
        }
    }
    if (!hasHoles) return mask;

    const holeDist = euclideanDistanceTransform2D(holes, width, height);
    const out = new Uint8Array(mask);
    const visited = new Uint8Array(total);
    const comp = new Int32Array(total);
    const maxShortSide = Math.round(6 * supersample);
    const maxRadius = 2.5 * supersample;

    for (let start = 0; start < total; start++) {
        if (!holes[start] || visited[start]) continue;
        let qh = 0;
        let qt = 0;
        visited[start] = 1;
        comp[qt++] = start;

        let minX = width;
        let maxX = 0;
        let minY = height;
        let maxY = 0;
        let maxD = 0;

        while (qh < qt) {
            const idx = comp[qh++];
            const cy = Math.floor(idx / width);
            const cx = idx - cy * width;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;
            const d = holeDist[idx];
            if (d > maxD) maxD = d;

            if (cy > 0) {
                const n = idx - width;
                if (holes[n] && !visited[n]) {
                    visited[n] = 1;
                    comp[qt++] = n;
                }
            }
            if (cy + 1 < height) {
                const n = idx + width;
                if (holes[n] && !visited[n]) {
                    visited[n] = 1;
                    comp[qt++] = n;
                }
            }
            if (cx > 0) {
                const n = idx - 1;
                if (holes[n] && !visited[n]) {
                    visited[n] = 1;
                    comp[qt++] = n;
                }
            }
            if (cx + 1 < width) {
                const n = idx + 1;
                if (holes[n] && !visited[n]) {
                    visited[n] = 1;
                    comp[qt++] = n;
                }
            }
        }

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        if (Math.min(bw, bh) <= maxShortSide && maxD <= maxRadius) {
            for (let k = 0; k < qt; k++) {
                out[comp[k]] = 255;
            }
        }
    }

    return out;
}
