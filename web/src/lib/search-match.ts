/**
 * Text matching shared by the search palette and list pages: what a visitor types should find
 * the item however its name is written (width, case, kana, spaces, punctuation, simplified,
 * traditional or Japanese characters) and by the names players use for it.
 */

import { HAN_VARIANTS } from "./han-variants";

const KATAKANA = /[\u30a1-\u30f6]/g;
const IGNORED = /[\s\p{P}\p{S}]/gu;
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/g;

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

/** "ミク ！" and "みく", "Ｔｅｌｌ Your World" and "tellyourworld", "桜" and "樱" fold to the same text. */
export function foldSearchText(text: string): string {
    const lower = normalize(text);
    const folded = lower
        .replace(IGNORED, "")
        .replace(KATAKANA, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60))
        .replace(HAN, (char) => HAN_VARIANTS.get(char) ?? char);
    return folded || lower.trim();
}

/** The game's own unit keys, as in cards, events and card filters. */
export type SearchUnit = "light_sound" | "idol" | "street" | "theme_park" | "school_refusal" | "piapro";

/** What players call each unit. The first ones are also looked for in names; `short` ones only stand for the unit. */
const UNIT_TERMS: Record<SearchUnit, { names: readonly string[]; short: readonly string[] }> = {
    light_sound: { names: ["Leo/need", "レオニ"], short: ["ln", "l/n", "leo"] },
    idol: { names: ["MORE MORE JUMP", "モモジャン"], short: ["mmj"] },
    street: { names: ["Vivid BAD SQUAD", "ビビバス"], short: ["vbs"] },
    theme_park: { names: ["Wonderlands×Showtime", "ワンダーランズ×ショウタイム", "ワンダショ"], short: ["ws", "wxs", "wds"] },
    school_refusal: { names: ["25時、ナイトコードで。", "25时，Nightcord见。", "25点，Nightcord见。", "Nightcord", "ニーゴ"], short: ["25时", "25点", "25ji", "n25", "niigo"] },
    piapro: { names: ["バーチャル・シンガー", "虚拟歌手", "VIRTUAL SINGER", "バチャシン"], short: ["vs", "v家", "vocaloid"] },
};

/** Names of the same thing: any of them finds all of them. `kind` is the group of the site's index they ask for, if any. */
const COMMON_TERMS: ReadonlyArray<{ names: readonly string[]; kind?: string }> = [
    { names: ["卡池", "扭蛋", "招募", "转蛋", "ガチャ", "gacha"], kind: "gacha" },
    { names: ["生日", "バースデー", "誕生日", "birthday", "생일"], kind: "cards" },
    { names: ["周年", "アニバーサリー", "anniversary"] },
    { names: ["演唱会", "ライブ", "virtual live"], kind: "live" },
    { names: ["限定", "リミテッド", "limited"] },
    { names: ["联动", "コラボ", "collaboration"] },
    { names: ["复刻", "復刻", "rerun"] },
    { names: ["世界连结", "连接世界", "ワールドリンク", "world link", "world_bloom"], kind: "events" },
    { names: ["cfes", "缤纷庆典", "多彩庆典", "カラフルフェスティバル", "カラフェス", "colorful festival"], kind: "gacha" },
    { names: ["bfes", "绚烂庆典", "绚烂节日", "ブルームフェスティバル", "ブルフェス", "bloom festival"], kind: "gacha" },
];

const unitByTerm = new Map<string, SearchUnit>();
const synonymsByTerm = new Map<string, string[]>();
const kindByTerm = new Map<string, string>();
for (const [unit, { names, short }] of Object.entries(UNIT_TERMS) as [SearchUnit, (typeof UNIT_TERMS)[SearchUnit]][]) {
    const needles = names.map(foldSearchText);
    for (const term of [...needles, ...short.map(foldSearchText)]) {
        unitByTerm.set(term, unit);
        synonymsByTerm.set(term, needles);
    }
}
for (const { names, kind } of COMMON_TERMS) {
    const needles = names.map(foldSearchText);
    for (const term of needles) {
        synonymsByTerm.set(term, needles);
        if (kind) kindByTerm.set(term, kind);
    }
}

/** The unit a visitor means by "25时", "mmj" or "レオニ"; null for anything else. */
export function unitOfQuery(query: string): SearchUnit | null {
    return unitByTerm.get(foldSearchText(query)) ?? null;
}

