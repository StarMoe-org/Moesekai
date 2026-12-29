/**
 * Blending the clips of a timeline on one object (src/lib/mv/core/animator.ts), and the classes
 * of component a clip animates (core/components.ts, core/scripts.ts). The expected values follow
 * Unity's rules for mixers, layers and outputs, worked out by hand; all clips are made up.
 * Run with: node --experimental-strip-types --test tests/mv-animator.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_BLEND_LINEAR, MV_BLEND_ROTATION, MV_BLEND_STEP, MvAnimator, MvBoundClip, MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MV_CLASS_SCRIPT, MvComponentClass, mvColor, mvFlag, mvInt, mvVector } from "../src/lib/mv/core/components.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import {
    MV_CAMERA, MV_CAMERA_ADJUSTMENT, MV_CHARACTER_DIRECTIONAL_LIGHT, MV_CHARACTER_EYE, MV_CHARACTER_RIM_LIGHT, MV_GLOBAL_SETTINGS, MV_POST_EFFECT,
} from "../src/lib/mv/core/scripts.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { ANIMATION_TRACK, DOF_CLIP, DOF_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const TRANSFORM = 4, SCRIPT = 114;
const POSITION = 1, ROTATION = 2, EULER = 4;
const F = crc32("f"), G = crc32("g"), TARGET = crc32("target"), CHILD = crc32("Root/Child");
const near = (actual, expected, message, tolerance = 1e-9) => {
    assert.equal(actual.length, expected.length, message);
    actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < tolerance, `${message ?? ""} [${i}] ${value} != ${expected[i]}`));
};

/** A clip of constants: `values` maps a field name to a number, on a made-up script of the animated object. */
function constants(name, values) {
    const entries = Object.entries(values);
    return {
        name, constants: entries.map(([, value]) => value), scripts: ["Assembly-CSharp/Made.Up"],
        bindings: entries.map(([field, value]) => [0, crc32(field), SCRIPT, 0, 0, typeof value === "object" ? 1 : 0]),
    };
}

/**
 * Binds every animation output of the timeline `build` makes to one animator. `clips` holds the
 * made-up clip of each timeline clip by name, `defaults` the default of a property by its key.
 * Returns a function that evaluates a time and gives what was written, by key.
 */
function animate(build, clips, defaults = {}, options = {}) {
    const b = new TimelineBuilder();
    const tracks = build(b);
    const filler = b.track(DOF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: 40, asset: b.asset(DOF_CLIP) })] });
    const director = new MvDirector(parseTimeline(b.document([...tracks, filler])));
    const animator = new MvAnimator("made up");
    const written = new Map();
    const resolve = binding => {
        const transform = binding.classId === TRANSFORM;
        const rotation = transform && (binding.attribute === ROTATION || binding.attribute === EULER);
        const key = transform ? `${binding.path}:${rotation ? "rotation" : binding.attribute}` : `${binding.attribute}`;
        const width = rotation ? 4 : binding.width;
        const initial = defaults[key] ?? (rotation ? [0, 0, 0, 1] : new Array(width).fill(0));
        const blend = rotation ? MV_BLEND_ROTATION : binding.valueType !== 0 ? MV_BLEND_STEP : MV_BLEND_LINEAR;
        return animator.property(key, blend, initial, (values, offset) => written.set(key, [...values.subarray(offset, offset + width)]));
    };
    const outputs = director.outputs.filter(state => state.animation).map(state => new MvBoundOutput(state, animator, state.layers.map(mixer => (
        mixer.clips.map(clip => (clip.animation?.member ? new MvBoundClip(MvClip.parse(encodeClip(clips[clip.name])), clip.animation.loop, resolve, options) : null))
    ))));
    return time => {
        director.evaluate(time);
        animator.begin();
        for (const output of outputs) output.apply();
        written.clear();
        animator.write();
        return written;
    };
}

