/**
 * What a clip drives on an object of the scene beside its transforms and components
 * (src/lib/mv/binding.ts): the properties of the materials of a mesh, which a renderer then has
 * for itself (src/lib/mv/material.ts). The shader, the materials and the clips are made up.
 * Run with: node --experimental-strip-types --test tests/mv-rig.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_NOTE_CURVE, MvRig } from "../src/lib/mv/binding.ts";
import { MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MvMaterialOverrides } from "../src/lib/mv/material.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { ANIMATION_TRACK, DOF_CLIP, DOF_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const MESH_RENDERER = 23, SKINNED_MESH = 137, CUSTOM_MATERIAL = 22;
const LAMP = crc32("Lamps/Lamp");
/** The attribute of a curve of a material property: the name in 28 bits, and what of the property it is above them. */
const part = (name, kind) => (((crc32(name) & 0x0fffffff) | (kind << 28)) >>> 0);
const VECTOR = 0b0000, COLOR = 0b0100, SCALAR = 0b1000;

const property = (name, type, texture) => [name, { name, type, flags: 0, default: [0, 0, 0, 0], ...(texture ? { texture: { name: "white", dimension: 2 } } : {}) }];
const SHADER = { name: "Made/Up", queue: 3000, passes: [], properties: new Map([property("_Color", 0), property("_Intensity", 2), property("_ColorTex", 4, true)]) };
const OTHER = { name: "Made/Other", queue: 2000, passes: [], properties: new Map([property("_FadeColor", 0)]) };
const material = (shader, values) => ({ shader, value: name => values[name] });

/** A rig with a lamp that draws with `materials`, and a function that plays `clip` on it at a time. */
function lamp(materials, clip) {
    const root = new THREE.Group(), node = new THREE.Group();
    root.add(node);
    const rig = new MvRig("Stage", root);
    rig.node("Lamps/Lamp", node);
    // Without materials the lamp draws nothing: it has no renderer.
    const renderer = materials ? { enabled: true, materials, overrides: null } : null;
    if (renderer) rig.renderer("Lamps/Lamp", renderer);
    const stats = new MvStats();
    const b = new TimelineBuilder();
    // A second track keeps the timeline going past the clip.
    const filler = b.track(DOF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: 40, asset: b.asset(DOF_CLIP) })] });
    const director = new MvDirector(parseTimeline(b.document([b.track(ANIMATION_TRACK, "Stage", { clips: [b.animation("paint", { start: 2, duration: 4 })] }), filler])));
    const state = director.outputs.find(output => output.animation);
    const data = MvClip.parse(encodeClip({ name: "paint", ...clip }));
    const output = new MvBoundOutput(state, rig.animator, state.layers.map(mixer => mixer.clips.map(entry => rig.bind(data, entry.animation.loop, stats))));
    const play = time => {
        director.evaluate(time);
        rig.animator.begin();
        output.apply();
        rig.animator.write();
    };
    return { renderer, stats, play };
}

const near = (actual, expected) => {
    assert.equal(actual.length, expected.length);
    expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-6, `[${i}] ${actual[i]} != ${value}`));
};

test("a curve of a material property changes it for the renderer alone, part by part", () => {
    const shared = material(SHADER, { _Color: [0.2, 0.4, 0.6, 1], _Intensity: 0.5, _ColorTex_ST: [2, 2, 0, 0] });
    const { renderer, stats, play } = lamp([shared], {
        constants: [0.9, 0.1, 0.25, 0.75],
        bindings: [
            [LAMP, part("_Color", COLOR | 0), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0],
            [LAMP, part("_Color", COLOR | 3), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0],
            // The offset of a texture along x: the third number of its scale and offset.
            [LAMP, part("_ColorTex_ST", VECTOR | 2), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0],
            [LAMP, part("_Intensity", SCALAR), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0],
        ],
    });
    assert.deepEqual(stats.all(), {});
    play(3);
    // The parts no curve drives are the material's.
    near(renderer.overrides.value("_Color"), [0.9, 0.4, 0.6, 0.1]);
    near(renderer.overrides.value("_ColorTex_ST"), [2, 2, 0.25, 0]);
    assert.equal(renderer.overrides.value("_Intensity"), 0.75);
    // The material itself, which other renderers may draw with, is as it was.
    assert.deepEqual(shared.value("_Color"), [0.2, 0.4, 0.6, 1]);
    // Past the clip, which does not hold, the renderer is back at what it had.
    play(7);
    near(renderer.overrides.value("_Color"), [0.2, 0.4, 0.6, 1]);
    near(renderer.overrides.value("_ColorTex_ST"), [2, 2, 0, 0]);
    assert.equal(renderer.overrides.value("_Intensity"), 0.5);
});

