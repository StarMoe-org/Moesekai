import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
    characterUnitToBaseId,
    characterUnitToUnit,
    computeSubMaskNineSlice,
    getSingleWordStrokeColor,
    getUnitVirtualSingerId,
    HONOR_MEDAL_BOX,
    resolveOfficialWordStemAndSuffix,
    SINGLE_HONOR_WORD_STROKE_COLORS,
    VIRTUAL_SINGER_ROMAJI,
} from "../src/lib/honor-maker/constants.ts";
import {
    euclideanDistanceTransform2D,
    offsetHighresMask,
    resolveEffectiveWordStyle,
    sealThinHoles,
    splitWordLines,
} from "../src/lib/honor-maker/word-math.ts";
import { stripWhiteOutlinePixels } from "../src/lib/honor-maker/blank-stamp.ts";
import { normalizeSavedPreset, parseSavedPresetsArray } from "../src/lib/honor-maker/storage.ts";

describe("honor-maker constants & character unit mapping", () => {
    it("maps all 56 character units to base character 1..26 and expected unit", () => {
        assert.equal(characterUnitToBaseId(1), 1);
        assert.equal(characterUnitToBaseId(21), 21);
        assert.equal(characterUnitToBaseId(27), 21); // L/n MIKU
        assert.equal(characterUnitToBaseId(31), 21); // 25h MIKU
        assert.equal(characterUnitToBaseId(56), 26); // 25h KAITO

        assert.equal(characterUnitToUnit(27), "light_sound");
        assert.equal(characterUnitToUnit(31), "school_refusal");
        assert.equal(getUnitVirtualSingerId(21, "school_refusal"), 31);
        assert.equal(getUnitVirtualSingerId(26, "street"), 54);
    });

    it("provides per-character stroke colors for all 26 characters and uppercase VS names", () => {
        assert.equal(Object.keys(SINGLE_HONOR_WORD_STROKE_COLORS).length, 26);
        assert.equal(getSingleWordStrokeColor(21), "#119988");
        assert.deepEqual(Object.values(VIRTUAL_SINGER_ROMAJI), [
            "MIKU",
            "RIN",
            "LEN",
            "LUKA",
            "MEIKO",
            "KAITO",
        ]);
        assert.deepEqual(HONOR_MEDAL_BOX.main, { x: 0, y: 0, width: 64, height: 72 });
        assert.deepEqual(HONOR_MEDAL_BOX.sub, { x: 0, y: 0, width: 52, height: 58 });
    });
});

describe("honor-maker 9-slice mask & official word regex", () => {
    it("computes exact horizontal 9-slice for 104x80 -> 180x80 sub mask", () => {
        const s = computeSubMaskNineSlice(104, 180);
        assert.equal(s.leftWidth, 52);
        assert.equal(s.midX, 52);
        assert.equal(s.midWidth, 76);
        assert.equal(s.rightSrcX, 52);
        assert.equal(s.rightDstX, 128);
        assert.equal(s.rightWidth, 52);
        assert.equal(s.stretchColX, 51);
    });

    it("never strips _02 oshi index from single-character honor_word_21_02", () => {
        const oshiStem = resolveOfficialWordStemAndSuffix("honor_word_21_02", "single", "highest", null);
        assert.equal(oshiStem.stem, "honor_word_21_02");
        assert.equal(oshiStem.suffix, "04");

        const fullSingle = resolveOfficialWordStemAndSuffix("honor_word_21_02_01", "single", "high", null);
        assert.equal(fullSingle.stem, "honor_word_21_02");
        assert.equal(fullSingle.suffix, "03");

        const bonds = resolveOfficialWordStemAndSuffix("honorname_0102_01_02", "bonds", "highest", null);
        assert.equal(bonds.stem, "honorname_0102_01");
        assert.equal(bonds.suffix, "03");

        const bondsDefault = resolveOfficialWordStemAndSuffix("honorname_0102_default_0102_01", "bonds", "middle", null);
        assert.equal(bondsDefault.stem, "honorname_0102_default_0102");
        assert.equal(bondsDefault.suffix, "02");
    });
});