test("a clip that plays alone gives its values as they are, and nothing playing leaves the defaults", () => {
    const ramp = {
        name: "ramp", continuous: 3,
        // x = t, y = 0.1, z = -2 t
        frames: [[0, [0, 0, 0, 1, 0], [1, 0, 0, 0, 0.1], [2, 0, 0, -2, 0]]],
        constants: [0.3], scripts: ["Assembly-CSharp/Made.Up"],
        bindings: [[0, POSITION, TRANSFORM, 0, -1, 0], [0, F, SCRIPT, 0, 0, 0]],
    };
    const frame = animate(b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("ramp", { start: 2, duration: 4 })] })],
        { ramp }, { "0:1": [5, 6, 7], [F]: [9] });
    assert.deepEqual([...frame(1)], [["0:1", [5, 6, 7]], [`${F}`, [9]]], "before the clip");
    // Not a bit is lost on the way: the values are the clip's 32-bit floats.
    assert.deepEqual([...frame(3)], [["0:1", [1, Math.fround(0.1), -2]], [`${F}`, [Math.fround(0.3)]]]);
    assert.deepEqual([...frame(7)], [["0:1", [5, 6, 7]], [`${F}`, [9]]], "after the clip, which does not hold");
});

test("clips that blend are summed by their weights, and the default stands in where a clip has no curve", () => {
    const frame = animate(b => [b.track(ANIMATION_TRACK, "A", {
        clips: [b.animation("a", { start: 0, duration: 4, blendOut: 2 }), b.animation("b", { start: 2, duration: 4, blendIn: 2 })],
    })], { a: constants("a", { f: 10, g: 100 }), b: constants("b", { f: 20 }) }, { [G]: [40] });
    assert.deepEqual([frame(1).get(`${F}`), frame(1).get(`${G}`)], [[10], [100]]);
    assert.deepEqual([frame(3).get(`${F}`), frame(3).get(`${G}`)], [[15], [70]], "half of each; g is half a's and half the default");
    // A quarter into the blend the ease curve gives 0.15625.
    near(frame(2.5).get(`${F}`), [10 * 0.84375 + 20 * 0.15625]);
    assert.deepEqual([frame(5).get(`${F}`), frame(5).get(`${G}`)], [[20], [40]]);
});

test("a clip that eases in from nothing comes over the default by its weight", () => {
    const frame = animate(b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("c", { start: 2, duration: 4, easeIn: 2 })] })],
        { c: constants("c", { f: 10 }) }, { [F]: [4] });
    assert.deepEqual(frame(3).get(`${F}`), [7]);
    near(frame(2.5).get(`${F}`), [4 + 6 * 0.15625]);
    assert.deepEqual(frame(4.5).get(`${F}`), [10]);
});

test("a track that overrides lies over the track below it, or over the default where that plays nothing", () => {
    const clips = { m: constants("m", { f: 10, g: 1 }), o: constants("o", { f: 30 }) };
    const covered = animate(b => {
        const override = b.track(ANIMATION_TRACK, "Override 0", { clips: [b.animation("o", { start: 5, duration: 5, easeIn: 1, easeOut: 1 })] });
        return [b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("m", { start: 0, duration: 20 })], children: [override] })];
    }, clips, { [F]: [4], [G]: [2] });
    assert.deepEqual([covered(2).get(`${F}`), covered(2).get(`${G}`)], [[10], [1]]);
    assert.deepEqual([covered(5.5).get(`${F}`), covered(5.5).get(`${G}`)], [[20], [1]], "half the override over the track");
    assert.deepEqual(covered(7).get(`${F}`), [30]);
    assert.deepEqual(covered(11).get(`${F}`), [10]);

    const gaps = animate(b => {
        const override = b.track(ANIMATION_TRACK, "Override 0", { clips: [b.animation("o", { start: 5, duration: 5, easeIn: 1, easeOut: 1 })] });
        return [b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("m", { start: 0, duration: 4 })], children: [override] })];
    }, clips, { [F]: [4], [G]: [2] });
    assert.deepEqual([gaps(4.5).get(`${F}`), gaps(4.5).get(`${G}`)], [[4], [2]], "nothing plays");
    assert.deepEqual([gaps(5.5).get(`${F}`), gaps(5.5).get(`${G}`)], [[17], [2]], "half the override over the default; g is not the override's");
    assert.deepEqual(gaps(7).get(`${F}`), [30]);
});

