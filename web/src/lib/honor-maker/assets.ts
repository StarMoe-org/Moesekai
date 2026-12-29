import { replaceAssetSourceRegion, type AssetSourceType } from "@/contexts/ThemeContext";
import {
    ASSET_DOMAIN_BACKUP,
    ASSET_DOMAIN_MAIN,
    getAssetLine,
    getAssetSourceFallbackOrder,
    getBondsHonorCharacterUrl,
    getBondsHonorPatternUrl,
    getBondsHonorWordUrl,
    getHonorBackgroundUrl,
    getHonorBgUrl,
    getHonorBirthdayLevelIconUrl,
    getHonorCustomFrameUrl,
    getHonorFrameUrl,
    getHonorLevelIconUrl,
    getHonorMedalUrl,
    getHonorRankMatchBgUrl,
    getHonorRankMatchTierUrl,
    getHonorRankUrl,
    getHonorWordUrl,
    getLosslessImageUrl,
} from "@/lib/assets";
import {
    HONOR_CANVAS_SIZE,
    computeSubMaskNineSlice,
    resolveOfficialWordStemAndSuffix,
} from "./constants";
export { computeSubMaskNineSlice, resolveOfficialWordStemAndSuffix };
import type { HonorRarity, HonorRegion, OfficialWordKind, SlotKind } from "./types";

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
const missingUrlExpiry = new Map<string, number>();
const MISSING_URL_TTL_MS = 60_000;
const MAX_MISSING_URL_ENTRIES = 512;
const stretchedSubMaskCache = new Map<string, HTMLCanvasElement>();

function isUrlTemporarilyMissing(url: string): boolean {
    const expiresAt = missingUrlExpiry.get(url);
    if (expiresAt === undefined) return false;
    if (Date.now() < expiresAt) return true;
    missingUrlExpiry.delete(url);
    return false;
}

function markUrlMissing(url: string): void {
    if (missingUrlExpiry.size >= MAX_MISSING_URL_ENTRIES) {
        const oldest = missingUrlExpiry.keys().next().value;
        if (oldest) missingUrlExpiry.delete(oldest);
    }
    missingUrlExpiry.set(url, Date.now() + MISSING_URL_TTL_MS);
}

function clientDomainOrder(source: AssetSourceType): [string, string] {
    return getAssetLine(source) === "backup"
        ? [ASSET_DOMAIN_BACKUP, ASSET_DOMAIN_MAIN]
        : [ASSET_DOMAIN_MAIN, ASSET_DOMAIN_BACKUP];
}

function getClientLooseSpriteUrls(spriteName: string, source: AssetSourceType): string[] {
    const [primary, backup] = clientDomainOrder(source);
    return [
        `${primary}/client/jp/player/loose/Sprite/${spriteName}/image.png`,
        `${backup}/client/jp/player/loose/Sprite/${spriteName}/image.png`,
    ];
}

function buildSourceChain(source: AssetSourceType, region: HonorRegion, fallbackToJp = true): AssetSourceType[] {
    const primary = replaceAssetSourceRegion(source, region);
    const list: AssetSourceType[] = [...getAssetSourceFallbackOrder(primary)];
    if (fallbackToJp && region !== "jp") {
        const jpPrimary = replaceAssetSourceRegion(source, "jp");
        for (const s of getAssetSourceFallbackOrder(jpPrimary)) {
            if (!list.includes(s)) list.push(s);
        }
    }
    return list;
}

export function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
    if (typeof window === "undefined") return Promise.resolve(null);
    if (isUrlTemporarilyMissing(url)) return Promise.resolve(null);
    const hit = imageCache.get(url);
    if (hit) return hit;

    const promise = new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.decoding = "async";
        img.onload = () => {
            missingUrlExpiry.delete(url);
            resolve(img);
        };
        img.onerror = () => {
            imageCache.delete(url);
            markUrlMissing(url);
            resolve(null);
        };
        img.src = url;
    });
    imageCache.set(url, promise);
    return promise;
}

export async function loadFirstCorsImage(urls: readonly string[]): Promise<HTMLImageElement | null> {
    const seen = new Set<string>();
    for (const url of urls) {
        if (!url || seen.has(url)) continue;
        seen.add(url);
        const img = await loadCorsImage(url);
        if (img) return img;
    }
    return null;
}

