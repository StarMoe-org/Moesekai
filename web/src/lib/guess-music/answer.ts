/**
 * Answer normalization, suggestion search and typed-answer matching.
 *
 * Every comparison runs on normalized keys: NFKC (full-width letters and
 * digits, half-width kana), lower case, katakana folded to hiragana, and
 * whitespace, punctuation and symbols removed. "Ｔｅｌｌ　Ｙｏｕｒ　Ｗｏｒｌｄ",
 * "tell your world" and "TellYourWorld" all become "tellyourworld";
 * "テオ" and "てお" are the same answer. Latin accents and pinyin tone marks
 * are dropped and ü is written v, as pinyin keyboards do ("lǜ" is "lv").
 *
 * Songs with Chinese names are also found by their pinyin (pinyin.ts adds it
 * to the entries): the full spelling ("cuimianshu", the Chinese title of
 * Mesmerizer) everywhere, the initials ("cms") in suggestions only. Every
 * song is found by the romaji of its reading too ("mezumaraiza"; romaji.ts
 * adds the key, and the index carries how to read a typed query).
 */

import { mapInSlices } from "./slices.ts";

export type MatchKind = "title" | "localized" | "pronunciation" | "romaji" | "alias" | "pinyin" | "initials";

/** Pinyin of one of a song's Chinese names. */
export interface PinyinName {
    /** The Chinese text. */
    text: string;
    /** Which name it is. */
    source: "title" | "localized" | "alias";
    /** Full spellings without tones: ü as v, and as u when it has one. */
    spellings: readonly string[];
    /** First letters, for names written in Han characters only. */
    initials?: string;
}

export interface SongSearchEntry {
    id: number;
    /** Title as in the game's master data (Japanese for both JP and CN). */
    title: string;
    /** Kana reading from the master data. */
    pronunciation: string;
    /** Title in the UI language, when a translation exists. */
    localizedTitle?: string;
    /** Community aliases (Haruki). */
    aliases?: readonly string[];
    /** Pinyin of the Chinese names among the above (withPinyin in pinyin.ts). */
    pinyin?: readonly PinyinName[];
    /** Loose romaji of the reading (romaji.ts), matched against queries the index romanizes. */
    romaji?: string;
}

export interface IndexedKey {
    key: string;
    kind: MatchKind;
    /** The original text the key came from, for display. */
    text: string;
    /** For pinyin keys: which name was spelled. */
    source?: PinyinName["source"];
}

export interface IndexedSong {
    entry: SongSearchEntry;
    /** Normalized title: two songs with the same title key count as the same answer. */
    titleKey: string;
    keys: IndexedKey[];
}

/** Turns a normalized query into the loose romaji of romaji.ts ("" when it is not Latin letters). */
export type Romanize = (normalizedQuery: string) => string;

export interface SongIndex {
    songs: IndexedSong[];
    byId: Map<number, IndexedSong>;
    /** Present when the entries carry romaji keys. */
    romanize?: Romanize;
}

export interface SongSuggestion {
    id: number;
    kind: MatchKind;
    /** Text that matched the query (the alias itself for alias matches; the spelled name for pinyin). */
    text: string;
    /** For pinyin matches: which name was spelled. */
    source?: PinyinName["source"];
}

/** The alias a suggestion was found by, directly or by its pinyin, to show beside the title. */
export function matchedAlias(suggestion: SongSuggestion): string | null {
    return suggestion.kind === "alias" || suggestion.source === "alias" ? suggestion.text : null;
}

const KIND_ORDER: Record<MatchKind, number> = { title: 0, localized: 1, pronunciation: 2, romaji: 3, alias: 4, pinyin: 5, initials: 6 };
const STRIPPED = /[\p{P}\p{S}\p{Z}\p{Cc}\p{Cf}\s]/gu;
// Combining marks of Latin letters only: kana voicing marks (U+3099, U+309A) stay.
const LATIN_MARKS = /[\u0300-\u036f]/g;
const DIGITS_ONLY = /^\d+$/;

