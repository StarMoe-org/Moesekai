/**
 * The hash that names what an animation clip binds (src/lib/mv/core/hash.ts) and the Euler angles
 * of its rotation curves (src/lib/mv/core/rotation.ts).
 * Run with: node --experimental-strip-types --test tests/mv-hash.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";

import { crc32, crc32Bytes } from "../src/lib/mv/core/hash.ts";
import { eulerToQuaternion, MV_ROTATION_ORDER_ZXY } from "../src/lib/mv/core/rotation.ts";

test("crc32 gives the check values of CRC-32", () => {
    assert.equal(crc32(""), 0);
    assert.equal(crc32("123456789"), 0xcbf43926);
    assert.equal(crc32("The quick brown fox jumps over the lazy dog"), 0x414fa339);
    assert.equal(crc32Bytes(new Uint8Array([0])), 0xd202ef8d);
});

test("crc32 hashes the UTF-8 bytes of a name, and is never negative", () => {
    const names = [
        "Position/PositionOffset/Hip", "field of view", "rimColor.r", "BS_eye.eye_close", "m_IsActive",
        "初音ミク/髪", "café", "\u{1f3a4} stage", "a".repeat(1000),
    ];
    for (const name of names) {
        const hash = crc32(name);
        assert.equal(hash, zlib.crc32(Buffer.from(name, "utf8")), name);
        assert.ok(hash >= 0 && Number.isInteger(hash), name);
    }
    // A name beyond ASCII hashes differently by its UTF-16 code units, which is what Unity does not do.
    const units = Uint8Array.from("café", character => character.charCodeAt(0));
    assert.notEqual(crc32("café"), crc32Bytes(units));
});

const radians = degrees => degrees * Math.PI / 180;
const multiply = (a, b) => a.map((row, i) => row.map((_, j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));
/** The matrix of a rotation about one axis, for column vectors. */
const about = (axis, degrees) => {
    const c = Math.cos(radians(degrees)), s = Math.sin(radians(degrees));
    if (axis === "x") return [[1, 0, 0], [0, c, -s], [0, s, c]];
    if (axis === "y") return [[c, 0, s], [0, 1, 0], [-s, 0, c]];
    return [[c, -s, 0], [s, c, 0], [0, 0, 1]];
};
const matrixOf = ([x, y, z, w]) => [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
];
/** Unity's rotation orders: the axes from the rotation applied first to the one applied last. */
const ORDERS = ["xyz", "xzy", "yzx", "yxz", "zxy", "zyx"];
const ANGLES = [[30, 45, 60], [-82.07, 0, 0], [0, 285, -35], [170, -95, 200], [12.5, -0.25, 359], [90, 90, 90], [0, 0, 0]];

test("eulerToQuaternion composes the rotations in the order the binding names", () => {
    for (const [order, axes] of ORDERS.entries()) {
        for (const angles of ANGLES) {
            const byAxis = { x: angles[0], y: angles[1], z: angles[2] };
            // The rotation applied first is the rightmost factor.
            let expected = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            for (const axis of axes) expected = multiply(about(axis, byAxis[axis]), expected);
            const q = [0, 0, 0, 0];
            eulerToQuaternion(angles[0], angles[1], angles[2], order, q);
            assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-12, `order ${order} ${angles}: a unit quaternion`);
            const actual = matrixOf(q);
            for (let i = 0; i < 3; i++) {
                for (let j = 0; j < 3; j++) {
                    assert.ok(Math.abs(actual[i][j] - expected[i][j]) < 1e-12, `order ${order} ${angles}: element ${i},${j}`);
                }
            }
        }
    }
});

test("eulerToQuaternion: Unity's default order is about Z, then X, then Y", () => {
    const q = new Float32Array(8);
    eulerToQuaternion(90, 0, 0, MV_ROTATION_ORDER_ZXY, q, 4);
    assert.deepEqual([...q.subarray(0, 4)], [0, 0, 0, 0], "writes at the offset only");
    assert.deepEqual([...q.subarray(4)], [Math.fround(Math.SQRT1_2), 0, 0, Math.fround(Math.SQRT1_2)]);
    // Quaternion.Euler(x, y, z) is Ry · Rx · Rz.
    const zxy = [0, 0, 0, 0];
    eulerToQuaternion(0, 90, 90, MV_ROTATION_ORDER_ZXY, zxy);
    const m = matrixOf(zxy);
    const expected = multiply(about("y", 90), multiply(about("x", 0), about("z", 90)));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(m[i][j] - expected[i][j]) < 1e-12);
    // An order that is not one of the six is read as the default.
    const fallback = [0, 0, 0, 0], standard = [0, 0, 0, 0];
    eulerToQuaternion(10, 20, 30, 9, fallback);
    eulerToQuaternion(10, 20, 30, MV_ROTATION_ORDER_ZXY, standard);
    assert.deepEqual(fallback, standard);
});
