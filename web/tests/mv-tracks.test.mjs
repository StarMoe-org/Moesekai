/**
 * The game's own tracks for the performers of a video (src/lib/mv/core/tracks.ts): what each
 * says at a time. The expected values follow the game's mixers of these tracks, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-tracks.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvDirector } from "../src/lib/mv/core/director.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import {
    MV_AMBIENT_MULTIPLY, MV_AMBIENT_SCREEN, MV_CAMERAS_BOTH, MV_CAMERAS_MAIN, MV_CAMERAS_SUB, MV_MESH_OFF_ALL, MV_MESH_OFF_FACE, MV_MESH_OFF_NONE,
    accessoryShown, clipAt, clipPlaying, drawCameras, floatBlendAt, heightOverrideAt, heightOverrideRatio, meshOffState, overrideStandIn,
    partsAmbientColor, readOverride, readPartsAmbient, readSpringControl, springSlowScale,
} from "../src/lib/mv/core/tracks.ts";
import { MV_VIEW_ALL, MV_VIEW_MAIN, MV_VIEW_SUB, mvViewsOf } from "../src/lib/mv/core/view.ts";
import { DOF_CLIP, DOF_TRACK, MESH_OFF_CLIP, MESH_OFF_TRACK, TimelineBuilder } from "./mv-helpers.mjs";

const GAME = "Assembly-CSharp/Sekai.Core.Live.";
const OVERRIDE_TRACK = `${GAME}CharacterOverrideTrack`, OVERRIDE_CLIP = `${GAME}CharacterOverrideClip`;
const ACCESSORY_TRACK = `${GAME}AccessoryActiveTrack`, ACCESSORY_CLIP = `${GAME}AccessoryActiveClip`;
const HEIGHT_TRACK = `${GAME}CharacterHeightOverrideTrack`, HEIGHT_CLIP = `${GAME}CharacterHeightOverrideClip`;
const CAMERA_TRACK = `${GAME}CharacterDrawCameraSelectTrack`, CAMERA_CLIP = `${GAME}CharacterDrawCameraSelectClip`;
const AMBIENT_TRACK = `${GAME}CharacterPartsAmbientLightTrack`, AMBIENT_CLIP = `${GAME}CharacterPartsAmbientLightClip`;
const SPRING_CONTROL_TRACK = `${GAME}SpringBoneControlTrack`, SPRING_CONTROL_CLIP = `${GAME}SpringBoneControlClip`;
const SPRING_SLOW_TRACK = `${GAME}SpringBoneSlowTrack`, SPRING_SLOW_CLIP = `${GAME}SpringBoneSlowClip`;

const f = Math.fround;

/** A director of the tracks `build` makes, with one more track that keeps the timeline going for `length` seconds. */
function direct(build, length = 100) {
    const b = new TimelineBuilder();
    const tracks = build(b);
    const filler = b.track(DOF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: length, asset: b.asset(DOF_CLIP) })] });
    return new MvDirector(parseTimeline(b.document([...tracks, filler])));
}

/** The first output of the name, as the director last evaluated it. */
const output = (director, name) => director.named(name)[0];

/** A clip of an override track that puts the performer of position `performer` at `position`. */
const fill = (b, start, duration, performer, position = [0, 0, 0], rest = {}) => b.clip({
    start, duration,
    asset: b.asset(OVERRIDE_CLIP, { characterIndex: performer, characterUnitId: 0, characterPosition: { x: position[0], y: position[1], z: position[2] }, hideCharacter: 0, ...rest }),
});

test("a clip is looked up by the time, from its start up to but not including its end", () => {
    const clips = [{ start: 2, end: 5, name: "a" }, { start: 5, end: 6, name: "b" }, { start: 4, end: 9, name: "c" }];
    const at = time => clipAt(clips, time)?.name ?? null;
    assert.deepEqual([1.999, 2, 4.5, 4.999, 5, 5.999, 6, 8.999, 9].map(at), [null, "a", "a", "a", "b", "b", "c", "c", null]);
    assert.equal(clipAt([], 3), null);
});

