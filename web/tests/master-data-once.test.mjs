import assert from "node:assert/strict";
import test from "node:test";

import { createStorage, importWebTypeScript, readWeb } from "./characterization/test-helpers.mjs";

const importFetch = () => importWebTypeScript("src/lib/fetch.ts", [
  ['import { MOE_BGM_DURATIONS_URL, MOE_MUSIC_META_URL } from "./assets";', 'const MOE_BGM_DURATIONS_URL = "", MOE_MUSIC_META_URL = "";'],
  ['import { getMasterDataCache, setMasterDataCache, isIndexedDBAvailable, MASTERDATA_CACHE_GLOBAL_SCOPE } from "./masterdata-cache";', 'const getMasterDataCache = async () => null, setMasterDataCache = async () => {}, isIndexedDBAvailable = () => false, MASTERDATA_CACHE_GLOBAL_SCOPE = "";'],
  ['import { defaultContentRegionForPathname } from "./locale-routing";', 'const defaultContentRegionForPathname = () => "cn";'],
  ['import { applyMasterdataPatches, patchFileForPath } from "./masterdata-patches";', "const applyMasterdataPatches = (_file, _server, data) => data, patchFileForPath = () => null;"],
]);

test("a list a page has just asked for is not downloaded again on a first visit", async () => {
  const before = { window: globalThis.window, localStorage: globalThis.localStorage, sessionStorage: globalThis.sessionStorage, fetch: globalThis.fetch };
  const asked = [];
  let fails = false;
  try {
    globalThis.localStorage = createStorage({ "server-source": "cn" });
    globalThis.sessionStorage = createStorage();
    globalThis.window = { location: { pathname: "/zh-cn/" }, setTimeout: () => 0 };
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      return { ok: !fails, status: fails ? 500 : 200, json: async () => [{ id: asked.length }] };
    };
    const data = await importFetch();

    const page = data.fetchMasterData("cards.json");
    // While it is on its way, and after the version has become known.
    const early = data.fetchSharedMasterData("cards.json");
    assert.equal(await early, await page);
    localStorage.setItem("masterdata-version", "1.0.0");
    assert.equal(await data.fetchSharedMasterData("cards.json"), await page);
    assert.equal(asked.length, 1);

    // Another server's list is another list, and what was never asked for is fetched.
    localStorage.setItem("server-source", "jp");
    await data.fetchSharedMasterData("cards.json");
    assert.match(asked.at(-1), /\/jp\/master\/cards\.json\?v=1\.0\.0$/);
    assert.equal(asked.length, 2);

    // A request that failed is not handed on.
    localStorage.removeItem("masterdata-version");
    fails = true;
    await assert.rejects(data.fetchMasterData("events.json"));
    fails = false;
    assert.ok(Array.isArray(await data.fetchSharedMasterData("events.json")));
  } finally {
    Object.assign(globalThis, before);
  }
});

test("the pager on detail pages reads the page's own list", () => {
  assert.match(readWeb("src/components/common/DetailPager.tsx"), /fetchSharedMasterData<Record<string, unknown>\[\]>\(source\.file\)/);
});
