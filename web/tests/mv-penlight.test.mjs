/**
 * The penlights (src/lib/mv/core/penlight.ts, src/lib/mv/components/penlight.ts): what the game's
 * `PenlightParameter` gives their material, from made-up colours and movements, and how the
 * player puts its children together for the tracks.
 * Run with: node --experimental-strip-types --test tests/mv-penlight.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_PENLIGHT_SLOTS, mvPenlightMove, mvPenlightSlots } from "../src/lib/mv/core/penlight.ts";
import { MV_PENLIGHT_ANIMATION_KEY } from "../src/lib/mv/core/scripts.ts";
import { MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MvPenlight } from "../src/lib/mv/components/penlight.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { ANIMATION_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const SCRIPT = 114;
const PARAMETER = "Assembly-CSharp/Sekai.Live.PenlightParameter";

/** The colour each slot gives and the movement it picks, as [colour, movement] by the slot's red and its fourth number. */
function slotsOf(colorWeights, moveWeights) {
    // Colour i is (i, 0, 0).
    const colors = colorWeights.flatMap((_, i) => [i, 0, 0]);
    const out = mvPenlightSlots(new Float32Array(MV_PENLIGHT_SLOTS * 4), colorWeights, colors, moveWeights);
    return Array.from({ length: MV_PENLIGHT_SLOTS }, (_, slot) => [out[slot * 4], Math.round(out[slot * 4 + 3] * 255)]);
}

const runs = slots => {
    const found = [];
    for (const value of slots) {
        const last = found[found.length - 1];
        if (last && last[0] === value) last[1]++;
        else found.push([value, 1]);
    }
    return found;
};

test("the colours share out the slots by their weights, a colour taking the slot where its share ends", () => {
    const even = slotsOf([1, 1, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0, 0]);
    // Half the weight is the first colour's: the slot that starts at one half is still the first's.
    assert.deepEqual(runs(even.map(([color]) => color)), [[0, 65], [1, 63]]);
    assert.ok(even.every(([, move]) => move === 0));
    const quarter = slotsOf([0, 1, 0, 3, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 1]);
    // The first colour has no share, and keeps the first slot alone; colours without weight are passed over.
    assert.deepEqual(runs(quarter.map(([color]) => color)), [[0, 1], [1, 32], [3, 95]]);
    assert.deepEqual(runs(quarter.map(([, move]) => move)), [[0, 1], [7, 127]]);
});

test("without any weight the first colour has the first slot and the last colour every other", () => {
    const none = slotsOf(new Array(8).fill(0), new Array(8).fill(0));
    assert.deepEqual(runs(none.map(([color]) => color)), [[0, 1], [7, 127]]);
    assert.deepEqual(runs(none.map(([, move]) => move)), [[0, 1], [7, 127]]);
});

test("a slot carries the red, green and blue of its colour", () => {
    const out = mvPenlightSlots(new Float32Array(MV_PENLIGHT_SLOTS * 4), [1, 0, 0, 0, 0, 0, 0, 0], [0.25, 0.5, 0.75, ...new Array(21).fill(0)], [0, 0, 1, 0, 0, 0, 0, 0]);
    assert.deepEqual(Array.from(out.subarray(0, 4)), [0.25, 0.5, 0.75, 0]);
    assert.deepEqual(Array.from(out.subarray(4, 8)), [0.25, 0.5, 0.75, Math.fround(2 / 255)]);
});

test("a movement is written as the game's matrix, a column after another", () => {
    const key = MV_PENLIGHT_ANIMATION_KEY.create().values;
    const set = (name, value) => { key[MV_PENLIGHT_ANIMATION_KEY.index(name)] = value; };
    [["armPitch", 1], ["armRoll", 2], ["handPitch", 3], ["handRoll", 4], ["yawOffset", 5], ["elbowPosition.y", 6], ["elbowPosition.z", 7],
        ["yawRandomness", 8], ["armLength", 9], ["handLength", 10], ["centerPosition.x", 11], ["centerPosition.y", 12],
        ["armRandomness.x", 13], ["armRandomness.y", 14], ["handRandomness.x", 15], ["handRandomness.y", 16]].forEach(([name, value]) => set(name, value));
    const out = mvPenlightMove(new Float32Array(20), 4, key);
    const turned = v => Math.fround(Math.fround(v) * Math.fround(1.7));
    assert.deepEqual(Array.from(out.subarray(4, 20)), [
        turned(1), 5, 9, 13,
        turned(2), 6, 10, 14,
        turned(3), 7, 11, 15,
        turned(4), 8, 12, 16,
    ].map(Math.fround));
});

