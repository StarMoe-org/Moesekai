/**
 * Clip binaries (src/lib/mv/core/clipBinary.ts): the layout, the order of the curves, and the
 * value of every kind of curve, against an evaluation written here from the specification
 * (sekai-exporter docs/spec/clip-binaries.md). All clips are made up for the test.
 * Run with: node --experimental-strip-types --test tests/mv-clip.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvClip, MV_VALUE_FLOAT, MV_VALUE_INTEGER, MV_VALUE_OBJECT } from "../src/lib/mv/core/clipBinary.ts";
import { MvFormatError } from "../src/lib/mv/core/config.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { bitsOf, encodeClip as encode, floatOf, word } from "./mv-helpers.mjs";

const FLOAT_MIN = -3.4028234663852886e38;
const f = Math.fround;
/** The value of a streamed curve of floats, as the specification states it: the last segment at or before the time, else the first. */
function streamedValue(frames, curve, time) {
    const t = f(time);
    const segments = frames.flatMap(([t0, ...keys]) => keys.filter(key => key[0] === curve).map(key => [f(t0), ...key.slice(1).map(f)]));
    if (segments.length === 0) return 0;
    const [t0, a, b, c, d] = segments.findLast(segment => segment[0] <= t) ?? segments[0];
    const delta = f(t - t0);
    return f(f(f(f(f(f(a * delta) + b) * delta) + c) * delta) + d);
}

function denseValue(dense, curve, time) {
    const samples = dense.samples.map(row => f(row[curve]));
    if (samples.length === 0) return 0;
    const last = samples.length - 1;
    const position = Math.max(f(f(f(time) - f(dense.beginTime)) * f(dense.sampleRate)), 0);
    const lower = Math.min(Math.floor(position), last), upper = Math.min(lower + 1, last);
    const fraction = Math.min(Math.max(f(position - lower), 0), 1);
    return f(samples[lower] + f(f(samples[upper] - samples[lower]) * fraction));
}

const TRANSFORM = 4, SCRIPT = 114, MESH = 137;
const sameFloat = (actual, expected, message) => assert.equal(bitsOf(actual), bitsOf(expected), `${message}: ${actual} != ${expected}`);

/** A clip with every kind of curve: 8 streamed (2 of them discrete), 3 dense, 7 constant. */
const everything = {
    name: "everything", start: 0, stop: 2, continuous: 6, discrete: 2,
    frames: [
        [FLOAT_MIN, [0, 0, 0, 0, 0.5], [1, 0, 0, 0, -1.25], [2, 0, 0, 0, 3], [3, 0, 0, 0, 10], [4, 0, 0, 0, 20], [5, 0, 0, 0, 30],
            [6, 0, 0, 0, { bits: 0xffffffff }], [7, 0, 0, 0, 0]],
        // The first three coefficients of a discrete key mean nothing, and are not always 0.
        [0, [0, 0.1, 0.7, 1 / 3, 0.3], [1, -2.5, 0.125, 4, -1.25], [3, 1.1, -2.2, 3.3, 10], [6, { bits: 0x12345678 }, 1.5, { bits: 0x7fc00000 }, { bits: 3 }]],
        [0.5, [0, -0.3, 0.9, -1.7, 0.4812], [2, 7.7, 0, -0.01, 3.25], [7, 0, 0, 0, 1]],
        [1.25, [1, 0, 0, 0, 2], [4, 0.001, 123.456, -7, 21], [6, 0, 0, 0, { bits: 0x7fc00000 }]],
        [2, [0, 0, 0, 0, 0.75], [1, 0, 0, 0, 2], [2, 0, 0, 0, 5], [3, 0, 0, 0, 11], [4, 0, 0, 0, 22], [5, 0, 0, 0, 33], [6, 0, 0, 0, { bits: 25 }]],
    ],
    dense: { curves: 3, sampleRate: 30, beginTime: 0.5, samples: [[0, 1, -5], [0.1, 1.5, -5.5], [0.4, 0.25, 7], [1.3, -0.75, 7.125]] },
    constants: [1.5, { bits: 0xffffffff }, { bits: 0x7fc00000 }, 0, -0.5, 0.25, 1],
    scripts: ["Assembly-CSharp/Made.Up.Light", "Assembly-CSharp/Made.Up.Camera"],
    bindings: [
        [0, 1, TRANSFORM, 0, -1, 0],                                    // curves 0-2: a streamed position
        [crc32("Root/Child"), 4, TRANSFORM, 4, -1, 0],                  // curves 3-5: streamed Euler angles
        [0, crc32("target"), SCRIPT, 0, 1, 1],                          // curve 6: a discrete integer
        [0, crc32("look"), SCRIPT, 0, 1, 2],                            // curve 7: a discrete object reference
        [crc32("Root"), 3, TRANSFORM, 0, -1, 0],                        // curves 8-10: a dense scale
        [crc32("Face"), crc32("BS_eye.eye_close"), MESH, 20, -1, 0],    // curve 11: a constant float
        [0, crc32("mode"), SCRIPT, 0, 0, 1],                            // curve 12: a constant integer, -1
        [0, crc32("other"), SCRIPT, 0, 0, 1],                           // curve 13: a constant integer stored as 7FC00000
        [crc32("Root/Child"), 2, TRANSFORM, 0, -1, 0],                  // curves 14-17: a constant quaternion
    ],
};