/** The group of the site's index that a common word such as "卡池" or "生日" asks for; null when it names no group. */
export function kindOfQuery(query: string): string | null {
    return kindByTerm.get(foldSearchText(query)) ?? null;
}

/** One thing to look for, prepared once however many names it is held against. */
interface SearchTerm {
    folded: string;
    synonyms: readonly string[];
    /**
     * A number stands for itself ("39" is not in "1396"), and two or three letters for the start of a
     * word ("ws" is not in "news"): both are checked on the text as written.
     */
    asWritten: RegExp | null;
}

const terms = new Map<string, SearchTerm>();

function prepareTerm(query: string): SearchTerm {
    let term = terms.get(query);
    if (!term) {
        const folded = foldSearchText(query);
        term = {
            folded,
            synonyms: (synonymsByTerm.get(folded) ?? []).filter((synonym) => synonym !== folded),
            asWritten: /^\d+$/.test(folded) ? new RegExp(`(?:^|\\D)${folded}(?:\\D|$)`)
                : /^[a-z]{1,3}$/.test(folded) ? new RegExp(`(?:^|[^a-z])${folded}`)
                    : null,
        };
        if (terms.size > 500) terms.clear();
        terms.set(query, term);
    }
    return term;
}

const foldedTexts = new Map<string, string>();

function foldCached(text: string): string {
    let folded = foldedTexts.get(text);
    if (folded === undefined) {
        folded = foldSearchText(text);
        if (foldedTexts.size > 50_000) foldedTexts.clear();
        foldedTexts.set(text, folded);
    }
    return folded;
}

/** Whether `text` contains what the visitor typed, taken as one phrase; for filtering a list on every keystroke. */
export function textMatches(text: string | null | undefined, query: string): boolean {
    return scoreText(text, query) !== null;
}

/** 0 the whole text, 1 its start, 2 somewhere in it, null not at all. Another name for the same thing counts as 2. */
export function scoreText(text: string | null | undefined, query: string): number | null {
    if (!text) return null;
    const term = prepareTerm(query);
    const folded = foldCached(text);
    const score = scoreFolded(folded, term.folded);
    if (score === 0) return 0;
    if (score !== null && (!term.asWritten || term.asWritten.test(normalize(text)))) return score;
    return term.synonyms.some((synonym) => folded.includes(synonym)) ? 2 : null;
}

/** "1515" and "#1515" name an item by its number; "25时" does not. */
export function idMatches(id: number, query: string): boolean {
    const digits = /^#?(\d+)$/.exec(query.normalize("NFKC").trim());
    return digits !== null && Number(digits[1]) === id;
}

export function searchWords(query: string): string[] {
    return query.trim().split(/\s+/).filter(Boolean);
}

/**
 * Whether an item answers a search box: its number, one of its texts holding the phrase, or every word found
 * somewhere on it ("瑞希 生日"). `also` adds what is not a text, such as the character of a card.
 */
export function matchesSearch(
    query: string,
    texts: ReadonlyArray<string | null | undefined>,
    { id, also }: { id?: number; also?: (word: string) => boolean } = {},
): boolean {
    const phrase = query.trim();
    if (!phrase) return true;
    const holds = (word: string) =>
        (id !== undefined && idMatches(id, word)) || texts.some((text) => textMatches(text, word)) || Boolean(also?.(word));
    if (holds(phrase)) return true;
    const words = searchWords(phrase);
    return words.length > 1 && words.every(holds);
}

/** When the search is just a number, the item of that number goes first, whatever the order of the list. */
export function liftSearchedId<T extends { id: number }>(items: T[], query: string): T[] {
    const index = items.findIndex((item) => idMatches(item.id, query));
    return index > 0 ? [items[index], ...items.slice(0, index), ...items.slice(index + 1)] : items;
}

/** The tags songs carry for the unit that sings them. */
const UNIT_BY_MUSIC_TAG: Record<string, SearchUnit> = {
    light_music_club: "light_sound", idol: "idol", street: "street", theme_park: "theme_park", school_refusal: "school_refusal", vocaloid: "piapro",
};

/** Whether a song tagged for a unit answers "mmj" or "25时". */
export function musicTagMatches(tag: string, query: string): boolean {
    const unit = UNIT_BY_MUSIC_TAG[tag];
    return unit !== undefined && unit === unitOfQuery(query);
}

