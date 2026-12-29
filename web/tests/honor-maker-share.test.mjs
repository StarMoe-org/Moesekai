import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
    canonicalizeHonorConfig,
    computeCustomHonorFingerprint,
    normalizeSavedPreset,
    recipeHasLocalUploadAssets,
    upsertCustomHonorEntry,
} from "../src/lib/honor-maker/storage.ts";
import {
    decodeCustomHonorsParam,
    encodeCustomHonorsParam,
} from "../src/lib/honor-maker/share.ts";
import {
    DEFAULT_BONDS_CONFIG,
    DEFAULT_CUSTOM_CONFIG,
    cloneConfig,
} from "../src/lib/honor-maker/types.ts";

describe("honor maker shared custom-honor library", () => {
    it("deduplicates identical recipes and refreshes their position without changing id", () => {
        const firstRecipe = { mode: "bonds", config: cloneConfig(DEFAULT_BONDS_CONFIG) };
        const secondRecipe = {
            mode: "custom",
            config: { ...cloneConfig(DEFAULT_CUSTOM_CONFIG), word: { ...DEFAULT_CUSTOM_CONFIG.word, text: "ミク推し" } },
        };

        const r1 = upsertCustomHonorEntry([], firstRecipe, { name: "最初" });
        assert.equal(r1.list.length, 1);

        const r2 = upsertCustomHonorEntry(r1.list, secondRecipe, { name: "2つ目" });
        assert.equal(r2.list.length, 2);
        assert.equal(r2.list[0].id, r2.entry.id);

        // Same config with different slot / scale_out and a different display name must dedupe.
        const sameDesign = {
            mode: "bonds",
            config: { ...cloneConfig(DEFAULT_BONDS_CONFIG), slot: "sub", scale_out: 4 },
        };
        const r3 = upsertCustomHonorEntry(r2.list, sameDesign, { name: "再保存" });
        assert.equal(r3.list.length, 2);
        assert.equal(r3.list[0].id, r1.entry.id);
        assert.equal(r3.entry.id, r1.entry.id);
        assert.equal(r3.entry.name, "再保存");
        assert.equal(r3.entry.bonds.slot, "main");
        assert.equal(r3.entry.bonds.scale_out, 2);
    });

    it("caps the library size to the configured limit and drops the oldest entries", () => {
        let list = [];
        for (let i = 0; i < 35; i++) {
            const cfg = cloneConfig(DEFAULT_CUSTOM_CONFIG);
            cfg.word.text = `称号 ${i}`;
            list = upsertCustomHonorEntry(list, { mode: "custom", config: cfg }, { max: 30 }).list;
        }
        assert.equal(list.length, 30);
        assert.equal(list[0].custom.word.text, "称号 34");
        assert.equal(list[29].custom.word.text, "称号 5");
    });

    it("normalizes legacy presets without updatedAt", () => {
        const legacy = {
            id: "old-1",
            name: "旧预设",
            mode: "custom",
            createdAt: 1700000000000,
            custom: { word: { text: "テスト" } },
        };
        const normalized = normalizeSavedPreset(legacy);
        assert.ok(normalized);
        assert.equal(normalized.updatedAt, 1700000000000);
        assert.equal(normalized.custom.word.text, "テスト");
        assert.ok(normalized.custom.sprite);
    });

    it("detects local uploaded images in both bonds and custom recipes", () => {
        const cleanBonds = cloneConfig(DEFAULT_BONDS_CONFIG);
        assert.equal(recipeHasLocalUploadAssets({ mode: "bonds", config: cleanBonds }), false);

        const uploadBonds = cloneConfig(DEFAULT_BONDS_CONFIG);
        uploadBonds.right.bg_upload_id = "abc.png";
        assert.equal(recipeHasLocalUploadAssets({ mode: "bonds", config: uploadBonds }), true);

        const uploadCustom = cloneConfig(DEFAULT_CUSTOM_CONFIG);
        uploadCustom.secondary_sprite.upload_id = "def.png";
        assert.equal(recipeHasLocalUploadAssets({ mode: "custom", config: uploadCustom }), true);
    });

    it("keeps fingerprints stable across output settings", () => {
        const a = { mode: "bonds", config: cloneConfig(DEFAULT_BONDS_CONFIG) };
        const b = { mode: "bonds", config: { ...cloneConfig(DEFAULT_BONDS_CONFIG), scale_out: 4, slot: "sub" } };
        assert.equal(computeCustomHonorFingerprint(a), computeCustomHonorFingerprint(b));
        assert.deepEqual(canonicalizeHonorConfig(b.config), a.config);
    });
});

describe("cHonor share link codec", () => {
    it("encodes and decodes three mixed slots with unicode text, preserving empty slots", async () => {
        const bonds = cloneConfig(DEFAULT_BONDS_CONFIG);
        bonds.word.text = "リンレン\n最高 ✨";
        bonds.word.offset_x = 12;
        const custom = cloneConfig(DEFAULT_CUSTOM_CONFIG);
        custom.word.text = "ミク推し / 気まぐれ";
        custom.show_medal = true;

        const slots = [{ mode: "bonds", config: bonds }, null, { mode: "custom", config: custom }];
        const encoded = await encodeCustomHonorsParam(slots);
        assert.ok(typeof encoded === "string" && encoded.length > 10);
        assert.doesNotMatch(encoded, /[\s/?#]/);

        const decoded = await decodeCustomHonorsParam(encoded);
        assert.ok(decoded);
        assert.equal(decoded.length, 3);
        assert.equal(decoded[0]?.mode, "bonds");
        assert.equal(decoded[1], null);
        assert.equal(decoded[2]?.mode, "custom");
        assert.equal(decoded[0].config.word.text, "リンレン\n最高 ✨");
        assert.equal(decoded[0].config.word.offset_x, 12);
        assert.equal(decoded[0].config.scale_out, 2);
        assert.equal(decoded[2].config.word.text, "ミク推し / 気まぐれ");
    });

    it("falls back to uncompressed base64url when CompressionStream is unavailable", async () => {
        const original = globalThis.CompressionStream;
        try {
            globalThis.CompressionStream = undefined;
            const custom = cloneConfig(DEFAULT_CUSTOM_CONFIG);
            custom.word.text = "Fallback Test テスト";
            const encoded = await encodeCustomHonorsParam([null, { mode: "custom", config: custom }, null]);
            assert.ok(encoded.startsWith("j1."));
            const decoded = await decodeCustomHonorsParam(encoded);
            assert.equal(decoded[1].config.word.text, "Fallback Test テスト");
        } finally {
            globalThis.CompressionStream = original;
        }
    });

    it("returns null for empty or corrupted input instead of throwing", async () => {
        assert.equal(await encodeCustomHonorsParam([null, null, null]), null);
        assert.equal(await decodeCustomHonorsParam(null), null);
        assert.equal(await decodeCustomHonorsParam(""), null);
        assert.equal(await decodeCustomHonorsParam("not-a-param"), null);
        assert.equal(await decodeCustomHonorsParam("z1.!!!invalid!!!"), null);
        // Valid base64url but not valid deflate bytes
        assert.equal(await decodeCustomHonorsParam("z1.aGVsbG8gd29ybGQ"), null);
        // Oversized input is rejected up front
        assert.equal(await decodeCustomHonorsParam("z1." + "A".repeat(40000)), null);
    });
});
