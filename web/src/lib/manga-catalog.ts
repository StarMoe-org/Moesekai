import { fetchWithCompression } from "./fetch";
import type {
    IMangaData,
    IMangaItem,
    IMangaOriginal,
    IMangaOriginals,
    IMangaSpecial,
    MangaEdition,
    MangaEntry,
    MangaLanguage,
    MangaSeries,
} from "@/types/manga";

const MANGA_BASE_URL = "https://moe.exmeaning.com/mangas";

type Translate = (key: string, values?: Record<string, string | number>) => string;

const SERIES_LABEL_KEYS: Record<MangaSeries, string> = {
    prelaunch: "page.manga.seriesPrelaunch",
    pocari: "page.manga.seriesPocari",
    cupnoodle: "page.manga.seriesCupNoodle",
    ora2: "page.manga.seriesOra2",
    mikuday2024: "page.manga.seriesMikuDay",
};

/** Path of a strip's picture on the static host. A replaced picture gets a new address. */
export function mangaImagePath(id: string | number, language: MangaLanguage, rev = 0): string {
    return `/mangas/${language === "jp" ? "jp/" : ""}${id}.webp${rev > 0 ? `?v=${rev}` : ""}`;
}

function edition(
    id: string,
    language: MangaLanguage,
    item: Omit<IMangaItem, "id" | "manga"> | Omit<IMangaOriginal, "id"> | null | undefined,
): MangaEdition | undefined {
    if (!item || ("missing" in item && item.missing)) return undefined;
    return {
        title: item.title,
        date: item.date,
        url: item.url || null,
        image: mangaImagePath(id, language, item.rev),
        contributors: ("contributors" in item && item.contributors) || {},
    };
}

function entry(id: string, number: number, series: MangaSeries | null, cn: MangaEdition | undefined, jp: MangaEdition | undefined): MangaEntry {
    return { id, number, series, editions: { ...(cn && { cn }), ...(jp && { jp }) } };
}

/**
 * Join the translations, the originals and the unnumbered strips, oldest first. The numbered run stays in
 * order; an unnumbered strip goes in front of the first numbered one that came out after it.
 */
export function buildMangaCatalog(translations: IMangaData, originals: IMangaOriginals = {}, specials: ReadonlyArray<IMangaSpecial> = []): MangaEntry[] {
    const catalog = [...new Set([...Object.keys(translations), ...Object.keys(originals)])]
        .map((id) => entry(id, Number(id), null, edition(id, "cn", translations[id]), edition(id, "jp", originals[id])))
        .filter((item) => Number.isFinite(item.number) && (item.editions.cn || item.editions.jp))
        .sort((a, b) => a.number - b.number);

    const releasedAt = (item: MangaEntry) => item.editions.jp?.date ?? null;
    for (const special of specials) {
        const item = entry(special.id, special.number, special.series, edition(special.id, "cn", special.cn), edition(special.id, "jp", special.jp));
        const date = releasedAt(item) ?? item.editions.cn?.date ?? null;
        const next = date === null ? -1 : catalog.findIndex((other) => (releasedAt(other) ?? 0) > date);
        catalog.splice(next < 0 ? catalog.length : next, 0, item);
    }
    return catalog;
}

/** The edition to show for a preferred language: that one, or the only one there is. */
export function pickMangaLanguage(item: MangaEntry, preferred: MangaLanguage): MangaLanguage {
    return item.editions[preferred] ? preferred : preferred === "cn" ? "jp" : "cn";
}

export function mangaEpisodeLabel(item: MangaEntry, t: Translate): string {
    return t(item.series ? SERIES_LABEL_KEYS[item.series] : "page.manga.episodeLabel", { id: item.number });
}

/** Match a title in either language, or the episode number ("123", "#123"). */
export function matchesMangaQuery(item: MangaEntry, query: string, textMatches: (text: string, query: string) => boolean): boolean {
    if (Object.values(item.editions).some((shown) => textMatches(shown.title, query))) return true;
    const number = query.replace(/^#/, "");
    return item.series === null && /^\d+$/.test(number) && item.number === Number(number);
}

async function fetchMangaJson<T>(file: string): Promise<T> {
    const response = await fetchWithCompression(`${MANGA_BASE_URL}/${file}`);
    if (!response.ok) {
        throw new Error(`Failed to fetch manga data: HTTP ${response.status}`);
    }
    return response.json();
}

/** Every strip, oldest first. The translations alone are enough for the pages to work. */
export async function fetchMangaCatalog(): Promise<MangaEntry[]> {
    const optional = <T,>(file: string, fallback: T) => fetchMangaJson<T>(file).catch((error) => {
        console.warn(`Manga catalog: ${file} is unavailable`, error);
        return fallback;
    });
    const [translations, originals, specials] = await Promise.all([
        fetchMangaJson<IMangaData>("mangas.json"),
        optional<IMangaOriginals>("originals.json", {}),
        optional<IMangaSpecial[]>("specials.json", []),
    ]);
    return buildMangaCatalog(translations, originals, specials);
}
