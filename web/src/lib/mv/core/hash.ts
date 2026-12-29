/**
 * CRC-32 (the reflected polynomial 0xEDB88320) of the UTF-8 bytes of a string: how Unity names
 * what an animation clip binds, the path of a node below the animated object (`Position/Hip`) and
 * a property of a component (`field of view`, `rimColor.r`). A clip stores only the hashes, so the
 * player hashes the names of what it implements and looks the hashes up.
 */

const TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABLE[n] = c;
}

const encoder = new TextEncoder();

/** The CRC-32 of `bytes`, as an unsigned 32-bit integer. */
export function crc32Bytes(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/** The CRC-32 of the UTF-8 bytes of `text`, as an unsigned 32-bit integer. The empty string gives 0. */
export function crc32(text: string): number {
    return crc32Bytes(encoder.encode(text));
}