test("the property is looked for in the shaders of all materials of the mesh", () => {
    const { renderer, stats, play } = lamp([material(SHADER, {}), material(OTHER, { _FadeColor: [1, 1, 1, 0] })], {
        constants: [0.5],
        bindings: [[LAMP, part("_FadeColor", COLOR | 3), SKINNED_MESH, CUSTOM_MATERIAL, -1, 0]],
    });
    assert.deepEqual(stats.all(), {});
    play(3);
    near(renderer.overrides.value("_FadeColor"), [1, 1, 1, 0.5]);
});

test("what the renderer already has for itself is where an animation starts from", () => {
    const { renderer, play } = lamp([material(SHADER, { _Color: [0.2, 0.4, 0.6, 1] })], { constants: [], bindings: [] });
    renderer.overrides = new MvMaterialOverrides();
    renderer.overrides.set("_Color", [1, 0, 0, 1]);
    const { renderer: second, play: paint } = lamp([material(SHADER, { _Color: [0.2, 0.4, 0.6, 1] })], {
        constants: [0.5],
        bindings: [[LAMP, part("_Color", COLOR | 1), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0]],
    });
    play(3);
    assert.deepEqual(renderer.overrides.value("_Color"), [1, 0, 0, 1]);
    paint(3);
    near(second.overrides.value("_Color"), [0.2, 0.5, 0.6, 1]);
    // What an animation writes comes before what a script set.
    second.overrides.set("_Color", [9, 9, 9, 9]);
    near(second.overrides.value("_Color"), [0.2, 0.5, 0.6, 1]);
});

test("a property none of the shaders has takes nothing, without a note; a node that draws nothing is noted", () => {
    // Unity takes such a curve too, and nothing reads what it writes.
    const curve = { constants: [1], bindings: [[LAMP, part("_Unknown", SCALAR), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0]] };
    const missing = lamp([material(SHADER, {})], curve);
    missing.play(3);
    assert.deepEqual(missing.stats.list(MV_NOTE_CURVE), []);
    assert.equal(missing.renderer.overrides, null);
    const bare = lamp([], { constants: [1], bindings: [[LAMP, part("_Color", COLOR), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0]] });
    bare.play(3);
    assert.deepEqual(bare.stats.list(MV_NOTE_CURVE), []);
    assert.equal(bare.renderer.overrides, null);
    const none = lamp(null, { constants: [1], bindings: [[LAMP, part("_Color", COLOR), MESH_RENDERER, CUSTOM_MATERIAL, -1, 0]] });
    assert.deepEqual(none.stats.list(MV_NOTE_CURVE), ["Stage: no mesh on node 1"]);
});

test("a renderer's own texture and values stand before the material's", () => {
    const overrides = new MvMaterialOverrides();
    assert.equal(overrides.value("_Color"), undefined);
    assert.equal(overrides.texture("_MainTex"), undefined);
    const texture = {};
    overrides.setTexture("_MainTex", texture);
    assert.equal(overrides.texture("_MainTex"), texture);
    overrides.setTexture("_MainTex", null);
    assert.equal(overrides.texture("_MainTex"), undefined);
    overrides.set("_Brightness", 0.5);
    assert.equal(overrides.value("_Brightness"), 0.5);
    overrides.animate("_Brightness", 0);
    assert.equal(overrides.value("_Brightness"), 0);
});
