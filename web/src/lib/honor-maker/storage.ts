import {
    DEFAULT_BONDS_CONFIG,
    DEFAULT_BONDS_WORD,
    DEFAULT_CUSTOM_CONFIG,
    DEFAULT_SINGLE_WORD,
    cloneConfig,
    type BondsRenderConfig,
    type CustomHonorRecipe,
    type CustomPlateRenderConfig,
    type SavedPreset,
} from "./types.ts";

const PRESETS_STORAGE_KEY = "moesekai_honor_maker_presets_v1";
export const FRAME_RETURN_STORAGE_KEY = "moesekai_honor_maker_return_url";
const UPLOAD_DB_NAME = "moesekai-honor-maker-uploads";
const UPLOAD_STORE_NAME = "images";
const MAX_UPLOAD_EDGE = 1600;

interface StoredUploadRecord {
    id: string;
    blob: Blob;
    width: number;
    height: number;
    createdAt: number;
}

const memoryUploadUrlCache = new Map<string, string>();
const memoryUploadImageCache = new Map<string, HTMLImageElement>();

function openUploadDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    return new Promise((resolve) => {
        try {
            const req = indexedDB.open(UPLOAD_DB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(UPLOAD_STORE_NAME)) {
                    db.createObjectStore(UPLOAD_STORE_NAME, { keyPath: "id" });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

function generateUploadId(): string {
    const rand = new Uint8Array(12);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
        crypto.getRandomValues(rand);
    } else {
        for (let i = 0; i < rand.length; i++) rand[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(rand, (b) => b.toString(16).padStart(2, "0")).join("") + ".png";
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Failed to decode image"));
        img.src = src;
    });
}

/**
 * Downscales an uploaded image to MAX_UPLOAD_EDGE (1600px), normalizes to PNG,
 * caches in memory and persists to IndexedDB.
 */
export async function saveUploadedImage(file: File): Promise<{ uploadId: string; width: number; height: number; objectUrl: string }> {
    const tempUrl = URL.createObjectURL(file);
    try {
        const img = await loadImageElement(tempUrl);
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        const maxSide = Math.max(width, height);
        if (maxSide > MAX_UPLOAD_EDGE) {
            const scale = MAX_UPLOAD_EDGE / maxSide;
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas 2D unavailable");
        ctx.drawImage(img, 0, 0, width, height);

        const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((out) => (out ? resolve(out) : reject(new Error("PNG encode failed"))), "image/png");
        });

        const uploadId = generateUploadId();
        const objectUrl = URL.createObjectURL(blob);
        const normalizedImg = await loadImageElement(objectUrl);

        memoryUploadUrlCache.set(uploadId, objectUrl);
        memoryUploadImageCache.set(uploadId, normalizedImg);

        const db = await openUploadDb();
        if (db) {
            await new Promise<void>((resolve) => {
                try {
                    const tx = db.transaction(UPLOAD_STORE_NAME, "readwrite");
                    tx.objectStore(UPLOAD_STORE_NAME).put({
                        id: uploadId,
                        blob,
                        width,
                        height,
                        createdAt: Date.now(),
                    } satisfies StoredUploadRecord);
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => resolve();
                } catch {
                    resolve();
                }
            });
            db.close();
        }

        return { uploadId, width, height, objectUrl };
    } finally {
        URL.revokeObjectURL(tempUrl);
    }
}

export async function loadUploadedImage(uploadId: string | null | undefined): Promise<HTMLImageElement | null> {
    if (!uploadId) return null;
    const cached = memoryUploadImageCache.get(uploadId);
    if (cached) return cached;

    const db = await openUploadDb();
    if (!db) return null;

    try {
        const record = await new Promise<StoredUploadRecord | null>((resolve) => {
            try {
                const tx = db.transaction(UPLOAD_STORE_NAME, "readonly");
                const req = tx.objectStore(UPLOAD_STORE_NAME).get(uploadId);
                req.onsuccess = () => resolve((req.result as StoredUploadRecord | undefined) ?? null);
                req.onerror = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
        if (!record?.blob) return null;
        const objectUrl = URL.createObjectURL(record.blob);
        const img = await loadImageElement(objectUrl);
        memoryUploadUrlCache.set(uploadId, objectUrl);
        memoryUploadImageCache.set(uploadId, img);
        return img;
    } catch {
        return null;
    } finally {
        db.close();
    }
}

export function getUploadedPreviewUrl(uploadId: string | null | undefined): string | null {
    if (!uploadId) return null;
    return memoryUploadUrlCache.get(uploadId) ?? null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeBondsPresetConfig(raw: unknown): BondsRenderConfig | null {
    if (!isPlainObject(raw)) return null;
    const base = cloneConfig(DEFAULT_BONDS_CONFIG);
    return {
        ...base,
        ...(raw as Partial<BondsRenderConfig>),
        left: {
            ...base.left,
            ...(isPlainObject(raw.left) ? (raw.left as Partial<BondsRenderConfig["left"]>) : {}),
        },
        right: {
            ...base.right,
            ...(isPlainObject(raw.right) ? (raw.right as Partial<BondsRenderConfig["right"]>) : {}),
        },
        word: {
            ...cloneConfig(DEFAULT_BONDS_WORD),
            ...(isPlainObject(raw.word) ? (raw.word as Partial<BondsRenderConfig["word"]>) : {}),
        },
    };
}

export function normalizeCustomPresetConfig(raw: unknown): CustomPlateRenderConfig | null {
    if (!isPlainObject(raw)) return null;
    const base = cloneConfig(DEFAULT_CUSTOM_CONFIG);
    return {
        ...base,
        ...(raw as Partial<CustomPlateRenderConfig>),
        sprite: {
            ...base.sprite,
            ...(isPlainObject(raw.sprite) ? (raw.sprite as Partial<CustomPlateRenderConfig["sprite"]>) : {}),
        },
        secondary_sprite: {
            ...base.secondary_sprite,
            ...(isPlainObject(raw.secondary_sprite)
                ? (raw.secondary_sprite as Partial<CustomPlateRenderConfig["secondary_sprite"]>)
                : {}),
        },
        word: {
            ...cloneConfig(DEFAULT_SINGLE_WORD),
            ...(isPlainObject(raw.word) ? (raw.word as Partial<CustomPlateRenderConfig["word"]>) : {}),
        },
    };
}

/**
 * Validates and hydrates an untrusted preset object (from localStorage or JSON import)
 * against current defaults so partial/legacy configs never crash the editor.
 */
export function normalizeSavedPreset(raw: unknown): SavedPreset | null {
    if (!isPlainObject(raw)) return null;
    if (typeof raw.id !== "string" || !raw.id.trim()) return null;
    if (typeof raw.name !== "string" || !raw.name.trim()) return null;
    if (raw.mode !== "bonds" && raw.mode !== "custom") return null;

    const createdAt =
        typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
            ? raw.createdAt
            : Date.now();
    const updatedAt =
        typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
            ? raw.updatedAt
            : createdAt;

    if (raw.mode === "bonds") {
        const bonds = normalizeBondsPresetConfig(raw.bonds);
        if (!bonds) return null;
        return {
            id: raw.id.trim().slice(0, 128),
            name: raw.name.trim().slice(0, 64),
            mode: "bonds",
            createdAt,
            updatedAt,
            bonds,
        };
    }

    const custom = normalizeCustomPresetConfig(raw.custom);
    if (!custom) return null;
    return {
        id: raw.id.trim().slice(0, 128),
        name: raw.name.trim().slice(0, 64),
        mode: "custom",
        createdAt,
        updatedAt,
        custom,
    };
}

export function parseSavedPresetsArray(parsed: unknown): SavedPreset[] {
    if (!Array.isArray(parsed)) return [];
    const out: SavedPreset[] = [];
    for (const item of parsed) {
        const normalized = normalizeSavedPreset(item);
        if (normalized) out.push(normalized);
    }
    return out;
}

export function loadSavedPresets(): SavedPreset[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
        if (!raw) return [];
        return parseSavedPresetsArray(JSON.parse(raw));
    } catch {
        return [];
    }
}

export function savePresetsList(presets: readonly SavedPreset[]): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
    } catch {
        // Ignore storage quota errors.
    }
}

export const CUSTOM_HONOR_LIBRARY_LIMIT = 30;

/** Strips per-output settings (`slot`, `scale_out`) so equal designs share one library entry. */
export function canonicalizeHonorConfig<T extends BondsRenderConfig | CustomPlateRenderConfig>(
    config: T,
): T {
    return { ...config, slot: "main", scale_out: 2 };
}

export function recipeFromPreset(preset: SavedPreset): CustomHonorRecipe | null {
    if (preset.mode === "bonds" && preset.bonds) {
        return { mode: "bonds", config: canonicalizeHonorConfig(preset.bonds) };
    }
    if (preset.mode === "custom" && preset.custom) {
        return { mode: "custom", config: canonicalizeHonorConfig(preset.custom) };
    }
    return null;
}

export function computeCustomHonorFingerprint(recipe: CustomHonorRecipe): string {
    const config = canonicalizeHonorConfig(recipe.config);
    return `${recipe.mode}:${JSON.stringify(config)}`;
}

/**
 * Adds or refreshes a custom-honor recipe in the shared local library.
 * Recipes with identical design content reuse the existing id and move to the front.
 */
export function upsertCustomHonorEntry(
    list: readonly SavedPreset[],
    recipe: CustomHonorRecipe,
    options?: { name?: string; max?: number },
): { list: SavedPreset[]; entry: SavedPreset } {
    const normalized = recipe.mode === "bonds"
        ? normalizeBondsPresetConfig(recipe.config) ?? cloneConfig(DEFAULT_BONDS_CONFIG)
        : normalizeCustomPresetConfig(recipe.config) ?? cloneConfig(DEFAULT_CUSTOM_CONFIG);
    const canonical = canonicalizeHonorConfig(normalized);
    const fingerprint = computeCustomHonorFingerprint({ mode: recipe.mode, config: canonical } as CustomHonorRecipe);

    const existing = list.find((item) => {
        const r = recipeFromPreset(item);
        return r !== null && computeCustomHonorFingerprint(r) === fingerprint;
    });

    const now = Date.now();
    const fallbackName = canonical.word.text.trim()
        || (recipe.mode === "bonds" ? "bonds_honor" : "custom_honor");
    const name = (options?.name?.trim() || existing?.name || fallbackName).slice(0, 64);
    const max = Math.max(1, options?.max ?? CUSTOM_HONOR_LIBRARY_LIMIT);

    const entry: SavedPreset = existing
        ? { ...existing, name, updatedAt: now }
        : {
            id: `custom-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            name,
            mode: recipe.mode,
            createdAt: now,
            updatedAt: now,
        };
    if (recipe.mode === "bonds") entry.bonds = canonical as BondsRenderConfig;
    else entry.custom = canonical as CustomPlateRenderConfig;

    const rest = list.filter((item) => item.id !== entry.id);
    return { list: [entry, ...rest].slice(0, max), entry };
}

export function sortPresetsByUpdatedAt(presets: readonly SavedPreset[]): SavedPreset[] {
    return [...presets].sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
}

/** True when the recipe references user-uploaded images stored only in this browser's IndexedDB. */
export function recipeHasLocalUploadAssets(recipe: CustomHonorRecipe): boolean {
    if (recipe.mode === "bonds") {
        const { left, right } = recipe.config;
        return Boolean(left.upload_id || left.bg_upload_id || right.upload_id || right.bg_upload_id);
    }
    const c = recipe.config;
    return Boolean(
        c.bg_upload_id
        || c.sprite.upload_id
        || c.secondary_sprite.upload_id,
    );
}

export function sanitizeFileStem(name: string, fallback = "custom_honor"): string {
    const cleaned = name
        .trim()
        .replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_")
        .replace(/\s+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 64);
    return cleaned || fallback;
}
