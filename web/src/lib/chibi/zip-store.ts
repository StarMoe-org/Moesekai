// Minimal zero-dependency ZIP archive writer (STORE method, no compression).
// Used for PNG frame sequence exports without requiring external archive packages.

export interface ZipEntry {
    name: string;
    data: Uint8Array;
}

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let c = i;
        for (let k = 0; k < 8; k += 1) {
            c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
        crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

const textEncoder = new TextEncoder();

/** Builds an uncompressed (STORE) ZIP file from the given entries. */
export function createStoredZip(entries: readonly ZipEntry[]): Uint8Array {
    const encodedEntries = entries.map((entry) => ({
        nameBytes: textEncoder.encode(entry.name),
        data: entry.data,
        crc: crc32(entry.data),
        offset: 0,
    }));

    let localSize = 0;
    let centralSize = 0;
    for (const entry of encodedEntries) {
        entry.offset = localSize;
        localSize += 30 + entry.nameBytes.length + entry.data.length;
        centralSize += 46 + entry.nameBytes.length;
    }

    const totalSize = localSize + centralSize + 22;
    const output = new Uint8Array(totalSize);
    const view = new DataView(output.buffer);

    let cursor = 0;
    for (const entry of encodedEntries) {
        // Local file header
        view.setUint32(cursor, 0x04034b50, true);
        view.setUint16(cursor + 4, 20, true); // version needed: 2.0
        view.setUint16(cursor + 6, 0x0800, true); // UTF-8 filename flag
        view.setUint16(cursor + 8, 0, true); // compression method: STORE
        view.setUint16(cursor + 10, 0, true); // mod time
        view.setUint16(cursor + 12, 0, true); // mod date
        view.setUint32(cursor + 14, entry.crc, true);
        view.setUint32(cursor + 18, entry.data.length, true);
        view.setUint32(cursor + 22, entry.data.length, true);
        view.setUint16(cursor + 26, entry.nameBytes.length, true);
        view.setUint16(cursor + 28, 0, true); // extra length
        cursor += 30;
        output.set(entry.nameBytes, cursor);
        cursor += entry.nameBytes.length;
        output.set(entry.data, cursor);
        cursor += entry.data.length;
    }

    const centralOffset = cursor;
    for (const entry of encodedEntries) {
        // Central directory file header
        view.setUint32(cursor, 0x02014b50, true);
        view.setUint16(cursor + 4, 20, true); // version made by
        view.setUint16(cursor + 6, 20, true); // version needed
        view.setUint16(cursor + 8, 0x0800, true); // UTF-8 filename flag
        view.setUint16(cursor + 10, 0, true); // method: STORE
        view.setUint16(cursor + 12, 0, true);
        view.setUint16(cursor + 14, 0, true);
        view.setUint32(cursor + 16, entry.crc, true);
        view.setUint32(cursor + 20, entry.data.length, true);
        view.setUint32(cursor + 24, entry.data.length, true);
        view.setUint16(cursor + 28, entry.nameBytes.length, true);
        view.setUint16(cursor + 30, 0, true); // extra length
        view.setUint16(cursor + 32, 0, true); // comment length
        view.setUint16(cursor + 34, 0, true); // disk number
        view.setUint16(cursor + 36, 0, true); // internal attrs
        view.setUint32(cursor + 38, 0, true); // external attrs
        view.setUint32(cursor + 42, entry.offset, true);
        cursor += 46;
        output.set(entry.nameBytes, cursor);
        cursor += entry.nameBytes.length;
    }

    // End of central directory record
    view.setUint32(cursor, 0x06054b50, true);
    view.setUint16(cursor + 4, 0, true);
    view.setUint16(cursor + 6, 0, true);
    view.setUint16(cursor + 8, encodedEntries.length, true);
    view.setUint16(cursor + 10, encodedEntries.length, true);
    view.setUint32(cursor + 12, centralSize, true);
    view.setUint32(cursor + 16, centralOffset, true);
    view.setUint16(cursor + 20, 0, true);

    return output;
}
