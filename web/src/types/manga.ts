export interface IMangaContributors {
    [role: string]: string;
}

/** A translated strip in mangas.json, under the official episode number. */
export interface IMangaItem {
    id: number;
    title: string;
    manga: string;
    date: number;
    url: string;
    contributors: IMangaContributors;
    /** How many times the picture was replaced; the CDN keeps an address for a year. */
    rev?: number;
    /** The post is known but its picture is gone. */
    missing?: boolean;
}

export type IMangaData = Record<string, IMangaItem>;

/** A Japanese original in originals.json, under the same number. */
export interface IMangaOriginal {
    id: number;
    title: string;
    date: number | null;
    url: string | null;
    rev?: number;
}

export type IMangaOriginals = Record<string, IMangaOriginal>;

export type MangaSeries = "prelaunch" | "pocari" | "cupnoodle" | "ora2" | "mikuday2024";

/** A strip outside the official numbering, in specials.json. */
export interface IMangaSpecial {
    id: string;
    series: MangaSeries;
    number: number;
    cn: Omit<IMangaItem, "id" | "manga"> | null;
    jp: Omit<IMangaOriginal, "id"> | null;
}

export type MangaLanguage = "cn" | "jp";

export interface MangaEdition {
    title: string;
    date: number | null;
    url: string | null;
    image: string;
    contributors: IMangaContributors;
}

/** One strip with the editions there is a picture of. */
export interface MangaEntry {
    id: string;
    number: number;
    /** null for the numbered run */
    series: MangaSeries | null;
    editions: Partial<Record<MangaLanguage, MangaEdition>>;
}
