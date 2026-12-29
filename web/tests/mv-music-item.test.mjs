/**
 * What a performer holds (src/lib/mv/core/musicItem.ts, src/lib/mv/components/musicItem.ts): which
 * items of a video's data the game puts up and by which names its tracks find them, how an item is
 * set up for its performer, how its script draws it by its opacity, and the tracks of the script.
 * Run with: node --experimental-strip-types --test tests/mv-music-item.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvBoundOutput } from "../src/lib/mv/core/animator.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { MvDirector } from "../src/lib/mv/core/director.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import {
    MV_KEYBOARD_ADJUSTER, MV_MUSIC_ITEM_OPAQUE_SHADER, MV_MUSIC_ITEM_TRANSPARENT_SHADER, isMusicItemTrack, keyboardAdjusted, musicItemEntries, musicItemRoutes, musicItemLook, musicItemOverrideScale,
    musicItemTracks, mvMusicItemAsset,
} from "../src/lib/mv/core/musicItem.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MvMusicItem } from "../src/lib/mv/components/musicItem.ts";
import { drawRenderer } from "../src/lib/mv/draw.ts";
import { MvMaterial } from "../src/lib/mv/material.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { MvActivationHandler, MvMusicItemScaleOverrideHandler, MvMusicItemUvScrollHandler } from "../src/lib/mv/tracks.ts";
import { ACTIVATION_ASSET, ACTIVATION_TRACK, ANIMATION_TRACK, TimelineBuilder, encodeClip } from "./mv-helpers.mjs";

const f = Math.fround;
const SCRIPT = "Assembly-CSharp/Sekai.Core.MusicItemModel";
const UV_SCROLL_TRACK = "Assembly-CSharp/Sekai.Core.Live.MusicItemUvScrollTrack";
const UV_SCROLL_CLIP = "Assembly-CSharp/Sekai.Core.Live.MusicItemUvScrollClip";
const SCALE_TRACK = "Assembly-CSharp/Sekai.Core.Live.MusicItemScaleOverrideTrack";
const SCALE_CLIP = "Assembly-CSharp/Sekai.Core.Live.MusicItemScaleOverrideClip";

test("the tracks of an item are named after the position among all performers and the entry among its items", () => {
    assert.deepEqual(musicItemTracks(7, 0), {
        name: "MusicItem7_0", mv: "MusicItem7_0_MV", opacity: "MusicItem7_0_Opacity", uvScroll: "MusicItem7_0_UvScroll", scaleOverride: "MusicItem7_0_ScaleOverride",
    });
    assert.equal(mvMusicItemAsset(24), "live_pv/model/music_item/0024/item");
});

test("an item is put up where its performer is and a track has its name or its _MV name, each of its own", () => {
    const performer = (formation, items) => ({ formation, info: { musicItemInfos: items.map(([id, own = 0]) => ({ id, useNonDefaultShader: own })) } });
    const performers = [performer(0, [[2]]), performer(1, [[5], [6]]), performer(2, [[4]]), performer(5, [[46, 1]]), performer(6, [[2]])];
    const names = new Set(["MusicItem0_0", "MusicItem1_1_MV", "MusicItem5_0", "MusicItem6_0_MV", "MusicItem3_0", "Character2"]);
    const entries = musicItemEntries(performers, names);
    assert.deepEqual(entries.map(entry => [entry.tracks.name, entry.id, entry.ownShaders, entry.named]), [
        ["MusicItem0_0", 2, false, true],
        // The first item of the second performer has no track: the game puts it nowhere.
        ["MusicItem1_1", 6, false, false],
        ["MusicItem5_0", 46, true, true],
        // The same item as the first performer's, for a performer of its own.
        ["MusicItem6_0", 2, false, false],
    ]);
    // The track of a position without a performer finds nothing.
    assert.ok(!entries.some(entry => entry.formation === 3));
});

test("the tracks of an item's script find it only where a track has the item's own name, and every track of an item is known", () => {
    const performers = [{ formation: 0, info: { musicItemInfos: [{ id: 2 }] } }, { formation: 1, info: { musicItemInfos: [{ id: 5 }] } }];
    const entries = musicItemEntries(performers, new Set(["MusicItem0_0", "MusicItem0_0_MV", "MusicItem1_0_MV"]));
    const items = entries.map(entry => ({ entry }));
    const { objects, scripts } = musicItemRoutes(items);
    assert.deepEqual([...objects].map(([name, item]) => [name, item.entry.id]), [["MusicItem0_0", 2], ["MusicItem0_0_MV", 2], ["MusicItem1_0", 5], ["MusicItem1_0_MV", 5]]);
    // The item of only an _MV track is moved, but its script is never bound (CharacterNode.cs:271-284).
    assert.deepEqual([...scripts].map(([name, item]) => [name, item.entry.id]), [["MusicItem0_0_UvScroll", 2], ["MusicItem0_0_ScaleOverride", 2]]);
    // The tracks of an item that is not put up are left out, and nothing else is taken for one.
    for (const name of ["MusicItem3_0", "MusicItem3_0_MV", "MusicItem3_0_Opacity", "MusicItem12_1_UvScroll"]) assert.ok(isMusicItemTrack(name), name);
    for (const name of ["MusicItem", "MusicItem3", "MusicItem3_0x", "Character3_MusicItem0_0"]) assert.ok(!isMusicItemTrack(name), name);
});

test("the script hides an item of no opacity, draws one of full opacity opaque and any other seen through", () => {
    assert.equal(musicItemLook(1), "opaque");
    assert.equal(musicItemLook(1.5), "opaque");
    assert.equal(musicItemLook(0.999), "transparent");
    assert.equal(musicItemLook(0.001), "transparent");
    assert.equal(musicItemLook(0), "hidden");
    assert.equal(musicItemLook(-1), "hidden");
    assert.equal(musicItemLook(Number.NaN), "hidden");
    // While the game hides the performers' meshes, whatever the opacity.
    assert.equal(musicItemLook(1, false), "hidden");
});

test("a scale override scales an item for a performer of 1.5 metres or more to the clip's scale, and a shorter one less", () => {
    assert.equal(musicItemOverrideScale(1.56, 2), f(f(1.56) * f(2 / f(1.56))));
    assert.ok(Math.abs(musicItemOverrideScale(1.7, 1.5) - 1.5) < 1e-6);
    assert.equal(musicItemOverrideScale(1.4, 1.5), f(f(1.4) * f(f(1.5) / f(1.5))));
});

test("the parts of a keyboard named bottom rise with the lift of the shoes, and the others move along their x axis by it", () => {
    const [x, y, z] = keyboardAdjusted("bottom_02", [0.02, 0.1, 0.3], 0.04);
    assert.deepEqual([x, z], [f(0.02), f(0.3)]);
    assert.equal(y, f(f(f(0.03) / f(f(Math.exp(f(f(0.04) * -50))) + 1)) + f(0.1)));
    // Without a lift, half of the three centimetres.
    assert.ok(Math.abs(keyboardAdjusted("bottom_01", [0, 0, 0], 0)[1] - 0.015) < 1e-7);
    assert.deepEqual(keyboardAdjusted("top_bar_02", [0.5, 0.1, 0], 0.04), [f(0.54), f(0.1), 0]);
});

/** A renderer as far as the materials need one. */
const fakeRenderer = { stats: new MvStats(), globals: { value: () => undefined, texture: () => null }, gl: { TEXTURE_2D: 0x0de1 }, textures: { named: () => null } };
const shader = (name, queue) => ({ name, queue, properties: new Map([["_MainTex", { texture: { name: "white" } }]]), passes: [], deferred: [] });
const OPAQUE = shader(MV_MUSIC_ITEM_OPAQUE_SHADER, 2450), TRANSPARENT = shader(MV_MUSIC_ITEM_TRANSPARENT_SHADER, 3000);

