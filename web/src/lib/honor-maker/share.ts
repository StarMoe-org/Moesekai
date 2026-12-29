import {
    canonicalizeHonorConfig,
    normalizeBondsPresetConfig,
    normalizeCustomPresetConfig,
} from "./storage.ts";
import type { CustomHonorRecipe } from "./types.ts";

const PARAM_VERSION = "z1";
const PLAIN_VERSION = "j1";
const MAX_SLOTS = 3;
/** Guard against pathological decompression bombs or accidental huge payloads. */
const MAX_ENCODED_LENGTH = 32000;

interface CompactSlotPayload {
    m: "b" | "c";
    c: Record<string, unknown>;
}

function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const base64 = typeof btoa === "function"
        ? btoa(binary)
        : Buffer.from(bytes).toString("base64");
    return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    try {
        if (typeof atob === "function") {
            const binary = atob(base64);
            const out = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
            return out;
        }
        return new Uint8Array(Buffer.from(base64, "base64"));
    } catch {
        return null;
    }
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
    if (typeof CompressionStream !== "function" || typeof Response !== "function") return null;
    try {
        const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
    } catch {
        return null;
    }
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
    if (typeof DecompressionStream !== "function" || typeof Response !== "function") return null;
    try {
        const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        const buffer = await new Response(stream).arrayBuffer();
        return new Uint8Array(buffer);
    } catch {
        return null;
    }
}

function normalizeRecipe(recipe: CustomHonorRecipe): CustomHonorRecipe {
    const { slot: _slot, scale_out: _scaleOut, ...rest } = recipe.config as unknown as { slot?: unknown; scale_out?: unknown };
    void _slot;
    void _scaleOut;
    return {
        mode: recipe.mode,
        config: canonicalizeHonorConfig({ ...rest, slot: "main", scale_out: 2 } as CustomHonorRecipe["config"]),
    } as CustomHonorRecipe;
}

/**
 * Encodes three honor slots (each an official/empty slot when null, or a custom recipe)
 * into a compact URL parameter value. Only the custom slots carry data here.
 */
export async function encodeCustomHonorsParam(
    slots: readonly (CustomHonorRecipe | null)[],
): Promise<string | null> {
    const payload: (CompactSlotPayload | null)[] = Array.from({ length: MAX_SLOTS }, (_u, i) => {
        const recipe = slots[i] ?? null;
        if (!recipe) return null;
        const normalized = normalizeRecipe(recipe);
        const { slot: _s, scale_out: _so, ...configRest } = normalized.config as unknown as Record<string, unknown>;
        void _s;
        void _so;
        return { m: recipe.mode === "bonds" ? "b" : "c", c: configRest };
    });
    if (payload.every((item) => item === null)) return null;

    const json = JSON.stringify(payload);
    const jsonBytes = new TextEncoder().encode(json);
    const compressed = await deflateRaw(jsonBytes);
    if (compressed && compressed.length > 0) {
        return `${PARAM_VERSION}.${bytesToBase64Url(compressed)}`;
    }
    return `${PLAIN_VERSION}.${bytesToBase64Url(jsonBytes)}`;
}

/**
 * Decodes a `cHonor` URL parameter into three slots (index 0 = main, 1/2 = sub).
 * Returns null when the parameter is absent, malformed, or fails validation.
 */
export async function decodeCustomHonorsParam(
    raw: string | null,
): Promise<(CustomHonorRecipe | null)[] | null> {
    if (!raw || raw.length > MAX_ENCODED_LENGTH) return null;
    const dot = raw.indexOf(".");
    if (dot <= 0) return null;
    const version = raw.slice(0, dot);
    const body = raw.slice(dot + 1);
    const bytes = base64UrlToBytes(body);
    if (!bytes) return null;

    let jsonBytes: Uint8Array | null = null;
    if (version === PARAM_VERSION) {
        jsonBytes = await inflateRaw(bytes);
    } else if (version === PLAIN_VERSION) {
        jsonBytes = bytes;
    }
    if (!jsonBytes) return null;

    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
    } catch {
        return null;
    }
    if (!Array.isArray(parsed) || parsed.length !== MAX_SLOTS) return null;

    const out: (CustomHonorRecipe | null)[] = [null, null, null];
    for (let i = 0; i < MAX_SLOTS; i++) {
        const entry = parsed[i];
        if (entry === null || entry === undefined) continue;
        if (typeof entry !== "object" || Array.isArray(entry)) return null;
        const { m, c } = entry as Partial<CompactSlotPayload>;
        if (m !== "b" && m !== "c") return null;
        if (!c || typeof c !== "object") return null;
        if (m === "b") {
            const cfg = normalizeBondsPresetConfig({ ...c, slot: "main", scale_out: 2 });
            if (!cfg) return null;
            out[i] = { mode: "bonds", config: canonicalizeHonorConfig(cfg) };
        } else {
            const cfg = normalizeCustomPresetConfig({ ...c, slot: "main", scale_out: 2 });
            if (!cfg) return null;
            out[i] = { mode: "custom", config: canonicalizeHonorConfig(cfg) };
        }
    }
    return out.every((item) => item === null) ? null : out;
}
