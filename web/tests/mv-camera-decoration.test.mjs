/**
 * What a video hangs before its camera (src/lib/mv/components/cameraDecoration.ts): where the
 * game's script puts it, how it scales it to the camera's field of view, what the tracks of its
 * name animate, and when a track has it post-processed with the scene.
 * Run with: node --experimental-strip-types --test tests/mv-camera-decoration.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { invertVerticalFieldOfView, verticalFieldOfView } from "../src/lib/mv/core/camera.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MV_CAMERA_DECORATION_NAME, MvCameraDecoration } from "../src/lib/mv/components/cameraDecoration.ts";
import { MvStageScripts } from "../src/lib/mv/components/stage.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { MvDecorationPostHandler } from "../src/lib/mv/tracks.ts";
import { ANIMATION_TRACK, DOF_CLIP, DOF_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const SCRIPT = "Assembly-CSharp/Sekai.CameraDecoration";
const f = Math.fround;

/** The scale the game's script gives for a vertical field of view of `degrees` of a picture of 16 to 9. */
const scaleFor = degrees => f(f(Math.tan(f(f(f(degrees) * 0.5) * f(f(Math.PI) / 180)))) * f(0.15));

test("the field of view of a narrower picture is narrowed back to that of a picture of 16 to 9", () => {
    // A picture of 16 to 9, or a wider one, keeps its field of view.
    assert.equal(invertVerticalFieldOfView(30, 16 / 9), 30);
    assert.equal(invertVerticalFieldOfView(30, 1920 / 1080), 30);
    assert.equal(invertVerticalFieldOfView(30, 21 / 9), 30);
    // A narrower one has the field of view widened for it, and this undoes it.
    for (const aspect of [4 / 3, 1, 9 / 16]) {
        const widened = verticalFieldOfView(30, aspect);
        assert.ok(widened > 30);
        assert.ok(Math.abs(invertVerticalFieldOfView(widened, aspect) - 30) < 1e-9);
    }
});

/** A model as the scenery gives it: a root with a child that draws, and the scripts it stores. */
function madeUpModel({ animated = true, components = [] } = {}) {
    const group = new THREE.Group(), scene = new THREE.Group(), root = new THREE.Group(), child = new THREE.Group();
    // Where the prefab stores its root: the script puts it elsewhere.
    root.position.set(1, 2, 3);
    root.quaternion.set(0, 0.6, 0, 0.8);
    root.scale.set(2, 2, 2);
    root.add(child);
    scene.add(root);
    group.add(scene);
    const renderer = { node: child, frame: child, meshes: [], materials: [], enabled: true, overrides: null, bounds: null };
    return {
        group, root, animated, paths: new Map([["Frame", child]]), renderers: [renderer], draws: [], components, name: MV_CAMERA_DECORATION_NAME,
        pose() {}, dispose() {},
    };
}

/** Plays on `rig` a clip that holds the script's `m_Enabled` at `value` on the root. */
function play(rig, value) {
    const b = new TimelineBuilder();
    const director = new MvDirector(parseTimeline(b.document([b.track(ANIMATION_TRACK, rig.name, { clips: [b.animation("a", { start: 0, duration: 10 })] })])));
    const state = director.outputs.find(output => output.animation);
    const stats = new MvStats();
    const data = MvClip.parse(encodeClip({ name: "a", stop: 10, constants: [value], bindings: [[crc32(""), crc32("m_Enabled"), 114, 24, 0, 0]], scripts: [SCRIPT] }));
    const output = new MvBoundOutput(state, rig.animator, state.layers.map(mixer => mixer.clips.map(entry => rig.bind(data, entry.animation.loop, stats))));
    director.evaluate(5);
    rig.animator.begin();
    output.apply();
    rig.animator.write();
    assert.deepEqual(stats.all(), {});
}