test("parse reads the header, numbers the curves and resolves the scripts", () => {
    const clip = MvClip.parse(encode(everything));
    assert.equal(clip.name, "everything");
    assert.equal(clip.startTime, 0);
    assert.equal(clip.stopTime, 2);
    assert.equal(clip.length, 2);
    assert.equal(clip.loop, false);
    assert.equal(clip.rootTransform, false);
    assert.equal(clip.curveCount, 18);
    assert.equal(clip.continuousCurves, 6);
    assert.equal(clip.streamedCurves, 8);
    assert.equal(clip.denseCurves, 3);
    assert.deepEqual(clip.bindings.map(b => [b.curve, b.width]), [[0, 3], [3, 3], [6, 1], [7, 1], [8, 3], [11, 1], [12, 1], [13, 1], [14, 4]]);
    assert.deepEqual(clip.bindings.map(b => b.script), [
        null, null, "Assembly-CSharp/Made.Up.Camera", "Assembly-CSharp/Made.Up.Camera", null, null,
        "Assembly-CSharp/Made.Up.Light", "Assembly-CSharp/Made.Up.Light", null,
    ]);
    assert.equal(clip.bindings[1].path, crc32("Root/Child"));
    assert.equal(clip.bindings[1].customType, 4);
    assert.equal(clip.bindings[5].attribute, crc32("BS_eye.eye_close"));
    assert.deepEqual([...clip.valueTypes], [0, 0, 0, 0, 0, 0, MV_VALUE_INTEGER, MV_VALUE_OBJECT, 0, 0, 0, MV_VALUE_FLOAT, 1, 1, 0, 0, 0, 0]);
});

test("streamed curves follow their cubic segments in 32-bit arithmetic", () => {
    const clip = MvClip.parse(encode(everything));
    const sampler = clip.sampler();
    let differsFromDoubles = 0;
    for (let step = -20; step <= 260; step++) {
        const time = step / 100;
        sampler.sample(time);
        for (let curve = 0; curve < 6; curve++) {
            sameFloat(sampler.floats[curve], streamedValue(everything.frames, curve, time), `curve ${curve} at ${time}`);
        }
        // The same polynomial in doubles, rounded once, is not always the same number: the test tells the two apart.
        const [t0, a, b, c, d] = time >= 0.5 ? [0.5, -0.3, 0.9, -1.7, 0.4812] : [0, 0.1, 0.7, 1 / 3, 0.3];
        if (time >= 0 && time < 2) {
            const delta = f(time) - f(t0);
            if (f(((f(a) * delta + f(b)) * delta + f(c)) * delta + f(d)) !== sampler.floats[0]) differsFromDoubles++;
        }
    }
    assert.ok(differsFromDoubles > 0, "some value depends on the 32-bit rounding of each step");
});

