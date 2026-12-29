import assert from "node:assert/strict";

const { sekaiGachaOrigin, sekaiGachaUrl } = await import("../src/lib/sekaiGacha/config.ts");
const { playCommand, resetCostumeCommand, costumeCommand, hairTweakCommand, readStageMessage } = await import("../src/lib/sekaiGacha/protocol.ts");

// Default: the published build on the resource bucket.
for (const value of [undefined, "", "   "]) {
    if (value === undefined) delete process.env.NEXT_PUBLIC_SEKAI_GACHA_URL;
    else process.env.NEXT_PUBLIC_SEKAI_GACHA_URL = value;
    assert.match(sekaiGachaUrl(), /^https:\/\/assets\.pjsk\.moe\/sekai-extra-assets\/sekai-gacha\/[0-9a-z._-]+\/index\.html$/);
    assert.equal(sekaiGachaOrigin(), "https://assets.pjsk.moe");
}

process.env.NEXT_PUBLIC_SEKAI_GACHA_URL = " http://127.0.0.1:8765/index.html ";
assert.equal(sekaiGachaUrl(), "http://127.0.0.1:8765/index.html");
assert.equal(sekaiGachaOrigin(), "http://127.0.0.1:8765");

for (const value of [
    "http://assets.example.test/sekai-gacha/v1/index.html",
    "https://assets.example.test/sekai-gacha/v1/",
    "https://assets.example.test/sekai-gacha/v1/index.html?x=1",
    "https://assets.example.test/sekai-gacha/v1/index.html#",
    "https://assets.example.test/sekai-gacha/../index.html",
    "https://user:pass@assets.example.test/index.html",
    "HTTPS://assets.example.test/index.html",
    "not a URL",
]) {
    process.env.NEXT_PUBLIC_SEKAI_GACHA_URL = value;
    assert.throws(() => sekaiGachaUrl(), /sekai_gacha_config_invalid/, value);
}

// Commands carry 1–10 cards, each with its asset name, rarity, name and gacha phrase, plus the server and asset line.
const card = (assetbundleName, cardRarityType, prefix, gachaPhrase) => ({ assetbundleName, cardRarityType, prefix, gachaPhrase });
assert.deepEqual(
    playCommand([card("res001_no002", "rarity_2", "Leo/need", "-"), card("res006_no012", "rarity_birthday", "Happy Birthday！！", "プレゼント、持ちきれなくなっちゃった")], "jp"),
    { type: "sekai-gacha:play", cards: [
        { id: "res001_no002", rarity: "rarity_2", prefix: "Leo/need", phrase: "-" },
        { id: "res006_no012", rarity: "rarity_birthday", prefix: "Happy Birthday！！", phrase: "プレゼント、持ちきれなくなっちゃった" },
    ], region: "jp", assetSource: "main" },
);
assert.equal(playCommand([card("res001_no004", "rarity_4")], "jp", "backup").assetSource, "backup");
assert.equal(playCommand([card("res001_no004", "rarity_4")], "jp", "main").assetSource, "main");
// Text the stage would refuse is left out instead of failing the pull.
assert.deepEqual(
    playCommand([card("res001_no004", "rarity_4", "x".repeat(65), "a\nb")], "cn").cards,
    [{ id: "res001_no004", rarity: "rarity_4", prefix: undefined, phrase: undefined }],
);
assert.equal(playCommand([card("res001_no004", "rarity_4", "夜明け前の語らい", "们")], "cn").region, "cn");
assert.deepEqual(playCommand([card("res001_no004", "rarity_4")], "jp").cards, [{ id: "res001_no004", rarity: "rarity_4", prefix: undefined, phrase: undefined }]);
assert.throws(() => playCommand([], "jp"), /sekai_gacha_invalid_cards/);
assert.throws(() => playCommand(Array(11).fill(card("res001_no004", "rarity_4"))), /sekai_gacha_invalid_cards/);
assert.throws(() => playCommand([card("../evil", "rarity_4")]), /sekai_gacha_invalid_cards/);
// ★1 cards are not drawn from gachas and have no presentation.
assert.throws(() => playCommand([card("res001_no001", "rarity_1")]), /sekai_gacha_invalid_cards/);

