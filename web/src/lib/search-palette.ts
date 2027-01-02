/**
 * What the search palette finds in the site's search index, best match first. Loaded when the palette first
 * opens: it carries the character table of search-match, which a page that is only read does not need.
 */

import { foldSearchText, idMatches, kindOfQuery, scoreNames, scoreText, searchWords, unitOfQuery } from "./search-match";

export { buildCharacterSearchNames, matchesSearch } from "./search-match";

/** One row of search-index.json. */
export interface SearchIndexItem {
    id: number;
    n: string;    // name (JP)
    cn?: string;  // name (CN translation)
    en?: string;  // name (EN translation)
    g: string;    // group: cards, music, events, gacha...
    c?: number;   // characterId (cards only)
    u?: string;   // unit: of an event, or the one a virtual singer's card supports
    k?: string[]; // what else it is known by: the skills of a card
}

export interface SearchHit extends SearchIndexItem {
    /** The alias or skill that answered, when the name did not. */
    matchedText?: string;
    /** Lower is better. */
    score: number;
}

export interface SearchContext {
    musicAliases: ReadonlyMap<number, string[]> | null;
    /** From buildCharacterSearchNames. */
    characterNames: ReadonlyMap<number, string[]>;
    /** The unit a character belongs to. */
    unitOfCharacter: (characterId: number) => string;
}

/** Order of the groups whose best matches are equally good. */
const GROUP_ORDER = ["cards", "events", "music", "gacha", "live", "costumes", "mysekai"];
const groupRank = (group: string) => (GROUP_ORDER.indexOf(group) + GROUP_ORDER.length + 1) % (GROUP_ORDER.length + 1);

interface PreparedWord {
    text: string;
    unit: string | null;
    characters: Map<number, number>; // characterId -> score of the name
    /**
     * The group the word asks for: cards for the name of a character or a unit, gachas for the word gacha. It leads the
     * results, and songs that merely have the word for a nickname come last.
     */
    kind: string | null;
}

function prepareWord(text: string, { characterNames }: SearchContext): PreparedWord {
    const folded = foldSearchText(text);
    const characters = new Map<number, number>();
    for (const [id, names] of characterNames) {
        const score = scoreNames(names, folded);
        if (score !== null) characters.set(id, score);
    }
    const unit = unitOfQuery(text);
    // A whole name, or a family name (Tenma is two people): not two or three letters that many names start with.
    const scores = [...characters.values()];
    const named = scores.includes(0) || (/[^a-z]{2}|[a-z]{4}/.test(folded) && scores.length <= 2 && scores.includes(1));
    return { text, unit, characters, kind: unit !== null || named ? "cards" : kindOfQuery(text) };
}

function scoreItem(item: SearchIndexItem, word: PreparedWord, context: SearchContext): { score: number; matchedText?: string } | null {
    let best: { score: number; matchedText?: string } | null = null;
    const offer = (score: number | null, matchedText?: string) => {
        if (score !== null && (best === null || score < best.score)) best = { score, matchedText };
    };
    for (const name of [item.n, item.cn, item.en]) offer(scoreText(name, word.text));
    if (idMatches(item.id, word.text)) offer(0.5);
    for (const text of item.k ?? []) {
        const score = scoreText(text, word.text);
        offer(score === null ? null : score + 0.5, text);
    }
    if (item.c) {
        const score = word.characters.get(item.c);
        offer(score === undefined ? null : score <= 1 ? 1 : 3);
    }
    if (word.unit !== null && (item.u === word.unit || (item.c && context.unitOfCharacter(item.c) === word.unit))) offer(0);
    if (item.g === "music") {
        for (const alias of context.musicAliases?.get(item.id) ?? []) {
            const score = scoreText(alias, word.text);
            // An alias that is exactly the query beats a title that merely contains it.
            offer(score === null ? null : (score === 0 ? 0.5 : score + 2) + (word.kind !== null ? 4 : 0), alias);
        }
    }
    return best;
}

/** The characters a search asks for, best match first. */
export function searchCharacters(query: string, context: SearchContext): number[] {
    const whole = prepareWord(query, context);
    return [...whole.characters].sort((x, y) => x[1] - y[1] || x[0] - y[0]).map(([id]) => id);
}

/** Items that hold the whole phrase, or every word of it somewhere, in groups. */
export function searchIndex(query: string, index: readonly SearchIndexItem[], context: SearchContext): { group: string; hits: SearchHit[] }[] {
    const phrase = prepareWord(query.trim(), context);
    const parts = searchWords(query);
    const words = parts.length > 1 ? parts.map((part) => prepareWord(part, context)) : [];

    const groups = new Map<string, SearchHit[]>();
    for (const item of index) {
        let best = scoreItem(item, phrase, context);
        if (words.length > 0) {
            const scores = words.map((word) => scoreItem(item, word, context));
            if (scores.every((score) => score !== null)) {
                const worst = Math.max(...scores.map((score) => score.score)) + 0.5;
                if (best === null || worst < best.score) best = { score: worst, matchedText: scores.find((score) => score.matchedText)?.matchedText };
            }
        }
        if (best === null) continue;
        const hit = { ...item, ...best };
        const group = groups.get(item.g);
        if (group) group.push(hit);
        else groups.set(item.g, [hit]);
    }

    const lead = (group: string, hits: SearchHit[]) => group === phrase.kind ? -1 : hits[0].score;
    return [...groups]
        .map(([group, hits]) => ({ group, hits: hits.sort((x, y) => x.score - y.score || y.id - x.id) }))
        .sort((x, y) => lead(x.group, x.hits) - lead(y.group, y.hits) || groupRank(x.group) - groupRank(y.group));
}
