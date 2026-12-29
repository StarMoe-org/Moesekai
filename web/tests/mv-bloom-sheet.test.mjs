/**
 * The small picture post-processing works on and the sheet of its glow
 * (src/lib/mv/core/bloomSheet.ts). The expected values follow the game's `BloomExtension`, worked
 * out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-bloom-sheet.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_BLOOM_LEVELS, MV_POST_HEIGHT, mvBloomScatterWeight, mvBloomSheet, mvPostWidth } from "../src/lib/mv/core/bloomSheet.ts";

/** A level's place on the sheet in pixels from its bottom left: left, bottom, right, top. */
const pixels = (sheet, level) => [(level.x + 1) / 2 * sheet.width, (level.y + 1) / 2 * sheet.height, (level.x + level.w + 1) / 2 * sheet.width, (level.y + level.h + 1) / 2 * sheet.height];
const near = (actual, expected, tolerance = 0.01) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < tolerance, `${i}: ${value} for ${expected[i]}`));
const pairs = values => Array.from({ length: values.length / 2 }, (_, i) => [values[i * 2], values[i * 2 + 1]]);

test("the small picture is 256 pixels high and as wide as the frame's proportions make it", () => {
    assert.equal(MV_POST_HEIGHT, 256);
    assert.deepEqual([[1280, 720], [1920, 1080], [720, 1280], [1000, 400], [640, 640]].map(([width, height]) => mvPostWidth(width, height)), [455, 455, 144, 640, 256]);
    // Halfway between two widths it is the even one.
    assert.deepEqual([[1, 512], [3, 512], [5, 512], [7, 512]].map(([width, height]) => mvPostWidth(width, height)), [0, 2, 2, 4]);
});

test("the sheet has the seven sizes of the glow apart from one another", () => {
    const sheet = mvBloomSheet(455, 256);
    assert.equal(MV_BLOOM_LEVELS, 7);
    // Each size half the one before, with what is left over dropped.
    assert.deepEqual(sheet.levels.map(level => [level.width, level.height]), [[455, 256], [227, 128], [113, 64], [56, 32], [28, 16], [14, 8], [7, 4]]);
    // The largest and seven pixels to either side; the largest, the second and seven pixels four times over.
    assert.deepEqual([sheet.width, sheet.height], [469, 412]);
    const places = sheet.levels.map(level => pixels(sheet, level));
    // The largest at the bottom left, the second above it, the others to the right of the second; the room between is a little over seven pixels.
    const expected = [
        [0, 0, 455, 256], [0, 267.27, 227, 395.27], [234.22, 267.27, 347.22, 331.27], [234.22, 342.53, 290.22, 374.53],
        [354.43, 267.27, 382.43, 283.27], [389.65, 267.27, 403.65, 275.27], [389.65, 286.53, 396.65, 290.53],
    ];
    places.forEach((place, i) => near(place, expected[i]));
    // Each is on the sheet in its own pixels, and no two are nearer than the blur reaches.
    places.forEach((place, i) => {
        near([place[2] - place[0], place[3] - place[1]], [sheet.levels[i].width, sheet.levels[i].height]);
        assert.ok(place[0] >= 0 && place[1] >= 0 && place[2] <= sheet.width && place[3] <= sheet.height, `level ${i} is on the sheet`);
        for (let j = 0; j < i; j++) {
            const other = places[j];
            const apart = Math.max(place[0] - other[2], other[0] - place[2], place[1] - other[3], other[1] - place[3]);
            assert.ok(apart >= 7, `levels ${j} and ${i} are ${apart} pixels apart`);
        }
    });
});

