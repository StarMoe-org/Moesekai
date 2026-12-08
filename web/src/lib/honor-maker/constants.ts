import type { HonorRarity, HonorRegion, OfficialWordKind, SlotKind } from "./types";

export const HONOR_CANVAS_SIZE: Record<SlotKind, { width: number; height: number }> = {
    main: { width: 380, height: 80 },
    sub: { width: 180, height: 80 },
};

export const RARITY_INDEX: Record<HonorRarity, 1 | 2 | 3 | 4> = {
    low: 1,
    middle: 2,
    high: 3,
    highest: 4,
};

export const SINGLE_WORD_RARITY_SUFFIX: Record<HonorRarity, "01" | "02" | "03" | "04"> = {
    low: "01",
    middle: "02",
    high: "03",
    highest: "04",
};

export const BONDS_WORD_RARITY_SUFFIX: Record<HonorRarity, "01" | "02" | "03"> = {
    low: "01",
    middle: "02",
    high: "03",
    highest: "03",
};

/** Exact regexes so single-character `_02` (oshi) is never stripped as a rarity suffix. */
export const SINGLE_WORD_FULL_RE = /^honor_word_\d{2}_\d{2}_0[1-4]$/;
export const BONDS_WORD_FULL_RE = /^honorname_\d{4}_(?:\d{2}|default_\d{4})_0[1-3]$/;

/** Unity UIPartsHonorMedal prefab metrics (JP 7.1.1). */
export const HONOR_MEDAL_BOX: Record<SlotKind, { x: number; y: number; width: number; height: number }> = {
    main: { x: 0, y: 0, width: 64, height: 72 },
    sub: { x: 0, y: 0, width: 52, height: 58 },
};

export const HONOR_FCAP_MISSION_IDS: Record<number, { difficulty: string; kind: "fc" | "ap" }> = {
    3009: { difficulty: "easy", kind: "fc" },
    3010: { difficulty: "normal", kind: "fc" },
    3011: { difficulty: "hard", kind: "fc" },
    3012: { difficulty: "expert", kind: "fc" },
    3013: { difficulty: "master", kind: "fc" },
    3014: { difficulty: "master", kind: "ap" },
    4700: { difficulty: "append", kind: "fc" },
    4701: { difficulty: "append", kind: "ap" },
};

export const DEFAULT_FCAP_SCROLL_ASSET = "honor_3013_100";

export interface UnitMetaEntry {
    id: string;
    short: string;
    name: string;
    color: string;
}

export const UNIT_ORDER = [
    "light_sound",
    "idol",
    "street",
    "theme_park",
    "school_refusal",
    "piapro",
] as const;

export const UNIT_META: Record<string, UnitMetaEntry> = {
    piapro: { id: "piapro", short: "VS", name: "VIRTUAL SINGER", color: "#33CCBB" },
    light_sound: { id: "light_sound", short: "L/n", name: "Leo/need", color: "#4455DD" },
    idol: { id: "idol", short: "MMJ", name: "MORE MORE JUMP!", color: "#88DD44" },
    street: { id: "street", short: "VBS", name: "Vivid BAD SQUAD", color: "#EE1166" },
    theme_park: { id: "theme_park", short: "WxS", name: "Wonderlands\u00d7Showtime", color: "#FF9900" },
    school_refusal: { id: "school_refusal", short: "25h", name: "25-ji, Nightcord de.", color: "#884499" },
};

/** 26 character theme colors. */
export const HONOR_CHAR_COLORS: Record<number, string> = {
    1: "#33AAEE",
    2: "#FFDD44",
    3: "#EE6666",
    4: "#BBDD22",
    5: "#FFCCAA",
    6: "#99CCFF",
    7: "#FFAACC",
    8: "#99EEDD",
    9: "#FF6699",
    10: "#00BBDD",
    11: "#FF7722",
    12: "#0077DD",
    13: "#FFBB00",
    14: "#FF66BB",
    15: "#33DD99",
    16: "#BB88EE",
    17: "#BB6688",
    18: "#8888CC",
    19: "#CCAA88",
    20: "#DDAACC",
    21: "#33CCBB",
    22: "#FFCC11",
    23: "#FFEE11",
    24: "#FFBBCC",
    25: "#DD4444",
    26: "#3366CC",
};

/**
 * Per-character dark outline colors sampled from JP 7.1.1 official single-character honor_word assets.
 */