const named = (name, ...children) => {
    const node = new THREE.Group();
    node.userData.name = name;
    for (const child of children) node.add(child);
    return node;
};

/**
 * A guitar as the scenery gives it: `item` with a mesh `Item`, and `Position/{OffsetValue,
 * PositionOffset/Root/Guitar}`; `keyboard` puts adjusted parts below `PositionOffset` instead.
 */
function madeUpItem({ keyboard = false, offset = true, shaderOf = shader("Sekai/Live/Character/Toon", 2450) } = {}) {
    const guitar = named("Guitar"), bottom = named("bottom_02"), bar = named("top_bar_02");
    bottom.position.set(-0.02, 0.1, 0);
    bar.position.set(-0.5, 0.2, 0);
    const root = named("Root", ...(keyboard ? [bottom, bar] : [guitar]));
    const heel = named("PositionOffset", root);
    const position = named("Position", named("OffsetValue"), ...(offset ? [heel] : [root]));
    const mesh = named("Item");
    const item = named("item", mesh, position);
    const scene = new THREE.Group(), group = new THREE.Group();
    scene.add(item);
    group.add(scene);
    const paths = new Map();
    const walk = (node, prefix) => {
        for (const child of node.children) {
            const path = prefix ? `${prefix}/${child.userData.name}` : child.userData.name;
            paths.set(path, child);
            walk(child, path);
        }
    };
    walk(item, "");
    const renderer = drawRenderer(mesh, true);
    const material = new MvMaterial(fakeRenderer, "mtl_itm_01", shaderOf, { renderQueue: -1, floats: { _OutlineWidth: 0.001, _CharacterId: 0 }, keywords: { valid: ["_MADE_UP"] } }, []);
    renderer.materials.push(material);
    const draw = { mesh, renderer, material };
    const components = keyboard ? ["Position/PositionOffset/Root/bottom_02", "Position/PositionOffset/Root/top_bar_02"].map(node => ({
        class: "MonoBehaviour", script: MV_KEYBOARD_ADJUSTER, node, enabled: true, fields: {},
    })) : [];
    return { group, root: item, paths, renderers: [renderer], draws: [draw], components, animated: true, pose() {}, dispose() {}, nodes: { position, heel, guitar, bottom, bar } };
}

