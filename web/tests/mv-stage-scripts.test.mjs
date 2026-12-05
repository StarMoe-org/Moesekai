/**
 * What the scripts of the models of a stage do while a video plays
 * (src/lib/mv/components/stage.ts). The models, their scripts and their renderers are made up.
 * Run with: node --experimental-strip-types --test tests/mv-stage-scripts.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_NOTE_IGNORED } from "../src/lib/mv/binding.ts";
import { MV_MAIN_CAMERA_NODE, MvStageScripts, unityEulerAngles } from "../src/lib/mv/components/stage.ts";
import { MV_NOTE_SCENERY } from "../src/lib/mv/core/stagePlan.ts";
import { drawRenderer } from "../src/lib/mv/draw.ts";
import { MvStats } from "../src/lib/mv/stats.ts";

const GAME = "Assembly-CSharp/";
const script = (name, node, fields = {}, enabled = true) => ({ class: "MonoBehaviour", script: `${GAME}${name}`, node, enabled, fields });

/**
 * A model with a node at each of `paths`, a node below the one its path names; those of `drawn`
 * draw a mesh.
 */
function model(paths, components, drawn = []) {
    const root = new THREE.Group();
    const nodes = new Map();
    for (const path of paths) {
        const node = new THREE.Group();
        const cut = path.lastIndexOf("/");
        node.userData.name = path.slice(cut + 1);
        (cut < 0 ? root : nodes.get(path.slice(0, cut))).add(node);
        nodes.set(path, node);
    }
    const renderers = drawn.map(path => drawRenderer(nodes.get(path), false));
    const stats = new MvStats();
    const made = { name: "Stage", root, paths: nodes, renderers, components };
    root.updateMatrixWorld(true);
    return { scripts: new MvStageScripts(made, stats), nodes, renderers, stats, root };
}

const near = (actual, expected, tolerance = 1e-6) => {
    assert.equal(actual.length, expected.length);
    expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < tolerance, `[${i}] ${actual[i]} != ${value}`));
};

/** The product of two quaternions (x, y, z, w): `b` first, then `a`. */
const times = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const about = (axis, degrees) => {
    const half = degrees * Math.PI / 360, turn = [0, 0, 0, Math.cos(half)];
    turn[axis] = Math.sin(half);
    return turn;
};
/** Unity's rotation of the Euler angles (x, y, z): about z first, then x, then y. */
const unityRotation = (x, y, z) => times(about(1, y), times(about(0, x), about(2, z)));

test("Unity's Euler angles of a rotation", () => {
    near(unityEulerAngles([], 0, 0, 0, 1), [0, 0, 0]);
    for (const angles of [[30, 0, 0], [0, 90, 0], [0, 0, 45], [20, 40, 10], [-35, 143, -80], [60, -170, 5]]) {
        near(unityEulerAngles([], ...unityRotation(...angles)), angles, 1e-9);
    }
    // A quarter turn about x leaves one angle for the other two: it is that about y.
    near(unityEulerAngles([], ...unityRotation(90, 30, 0)), [90, 30, 0], 1e-3);
    near(unityEulerAngles([], ...unityRotation(-90, 30, 0)), [-90, 30, 0], 1e-3);
});

test("a ShaderProperty gives its renderer a colour and the way its node points upwards", () => {
    const { scripts, nodes, renderers } = model(["Lamps", "Lamps/Lamp"], [
        script("Sekai.Core.ShaderProperty", "Lamps/Lamp", { color: { r: 0.5, g: 1, b: 0.25, a: 1 }, intensity: 2, autoDisableRenderer: true }),
    ], ["Lamps/Lamp"]);
    const [renderer] = renderers;
    assert.equal(renderer.overrides, null);
    // The lamp lies on its side: its y points along the scene's x.
    nodes.get("Lamps").quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
    nodes.get("Lamps").scale.setScalar(3);
    nodes.get("Lamps").updateMatrixWorld(true);
    scripts.update();
    near(renderer.overrides.value("_Color"), [1, 2, 0.5, 2]);
    near(renderer.overrides.value("_YAxis").slice(0, 3), [1, 0, 0]);
    assert.equal(renderer.enabled, true);
    // A clip changes the fields of the script; the next frame paints with them.
    const [{ component }] = scripts.attached;
    assert.equal(scripts.attached[0].path, "Lamps/Lamp");
    component.values[component.type.index("intensity")] = 0;
    scripts.update();
    near(renderer.overrides.value("_Color"), [0, 0, 0, 0]);
    assert.equal(renderer.enabled, false);
    component.values[component.type.index("autoDisableRenderer")] = 0;
    scripts.update();
    assert.equal(renderer.enabled, true);
});