// normalizeAnswer is pure and the index build calls it for the same titles and
// aliases many times over (merging alias sources, pinyin, the index itself).
const NORMALIZED = new Map<string, string>();
const NORMALIZED_LIMIT = 100_000;

export function normalizeAnswer(input: string): string {
    const source = input ?? "";
    const cached = NORMALIZED.get(source);
    if (cached !== undefined) return cached;
    const folded = source
        .normalize("NFKC")
        .toLowerCase()
        .normalize("NFD")
        .replace(/u\u0308/g, "v")
        .replace(LATIN_MARKS, "")
        .normalize("NFC");
    let out = "";
    for (const char of folded) {
        const code = char.codePointAt(0) ?? 0;
        // Katakana ァ..ヶ and the iteration marks ヽヾ sit 0x60 above their hiragana.
        if ((code >= 0x30a1 && code <= 0x30f6) || code === 0x30fd || code === 0x30fe) {
            out += String.fromCodePoint(code - 0x60);
        } else {
            out += char;
        }
    }
    const normalized = out.replace(STRIPPED, "");
    if (NORMALIZED.size >= NORMALIZED_LIMIT) NORMALIZED.clear();
    NORMALIZED.set(source, normalized);
    return normalized;
}

/** Haruki aliases include music ids such as "01"; those never name a song. */
export function isNumericKey(key: string): boolean {
    return DIGITS_ONLY.test(key);
}

/** Aliases accepted as a typed answer: at least 2 characters and not purely digits. */
export function isAcceptedAliasKey(key: string): boolean {
    return [...key].length >= 2 && !isNumericKey(key);
}

export function buildSongIndex(entries: readonly SongSearchEntry[], options: { romanize?: Romanize } = {}): SongIndex {
    return assembleSongIndex(entries.map((entry) => indexSong(entry, options)), options);
}

/** buildSongIndex in time slices (see slices.ts), for pages that build it while the player waits. */
export async function buildSongIndexSliced(entries: readonly SongSearchEntry[], options: { romanize?: Romanize } = {}): Promise<SongIndex> {
    return assembleSongIndex(await mapInSlices(entries, (entry) => indexSong(entry, options)), options);
}

function assembleSongIndex(songs: IndexedSong[], options: { romanize?: Romanize }): SongIndex {
    const byId = new Map<number, IndexedSong>();
    for (const song of songs) byId.set(song.entry.id, song);
    return options.romanize ? { songs, byId, romanize: options.romanize } : { songs, byId };
}

function indexSong(entry: SongSearchEntry, options: { romanize?: Romanize }): IndexedSong {
    const keys: IndexedKey[] = [];
    const seen = new Set<string>();
    const add = (text: string | undefined, kind: MatchKind, spelled = text, source?: PinyinName["source"]) => {
        if (!text || !spelled) return;
        const key = normalizeAnswer(spelled);
        // Romaji keys meet the romanized query, not the query itself: they dedupe among themselves.
        const seenAs = kind === "romaji" ? `romaji:${key}` : key;
        if (!key || seen.has(seenAs)) return;
        if (kind !== "title" && kind !== "localized" && kind !== "pronunciation" && isNumericKey(key)) return;
        seen.add(seenAs);
        keys.push(source ? { key, kind, text, source } : { key, kind, text });
    };
    add(entry.title, "title");
    add(entry.localizedTitle, "localized");
    add(entry.pronunciation, "pronunciation");
    if (options.romanize) add(entry.pronunciation, "romaji", entry.romaji);
    for (const alias of entry.aliases ?? []) add(alias, "alias");
    for (const name of entry.pinyin ?? []) {
        for (const spelling of name.spellings) add(name.text, "pinyin", spelling, name.source);
    }
    for (const name of entry.pinyin ?? []) add(name.text, "initials", name.initials, name.source);
    return { entry, titleKey: normalizeAnswer(entry.title) || `#${entry.id}`, keys };
}