const entry = (formation = 3, { ownShaders = false } = {}) => ({ formation, index: 0, id: 2, ownShaders, tracks: musicItemTracks(formation, 0), named: true });
const SHADERS = { opaque: OPAQUE, transparent: TRANSPARENT };

test("an item is scaled by the height of its performer and lifted by its shoes, as the game sets it up", () => {
    const model = madeUpItem();
    new MvMusicItem(entry(), model, { height: 1.56, heelOffset: 0.03 }, SHADERS);
    assert.deepEqual(model.nodes.position.scale.toArray(), [1.56, 1.56, 1.56]);
    assert.equal(model.nodes.heel.position.y, 0.03);
    // An item without the node of the lift is only scaled.
    const flat = madeUpItem({ offset: false });
    new MvMusicItem(entry(), flat, { height: 1.6, heelOffset: 0.03 }, SHADERS);
    assert.deepEqual(flat.nodes.position.scale.toArray(), [1.6, 1.6, 1.6]);
    assert.equal(flat.nodes.heel.position.y, 0);
});

test("the parts of a keyboard below the node of the lift move for it, and the node stays", () => {
    const model = madeUpItem({ keyboard: true });
    new MvMusicItem(entry(), model, { height: 1.5, heelOffset: 0.04 }, SHADERS);
    assert.equal(model.nodes.heel.position.y, 0);
    // The scene is Unity's mirror image along x: Unity's x of the bar grows by the lift.
    assert.equal(model.nodes.bar.position.x, -f(f(0.5) + f(0.04)));
    assert.equal(model.nodes.bar.position.y, f(0.2));
    assert.equal(model.nodes.bottom.position.x, -f(0.02));
    assert.ok(model.nodes.bottom.position.y > 0.1 + 0.015);
});

