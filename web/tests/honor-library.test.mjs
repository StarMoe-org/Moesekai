/**
 * The player-frame picker's honor catalogue: bonds plates are folded into the same library as the
 * ordinary titles, under negative synthetic ids, so the three slot ids, the shareable link and the
 * account sync keep one shape. These pin that mapping and the link parsers.
 * Run with: node --test web/tests/honor-library.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { importWebTypeScript } from "./characterization/test-helpers.mjs";

const {
    HONOR_TYPE_ORDER,
    bondsHonorSlotId,
    bondsWordOf,
    bondsWordsOf,
    buildHonorLibrary,
    honorPlateKey,
    parseBondsViewsParam,
    parseBondsWordIdsParam,
    parseHonorIdsParam,
} = await importWebTypeScript("src/lib/honor-library.ts");

const GROUPS = [{ id: 1, honorType: "achievement", name: "Achievements" }];
const HONORS = [{ id: 10, seq: 5, groupId: 1, name: "A title", honorRarity: "low" }];
const BONDS_HONORS = [
    {
        id: 1010201,
        seq: 210102010,
        bondsGroupId: 10102,
        gameCharacterUnitId1: 1,
        gameCharacterUnitId2: 2,
        honorRarity: "low",
        name: "一歌と咲希",
        levels: [
            { id: 101020101, bondsHonorId: 1010201, level: 1, description: "level 1" },
            { id: 101020102, bondsHonorId: 1010201, level: 2, description: "level 2" },
        ],
    },
    {
        id: 1010202,
        seq: 210102020,
        bondsGroupId: 10102,
        gameCharacterUnitId1: 1,
        gameCharacterUnitId2: 2,
        honorRarity: "middle",
        name: "一歌と咲希",
        levels: [{ id: 101020201, bondsHonorId: 1010202, level: 1, description: "level 1" }],
    },
];
const BONDS_WORDS = [
    { id: 2, seq: 20, bondsGroupId: 10102, assetbundleName: "honorname_0102_02", name: "Smile Friend", description: "" },
    { id: 1, seq: 10, bondsGroupId: 10102, assetbundleName: "honorname_0102_01", name: "Leo/need beginnings", description: "" },
];
const UNITS = [{ id: 1, gameCharacterId: 1, unit: "light_sound", colorCode: "#33aaee", skinColorCode: "", skinShadowColorCode: "" }];

function library() {
    return buildHonorLibrary(HONORS, GROUPS, BONDS_HONORS, BONDS_WORDS, UNITS, 0);
}

test("a bonds honor becomes a negative slot id under a negative pair group", () => {
    const lib = library();
    assert.equal(bondsHonorSlotId(1010201), -1010201);
    // The negative id never collides with the positive ids of the ordinary titles.
    assert.ok(!lib.byId.has(1010201));
    const row = lib.byId.get(-1010201);
    assert.ok(row);
    assert.equal(row.bonds?.id, 1010201);
    assert.equal(row.groupId, -10102);
    assert.equal(row.name, "一歌と咲希");
    assert.equal(row.honorRarity, "low");
    assert.deepEqual(row.levels?.map(level => level.level), [1, 2]);
    assert.equal(lib.groupById.get(-10102)?.honorType, "bonds");
    // The ordinary honor is untouched.
    assert.equal(lib.byId.get(10)?.groupId, 1);
});

test("both rarities of one pair share the randomiser's plate key", () => {
    const lib = library();
    assert.equal(honorPlateKey(lib, lib.byId.get(-1010201)), "bonds:10102");
    assert.equal(honorPlateKey(lib, lib.byId.get(-1010202)), "bonds:10102");
    assert.equal(honorPlateKey(lib, lib.byId.get(10)), "honor:10");
});

test("the picker lists bonds words lowest seq first, and the default is the first word", () => {
    const lib = library();
    const row = lib.byId.get(-1010201);
    assert.deepEqual(bondsWordsOf(lib, row).map(word => word.id), [1, 2]);
    assert.equal(bondsWordOf(lib, row, null)?.id, 1);
    assert.equal(bondsWordOf(lib, row, 2)?.id, 2);
    // An id the group does not have falls back to the first word, like an untouched slot.
    assert.equal(bondsWordOf(lib, row, 999)?.id, 1);
    assert.deepEqual(bondsWordsOf(lib, lib.byId.get(10)), []);
});

test("bonds sits right behind the character family in the picker order", () => {
    assert.deepEqual(HONOR_TYPE_ORDER.slice(0, 2), ["character", "bonds"]);
    const lib = library();
    assert.ok(lib.ordered.some(row => row.bonds));
});

test("the honors link accepts negative ids and keeps an empty slot", () => {
    assert.deepEqual(parseHonorIdsParam("1010201,-1010201,0"), [1010201, -1010201, null]);
    assert.deepEqual(parseHonorIdsParam("-1010201"), [-1010201, null, null]);
    assert.equal(parseHonorIdsParam("0,0,0"), null);
    assert.equal(parseHonorIdsParam(null), null);
});

test("the bonds word link keeps 0 as the group's default", () => {
    assert.deepEqual(parseBondsWordIdsParam("1,0,3"), [1, null, 3]);
    assert.deepEqual(parseBondsWordIdsParam(null), [null, null, null]);
});

test("the bonds view link understands r and reverse", () => {
    assert.deepEqual(parseBondsViewsParam("r,n,reverse"), ["reverse", "normal", "reverse"]);
    assert.deepEqual(parseBondsViewsParam(null), ["normal", "normal", "normal"]);
});