test("an override track says which position it fills and whose tracks it hands on", () => {
    const director = direct(b => [
        b.track(OVERRIDE_TRACK, "Character2 Override (Insert)", {
            fields: { _characterIndex: 2, _isInsertCharacter: 1, _formationId: 7 },
            // Stored out of order: the track keeps them as it stores them.
            clips: [fill(b, 30, 5, 12, [1, 0, -2]), fill(b, 10, 5, 7), fill(b, 20, 5, 12), fill(b, 40, 5, 9, [0, 0, 0], { hideCharacter: 1 })],
        }),
        b.track(OVERRIDE_TRACK, "Character0 Override", { fields: { _characterIndex: 0, _isInsertCharacter: 0, _formationId: 0 }, clips: [fill(b, 0, 1, 0)] }),
    ]);
    const inserted = readOverride(output(director, "Character2 Override (Insert)").track);
    assert.deepEqual([inserted.formation, inserted.index, inserted.motion, inserted.heightOverride], [7, 2, "Character2_insert", "Character2_HeightOverride_insert"]);
    assert.deepEqual(inserted.clips.map(clip => [clip.start, clip.end, clip.performer, clip.hidden]), [[30, 35, 12, false], [10, 15, 7, false], [20, 25, 12, false], [40, 45, 9, true]]);
    assert.deepEqual(inserted.clips[0].position, [1, 0, -2]);
    // The others it puts there, each from the first clip that names it; its own performer is not one of them.
    assert.deepEqual(inserted.guests, [{ performer: 12, since: 20 }, { performer: 9, since: 40 }]);

    const main = readOverride(output(director, "Character0 Override").track);
    assert.deepEqual([main.formation, main.index, main.motion, main.heightOverride, main.guests], [0, 0, "Character0", "Character0_HeightOverride", []]);
});

test("a clip of another class on an override track names nobody", () => {
    const director = direct(b => [
        b.track(OVERRIDE_TRACK, "Character1 Override", {
            fields: { _characterIndex: 1, _isInsertCharacter: 0, _formationId: 1 },
            clips: [b.clip({ start: 1, duration: 2, asset: b.asset(DOF_CLIP, { characterIndex: 4 }) }), fill(b, 5, 2, -1), b.clip({ start: 8, duration: 1 })],
        }),
    ]);
    const override = readOverride(output(director, "Character1 Override").track);
    assert.deepEqual(override.clips.map(clip => clip.performer), [-1, -1, -1]);
    assert.deepEqual(override.guests, []);
    assert.equal(overrideStandIn(override, 6), -1);
});

test("the camera takes whoever the track named last for the performer of the position", () => {
    const director = direct(b => [
        b.track(OVERRIDE_TRACK, "Character0 Override", {
            fields: { _characterIndex: 0, _isInsertCharacter: 0, _formationId: 0 },
            clips: [fill(b, 10, 5, 3), fill(b, 20, 5, 0), fill(b, 30, 5, -1), fill(b, 40, 0, 6), fill(b, 50, 5, 4)],
        }),
    ]);
    const override = readOverride(output(director, "Character0 Override").track);
    const at = time => overrideStandIn(override, time);
    assert.equal(at(9.999), -1, "nobody before the first clip");
    assert.deepEqual([10, 14.999, 15, 19.999].map(at), [3, 3, 3, 3], "the name stays after the clip");
    assert.deepEqual([20, 26].map(at), [0, 0]);
    assert.deepEqual([30, 34, 36].map(at), [0, 0, 0], "a clip that names nobody leaves the name");
    assert.equal(at(45), 0, "a clip without length never plays");
    assert.deepEqual([50, 99].map(at), [4, 4]);
});