/** An event goes by its number, its name, its unit, and "World Link" when it is one. */
export function matchesEventSearch(query: string, event: { id: number; name: string; eventType: string; unit?: string }, translatedName?: string | null): boolean {
    return matchesSearch(query, [event.name, translatedName, event.eventType === "world_bloom" ? "World Link" : null], {
        id: event.id,
        also: (word) => event.unit !== undefined && event.unit === unitOfQuery(word),
    });
}

/** 0 the whole text, 1 its start, 2 somewhere in it, null not at all. Both sides already folded. */
export function scoreFolded(text: string, query: string): number | null {
    if (text === query) return 0;
    if (text.startsWith(query)) return 1;
    return text.includes(query) ? 2 : null;
}

/** [Japanese, kana, romaji family name first] of the 26 characters, searchable in every UI language. */
const CHARACTER_SEARCH_NAMES: Record<number, readonly string[]> = {
    1: ["星乃一歌", "ほしのいちか", "Hoshino Ichika"],
    2: ["天馬咲希", "てんまさき", "Tenma Saki"],
    3: ["望月穂波", "もちづきほなみ", "Mochizuki Honami"],
    4: ["日野森志歩", "ひのもりしほ", "Hinomori Shiho"],
    5: ["花里みのり", "はなさとみのり", "Hanasato Minori"],
    6: ["桐谷遥", "きりたにはるか", "Kiritani Haruka"],
    7: ["桃井愛莉", "ももいあいり", "Momoi Airi"],
    8: ["日野森雫", "ひのもりしずく", "Hinomori Shizuku"],
    9: ["小豆沢こはね", "あずさわこはね", "Azusawa Kohane"],
    10: ["白石杏", "しらいしあん", "Shiraishi An"],
    11: ["東雲彰人", "しののめあきと", "Shinonome Akito"],
    12: ["青柳冬弥", "あおやぎとうや", "Aoyagi Toya"],
    13: ["天馬司", "てんまつかさ", "Tenma Tsukasa"],
    14: ["鳳えむ", "おおとりえむ", "Otori Emu"],
    15: ["草薙寧々", "くさなぎねね", "Kusanagi Nene"],
    16: ["神代類", "かみしろるい", "Kamishiro Rui"],
    17: ["宵崎奏", "よいさきかなで", "Yoisaki Kanade"],
    18: ["朝比奈まふゆ", "あさひなまふゆ", "Asahina Mafuyu"],
    19: ["東雲絵名", "しののめえな", "Shinonome Ena"],
    20: ["暁山瑞希", "あきやまみずき", "Akiyama Mizuki"],
    21: ["初音ミク", "はつねみく", "Hatsune Miku"],
    22: ["鏡音リン", "かがみねりん", "Kagamine Rin"],
    23: ["鏡音レン", "かがみねれん", "Kagamine Len"],
    24: ["巡音ルカ", "めぐりねるか", "Megurine Luka"],
    25: ["MEIKO", "めいこ", "Meiko"],
    26: ["KAITO", "かいと", "Kaito"],
};

export const SEARCHABLE_CHARACTER_IDS = Object.keys(CHARACTER_SEARCH_NAMES).map(Number);

/** Folded names of each character: the UI language's own (`localName`) plus the shared ones. */
export function buildCharacterSearchNames(localName: (id: number) => string[]): Map<number, string[]> {
    return new Map(SEARCHABLE_CHARACTER_IDS.map((id) => {
        const names = [...localName(id), ...CHARACTER_SEARCH_NAMES[id]];
        // "Miku Hatsune" and "Miku" as well as "Hatsune Miku"
        const romaji = CHARACTER_SEARCH_NAMES[id][2].split(" ");
        return [id, [...new Set([...names, ...romaji, [...romaji].reverse().join(" ")].map(foldSearchText))]];
    }));
}

export function scoreNames(names: readonly string[] | undefined, foldedQuery: string): number | null {
    let best: number | null = null;
    // "an" is Shiraishi An, not Hanasato: both orders of a name are listed, so its parts are all starts.
    const startsOnly = /^[a-z]{1,3}$/.test(foldedQuery);
    for (const name of names ?? []) {
        const score = scoreFolded(name, foldedQuery);
        if (score !== null && !(startsOnly && score === 2) && (best === null || score < best)) best = score;
    }
    return best;
}
