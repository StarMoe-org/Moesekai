/**
 * The rules of a character's materials (src/lib/mv/core/material.ts): the kind of a material from
 * its name, its render queue and stencil use by kind and place, and colour codes.
 * Run with: node --experimental-strip-types --test tests/mv-material.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { colorOfCode, materialType, stencilSetup } from "../src/lib/mv/core/material.ts";

test("a material's kind follows its name", () => {
    assert.equal(materialType("mtl_chr_00"), "Face");
    assert.equal(materialType("mtl_chr_eye_00"), "Eye");
    assert.equal(materialType("mtl_chr_Eyebrow_00"), "Eyebrow");
    assert.equal(materialType("mtl_chr_Eyelash_00"), "Eyelash");
    assert.equal(materialType("mtl_chr_ehl_00"), "EyeHighlight");
    assert.equal(materialType("mtl_chr_hair_00"), "Hair");
    assert.equal(materialType("mtl_bdy_00"), "Body");
    assert.equal(materialType("MTL_BDY_12"), "Body");
    assert.equal(materialType("mtl_chr_acc_03"), "Acc");
    // The numbered kinds are found anywhere in a name; the others are whole names.
    assert.equal(materialType("mtl_bdy_00 (Instance)"), "Body");
    assert.equal(materialType("mtl_chr_hair_01"), "Other");
    assert.equal(materialType("mtl_acc_00"), "Other");
    assert.equal(materialType(""), "Other");
});

test("eyes, brows and lashes mark the character's bit and draw again where it stands", () => {
    for (const [type, queue] of [["Eye", 2002], ["Eyebrow", 2001], ["Eyelash", 2001]]) {
        assert.deepEqual(stencilSetup(type, 3), {
            queue,
            base: { reference: 255, readMask: 255, writeMask: 8, comparison: 8, pass: 2 },
            overlay: { reference: 8, readMask: 8, writeMask: 8, comparison: 3, pass: 1 },
        });
    }
});

test("the hair is drawn last and leaves the character's bit standing", () => {
    assert.deepEqual(stencilSetup("Hair", 0), {
        queue: 2451,
        base: { reference: 0, readMask: 255, writeMask: 254, comparison: 8, pass: 2 },
        overlay: { reference: 0, readMask: 255, writeMask: 255, comparison: 0, pass: 0 },
    });
    assert.equal(stencilSetup("Hair", 7).base.writeMask, 127);
});

test("a place past the eight bits has none: it marks nothing, and its overlay is drawn everywhere", () => {
    for (const place of [8, 11, 25]) {
        assert.deepEqual(stencilSetup("Eye", place), {
            queue: 2002,
            base: { reference: 255, readMask: 255, writeMask: 0, comparison: 8, pass: 2 },
            overlay: { reference: 0, readMask: 0, writeMask: 0, comparison: 3, pass: 1 },
        });
        assert.equal(stencilSetup("Hair", place).base.writeMask, 255);
    }
    assert.equal(stencilSetup("Eyelash", 7).base.writeMask, 128);
});

test("every other material clears all bits and has no overlay", () => {
    for (const type of ["Face", "EyeHighlight", "Body", "Acc", "Other"]) {
        assert.deepEqual(stencilSetup(type, 5), {
            queue: 2000,
            base: { reference: 0, readMask: 255, writeMask: 255, comparison: 8, pass: 2 },
            overlay: { reference: 0, readMask: 255, writeMask: 255, comparison: 0, pass: 0 },
        });
    }
});

test("a colour code is a colour of bytes over 255", () => {
    assert.deepEqual(colorOfCode("#ff8000"), [1, 128 / 255, 0, 1]);
    assert.deepEqual(colorOfCode(" #FEF6EC "), [254 / 255, 246 / 255, 236 / 255, 1]);
    assert.deepEqual(colorOfCode("#00000080"), [0, 0, 0, 128 / 255]);
    for (const code of ["", "ff8000", "#ff80", "#ff80000", "#gg0000", "red"]) assert.equal(colorOfCode(code), null, code);
});
