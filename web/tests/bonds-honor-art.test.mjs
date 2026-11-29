/**
 * Bonds honor art decisions: which two units are drawn (and in which order), which word bundles are
 * tried, and how many level stars print. Both renderers read this spec, so these pin what the
 * player-frame preview and the SVG thumbnails agree on.
 * Run with: node --test web/tests/bonds-honor-art.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const webRoot = fileURLToPath(new URL("../", import.meta.url));

function loadHonorArt() {
    const filename = path.join(webRoot, "src/lib/honor-art.ts");
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    // URL builders become readable tokens, so the assertions can name the arguments they received.
    const assets = {
        getBondsHonorCharacterUrl: (characterId, source) => `char:${characterId}:${source}`,
        getBondsHonorPatternUrl: (sub, source) => `pattern:${sub}:${source}`,
        getBondsHonorWordUrl: (name, rarity, source) => `word:${name}:${rarity}:${source}`,
        getHonorFrameUrl: (rarity, sub, source) => `frame:${rarity}:${sub}:${source}`,
        getHonorLevelIconUrl: (six, source) => `level:${six}:${source}`,
    };
    const bondsLayout = {
        getBondsHonorLayout: (sub) => ({ width: sub ? 180 : 380, height: 80 }),
    };
    const wildcard = new Proxy(assets, {
        get: (target, key) => (key in target ? target[key] : () => `asset:${String(key)}`),
    });
    new Function("require", "exports", compiled)((id) => {
        if (id === "@/lib/assets") return wildcard;
        if (id === "@/lib/bonds-honor-layout") return bondsLayout;
        throw new Error(`unexpected import ${id}`);
    }, exports);
    return exports;
}

const { resolveBondsHonorArt } = loadHonorArt();

const HONOR = {
    id: 1202603,
    bondsGroupId: 12026,
    gameCharacterUnitId1: 21,
    gameCharacterUnitId2: 26,
    honorRarity: "high",
    levels: Array.from({ length: 10 }, (_unused, index) => ({ level: index + 1 })),
};
const UNITS = [
    { id: 21, gameCharacterId: 21, colorCode: "#BB88EE" },
    { id: 26, gameCharacterId: 26, colorCode: "#33AAEE" },
];
const WORD = { id: 12026001, assetbundleName: "honorname_2126_01" };

function resolve(overrides = {}) {
    return resolveBondsHonorArt({
        honor: HONOR,
        units: UNITS,
        word: WORD,
        sub: false,
        sources: ["main-jp"],
        ...overrides,
    });
}

test("a missing character unit leaves the plate undrawable", () => {
    assert.equal(resolve({ units: [UNITS[0]] }), null);
    assert.equal(resolve({ units: [] }), null);
});

test("normal order maps unit 1 left and unit 2 right; reverse swaps them", () => {
    const normal = resolve();
    assert.equal(normal.leftColor, "#BB88EE");
    assert.equal(normal.rightColor, "#33AAEE");
    assert.deepEqual(normal.leftCharacterUrls, ["char:21:main-jp"]);
    assert.deepEqual(normal.rightCharacterUrls, ["char:26:main-jp"]);

    const reverse = resolve({ viewType: "reverse" });
    assert.equal(reverse.leftColor, "#33AAEE");
    assert.equal(reverse.rightColor, "#BB88EE");
    assert.deepEqual(reverse.leftCharacterUrls, ["char:26:main-jp"]);
    assert.deepEqual(reverse.rightCharacterUrls, ["char:21:main-jp"]);
});

test("the word is tried in the honor's rarity first, then the low fallback", () => {
    const spec = resolve();
    assert.deepEqual(spec.wordUrls, [
        "word:honorname_2126_01:high:main-jp",
        "word:honorname_2126_01:low:main-jp",
    ]);
    assert.equal(resolve({ word: null }).wordUrls.length, 0);
});

test("every art list follows the source order, so the first source that loads wins", () => {
    const spec = resolve({ sources: ["main-cn", "main-jp"] });
    assert.deepEqual(spec.frameUrls, [
        "frame:high:false:main-cn",
        "frame:high:false:main-jp",
    ]);
    assert.deepEqual(spec.patternUrls, [
        "pattern:false:main-cn",
        "pattern:false:main-jp",
    ]);
});

test("the sub slot asks for the 180x80 layout and its own sprites", () => {
    const spec = resolve({ sub: true });
    assert.equal(spec.layout.width, 180);
    assert.deepEqual(spec.frameUrls, ["frame:high:true:main-jp"]);
    assert.deepEqual(spec.patternUrls, ["pattern:true:main-jp"]);
    // The game only prints the word on the main badge; a sub badge leaves its two SDs visible.
    assert.deepEqual(spec.wordUrls, []);
});

test("level stars print 1-5 with the first sprite and the rest with the 6+ sprite", () => {
    const first = resolve();
    assert.equal(first.levelCount, 1);
    assert.equal(first.levelSixCount, 0);
    assert.deepEqual(first.levelIconUrls, ["level:false:main-jp"]);
    assert.deepEqual(first.levelIconSixUrls, []);

    const seventh = resolve({ level: 7 });
    assert.equal(seventh.levelCount, 5);
    assert.equal(seventh.levelSixCount, 2);
    assert.deepEqual(seventh.levelIconSixUrls, ["level:true:main-jp"]);
});

test("a single-level bonds honor prints no level stars", () => {
    const spec = resolve({ honor: { ...HONOR, levels: [{ level: 1 }] } });
    assert.equal(spec.levelCount, 0);
    assert.equal(spec.levelSixCount, 0);
    assert.deepEqual(spec.levelIconUrls, []);
});
