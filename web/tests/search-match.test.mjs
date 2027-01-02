import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loaded = new Map();
/** Transpile a file of src/lib and what it imports from there. */
async function load(name) {
    if (!loaded.has(name)) {
        let { outputText } = ts.transpileModule(readFileSync(path.join(webRoot, `src/lib/${name}.ts`), "utf8"), {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        });
        for (const [statement, dependency] of outputText.matchAll(/from "\.\/([\w-]+)"/g)) {
            outputText = outputText.replaceAll(statement, `from "${await load(dependency)}"`);
        }
        loaded.set(name, `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
    }
    return loaded.get(name);
}
const {
    foldSearchText, textMatches, scoreFolded, scoreNames, scoreText, idMatches, matchesSearch, matchesEventSearch, musicTagMatches,
    liftSearchedId, unitOfQuery, buildCharacterSearchNames, SEARCHABLE_CHARACTER_IDS,
} = await import(await load("search-match"));
const { searchIndex, searchCharacters } = await import(await load("search-palette"));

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

test("simplified, traditional and Japanese characters are one character", () => {
    for (const [left, right] of [["樱", "桜"], ["櫻", "桜"], ["东云绘名", "東雲絵名"], ["晓山瑞希", "暁山瑞希"], ["群青赞歌", "群青讃歌"], ["龙", "竜"]]) {
        assert.equal(foldSearchText(left), foldSearchText(right), `${left} ${right}`);
    }
    assert.ok(textMatches("千本桜", "千本樱"));
});

test("a number stands for itself and short letters start a word", () => {
    assert.ok(textMatches("Disco No.39", "39"));
    assert.ok(textMatches("Happy Birthday！！2026", "2026"));
    assert.ok(textMatches("25時の情熱", "25"));
    assert.ok(!textMatches("1396", "39"));
    assert.ok(textMatches("mzk7", "mzk"));
    assert.ok(textMatches("东云绘名代弟从vbs", "vbs"));
    assert.ok(!textMatches("/news", "ws"));
    assert.ok(!textMatches("Shadow Shadow", "ws"));
});

test("an item goes by its own number only when the search is a number", () => {
    assert.ok(idMatches(25, "25") && idMatches(25, "#25") && idMatches(25, "２５"));
    assert.ok(!idMatches(25, "25时") && !idMatches(25, "125"));
});

test("names of the same thing find each other", () => {
    assert.ok(textMatches("扭蛋", "卡池"));
    assert.ok(textMatches("Happy Birthday！！2026", "生日"));
    assert.ok(textMatches("[终章]连接世界活动支援招募", "世界连结"));
    assert.ok(textMatches("ブルームフェスティバルガチャ", "bfes"));
    assert.ok(!textMatches("ロキ", "卡池"));
    assert.equal(scoreText("ブルームフェスティバルガチャ", "bfes"), 2);
});

test("units go by their names, nicknames and short forms", () => {
    for (const [query, unit] of [["25时", "school_refusal"], ["25時", "school_refusal"], ["ニーゴ", "school_refusal"], ["レオニ", "light_sound"], ["Leo/need", "light_sound"],
        ["mmj", "idol"], ["ビビバス", "street"], ["ws", "theme_park"], ["虚拟歌手", "piapro"], ["ロキ", null], ["25", null]]) {
        assert.equal(unitOfQuery(query), unit, query);
    }
    assert.ok(textMatches("レオニの温度", "leoneed"));
    assert.ok(musicTagMatches("light_music_club", "ln"));
    assert.ok(!musicTagMatches("other", "ln"));
});

test("every word of a search has to be somewhere on the item", () => {
    const also = (word) => word === "瑞希";
    assert.ok(matchesSearch("瑞希 生日", ["Happy Birthday！！2026"], { also }));
    assert.ok(!matchesSearch("瑞希 生日", ["重なる想いと過去"], { also }));
    assert.ok(matchesSearch("tell your", ["Tell Your World"]));
    assert.ok(matchesSearch("  ", []));
    assert.ok(matchesSearch("39", ["ロキ"], { id: 39 }));
    assert.ok(!matchesSearch("39みゅーじっく", ["ロキ"], { id: 39 }));
});

test("an event is found by its unit and as a World Link", () => {
    const event = { id: 25, name: "囚われのマリオネット", eventType: "marathon", unit: "school_refusal" };
    assert.ok(matchesEventSearch("25时", event));
    assert.ok(!matchesEventSearch("25时", { ...event, unit: "idol" }));
    assert.ok(matchesEventSearch("世界连结", { ...event, eventType: "world_bloom" }));
    assert.ok(!matchesEventSearch("世界连结", event));
});

test("the searched number comes first and nothing else moves", () => {
    const items = [{ id: 399 }, { id: 331 }, { id: 39 }, { id: 1 }];
    assert.deepEqual(liftSearchedId(items, "39").map((item) => item.id), [39, 399, 331, 1]);
    assert.equal(liftSearchedId(items, "ロキ"), items);
});

const INDEX = [
    { g: "cards", id: 1450, n: "Happy Birthday！！2026", c: 20 },
    { g: "cards", id: 1515, n: "変わり続ける『私』へ", c: 9, k: ["扉の先に待つのは", "消えない約束", "不会消失的约定"] },
    { g: "cards", id: 900, n: "ミクの贈り物", c: 21, u: "school_refusal" },
    { g: "music", id: 52, n: "potatoになっていく" },
    { g: "music", id: 409, n: "25時の情熱" },
    { g: "music", id: 331, n: "39" },
    { g: "music", id: 110, n: "千本桜" },
    { g: "music", id: 39, n: "ロキ" },
    { g: "mysekai", id: 1, n: "瑞希のカラールーム" },
    { g: "gacha", id: 2, n: "[暁山瑞希]HAPPY BIRTHDAY2026ガチャ" },
    { g: "events", id: 9, n: "迷い子の手を引く、そのさきは", u: "school_refusal" },
];
const context = {
    musicAliases: new Map([[52, ["晓山瑞希", "晓山瑞希诱捕器"]], [409, ["25时"]], [110, ["樱"]]]),
    characterNames: buildCharacterSearchNames((id) => id === 20 ? ["晓山瑞希", "瑞希"] : []),
    unitOfCharacter: (id) => id > 20 ? "piapro" : id > 16 ? "school_refusal" : "street",
};
const found = (query) => searchIndex(query, INDEX, context).map(({ group, hits }) => [group, hits.map((hit) => hit.id)]);

test("asking for a character leads with their cards, not with songs nicknamed after them", () => {
    assert.deepEqual(found("晓山瑞希"), [["cards", [1450]], ["gacha", [2]], ["music", [52]]]);
    assert.deepEqual(found("瑞希"), [["cards", [1450]], ["mysekai", [1]], ["gacha", [2]], ["music", [52]]]);
    assert.deepEqual(searchCharacters("瑞希", context), [20]);
    assert.deepEqual(found("晓山"), [["cards", [1450]], ["gacha", [2]], ["music", [52]]]);
});

test("a common word leads with the kind of thing it asks for", () => {
    assert.deepEqual(found("卡池"), [["gacha", [2]]]);
    assert.deepEqual(found("生日"), [["cards", [1450]], ["gacha", [2]]]);
    assert.equal(scoreNames(context.characterNames.get(10), foldSearchText("an")), 0);
    assert.equal(scoreNames(context.characterNames.get(5), foldSearchText("an")), null);
});

test("the palette takes several words, units, skills and numbers", () => {
    assert.deepEqual(found("瑞希 生日"), [["cards", [1450]], ["gacha", [2]]]);
    // everything of the unit is equally an answer: the newest first
    assert.deepEqual(found("25时"), [["cards", [1450, 900]], ["events", [9]], ["music", [409]]]);
    assert.deepEqual(found("不会消失的约定"), [["cards", [1515]]]);
    assert.equal(searchIndex("不会消失的约定", INDEX, context)[0].hits[0].matchedText, "不会消失的约定");
    assert.deepEqual(found("39"), [["music", [331, 39]]]);
    assert.deepEqual(found("櫻"), [["music", [110]]]);
    assert.deepEqual(found("没有这个"), []);
});