test("a ShaderProperty leaves a renderer a clip switches to the clip, and rests while it is not there", () => {
    const { scripts, nodes, renderers } = model(["Lamp", "Other"], [
        script("Sekai.Core.ShaderProperty", "Lamp", { color: { r: 1, g: 1, b: 1, a: 0 }, intensity: 1, autoDisableRenderer: true }),
        script("Sekai.Core.ShaderProperty", "Other", { color: { r: 1, g: 0, b: 0, a: 1 }, intensity: 1, autoDisableRenderer: false }, false),
    ], ["Lamp", "Other"]);
    const [lamp, other] = renderers;
    lamp.enabledAnimated = true;
    nodes.get("Other").visible = false;
    scripts.update();
    // The colour is clear, and the renderer is the clip's to switch.
    assert.equal(lamp.enabled, true);
    near(lamp.overrides.value("_Color"), [1, 1, 1, 0]);
    // A node that is not there has painted nothing.
    assert.equal(other.overrides, null);
    // Once it is there it paints once, although it is not enabled; later changes are not seen.
    nodes.get("Other").visible = true;
    scripts.update();
    near(other.overrides.value("_Color"), [1, 0, 0, 1]);
    const component = scripts.attached[1].component;
    component.values[component.type.index("intensity")] = 5;
    scripts.update();
    near(other.overrides.value("_Color"), [1, 0, 0, 1]);
    component.enabled = true;
    scripts.update();
    near(other.overrides.value("_Color"), [5, 0, 0, 5]);
});

test("a group gives the properties it lists its colour, its strength, or both", () => {
    const lamp = name => script("Sekai.Core.ShaderProperty", name, { color: { r: 1, g: 1, b: 1, a: 1 }, intensity: 1 });
    const group = (node, fields, properties) => script("Sekai.Core.ShaderPropertyGroup", node, { ...fields, properties: properties.map(component => ({ $ref: { component } })) });
    const { scripts, renderers } = model(["A", "B", "C", "Colours", "Strengths"], [
        lamp("A"), lamp("B"), lamp("C"),
        group("Colours", { color: { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }, overrideColor: true, intensity: 9, overrideIntensity: false }, [0, 1]),
        // What a group lists that is no property, or is not there, is passed over.
        group("Strengths", { color: { r: 9, g: 9, b: 9, a: 9 }, overrideColor: false, intensity: 0.5, overrideIntensity: true }, [1, 2, 3, 40]),
    ], ["A", "B", "C"]);
    scripts.update();
    near(renderers[0].overrides.value("_Color"), [0.2, 0.4, 0.6, 0.8]);
    near(renderers[1].overrides.value("_Color"), [0.1, 0.2, 0.3, 0.4]);
    near(renderers[2].overrides.value("_Color"), [0.5, 0.5, 0.5, 0.5]);
});

test("a CharacterAdjuster scales its node to the height of the performer at its position", () => {
    const { scripts, nodes } = model(["Mic", "Stand", "Spare"], [
        script("Sekai.Core.CharacterAdjuster", "Mic", { _formationId: 0 }),
        script("Sekai.Core.CharacterAdjuster", "Stand", { _formationId: 2 }),
        script("Sekai.Core.CharacterAdjuster", "Spare", { _formationId: 5 }),
    ]);
    const heights = [1.58, 1.7, 1.45];
    scripts.adjust(formation => heights[formation] ?? NaN);
    near(nodes.get("Mic").scale.toArray(), [1.58, 1.58, 1.58]);
    near(nodes.get("Stand").scale.toArray(), [1.45, 1.45, 1.45]);
    // No performer stands at the position: the node keeps its size.
    near(nodes.get("Spare").scale.toArray(), [1, 1, 1]);
});

test("a CopyTransform puts its node where the object it names is", () => {
    const { scripts, nodes, root } = model(["Rig", "Rig/Frame", "Rig/Loose", "Rig/Off"], [
        script("Sekai.Core.Live.CopyTransform", "Rig/Frame", { parentNodeName: MV_MAIN_CAMERA_NODE }),
        script("Sekai.Core.Live.CopyTransform", "Rig/Loose", { parentNodeName: "" }),
        script("Sekai.Core.Live.CopyTransform", "Rig/Off", { parentNodeName: MV_MAIN_CAMERA_NODE }, false),
    ]);
    const rig = nodes.get("Rig"), frame = nodes.get("Rig/Frame");
    rig.position.set(1, 2, 3);
    rig.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    rig.scale.setScalar(2);
    frame.scale.set(1, 2, 3);
    const stand = new THREE.Group();
    stand.position.set(-4, 1.5, 6);
    stand.quaternion.setFromEuler(new THREE.Euler(0.2, -1.1, 0.4));
    stand.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    const asked = [];
    scripts.follow(new THREE.Vector3(), name => {
        asked.push(name);
        return name === MV_MAIN_CAMERA_NODE ? stand : null;
    });
    // One that names nothing, and one that is not enabled, ask for nothing and stay.
    assert.deepEqual(asked, [MV_MAIN_CAMERA_NODE]);
    near(frame.getWorldPosition(new THREE.Vector3()).toArray(), [-4, 1.5, 6]);
    near(frame.getWorldQuaternion(new THREE.Quaternion()).toArray(), stand.quaternion.toArray());
    near(frame.scale.toArray(), [1, 2, 3]);
    near(nodes.get("Rig/Loose").position.toArray(), [0, 0, 0]);
    near(nodes.get("Rig/Off").position.toArray(), [0, 0, 0]);
});