export async function loadHonorMaskCanvas(slot: SlotKind, source: AssetSourceType): Promise<HTMLCanvasElement | null> {
    if (typeof document === "undefined") return null;
    const { width: targetW, height: targetH } = HONOR_CANVAS_SIZE[slot];
    const cacheKey = `${slot}|${getAssetLine(source)}`;
    const cached = stretchedSubMaskCache.get(cacheKey);
    if (cached) return cached;

    const spriteName = slot === "main" ? "mask_degree_main" : "mask_degree_sub";
    const img = await loadFirstCorsImage(getClientLooseSpriteUrls(spriteName, source));
    if (!img) return null;

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    if (slot === "sub" && srcW < targetW) {
        const slice = computeSubMaskNineSlice(srcW, targetW);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, slice.leftWidth, srcH, 0, 0, slice.leftWidth, targetH);
        if (slice.midWidth > 0) {
            ctx.drawImage(img, slice.stretchColX, 0, 1, srcH, slice.midX, 0, slice.midWidth, targetH);
        }
        ctx.drawImage(img, slice.rightSrcX, 0, slice.rightWidth, srcH, slice.rightDstX, 0, slice.rightWidth, targetH);
    } else {
        ctx.drawImage(img, 0, 0, targetW, targetH);
    }

    stretchedSubMaskCache.set(cacheKey, canvas);
    return canvas;
}

export async function loadBgTexture(slot: SlotKind, source: AssetSourceType): Promise<HTMLImageElement | null> {
    const sources = getAssetSourceFallbackOrder(replaceAssetSourceRegion(source, "jp"));
    return loadFirstCorsImage(sources.map((s) => getBondsHonorPatternUrl(slot === "sub", s)));
}

export async function loadStandardFrame(
    rarity: HonorRarity,
    slot: SlotKind,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = getAssetSourceFallbackOrder(replaceAssetSourceRegion(source, "jp"));
    return loadFirstCorsImage(sources.map((s) => getHonorFrameUrl(rarity, slot === "sub", s)));
}

export async function loadWhiteFrame(slot: SlotKind, source: AssetSourceType): Promise<HTMLImageElement | null> {
    if (slot === "sub") {
        return loadStandardFrame("low", "sub", source);
    }
    return loadFirstCorsImage(getClientLooseSpriteUrls("frame_degree_m_white", source));
}

export async function loadLevelStar(dark: boolean, source: AssetSourceType): Promise<HTMLImageElement | null> {
    const sources = getAssetSourceFallbackOrder(replaceAssetSourceRegion(source, "jp"));
    return loadFirstCorsImage(sources.map((s) => getHonorLevelIconUrl(dark, s)));
}

export async function loadMedalSprite(tier: number, source: AssetSourceType): Promise<HTMLImageElement | null> {
    const clampedTier = Math.max(1, Math.min(9, Math.round(tier)));
    const sources = getAssetSourceFallbackOrder(replaceAssetSourceRegion(source, "jp"));
    const urls: string[] = [];
    for (const s of sources) {
        urls.push(getHonorMedalUrl(s, clampedTier));
    }
    if (clampedTier !== 1) {
        for (const s of sources) {
            urls.push(getHonorMedalUrl(s, 1));
        }
    }
    return loadFirstCorsImage(urls);
}

export async function loadBondsCharacterSd(
    characterUnitId: number,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = buildSourceChain(source, region, true);
    return loadFirstCorsImage(sources.map((s) => getBondsHonorCharacterUrl(characterUnitId, s)));
}

export async function loadSingleStyleBackground(
    styleIndex: 1 | 2,
    characterId: number,
    slot: SlotKind,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const assetName = `honor_bg_style_${String(styleIndex).padStart(2, "0")}_${String(characterId).padStart(2, "0")}`;
    const sources = buildSourceChain(source, "jp", false);
    return loadFirstCorsImage(sources.map((s) => getHonorBackgroundUrl(assetName, slot === "sub", s)));
}

export async function loadHonorBackgroundAsset(
    assetbundleName: string,
    slot: SlotKind,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = buildSourceChain(source, "jp", false);
    return loadFirstCorsImage(sources.map((s) => getHonorBackgroundUrl(assetbundleName, slot === "sub", s)));
}

export async function loadOfficialHonorBg(
    assetbundleName: string,
    isRankMatch: boolean,
    slot: SlotKind,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = buildSourceChain(source, region, true);
    return loadFirstCorsImage(
        sources.map((s) =>
            isRankMatch
                ? getHonorRankMatchBgUrl(assetbundleName, slot === "sub", s)
                : getHonorBgUrl(assetbundleName, slot === "sub", s),
        ),
    );
}

export async function loadOfficialHonorRank(
    assetbundleName: string,
    isRankMatch: boolean,
    slot: SlotKind,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = buildSourceChain(source, region, true);
    return loadFirstCorsImage(
        sources.map((s) =>
            isRankMatch
                ? getHonorRankMatchTierUrl(assetbundleName, slot === "sub", s)
                : getHonorRankUrl(assetbundleName, "rank", slot === "sub", s),
        ),
    );
}

