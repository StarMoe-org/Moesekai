/**
 * SweetSea's song data (https://pjsk-music-player.sweetsea.workers.dev/): titles in every server's language,
 * community aliases, the original release date, the original MVs and the VocaDB / UtaiteDB entries of each
 * version, keyed by the songs' ids on every server.
 *
 * The Watch Master Data workflow keeps /data/music-extra.json in step with their site
 * (scripts/sync-sweetsea-songs.py); the full upstream file is data/sweetsea-songs.json.
 */

export const MUSIC_EXTRA_URL = "/data/music-extra.json";
export const SWEETSEA_SITE = "https://pjsk-music-player.sweetsea.workers.dev/";

export interface MusicExtraMv {
    provider: "youtube" | "niconico" | "bilibili";
    url: string;
    author?: string;
    title?: string;
}

/** A version as SweetSea names them: virtual, sekai, anotherVocal, cd, fool. */
export interface MusicExtraDb {
    version: string;
    vocadb?: number;
    utaitedb?: number;
}

export interface MusicExtraSong {
    /** The song's ids on the servers that have it (one id on most songs). */
    ids: number[];
    /** Japanese title. */
    title: string;
    /** Titles on the other servers, romaji and community aliases. */
    aliases?: string[];
    /** When the original was first published (UTC midnight, ms). */
    original?: number;
    mv?: MusicExtraMv[];
    db?: MusicExtraDb[];
}

export interface MusicExtraData {
    source: string;
    songs: MusicExtraSong[];
}

export interface MusicExtraIndex {
    songs: MusicExtraSong[];
    byId: Map<number, MusicExtraSong>;
}

let cached: Promise<MusicExtraIndex> | null = null;

/** The song data, once per page load; an empty index when the file can't be read. */
export function fetchMusicExtra(): Promise<MusicExtraIndex> {
    if (!cached) {
        cached = fetch(MUSIC_EXTRA_URL)
            .then((response) => {
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json() as Promise<MusicExtraData>;
            })
            .then((data) => {
                const byId = new Map<number, MusicExtraSong>();
                for (const song of data.songs ?? []) {
                    for (const id of song.ids ?? []) if (!byId.has(id)) byId.set(id, song);
                }
                return { songs: data.songs ?? [], byId };
            })
            .catch((error) => {
                console.warn("[MusicExtra] Failed to load song data:", error);
                cached = null;
                return { songs: [], byId: new Map() };
            });
    }
    return cached;
}

export const vocadbSongUrl = (id: number) => `https://vocadb.net/S/${id}`;
export const utaitedbSongUrl = (id: number) => `https://utaitedb.net/S/${id}`;
