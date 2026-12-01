import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const webRoot = fileURLToPath(new URL("../", import.meta.url));

function loadHonorArt() {
    const filename = path.join(webRoot, "src/lib/honor-art.ts");
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    const assets = new Proxy({}, { get: (_target, key) => (_source, tier) => "https://example.com/" + String(key) + "/" + tier });
    // The bonds geometry is only read by the bonds resolver, which this test never calls.
    const bondsLayout = { getBondsHonorLayout: () => ({}) };
    new Function("require", "exports", compiled)((id) => {
        if (id === "@/lib/assets") return assets;
        if (id === "@/lib/bonds-honor-layout") return bondsLayout;
        throw new Error(`unexpected import ${id}`);
    }, exports);
    return exports;
}

const characterHonor = { honorRarity: "highest", assetbundleName: "honor_0104", levels: [1, 10, 11, 13, 21].map((level) => ({ level })) };
const characterGroup = { id: 26, honorType: "character", isMedalDisplayed: true };
const style = { backgroundAssetbundleName: "honor_bg_style_02_26", wordAssetbundleName: "honor_word_26_02" };

const resolve = (overrides = {}) => loadHonorArt().resolveHonorArt({
    honor: characterHonor,
    group: characterGroup,
    level: 11,
    sub: false,
    sources: ["main-jp"],
    style,
    ...overrides,
});

test("character honor stars restart and medals advance every ten levels", () => {
    const ten = resolve({ level: 10 });
    assert.equal(ten.levelBadge.count, 10);
    assert.deepEqual(ten.medal, []);

    const eleven = resolve({ style: undefined });
    assert.equal(eleven.levelBadge.count, 1);
    assert.deepEqual(eleven.medal, ["https://example.com/getHonorMedalUrl/1"]);

    const thirteen = resolve({ level: 13 });
    assert.equal(thirteen.levelBadge.count, 3);
    assert.deepEqual(thirteen.medal, eleven.medal);
    assert.deepEqual(resolve({ level: 21 }).medal, ["https://example.com/getHonorMedalUrl/2"]);
});

test("groups that do not display a medal never draw one", () => {
    // e.g. the achievement and birthday families: no isMedalDisplayed, so no medal.
    assert.deepEqual(resolve({ group: { ...characterGroup, isMedalDisplayed: false } }).medal, []);
    assert.deepEqual(resolve({ group: { id: 305, honorType: "achievement", isMedalDisplayed: true } }).medal, []);
    assert.deepEqual(resolve({ group: null }).medal, []);
});

test("eligible character honors draw the level medal on both slots", () => {
    assert.deepEqual(resolve({ sub: true }).medal, resolve().medal);
    const { honorMedalBox } = loadHonorArt();
    assert.deepEqual(honorMedalBox(false), { x: 0, y: 4, width: 64, height: 72 });
    assert.deepEqual(honorMedalBox(true), { x: 0, y: 4, width: 52, height: 58 });
});

test("only the highest-rarity character honor uses the style pair at all", () => {
    // A low-rarity fan title draws from its own bundle; the medal belongs to the composed style art.
    const low = { ...characterHonor, honorRarity: "low" };
    assert.deepEqual(resolve({ honor: low }).medal, []);
});