export const SINGLE_HONOR_WORD_STROKE_COLORS: Record<number, string> = {
    1: "#006DB6",
    2: "#CC9900",
    3: "#C73838",
    4: "#88AA00",
    5: "#FF8833",
    6: "#43A1FF",
    7: "#FF5EA1",
    8: "#22BB99",
    9: "#EE1155",
    10: "#0092B6",
    11: "#DB4900",
    12: "#0055AA",
    13: "#BB8800",
    14: "#EE0088",
    15: "#00AA66",
    16: "#9249DB",
    17: "#94365E",
    18: "#5656A4",
    19: "#AA7755",
    20: "#BA74A3",
    21: "#119988",
    22: "#CC8800",
    23: "#CC9900",
    24: "#FF6B94",
    25: "#BC2828",
    26: "#1D4DAC",
};

/** Default sticker-maker character keys corresponding to base character IDs 1..26. */
export const CHARACTER_STICKER_KEYS: Record<number, string> = {
    1: "ichika",
    2: "saki",
    3: "honami",
    4: "shiho",
    5: "minori",
    6: "haruka",
    7: "airi",
    8: "shizuku",
    9: "kohane",
    10: "an",
    11: "akito",
    12: "toya",
    13: "tsukasa",
    14: "emu",
    15: "nene",
    16: "rui",
    17: "kanade",
    18: "mafuyu",
    19: "ena",
    20: "mizuki",
    21: "miku",
    22: "rin",
    23: "len",
    24: "luka",
    25: "meiko",
    26: "kaito",
};

export const STICKER_KEY_TO_CHAR_ID: Record<string, number> = Object.fromEntries(
    Object.entries(CHARACTER_STICKER_KEYS).map(([id, key]) => [key.toLowerCase(), Number(id)]),
);

/** Always uppercase romaji for Virtual Singers (21..26). */
export const VIRTUAL_SINGER_ROMAJI: Record<number, string> = {
    21: "MIKU",
    22: "RIN",
    23: "LEN",
    24: "LUKA",
    25: "MEIKO",
    26: "KAITO",
};

/** Japanese short names used when generating default single-character fan/oshi phrases. */
export const CHARACTER_JP_SHORT_NAMES: Record<number, string> = {
    1: "\u4e00\u6b4c",
    2: "\u54b2\u5e0c",
    3: "\u7a42\u6ce2",
    4: "\u5fd7\u6b69",
    5: "\u307f\u306e\u308a",
    6: "\u9065",
    7: "\u611b\u8389",
    8: "\u96eb",
    9: "\u3053\u306f\u306d",
    10: "\u674f",
    11: "\u5f70\u4eba",
    12: "\u51ac\u5f25",
    13: "\u53f8",
    14: "\u3048\u3080",
    15: "\u5be7\u3005",
    16: "\u985e",
    17: "\u594f",
    18: "\u307e\u3075\u3086",
    19: "\u7d75\u540d",
    20: "\u745e\u5e0c",
    21: "\u30df\u30af",
    22: "\u30ea\u30f3",
    23: "\u30ec\u30f3",
    24: "\u30eb\u30ab",
    25: "MEIKO",
    26: "KAITO",
};

export const CHARACTER_UNIT_DEFAULT_UNITS: readonly string[] = [
    "light_sound",
    "idol",
    "street",
    "theme_park",
    "school_refusal",
];

/** Map character unit ID (1..56) to base character ID (1..26). */
export function characterUnitToBaseId(characterUnitId: number): number {
    if (characterUnitId >= 1 && characterUnitId <= 26) return characterUnitId;
    if (characterUnitId >= 27 && characterUnitId <= 56) {
        return 21 + Math.floor((characterUnitId - 27) / 5);
    }
    return 1;
}

/** Map character unit ID (1..56) to unit slug. */
export function characterUnitToUnit(characterUnitId: number): string {
    if (characterUnitId >= 1 && characterUnitId <= 4) return "light_sound";
    if (characterUnitId >= 5 && characterUnitId <= 8) return "idol";
    if (characterUnitId >= 9 && characterUnitId <= 12) return "street";
    if (characterUnitId >= 13 && characterUnitId <= 16) return "theme_park";
    if (characterUnitId >= 17 && characterUnitId <= 20) return "school_refusal";
    if (characterUnitId >= 21 && characterUnitId <= 26) return "piapro";
    if (characterUnitId >= 27 && characterUnitId <= 56) {
        const offset = (characterUnitId - 27) % 5;
        return CHARACTER_UNIT_DEFAULT_UNITS[offset] ?? "piapro";
    }
    return "piapro";
}

