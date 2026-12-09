/**
 * The effects of a video as the game places them (src/lib/mv/core/effect.ts, src/lib/mv/hierarchy.ts):
 * what a clip of a track of effects places, the node it is placed under, and the nodes whose
 * components the game collects; and that their timeline is read as any other.
 * Run with: node --experimental-strip-types --test tests/mv-effect.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvDirector } from "../src/lib/mv/core/director.ts";
import { collectedNodes, findEffectParent, MvLayerKindWatch, readEffectTemplate } from "../src/lib/mv/core/effect.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MV_SCENE_TREE, nameGameObject } from "../src/lib/mv/hierarchy.ts";
import { TimelineBuilder } from "./mv-helpers.mjs";

const TRACK = "Assembly-CSharp/LiveEffectTrack";
const CLIP = "Assembly-CSharp/LiveEffectClip";

/** A timeline of effects: a track of `name` whose clips place what `templates` say, a second apart. */
function effects(name, templates) {
    const b = new TimelineBuilder();
    const own = b.animationClip("ani_eff_made_up");
    const clips = templates.map((template, i) => b.clip({
        start: i, duration: 1,
        asset: b.asset(CLIP, { template: { trackBinding: null, ...template, ...(template.clip === "own" ? { clip: own } : {}) } }),
    }));
    const document = b.document([b.track(TRACK, name, { clips })]);
    return { ...document, format: "music-video-effect" };
}

test("the timeline of the effects is read as a timeline, its tracks as tracks of the game", () => {
    const timeline = parseTimeline(effects("MainCamera", [{ parentNodeName: "mainCam", prefab: { $ref: { scene: 0 } }, clip: null }]));
    assert.equal(timeline.outputs.length, 1);
    assert.equal(timeline.outputs[0].track.type, "LiveEffectTrack");
    // The clips of the track do not blend: each plays from its start to its end at its own speed.
    const director = new MvDirector(timeline);
    director.evaluate(0.25);
    const mixer = director.outputs[0].layers[0];
    assert.equal(mixer.activeCount, 1);
    assert.equal(mixer.times[0], 0.25);
    // Another format is still refused.
    assert.throws(() => parseTimeline({ ...effects("x", []), format: "music-video-other" }), /format/);
});

test("a clip places the scene its template names, under the node it names, with its own clip where it has one", () => {
    const document = effects("Character0", [
        { parentNodeName: "Right_Hand_Attach", prefab: { $ref: { scene: 3 } }, clip: "own" },
        { prefab: { $ref: { scene: 0 } }, clip: null },
        { parentNodeName: "", prefab: null, clip: null },
        { parentNodeName: "", prefab: { $ref: { container: "live_pv/model/character/head_optional/0083/a05/optional.prefab" } }, clip: null },
    ]);
    const clips = parseTimeline(document).outputs[0].layers[0].clips;
    const [placed, plain, empty, elsewhere] = clips.map(clip => readEffectTemplate(clip, document));
    assert.equal(placed.scene, 3);
    assert.equal(placed.parentNodeName, "Right_Hand_Attach");
    // The member of the clip binary of the clip's own animation clip.
    assert.match(placed.clip, /^clip\/\d+$/);
    assert.deepEqual(plain, { scene: 0, parentNodeName: "", clip: null });
    assert.equal(empty, "no prefab");
    assert.equal(elsewhere, "elsewhere");
});

/** A tree of nodes of the names `shape` gives: `[name, ...children]`. */
function tree(shape) {
    const [name, ...children] = shape;
    return { name, children: children.map(tree) };
}
const PLAIN = { children: node => node.children, name: node => node.name };
const pathOf = (root, node) => {
    const walk = (at, prefix) => {
        if (at === node) return prefix;
        for (const child of at.children) {
            const found = walk(child, prefix ? `${prefix}/${child.name}` : child.name);
            if (found !== null) return found;
        }
        return null;
    };
    return walk(root, "");
};

test("the node an effect is placed under is found as the game finds it", () => {
    const root = tree(["Character0",
        ["Position", ["PositionOffset", ["Hip", ["Left_Toe"], ["Right_Hand_Attach"]]]],
        ["CharacterShadow0", ["Left_Toe", ["CharacterCrossShadow"]], ["Right_Toe", ["CharacterCrossShadow"]]],
    ]);
    const find = path => {
        const found = findEffectParent(root, path, PLAIN);
        return found && pathOf(root, found);
    };
    // An empty path is the bound object itself.
    assert.equal(find(""), "");
    // The first segment names a node at any depth, the first in depth-first order; the object itself does not count.
    assert.equal(find("Right_Hand_Attach"), "Position/PositionOffset/Hip/Right_Hand_Attach");
    assert.equal(find("Character0"), null);
    // Each later segment names a child: the toe of the skeleton has no such child, and the search goes on past it.
    assert.equal(find("Left_Toe/CharacterCrossShadow"), "CharacterShadow0/Left_Toe/CharacterCrossShadow");
    assert.equal(find("Right_Toe/CharacterCrossShadow"), "CharacterShadow0/Right_Toe/CharacterCrossShadow");
    assert.equal(find("Hip/Right_Hand_Attach"), "Position/PositionOffset/Hip/Right_Hand_Attach");
    assert.equal(find("Hip/Nothing"), null);
});