test("the script hangs the model 0.15 before the camera, not turned, and scales it to the camera's field of view", () => {
    const model = madeUpModel();
    const camera = new THREE.Group();
    camera.position.set(5, 1, -2);
    const decoration = new MvCameraDecoration(model, new MvStageScripts(model, new MvStats()), camera);
    assert.equal(model.group.parent, camera);
    // Unity's (0, 0, 0.15), the scene being its mirror image along x.
    assert.deepEqual(model.root.position.toArray(), [-0, 0, f(0.15)]);
    assert.deepEqual(model.root.quaternion.toArray(), [0, 0, 0, 1]);
    assert.deepEqual(model.root.scale.toArray(), [1, 1, 1]);
    camera.updateMatrixWorld(true);
    decoration.lateUpdate(30, 16 / 9);
    const scale = scaleFor(30);
    assert.deepEqual(model.root.scale.toArray(), [scale, scale, scale]);
    // From -1 to 1 along its y axis it covers the height of the picture, as far from the camera as it hangs.
    assert.ok(Math.abs(scale - 0.15 * Math.tan(Math.PI / 12)) < 1e-7);
    // Its world matrices are brought up to date, from the camera's.
    const corner = new THREE.Vector3(0, 1, 0).applyMatrix4(model.root.matrixWorld);
    assert.ok(Math.abs(corner.y - (1 + scale)) < 1e-6 && Math.abs(corner.z - (-2 + 0.15)) < 1e-6);
    // A narrower picture, whose field of view was widened, is given the scale of the picture of 16 to 9.
    decoration.lateUpdate(verticalFieldOfView(30, 1), 1);
    assert.ok(Math.abs(model.root.scale.y - scale) < 1e-7);
});

test("the tracks of its name animate the model where its root has an animator, and may switch the script off", () => {
    const model = madeUpModel();
    const decoration = new MvCameraDecoration(model, new MvStageScripts(model, new MvStats()), new THREE.Group());
    assert.equal(decoration.rig.name, "CameraDecoration");
    decoration.lateUpdate(30, 16 / 9);
    play(decoration.rig, 0);
    // While it is off the model keeps the scale it had.
    decoration.lateUpdate(60, 16 / 9);
    assert.equal(model.root.scale.x, scaleFor(30));
    play(decoration.rig, 1);
    decoration.lateUpdate(60, 16 / 9);
    assert.equal(model.root.scale.x, scaleFor(60));
    // Without an animator, nothing does.
    assert.equal(new MvCameraDecoration(madeUpModel({ animated: false }), new MvStageScripts(madeUpModel(), new MvStats()), new THREE.Group()).rig, null);
});

test("where the model stores the script on its root, the tracks switch that one, and the game's scales the model still", () => {
    const stored = { class: "MonoBehaviour", script: SCRIPT, node: "", enabled: true, fields: {} };
    const model = madeUpModel({ components: [stored] });
    const stats = new MvStats();
    const scripts = new MvStageScripts(model, stats);
    // The player knows the script.
    assert.deepEqual(stats.all(), {});
    const decoration = new MvCameraDecoration(model, scripts, new THREE.Group());
    play(decoration.rig, 0);
    assert.equal(scripts.attached[0].component.enabled, false);
    decoration.lateUpdate(45, 16 / 9);
    assert.equal(model.root.scale.x, scaleFor(45));
});

test("a track has what hangs before the camera post-processed with the scene from the start of each clip up to its end", () => {
    const TRACK = "Assembly-CSharp/Sekai.Core.Live.EnablePostEffectToCameraDecorationTrack";
    const CLIP = "Assembly-CSharp/Sekai.Core.Live.EnablePostEffectToCameraDecorationClip";
    const b = new TimelineBuilder();
    const track = b.track(TRACK, "Enable Post Effect To Camera Decoration Track", {
        // Stored out of order, as in the game's data.
        clips: [b.clip({ start: 85.85, duration: 1.5, asset: b.asset(CLIP) }), b.clip({ start: 56.5, duration: 0.5, asset: b.asset(CLIP) })],
    });
    // Another track keeps the timeline going past the clips.
    const filler = b.track(DOF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: 100, asset: b.asset(DOF_CLIP) })] });
    const director = new MvDirector(parseTimeline(b.document([track, filler])));
    const state = director.outputs.find(output => output.track.type === "EnablePostEffectToCameraDecorationTrack");
    const handler = new MvDecorationPostHandler(director, state.layers[0].clips);
    const at = time => {
        director.evaluate(time);
        handler.apply();
        return handler.playing;
    };
    assert.deepEqual([50, 56.5, 56.9, 57, 86, 87.3, 87.4].map(at), [false, true, true, false, true, true, false]);
});
