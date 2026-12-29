import type { AssetSourceType } from "@/contexts/ThemeContext";
import {
    getAreaSdDirectoryListingUrl,
    getAssetLine,
    getAssetSourceFallbackOrder,
} from "@/lib/assets";
import { fetchMasterDataForServer } from "@/lib/fetch";
import type {
    ChibiAnimationCategory,
    ChibiCatalogCharacter,
    ChibiCatalogData,
    ChibiCatalogItem,
    ChibiFamily,
    ChibiSourceRegion,
    IChibiCharacter2d,
    IChibiGameCharacter,
    ICostume2d,
} from "@/types/chibi";

interface DirectoryListingResponse {
    directories?: string[];
}

const VALID_MODEL_NAME_RE = /^[a-z0-9_]+$/;
const CHARACTER_SLUG_RE = /^(\d{2})([a-z]+)_(.+)$/;

const FAMILY_SORT_ORDER: Record<ChibiFamily, number> = {
    v2: 0,
    main: 1,
    mob: 2,
};

const REGION_SORT_ORDER: Record<ChibiSourceRegion, number> = {
    jp: 0,
    en: 1,
    cn: 2,
};

/**
 * Classifies an area_sd directory name into one of the three playable Spine families.
 * Returns null for base_model folders and non-chibi World Link props (bud/sapling/seedling/wish_tree/effect).
 */
export function classifyChibiFamily(modelName: string): ChibiFamily | null {
    if (!modelName || !VALID_MODEL_NAME_RE.test(modelName)) return null;
    if (modelName.startsWith("sd_mob") && modelName.length > "sd_mob".length) return "mob";
    if (modelName.startsWith("v2_sd_") && modelName.length > "v2_sd_".length) return "v2";
    if (modelName.startsWith("sd_") && modelName.length > "sd_".length) return "main";
    return null;
}

export interface ParsedChibiModelName {
    characterNum: number | null;
    characterSlug: string | null;
    costumeCode: string;
    isRealWorldVariant: boolean;
}

export function parseChibiModelName(modelName: string): ParsedChibiModelName {
    let rest = modelName;
    if (rest.startsWith("v2_sd_")) rest = rest.slice("v2_sd_".length);
    else if (rest.startsWith("sd_")) rest = rest.slice("sd_".length);

    const isRealWorldVariant = rest.endsWith("_r");
    const match = CHARACTER_SLUG_RE.exec(rest);
    if (match) {
        const num = Number.parseInt(match[1], 10);
        return {
            characterNum: Number.isFinite(num) ? num : null,
            characterSlug: match[2],
            costumeCode: match[3],
            isRealWorldVariant,
        };
    }

    return {
        characterNum: null,
        characterSlug: null,
        costumeCode: rest,
        isRealWorldVariant,
    };
}

function toTitleWords(value: string): string {
    return value
        .split("_")
        .filter((part) => part.length > 0)
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join(" ");
}

/** Human-readable fallback label derived from the assetbundle name and optional localized character name. */
export function formatChibiDisplayName(modelName: string, characterName?: string | null): string {
    const parsed = parseChibiModelName(modelName);
    const costumeLabel = toTitleWords(parsed.costumeCode);
    if (characterName) {
        return `${characterName} - ${costumeLabel}`;
    }
    if (parsed.characterSlug) {
        return `${toTitleWords(parsed.characterSlug)} - ${costumeLabel}`;
    }
    return costumeLabel;
}

/** Picks the default Spine animation for a newly loaded chibi (matches *pose_default). */
export function pickDefaultChibiAnimation(animations: readonly string[]): string {
    return animations.find((name) => name.endsWith("pose_default")) ?? animations[0] ?? "";
}

/** Classifies a Spine animation name into a coarse UI filter category. */
export function categorizeChibiAnimation(name: string): Exclude<ChibiAnimationCategory, "all"> {
    const lower = name.toLowerCase();
    if (lower.includes("walk") || lower.includes("run") || lower.includes("move")) {
        return "walk";
    }
    if (
        lower.includes("pose") ||
        lower.includes("idle") ||
        lower.includes("wait") ||
        lower.includes("stand") ||
        lower.includes("sit")
    ) {
        return "pose";
    }
    if (
        lower.includes("angry") ||
        lower.includes("doubt") ||
        lower.includes("joy") ||
        lower.includes("laugh") ||
        lower.includes("sad") ||
        lower.includes("surprise") ||
        lower.includes("talk") ||
        lower.includes("listen") ||
        lower.includes("happy") ||
        lower.includes("cry") ||
        lower.includes("smile") ||
        lower.includes("cool") ||
        lower.includes("shy") ||
        lower.includes("wave") ||
        lower.includes("cheer") ||
        lower.includes("clap")
    ) {
        return "emotion";
    }
    return "other";
}

