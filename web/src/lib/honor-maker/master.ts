import { fetchMasterDataForServer } from "@/lib/fetch";
import { loadCharacterHonorStyles } from "@/lib/character-honor-styles";
import type {
    IBondsHonor,
    IBondsHonorWord,
    IGameCharaUnit,
    IHonorBackground,
    IHonorGroup,
    IHonorInfo,
    IHonorWord,
} from "@/types/honor";
import {
    CHARACTER_UNIT_DEFAULT_UNITS,
    HONOR_FCAP_MISSION_IDS,
    UNIT_META,
    characterUnitToBaseId,
    characterUnitToUnit,
    getCharacterColor,
    getSingleWordStrokeColor,
} from "./constants";
import type {
    BondsWordEntry,
    HonorMakerCharacterUnit,
    HonorRarity,
    HonorRegion,
    OfficialCatalogItem,
    OfficialCategory,
    SingleHonorBackgroundEntry,
    SingleHonorWordEntry,
    SpecialFrameEntry,
} from "./types";

export interface HonorMakerRegionMaster {
    region: HonorRegion;
    honors: IHonorInfo[];
    honorById: Map<number, IHonorInfo>;
    honorGroups: IHonorGroup[];
    honorGroupById: Map<number, IHonorGroup>;
    bondsHonors: IBondsHonor[];
    bondsHonorById: Map<number, IBondsHonor>;
    bondsHonorWords: IBondsHonorWord[];
    bondsWordsByGroup: Map<number, BondsWordEntry[]>;
    allBondsWords: BondsWordEntry[];
    gameCharacterUnits: IGameCharaUnit[];
    unitById: Map<number, IGameCharaUnit>;
    specialFrames: SpecialFrameEntry[];
    catalogItems: OfficialCatalogItem[];
}

export interface HonorMakerJpStyleMaster {
    singleWords: SingleHonorWordEntry[];
    singleWordsByChar: Map<number, SingleHonorWordEntry[]>;
    singleWordById: Map<number, SingleHonorWordEntry>;
    singleBackgrounds: SingleHonorBackgroundEntry[];
    singleBackgroundsByChar: Map<number, SingleHonorBackgroundEntry[]>;
    singleBackgroundById: Map<number, SingleHonorBackgroundEntry>;
}

const regionMasterCache = new Map<HonorRegion, Promise<HonorMakerRegionMaster>>();
let jpStyleCache: Promise<HonorMakerJpStyleMaster> | null = null;

const BIRTHDAY_TITLE_RE = /^HAPPY\s+(BIRTHDAY|ANNIVERSARY)/i;

function normalizeRarity(raw?: string): HonorRarity {
    if (raw === "low" || raw === "middle" || raw === "high" || raw === "highest") return raw;
    return "low";
}

function classifyNormalHonor(honor: IHonorInfo, group?: IHonorGroup): Exclude<OfficialCategory, "all"> {
    const gtype = group?.honorType ?? "";
    const frameName = group?.frameName ?? "";
    const assetName = honor.assetbundleName ?? honor.levels?.[0]?.assetbundleName ?? "";
    const title = honor.name ?? "";

    if (gtype === "rank_match") return "rank_match";
    if (gtype === "birthday" || BIRTHDAY_TITLE_RE.test(title) || frameName.startsWith("honor_frame_birthday")) {
        return "birthday";
    }
    if (
        gtype === "world_link"
        || frameName.includes("wl_")
        || assetName.includes("wl_")
        || (gtype === "event" && frameName.startsWith("event_"))
    ) {
        return "wl";
    }
    if (gtype === "character") return "character";
    if (gtype === "event" || gtype === "limitevent" || gtype === "limitevent_v2" || gtype === "sekai_echo") {
        return "event";
    }
    return "achievement";
}

function classifySpecialFrame(frameName: string, gtype: string): SpecialFrameEntry["category"] {
    if (frameName.startsWith("honor_frame_birthday") || gtype === "birthday") return "birthday";
    if (frameName.includes("wl_") || (gtype === "event" && frameName.startsWith("event_"))) return "wl";
    if (frameName.startsWith("event") || gtype === "event") return "event";
    return "other";
}