test("an untouched movement has the class's own values: an elbow one up, an arm of one and a hand of a fifth", () => {
    const out = mvPenlightMove(new Float32Array(16), 0, MV_PENLIGHT_ANIMATION_KEY.create().values);
    assert.deepEqual(Array.from(out), [0, 0, 1, 0, 0, 1, Math.fround(0.2), 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

/** A model of penlights as the scenery gives it: a root that draws, a child it stores, and the script on the root. */
function madeUpModel({ animated = true, fields = {} } = {}) {
    const group = new THREE.Group(), scene = new THREE.Group(), root = new THREE.Group(), child = new THREE.Group();
    // Unity's (2, 0, 5).
    root.position.set(-2, 0, 5);
    root.add(child);
    scene.add(root);
    group.add(scene);
    const keywords = new Set();
    const material = { keyword: (name, on) => (on ? keywords.add(name) : keywords.delete(name)) };
    const renderer = { node: root, frame: root, meshes: [], materials: [material], enabled: true, overrides: null, bounds: { center: [1, 0, 2], extent: [3, 1, 4] } };
    return {
        keywords, child, renderer,
        model: {
            group, root, animated, renderers: [renderer], paths: new Map([["Color_00", child]]),
            components: [{ class: "MonoBehaviour", script: PARAMETER, node: "", enabled: true, fields: { viewThreshold: 0.8, bloomIntensity: 0.5, BloomSatMultiplier: 3.5, consolidationRateY: 0.2, ...fields } }],
            dispose() {},
        },
    };
}

/** Plays on `rig` a clip that holds `fields` of the script `script` on its root. */
function play(rig, script, fields) {
    const constants = [], bindings = [];
    for (const [field, value] of Object.entries(fields)) {
        constants.push(value);
        bindings.push([crc32(""), crc32(field), SCRIPT, 0, 0, 0]);
    }
    const b = new TimelineBuilder();
    const director = new MvDirector(parseTimeline(b.document([b.track(ANIMATION_TRACK, rig.name, { clips: [b.animation("a", { start: 0, duration: 10 })] })])));
    const state = director.outputs.find(output => output.animation);
    const stats = new MvStats();
    const data = MvClip.parse(encodeClip({ name: "a", stop: 10, constants, bindings, scripts: [script] }));
    const output = new MvBoundOutput(state, rig.animator, state.layers.map(mixer => mixer.clips.map(entry => rig.bind(data, entry.animation.loop, stats))));
    director.evaluate(5);
    rig.animator.begin();
    output.apply();
    rig.animator.write();
    assert.deepEqual(stats.all(), {});
}

test("the script's children take the places of those the model stores, each for the track of its name", () => {
    const { model, child } = madeUpModel();
    const penlight = new MvPenlight(model);
    assert.deepEqual(penlight.rigs.map(rig => rig.name), [
        "Color_00", "Color_01", "Color_02", "Color_03", "Color_04", "Color_05", "Color_06", "Color_07",
        "Anim_00", "Anim_01", "Anim_02", "Anim_03", "Anim_04", "Anim_05", "Anim_06", "Anim_07", "penlight",
    ]);
    assert.equal(child.visible, false);
    // A root without an animator has no track of its own.
    assert.deepEqual(new MvPenlight(madeUpModel({ animated: false }).model).rigs.map(rig => rig.name).includes("penlight"), false);
});

test("after the animation the script gives the material the colours, the movements and its own values", () => {
    const { model, renderer, keywords } = madeUpModel({ fields: { _usePatternTexture: true, _patternColorUVRotation: 90, _patternFadePreset: 2 } });
    const penlight = new MvPenlight(model);
    const rig = name => penlight.rigs.find(r => r.name === name);
    play(rig("Color_02"), "Assembly-CSharp/Sekai.Live.PenlightColor", { weight: 1, "color.r": 0.5, "color.g": 0.25, "color.b": 1 });
    play(rig("Anim_03"), "Assembly-CSharp/Sekai.Live.PenlightAnimationKey", { weight: 2, armPitch: 0.5, "elbowPosition.z": 0.3 });
    play(rig("penlight"), PARAMETER, { bloomIntensity: 1.25 });
    penlight.update();
    const value = name => renderer.overrides.value(name);
    // One colour has all the weight: every slot but the first, which the first colour keeps, is its; and so for the movement.
    const slots = value("_ColorArray");
    assert.deepEqual(Array.from(slots.subarray(0, 4)), [1, 1, 1, 0]);
    assert.deepEqual(Array.from(slots.subarray(4, 8)), [0.5, 0.25, 1, Math.fround(3 / 255)]);
    const keys = value("hlslcc_mtx4x4_AnimationKey");
    assert.equal(keys[3 * 16], Math.fround(Math.fround(0.5) * Math.fround(1.7)));
    assert.equal(keys[3 * 16 + 9], Math.fround(0.3));
    assert.equal(value("_ViewThreshold"), 0.8);
    assert.equal(value("_Intensity"), 1.25);
    assert.equal(value("_BloomSat"), 3.5);
    assert.equal(value("_ConsolidationRateY"), 0.2);
    // The pattern: its keyword, its kind of fade, and its turns in radians.
    assert.deepEqual([...keywords], ["_USE_PATTERN_TEXTURE"]);
    assert.equal(value("_PatternFadePreset"), 2);
    assert.ok(Math.abs(value("_PatternColorUVRotation") - Math.PI / 2) < 1e-6);
    // The box of the renderer in Unity's world, as the model was put up: its middle across x and z, and its size.
    assert.deepEqual(Array.from(value("_Bounds")), [1, 7, 6, 8]);
    play(rig("penlight"), PARAMETER, { _usePatternTexture: 0 });
    penlight.update();
    assert.deepEqual([...keywords], []);
});