test("a clip that ends with its timeline still plays once the timeline has stopped", () => {
    // Unity takes a timeline to end one tick before its last clip does, so that the clip is not over at the end.
    // The ranges are of clips of the game, and some whose end is not a number a float holds exactly.
    for (const [start, duration] of [[115.16666666666667, 15.350000000000009], [0, 130.51666666666668], [91.93333333333334, 36.03333333333333], [0.1, 0.2], [1e-3, 1 / 3]]) {
        const b = new TimelineBuilder();
        const director = new MvDirector(parseTimeline(b.document([
            b.track(OVERRIDE_TRACK, "Character0 Override", { fields: { _characterIndex: 0, _isInsertCharacter: 0, _formationId: 0 }, clips: [fill(b, start, duration, 0)] }),
            b.track(MESH_OFF_TRACK, "Character0_MeshOff", { clips: [b.clip({ start, duration, asset: b.asset(MESH_OFF_CLIP, { state: MV_MESH_OFF_ALL }) })] }),
            b.track(ACCESSORY_TRACK, "Character0_MV", { clips: [b.clip({ start, duration, asset: b.asset(ACCESSORY_CLIP) })] }),
        ])));
        const end = start + duration;
        assert.ok(director.timeline.duration < end && end - director.timeline.duration < 2e-12, `the timeline of ${start} + ${duration} ends a tick early`);
        const override = readOverride(output(director, "Character0 Override").track);
        for (const time of [director.timeline.duration, end, end + 1e-9, end + 60]) {
            director.evaluate(time);
            const label = `${start} + ${duration} at ${time}`;
            assert.equal(director.ended, true, label);
            assert.equal(clipAt(override.clips, director.time)?.performer, 0, label);
            assert.equal(meshOffState(output(director, "Character0_MeshOff").layers[0], director.time), MV_MESH_OFF_ALL, label);
            assert.equal(accessoryShown(output(director, "Character0_MV").layers[0].clips, director.time), true, label);
        }
    }
});

test("a mesh-off track hides what its clip says, and nothing once a clip has played", () => {
    const director = direct(b => [
        b.track(MESH_OFF_TRACK, "Character0_MeshOff", {
            clips: [
                b.clip({ name: "all", start: 10, duration: 5, asset: b.asset(MESH_OFF_CLIP, { state: MV_MESH_OFF_ALL }) }),
                b.clip({ name: "face", start: 15, duration: 5, asset: b.asset(MESH_OFF_CLIP, { state: MV_MESH_OFF_FACE }) }),
                b.clip({ name: "odd", start: 30, duration: 5, asset: b.asset(MESH_OFF_CLIP, { state: 9 }) }),
            ],
        }),
    ]);
    const at = time => {
        director.evaluate(time);
        return meshOffState(output(director, "Character0_MeshOff").layers[0], director.time);
    };
    assert.equal(at(0), null, "before its first clip the track leaves the performer alone");
    assert.equal(at(9.99), null);
    assert.equal(at(10), MV_MESH_OFF_ALL);
    assert.equal(at(14.99), MV_MESH_OFF_ALL);
    assert.equal(at(15), MV_MESH_OFF_FACE);
    assert.equal(at(20), MV_MESH_OFF_NONE, "after a clip everything is shown again");
    assert.equal(at(25), MV_MESH_OFF_NONE);
    assert.equal(at(32), null, "a state the game does not know changes nothing");
    assert.equal(at(40), MV_MESH_OFF_NONE);
    // Going back gives what the moment gave before.
    assert.equal(at(5), null);
});

test("of two clips that play, the later input is the one a mixer goes by", () => {
    const director = direct(b => [
        b.track(MESH_OFF_TRACK, "Character0_MeshOff", {
            clips: [
                b.clip({ name: "long", start: 10, duration: 10, asset: b.asset(MESH_OFF_CLIP, { state: MV_MESH_OFF_FACE }) }),
                b.clip({ name: "short", start: 12, duration: 2, asset: b.asset(MESH_OFF_CLIP, { state: MV_MESH_OFF_ALL }) }),
            ],
        }),
    ]);
    const playing = time => {
        director.evaluate(time);
        return clipPlaying(output(director, "Character0_MeshOff").layers[0])?.name ?? null;
    };
    assert.deepEqual([9, 11, 13, 15, 21].map(playing), [null, "long", "short", "long", null]);
});