test("the script draws the item opaque, seen through or not at all by its opacity, with its prefab's properties", () => {
    const model = madeUpItem();
    const item = new MvMusicItem(entry(4), model, { height: 1.56, heelOffset: 0 }, SHADERS);
    const [draw] = model.draws;
    const renderer = model.renderers[0];
    item.lateUpdate(false);
    assert.equal(draw.material.shader, OPAQUE);
    assert.equal(draw.material.queue, 2450);
    assert.equal(draw.material.value("_OutlineWidth"), 0.001);
    assert.equal(draw.material.value("_CharacterId"), 4);
    assert.equal(draw.material.value("_Transparency"), 0);
    assert.ok(draw.material.keywords.has("_MADE_UP"));
    assert.ok(renderer.enabled);
    // The other material is built beforehand too.
    assert.deepEqual(item.materials.map(material => material.shader.name), [MV_MUSIC_ITEM_OPAQUE_SHADER, MV_MUSIC_ITEM_TRANSPARENT_SHADER]);

    item.script.values[0] = 0.25;
    item.lateUpdate(true);
    assert.equal(draw.material.shader, TRANSPARENT);
    assert.equal(draw.material.queue, 3000);
    assert.equal(draw.material.value("_Transparency"), 0.25);
    assert.equal(draw.material.value("_CharacterId"), 4);
    assert.equal(draw.material.value("_CharacterReflectionOff"), 1);

    // A clip may switch a renderer off; while the script runs it switches it on again.
    renderer.enabled = false;
    item.script.values[0] = 1;
    item.lateUpdate(false);
    assert.ok(renderer.enabled);
    assert.equal(draw.material.shader, OPAQUE);

    item.script.values[0] = 0;
    item.lateUpdate(false);
    assert.ok(!renderer.enabled);
    assert.ok(!item.shownIn(1));

    // A script a clip switched off leaves everything as it last set it.
    item.script.enabled = false;
    item.script.values[0] = 0.5;
    item.lateUpdate(false);
    assert.ok(!renderer.enabled);
    assert.equal(draw.material.shader, OPAQUE);

    // Hidden with the performers' meshes, whatever the opacity.
    item.script.enabled = true;
    item.script.values[0] = 1;
    item.meshVisible = false;
    item.lateUpdate(false);
    assert.ok(!renderer.enabled);
});

test("an item marked to keep its prefab's materials keeps them, without opacity, and one the game does not allow is not drawn", () => {
    const lightMap = madeUpItem({ shaderOf: shader("Sekai/Live/Stage/LightMap", 2000) });
    const own = lightMap.draws[0].material;
    const item = new MvMusicItem(entry(3, { ownShaders: true }), lightMap, { height: 1.5, heelOffset: 0 }, SHADERS);
    item.script.values[0] = 0.5;
    item.scroll([2, 1], [0.5, 0]);
    item.lateUpdate(false);
    assert.equal(lightMap.draws[0].material, own);
    assert.equal(own.value("_CharacterId"), 0);
    assert.deepEqual(Array.from(own.value("_MainTex_ST")), [2, 1, 0.5, 0]);
    assert.deepEqual(item.draws, lightMap.draws);
    assert.deepEqual(item.materials, []);

    const notes = [];
    const other = new MvMusicItem(entry(3, { ownShaders: true }), madeUpItem({ shaderOf: shader("Sekai/Live/Stage/Default", 2000) }), { height: 1.5, heelOffset: 0 }, SHADERS, detail => notes.push(detail));
    assert.deepEqual(other.draws, []);
    assert.equal(notes.length, 1);
});