/** The query to compare a key of this kind with: romaji keys take the query romanized. */
export function queryFor(kind: MatchKind, query: string, romaji: string): string {
    return kind === "romaji" ? romaji : query;
}

/**
 * Songs matching a query: exact matches, then prefix matches, then substring
 * matches; within a rank titles beat localized titles, readings and aliases,
 * and the closer (shorter) key wins. Songs sharing a title appear once.
 */
export function searchSongs(index: SongIndex, query: string, limit = 8): SongSuggestion[] {
    const q = normalizeAnswer(query);
    if (!q) return [];
    const romaji = index.romanize?.(q) ?? "";
    const hits: Array<{ song: IndexedSong; key: IndexedKey; rank: number }> = [];
    for (const song of index.songs) {
        let best: { key: IndexedKey; rank: number } | null = null;
        for (const key of song.keys) {
            const wanted = queryFor(key.kind, q, romaji);
            if (!wanted) continue;
            const rank = key.key === wanted ? 0 : key.key.startsWith(wanted) ? 1 : key.key.includes(wanted) ? 2 : -1;
            if (rank < 0) continue;
            if (!best || compareHit(rank, key, best.rank, best.key) < 0) best = { key, rank };
        }
        if (best) hits.push({ song, ...best });
    }
    hits.sort((a, b) => compareHit(a.rank, a.key, b.rank, b.key) || a.song.entry.id - b.song.entry.id);
    const out: SongSuggestion[] = [];
    const titles = new Set<string>();
    for (const hit of hits) {
        if (titles.has(hit.song.titleKey)) continue;
        titles.add(hit.song.titleKey);
        out.push(hit.key.source ? { id: hit.song.entry.id, kind: hit.key.kind, text: hit.key.text, source: hit.key.source } : { id: hit.song.entry.id, kind: hit.key.kind, text: hit.key.text });
        if (out.length >= limit) break;
    }
    return out;
}

function compareHit(rankA: number, keyA: IndexedKey, rankB: number, keyB: IndexedKey): number {
    return rankA - rankB || KIND_ORDER[keyA.kind] - KIND_ORDER[keyB.kind] || keyA.key.length - keyB.key.length;
}

/** Normalized answers the pure-typing mode accepts for a song. */
export function acceptedAnswerKeys(entry: SongSearchEntry): Set<string> {
    const keys = new Set<string>();
    for (const text of [entry.title, entry.pronunciation, entry.localizedTitle]) {
        const key = text ? normalizeAnswer(text) : "";
        if (key) keys.add(key);
    }
    for (const alias of entry.aliases ?? []) {
        const key = normalizeAnswer(alias);
        if (isAcceptedAliasKey(key)) keys.add(key);
    }
    // Full pinyin, not initials: two or three letters name too many songs to count as an answer.
    for (const name of entry.pinyin ?? []) {
        for (const spelling of name.spellings) {
            const key = normalizeAnswer(spelling);
            if (isAcceptedAliasKey(key)) keys.add(key);
        }
    }
    return keys;
}

/** Whether typed text names the entry; romanize (the index's) also accepts the reading in romaji. */
export function matchesTypedAnswer(entry: SongSearchEntry, input: string, romanize?: Romanize): boolean {
    const key = normalizeAnswer(input);
    if (!key) return false;
    if (acceptedAnswerKeys(entry).has(key)) return true;
    return Boolean(romanize && entry.romaji && romanize(key) === entry.romaji);
}

/** A picked song is right when it is the answer or shares its title (re-releases). */
export function isSameSong(index: SongIndex, guessId: number, answerId: number): boolean {
    if (guessId === answerId) return true;
    const guess = index.byId.get(guessId);
    const answer = index.byId.get(answerId);
    return Boolean(guess && answer && guess.titleKey === answer.titleKey);
}