test("the outputs of one object are applied in order, each over what those before left", () => {
    const frame = animate(b => [
        b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("p", { start: 0, duration: 10 })] }),
        b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("q", { start: 0, duration: 10, easeIn: 4 })] }),
        b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("r", { start: 20, duration: 5 })] }),
    ], { p: constants("p", { f: 10, g: 3 }), q: constants("q", { f: 50 }), r: constants("r", { g: 8 }) }, { [F]: [4], [G]: [2] });
    near(frame(1).get(`${F}`), [10 + 40 * 0.15625]);
    assert.deepEqual([frame(5).get(`${F}`), frame(5).get(`${G}`)], [[50], [3]]);
    assert.deepEqual([frame(21).get(`${F}`), frame(21).get(`${G}`)], [[4], [8]], "what an output no longer plays is back at its default");
});

test("rotations blend as quaternions on one side, and Euler angles become quaternions in the order of their binding", () => {
    const turn = Math.SQRT1_2;
    const euler = { name: "e", constants: [0, 90, 0], bindings: [[CHILD, EULER, TRANSFORM, 4, -1, 0]] };
    // The same rotation as no rotation at all, written on the other side of the sphere.
    const quaternion = { name: "q", constants: [0, 0, 0, -1], bindings: [[CHILD, ROTATION, TRANSFORM, 0, -1, 0]] };
    const key = `${CHILD}:rotation`;
    const frame = animate(b => [b.track(ANIMATION_TRACK, "A", {
        clips: [b.animation("e", { start: 0, duration: 4, blendOut: 2 }), b.animation("q", { start: 2, duration: 4, blendIn: 2 })],
    })], { e: euler, q: quaternion });
    near(frame(1).get(key), [0, turn, 0, turn], "a quarter turn about y");
    near(frame(3).get(key), [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)], "half way: an eighth of a turn, not the long way round");
    assert.deepEqual(frame(5).get(key), [0, 0, 0, -1], "alone, the clip's own numbers");

    // The order of the rotations matters: a quarter turn about x and about y.
    const order = value => animate(b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("o", { start: 0, duration: 4 })] })],
        { o: { name: "o", constants: [90, 90, 0], bindings: [[CHILD, EULER, TRANSFORM, value, -1, 0]] } })(1).get(key);
    near(order(4), [0.5, 0.5, -0.5, 0.5], "about x first, then about y");
    near(order(3), [0.5, 0.5, 0.5, 0.5], "about y first, then about x");

    // Easing in over a default: half way between the default and the clip.
    const eased = animate(b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("e", { start: 2, duration: 4, easeIn: 2 })] })],
        { e: euler }, { [key]: [0, 0, 0, 1] });
    near(eased(3).get(key), [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)]);
});

test("a stepped value is the heaviest clip's, and is never blended", () => {
    const frame = animate(b => [b.track(ANIMATION_TRACK, "A", {
        clips: [
            b.animation("a", { start: 0, duration: 4, blendOut: 2 }), b.animation("b", { start: 2, duration: 4, blendIn: 2 }),
            b.animation("c", { start: 10, duration: 4, easeIn: 2 }),
        ],
    })], {
        a: constants("a", { target: { bits: 0xffffffff } }), b: constants("b", { target: { bits: 3 } }), c: constants("c", { target: { bits: 5 } }),
    }, { [TARGET]: [7] });
    assert.deepEqual(frame(1).get(`${TARGET}`), [-1], "an integer is read as one: as a float these bits are no number");
    assert.deepEqual(frame(2.5).get(`${TARGET}`), [-1]);
    assert.deepEqual(frame(3.5).get(`${TARGET}`), [3]);
    assert.deepEqual(frame(8).get(`${TARGET}`), [7]);
    assert.deepEqual(frame(10.5).get(`${TARGET}`), [7], "an output below half its weight leaves the value");
    assert.deepEqual(frame(11.5).get(`${TARGET}`), [5]);
});