export async function loadJpStyleMaster(): Promise<HonorMakerJpStyleMaster> {
    if (jpStyleCache) return jpStyleCache;
    jpStyleCache = (async () => {
        const tables = await loadCharacterHonorStyles("jp");
        const wordsRaw: readonly IHonorWord[] = tables.words;
        const bgsRaw: readonly IHonorBackground[] = tables.backgrounds;

        const singleWords: SingleHonorWordEntry[] = [];
        const singleWordsByChar = new Map<number, SingleHonorWordEntry[]>();
        const singleWordById = new Map<number, SingleHonorWordEntry>();

        for (const w of wordsRaw) {
            const match = /^honor_word_(\d{2})_(\d{2})/.exec(w.assetbundleName);
            const charId = match ? Number(match[1]) : w.honorGroupId;
            const entry: SingleHonorWordEntry = {
                id: w.id,
                groupId: w.honorGroupId,
                characterId: charId,
                seq: w.seq,
                name: w.name,
                description: w.description,
                assetbundleName: w.assetbundleName,
                isOshi: w.seq >= 2 || (match ? Number(match[2]) >= 2 : false),
            };
            singleWords.push(entry);
            singleWordById.set(entry.id, entry);
            const list = singleWordsByChar.get(charId) ?? [];
            list.push(entry);
            singleWordsByChar.set(charId, list);
        }

        const singleBackgrounds: SingleHonorBackgroundEntry[] = [];
        const singleBackgroundsByChar = new Map<number, SingleHonorBackgroundEntry[]>();
        const singleBackgroundById = new Map<number, SingleHonorBackgroundEntry>();

        for (const b of bgsRaw) {
            const match = /^honor_bg_style_(\d{2})_(\d{2})/.exec(b.assetbundleName);
            const styleIdx: 1 | 2 = match && Number(match[1]) === 2 ? 2 : b.seq >= 2 ? 2 : 1;
            const charId = match ? Number(match[2]) : b.honorGroupId;
            const entry: SingleHonorBackgroundEntry = {
                id: b.id,
                groupId: b.honorGroupId,
                characterId: charId,
                seq: b.seq,
                name: b.name,
                assetbundleName: b.assetbundleName,
                styleIndex: styleIdx,
            };
            singleBackgrounds.push(entry);
            singleBackgroundById.set(entry.id, entry);
            const list = singleBackgroundsByChar.get(charId) ?? [];
            list.push(entry);
            singleBackgroundsByChar.set(charId, list);
        }

        for (const list of singleWordsByChar.values()) list.sort((a, b) => a.seq - b.seq);
        for (const list of singleBackgroundsByChar.values()) list.sort((a, b) => a.seq - b.seq);

        return {
            singleWords,
            singleWordsByChar,
            singleWordById,
            singleBackgrounds,
            singleBackgroundsByChar,
            singleBackgroundById,
        };
    })().catch((err) => {
        jpStyleCache = null;
        throw err;
    });
    return jpStyleCache;
}

