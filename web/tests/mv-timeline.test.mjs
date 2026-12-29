/**
 * Reading a timeline document into tracks and clips (src/lib/mv/core/timeline.ts): the order of
 * the tracks, which of them get an output, what each clip supports, the times clips are extended
 * over, and the duration. The expected values follow Unity's Timeline rules, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-timeline.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvFormatError } from "../src/lib/mv/core/config.ts";
import { evaluateCurve, parseCurve, easeInOutCurve } from "../src/lib/mv/core/curve.ts";
import { parseTimeline, scriptClass, timelineTick } from "../src/lib/mv/core/timeline.ts";
import {
    ACTIVATION_ASSET, ACTIVATION_TRACK, ANIMATION_TRACK, DOF_CLIP, DOF_TRACK, GROUP_TRACK, MARKER_TRACK, MESH_OFF_CLIP, MESH_OFF_TRACK,
    TimelineBuilder,
} from "./mv-helpers.mjs";

const names = list => list.map(entry => (entry.track ?? entry).name);
const TICK = 1e-12;

test("tracks are flattened level by level, and groups and sub-tracks get no output", () => {
    const b = new TimelineBuilder();
    const override = b.track(ANIMATION_TRACK, "A override", { clips: [b.animation("a1", { start: 2, duration: 1 })] });
    const a = b.track(ANIMATION_TRACK, "A", { clips: [b.animation("a", { start: 0, duration: 10 })], children: [override] });
    const dof = b.track(DOF_TRACK, "B", { clips: [b.clip({ start: 1, duration: 1, asset: b.asset(DOF_CLIP) })] });
    const c = b.track(ANIMATION_TRACK, "C", { clips: [b.animation("c", { start: 0, duration: 3 })] });
    const inner = b.track(GROUP_TRACK, "inner", { children: [c] });
    const group = b.track(GROUP_TRACK, "g", { children: [dof, inner] });
    const empty = b.track(DOF_TRACK, "D");
    const marker = b.track(MARKER_TRACK, "Markers");
    const timeline = parseTimeline(b.document([a, group, empty], { marker }));

    assert.deepEqual(names(timeline.rootTracks), ["Markers", "A", "g", "D"]);
    assert.deepEqual(names(timeline.tracks), ["Markers", "A", "g", "D", "A override", "B", "inner", "C"]);
    // Every track that is neither a group nor a sub-track names a binding, with or without clips.
    assert.deepEqual(names(timeline.outputTracks), ["Markers", "A", "D", "B", "C"]);
    assert.deepEqual(names(timeline.outputs), ["A", "B", "C"]);
    const [outputA, outputB] = timeline.outputs;
    assert.equal(outputA.animation, true);
    assert.deepEqual(names(outputA.layers), ["A", "A override"]);
    assert.equal(outputB.animation, false);
    assert.deepEqual(names(outputB.layers), ["B"]);
    const byName = Object.fromEntries(timeline.tracks.map(track => [track.name, track]));
    assert.equal(byName["A override"].isSubTrack, true);
    assert.equal(byName["A override"].parent, byName.A);
    assert.equal(byName.C.isSubTrack, false, "a track in a group is not a sub-track");
    assert.equal(byName.C.type, "AnimationTrack");
    assert.equal(byName.g.isGroup, true);
    assert.equal(timeline.name, "timeline");
    // The duration is the end of the last clip less one tick, so that the clip still plays at the end.
    assert.equal(timeline.duration, (timelineTick(10) - 1) * TICK);
    assert.ok(timeline.duration < 10 && 10 - timeline.duration < 2 * TICK);
});

test("a muted group mutes what is below it; a muted animation track does not mute the tracks that override it", () => {
    const build = ({ mainMuted = false, overrideMuted = false, groupMuted = false, dofMuted = false }) => {
        const b = new TimelineBuilder();
        const override = b.track(ANIMATION_TRACK, "A override", { clips: [b.animation("a1", { start: 2, duration: 1 })], muted: overrideMuted });
        const a = b.track(ANIMATION_TRACK, "A", { clips: [b.animation("a", { start: 0, duration: 10 })], children: [override], muted: mainMuted });
        const dof = b.track(DOF_TRACK, "B", { clips: [b.clip({ start: 1, duration: 1, asset: b.asset(DOF_CLIP) })], muted: dofMuted });
        const c = b.track(ANIMATION_TRACK, "C", { clips: [b.animation("c", { start: 0, duration: 30 })] });
        const group = b.track(GROUP_TRACK, "g", { children: [dof, b.track(GROUP_TRACK, "inner", { children: [c] })], muted: groupMuted });
        return parseTimeline(b.document([a, group]));
    };
    const layersOf = (timeline, name) => names(timeline.outputs.find(output => output.track.name === name)?.layers ?? []);

    const plain = build({});
    assert.deepEqual(names(plain.outputs), ["A", "B", "C"]);

    const grouped = build({ groupMuted: true });
    assert.deepEqual(names(grouped.outputs), ["A"]);
    assert.deepEqual(names(grouped.outputTracks), ["A", "B", "C"], "a muted track still names a binding");
    const c = grouped.tracks.find(track => track.name === "C");
    assert.equal(c.muted, false);
    assert.equal(c.mutedInHierarchy, true);
    // The duration skips tracks that are muted themselves, not those below a muted group.
    assert.equal(grouped.duration, (timelineTick(30) - 1) * TICK);

    const main = build({ mainMuted: true });
    assert.deepEqual(layersOf(main, "A"), ["A override"], "the override still plays");
    assert.equal(main.tracks.find(track => track.name === "A override").mutedInHierarchy, false);

    assert.deepEqual(layersOf(build({ overrideMuted: true }), "A"), ["A"]);
    assert.deepEqual(names(build({ mainMuted: true, overrideMuted: true }).outputs), ["B", "C"]);
    assert.deepEqual(names(build({ dofMuted: true }).outputs), ["A", "C"]);
    assert.equal(build({ mainMuted: true, overrideMuted: true, groupMuted: true }).outputs.length, 0);
});

test("a clip takes its speed, its offset and its blends only when its asset supports them", () => {
    const b = new TimelineBuilder();
    const stored = { start: 4, duration: 4, clipIn: 0.5, timeScale: 2, easeIn: 1, easeOut: 0.5 };
    const track = b.track(ANIMATION_TRACK, "A", {
        clips: [
            b.animation("plain", stored),
            b.animation("frozen", { ...stored, start: 10, timeScale: 0.0001 }),
            b.animation("fast", { ...stored, start: 20, timeScale: 5000 }),
            b.clip({ ...stored, start: 30, asset: b.animationAsset(null), name: "no clip" }),
            b.animation("legacy", { ...stored, start: 40, rootTransform: true, removeStartOffset: 0, loop: 1, position: [1, 2, 3], eulerAngles: [0, 90, 0] }),
        ],
    });
    b.objects.find(object => object.name === "legacy" && object.class === "AnimationClip").fields.m_Legacy = true;
    const custom = b.track(DOF_TRACK, "Dof", { clips: [b.clip({ ...stored, asset: b.asset(DOF_CLIP) })] });
    const blending = b.track(MESH_OFF_TRACK, "MeshOff", {
        clips: [
            b.clip({ ...stored, asset: b.asset(MESH_OFF_CLIP) }),
            b.clip({ ...stored, start: 10, asset: b.asset("Assembly-CSharp/Made.Up.NewClip") }),
            b.clip({ ...stored, start: 20 }),
            b.clip({ ...stored, start: 30, asset: b.asset(null) }),
        ],
    });
    const timeline = parseTimeline(b.document([track, custom, blending]));
    const [plain, frozen, fast, noClip, legacy] = timeline.tracks[0].clips;

    assert.equal(plain.caps, 2 | 4 | 8 | 16);
    assert.deepEqual([plain.start, plain.duration, plain.end, plain.clipIn, plain.timeScale], [4, 4, 8, 0.5, 2]);
    assert.deepEqual([plain.mixInDuration, plain.mixOutDuration, plain.mixOutTime], [1, 0.5, 7.5]);
    assert.equal(plain.playable, true);
    assert.equal(plain.assetClass, "AnimationPlayableAsset");
    assert.deepEqual(plain.animation, {
        member: plain.animation.member, clipName: "plain", rootTransform: false, loop: 0, removeStartOffset: true,
        position: [0, 0, 0], eulerAngles: [0, 0, 0],
    });
    assert.match(plain.animation.member, /^clip\/\d+$/);
    assert.equal(frozen.timeScale, 0.001, "the slowest a clip runs");
    assert.equal(fast.timeScale, 1000);
    // An asset without a clip gives no playable, and has no offset into a clip.
    assert.deepEqual([noClip.playable, noClip.caps, noClip.clipIn, noClip.animation.member], [false, 2 | 8 | 16, 0, null]);
    assert.deepEqual([legacy.playable, legacy.animation.member], [false, null]);
    assert.deepEqual(
        [legacy.animation.rootTransform, legacy.animation.loop, legacy.animation.removeStartOffset, legacy.animation.position, legacy.animation.eulerAngles],
        [true, 1, false, [1, 2, 3], [0, 90, 0]],
    );

    const dof = timeline.tracks[1].clips[0];
    assert.deepEqual([dof.caps, dof.clipIn, dof.timeScale, dof.mixInDuration, dof.mixOutDuration], [0, 0, 1, 0, 0]);
    assert.equal(dof.assetClass, "SekaiDofClip");
    assert.equal(dof.animation, null);

    const [meshOff, unknown, bare, missing] = timeline.tracks[2].clips;
    assert.deepEqual([meshOff.caps, meshOff.clipIn, meshOff.timeScale, meshOff.mixInDuration, meshOff.mixOutDuration], [16, 0, 1, 1, 0.5]);
    assert.deepEqual([unknown.caps, unknown.playable], [16, true]);
    assert.deepEqual(timeline.notes.unknownAssets, { "Assembly-CSharp/Made.Up.NewClip": 1 });
    assert.deepEqual([bare.caps, bare.playable, bare.asset], [16, false, null]);
    assert.deepEqual([missing.caps, missing.playable, missing.assetScript], [16, false, ""]);
});

test("an ease is cut to what a blend at the other end leaves, and a blend replaces an ease", () => {
    const b = new TimelineBuilder();
    const linear = { m_Curve: [{ time: 0, value: 0, inSlope: 1, outSlope: 1 }, { time: 1, value: 1, inSlope: 1, outSlope: 1 }], m_PreInfinity: 2, m_PostInfinity: 2 };
    const track = b.track(ANIMATION_TRACK, "A", {
        clips: [
            b.animation("cut", { start: 0, duration: 4, easeIn: 5, blendOut: 3 }),
            b.animation("blended", { start: 10, duration: 4, easeIn: 1, easeOut: 1, blendIn: 2, blendOut: 0 }),
            b.animation("negative", { start: 20, duration: 4, easeIn: -1, easeOut: 9 }),
            b.animation("curves", { start: 30, duration: 4, easeIn: 1, mixIn: linear, mixOut: { m_Curve: [{ time: 0, value: 1, inSlope: 0, outSlope: 0 }], m_PreInfinity: 2, m_PostInfinity: 2 } }),
        ],
    });
    const [cut, blended, negative, curves] = parseTimeline(b.document([track])).tracks[0].clips;
    assert.deepEqual([cut.mixInDuration, cut.mixOutDuration, cut.mixOutTime], [1, 3, 1]);
    // A blend of 2 seconds in replaces the ease in and leaves 2 seconds to the ease out; a stored blend of 0 or -1 is none.
    assert.deepEqual([blended.mixInDuration, blended.mixOutDuration, blended.mixOutTime], [2, 1, 13]);
    assert.deepEqual([negative.mixInDuration, negative.mixOutDuration, negative.mixOutTime], [0, 4, 20]);
    assert.equal(evaluateCurve(curves.mixInCurve, 0.25), 0.25, "the stored curve");
    assert.equal(evaluateCurve(curves.mixOutCurve, 0.25), 0.84375, "a curve of one key is replaced by the default");
    assert.equal(evaluateCurve(cut.mixInCurve, 0.25), 0.15625);
});

test("clips are extended up to their neighbours, whatever the stored times say", () => {
    const b = new TimelineBuilder();
    const HOLD = 1;
    const stale = { preTime: 99, postTime: 99 };
    const first = b.track(ANIMATION_TRACK, "first", {
        clips: [
            // Stored out of order: the track sorts them.
            b.animation("y", { start: 7, duration: 2, pre: HOLD, ...stale }),
            b.animation("x", { start: 2, duration: 2, pre: HOLD, post: HOLD, ...stale }),
        ],
    });
    const second = b.track(ANIMATION_TRACK, "second", {
        clips: [b.animation("p", { start: 2, duration: 2, ...stale }), b.animation("q", { start: 7, duration: 2, pre: HOLD, ...stale })],
    });
    const overlapping = b.track(ANIMATION_TRACK, "overlapping", {
        clips: [b.animation("r", { start: 0, duration: 5, pre: HOLD, post: HOLD }), b.animation("s", { start: 4, duration: 4, pre: HOLD, post: HOLD })],
    });
    const touching = b.track(ANIMATION_TRACK, "touching", {
        clips: [b.animation("t", { start: 0, duration: 4, post: HOLD }), b.animation("u", { start: 4 + 5e-12, duration: 1, pre: HOLD })],
    });
    const custom = b.track(DOF_TRACK, "custom", {
        clips: [b.clip({ start: 3, duration: 2, asset: b.asset(DOF_CLIP), preTime: 0, postTime: "Infinity" })],
    });
    const timeline = parseTimeline(b.document([first, second, overlapping, touching, custom]));
    const clipsOf = name => timeline.tracks.find(track => track.name === name).clips;
    const ticks = seconds => timelineTick(seconds);

    const [x, y] = clipsOf("first");
    assert.deepEqual([x.name, y.name], ["x", "y"]);
    assert.deepEqual([x.index, y.index], [1, 0]);
    assert.deepEqual([x.preExtrapolationTime, x.postExtrapolationTime], [2, 3]);
    assert.deepEqual([x.intervalStart, x.intervalEnd], [0, ticks(7)]);
    // The gap before y belongs to x, which holds its end; nothing follows y.
    assert.deepEqual([y.preExtrapolationTime, y.postExtrapolationTime], [0, Infinity]);
    assert.deepEqual([y.intervalStart, y.intervalEnd], [ticks(7), ticks(9)]);

    const [p, q] = clipsOf("second");
    assert.deepEqual([p.intervalStart, p.intervalEnd], [ticks(2), ticks(4)]);
    assert.equal(q.preExtrapolationTime, 3, "p does not continue, so q is extended back to it");
    assert.deepEqual([q.intervalStart, q.intervalEnd], [ticks(4), ticks(9)]);

    const [r, s] = clipsOf("overlapping");
    assert.deepEqual([r.preExtrapolationTime, r.postExtrapolationTime, s.preExtrapolationTime, s.postExtrapolationTime], [0, 0, 0, Infinity]);
    assert.deepEqual([r.intervalStart, r.intervalEnd], [0, ticks(5)]);
    assert.deepEqual([s.intervalStart, s.intervalEnd], [ticks(4), ticks(4 + 4 + 1e6)], "an extension without an end is a million seconds");

    const [t, u] = clipsOf("touching");
    assert.deepEqual([t.postExtrapolationTime, u.preExtrapolationTime], [0, 0], "a gap too short to count");

    // A clip that cannot be extended keeps what is stored and plays over its own range.
    const [only] = clipsOf("custom");
    assert.equal(only.postExtrapolationTime, Infinity);
    assert.deepEqual([only.intervalStart, only.intervalEnd], [ticks(3), ticks(5)]);
});

test("tracks of one class below each other play into one mixer", () => {
    const build = muted => {
        const b = new TimelineBuilder();
        const clip = (name, start) => b.clip({ name, start, duration: 1, asset: b.asset(MESH_OFF_CLIP) });
        const child = b.track(MESH_OFF_TRACK, "below", { clips: [clip("c3", 9), clip("c2", 3)] });
        const track = b.track(MESH_OFF_TRACK, "Character0_MeshOff", { clips: [clip("c1", 5), clip("c0", 1)], children: [child], muted });
        return parseTimeline(b.document([track]));
    };
    const merged = build(false);
    assert.deepEqual(names(merged.outputTracks), ["Character0_MeshOff"]);
    assert.equal(merged.outputs.length, 1);
    assert.equal(merged.outputs[0].layers.length, 1);
    assert.equal(merged.outputs[0].layers[0].track.name, "Character0_MeshOff");
    // The output track's clips by start time, then the clips of the track below as stored.
    assert.deepEqual(merged.outputs[0].layers[0].clips.map(clip => clip.name), ["c0", "c1", "c3", "c2"]);

    const below = build(true);
    assert.equal(below.outputs.length, 1, "the track below still plays");
    assert.equal(below.outputs[0].track.name, "Character0_MeshOff");
    assert.equal(below.outputs[0].layers[0].track.name, "below");
    assert.deepEqual(below.outputs[0].layers[0].clips.map(clip => clip.name), ["c3", "c2"]);
});

test("the duration is fixed when the timeline says so, and 0 without clips", () => {
    const b = new TimelineBuilder();
    const track = b.track(ACTIVATION_TRACK, "Stage", { clips: [b.clip({ start: 1, duration: 4, asset: b.asset(ACTIVATION_ASSET) })] });
    assert.equal(parseTimeline(b.document([track], { durationMode: 1, fixedDuration: 136.85 })).duration, 136.85);
    assert.equal(parseTimeline(b.document([track])).duration, (timelineTick(5) - 1) * TICK);
    assert.equal(parseTimeline(new TimelineBuilder().document([])).duration, 0);
    const muted = new TimelineBuilder();
    assert.equal(parseTimeline(muted.document([muted.track(DOF_TRACK, "Dof", { clips: [muted.clip({ start: 1, duration: 4, asset: muted.asset(DOF_CLIP) })], muted: true })])).duration, 0);
});

test("what the reader leaves out is counted", () => {
    const b = new TimelineBuilder();
    const weighted = {
        m_Curve: [{ time: 0, value: 0, inSlope: 0, outSlope: 0, weightedMode: 3, inWeight: 0.3, outWeight: 0.3 }, { time: 1, value: 1, inSlope: 0, outSlope: 0, weightedMode: 0 }],
        m_PreInfinity: 2, m_PostInfinity: 2,
    };
    const tracks = [
        b.track(null, "Cut Index Track"),
        b.track(ANIMATION_TRACK, "root", { clips: [b.animation("r", { start: 0, duration: 1 })] }),
        b.track(ANIMATION_TRACK, "A", {
            clips: [b.animation("a", { start: 0, duration: 1, easeIn: 0.5, mixIn: weighted, curves: { $ref: 0 } })],
            fields: { m_InfiniteClip: { $ref: 0 }, m_AvatarMask: { $ref: 0 }, m_Position: { x: 0, y: 1, z: 0 }, m_Curves: { $ref: 0 }, m_Markers: { m_Objects: [{ $ref: 0 }] } },
        }),
    ];
    const timeline = parseTimeline(b.document([...tracks, null]));
    assert.deepEqual(names(timeline.tracks), ["root", "A"], "a track whose class is not in the build is not loaded");
    assert.deepEqual(names(timeline.outputs), ["A"], "nothing is built for a track named root");
    assert.deepEqual(timeline.notes, {
        missingTracks: 1, unknownAssets: {}, infiniteClips: 1, trackCurves: 1, clipCurves: 1, markers: 1, weightedCurves: 1, avatarMasks: 1, trackOffsets: 1,
    });
});

test("a document that is not a timeline of the known version is refused", () => {
    const refuses = (document, pattern) => assert.throws(() => parseTimeline(document), error => error instanceof MvFormatError && pattern.test(error.message));
    const b = new TimelineBuilder();
    const track = b.track(ANIMATION_TRACK, "A", { clips: [b.animation("a", { start: 0, duration: 1 })] });
    const document = b.document([track]);
    refuses({ ...document, version: 2 }, /format music-video-timeline 2/);
    refuses({ ...document, format: "clip" }, /format clip/);
    refuses({ ...document, objects: [] }, /no objects/);
    refuses({ ...document, objects: document.objects.slice(1) }, /not a timeline/);
    refuses(b.document([track, track]), /listed twice/);
    const endless = new TimelineBuilder();
    refuses(endless.document([endless.track(DOF_TRACK, "Dof", { clips: [endless.clip({ start: 0, duration: "Infinity" })] })]), /no finite range/);
    const memberless = new TimelineBuilder();
    const clip = memberless.animationClip("lost");
    delete memberless.objects[clip.$ref].member;
    refuses(memberless.document([memberless.track(ANIMATION_TRACK, "A", { clips: [memberless.clip({ start: 0, duration: 1, asset: memberless.animationAsset(clip) })] })]), /without a member/);
});

test("curves follow the Hermite spline of their keys and continue as their ends say", () => {
    const ease = easeInOutCurve(0, 0, 1, 1);
    assert.deepEqual([0, 0.25, 0.5, 1].map(time => evaluateCurve(ease, time)), [0, 0.15625, 0.5, 1]);
    assert.deepEqual([-3, 7].map(time => evaluateCurve(ease, time)), [0, 1], "held outside the keys");
    assert.equal(evaluateCurve(easeInOutCurve(2, 5, 2, 9), 100), 5, "one key");
    assert.equal(evaluateCurve(parseCurve({ m_Curve: [], m_PreInfinity: 2, m_PostInfinity: 2 }), 1), 0, "no keys");
    assert.equal(parseCurve(null), null);

    const key = (time, value, inSlope, outSlope) => ({ time, value, inSlope, outSlope });
    // Slopes of 2 on both keys of a segment from (0, 0) to (2, 4): the line y = 2x.
    const line = parseCurve({ m_Curve: [key(0, 0, 2, 2), key(2, 4, 2, 2)], m_PreInfinity: 2, m_PostInfinity: 2 });
    for (const time of [0.3, 1, 1.9]) assert.ok(Math.abs(evaluateCurve(line, time) - 2 * time) < 1e-12);
    // A slope that is not finite makes a step; documents write it as a string.
    const step = parseCurve({ m_Curve: [key(0, 1, 0, "Infinity"), key(1, 5, "Infinity", 0), key(2, 7, 0, 0)], m_PreInfinity: 2, m_PostInfinity: 2 });
    assert.deepEqual([0, 0.5, 0.999, 1, 2].map(time => evaluateCurve(step, time)), [1, 1, 1, 5, 7]);
    // Three keys: each segment has its own slopes. Between (1, 5) and (2, 7) with flat tangents the midpoint is 6.
    assert.equal(evaluateCurve(step, 1.5), 6);
    const repeating = parseCurve({ m_Curve: [key(0, 0, 1, 1), key(2, 2, 1, 1)], m_PreInfinity: 1, m_PostInfinity: 0 });
    assert.ok(Math.abs(evaluateCurve(repeating, -0.5) - 1.5) < 1e-12, "repeats before its first key");
    assert.ok(Math.abs(evaluateCurve(repeating, 2.5) - 1.5) < 1e-12, "turns back after its last key");
    assert.ok(Math.abs(evaluateCurve(repeating, 4.5) - 0.5) < 1e-12);
});

test("scriptClass names the class of a script", () => {
    assert.equal(scriptClass("Unity.Timeline/UnityEngine.Timeline.AnimationTrack"), "AnimationTrack");
    assert.equal(scriptClass("Assembly-CSharp/LiveEffectClip"), "LiveEffectClip");
    assert.equal(scriptClass(""), "");
});