test("an accessory track shows the accessories within its clips, both ends included", () => {
    const director = direct(b => [
        b.track(ACCESSORY_TRACK, "Character0_MV", {
            clips: [
                b.clip({ start: 10, duration: 5, asset: b.asset(ACCESSORY_CLIP) }),
                b.clip({ start: 30, duration: 0, asset: b.asset(ACCESSORY_CLIP) }),
                b.clip({ start: 40, duration: 2, asset: b.asset(ACCESSORY_CLIP) }),
            ],
        }),
    ]);
    const clips = output(director, "Character0_MV").layers[0].clips;
    const at = time => accessoryShown(clips, time);
    assert.deepEqual([0, 9.999, 10, 12, 15, 15.001, 30, 39.9, 40, 42, 42.5].map(at), [false, false, true, true, true, false, false, false, true, true, false]);
    // The place within the clip is a 32-bit float: a time past the end by less than that can tell is still within.
    assert.equal(at(15 + 1e-9), true);
    assert.equal(at(10 - 1e-9), false);
    assert.equal(accessoryShown([], 12), false);
    // The game asks the track of the first clip whether it is muted.
    assert.equal(accessoryShown(clips.map(clip => ({ ...clip, track: { ...clip.track, muted: true } })), 12), false);
});

test("a height-override track gives the height of its clip, and none outside", () => {
    const director = direct(b => [
        b.track(HEIGHT_TRACK, "Character0_HeightOverride", {
            clips: [b.clip({ start: 10, duration: 5, asset: b.asset(HEIGHT_CLIP, { height: 1.8 }) }), b.clip({ start: 20, duration: 5, asset: b.asset(HEIGHT_CLIP, { height: 1.5 }) })],
        }),
    ]);
    const clips = output(director, "Character0_HeightOverride").layers[0].clips;
    assert.deepEqual([9, 10, 14.999, 15, 22, 25].map(time => heightOverrideAt(clips, time)), [null, 1.8, 1.8, null, 1.5, null]);
});

test("a performer is scaled to the height of the track by its own, and no shorter performer than 1.5 metres is assumed", () => {
    assert.equal(heightOverrideRatio(1.8, 1.58), f(f(1.8) / f(1.58)));
    assert.equal(heightOverrideRatio(1.5, 1.5), 1);
    assert.equal(heightOverrideRatio(2, 1.75), f(2 / 1.75));
    // A performer of 1.45 metres ends up 1.45 / 1.5 of the height asked for.
    assert.equal(heightOverrideRatio(1.8, 1.45), f(f(1.8) / 1.5));
});

test("a draw-camera-select track names the cameras of its clip, and both without one", () => {
    const director = direct(b => [
        b.track(CAMERA_TRACK, "Character0_DrawCameraSelect", {
            clips: [
                b.clip({ start: 10, duration: 5, asset: b.asset(CAMERA_CLIP, { _displayCameraLayerKind: MV_CAMERAS_SUB }) }),
                b.clip({ start: 20, duration: 5, asset: b.asset(CAMERA_CLIP, { _displayCameraLayerKind: MV_CAMERAS_MAIN }) }),
                b.clip({ start: 30, duration: 5, asset: b.asset(CAMERA_CLIP, { _displayCameraLayerKind: MV_CAMERAS_BOTH }) }),
            ],
        }),
    ]);
    const at = time => {
        director.evaluate(time);
        return drawCameras(output(director, "Character0_DrawCameraSelect").layers[0]);
    };
    assert.deepEqual([5, 12, 17, 22, 32, 50].map(at), [MV_CAMERAS_BOTH, MV_CAMERAS_SUB, MV_CAMERAS_BOTH, MV_CAMERAS_MAIN, MV_CAMERAS_BOTH, MV_CAMERAS_BOTH]);
});

test("what a draw-camera-select track names is drawn by one camera or by both", () => {
    assert.equal(mvViewsOf(MV_CAMERAS_MAIN), MV_VIEW_MAIN);
    assert.equal(mvViewsOf(MV_CAMERAS_SUB), MV_VIEW_SUB);
    assert.equal(mvViewsOf(MV_CAMERAS_BOTH), MV_VIEW_ALL);
    // A value the game does not have is drawn as the layer every object of a video starts on.
    assert.equal(mvViewsOf(7), MV_VIEW_ALL);
});

