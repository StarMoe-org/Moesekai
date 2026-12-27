/**
 * Limited-time songs stay out of every tally, whatever their period says: the game's own profile
 * drops them by id and never compares the dates.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { importWebTypeScript } from "./characterization/test-helpers.mjs";

const importLimited = (answer) => {
  globalThis.__limitedTimeAnswer = answer;
  return importWebTypeScript("src/lib/limited-time-music.ts", [
    ['import { fetchMasterDataForServer } from "./fetch";', "const fetchMasterDataForServer = (...args) => globalThis.__limitedTimeAnswer(...args);"],
  ]);
};

const HOUR = 3_600_000;

test("ids come from the account's own server, for songs that are over, running and still to come", async () => {
  const now = Date.now();
  const asked = [];
  const { fetchLimitedTimeMusicIds } = await importLimited(async (server, path) => {
    asked.push([server, path]);
    return [
      { id: 1, musicId: 388, startAt: now - 9 * HOUR, endAt: now - 8 * HOUR },
      { id: 6, musicId: 708, startAt: now - HOUR, endAt: now + HOUR },
      { id: 7, musicId: 709, startAt: now + HOUR, endAt: now + 2 * HOUR },
    ];
  });
  assert.deepEqual([...await fetchLimitedTimeMusicIds("cn")], [388, 708, 709]);
  assert.deepEqual(asked, [["cn", "limitedTimeMusics.json"]]);
});

test("an unreadable table leaves the tally as it was", async () => {
  const { fetchLimitedTimeMusicIds, excludeLimitedTimeMusics } = await importLimited(async () => {
    throw new Error("404");
  });
  const ids = await fetchLimitedTimeMusicIds("jp");
  assert.equal(ids.size, 0);
  assert.equal(excludeLimitedTimeMusics(new Map([[708, { expert: "FC" }]]), ids).size, 1);
});

test("the results lose the limited-time songs and the account's own map is untouched", async () => {
  const { excludeLimitedTimeMusics } = await importLimited(async () => []);
  const results = new Map([[1, { expert: "AP" }], [708, { expert: "FC", master: "C" }]]);
  assert.deepEqual([...excludeLimitedTimeMusics(results, new Set([708]))], [[1, { expert: "AP" }]]);
  assert.equal(results.size, 2);
});

test("the list, its progress, Best30 and the profile table count the same songs", () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
  const page = read("app/my-musics/client.tsx");
  assert.match(page, /let result = \[\.\.\.countedMusics\]/);
  assert.match(page, /for \(const music of countedMusics\) \{\s+if \(musicDifficultiesMap/);
  assert.match(page, /for \(const music of countedMusics\) \{\s+for \(const diff of allDiffs\)/);
  assert.match(read("components/profile/MusicClearStatus.tsx"), /!limitedIds\.has\(music\.id\)/);
  assert.match(read("hooks/useProfileExtras.ts"), /excludeLimitedTimeMusics\(extras\.musicResults, limitedIds\)/);
});
