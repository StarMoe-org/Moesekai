import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { outputText } = ts.transpileModule(readFileSync(path.join(webRoot, "src/lib/search-match.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { foldSearchText, textMatches, scoreFolded, scoreNames, buildCharacterSearchNames, SEARCHABLE_CHARACTER_IDS } =
    await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("folding ignores width, case, kana, spaces and punctuation", () => {
    assert.equal(foldSearchText("Ｔｅｌｌ Your World！"), foldSearchText("tellyourworld"));
    assert.equal(foldSearchText("ミク"), foldSearchText("みく"));
    assert.ok(textMatches("携手，奔赴圆满路线", "携手奔赴圆满路线"));
    assert.ok(textMatches("携手，奔赴圆满路线", "奔赴 圆满"));
    assert.ok(!textMatches("携手，奔赴圆满路线", "仰望"));
    assert.ok(!textMatches(undefined, "a"));
});

test("text made only of punctuation still matches itself, not everything", () => {
    assert.ok(textMatches("？？？", "？"));
    assert.ok(!textMatches("ロキ", "？"));
});

test("whole titles rank before prefixes, prefixes before the rest", () => {
    assert.deepEqual(["千本桜", "千本桜 -remix-", "新 千本桜", "ロキ"].map((title) => scoreFolded(foldSearchText(title), foldSearchText("千本桜"))), [0, 1, 2, null]);
});

test("characters are found by local, Japanese, kana and romaji names in either order", () => {
    const names = buildCharacterSearchNames((id) => id === 21 ? ["初音未来", "未来"] : []);
    assert.equal(SEARCHABLE_CHARACTER_IDS.length, 26);
    for (const query of ["初音", "未来", "ミク", "miku", "Hatsune Miku", "miku hatsune"]) {
        assert.notEqual(scoreNames(names.get(21), foldSearchText(query)), null, query);
    }
    assert.equal(scoreNames(names.get(1), foldSearchText("miku")), null);
});
