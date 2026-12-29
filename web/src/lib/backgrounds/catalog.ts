import { fetchStoryBackgrounds, isStoryCgBackground } from "@/lib/live2dViewer/client";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { SERVER_IDS, isValidServer } from "@/lib/account-servers";
import { getAssetLine, getBackgroundImageUrl, getBackgroundPngUrl, type AssetLine } from "@/lib/assets";
import type {
    BackgroundCatalog,
    BackgroundCategory,
    BackgroundEntry,
    BackgroundPrefix,
    BackgroundRegion,
} from "./types";

/** Every prefix, in the order the filter shows them. */
export const BACKGROUND_PREFIXES: readonly BackgroundPrefix[] = [
    "bg_a", "bg_b", "bg_c", "bg_d", "bg_e", "bg_f", "bg_g", "bg_h", "bg_i", "bg_s",
];

export const BACKGROUND_CATEGORIES: readonly BackgroundCategory[] = ["scene", "cg", "other"];

export const BACKGROUND_REGIONS: readonly BackgroundRegion[] = SERVER_IDS;

export const DEFAULT_BACKGROUND_REGION: BackgroundRegion = "jp";

const NAME_PATTERN = /^(bg_[a-is])(\d+)$/;

export function normalizeBackgroundRegion(value: unknown, fallback: BackgroundRegion = DEFAULT_BACKGROUND_REGION): BackgroundRegion {
    return isValidServer(value) ? value : fallback;
}

export function isBackgroundPrefix(value: unknown): value is BackgroundPrefix {
    return typeof value === "string" && (value === "other" || (BACKGROUND_PREFIXES as readonly string[]).includes(value));
}

export function isBackgroundCategory(value: unknown): value is BackgroundCategory {
    return typeof value === "string" && (BACKGROUND_CATEGORIES as readonly string[]).includes(value);
}

/** Sorts a directory name into its prefix, category and number. */
export function classifyBackground(id: string): BackgroundEntry {
    const match = NAME_PATTERN.exec(id);
    if (!match) {
        const digits = /(\d+)$/.exec(id)?.[1];
        return { id, prefix: "other", category: "other", number: digits ? Number.parseInt(digits, 10) : null };
    }
    return {
        id,
        prefix: match[1] as BackgroundPrefix,
        // The same rule as Story Studio, so a name is a CG in both places.
        category: isStoryCgBackground(id) ? "cg" : "scene",
        number: Number.parseInt(match[2], 10),
    };
}

function compareEntries(a: BackgroundEntry, b: BackgroundEntry): number {
    if (a.prefix !== b.prefix) {
        if (a.prefix === "other") return 1;
        if (b.prefix === "other") return -1;
        return a.prefix < b.prefix ? -1 : 1;
    }
    return a.number !== b.number ? (a.number ?? 0) - (b.number ?? 0) : a.id.localeCompare(b.id);
}

export function buildBackgroundCatalog(ids: readonly string[]): BackgroundCatalog {
    const entries = ids.map(classifyBackground).sort(compareEntries);
    const byCategory: Record<BackgroundCategory, number> = { scene: 0, cg: 0, other: 0 };
    const byPrefix: Partial<Record<BackgroundPrefix, number>> = {};
    for (const entry of entries) {
        byCategory[entry.category] += 1;
        byPrefix[entry.prefix] = (byPrefix[entry.prefix] ?? 0) + 1;
    }
    return { entries, counts: { total: entries.length, byCategory, byPrefix } };
}

/** The asset source of a server on the line of the reader's own choice. */
export function backgroundAssetSource(region: BackgroundRegion, line: AssetLine): AssetSourceType {
    return `${line}-${region}` as AssetSourceType;
}

/** The same, from the reader's asset source (which may not name a server). */
export function backgroundAssetSourceFrom(source: AssetSourceType, region: BackgroundRegion): AssetSourceType {
    return backgroundAssetSource(region, getAssetLine(source));
}

/** All the story backgrounds a server has, classified. Cached (and abortable) by Story Studio's own fetcher. */
export async function fetchBackgroundCatalog(
    region: BackgroundRegion,
    line: AssetLine,
    signal?: AbortSignal,
): Promise<BackgroundCatalog> {
    return buildBackgroundCatalog(await fetchStoryBackgrounds(region, line, signal));
}

export function getBackgroundWebpUrl(id: string, region: BackgroundRegion, line: AssetLine): string {
    return getBackgroundImageUrl(id, backgroundAssetSource(region, line));
}

export function getBackgroundLosslessUrl(id: string, region: BackgroundRegion, line: AssetLine): string {
    return getBackgroundPngUrl(id, backgroundAssetSource(region, line));
}

export function getBackgroundSearchText(entry: BackgroundEntry): string {
    return `${entry.id} ${entry.prefix}${entry.number === null ? "" : ` ${entry.number}`}`;
}
