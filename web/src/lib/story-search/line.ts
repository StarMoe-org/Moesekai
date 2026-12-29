/** Names the line of an episode a link leads to: the first words of it. */
export const STORY_LINE_PARAM = "line";
/** Where among the episode's talks the line is (0-based): tells lines with the same words apart. */
export const STORY_LINE_AT_PARAM = "at";
/** Enough to tell a line from the others, short enough for an address. */
const STORY_LINE_LENGTH = 24;

/** A script and the search corpus break lines in different places. */
export function normalizeStoryLine(text: string): string {
    return text.replace(/\s+/g, "");
}

function firstWords(text: string): string {
    return Array.from(normalizeStoryLine(text)).slice(0, STORY_LINE_LENGTH).join("");
}

/** `href` with the line it leads to, before any `#part`. */
export function withStoryLine(href: string, speech: string | undefined, at?: number): string {
    const words = firstWords(speech ?? "");
    if (!words) return href;
    const [path, hash] = href.split("#", 2);
    const place = at === undefined ? "" : `&${STORY_LINE_AT_PARAM}=${at}`;
    return `${path}?${STORY_LINE_PARAM}=${encodeURIComponent(words)}${place}${hash ? `#${hash}` : ""}`;
}

/**
 * The row a link's words are in, or -1. A row that is the line comes before one that only holds
 * its words, and of several the one nearest to `at` among the talks.
 */
export function findStoryLine(
    rows: readonly { texts: readonly (string | null | undefined)[]; isTalk: boolean }[],
    words: string,
    at?: number,
): number {
    let best = { row: -1, exact: false, distance: 0 };
    let talk = -1;
    rows.forEach(({ texts, isTalk }, row) => {
        if (isTalk) talk++;
        const matching = texts.filter((text) => text && normalizeStoryLine(text).includes(words));
        if (matching.length === 0) return;
        const exact = matching.some((text) => firstWords(text!) === words);
        const distance = at === undefined ? 0 : Math.abs(talk - at);
        if (best.row < 0 || (exact !== best.exact ? exact : distance < best.distance)) best = { row, exact, distance };
    });
    return best.row;
}
