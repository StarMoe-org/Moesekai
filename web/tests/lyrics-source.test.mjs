// Run with `bun test tests/lyrics-source.test.mjs`: bun resolves the "@/" imports of src/lib/lyrics.ts.
import { afterEach, expect, test } from "bun:test";
import { clearLyricsCache, fetchLyricsDocument } from "../src/lib/lyrics.ts";

const MUSIC_ID = 9001;
const UPDATED_AT = "2026-12-23T00:00:00Z";
const BY_SA_3 = ["CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/"];
const BY_SA_4 = ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"];
const realFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = realFetch;
    clearLyricsCache();
});

function lyricsDocument(host, [licenseName, licenseUrl]) {
    const version = { kind: "vocaloid", label: "VIRTUAL SINGER Version" };
    return {
        version: 3,
        musicId: MUSIC_ID,
        revision: 1,
        updatedAt: UPDATED_AT,
        state: "complete",
        renditions: [{
            key: "vocaloid",
            kind: "vocaloid",
            label: version.label,
            availableVersions: ["full"],
            performers: [],
            full: {
                version,
                lines: [{
                    id: "full-000001",
                    order: 0,
                    japanese: "ためしのうた",
                    "zh-CN": "试验的歌",
                    segments: [{ text: "ためしのうた", performerIds: [], ruby: [{ text: "ためしのうた" }] }],
                    trailingPerformerIds: [],
                }],
            },
            relation: { kind: "none" },
            sourceTabPaths: [["VIRTUAL SINGER Version"]],
            provenance: ["full_text", "relation", "version"].map((component) => ({
                component: `renditions/vocaloid/${component}`,
                provider: "vocaloid_fandom",
                title: "Synthetic (Song)",
                revisionId: 1948042,
                revisionUrl: `https://${host}/wiki/Synthetic_%28Song%29?oldid=1948042`,
                licenseName,
                licenseUrl,
            })),
            translationCredits: { translation: "tester" },
        }],
    };
}

async function load(host, license) {
    clearLyricsCache();
    const detail = lyricsDocument(host, license);
    const index = {
        version: 3,
        songs: [{
            musicId: MUSIC_ID,
            title: { "ja-JP": "ためしのうた" },
            revision: 1,
            updatedAt: UPDATED_AT,
            state: "complete",
            availableVersions: ["full"],
        }],
    };
    globalThis.fetch = async (url) => Response.json(String(url).includes(`music_${MUSIC_ID}`) ? detail : index);
    return fetchLyricsDocument(MUSIC_ID);
}

test("accepts the wikis of the vocaloid_fandom provider under their own licences", async () => {
    for (const [host, license] of [
        ["vocaloid.fandom.com", BY_SA_3],
        ["projectsekai.fandom.com", BY_SA_3],
        ["vocaloidlyrics.miraheze.org", BY_SA_4],
    ]) {
        const document = await load(host, license);
        expect(document.musicId).toBe(MUSIC_ID);
    }
});

test("rejects a wrong licence and any other wiki", async () => {
    for (const [host, license] of [
        ["vocaloidlyrics.miraheze.org", BY_SA_3],
        ["vocaloid.fandom.com", BY_SA_4],
        ["other.miraheze.org", BY_SA_4],
        ["vocaloidlyrics.miraheze.org.example.com", BY_SA_4],
    ]) {
        await expect(load(host, license)).rejects.toThrow("Invalid lyrics document");
    }
});