test("the two meshes of the sheet are the game's, down to the size they never draw", () => {
    const sheet = mvBloomSheet(455, 256);
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]], whole = [[0, 1], [1, 1], [1, 0], [0, 0]];
    for (const mesh of [sheet.toSheet, sheet.fromSheet]) {
        assert.deepEqual([mesh.positions.length, mesh.uvs.length, mesh.marks.length, mesh.indices.length], [32 * 3, 32 * 2, 32 * 2, 48]);
        // A quad over everything, and one for each size that is made of the vertices of the size before: the first twice, the last never.
        assert.deepEqual([...mesh.indices], [0, 0, 1, 2, 3, 4, 5, 6].flatMap(quad => [0, 1, 2, 0, 2, 3].map(corner => corner + quad * 4)));
        assert.ok([...mesh.indices].every(index => index < 28));
        // No vertex is off the plane the programs draw in.
        assert.ok(mesh.positions.every((value, i) => i % 3 !== 2 || value === 0));
    }
    const positions = mesh => Array.from({ length: 32 }, (_, i) => [mesh.positions[i * 3], mesh.positions[i * 3 + 1]]);
    const quads = values => Array.from({ length: 8 }, (_, i) => values.slice(i * 4, i * 4 + 4));
    const cornersOf = level => [[level.x, level.y + level.h], [level.x + level.w, level.y + level.h], [level.x + level.w, level.y], [level.x, level.y]];

    // Onto the sheet: the quad over everything reads nothing, and each size is read whole into its place.
    const to = { positions: quads(positions(sheet.toSheet)), uvs: quads(pairs(sheet.toSheet.uvs)), marks: quads(pairs(sheet.toSheet.marks)) };
    assert.deepEqual([to.positions[0], to.uvs[0], to.marks[0]], [corners, whole, [[0, 0], [0, 0], [0, 0], [0, 0]]]);
    sheet.levels.forEach((level, i) => {
        near(to.positions[i + 1].flat(), cornersOf(level).flat(), 1e-6);
        assert.deepEqual([to.uvs[i + 1], to.marks[i + 1]], [whole, [[i, 1], [i, 1], [i, 1], [i, 1]]]);
    });

    // From the sheet: the quad over everything empties what is drawn to, and each place is read over everything.
    const from = { positions: quads(positions(sheet.fromSheet)), uvs: quads(pairs(sheet.fromSheet.uvs)), marks: quads(pairs(sheet.fromSheet.marks)) };
    assert.deepEqual([from.positions[0], from.uvs[0], from.marks[0]], [corners, whole, [[0, 1], [0, 1], [0, 1], [0, 1]]]);
    sheet.levels.forEach((level, i) => {
        assert.deepEqual([from.positions[i + 1], from.marks[i + 1]], [corners, [[i, 0], [i, 0], [i, 0], [i, 0]]]);
        near(from.uvs[i + 1].flat(), cornersOf(level).flat().map(value => value * 0.5 + 0.5), 1e-6);
    });
    // The largest is read from the bottom left of the sheet, 455 of 469 pixels across and 256 of 412 up.
    near(from.uvs[1].flat(), [0, 256 / 412, 455 / 469, 256 / 412, 455 / 469, 0, 0, 0], 1e-6);
});

test("a sheet for a narrow picture still has its sizes", () => {
    const sheet = mvBloomSheet(144, 256);
    assert.deepEqual([sheet.width, sheet.height], [158, 412]);
    assert.deepEqual(sheet.levels.map(level => [level.width, level.height]), [[144, 256], [72, 128], [36, 64], [18, 32], [9, 16], [4, 8], [2, 4]]);
    sheet.levels.forEach((level, i) => {
        const place = pixels(sheet, level);
        assert.ok(place[0] >= 0 && place[1] >= 0 && place[2] <= sheet.width + 1e-3 && place[3] <= sheet.height + 1e-3, `level ${i}: ${place}`);
    });
});

test("the sizes of the glow are weighed so that together they are as strong however far it reaches", () => {
    // One over the sum of the seven factors, each a hundredth: 1 + 2 + 4 + ... + 64 for a glow that doubles.
    near([mvBloomScatterWeight(2), mvBloomScatterWeight(1), mvBloomScatterWeight(0), mvBloomScatterWeight(1.2)], [100 / 127, 100 / 7, 100, 100 / ((1.2 ** 7 - 1) / 0.2)], 1e-4);
});