test("the first frame, at the lowest float, gives every earlier time a segment", () => {
    const clip = MvClip.parse(encode(everything));
    const sampler = clip.sampler();
    for (const time of [-1e30, -5, -1e-6]) {
        sampler.sample(time);
        assert.deepEqual([...sampler.floats.subarray(0, 6)], [0.5, -1.25, 3, 10, 20, 30], `at ${time}`);
        assert.equal(sampler.ints[6], -1);
    }
    // A sampler starts at the clip's first moment.
    const fresh = clip.sampler();
    sameFloat(fresh.floats[0], 0.3, "curve 0 at the start");
    assert.equal(fresh.ints[6], 3);
});

test("a discrete curve keeps the word of its last key, and an integer keeps its bits", () => {
    const clip = MvClip.parse(encode(everything));
    const sampler = clip.sampler();
    const expected = [[-0.5, -1], [0, 3], [0.7, 3], [1.2499, 3], [1.25, 0x7fc00000], [1.9, 0x7fc00000], [2, 25], [50, 25]];
    for (const [time, value] of expected) {
        sampler.sample(time);
        assert.equal(sampler.ints[6], value, `the integer at ${time}`);
    }
    // The object reference is a float that counts a position in `objects`.
    for (const [time, value] of [[0.49, 0], [0.5, 1], [3, 1]]) {
        sampler.sample(time);
        assert.equal(sampler.floats[7], value, `the reference at ${time}`);
    }
    // -1 and the pattern 7FC00000 are not numbers as floats; reading them as integers is the only way to tell them apart.
    sampler.sample(-0.5);
    assert.ok(Number.isNaN(sampler.floats[6]));
});

test("dense curves interpolate between samples and hold the first and the last", () => {
    const clip = MvClip.parse(encode(everything));
    const sampler = clip.sampler();
    for (let step = -10; step <= 80; step++) {
        const time = step / 97;
        sampler.sample(time);
        for (let curve = 0; curve < 3; curve++) {
            sameFloat(sampler.floats[8 + curve], denseValue(everything.dense, curve, time), `dense curve ${curve} at ${time}`);
        }
    }
    sampler.sample(0.2);
    assert.deepEqual([...sampler.floats.subarray(8, 11)], [0, 1, -5], "before the first sample");
    sampler.sample(9);
    assert.deepEqual([...sampler.floats.subarray(8, 11)], [f(1.3), -0.75, 7.125], "after the last sample");
    // With a rate that is a power of two the positions are exact.
    const exact = MvClip.parse(encode({ ...everything, dense: { ...everything.dense, sampleRate: 32 } })).sampler();
    exact.sample(0.5 + 1 / 32);
    assert.deepEqual([...exact.floats.subarray(8, 11)], [f(0.1), 1.5, -5.5], "on a sample");
    exact.sample(0.5 + 2.5 / 32);
    assert.deepEqual([...exact.floats.subarray(8, 11)], [f(f(0.4) + f(f(f(1.3) - f(0.4)) * 0.5)), -0.25, 7.0625], "half way between two samples");
});

test("constants are copied as words", () => {
    const sampler = MvClip.parse(encode(everything)).sampler();
    for (const time of [0, 1.7, -3]) {
        sampler.sample(time);
        assert.equal(sampler.floats[11], 1.5);
        assert.equal(sampler.ints[12], -1);
        assert.equal(sampler.ints[13], 0x7fc00000);
        assert.deepEqual([...sampler.floats.subarray(14, 18)], [0, -0.5, 0.25, 1]);
    }
});