test("a clip holds its last moment, or starts again when it loops", () => {
    const ramp = loop => ({ name: "l", start: 0, stop: 2, loop, continuous: 1, frames: [[0, [0, 0, 0, 1, 0]]], scripts: ["Assembly-CSharp/Made.Up"], bindings: [[0, F, SCRIPT, 0, 0, 0]] });
    const at5 = (clipLoops, loop) => animate(b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("l", { start: 0, duration: 10, loop })] })],
        { l: ramp(clipLoops) })(5).get(`${F}`);
    assert.deepEqual(at5(false, 0), [2], "as the clip says: it does not loop");
    assert.deepEqual(at5(true, 0), [1], "as the clip says: it loops");
    assert.deepEqual(at5(false, 1), [1], "the timeline says it loops");
    assert.deepEqual(at5(true, 2), [2], "the timeline says it does not");
});

test("with the option, what a clip gives the animated object itself is taken from the clip's start", () => {
    const turn = Math.SQRT1_2;
    const clip = {
        name: "root", stop: 10, continuous: 3, frames: [[0, [0, 0, 0, 1, 1], [1, 0, 0, 0, 2], [2, 0, 0, 0, 3]]],
        constants: [0, turn, 0, turn, 4, 5, 6],
        bindings: [[0, POSITION, TRANSFORM, 0, -1, 0], [0, ROTATION, TRANSFORM, 0, -1, 0], [CHILD, POSITION, TRANSFORM, 0, -1, 0]],
    };
    const build = b => [b.track(ANIMATION_TRACK, "A", { clips: [b.animation("root", { start: 0, duration: 10 })] })];
    const stored = animate(build, { root: clip })(2);
    assert.deepEqual([stored.get("0:1"), stored.get(`${CHILD}:1`)], [[3, 2, 3], [4, 5, 6]]);
    assert.deepEqual(stored.get("0:rotation"), [0, Math.fround(turn), 0, Math.fround(turn)]);
    const relative = animate(build, { root: clip }, {}, { relativeRoot: true })(2);
    // Two units along x from the start, for an object that was turned a quarter about y there: two units along its own z.
    near(relative.get("0:1"), [0, 0, 2], "position", 1e-6);
    near(relative.get("0:rotation"), [0, 0, 0, 1], "rotation", 1e-6);
    assert.deepEqual(relative.get(`${CHILD}:1`), [4, 5, 6], "a node below the object is left as it is");
});

test("an animator takes new properties between frames, and refuses one of the wrong size", () => {
    const animator = new MvAnimator("made up");
    const written = [];
    const first = animator.property("a", MV_BLEND_LINEAR, [1, 2], (values, offset) => written.push(["a", values[offset], values[offset + 1]]));
    animator.begin();
    animator.write();
    const second = animator.property("b", MV_BLEND_STEP, [3], (values, offset) => written.push(["b", values[offset]]));
    assert.equal(animator.property("a", MV_BLEND_LINEAR, [9, 9], () => {}), first, "a key registered before is the same property");
    animator.begin();
    animator.write();
    assert.deepEqual([first, second, animator.propertyCount], [0, 1, 2]);
    assert.deepEqual(written, [["a", 1, 2], ["a", 1, 2], ["b", 3]]);
    assert.throws(() => animator.property("r", MV_BLEND_ROTATION, [0, 0, 1], () => {}), /mv_animator/);
    assert.throws(() => animator.property("s", MV_BLEND_STEP, [0, 0], () => {}), /mv_animator/);
});