/** Resolve unit-specific Virtual Singer characterUnitId (27..56) for a VS character (21..26) and unit. */
export function getUnitVirtualSingerId(baseCharacterId: number, unit: string): number {
    if (baseCharacterId < 21 || baseCharacterId > 26) return baseCharacterId;
    const unitIdx = CHARACTER_UNIT_DEFAULT_UNITS.indexOf(unit);
    if (unitIdx < 0) return baseCharacterId;
    return 27 + (baseCharacterId - 21) * 5 + unitIdx;
}

export function getCharacterColor(characterId: number): string {
    return HONOR_CHAR_COLORS[characterId] ?? "#33CCBB";
}

export function getSingleWordStrokeColor(characterId: number): string {
    return SINGLE_HONOR_WORD_STROKE_COLORS[characterId] ?? "#119988";
}

export function getDefaultBlankStampPath(characterId: number): string {
    const key = CHARACTER_STICKER_KEYS[characterId] ?? "miku";
    return `${key}/${key}1.webp`;
}

export function getSingleHonorDefaultText(characterId: number, kind: "fan" | "oshi"): string {
    const jpShort = CHARACTER_JP_SHORT_NAMES[characterId] ?? "\u30df\u30af";
    return kind === "oshi" ? `${jpShort}\u63a8\u3057` : `${jpShort}\u30d5\u30a1\u30f3`;
}

export const SUPPORTED_HONOR_REGIONS: readonly HonorRegion[] = ["jp", "cn", "tw", "en", "kr"];

/** CR180+ oshi level rank milestones (Lv 11..16). */
export const OSHI_LEVEL_CR_HINTS: Record<number, string> = {
    11: "CR180",
    12: "CR185",
    13: "CR190",
    14: "CR195",
    15: "CR200",
    16: "CR205",
};

/**
 * Pure helper for sub-slot horizontal 9-slice geometry (104x80 -> 180x80).
 * Keeps the left 52px and right 52px semicircles unscaled and tiles column 51 across the 76px center.
 */
export function computeSubMaskNineSlice(srcWidth: number, targetWidth: number): {
    leftWidth: number;
    midX: number;
    midWidth: number;
    rightSrcX: number;
    rightDstX: number;
    rightWidth: number;
    stretchColX: number;
} {
    const leftWidth = Math.floor(srcWidth / 2);
    const rightWidth = srcWidth - leftWidth;
    const midWidth = Math.max(0, targetWidth - leftWidth - rightWidth);
    return {
        leftWidth,
        midX: leftWidth,
        midWidth,
        rightSrcX: leftWidth,
        rightDstX: leftWidth + midWidth,
        rightWidth,
        stretchColX: Math.max(0, leftWidth - 1),
    };
}

/**
 * Strips only a genuine trailing rarity suffix from an official word asset stem,
 * preserving `_02` in single-character oshi identifiers like `honor_word_21_02`.
 */
export function resolveOfficialWordStemAndSuffix(
    assetName: string,
    kind: OfficialWordKind,
    rarity: HonorRarity,
    tierOverride: "01" | "02" | "03" | "04" | null,
): { kind: OfficialWordKind; stem: string; suffix: "01" | "02" | "03" | "04" } {
    const clean = assetName.trim().replace(/\.(png|webp)$/i, "");
    const effectiveKind: OfficialWordKind =
        kind === "single" || clean.startsWith("honor_word_") ? "single" : "bonds";

    if (effectiveKind === "single") {
        const stem = SINGLE_WORD_FULL_RE.test(clean) ? clean.slice(0, -3) : clean;
        const suffix = tierOverride ?? SINGLE_WORD_RARITY_SUFFIX[rarity];
        return { kind: "single", stem, suffix };
    }

    const stem = BONDS_WORD_FULL_RE.test(clean) ? clean.slice(0, -3) : clean;
    const rawSuffix = tierOverride ?? BONDS_WORD_RARITY_SUFFIX[rarity];
    const suffix = rawSuffix === "04" ? "03" : rawSuffix;
    return { kind: "bonds", stem, suffix };
}