/** Picks a sensible flagship default chibi when opening /chibi without URL query parameters. */
export function pickDefaultChibiModel(items: readonly ChibiCatalogItem[]): ChibiCatalogItem | null {
    if (items.length === 0) return null;
    const preferred = [
        "v2_sd_21miku_normal",
        "v2_sd_21miku_band",
        "v2_sd_01ichika_school",
        "v2_sd_01ichika_casual",
        "sd_21miku_normal",
    ];
    for (const modelName of preferred) {
        const hit = items.find((item) => item.modelName === modelName);
        if (hit) return hit;
    }
    return (
        items.find((item) => item.family === "v2" && !item.isArchive) ??
        items.find((item) => !item.isArchive) ??
        items[0]
    );
}

async function fetchAreaSdDirectories(
    region: ChibiSourceRegion,
    source: AssetSourceType
): Promise<string[]> {
    const candidates = getAssetSourceFallbackOrder(source);
    let lastError: unknown;
    for (const candidate of candidates) {
        try {
            const url = getAreaSdDirectoryListingUrl(region, candidate);
            const response = await fetch(url);
            if (!response.ok) {
                lastError = new Error(`HTTP ${response.status} for ${region} area_sd listing`);
                continue;
            }
            const payload = (await response.json()) as DirectoryListingResponse;
            if (Array.isArray(payload.directories)) {
                return payload.directories;
            }
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError ?? new Error(`Failed to fetch ${region} area_sd directory listing`);
}

const catalogCache = new Map<string, Promise<ChibiCatalogData>>();

/**
 * Loads the unified chibi catalog by merging JP masterdata (costume2ds, character2ds, gameCharacters)
 * with live area_sd directory listings from JP (primary) and EN/CN (archive fill-ins for pruned models).
 */
export function loadChibiCatalog(source: AssetSourceType = "main-jp"): Promise<ChibiCatalogData> {
    const cacheKey = getAssetLine(source);
    const existing = catalogCache.get(cacheKey);
    if (existing) return existing;

    const pending = buildChibiCatalog(source).catch((error: unknown) => {
        if (catalogCache.get(cacheKey) === pending) {
            catalogCache.delete(cacheKey);
        }
        throw error;
    });
    catalogCache.set(cacheKey, pending);
    return pending;
}

async function buildChibiCatalog(source: AssetSourceType): Promise<ChibiCatalogData> {
    const [costume2ds, character2ds, gameCharacters, jpDirs, enDirs, cnDirs] = await Promise.all([
        fetchMasterDataForServer<ICostume2d[]>("jp", "costume2ds.json").catch(() => [] as ICostume2d[]),
        fetchMasterDataForServer<IChibiCharacter2d[]>("jp", "character2ds.json").catch(
            () => [] as IChibiCharacter2d[]
        ),
        fetchMasterDataForServer<IChibiGameCharacter[]>("jp", "gameCharacters.json").catch(
            () => [] as IChibiGameCharacter[]
        ),
        fetchAreaSdDirectories("jp", source),
        fetchAreaSdDirectories("en", source).catch(() => [] as string[]),
        fetchAreaSdDirectories("cn", source).catch(() => [] as string[]),
    ]);

    const char2dById = new Map<number, IChibiCharacter2d>();
    for (const row of character2ds) {
        char2dById.set(row.id, row);
    }

    const gameCharById = new Map<number, ChibiCatalogCharacter>();
    const characters: ChibiCatalogCharacter[] = [];
    for (const gc of gameCharacters) {
        const firstName = gc.firstName ?? "";
        const givenName = gc.givenName ?? "";
        const fullName = firstName ? `${firstName} ${givenName}` : givenName;
        const entry: ChibiCatalogCharacter = {
            id: gc.id,
            unit: gc.unit,
            firstName,
            givenName,
            fullName,
        };
        gameCharById.set(gc.id, entry);
        characters.push(entry);
    }
    characters.sort((a, b) => a.id - b.id);

    // Aggregate costume2ds metadata by spineAssetbundleName
    const costumeMetaByModel = new Map<
        string,
        {
            character2dId: number | null;
            characterId: number | null;
            unit: string | null;
            groupIds: Set<number>;
        }
    >();

    for (const row of costume2ds) {
        const modelName = row.spineAssetbundleName;
        if (!modelName) continue;
        let meta = costumeMetaByModel.get(modelName);
        if (!meta) {
            meta = {
                character2dId: null,
                characterId: null,
                unit: null,
                groupIds: new Set<number>(),
            };
            costumeMetaByModel.set(modelName, meta);
        }
        if (typeof row.costume2dGroupId === "number") {
            meta.groupIds.add(row.costume2dGroupId);
        }
        if (meta.character2dId === null && typeof row.character2dId === "number") {
            meta.character2dId = row.character2dId;
            const c2d = char2dById.get(row.character2dId);
            if (c2d && c2d.characterType === "game_character") {
                meta.characterId = c2d.characterId;
                meta.unit = c2d.unit ?? gameCharById.get(c2d.characterId)?.unit ?? null;
            }
        }
    }

    // Merge storage directory listings with priority: jp -> en -> cn
    const modelSourceMap = new Map<string, ChibiSourceRegion>();
    const regionLists: readonly [ChibiSourceRegion, readonly string[]][] = [
        ["jp", jpDirs],
        ["en", enDirs],
        ["cn", cnDirs],
    ];

    for (const [region, dirs] of regionLists) {
        for (const dirName of dirs) {
            if (modelSourceMap.has(dirName)) continue;
            if (classifyChibiFamily(dirName) === null) continue;
            modelSourceMap.set(dirName, region);
        }
    }

    const items: ChibiCatalogItem[] = [];
    let jpCount = 0;
    let archiveCount = 0;
    let extraCount = 0;

    for (const [modelName, sourceRegion] of modelSourceMap.entries()) {
        const family = classifyChibiFamily(modelName);
        if (!family) continue;

        const parsed = parseChibiModelName(modelName);
        const meta = costumeMetaByModel.get(modelName);

        let characterId = meta?.characterId ?? null;
        let unit = meta?.unit ?? null;

        // Fallback character resolution from filename numeric prefix (e.g. 01ichika -> 1, 21miku -> 21)
        if (characterId === null && parsed.characterNum !== null) {
            const gameChar = gameCharById.get(parsed.characterNum);
            if (gameChar) {
                characterId = gameChar.id;
                unit = gameChar.unit;
            }
        }
        if (unit === null && characterId !== null) {
            unit = gameCharById.get(characterId)?.unit ?? null;
        }

        const isArchive = sourceRegion !== "jp";
        const isExtra = !meta;

        if (isArchive) archiveCount += 1;
        else jpCount += 1;
        if (isExtra) extraCount += 1;

        items.push({
            modelName,
            family,
            sourceRegion,
            isArchive,
            isExtra,
            characterId,
            character2dId: meta?.character2dId ?? null,
            unit,
            costumeCode: parsed.costumeCode,
            isRealWorldVariant: parsed.isRealWorldVariant,
            costume2dGroupIds: meta ? [...meta.groupIds].sort((a, b) => a - b) : [],
        });
    }

    items.sort((a, b) => {
        // 1. Playable game characters before mob/staff
        const aHasChar = a.characterId !== null ? 0 : 1;
        const bHasChar = b.characterId !== null ? 0 : 1;
        if (aHasChar !== bHasChar) return aHasChar - bHasChar;
        // 2. Character ID ascending
        if (a.characterId !== b.characterId) {
            return (a.characterId ?? 999) - (b.characterId ?? 999);
        }
        // 3. Family: v2 -> main -> mob
        if (a.family !== b.family) {
            return FAMILY_SORT_ORDER[a.family] - FAMILY_SORT_ORDER[b.family];
        }
        // 4. JP before archive (EN -> CN)
        if (a.sourceRegion !== b.sourceRegion) {
            return REGION_SORT_ORDER[a.sourceRegion] - REGION_SORT_ORDER[b.sourceRegion];
        }
        // 5. Standard variants before _r hologram variants
        if (a.isRealWorldVariant !== b.isRealWorldVariant) {
            return a.isRealWorldVariant ? 1 : -1;
        }
        return a.modelName.localeCompare(b.modelName);
    });

    return {
        items,
        characters,
        counts: {
            total: items.length,
            jp: jpCount,
            archive: archiveCount,
            extra: extraCount,
        },
    };
}
