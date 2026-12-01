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
    // The resolver's URL builders are stubbed so the test needs no asset connection.
    const assets = new Proxy({}, { get: (_target, key) => () => `https://example.com/${String(key)}` });
    // The bonds geometry is only read by the bonds resolver, which this test never calls.
    const bondsLayout = { getBondsHonorLayout: () => ({}) };
    new Function("require", "exports", compiled)((id) => {
        if (id === "@/lib/assets") return assets;
        if (id === "@/lib/bonds-honor-layout") return bondsLayout;
        throw new Error(`unexpected import ${id}`);
    }, exports);
    return exports;
}

/** The difficulty-score shape: 80 levels, art stepping every 10. */
function leveledTiers() {
    return Array.from({ length: 80 }, (_, index) => ({
        level: index + 1,
        assetbundleName: `honor_3014_${(Math.floor(index / 10) + 1) * 100}`,
    }));
}

test("Live Master previews advance the art tier and restart the scroll stars after ten levels", () => {
    const { resolveHonorArt, getLiveMasterHonorStarCount, honorBundleOf } = loadHonorArt();
    const honor = { honorMissionType: "master_full_perfect", levels: leveledTiers() };

    for (const [level, tier, stars] of [[1, 100, 1], [2, 100, 2], [10, 100, 10], [11, 200, 1], [80, 800, 10]]) {
        const spec = resolveHonorArt({ honor, group: { id: 305, honorType: "achievement" }, level, sub: false, sources: ["main-jp"] });
        assert.equal(spec.overlay?.kind, "scroll");
        assert.equal(spec.levelBadge, null);
        assert.equal(getLiveMasterHonorStarCount(spec.level), stars);
        assert.equal(honorBundleOf(honor, level), "honor_3014_" + tier);
    }

    assert.equal(getLiveMasterHonorStarCount(null), 0);
    assert.equal(getLiveMasterHonorStarCount(0), 0);
});

test("other honors keep a shared bundle across their levels", () => {
    const { honorBundleOf } = loadHonorArt();
    const levels = Array.from({ length: 5 }, (_, index) => ({ level: index + 1 }));
    const honor = { assetbundleName: "honor_y_1", levels };
    assert.equal(honorBundleOf(honor, 1), honorBundleOf(honor, 5));
});