describe("honor-maker word engine algorithms", () => {
    const monoMeasure = (line) => Array.from(line).length * 20;

    it("preserves Leo/need slash while breaking other slashes and newlines", () => {
        assert.deepEqual(splitWordLines("Leo/need", 200, monoMeasure), ["Leo/need"]);
        assert.deepEqual(splitWordLines("Line1\nLine2\nLine3", 200, monoMeasure), ["Line1", "Line2"]);
        assert.deepEqual(splitWordLines("HELLO/WORLD", 300, monoMeasure), ["HELLO", "WORLD"]);
    });

    it("resolves auto styles for bonds vs single layout modes", () => {
        assert.equal(resolveEffectiveWordStyle("auto", "highest", "single"), "star");
        assert.equal(resolveEffectiveWordStyle("auto", "highest", "bonds"), "flower");
        assert.equal(resolveEffectiveWordStyle("auto", "low", "single"), "normal");
        assert.equal(resolveEffectiveWordStyle("auto", "middle", "bonds"), "feather");
    });

    it("computes exact 2D Euclidean distance transform and morphological offset", () => {
        const w = 9;
        const h = 9;
        const mask = new Uint8Array(w * h);
        // 3x3 square in center
        for (let y = 3; y <= 5; y++) {
            for (let x = 3; x <= 5; x++) mask[y * w + x] = 255;
        }
        const bin = new Uint8Array(w * h);
        for (let i = 0; i < mask.length; i++) bin[i] = mask[i] > 127 ? 1 : 0;
        const edt = euclideanDistanceTransform2D(bin, w, h);
        // Center pixel (4, 4) is distance 2 from nearest 0 pixel
        assert.equal(edt[4 * w + 4], 2);
        // Edge pixel (3, 4) is distance 1 from nearest 0 pixel
        assert.equal(edt[4 * w + 3], 1);

        const eroded = offsetHighresMask(mask, w, h, -1.0);
        assert.equal(eroded[4 * w + 4], 255);
        assert.equal(eroded[4 * w + 3], 0);

        const dilated = offsetHighresMask(mask, w, h, 1.0);
        assert.equal(dilated[2 * w + 4], 255);
        assert.equal(dilated[0], 0);
    });

    it("seals small interior holes while keeping large holes open", () => {
        const w = 15;
        const h = 15;
        const mask = new Uint8Array(w * h);
        // Solid 9x9 ring with 1x1 tiny hole at center (7, 7)
        for (let y = 3; y <= 11; y++) {
            for (let x = 3; x <= 11; x++) mask[y * w + x] = 255;
        }
        mask[7 * w + 7] = 0;

        const sealed = sealThinHoles(mask, w, h, 1);
        assert.equal(sealed[7 * w + 7], 255);
        assert.equal(sealed[0], 0);
    });
});

describe("honor-maker blank-stamp white outline stripper", () => {
    it("strips outer white border from top/left/right without invading bottom-touching white clothes", () => {
        const w = 7;
        const h = 7;
        const rgba = new Uint8ClampedArray(w * h * 4);
        const setPx = (x, y, r, g, b, a) => {
            const o = (y * w + x) * 4;
            rgba[o] = r;
            rgba[o + 1] = g;
            rgba[o + 2] = b;
            rgba[o + 3] = a;
        };

        // Top row pure white outer border
        for (let x = 0; x < w; x++) setPx(x, 0, 255, 255, 255, 255);
        // Colored body perimeter at row 1..6, cols 1..5
        for (let y = 1; y < h; y++) {
            for (let x = 1; x <= 5; x++) setPx(x, y, 50, 180, 170, 255);
        }
        // White collar touching ONLY bottom edge (y=6, x=3) enclosed by colored body
        setPx(3, 6, 255, 255, 255, 255);
        setPx(3, 5, 255, 255, 255, 255);

        const res = stripWhiteOutlinePixels(rgba, w, h);
        // Top outer white must be removed
        assert.equal(res.data[(0 * w + 3) * 4 + 3], 0);
        // Bottom white collar must be preserved (bottom edge is never seeded)
        assert.equal(res.data[(6 * w + 3) * 4 + 3], 255);
        assert.equal(res.data[(5 * w + 3) * 4 + 3], 255);
    });
});

describe("honor-maker preset normalization & import validation", () => {
    it("rejects malformed presets missing mode payload or required identity fields", () => {
        assert.equal(normalizeSavedPreset(null), null);
        assert.equal(normalizeSavedPreset({ id: "p1", name: "Broken", mode: "bonds" }), null);
        assert.equal(normalizeSavedPreset({ id: "p2", name: "Broken", mode: "custom", custom: null }), null);
        assert.equal(normalizeSavedPreset({ id: "", name: "No ID", mode: "bonds", bonds: {} }), null);
    });

    it("hydrates partial legacy presets with defaults so nested objects are never undefined", () => {
        const result = parseSavedPresetsArray([
            {
                id: "legacy-bonds",
                name: "Old Bonds",
                mode: "bonds",
                bonds: {
                    rarity: "highest",
                    word: { text: "Custom Text" },
                },
            },
            {
                id: "legacy-custom",
                name: "Old Custom",
                mode: "custom",
                custom: {
                    bg_character_id: 21,
                    sprite: { enabled: true },
                },
            },
            { id: "bad", name: "Missing payload", mode: "custom" },
        ]);

        assert.equal(result.length, 2);
        assert.equal(result[0].bonds?.rarity, "highest");
        assert.equal(result[0].bonds?.word.text, "Custom Text");
        assert.equal(result[0].bonds?.left.character_unit_id, 1);
        assert.equal(result[0].bonds?.right.character_unit_id, 2);

        assert.equal(result[1].custom?.bg_character_id, 21);
        assert.equal(result[1].custom?.sprite.enabled, true);
        assert.equal(result[1].custom?.secondary_sprite.enabled, false);
        assert.equal(typeof result[1].custom?.word.stroke_color, "string");
    });
});