/** Plays on `rig` from 0 to 10 seconds a clip of constant curves `bindings` (`[path, attribute, classId, customType, script]`) at `values`. */
function play(rig, bindings, values, time = 5) {
    const b = new TimelineBuilder();
    const director = new MvDirector(parseTimeline(b.document([b.track(ANIMATION_TRACK, rig.name, { clips: [b.animation("a", { start: 0, duration: 10 })] })])));
    const state = director.outputs.find(output => output.animation);
    const stats = new MvStats();
    const data = MvClip.parse(encodeClip({ name: "a", stop: 10, constants: values, bindings: bindings.map(binding => [...binding, 0]), scripts: [SCRIPT] }));
    const output = new MvBoundOutput(state, rig.animator, state.layers.map(mixer => mixer.clips.map(entry => rig.bind(data, entry.animation.loop, stats))));
    director.evaluate(time);
    rig.animator.begin();
    output.apply();
    rig.animator.write();
    return stats.all();
}

test("a clip animates the script's opacity on the root of the item, and switches the script", () => {
    const model = madeUpItem();
    const item = new MvMusicItem(entry(), model, { height: 1.56, heelOffset: 0 }, SHADERS);
    const notes = play(item.rig, [[crc32(""), crc32("opacity"), 114, 0, 0], [crc32(""), crc32("m_Enabled"), 114, 24, 0]], [0.5, 0]);
    assert.deepEqual(notes, {});
    assert.equal(item.opacity, 0.5);
    assert.equal(item.script.enabled, false);
});

test("the activation track of an item switches its game object, and the tracks of its script scroll and scale it", () => {
    const model = madeUpItem();
    const item = new MvMusicItem(entry(), model, { height: 1.56, heelOffset: 0 }, SHADERS);
    const b = new TimelineBuilder();
    const director = new MvDirector(parseTimeline(b.document([
        b.track(ACTIVATION_TRACK, "MusicItem3_0", { clips: [b.clip({ start: 1, duration: 2, asset: b.asset(ACTIVATION_ASSET) })] }),
        b.track(UV_SCROLL_TRACK, "MusicItem3_0_UvScroll", {
            clips: [
                b.clip({ start: 1, duration: 2, asset: b.asset(UV_SCROLL_CLIP, { uvScale: { x: 2, y: 1 }, uvOffset: { x: 0.5, y: 0.25 } }) }),
                b.clip({ start: 8, duration: 1, asset: b.asset(UV_SCROLL_CLIP) }),
            ],
        }),
        b.track(SCALE_TRACK, "MusicItem3_0_ScaleOverride", { clips: [b.clip({ start: 4, duration: 2, asset: b.asset(SCALE_CLIP, { scale: 2 }) })] }),
    ])));
    const [activation, scroll, scale] = director.outputs;
    const handlers = [
        new MvActivationHandler(director, activation, { group: item.root }),
        new MvMusicItemUvScrollHandler(director, scroll.layers[0].clips, item),
        new MvMusicItemScaleOverrideHandler(director, scale.layers[0].clips, item),
    ];
    const at = time => {
        director.evaluate(time);
        for (const handler of handlers) handler.apply();
        item.lateUpdate(false);
    };
    at(2);
    assert.ok(item.root.visible);
    assert.deepEqual(Array.from(model.draws[0].material.value("_MainTex_ST")), [2, 1, 0.5, 0.25]);
    assert.equal(model.nodes.position.scale.x, 1.56);
    at(5);
    assert.ok(!item.root.visible);
    assert.deepEqual(Array.from(model.draws[0].material.value("_MainTex_ST")), [1, 1, 0, 0]);
    assert.ok(Math.abs(model.nodes.position.scale.x - 2) < 1e-6);
    // After the clip, before the timeline has played to its end: the item has its own size back.
    at(7);
    assert.equal(model.nodes.position.scale.x, 1.56);
});