export async function loadFcapScroll(
    scrollAsset: string,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const sources = buildSourceChain(source, region, true);
    return loadFirstCorsImage(sources.map((s) => getHonorRankUrl(scrollAsset, "scroll", false, s)));
}

const RARITY_BY_NUM: Record<number, HonorRarity> = {
    1: "low",
    2: "middle",
    3: "high",
    4: "highest",
};

export async function loadSpecialFrame(
    frameName: string,
    rarity: HonorRarity,
    slot: SlotKind,
    region: HonorRegion,
    source: AssetSourceType,
    strictOfficial: boolean,
): Promise<{ image: HTMLImageElement; tier: number } | null> {
    const requestedTier = rarity === "low" ? 1 : rarity === "middle" ? 2 : rarity === "high" ? 3 : 4;
    if (strictOfficial) {
        if (frameName.startsWith("event") && requestedTier < 3) return null;
        if (!frameName.startsWith("event") && requestedTier < 2) return null;
    }

    const tierOrder = strictOfficial
        ? [requestedTier]
        : Array.from(new Set([requestedTier, 4, 3, 2, 1]));

    const sources = buildSourceChain(source, region, true);
    for (const tier of tierOrder) {
        const tierRarity = RARITY_BY_NUM[tier] ?? "highest";
        const urls = sources.map((s) => getHonorCustomFrameUrl(frameName, tierRarity, slot === "sub", s));
        const img = await loadFirstCorsImage(urls);
        if (img) return { image: img, tier };
    }
    return null;
}

export async function loadBirthdayLevelIcon(
    frameName: string,
    rarity: HonorRarity,
    region: HonorRegion,
    source: AssetSourceType,
    strictOfficial: boolean,
): Promise<HTMLImageElement | null> {
    const requestedTier = rarity === "low" ? 1 : rarity === "middle" ? 2 : rarity === "high" ? 3 : 4;
    const tierOrder = strictOfficial
        ? [requestedTier]
        : Array.from(new Set([requestedTier, 4, 3, 2, 1]));
    const sources = buildSourceChain(source, region, true);
    for (const tier of tierOrder) {
        const tierRarity = RARITY_BY_NUM[tier] ?? "highest";
        const img = await loadFirstCorsImage(
            sources.map((s) => getHonorBirthdayLevelIconUrl(frameName, tierRarity, s)),
        );
        if (img) return img;
    }
    return null;
}

function suffixToRarity(suffix: "01" | "02" | "03" | "04"): HonorRarity {
    switch (suffix) {
        case "01":
            return "low";
        case "02":
            return "middle";
        case "03":
            return "high";
        case "04":
        default:
            return "highest";
    }
}

export async function loadOfficialWordAsset(
    assetName: string,
    kind: OfficialWordKind,
    rarity: HonorRarity,
    tierOverride: "01" | "02" | "03" | "04" | null,
    region: HonorRegion,
    source: AssetSourceType,
): Promise<HTMLImageElement | null> {
    const resolved = resolveOfficialWordStemAndSuffix(assetName, kind, rarity, tierOverride);
    const targetRarity = suffixToRarity(resolved.suffix);

    if (resolved.kind === "single") {
        const sources = buildSourceChain(source, "jp", false);
        const urls = sources.flatMap((s) => {
            const webp = getHonorWordUrl(resolved.stem, targetRarity, s);
            return [webp, getLosslessImageUrl(webp)];
        });
        return loadFirstCorsImage(urls);
    }

    const sources = buildSourceChain(source, region, true);
    const fallbackRarities: HonorRarity[] = Array.from(
        new Set<HonorRarity>([targetRarity, "low"]),
    );
    const urls: string[] = [];
    for (const r of fallbackRarities) {
        for (const s of sources) {
            urls.push(getBondsHonorWordUrl(resolved.stem, r, s));
        }
    }
    return loadFirstCorsImage(urls);
}

export function getSpecialFramePreviewUrl(
    frameName: string,
    rarity: HonorRarity,
    region: HonorRegion,
    source: AssetSourceType,
): string {
    const primary = replaceAssetSourceRegion(source, region);
    return getHonorCustomFrameUrl(frameName, rarity, false, primary);
}

export function getOfficialWordPreviewUrl(
    assetName: string,
    kind: OfficialWordKind,
    rarity: HonorRarity,
    region: HonorRegion,
    source: AssetSourceType,
): string {
    const resolved = resolveOfficialWordStemAndSuffix(assetName, kind, rarity, null);
    const targetRarity = suffixToRarity(resolved.suffix);
    if (resolved.kind === "single") {
        return getHonorWordUrl(resolved.stem, targetRarity, replaceAssetSourceRegion(source, "jp"));
    }
    return getBondsHonorWordUrl(resolved.stem, targetRarity, replaceAssetSourceRegion(source, region));
}
