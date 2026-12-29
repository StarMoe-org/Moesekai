/**
 * The camera of the stage's screens (src/lib/mv/components/subCamera.ts): the prefab's lens, and
 * what its script does after the animation, played from a made-up clip.
 * Run with: node --experimental-strip-types --test tests/mv-sub-camera.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MV_SUB_CAMERA_NAME, MvSubCameraRig } from "../src/lib/mv/components/subCamera.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { ANIMATION_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const TRANSFORM = 4, SCRIPT = 114, POSITION = 1;
const SUB_CAMERA = "Assembly-CSharp/Sekai.Core.SubCamera";

const near = (actual, expected, label) => {
    assert.equal(actual.length, expected.length, label);
    expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-6, `${label} [${i}] ${actual[i]} != ${value}`));
};

/**
 * Plays on `rig` a clip that holds the positions `places` (by path, in Unity's coordinates) and
 * the fields `fields` of its script, then has its script act for a picture of `aspect`.
 */
function play(rig, places, fields, aspect = 2) {
    const constants = [], bindings = [];
    for (const [path, [x, y, z]] of Object.entries(places)) {
        constants.push(x, y, z);
        bindings.push([crc32(path), POSITION, TRANSFORM, 0, -1, 0]);
    }
    for (const [field, value] of Object.entries(fields)) {
        constants.push(value);
        bindings.push([crc32("subCam/Camera"), crc32(field), SCRIPT, 0, 0, 0]);
    }
    const b = new TimelineBuilder();
    const director = new MvDirector(parseTimeline(b.document([b.track(ANIMATION_TRACK, MV_SUB_CAMERA_NAME, { clips: [b.animation("sub", { start: 0, duration: 10 })] })])));
    const state = director.outputs.find(output => output.animation);
    const stats = new MvStats();
    const data = MvClip.parse(encodeClip({ name: "sub", stop: 10, constants, bindings, scripts: [SUB_CAMERA] }));
    const output = new MvBoundOutput(state, rig.rig.animator, state.layers.map(mixer => mixer.clips.map(entry => rig.rig.bind(data, entry.animation.loop, stats))));
    director.evaluate(5);
    rig.rig.animator.begin();
    output.apply();
    rig.rig.animator.write();
    rig.lateUpdate(aspect);
    assert.deepEqual(stats.all(), {});
}

/** Where the camera is and the way it looks, in Unity's coordinates. */
function view(rig) {
    const at = rig.camera.getWorldPosition(new THREE.Vector3()), look = rig.camera.getWorldDirection(new THREE.Vector3());
    return { at: [-at.x, at.y, at.z], look: [-look.x, look.y, look.z] };
}

test("the camera of the screens has the prefab's lens, and looks along z from where it stands", () => {
    const rig = new MvSubCameraRig();
    rig.lateUpdate(1536 / 768);
    assert.deepEqual([rig.camera.fov, rig.camera.near, rig.camera.far, rig.camera.aspect], [30, 0.01, 1000, 2]);
    // Lifted as the main camera is without performers: not at all.
    near(view(rig).at, [0, 0, 0], "where");
    near(view(rig).look, [0, 0, 1], "forward");
    assert.equal(rig.manyCharacters, false);
});

test("the script turns the camera to its target and takes the field of view from CamParam, where it says so", () => {
    const rig = new MvSubCameraRig();
    // Standing at (1, 2, 3), the target 3 metres to the left and 4 ahead of it, level.
    const places = { subCam: [1, 2, 3], "subCam/target": [-3, 0, 4], "subCam/CamParam": [0, 0, 0.27] };
    play(rig, places, { activeTarget: 1, useCameraParam: 1 }, 4 / 3);
    near(view(rig).at, [1, 2, 3], "where");
    near(view(rig).look, [-0.6, 0, 0.8], "toward the target");
    // Level: the camera's up is the world's.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.camera.getWorldQuaternion(new THREE.Quaternion()));
    near(up.toArray(), [0, 1, 0], "up");
    // The field of view as CamParam has it, not suited to the shape of the picture.
    assert.ok(Math.abs(rig.camera.fov - 27) < 1e-4);
    assert.equal(rig.camera.aspect, 4 / 3);
    // Once the script says neither, the camera looks as the animation leaves it, with its own lens.
    play(rig, places, { activeTarget: 0, useCameraParam: 0 });
    near(view(rig).look, [0, 0, 1], "as animated");
    assert.equal(rig.camera.fov, 30);
});

test("a target above the camera tips it upwards, its up kept towards the world's", () => {
    const rig = new MvSubCameraRig();
    play(rig, { subCam: [0, 0, 0], "subCam/target": [0, 3, 4] }, { activeTarget: 1 });
    near(view(rig).look, [0, 0.6, 0.8], "toward the target");
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.camera.getWorldQuaternion(new THREE.Quaternion()));
    // Its right stays level.
    assert.ok(Math.abs(right.y) < 1e-6);
});

test("the script may have the camera draw the performers side by side", () => {
    const rig = new MvSubCameraRig();
    play(rig, {}, { isRenderManyCharacter: 1 });
    assert.equal(rig.manyCharacters, true);
    play(rig, {}, { isRenderManyCharacter: 0 });
    assert.equal(rig.manyCharacters, false);
});