test("a LookAtAxis turns its node about one axis towards the camera", () => {
    const forwardOf = node => new THREE.Vector3(0, 0, 1).applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion())).toArray();
    const { scripts, nodes, root } = model(["Yaw", "Pitch", "Turned", "Turned/Yaw", "Still"], [
        script("Sekai.Core.LookAtAxis", "Yaw", { axis: 1 }),
        script("Sekai.Core.LookAtAxis", "Pitch", { axis: 0 }),
        script("Sekai.Core.LookAtAxis", "Turned/Yaw", { axis: 1 }),
        script("Sekai.Core.LookAtAxis", "Still", { axis: 1 }, false),
    ]);
    nodes.get("Pitch").position.set(10, 0, 0);
    nodes.get("Turned").position.set(-6, 0, 2);
    nodes.get("Turned").quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1);
    nodes.get("Turned/Yaw").position.set(1, 0, 2);
    root.updateMatrixWorld(true);
    scripts.follow(new THREE.Vector3(3, 5, 4), () => null);
    // Its z points away from the camera, level: from (3, 4) to (0, 0) on the ground.
    near(forwardOf(nodes.get("Yaw")), [-0.6, 0, -0.8]);
    // About x alone the node tips by the angle the camera is above it.
    const pitch = nodes.get("Pitch"), away = new THREE.Vector3(10, 0, 0).sub(new THREE.Vector3(3, 5, 4));
    const tip = Math.asin(-away.y / away.length());
    near(pitch.quaternion.toArray(), [Math.sin(tip / 2), 0, 0, Math.cos(tip / 2)]);
    // Below a node that is turned itself, the node still ends up facing away from the camera.
    const inner = nodes.get("Turned/Yaw");
    const place = inner.getWorldPosition(new THREE.Vector3());
    const level = new THREE.Vector3(place.x - 3, 0, place.z - 4).normalize();
    near(forwardOf(inner), level.toArray());
    near(nodes.get("Still").quaternion.toArray(), [0, 0, 0, 1]);
});

test("the scripts of a model: what a clip may animate, what a track finds, and what is left out", () => {
    const { scripts, nodes, stats } = model(["Screen", "Wall", "Wall/Part", "Floor"], [
        script("Sekai.Core.LiveMonitor", "Screen", { imageType: 2, tileX: 4, tileY: 2, fps: 12 }),
        script("Sekai.Core.Live.StageObjDrawCameraSelectController", "Wall/Part"),
        script("Sekai.Core.Live.StageObjDrawCameraSelectController", "Floor"),
        script("Sekai.Rendering.PlanarReflection", "Floor"),
        script("Sekai.Core.Unheard", "Floor"),
        script("Sekai.Core.LookAtAxis", "Gone", { axis: 1 }),
        { class: "MonoBehaviour", script: null, node: "Wall", enabled: true, fields: {} },
    ]);
    assert.deepEqual(scripts.attached.map(entry => `${entry.path}: ${entry.component.type.name}`), [
        "Screen: LiveMonitor", "Wall/Part: StageObjDrawCameraSelectController", "Floor: StageObjDrawCameraSelectController", "Floor: PlanarReflection",
    ]);
    const monitor = scripts.attached[0].component;
    assert.equal(monitor.values[monitor.type.index("tileX")], 4);
    assert.equal(monitor.values[monitor.type.index("fps")], 12);
    assert.deepEqual(scripts.cameraSelected, [nodes.get("Wall/Part"), nodes.get("Floor")]);
    assert.deepEqual(stats.list(MV_NOTE_IGNORED), ["Stage: PlanarReflection"]);
    assert.deepEqual(stats.list(MV_NOTE_SCENERY).sort(), ["Stage: no node Gone", "Stage: script MonoBehaviour", "Stage: script Assembly-CSharp/Sekai.Core.Unheard"].sort());
});

test("the object of a name is the first node of the name that is there", () => {
    const { scripts, nodes } = model(["Hidden", "Hidden/ChessBG", "Shown", "Shown/ChessBG"], []);
    nodes.get("Hidden").visible = false;
    assert.equal(scripts.find("ChessBG"), nodes.get("Shown/ChessBG"));
    assert.equal(scripts.find("Nothing"), null);
});