// Stage messages.
assert.deepEqual(readStageMessage({ type: "sekai-gacha:loader", v: 1, progress: 1.5 }), { kind: "loader", progress: 1 });
assert.deepEqual(
    readStageMessage({ type: "sekai-gacha:state", v: 1, phase: "reveal", revealed: 3, total: 10, card: "res021_no008" }),
    { kind: "state", phase: "reveal", revealed: 3, total: 10, card: "res021_no008", error: undefined },
);
assert.equal(readStageMessage({ type: "sekai-gacha:state", v: 1, phase: "dancing", revealed: 0, total: 0 }), null);
assert.equal(readStageMessage({ type: "sekai-gacha:state", v: 1, phase: "tap", revealed: 0, total: 10 })?.phase, "tap");
assert.deepEqual(readStageMessage({ type: "sekai-gacha:state", v: 1, phase: "ready", revealed: -1, total: 99 }),
    { kind: "state", phase: "ready", revealed: 0, total: 0, card: undefined, error: undefined });
assert.deepEqual(readStageMessage({ type: "sekai-gacha:error", v: 1, code: "busy", message: "x" }), { kind: "rejected", code: "busy", message: "x" });
for (const data of [null, "sekai-gacha:state", { type: "sekai-gacha:state", v: 2, phase: "ready" }, { type: "moly", v: 1 }, { type: "sekai-gacha:play", v: 1 }]) {
    assert.equal(readStageMessage(data), null);
}

// Custom costume & hair-tweak commands.
assert.deepEqual(resetCostumeCommand(), { type: "sekai-gacha:costume", enabled: false });
const sampleCostume = costumeCommand({
    mode: "canonical",
    characterId: 1,
    unit: "light_sound",
    faceId: "01/0001",
    body: { modelUrl: "https://storage.pjsk.moe/jp/body/model.glb", textures: { "0": "https://storage.pjsk.moe/jp/body/texture/0.png" } },
    face: { modelUrl: "https://storage.pjsk.moe/jp/face/model.glb", textures: {} },
    skinColors: ["#FEF6EC", "#E4C5CC", "#CC98A3"],
    heightCm: 162,
    normalizeHeight: true,
    stripExtraCurves: true,
});
assert.equal(sampleCostume.type, "sekai-gacha:costume");
assert.equal(sampleCostume.enabled, true);
assert.equal(sampleCostume.mode, "canonical");
assert.deepEqual(
    hairTweakCommand({ fitBlend: 1, scaleX: 1.05, scaleY: 1, scaleZ: 1, offsetYMm: 2, offsetZMm: -1 }),
    { type: "sekai-gacha:hair-tweak", fitBlend: 1, scaleX: 1.05, scaleY: 1, scaleZ: 1, offsetYMm: 2, offsetZMm: -1 },
);

// Cross-origin capture & hotkey messages.
assert.deepEqual(
    readStageMessage({ type: "sekai-gacha:screenshot-result", v: 1, ok: true, dataUrl: "data:image/png;base64,AA==", width: 1280, height: 720 }),
    { kind: "screenshot-result", ok: true, dataUrl: "data:image/png;base64,AA==", width: 1280, height: 720, error: undefined },
);
assert.equal(readStageMessage({ type: "sekai-gacha:screenshot-result", v: 1, ok: true, dataUrl: "javascript:alert(1)" })?.dataUrl, undefined);
assert.deepEqual(
    readStageMessage({ type: "sekai-gacha:record-state", v: 1, recording: true, elapsedMs: 1234 }),
    { kind: "record-state", recording: true, elapsedMs: 1234 },
);
assert.deepEqual(readStageMessage({ type: "sekai-gacha:hotkey", v: 1, key: "r" }), { kind: "hotkey", key: "r" });
assert.equal(readStageMessage({ type: "sekai-gacha:hotkey", v: 1, key: "x" }), null);

console.log("sekai gacha tests passed");