test("sampling in any order gives the values of sampling forward", () => {
    const clip = MvClip.parse(encode(everything));
    const forward = clip.sampler(), jumping = clip.sampler();
    const times = [];
    for (let step = -30; step <= 300; step++) times.push(step / 113);
    const expected = new Map();
    for (const time of times) {
        forward.sample(time);
        expected.set(time, [...new Uint32Array(forward.floats.buffer)]);
    }
    // A fixed shuffle.
    let seed = 12345;
    const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const shuffled = [...times].sort(() => random() - 0.5);
    for (const time of shuffled) {
        jumping.sample(time);
        assert.deepEqual([...new Uint32Array(jumping.floats.buffer)], expected.get(time), `at ${time}`);
    }
});

test("a curve whose first key comes later starts from that key, and a curve without keys is 0", () => {
    const frames = [[FLOAT_MIN, [0, 0, 0, 0, 1]], [1, [1, 0, 2, 0, 5]], [2, [1, 0, 0, 0, 9]]];
    const clip = MvClip.parse(encode({
        continuous: 3, frames, stop: 2,
        bindings: [[0, crc32("a"), SCRIPT, 0, -1, 0], [0, crc32("b"), SCRIPT, 0, -1, 0], [0, crc32("c"), SCRIPT, 0, -1, 0]],
    }));
    const sampler = clip.sampler();
    for (const time of [0, 0.5, 1, 1.5, 2.5, 0.25]) {
        sampler.sample(time);
        sameFloat(sampler.floats[1], streamedValue(frames, 1, time), `at ${time}`);
        assert.equal(sampler.floats[2], 0);
    }
    sampler.sample(0.5);
    assert.equal(sampler.floats[1], 5.5, "the first key, half a second before its time: 2 · 0.5² + 5");
});

test("a clip without a closing frame, and one read from an odd offset, read the same", () => {
    const plain = MvClip.parse(encode(everything));
    const open = MvClip.parse(encode({ ...everything, endFrame: false }));
    const bytes = encode(everything);
    const shifted = new Uint8Array(bytes.length + 3);
    shifted.set(bytes, 3);
    const moved = MvClip.parse(shifted.subarray(3));
    const fromBuffer = MvClip.parse(bytes.buffer);
    for (const time of [-1, 0, 0.3, 0.77, 1.25, 1.99, 2, 4]) {
        const values = [plain, open, moved, fromBuffer].map(clip => {
            const sampler = clip.sampler();
            sampler.sample(time);
            return [...new Uint32Array(sampler.floats.buffer)];
        });
        for (const other of values.slice(1)) assert.deepEqual(other, values[0], `at ${time}`);
    }
});

test("timeAt wraps a clip that loops and holds the ends of one that does not", () => {
    const clip = MvClip.parse(encode({ start: 0.5, stop: 2.5 }));
    assert.equal(clip.length, 2);
    assert.equal(clip.timeAt(0.25, false), 0.75);
    assert.equal(clip.timeAt(-1, false), 0.5);
    assert.equal(clip.timeAt(7, false), 2.5);
    assert.equal(clip.timeAt(2, false), 2.5);
    assert.equal(clip.timeAt(2, true), 0.5);
    assert.equal(clip.timeAt(5.25, true), 1.75);
    assert.equal(clip.timeAt(-0.5, true), 2);
    const still = MvClip.parse(encode({ start: 1, stop: 1, loop: true }));
    assert.equal(still.loop, true);
    assert.equal(still.timeAt(3, true), 1);
    assert.equal(still.timeAt(3, false), 1);
});

test("sample refuses a time that is not a finite number", () => {
    const sampler = MvClip.parse(encode(everything)).sampler();
    for (const time of [NaN, Infinity, -Infinity]) assert.throws(() => sampler.sample(time), RangeError);
});

