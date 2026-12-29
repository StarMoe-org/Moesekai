// Pure-JS animated GIF89a encoder with per-frame 255-color popularity quantization,
// single transparent index (index 0), LZW compression, and infinite looping.

const ALPHA_THRESHOLD = 128;
const TRANSPARENT_INDEX = 0;
const PALETTE_SIZE = 256;

class ByteWriter {
    private chunks: Uint8Array[] = [];
    private current = new Uint8Array(1 << 16);
    private length = 0;

    byte(value: number): void {
        if (this.length === this.current.length) {
            this.chunks.push(this.current);
            this.current = new Uint8Array(this.current.length);
            this.length = 0;
        }
        this.current[this.length++] = value & 0xff;
    }

    word(value: number): void {
        this.byte(value);
        this.byte(value >> 8);
    }

    bytes(values: ArrayLike<number>): void {
        for (let i = 0; i < values.length; i += 1) {
            this.byte(values[i]);
        }
    }

    ascii(text: string): void {
        for (let i = 0; i < text.length; i += 1) {
            this.byte(text.charCodeAt(i));
        }
    }

    toUint8Array(): Uint8Array {
        const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0) + this.length;
        const out = new Uint8Array(total);
        let offset = 0;
        for (const chunk of this.chunks) {
            out.set(chunk, offset);
            offset += chunk.length;
        }
        out.set(this.current.subarray(0, this.length), offset);
        return out;
    }
}

function bucketOf(r: number, g: number, b: number): number {
    return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
}

function quantizeFrame(
    rgba: ArrayLike<number>,
    pixelCount: number
): { palette: Uint8Array; indices: Uint8Array } {
    const counts = new Uint32Array(32768);
    const sums = new Float64Array(32768 * 3);

    for (let p = 0; p < pixelCount; p += 1) {
        const o = p * 4;
        if (rgba[o + 3] < ALPHA_THRESHOLD) continue;
        const bucket = bucketOf(rgba[o], rgba[o + 1], rgba[o + 2]);
        counts[bucket] += 1;
        sums[bucket * 3] += rgba[o];
        sums[bucket * 3 + 1] += rgba[o + 1];
        sums[bucket * 3 + 2] += rgba[o + 2];
    }

    const used: number[] = [];
    for (let bucket = 0; bucket < counts.length; bucket += 1) {
        if (counts[bucket] > 0) used.push(bucket);
    }
    used.sort((a, b) => counts[b] - counts[a]);
    const chosen = used.slice(0, PALETTE_SIZE - 1);

    const palette = new Uint8Array(PALETTE_SIZE * 3);
    const colors: [number, number, number][] = [];
    chosen.forEach((bucket, i) => {
        const n = counts[bucket];
        const color: [number, number, number] = [
            Math.round(sums[bucket * 3] / n),
            Math.round(sums[bucket * 3 + 1] / n),
            Math.round(sums[bucket * 3 + 2] / n),
        ];
        colors.push(color);
        palette.set(color, (i + 1) * 3);
    });

    const lookup = new Int16Array(32768).fill(-1);
    chosen.forEach((bucket, i) => {
        lookup[bucket] = i + 1;
    });

    const nearest = (r: number, g: number, b: number): number => {
        let best = 1;
        let bestDistance = Infinity;
        for (let i = 0; i < colors.length; i += 1) {
            const [cr, cg, cb] = colors[i];
            const distance = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i + 1;
            }
        }
        return best;
    };

    const indices = new Uint8Array(pixelCount);
    for (let p = 0; p < pixelCount; p += 1) {
        const o = p * 4;
        if (rgba[o + 3] < ALPHA_THRESHOLD) {
            indices[p] = TRANSPARENT_INDEX;
            continue;
        }
        const bucket = bucketOf(rgba[o], rgba[o + 1], rgba[o + 2]);
        let index = lookup[bucket];
        if (index < 0) {
            index = colors.length > 0 ? nearest(rgba[o], rgba[o + 1], rgba[o + 2]) : TRANSPARENT_INDEX;
            lookup[bucket] = index;
        }
        indices[p] = index;
    }

    return { palette, indices };
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): Uint8Array {
    const out = new ByteWriter();
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = endCode + 1;
    let dictionary = new Map<number, number>();

    const block: number[] = [];
    let bitBuffer = 0;
    let bitCount = 0;

    const flushBlock = (): void => {
        if (block.length === 0) return;
        out.byte(block.length);
        out.bytes(block);
        block.length = 0;
    };

    const emit = (code: number): void => {
        bitBuffer |= code << bitCount;
        bitCount += codeSize;
        while (bitCount >= 8) {
            block.push(bitBuffer & 0xff);
            if (block.length === 255) flushBlock();
            bitBuffer >>>= 8;
            bitCount -= 8;
        }
    };

    emit(clearCode);
    if (indices.length > 0) {
        let prefix = indices[0];
        for (let i = 1; i < indices.length; i += 1) {
            const k = indices[i];
            const key = (prefix << 8) | k;
            const found = dictionary.get(key);
            if (found !== undefined) {
                prefix = found;
                continue;
            }
            emit(prefix);
            if (nextCode < 4096) {
                dictionary.set(key, nextCode);
                nextCode += 1;
                if (nextCode > 1 << codeSize && codeSize < 12) codeSize += 1;
            } else {
                emit(clearCode);
                dictionary = new Map();
                codeSize = minCodeSize + 1;
                nextCode = endCode + 1;
            }
            prefix = k;
        }
        emit(prefix);
    }
    emit(endCode);
    if (bitCount > 0) {
        block.push(bitBuffer & 0xff);
        if (block.length === 255) flushBlock();
    }
    flushBlock();
    out.byte(0);
    return out.toUint8Array();
}

export interface GifEncoder {
    addFrame(rgba: ArrayLike<number>, delayMs: number): void;
    finish(): Uint8Array;
}

/** Creates an endlessly looping GIF89a encoder with background disposal for transparency. */
export function createGifEncoder(width: number, height: number): GifEncoder {
    const out = new ByteWriter();
    out.ascii("GIF89a");
    out.word(width);
    out.word(height);
    out.byte(0x00); // no global color table
    out.byte(0);
    out.byte(0);
    // NETSCAPE2.0 application extension for infinite looping
    out.bytes([0x21, 0xff, 0x0b]);
    out.ascii("NETSCAPE2.0");
    out.bytes([0x03, 0x01, 0x00, 0x00, 0x00]);

    return {
        addFrame(rgba, delayMs) {
            const { palette, indices } = quantizeFrame(rgba, width * height);
            // Graphic control extension: dispose to background (2) + transparent index flag
            out.bytes([0x21, 0xf9, 0x04, (2 << 2) | 0x01]);
            out.word(Math.max(2, Math.round(delayMs / 10)));
            out.byte(TRANSPARENT_INDEX);
            out.byte(0);
            // Image descriptor with 256-entry local color table
            out.byte(0x2c);
            out.word(0);
            out.word(0);
            out.word(width);
            out.word(height);
            out.byte(0x80 | 0x07);
            out.bytes(palette);
            out.byte(8);
            out.bytes(lzwEncode(indices, 8));
        },
        finish() {
            out.byte(0x3b);
            return out.toUint8Array();
        },
    };
}