export async function loadRegionHonorMaster(region: HonorRegion): Promise<HonorMakerRegionMaster> {
    const cached = regionMasterCache.get(region);
    if (cached) return cached;

    const promise = (async () => {
        const [honors, honorGroups, bondsHonors, bondsHonorWords, gameCharacterUnits] = await Promise.all([
            fetchMasterDataForServer<IHonorInfo[]>(region, "honors.json").catch(() => []),
            fetchMasterDataForServer<IHonorGroup[]>(region, "honorGroups.json").catch(() => []),
            fetchMasterDataForServer<IBondsHonor[]>(region, "bondsHonors.json").catch(() => []),
            fetchMasterDataForServer<IBondsHonorWord[]>(region, "bondsHonorWords.json").catch(() => []),
            fetchMasterDataForServer<IGameCharaUnit[]>(region, "gameCharacterUnits.json").catch(() => []),
        ]);

        const honorById = new Map<number, IHonorInfo>();
        for (const h of honors) honorById.set(h.id, h);

        const honorGroupById = new Map<number, IHonorGroup>();
        for (const g of honorGroups) honorGroupById.set(g.id, g);

        const bondsHonorById = new Map<number, IBondsHonor>();
        for (const bh of bondsHonors) bondsHonorById.set(bh.id, bh);

        const unitById = new Map<number, IGameCharaUnit>();
        for (const u of gameCharacterUnits) unitById.set(u.id, u);

        const bondsWordsByGroup = new Map<number, BondsWordEntry[]>();
        const allBondsWords: BondsWordEntry[] = [];
        for (const w of bondsHonorWords) {
            const pairCode = w.bondsGroupId - 10000;
            const cid1 = Math.floor(pairCode / 100);
            const cid2 = pairCode % 100;
            const entry: BondsWordEntry = {
                id: w.id,
                bondsGroupId: w.bondsGroupId,
                cid1,
                cid2,
                seq: w.seq,
                name: w.name,
                description: w.description ?? "",
                assetbundleName: w.assetbundleName,
                region,
            };
            allBondsWords.push(entry);
            const list = bondsWordsByGroup.get(w.bondsGroupId) ?? [];
            list.push(entry);
            bondsWordsByGroup.set(w.bondsGroupId, list);
        }
        for (const list of bondsWordsByGroup.values()) list.sort((a, b) => a.seq - b.seq);

        // Special frames index
        const frameMap = new Map<string, SpecialFrameEntry>();
        for (const g of honorGroups) {
            if (!g.frameName) continue;
            if (!frameMap.has(g.frameName)) {
                frameMap.set(g.frameName, {
                    frameName: g.frameName,
                    category: classifySpecialFrame(g.frameName, g.honorType),
                    sampleTitle: g.name,
                    groupId: g.id,
                    rarityTiers: [4, 3, 2],
                    region,
                });
            }
        }
        const specialFrames = Array.from(frameMap.values()).sort((a, b) => b.groupId - a.groupId);

        // Unified official catalog
        const catalogItems: OfficialCatalogItem[] = [];
        for (const h of honors) {
            const group = honorGroupById.get(h.groupId);
            const category = classifyNormalHonor(h, group);
            const rarity = normalizeRarity(h.honorRarity ?? h.levels?.[h.levels.length - 1]?.honorRarity);
            const levels = h.levels ?? [];
            const maxLevel = levels.length > 0 ? Math.max(...levels.map((l) => l.level)) : 1;
            const isChar = group?.honorType === "character" && h.groupId >= 1 && h.groupId <= 26;
            const characterIds: number[] = [];
            if (isChar) {
                characterIds.push(h.groupId);
            } else if (group?.honorType === "birthday" && h.groupId >= 1 && h.groupId <= 26) {
                characterIds.push(h.groupId);
            }

            catalogItems.push({
                profileHonorType: "normal",
                honorId: h.id,
                region,
                name: h.name,
                groupName: group?.name ?? "",
                groupId: h.groupId,
                honorType: group?.honorType ?? "normal",
                category,
                rarity,
                maxLevel,
                defaultLevel: isChar && rarity === "highest" && maxLevel >= 11 ? 11 : maxLevel,
                hasSpecialFrame: Boolean(group?.frameName),
                frameName: group?.frameName ?? null,
                isMedalDisplayed: Boolean(group?.isMedalDisplayed),
                isFcap: Boolean(HONOR_FCAP_MISSION_IDS[h.id]),
                characterIds,
                supportsCharacterStyle: isChar && rarity === "highest",
            });
        }

        for (const bh of bondsHonors) {
            const c1 = characterUnitToBaseId(bh.gameCharacterUnitId1);
            const c2 = characterUnitToBaseId(bh.gameCharacterUnitId2);
            const rarity = normalizeRarity(bh.honorRarity);
            const levels = bh.levels ?? [];
            const maxLevel = levels.length > 0 ? Math.max(...levels.map((l) => l.level)) : 10;
            catalogItems.push({
                profileHonorType: "bonds",
                honorId: bh.id,
                region,
                name: bh.name,
                groupName: "",
                groupId: bh.bondsGroupId,
                honorType: "bonds",
                category: "bonds",
                rarity,
                maxLevel,
                defaultLevel: Math.min(maxLevel, 5),
                hasSpecialFrame: false,
                frameName: null,
                isMedalDisplayed: false,
                isFcap: false,
                characterIds: [c1, c2],
                bondsGroupId: bh.bondsGroupId,
                unitId1: bh.gameCharacterUnitId1,
                unitId2: bh.gameCharacterUnitId2,
                supportsCharacterStyle: false,
            });
        }

        // Default descending order by ID within category
        catalogItems.sort((a, b) => b.honorId - a.honorId);

        // Do not poison the region cache if every core masterdata table failed to load.
        if (honors.length === 0 && bondsHonors.length === 0) {
            regionMasterCache.delete(region);
        }

        return {
            region,
            honors,
            honorById,
            honorGroups,
            honorGroupById,
            bondsHonors,
            bondsHonorById,
            bondsHonorWords,
            bondsWordsByGroup,
            allBondsWords,
            gameCharacterUnits,
            unitById,
            specialFrames,
            catalogItems,
        };
    })().catch((err) => {
        regionMasterCache.delete(region);
        throw err;
    });

    regionMasterCache.set(region, promise);
    return promise;
}