/** The fields of a parts-ambient clip: a colour that stays, unless `rest` says otherwise. */
const ambient = (rest = {}) => ({
    color: {
        blendType: 0,
        blendCurve: { m_Curve: [], m_PreInfinity: 2, m_PostInfinity: 2, m_RotationOrder: 4 },
        beginValue: { r: 0.25, g: 0.5, b: 0.75, a: 0 },
        endValue: { r: 1, g: 0, b: 0.25, a: 0 },
        ...rest.color,
    },
    blendMode: 0, face: 1, eye: 1, eyebrow: 1, eyelash: 1, eyehighlight: 1, hair: 1, body: 1, acc: 1, other: 1,
    ...Object.fromEntries(Object.entries(rest).filter(([key]) => key !== "color")),
});
const straight = { m_Curve: [{ time: 0, value: 0, inSlope: 1, outSlope: 1 }, { time: 1, value: 1, inSlope: 1, outSlope: 1 }], m_PreInfinity: 2, m_PostInfinity: 2 };

/** The clips of a parts-ambient track, read. */
function ambients(...clips) {
    const director = direct(b => [
        b.track(AMBIENT_TRACK, "Character0_PartsAmbientLight", { clips: clips.map(([start, duration, fields]) => b.clip({ start, duration, asset: b.asset(AMBIENT_CLIP, fields) })) }),
    ]);
    return output(director, "Character0_PartsAmbientLight").layers[0].clips.map(readPartsAmbient);
}

const colorAt = (clip, time) => {
    const out = [9, 9, 9];
    partsAmbientColor(clip, time, out);
    return out;
};

test("a parts-ambient clip says which kinds of material it tints, and how", () => {
    const [all, some] = ambients(
        [10, 5, ambient()],
        [20, 5, ambient({ blendMode: 1, eye: 0, eyehighlight: 0, hair: 0 })],
    );
    assert.deepEqual([all.start, all.end, all.constant, all.mode], [10, 15, true, MV_AMBIENT_SCREEN]);
    assert.deepEqual(all.kinds, [true, true, true, true, true, true, true, true, true]);
    assert.equal(some.mode, MV_AMBIENT_MULTIPLY);
    // In the order of the kinds: face, eye, eyebrow, eyelash, eye highlight, hair, body, accessory, other.
    assert.deepEqual(some.kinds, [true, false, true, true, false, false, true, true, true]);
});

test("the colour of a parts-ambient clip stays, or goes from one to the other over the clip", () => {
    const [still, moving, bent, keyless, instant, plain] = ambients(
        [10, 5, ambient()],
        [20, 10, ambient({ color: { blendType: 1, blendCurve: straight } })],
        [40, 10, ambient({ color: { blendType: 1, blendCurve: { ...straight, m_Curve: [{ time: 0, value: 0, inSlope: 0, outSlope: 0 }, { time: 1, value: 1, inSlope: 0, outSlope: 0 }] } } })],
        [60, 10, ambient({ color: { blendType: 1 } })],
        [80, 0, ambient({ color: { blendType: 1, blendCurve: straight } })],
        [90, 4, ambient({ color: { blendType: 1, blendCurve: null } })],
    );
    const begin = [f(0.25), f(0.5), f(0.75)], end = [1, 0, f(0.25)];
    assert.deepEqual(colorAt(still, 12), begin);
    assert.deepEqual(colorAt(still, 99), begin);

    assert.deepEqual(colorAt(moving, 20), begin);
    assert.deepEqual(colorAt(moving, 25), [f(0.625), f(0.25), f(0.5)]);
    assert.deepEqual(colorAt(moving, 30), end);
    // Outside the clip the colour holds at the nearer end.
    assert.deepEqual(colorAt(moving, 15), begin);
    assert.deepEqual(colorAt(moving, 35), end);

    // The curve says how far the colour has gone: an eased one has gone less than a quarter of the way after a quarter of the clip.
    const eased = 3 * 0.25 ** 2 - 2 * 0.25 ** 3;
    assert.deepEqual(colorAt(bent, 42.5), begin.map((value, i) => f(value + f(f(end[i] - value) * f(eased)))));
    // A curve without keys is 0 everywhere, and a clip without length has nowhere to go.
    assert.deepEqual(colorAt(keyless, 65), begin);
    assert.deepEqual(colorAt(instant, 80), begin);
    // Without a curve the colour goes as far as the clip has played.
    assert.deepEqual(colorAt(plain, 91), [f(0.4375), f(0.375), f(0.625)]);
});