test("a class of component lists its fields by name and by the hash a clip names them with", () => {
    const made = new MvComponentClass(MV_CLASS_SCRIPT, "Assembly-CSharp/Made.Up.Light", "Light", {
        tint: mvColor(0.1, 0.2, 0.3, 1), range: 9, mode: mvInt(-1), offset: mvVector(1, 2, 3),
    });
    assert.deepEqual(made.fields, ["tint.r", "tint.g", "tint.b", "tint.a", "range", "mode", "offset.x", "offset.y", "offset.z"]);
    assert.deepEqual([...made.defaults], [0.1, 0.2, 0.3, 1, 9, -1, 1, 2, 3]);
    assert.deepEqual(made.stepped.map((step, i) => (step ? made.fields[i] : null)).filter(Boolean), ["mode"]);
    assert.equal(made.index("range"), 4);
    assert.equal(made.find(crc32("offset.y")), 7);
    assert.equal(made.find(crc32("missing")), -1);
    assert.throws(() => made.index("missing"), /mv_component/);
    // A field that changes nothing is known by its hash, and is not among the values.
    const lens = new MvComponentClass(20, null, "Lens", { zoom: 1 }, { unused: ["blades"] });
    assert.deepEqual([lens.unused(crc32("blades")), lens.unused(crc32("zoom")), lens.find(crc32("blades")), made.unused(crc32("range"))], ["blades", null, -1, null]);
    const component = made.create();
    component.values[4] = 2;
    assert.deepEqual([component.enabled, component.values[4], made.create().values[4]], [true, 2, 9], "each component has its own values");
    assert.deepEqual([0, 0.0005, -0.0005, 0.002, -1, 1].map(mvFlag), [false, false, false, true, true, true]);
});

test("the game's classes are found by the hashes its clips carry", () => {
    // The hashes are those of clips of the game; the names are the fields of its classes.
    assert.equal(MV_CHARACTER_EYE.fields[MV_CHARACTER_EYE.find(0xf7f92ba4)], "lightInfluenceForEyeHighlight");
    assert.equal(MV_CHARACTER_EYE.fields[MV_CHARACTER_EYE.find(0x9e772855)], "emissionColor.a");
    assert.equal(MV_GLOBAL_SETTINGS.fields[MV_GLOBAL_SETTINGS.find(0x8333f82d)], "fogStart");
    assert.equal(MV_GLOBAL_SETTINGS.fields[MV_GLOBAL_SETTINGS.find(0x3738f1e6)], "fogColor.r");
    assert.equal(MV_CHARACTER_DIRECTIONAL_LIGHT.fields[MV_CHARACTER_DIRECTIONAL_LIGHT.find(0x8df0e165)], "useFaceShadowLimiter");
    assert.equal(MV_CHARACTER_DIRECTIONAL_LIGHT.fields[MV_CHARACTER_DIRECTIONAL_LIGHT.find(0x4a55eda0)], "fade");
    assert.equal(MV_CHARACTER_DIRECTIONAL_LIGHT.stepped[MV_CHARACTER_DIRECTIONAL_LIGHT.index("fade")], true);
    assert.equal(MV_CAMERA_ADJUSTMENT.script, "Assembly-CSharp/Sekai.Core.CameraAdjustment");
    assert.deepEqual([MV_CAMERA_ADJUSTMENT.defaults[MV_CAMERA_ADJUSTMENT.index("target")], MV_CAMERA_ADJUSTMENT.defaults[MV_CAMERA_ADJUSTMENT.index("defaultHeight")]], [-1, 1.6]);
    assert.equal(MV_CHARACTER_RIM_LIGHT.defaults[MV_CHARACTER_RIM_LIGHT.index("range")], 9);
    assert.deepEqual([MV_CAMERA.classId, MV_CAMERA.script, MV_CAMERA.find(crc32("field of view"))], [20, null, 0]);
    assert.deepEqual([MV_POST_EFFECT.ignored, MV_POST_EFFECT.script, MV_CAMERA.ignored], [true, null, false]);
    // What a clip of the game animates of a camera's lens besides: the hashes are those of its clips.
    assert.deepEqual([0x94ffb47c, 0xcf6c9027, 0xaf09655d].map(hash => MV_CAMERA.unused(hash)), ["m_FocalLength", "m_FocusDistance", "m_BarrelClipping"]);
});