test("parse refuses what does not follow the format", () => {
    const bad = (options, pattern) => assert.throws(() => MvClip.parse(encode({ ...everything, ...options })), error => {
        assert.ok(error instanceof MvFormatError, String(error));
        assert.match(error.message, pattern);
        return true;
    });
    const bytes = encode(everything);
    const refuses = (data, pattern) => assert.throws(() => MvClip.parse(data), error => error instanceof MvFormatError && pattern.test(error.message));
    refuses(bytes.subarray(0, 12), /shorter/);
    refuses(Uint8Array.from(bytes, (byte, i) => (i === 0 ? 0x54 : byte)), /not a clip binary/);
    refuses(bytes.subarray(0, bytes.length - 4), /length/);
    bad({ version: 2 }, /version 2/);
    bad({ extraWords: [0] }, /sections do not hold the words/);
    bad({ mutateHeader: header => ({ ...header, dense: { ...header.dense, frames: 5 } }) }, /frames times curves/);
    bad({ mutateHeader: header => ({ ...header, streamed: { ...header.streamed, curves: 7 } }) }, /curves for bindings|wrong clip/);
    // A count of curves far beyond what the bindings take is refused before anything is made for it.
    bad({ mutateHeader: header => ({ ...header, streamed: { ...header.streamed, discrete_curves: 2 ** 31 } }) }, /curves for \d+ bindings/);
    bad({ mutateHeader: header => ({ ...header, bindings: { ...header.bindings, path: header.bindings.path.slice(1) } }) }, /column/);
    bad({ mutateHeader: header => ({ ...header, bindings: { ...header.bindings, value_type: header.bindings.value_type.map(() => 3) } }) }, /value type 3/);
    bad({ mutateHeader: header => ({ ...header, bindings: { ...header.bindings, script: header.bindings.script.map(() => 2) } }) }, /script that is not listed/);
    bad({ mutateHeader: header => ({ ...header, stop_time: "2" }) }, /stop_time/);
    // A transform property that does not exist, and a transform driven by integers.
    bad({ bindings: [[0, 5, TRANSFORM, 0, -1, 0], ...everything.bindings.slice(1)] }, /transform property 5/);
    bad({ bindings: [[0, 1, TRANSFORM, 0, -1, 1], ...everything.bindings.slice(1)] }, /not floats/);
    // An integer among the interpolated curves, and a float among the discrete ones.
    bad({ bindings: [[0, crc32("a"), SCRIPT, 0, -1, 1], [0, crc32("b"), SCRIPT, 0, -1, 0], [0, crc32("c"), SCRIPT, 0, -1, 0], ...everything.bindings.slice(1)] }, /wrong clip/);
    bad({ bindings: [...everything.bindings.slice(0, 2), [0, crc32("target"), SCRIPT, 0, 1, 0], ...everything.bindings.slice(3)] }, /wrong clip/);
    // Frames: a key of a curve that does not exist, times that do not increase, a frame cut short.
    bad({ frames: [...everything.frames, [3, [8, 0, 0, 0, 0]]] }, /curve that does not exist/);
    bad({ frames: [...everything.frames, [1.5, [0, 0, 0, 0, 0]]] }, /do not increase/);
    bad({ frames: [...everything.frames, [NaN, [0, 0, 0, 0, 0]]] }, /do not increase/);
    const cut = encode({ ...everything, endFrame: false, mutateHeader: header => ({ ...header, streamed: { ...header.streamed, words: header.streamed.words - 1 }, dense: { ...header.dense, words: header.dense.words + 1 } }) });
    refuses(cut, /frames times curves|cut short/);
    const short = encode({ continuous: 1, frames: [[FLOAT_MIN, [0, 0, 0, 0, 1]]], endFrame: false, bindings: [[0, crc32("a"), SCRIPT, 0, -1, 0]] });
    const view = new DataView(short.buffer);
    const headerBytes = view.getUint32(8, true);
    view.setUint32(16 + headerBytes + 4, 2, true);   // The frame now claims two keys and holds one.
    refuses(short, /cut short/);
});

test("the made-up words are what the test says they are", () => {
    assert.equal(floatOf(0xffffffff) !== floatOf(0xffffffff), true);
    assert.equal(word({ bits: -1 }), 0xffffffff);
    assert.equal(MV_VALUE_FLOAT, 0);
});