/** A number of a clip that stays at `begin`, unless `rest` says otherwise. */
const blend = (begin, end = begin, rest = {}) => ({ blendType: 0, blendCurve: { m_Curve: [], m_PreInfinity: 2, m_PostInfinity: 2 }, beginValue: begin, endValue: end, ...rest });

/** The fields of a spring-control clip that sets nothing, unless `rest` says otherwise. */
const control = (rest = {}) => ({
    controlMode: 0,
    overrideStiffnessForce: 0, _stiffnessForce: blend(0.01), overrideDragForce: 0, _dragForce: blend(0.4), overrideWindInfluence: 0, _windInfluence: blend(1),
    overrideHipStiffnessForce: 0, _hipStiffnessForce: blend(0.01), overrideHipDragForce: 0, _hipDragForce: blend(0.4),
    overrideNeckStiffnessForce: 0, _neckStiffnessForce: blend(0.01), overrideNeckDragForce: 0, _neckDragForce: blend(0.4),
    ...rest,
});

test("a spring-control clip sets what it is switched to set: of everything that swings, or of the clothes and the hair apart", () => {
    const director = direct(b => [
        b.track(SPRING_CONTROL_TRACK, "Spring Bone Control Track 0", {
            clips: [
                [10, control({ overrideStiffnessForce: 1, _stiffnessForce: blend(1400, 0.01), _dragForce: blend(0.8) })],
                [20, control({
                    controlMode: 1, overrideStiffnessForce: 1, _stiffnessForce: blend(7),
                    overrideHipDragForce: 1, _hipDragForce: blend(0.25, 0.75, { blendType: 1, blendCurve: null }),
                    overrideNeckStiffnessForce: 1, _neckStiffnessForce: blend(50, 100, { blendType: 1, blendCurve: straight }),
                })],
            ].map(([start, fields]) => b.clip({ start, duration: 4, asset: b.asset(SPRING_CONTROL_CLIP, fields) })),
        }),
    ]);
    const [all, parts] = output(director, "Spring Bone Control Track 0").layers[0].clips.map(readSpringControl);
    // One setting for everything: the stiffness the clip is switched to set, and no drag, whatever the clip stores for it.
    assert.equal(all.hip, all.neck);
    assert.equal(all.hip.drag, null);
    assert.equal(floatBlendAt(all.hip.stiffness, all.start, all.end, 12), 1400);
    // Part by part: the setting for everything counts for nothing.
    assert.equal(parts.hip.stiffness, null);
    assert.equal(parts.neck.drag, null);
    // A number that goes from one value to the other goes as far as the clip has played, or as its curve says, and holds at the ends.
    const at = (setting, time) => floatBlendAt(setting, parts.start, parts.end, time);
    assert.deepEqual([20, 21, 24, 19, 30].map(time => at(parts.hip.drag, time)), [0.25, f(0.25 + f(0.5 * 0.25)), 0.75, 0.25, 0.75]);
    assert.equal(at(parts.neck.stiffness, 23), f(50 + f(50 * 0.75)));
});

test("a spring-slow track gives the pace of the clip that plays, and the usual one without", () => {
    const director = direct(b => [
        b.track(SPRING_SLOW_TRACK, "Spring Bone Slow Track 0", {
            clips: [b.clip({ start: 10, duration: 5, asset: b.asset(SPRING_SLOW_CLIP, { slowMotionScale: 1.5 }) }), b.clip({ start: 20, duration: 5, asset: b.asset(SPRING_SLOW_CLIP, { slowMotionScale: 2 }) })],
        }),
    ]);
    const at = time => {
        director.evaluate(time);
        return springSlowScale(output(director, "Spring Bone Slow Track 0").layers[0]);
    };
    assert.deepEqual([5, 12, 17, 22, 30].map(at), [1, 1.5, 1, 2, 1]);
});
