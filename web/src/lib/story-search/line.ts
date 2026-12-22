/** Names the line of an episode a link leads to: the first words of it. */
export const STORY_LINE_PARAM = "line";
/** Enough to tell a line from the others, short enough for an address. */
const STORY_LINE_LENGTH = 24;

/** A script and the search corpus break lines in different places. */
export function normalizeStoryLine(text: string): string {
    return text.replace(/\s+/g, "");
}

/** `href` with the line it leads to, before any `#part`. */
export function withStoryLine(href: string, speech: string | undefined): string {
    const words = Array.from(normalizeStoryLine(speech ?? "")).slice(0, STORY_LINE_LENGTH).join("");
    if (!words) return href;
    const [path, hash] = href.split("#", 2);
    return `${path}?${STORY_LINE_PARAM}=${encodeURIComponent(words)}${hash ? `#${hash}` : ""}`;
}
