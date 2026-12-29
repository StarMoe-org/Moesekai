// Pure-JS animated WebP RIFF/VP8X/ANIM/ANMF muxer.
// Wraps browser-encoded still WebP frames into a single looping transparent animated WebP.

function fourcc(bytes: Uint8Array, offset: number): string {
    return String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
    );
}

function readU32(bytes: Uint8Array, offset: number): number {
    return (
        (bytes[offset] |
            (bytes[offset + 1] << 8) |
            (bytes[offset + 2] << 16) |
            (bytes[offset + 3] << 24)) >>>
        0
    );
}

interface RiffChunk {
    id: string;
    raw: Uint8Array;
}

export function isWebpBytes(bytes: Uint8Array): boolean {
    return (
        bytes.length >= 12 &&
        fourcc(bytes, 0) === "RIFF" &&
        fourcc(bytes, 8) === "WEBP"
    );
}

function readWebpChunks(file: Uint8Array): RiffChunk[] {
    if (!isWebpBytes(file)) {
        throw new Error("Invalid WebP image data");
    }
    const chunks: RiffChunk[] = [];
    let offset = 12;
    while (offset + 8 <= file.length) {
        const id = fourcc(file, offset);
        const size = readU32(file, offset + 4);
        const end = offset + 8 + size + (size & 1);
        if (end > file.length + 1) {
            throw new Error("Truncated WebP chunk");
        }
        chunks.push({ id, raw: file.subarray(offset, Math.min(end, file.length)) });
        offset = end;
    }
    return chunks;
}

function extractFrameImageChunks(file: Uint8Array): Uint8Array[] {
    const chunks = readWebpChunks(file).filter(
        (chunk) => chunk.id === "ALPH" || chunk.id === "VP8 " || chunk.id === "VP8L"
    );
    if (!chunks.some((chunk) => chunk.id === "VP8 " || chunk.id === "VP8L")) {
        throw new Error("WebP frame contains no image bitstream");
    }
    return chunks.map((chunk) => chunk.raw);
}

function put24(target: Uint8Array, offset: number, value: number): void {
    target[offset] = value & 0xff;
    target[offset + 1] = (value >> 8) & 0xff;
    target[offset + 2] = (value >> 16) & 0xff;
}

function put32(target: Uint8Array, offset: number, value: number): void {
    put24(target, offset, value);
    target[offset + 3] = (value >>> 24) & 0xff;
}

function chunkHeader(id: string, size: number): Uint8Array {
    const bytes = new Uint8Array(8);
    for (let i = 0; i < 4; i += 1) bytes[i] = id.charCodeAt(i);
    put32(bytes, 4, size);
    return bytes;
}

export interface WebpFrame {
    webp: Uint8Array;
    durationMs: number;
}

/** Muxes full-frame still WebP images into a looping transparent animated WebP container. */
export function muxAnimatedWebp(
    width: number,
    height: number,
    frames: readonly WebpFrame[]
): Uint8Array {
    if (frames.length === 0) {
        throw new Error("Cannot mux animated WebP with zero frames");
    }

    const parts: Uint8Array[] = [];

    // VP8X extended header: alpha (0x10) + animation (0x02)
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x10 | 0x02;
    put24(vp8x, 4, width - 1);
    put24(vp8x, 7, height - 1);
    parts.push(chunkHeader("VP8X", 10), vp8x);

    // ANIM chunk: transparent background (0x00000000), infinite loop count (0)
    const anim = new Uint8Array(6);
    parts.push(chunkHeader("ANIM", 6), anim);

    for (const frame of frames) {
        const imageChunks = extractFrameImageChunks(frame.webp);
        const imageSize = imageChunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const anmf = new Uint8Array(16);
        put24(anmf, 0, 0); // x
        put24(anmf, 3, 0); // y
        put24(anmf, 6, width - 1);
        put24(anmf, 9, height - 1);
        put24(anmf, 12, Math.max(1, Math.round(frame.durationMs)));
        anmf[15] = 0x02 | 0x01; // do not blend + dispose to background
        parts.push(chunkHeader("ANMF", 16 + imageSize), anmf, ...imageChunks);
    }

    const bodySize = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(12 + bodySize);
    out.set(chunkHeader("RIFF", 4 + bodySize), 0);
    out.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
    let offset = 12;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}
