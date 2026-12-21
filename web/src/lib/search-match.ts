/**
 * Text matching shared by the search palette and list pages: what a visitor types should find
 * the item however its name is written (width, case, kana, spaces, punctuation).
 */

const KATAKANA = /[\u30a1-\u30f6]/g;
const IGNORED = /[\s\p{P}\p{S}]/gu;

/** "ミク ！" and "みく", "Ｔｅｌｌ Your World" and "tellyourworld" fold to the same text. */
export function foldSearchText(text: string): string {
    const lower = text.normalize("NFKC").toLowerCase();
    const folded = lower.replace(IGNORED, "").replace(KATAKANA, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60));
    return folded || lower.trim();
}

const foldedTexts = new Map<string, string>();

/** Whether `text` contains what the visitor typed; for filtering a list on every keystroke. */
export function textMatches(text: string | null | undefined, query: string): boolean {
    if (!text) return false;
    let folded = foldedTexts.get(text);
    if (folded === undefined) {
        folded = foldSearchText(text);
        if (foldedTexts.size > 50_000) foldedTexts.clear();
        foldedTexts.set(text, folded);
    }
    return folded.includes(foldedTexts.get(query) ?? foldSearchText(query));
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
        // "Miku Hatsune" as well as "Hatsune Miku"
        const romaji = CHARACTER_SEARCH_NAMES[id][2].split(" ").reverse().join(" ");
        return [id, [...new Set([...names, romaji].map(foldSearchText))]];
    }));
}

export function scoreNames(names: readonly string[] | undefined, foldedQuery: string): number | null {
    let best: number | null = null;
    for (const name of names ?? []) {
        const score = scoreFolded(name, foldedQuery);
        if (score !== null && (best === null || score < best)) best = score;
    }
    return best;
}
