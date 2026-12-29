/**
 * The sizes and the steps of the depth of field (src/lib/mv/core/dofSteps.ts). The expected
 * values follow the game's `SekaiPostProcessPass`, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-dof-steps.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { mvDofHalf, mvDofHalfTexel, mvDofOffsets } from "../src/lib/mv/core/dofSteps.ts";

const fround = Math.fround;

test("the blurs go on at half the small picture, what is left over of an odd side dropped", () => {
    assert.deepEqual([256, 455, 144, 3, 2, 1].map(mvDofHalf), [128, 227, 72, 1, 1, 1]);
});

test("the passes that make a picture smaller are told the size of a pixel of the half picture", () => {
    // Of half the small picture as a number, whether or not there is such a picture: 227.5 pixels across for 455.
    assert.deepEqual([...mvDofHalfTexel(new Float32Array(2), 455, 256)], [fround(1 / 227.5), fround(1 / 128)]);
    assert.deepEqual([...mvDofHalfTexel(new Float32Array(2), 512, 256)], [1 / 256, 1 / 128]);
});

test("a blur samples as far apart up and down as across, by the height of the small picture", () => {
    const up = new Float32Array(2), across = new Float32Array(2);
    mvDofOffsets(up, across, 512, 256);
    // 1.75 pixels of a picture twice as high, and the same distance across a picture twice as wide as high.
    assert.deepEqual([[...up], [...across]], [[0, 1.75 / 512], [1.75 / 1024, 0]]);
    mvDofOffsets(up, across, 455, 256);
    assert.deepEqual([...up], [0, 1.75 / 512]);
    assert.equal(across[1], 0);
    assert.ok(Math.abs(across[0] - 1.75 / (2 * 455)) < 1e-9, `${across[0]}`);
    // In numbers of 32 bits, as the game works it out.
    assert.equal(across[0], fround(fround(fround(1.75) / fround(455 / 256)) * fround(1 / 512)));
});
