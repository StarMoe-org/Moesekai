/**
 * Music Alias Data Fetching
 *
 * Fetches music aliases from haruki's community-driven alias database and
 * merges SweetSea's (titles on the other servers, romaji and their aliases;
 * musicExtra.ts).
 * Source: https://moe.exmeaning.com/data/music_alias/music_aliases.json
 *
 * Note: Aliases are user-submitted and maintained by the haruki project and
 * SweetSea, independent of Moesekai.
 */

import { fetchWithCompression } from "./fetch";
import { normalizeAnswer } from "./guess-music/answer";
import { fetchMusicExtra, type MusicExtraSong } from "./musicExtra";

// API endpoint for music aliases
const MUSIC_ALIASES_URL = "https://moe.exmeaning.com/data/music_alias/music_aliases.json";

/**
 * Single music alias entry from the alias database
 */
export interface MusicAliasEntry {
    music_id: number;
    title: string;
    aliases: string[];
}

/**
 * Full alias data structure
 */
export interface MusicAliasData {
    generated_at: string;
    source: {
        musics: string;
        alias_api: string;
    };
    musics: MusicAliasEntry[];
}

// Module-level cache for aliases (Map<musicId, aliases[]>)
let cachedAliasesMap: Map<number, string[]> | null = null;

/** Haruki's alias entries, null when they can't be read. */
async function fetchHarukiAliases(): Promise<MusicAliasEntry[] | null> {
    try {
        const response = await fetchWithCompression(MUSIC_ALIASES_URL);
        if (!response.ok) {
            console.warn(`[MusicAliases] Failed to fetch: HTTP ${response.status}`);
            return null;
        }
        const data: MusicAliasData = await response.json();
        return data.musics;
    } catch (error) {
        console.warn("[MusicAliases] Error fetching aliases:", error);
        return null;
    }
}

/**
 * Haruki's aliases, then SweetSea's that are new (compared the way guess-music
 * compares answers: normalizeAnswer). A SweetSea alias is left out when, so
 * compared, it also names another song (its title or one of its aliases, from
 * either source): many are single words ("ai", "menh") shared by several
 * songs, and as a typed answer in guess-music they would accept the wrong
 * song. Songs with the same Japanese title (re-releases) count as one song.
 */
export function mergeMusicAliases(haruki: readonly MusicAliasEntry[], sweetsea: readonly MusicExtraSong[]): Map<number, string[]> {
    const owners = new Map<string, Set<string>>();
    const songKey = (title: string, id: number) => normalizeAnswer(title) || `#${id}`;
    const own = (text: string, song: string) => {
        const key = normalizeAnswer(text);
        if (!key) return;
        let set = owners.get(key);
        if (!set) owners.set(key, (set = new Set()));
        set.add(song);
    };
    for (const entry of haruki) {
        const song = songKey(entry.title, entry.music_id);
        own(entry.title, song);
        for (const alias of entry.aliases) own(alias, song);
    }
    for (const entry of sweetsea) {
        const song = songKey(entry.title, entry.ids[0]);
        own(entry.title, song);
        for (const alias of entry.aliases ?? []) own(alias, song);
    }

    const map = new Map<number, string[]>();
    for (const entry of haruki) map.set(entry.music_id, [...entry.aliases]);
    for (const entry of sweetsea) {
        const song = songKey(entry.title, entry.ids[0]);
        const accepted = (entry.aliases ?? []).filter((alias) => {
            const set = owners.get(normalizeAnswer(alias));
            return Boolean(set && set.size === 1 && set.has(song));
        });
        if (!accepted.length) continue;
        for (const id of entry.ids) {
            const list = map.get(id) ?? [];
            const seen = new Set(list.map(normalizeAnswer));
            for (const alias of accepted) {
                const key = normalizeAnswer(alias);
                if (seen.has(key)) continue;
                seen.add(key);
                list.push(alias);
            }
            map.set(id, list);
        }
    }
    return map;
}

/**
 * Fetch music aliases (haruki's and SweetSea's)
 * Results are cached in memory for the session once both sources loaded
 *
 * @returns Map of musicId -> aliases array
 */
export async function fetchMusicAliases(): Promise<Map<number, string[]>> {
    // Return cached data if available
    if (cachedAliasesMap) {
        return cachedAliasesMap;
    }

    const [haruki, extra] = await Promise.all([fetchHarukiAliases(), fetchMusicExtra()]);
    const map = mergeMusicAliases(haruki ?? [], extra.songs);
    if (haruki && extra.songs.length) cachedAliasesMap = map;
    console.log(`[MusicAliases] Loaded aliases for ${map.size} musics`);
    return map;
}

/**
 * Get aliases for a specific music ID
 * Returns empty array if not found
 */
export function getMusicAliases(musicId: number, aliasesMap: Map<number, string[]>): string[] {
    return aliasesMap.get(musicId) || [];
}

/**
 * Check if a query matches any alias for a music
 */
export function matchesAlias(
    musicId: number,
    query: string,
    aliasesMap: Map<number, string[]>
): boolean {
    const aliases = aliasesMap.get(musicId);
    if (!aliases) return false;

    const lowerQuery = query.toLowerCase();
    return aliases.some(alias => alias.toLowerCase().includes(lowerQuery));
}
