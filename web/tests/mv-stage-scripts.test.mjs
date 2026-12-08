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
function model(paths, components, drawn = [], screens = null, shape = null) {
    const root = new THREE.Group();
    const nodes = new Map();
    for (const path of paths) {
        const node = new THREE.Group();
        const cut = path.lastIndexOf("/");
        node.userData.name = path.slice(cut + 1);
        (cut < 0 ? root : nodes.get(path.slice(0, cut))).add(node);
        nodes.set(path, node);
    }
    // A path of `drawn` may come with the materials of its mesh.
    const renderers = drawn.map(entry => {
        const [path, materials] = Array.isArray(entry) ? entry : [entry, []];
        const renderer = drawRenderer(nodes.get(path), false);
        renderer.materials.push(...materials);
        shape?.(renderer);
        return renderer;
    });
    // A node named Gone is not there.
    for (const [path, node] of nodes) if (path.endsWith("Gone")) node.visible = false;
    const stats = new MvStats();
    // A primitive for each part of each mesh, should a test give a renderer any.
    const draws = renderers.flatMap(renderer => renderer.meshes.map(mesh => ({ mesh, renderer })));
    const made = { name: "Stage", root, paths: nodes, renderers, draws, components };
    root.updateMatrixWorld(true);
    return { scripts: new MvStageScripts(made, stats, screens), nodes, renderers, stats, root };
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

/** The material of a screen: its strength, and the keywords that were switched for it. */
const screenMaterial = (intensity = 0.3) => {
    const switched = new Map();
    return { number: name => (name === "_Intensity" ? intensity : 0), keyword: (name, on) => switched.set(name, on), switched };
};
const PICTURE = { picture: true }, WHITE = { white: true }, CLEAR = { clear: true }, SUB = { sub: true };
/** What the screens are given to show, with the camera of the screens `subCamera`. */
const screensOf = subCamera => {
    const screens = { subCamera, asked: 0, picture: () => (screens.asked++, PICTURE), white: WHITE, clear: CLEAR };
    return screens;
};
/** A camera of the screens whose picture is `aspect` times as wide as it is high. */
const subCameraOf = (manyCharacters, aspect) => {
    const camera = { manyCharacters, aspect, asked: 0, picture: () => (camera.asked++, SUB) };
    return camera;
};
const monitor = (node, fields, enabled = true) => script("Sekai.Core.LiveMonitor", node, {
    time: 0, imageType: 2, tileX: 0, tileY: 0, isOverrideBgTextureTilingOffset: false, bgTexTilingX: 1, bgTexTilingY: 1, bgTexOffsetX: 0, bgTexOffsetY: 0,
    fps: 0, brightness: 1, fade: 0, fadeColor: { r: 1, g: 1, b: 1, a: 1 }, overrideIntensity: false, intensity: 0.1, baseColor: { r: 0, g: 0, b: 0, a: 1 }, characterIndex: 0,
    ...fields,
}, enabled);

test("a screen shows the tiles of its texture one after another", () => {
    const material = screenMaterial(0.3);
    const { scripts, renderers } = model(["Tiles", "Plain", "Off"], [
        monitor("Tiles", {
            tileX: 5, tileY: 4, fps: 12, brightness: 0.8, fade: 0.25, fadeColor: { r: 1, g: 0.5, b: 0, a: 1 }, baseColor: { r: 0.1, g: 0.2, b: 0.3, a: 1 }, characterIndex: 3,
            isOverrideBgTextureTilingOffset: true, bgTexTilingX: 2, bgTexTilingY: 3, bgTexOffsetX: 0.5, bgTexOffsetY: 0.25,
        }),
        monitor("Plain", { tileX: 1, tileY: 0, fps: 0, overrideIntensity: true, intensity: 0.7 }),
        monitor("Off", { tileX: 2, tileY: 2, fps: 8 }, false),
    ], [["Tiles", [material]], ["Plain", [screenMaterial()]], ["Off", [screenMaterial()]]], screensOf(null));
    scripts.update(12.5);
    const [tiles, plain, off] = renderers.map(renderer => renderer.overrides);
    // The size of a tile across and down, how many there are, and how many a second.
    near(tiles.value("_SheetValue"), [0.2, 0.25, 20, 12]);
    near(tiles.value("_MainTex_ST"), [1, 1, 0, 0]);
    near(tiles.value("_BgTex_ST"), [2, 3, 0.5, 0.25]);
    near(tiles.value("_BaseColor"), [0.1, 0.2, 0.3, 1]);
    near(tiles.value("_FadeColor"), [1, 0.5, 0, 1]);
    near([tiles.value("_Brightness"), tiles.value("_Fade"), tiles.value("_LocalTime"), tiles.value("_CharacterId")], [0.8, 0.25, 12.5, 3]);
    // The material's own strength, unless the screen has one for it; its own texture.
    near([tiles.value("_Intensity"), plain.value("_Intensity")], [0.3, 0.7]);
    assert.equal(tiles.texture("_MainTex"), undefined);
    // A texture that is not cut into tiles is one tile, shown once a second.
    near(plain.value("_SheetValue"), [1, 1, 1, 1]);
    assert.equal(plain.value("_BgTex_ST"), undefined);
    // A screen that is not enabled is left as its material is; without a camera of the screens so are the keywords.
    assert.equal(off, null);
    assert.equal(material.switched.size, 0);
});

test("a screen shows the picture of the frame before", () => {
    const screens = screensOf(null);
    const { scripts, renderers, nodes } = model(["Wall", "Wall/Screen"], [
        monitor("Wall/Screen", { imageType: 0, tileX: 4, tileY: 4, fps: 30 }),
    ], [["Wall/Screen", [screenMaterial()]]], screens);
    nodes.get("Wall").visible = false;
    scripts.update(1);
    assert.equal(renderers[0].overrides, null);
    assert.equal(screens.asked, 0);
    nodes.get("Wall").visible = true;
    scripts.update(2);
    const screen = renderers[0].overrides;
    // The picture is asked for once as the screen is set up, so that it is kept, and again whenever the screen is drawn.
    assert.equal(screens.asked, 1);
    assert.equal(screen.texture("_MainTex"), PICTURE);
    assert.equal(screens.asked, 2);
    // The picture is no sheet of tiles, whatever the screen says of tiles.
    near(screen.value("_SheetValue"), [1, 1, 1, 1]);
    near(screen.value("_MainTex_ST"), [1, 1, 0, 0]);
    // A clip may change what the screen shows: back to its own texture.
    const component = scripts.attached[0].component;
    component.values[component.type.index("imageType")] = 2;
    scripts.update(3);
    assert.equal(screen.texture("_MainTex"), undefined);
    near(screen.value("_SheetValue"), [0.25, 0.25, 16, 30]);
});

test("a screen of the camera of the screens shows what that camera drew", () => {
    const make = subCamera => {
        const material = screenMaterial();
        const made = model(["Screen", "Tiles"], [monitor("Screen", { imageType: 1 }), monitor("Tiles", {})], [["Screen", [material]], ["Tiles", [material]]], screensOf(subCamera));
        made.scripts.update(4);
        return { ...made, material, screen: made.renderers[0].overrides };
    };
    // Its picture, cut to the proportions of the game's screens about its middle: here it is wider, there higher.
    const camera = subCameraOf(false, 2);
    const wide = make(camera);
    // Asked for once as the screen is set up, so that it is kept, and again whenever the screen is drawn.
    assert.equal(camera.asked, 1);
    assert.equal(wide.screen.texture("_MainTex"), SUB);
    assert.equal(camera.asked, 2);
    near(wide.screen.value("_MainTex_ST"), [8 / 9, 1, 1 / 18, 0]);
    near(make(subCameraOf(false, 4 / 3)).screen.value("_MainTex_ST"), [1, 0.75, 0, 0.125]);
    assert.deepEqual([...wide.material.switched], [["_MANY_CHARACTER", false]]);
    assert.deepEqual(wide.stats.list(MV_NOTE_IGNORED), []);
    // The camera draws for this screen alone: the other shows its tiles.
    assert.deepEqual(wide.scripts.watching, [wide.renderers[0]]);
    // Where that camera draws the performers one by one over the screen's own background, the background alone.
    const sideBySide = subCameraOf(true, 2);
    const many = make(sideBySide);
    assert.equal(many.screen.texture("_MainTex"), CLEAR);
    near(many.screen.value("_MainTex_ST"), [1, 1, 0, 0]);
    assert.deepEqual([...many.material.switched], [["_MANY_CHARACTER", true]]);
    // A clip may switch that from frame to frame, and the keyword follows.
    sideBySide.manyCharacters = false;
    many.scripts.update(5);
    assert.equal(many.screen.texture("_MainTex"), SUB);
    assert.deepEqual([...many.material.switched], [["_MANY_CHARACTER", false]]);
    // A video without such a camera leaves the screen white, and its layout as the material has it.
    const none = make(null);
    assert.equal(none.screen.texture("_MainTex"), WHITE);
    assert.equal(none.screen.value("_MainTex_ST"), undefined);
    near(none.screen.value("_SheetValue"), [1, 1, 1, 1]);
    assert.deepEqual(none.stats.list(MV_NOTE_IGNORED), []);
});

test("the camera of the screens draws for a screen in the scene that shows it, enabled or not", () => {
    const { scripts, renderers, nodes } = model(["Shown", "Off", "Away", "Away/Screen"], [
        monitor("Shown", { imageType: 1 }), monitor("Off", { imageType: 1 }, false), monitor("Away/Screen", { imageType: 1 }),
    ], [["Shown", [screenMaterial()]], ["Off", [screenMaterial()]], ["Away/Screen", [screenMaterial()]]], screensOf(subCameraOf(false, 2)));
    nodes.get("Away").visible = false;
    scripts.update(1);
    assert.deepEqual(scripts.watching, [renderers[0], renderers[1]]);
    // A clip that has a screen show something else takes it out of those.
    const shown = scripts.attached[0].component;
    shown.values[shown.type.index("imageType")] = 0;
    nodes.get("Away").visible = true;
    scripts.update(2);
    assert.deepEqual(scripts.watching, [renderers[1], renderers[2]]);
});

test("a BrightnessMaterial gives the renderer of a particle system its strength and the tiling of its texture", () => {
    const root = new THREE.Group();
    const node = new THREE.Group();
    node.userData.name = "Sparks";
    root.add(node);
    const stats = new MvStats();
    const made = {
        name: "effect", root, paths: new Map([["Sparks", node]]), renderers: [],
        components: [
            script("Sekai.Core.Live.MaterialController.BrightnessMaterial", "Sparks", { intensity: 2, mainTexST: { x: 1, y: 1, z: 0, w: 0 } }),
            script("Sekai.Core.Live.ParticleShaderSettings", "Sparks", { mode: 0 }),
            script("Sekai.Core.Live.EffectDrawCameraSelectController", "Sparks", { _displayCameraLayerKind: 0 }),
        ],
    };
    // The renderer of the particle system is not among the model's meshes: it is given apart.
    const particles = drawRenderer(node, false);
    const scripts = new MvStageScripts(made, stats, null, [particles]);
    scripts.update();
    assert.equal(particles.overrides.value("_Intensity"), 2);
    near(particles.overrides.value("_MainTex_ST"), [1, 1, 0, 0]);
    // A clip changes the strength; switched off, the script leaves what it gave last.
    const [{ component }] = scripts.attached;
    component.values[component.type.index("intensity")] = 0.5;
    scripts.update();
    assert.equal(particles.overrides.value("_Intensity"), 0.5);
    component.enabled = false;
    component.values[component.type.index("intensity")] = 1;
    scripts.update();
    assert.equal(particles.overrides.value("_Intensity"), 0.5);
    // The other two are known and not noted; the one that chooses the cameras is kept for the effects to run.
    assert.deepEqual(stats.list(MV_NOTE_IGNORED), []);
    assert.deepEqual(stats.list(MV_NOTE_SCENERY), []);
    assert.deepEqual(scripts.effectCameras.map(({ path, node: at }) => [path, at]), [["Sparks", node]]);
});

test("the scripts of a model: what a clip may animate, what a track finds, and what is left out", () => {
    const { scripts, nodes, stats } = model(["Screen", "Wall", "Wall/Part", "Floor"], [
        script("Sekai.Core.LiveMonitor", "Screen", { imageType: 2, tileX: 4, tileY: 2, fps: 12 }),
        script("Sekai.Core.Live.StageObjDrawCameraSelectController", "Wall/Part"),
        script("Sekai.Core.Live.StageObjDrawCameraSelectController", "Floor"),
        script("Sekai.Core.ShaderPropertyControlGroup", "Floor"),
        script("Sekai.Core.Unheard", "Floor"),
        script("Sekai.Core.LookAtAxis", "Gone", { axis: 1 }),
        { class: "MonoBehaviour", script: null, node: "Wall", enabled: true, fields: {} },
    ]);
    assert.deepEqual(scripts.attached.map(entry => `${entry.path}: ${entry.component.type.name}`), [
        "Screen: LiveMonitor", "Wall/Part: StageObjDrawCameraSelectController", "Floor: StageObjDrawCameraSelectController", "Floor: ShaderPropertyControlGroup",
    ]);
    const monitor = scripts.attached[0].component;
    assert.equal(monitor.values[monitor.type.index("tileX")], 4);
    assert.equal(monitor.values[monitor.type.index("fps")], 12);
    assert.deepEqual(scripts.cameraSelected, [nodes.get("Wall/Part"), nodes.get("Floor")]);
    assert.deepEqual(stats.list(MV_NOTE_IGNORED), ["Stage: ShaderPropertyControlGroup"]);
    assert.deepEqual(stats.list(MV_NOTE_SCENERY).sort(), ["Stage: no node Gone", "Stage: script MonoBehaviour", "Stage: script Assembly-CSharp/Sekai.Core.Unheard"].sort());
});

test("the object of a name is the first node of the name that is there", () => {
    const { scripts, nodes } = model(["Hidden", "Hidden/ChessBG", "Shown", "Shown/ChessBG"], []);
    nodes.get("Hidden").visible = false;
    assert.equal(scripts.find("ChessBG"), nodes.get("Shown/ChessBG"));
    assert.equal(scripts.find("Nothing"), null);
});

test("a PlanarReflection makes the first part of the meshes below it a mirror, and a WaterSurfaceController gives the track its renderer", () => {
    const material = queue => ({ queue });
    const [first, second, other, hiddenOne] = [material(2001), material(2001), material(2000), material(2000)];
    const { scripts, nodes, renderers } = model(["Sea", "Sea/Water", "Sea/Gone", "Wall"], [
        script("Sekai.Rendering.WaterSurfaceController", "Sea/Water"),
        script("Sekai.Rendering.PlanarReflection", "Sea"),
    ], [["Sea/Water", [first, second]], ["Sea/Gone", [hiddenOne]], ["Wall", [other]]], null, renderer => {
        // Two parts to the water's mesh, one to the others'.
        const count = renderer.materials.length;
        for (let i = 0; i < count; i++) renderer.meshes.push({ part: i });
    });
    assert.deepEqual(scripts.waters, [renderers[0]]);
    assert.equal(scripts.mirrors.length, 1);
    const [mirror] = scripts.mirrors;
    assert.equal(mirror.node, nodes.get("Sea"));
    // A node that is not there as the model is put up has no part in it.
    assert.deepEqual(mirror.draws.map(draw => draw.mesh), [renderers[0].meshes[0]]);
    assert.deepEqual([first.queue, second.queue, hiddenOne.queue, other.queue], [2999, 2001, 2000, 2000]);
});
