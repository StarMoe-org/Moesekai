/**
 * Songs the game lends out for a while (`limitedTimeMusics.json`): the Taiko no Tatsujin
 * collaboration songs, the anniversary medleys, the APPEND-only run of "Hatsune Miku no Gekishou".
 *
 * The game leaves every one of them out of the clear status on a profile, whether its period is
 * running or over (`CustomProfileUtility.ExcludeLimitedTimeMusic`, which compares ids and never
 * looks at the dates), and drops them from the full song list. The site's tallies do the same.
 */
import type { IlimitedTimeMusicsInfo } from "@/types/music";
import { fetchMasterDataForServer } from "./fetch";
import type { ServerType } from "./account";
import type { UserMusicResultsMap } from "./user-music-results";

/** Ids of the server's limited-time songs. Empty when the table cannot be read: the tally still shows. */
export async function fetchLimitedTimeMusicIds(server: ServerType): Promise<ReadonlySet<number>> {
    try {
        const rows = await fetchMasterDataForServer<IlimitedTimeMusicsInfo[]>(server, "limitedTimeMusics.json");
        return new Set(rows.map((row) => row.musicId));
    } catch {
        return new Set();
    }
}

/** The account's results without the limited-time songs. */
export function excludeLimitedTimeMusics(
    results: UserMusicResultsMap,
    limitedIds: ReadonlySet<number>,
): UserMusicResultsMap {
    return new Map([...results].filter(([musicId]) => !limitedIds.has(musicId)));
}