export function buildCharacterUnitOptions(
    getCharFullName: (cid: number) => string,
    getCharShortName: (cid: number) => string,
): HonorMakerCharacterUnit[] {
    const out: HonorMakerCharacterUnit[] = [];
    for (let id = 1; id <= 56; id++) {
        const cid = characterUnitToBaseId(id);
        const unit = characterUnitToUnit(id);
        const unitMeta = UNIT_META[unit] ?? UNIT_META.piapro;
        const isUnitVs = id >= 27;
        const baseName = getCharFullName(cid);
        const shortBase = getCharShortName(cid);
        out.push({
            id,
            characterId: cid,
            unit,
            unitShort: unitMeta.short,
            color: getCharacterColor(cid),
            singleStrokeColor: getSingleWordStrokeColor(cid),
            isUnitVs,
            displayName: isUnitVs ? `${baseName} (${unitMeta.short})` : baseName,
            shortName: isUnitVs ? `${shortBase} (${unitMeta.short})` : shortBase,
        });
    }
    return out;
}

export function getBondsGroupIdForPair(cid1: number, cid2: number): number {
    const lo = Math.min(cid1, cid2);
    const hi = Math.max(cid1, cid2);
    return 10000 + lo * 100 + hi;
}

export function resolveOfficialBondsUnitIds(
    unitId1: number,
    unitId2: number,
    viewType: "normal" | "reverse" | "unit_virtual_singer" | "unit_virtual_singer_reverse",
): { leftUnitId: number; rightUnitId: number; leftBgCid: number; rightBgCid: number } {
    let u1 = unitId1;
    let u2 = unitId2;
    const c1 = characterUnitToBaseId(u1);
    const c2 = characterUnitToBaseId(u2);

    if (viewType === "unit_virtual_singer" || viewType === "unit_virtual_singer_reverse") {
        if (c1 >= 21 && c2 <= 20) {
            const targetUnit = characterUnitToUnit(u2);
            const idx = CHARACTER_UNIT_DEFAULT_UNITS.indexOf(targetUnit);
            if (idx >= 0) u1 = 27 + (c1 - 21) * 5 + idx;
        } else if (c2 >= 21 && c1 <= 20) {
            const targetUnit = characterUnitToUnit(u1);
            const idx = CHARACTER_UNIT_DEFAULT_UNITS.indexOf(targetUnit);
            if (idx >= 0) u2 = 27 + (c2 - 21) * 5 + idx;
        }
    }

    const reversed = viewType === "reverse" || viewType === "unit_virtual_singer_reverse";
    if (reversed) {
        return {
            leftUnitId: u2,
            rightUnitId: u1,
            leftBgCid: c2,
            rightBgCid: c1,
        };
    }
    return {
        leftUnitId: u1,
        rightUnitId: u2,
        leftBgCid: c1,
        rightBgCid: c2,
    };
}
