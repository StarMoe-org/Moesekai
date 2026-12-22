import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.endsWith(".json")) return { ...nextResolve(specifier, context), importAttributes: { type: "json" } };
        if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
        return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    },
});
const { applyColourEffects, drawDeck, drawDistortions, drawTrainedArt, SeededRandom } = await import("../src/lib/guess-game.ts");

const cards = Array.from({ length: 400 }, (_, i) => ({ id: i + 1 }));
const ids = (list) => list.map(({ id }) => id);

test("a seed gives the same deck whatever the order of the list, without repeats", () => {
    const deck = ids(drawDeck(cards, new SeededRandom("abc123"), 10));
    assert.equal(new Set(deck).size, 10);
    assert.deepEqual(ids(drawDeck([...cards].reverse(), new SeededRandom("abc123"), 10)), deck);
    assert.notDeepEqual(ids(drawDeck(cards, new SeededRandom("abc124"), 10)), deck);
    assert.deepEqual(ids(cards).slice(0, 3), [1, 2, 3], "the list itself stays as it was");
});

test("every card has about the same chance of being drawn", () => {
    const seen = new Array(20).fill(0);
    const pool = cards.slice(0, 20);
    for (let game = 0; game < 2000; game++) for (const { id } of drawDeck(pool, new SeededRandom(`seed-${game}`), 10)) seen[id - 1]++;
    for (const times of seen) assert.ok(times > 850 && times < 1150, `drawn ${times} times of 1000`);
});

test("a short list gives all of it", () => {
    assert.deepEqual(ids(drawDeck(cards.slice(0, 3), new SeededRandom("x"), 10)).sort(), [1, 2, 3]);
});

const art = (over) => ({ cardRarityType: "rarity_4", specialTrainingPower1BonusFixed: 400, specialTrainingPower2BonusFixed: 400, specialTrainingPower3BonusFixed: 400, ...over });
const untrained = { specialTrainingPower1BonusFixed: 0, specialTrainingPower2BonusFixed: 0, specialTrainingPower3BonusFixed: 0 };
const drawn = (card) => new Set(Array.from({ length: 60 }, (_, i) => drawTrainedArt(card, new SeededRandom(`s${i}`))));

test("only pictures that exist are drawn", () => {
    assert.deepEqual([...drawn(art())].sort(), [false, true]);
    assert.deepEqual([...drawn(art({ cardRarityType: "rarity_birthday", ...untrained }))], [false]);
    assert.deepEqual([...drawn(art({ cardRarityType: "rarity_2", ...untrained }))], [false]);
    assert.deepEqual([...drawn(art({ ...untrained, initialSpecialTrainingStatus: "done" }))], [true]);
});

test("one to three effects, and never the empty one", () => {
    const counts = new Set();
    for (let i = 0; i < 300; i++) {
        const effects = drawDistortions(new SeededRandom(`e${i}`));
        assert.ok(effects.every(({ type }) => type !== "none"));
        assert.equal(new Set(effects.map(({ type }) => type)).size, effects.length);
        counts.add(effects.length);
    }
    assert.deepEqual([...counts].sort(), [0, 1, 2, 3]);
});

const paint = (rgb, effects) => {
    const data = new Uint8ClampedArray([...rgb, 200]);
    applyColourEffects(data, effects);
    assert.equal(data[3], 200, "opacity is kept");
    return [...data].slice(0, 3);
};
const types = (...list) => ({ distortions: list.map((type) => ({ type })) });

test("colour effects", () => {
    assert.deepEqual(paint([255, 0, 0], types("grayscale")), [54, 54, 54]);
    assert.deepEqual(paint([10, 20, 30], types("invert")), [245, 235, 225]);
    assert.deepEqual(paint([10, 20, 30], types("rgb-shuffle")), [20, 30, 10]);
    assert.deepEqual(paint([120, 120, 120], types("hue-rotate")), [120, 120, 120], "grey has no hue to turn");
    assert.deepEqual(paint([10, 20, 30], types("flip-h", "flip-v")), [10, 20, 30]);
    assert.deepEqual(paint([128, 128, 128], { vivid: true }), [128, 128, 128]);
    assert.deepEqual(paint([200, 100, 100], { vivid: true }), [243, 87, 87]);
});