test("the search does not look below a node of the first name again whose children do not match", () => {
    // The game's `FindChild` goes into a node of another name for the first segment, and into one of that name for the
    // rest alone: a node of the first name below another of that name is not found where the upper one does not lead on.
    const root = tree(["Effect", ["A", ["A", ["B"]]], ["C", ["A", ["B"]]]]);
    const found = findEffectParent(root, "A/B", PLAIN);
    assert.equal(pathOf(root, found), "C/A/B");
});

test("the game collects the components of the root, whether it is active or not, and of the nodes below whose switches are all on", () => {
    const root = tree(["eff", ["on", ["on below"], ["off below"]], ["off", ["under off"]]]);
    const off = new Set(["off below", "off", "eff"]);
    const names = collectedNodes(root, PLAIN, node => !off.has(node.name)).map(node => node.name);
    assert.deepEqual(names, ["eff", "on", "on below"]);
});

test("the objects the player adds around the game objects are not game objects, and their children count as their parent's", () => {
    const camera = new THREE.Group(), stand = new THREE.Group(), wrapper = new THREE.Group(), node = new THREE.Group();
    nameGameObject(camera, "MainCamera");
    nameGameObject(stand, "mainCam");
    nameGameObject(node, "Camera");
    camera.add(stand);
    stand.add(wrapper);
    wrapper.add(node);
    // A node of a model file is named by GLTFLoader as its file names it.
    const decoration = new THREE.Group();
    decoration.userData.name = "CameraDecoration";
    node.add(new THREE.Group().add(decoration));
    assert.deepEqual(MV_SCENE_TREE.children(stand).map(MV_SCENE_TREE.name), ["Camera"]);
    assert.equal(findEffectParent(camera, "Camera", MV_SCENE_TREE), node);
    assert.equal(findEffectParent(camera, "mainCam/Camera/CameraDecoration", MV_SCENE_TREE), decoration);
});

/** The value a clip gives over time: `steps` as [from, value], the first from 0. */
const stepped = steps => at => {
    let value = steps[0][1];
    for (const [from, kind] of steps) if (at >= from) value = kind;
    return value;
};

test("an effect that chooses its cameras stays drawn by both until a clip changes the value from the one it stores", () => {
    const watch = new MvLayerKindWatch(0);
    // The value it stores and the clip's are the same: nothing changes, whatever the value names.
    assert.equal(watch.advance(5, stepped([[0, 0]])), 2);
    assert.equal(watch.chosen, false);
    // A clip that says both for a moment, then the main camera: the first is a change, the second another.
    const blink = new MvLayerKindWatch(0);
    assert.equal(blink.advance(0, stepped([[0, 2], [0.02, 0]])), 2);
    assert.equal(blink.chosen, true);
    assert.equal(blink.advance(1, stepped([[0, 2], [0.02, 0]])), 0);
    // Stored both, a clip of the main camera alone.
    assert.equal(new MvLayerKindWatch(2).advance(1, stepped([[0, 0]])), 0);
    // The second camera, then back.
    const back = new MvLayerKindWatch(0);
    assert.equal(back.advance(1.5, stepped([[0, 0], [1, 1]])), 1);
    assert.equal(back.advance(2.5, stepped([[0, 0], [1, 1], [2, 0]])), 0);
});

test("playing to a time and going there at once give the same cameras, and going back starts again", () => {
    const value = stepped([[0, 0], [0.5, 1], [0.51, 0], [3, 2]]);
    const played = new MvLayerKindWatch(0), sought = new MvLayerKindWatch(0);
    const kinds = new Set();
    // Frames of uneven lengths, the change to the second camera shorter than one.
    for (let t = 0, n = 0; t <= 4; t += 0.013 + 0.02 * (n++ % 3)) {
        const kind = played.advance(t, value);
        kinds.add(kind);
        assert.equal(kind, new MvLayerKindWatch(0).advance(t, value), `at ${t}`);
    }
    // The grid sees the value of a moment between two frames of the player (0.5 s is a point of it).
    assert.ok(kinds.has(1));
    assert.equal(played.advance(4, value), sought.advance(4, value));
    assert.equal(sought.advance(4, value), 2);
    // Back before the change: both again.
    assert.equal(played.advance(0.2, value), 2);
    assert.equal(played.chosen, false);
});

test("the clips are read once at each point, so going back and on again costs nothing more, and a reset reads them again", () => {
    const inner = stepped([[0, 0], [1, 1], [2, 0], [3, 2]]);
    let reads = 0;
    const value = at => (reads++, inner(at));
    const watch = new MvLayerKindWatch(0);
    assert.equal(watch.advance(4, value), 2);
    assert.equal(reads, 241);
    for (const [t, kind] of [[1.5, 1], [0.5, 2], [2.5, 0], [3.99, 2], [0, 2], [4, 2]]) assert.equal(watch.advance(t, value), kind, `at ${t}`);
    assert.equal(reads, 241);
    assert.equal(watch.advance(4.5, value), 2);
    assert.equal(reads, 271);
    watch.reset();
    assert.equal(watch.advance(1.5, value), 1);
    assert.equal(reads, 271 + 91);
});
