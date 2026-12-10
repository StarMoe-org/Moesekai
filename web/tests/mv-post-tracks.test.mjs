/**
 * The tracks of the camera's timeline that set the game's post-processing
 * (src/lib/mv/core/postTracks.ts) and their handlers (src/lib/mv/tracks.ts): what the settings are
 * at a time. The expected values follow the game's mixers of these tracks, worked out by hand;
 * the timelines are made up.
 * Run with: node --experimental-strip-types --test tests/mv-post-tracks.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvDirector } from "../src/lib/mv/core/director.ts";
import { MvPostEffect } from "../src/lib/mv/core/postEffect.ts";
import { MV_TRACK_LUT, MvPostTrack, applyLutTrack, isPostTrack, readLutClip, readLutImage } from "../src/lib/mv/core/postTracks.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import { MvUber } from "../src/lib/mv/post/uber.ts";
import { MvLutHandler, MvPostTrackHandler, mvPostVariants, mvSweepPost, mvSweepPostSliced } from "../src/lib/mv/tracks.ts";
import { MESH_OFF_CLIP, MESH_OFF_TRACK, TimelineBuilder, easeCurve } from "./mv-helpers.mjs";

const GAME = "Assembly-CSharp/Sekai.Core.Live.";
const f = Math.fround;

/** A value of a clip that stays, and one that goes from one to another over the clip, as its curve says where it has one. */
const stay = value => ({ blendType: 0, blendCurve: null, beginValue: value, endValue: value });
const go = (begin, end, curve = null) => ({ blendType: 1, blendCurve: curve, beginValue: begin, endValue: end });
const xy = (x, y) => ({ x, y });
const rgba = (r, g, b, a = 1) => ({ r, g, b, a });
const choice = param => ({ param });

/** A track of the class `<name>Track` that sets `param`, with clips of `<name>Clip`: the start, the length and the fields of each. */
const track = (b, name, param, clips, label = `${name} ${param}`) => b.track(`${GAME}${name}Track`, label, {
    fields: { m_ParamType: param },
    clips: clips.map(([start, duration, fields, rest = {}]) => b.clip({ start, duration, asset: b.asset(`${GAME}${name}Clip`, fields), ...rest })),
});

/**
 * The tracks `build` makes, handled as the player handles them, with one more track that keeps
 * the timeline going for `length` seconds. `at` is the settings at a time: as the game makes
 * them, then what every track without a clip writes, then what every track with one does.
 */
function stage(build, length = 100) {
    const b = new TimelineBuilder();
    const tracks = build(b);
    const filler = b.track(MESH_OFF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: length, asset: b.asset(MESH_OFF_CLIP) })] });
    const director = new MvDirector(parseTimeline(b.document([...tracks, filler])));
    const effect = new MvPostEffect();
    const post = [], luts = [];
    for (const state of director.outputs) {
        const type = state.track.type, mixer = state.layers[0];
        if (type === MV_TRACK_LUT) luts.push(new MvLutHandler(director, mixer, effect));
        else if (isPostTrack(type)) post.push(new MvPostTrackHandler(director, mixer, new MvPostTrack(state.track, mixer.clips), effect));
    }
    const at = time => {
        director.evaluate(time);
        effect.reset();
        for (const handler of post) handler.prepare();
        for (const handler of post) handler.apply();
        for (const handler of luts) handler.apply();
        return effect;
    };
    return { at, post, luts, effect };
}

/** Everything an effect holds, as plain data. */
const stored = effect => JSON.parse(JSON.stringify(effect));

const INCIDENT = {
    incidentLightType: choice(1), incidentLightColor: go(rgba(0, 0, 0), rgba(1, 0.5, 0.25)), incidentLightPosition: stay(xy(0.25, -0.5)), incidentLightLength: go(1, 2),
};
const incident = e => [e.incidentType, [...e.incidentColor], [...e.incidentPosition], e.incidentLength];
const INCIDENT_ON = [1, [0.5, 0.25, 0.125, 1], [0.25, -0.5], 1.5], INCIDENT_OFF = [0, [0, 0, 0, 1], [0, 0], 0];
const chromatic = e => [e.chromaticType, [...e.chromaticOffsetR], [...e.chromaticOffsetG], [...e.chromaticOffsetB], [...e.chromaticScale]];
const CHROMATIC = { _offsetR: stay(xy(1, 0)), _offsetG: go(xy(0, 0), xy(0, -2)), _offsetB: stay(xy(0.5, 0.5)), _scaleR: stay(0.25), _scaleG: go(0, 1), _scaleB: stay(-0.75) };

/**
 * Every class of track and everything a track of it may set: the fields of a clip, what is read
 * of the settings, what that is halfway through the clip, what it is before the clip, and what
 * it is after the clip where that is not the same.
 */
const ROWS = [
    ["SekaiDof", 0, { aperture: go(4, 8) }, e => e.aperture, 6, 32],
    ["SekaiDof", 1, { focalLength: go(50, 100) }, e => e.focalLength, 75, 0],
    // Whatever the clip says: a clip is what keeps the foreground sharp.
    ["SekaiDof", 2, { disableForeBokeh: choice(0) }, e => e.disableForeBokeh, true, false],
    ["LightOverlay", 0, { brightColor: go(rgba(0, 0, 0), rgba(1, 0.5, 0.25)) }, e => [...e.brightColor], [0.5, 0.25, 0.125, 1], [0.5, 0.5, 0.5, 1]],
    ["LightOverlay", 1, { darkColor: stay(rgba(0.25, 0.75, 1, 0.5)) }, e => [...e.darkColor], [0.25, 0.75, 1, 0.5], [0.5, 0.5, 0.5, 1]],
    // Where the ends of the overlay are stays as the last clip left it.
    ["LightOverlay", 2, { brightPosition: go(xy(0, 0), xy(1, -2)) }, e => [...e.brightPosition], [0.5, -1], [0, 0], [1, -2]],
    ["LightOverlay", 3, { darkPosition: stay(xy(0.25, 0.5)) }, e => [...e.darkPosition], [0.25, 0.5], [0, 0], [0.25, 0.5]],
    // The three tracks of the incident light write the one light.
    ["IncidentLight", 0, INCIDENT, incident, INCIDENT_ON, INCIDENT_OFF],
    ["IncidentLight", 1, INCIDENT, incident, INCIDENT_ON, INCIDENT_OFF],
    ["IncidentLight", 2, INCIDENT, incident, INCIDENT_ON, INCIDENT_OFF],
    ["LegacyBloom", 0, { newBloomBlend: choice(1) }, e => e.bloomNewBlend, true, false],
    // Without a clip the glow is not off but at half its full strength.
    ["LegacyBloom", 1, { intensity: go(0.25, 0.5) }, e => e.bloomIntensity, 0.375, 0.5],
    ["LegacyBloom", 2, { scatter: go(0.5, 1.5) }, e => e.bloomScatter, 1, 2],
    ["DirectionalBlur", 0, { directionalBlurStrength: go(2, 4), directionalBlurDirection: stay(90) }, e => [e.blurType, e.blurStrength, e.blurDirection], [0, 3, 90], [0, 0, 0]],
    ["DirectionalBlur", 1, { radialBlurStrength: stay(8), radialBlurCenterPosition: go(xy(0, 0), xy(1, 0.5)) }, e => [e.blurType, e.blurStrength, [...e.blurCenter]], [1, 8, [0.5, 0.25]], [1, 0, [0, 0]]],
    [
        "Vignette", 0, { color: stay(rgba(1, 0.5, 0.25)), centerX: stay(0.25), centerY: go(0.5, 1), intensity: go(0, 1), smoothness: stay(0.25), roundness: stay(1) },
        e => [[...e.vignetteColor], [...e.vignetteCenter], e.vignetteIntensity, e.vignetteSmoothness, e.vignetteRoundness],
        [[1, 0.5, 0.25], [0.25, 0.75], 0.5, 0.25, 1], [[0, 0, 0], [0, 0], 0, f(0.01), 0],
    ],
    ["FadeOut", 0, { fadeOut: go(0.5, 0) }, e => e.fadeOut, 0.25, 0.5],
    ["FadeOut", 1, { fadeOutLerp: go(0.5, 1) }, e => e.fadeOutLerp, 0.75, 0.5],
    ["FadeOut", 2, { fadeOutBeforeProp: stay(1) }, e => e.fadeOutBeforeProp, 1, 0.5],
    ["FadeOut", 3, { fadeOutBeforePropLerp: stay(0) }, e => e.fadeOutBeforePropLerp, 0, 0.5],
    // How saturated the blur is stays; how much of it shows does not.
    ["SaturationBlur", 0, { sat: go(1, 2) }, e => e.sat, 1.5, 1, 2],
    ["SaturationBlur", 1, { satAlpha: stay(0.25) }, e => e.satAlpha, 0.25, 0],
    ["ScreenDistortion", 0, { intensity: go(0, 1) }, e => e.distortionIntensity, 0.5, 0],
    ["ScreenDistortion", 1, { scale: go(4, 8) }, e => e.distortionScale, 6, 0, 8],
    ["ScreenDistortion", 2, { offset: stay(0.5) }, e => e.distortionOffset, 0.5, 0, 0.5],
    [
        "ScreenDistortion", 3, { useNoiseTexture: choice(1), noiseTexture: null, noiseTextureScale: stay(xy(2, 4)), noiseUVScrollSpeed: stay(xy(0.5, 0.25)) },
        e => [e.distortionNoise, [...e.distortionNoiseScale], [...e.distortionNoiseSpeed], e.distortionTime], [true, [2, 4], [0.5, 0.25], 15], [false, [0, 0], [0, 0], 0],
    ],
    ["Saturation", 0, { saturation: go(0, 0.5) }, e => e.saturation, 0.25, 1],
    // A tenth of the offsets a clip says, and none of its scales; or its scales, and none of its offsets.
    ["ChromaticAberration", 0, CHROMATIC, chromatic, [0, [f(0.1), 0], [0, -f(0.1)], [f(0.1) / 2, f(0.1) / 2], [0, 0, 0]], [0, [0, 0], [0, 0], [0, 0], [0, 0, 0]]],
    ["ChromaticAberration", 1, CHROMATIC, chromatic, [1, [0, 0], [0, 0], [0, 0], [0.25, 0.5, -0.75]], [1, [0, 0], [0, 0], [0, 0], [0, 0, 0]]],
    ["Solarization", 0, { solarization: go(0, 1) }, e => e.solarization, 0.5, 0],
    [
        "MainCameraUvScroll", 0, { scrollOffset: go(xy(0, 0), xy(0.5, 1)), wrapMode: choice(2), applyToScreenPos: choice(1) },
        e => [[...e.uvScrollOffset], e.uvScrollWrap, e.uvScrollScreen], [[0.25, 0.5], 2, true], [[0, 0], 0, false],
    ],
];

test("a track sets the one thing it names: by its clip while one plays, and otherwise what switches it off or what its last clip left", () => {
    for (const [name, param, fields, read, on, off, after = off] of ROWS) {
        const { at } = stage(b => [track(b, name, param, [[10, 10, fields]])]);
        const label = `${name}Track that sets ${param}`;
        assert.deepEqual(read(at(15)), on, `${label}, in its clip`);
        assert.deepEqual(read(at(5)), off, `${label}, before its clip`);
        assert.deepEqual(read(at(25)), after, `${label}, after its clip`);
        // A clip plays from its start up to but not including its end.
        assert.deepEqual(read(at(20)), after, `${label}, at the end of its clip`);
    }
    // Every class the player takes for one of post-processing is in the table, with every one of its settings.
    const classes = [...new Set(ROWS.map(row => `${row[0]}Track`)), "LegacyDofTrack"];
    for (const name of classes) assert.ok(isPostTrack(name), name);
    for (const name of [MV_TRACK_LUT, "AnimationTrack", "MeshFlareParaTrack", "toString", ""]) assert.ok(!isPostTrack(name), name);
});

test("a track sets nothing but what it names", () => {
    const untouched = stored(new MvPostEffect());
    for (const [name, param, fields] of ROWS) {
        // One setting further than the class has: nothing at all.
        const beyond = ROWS.filter(row => row[0] === name).length;
        if (param !== beyond - 1 || name === "IncidentLight") continue;
        const { at } = stage(b => [track(b, name, beyond, [[10, 10, fields]])]);
        assert.deepEqual([stored(at(15)), stored(at(5))], [untouched, untouched], `${name}Track that sets ${beyond}`);
    }
    // The track of the depth of field the game no longer has does nothing, whatever it says.
    for (const param of [0, 1]) {
        const { at } = stage(b => [track(b, "LegacyDof", param, [[10, 10, { transitionRange: stay(3), focalRegion: stay(4) }]])]);
        assert.deepEqual([stored(at(15)), stored(at(5))], [untouched, untouched]);
    }
});

test("a value goes from one to the other as its curve says, and holds where the curve ends", () => {
    const { at } = stage(b => [
        track(b, "SekaiDof", 0, [[10, 8, { aperture: go(0, 16, easeCurve(0, 1)) }], [20, 8, { aperture: go(16, 0, easeCurve(0.25, 2)) }]]),
        // A value that stays is its first, whatever the other says.
        track(b, "SekaiDof", 1, [[10, 8, { focalLength: { ...go(40, 80), blendType: 0 } }]]),
        // Without a curve it goes as far as the clip has played.
        track(b, "FadeOut", 0, [[10, 8, { fadeOut: go(1, 0) }]]),
    ]);
    // Eased in and out: 3t² - 2t³ of the way.
    const eased = [10, 12, 14, 16].map(time => at(time).aperture);
    eased.forEach((value, i) => assert.ok(Math.abs(value - [0, 2.5, 8, 13.5][i]) < 1e-5, `${value} at ${i}`));
    // A curve that starts a quarter of the way and goes past the end: from 12 down to the end, and no further.
    assert.equal(at(20).aperture, 12);
    assert.equal(at(27).aperture, 0);
    assert.deepEqual([10, 14, 17.5].map(time => at(time).focalLength), [40, 40, 40]);
    assert.deepEqual([10, 12, 14, 17].map(time => at(time).fadeOut), [1, 0.75, 0.5, 0.125]);
});

test("of the clips of a track that play at once, the one that started first is the clip of the moment", () => {
    // Clips of these tracks do not blend: both weigh all there is, and the first of the mixer's inputs counts, which are in the order they start.
    const { at } = stage(b => [track(b, "FadeOut", 0, [[12, 8, { fadeOut: stay(0.25) }], [10, 5, { fadeOut: stay(0.75) }]])]);
    assert.deepEqual([9, 10, 11.999, 12, 14.999, 15, 19.999, 20].map(time => at(time).fadeOut), [0.5, 0.75, 0.75, 0.75, 0.75, 0.25, 0.25, 0.5]);
    // Of two that start together, the one the track stores first.
    const together = stage(b => [track(b, "FadeOut", 0, [[10, 8, { fadeOut: stay(0.25) }], [10, 5, { fadeOut: stay(0.75) }]])]);
    assert.deepEqual([10, 14, 16].map(time => together.at(time).fadeOut), [0.25, 0.25, 0.25]);
});

test("the tracks without a clip write first, then those with one in the order of the tracks", () => {
    const radial = b => track(b, "DirectionalBlur", 1, [[30, 10, { radialBlurStrength: stay(8), radialBlurCenterPosition: stay(xy(0.5, 0.5)) }]]);
    const directional = b => track(b, "DirectionalBlur", 0, [[10, 30, { directionalBlurStrength: stay(3), directionalBlurDirection: stay(90) }]]);
    const read = e => [e.blurType, e.blurStrength, e.blurDirection, [...e.blurCenter]];
    for (const order of [[radial, directional], [directional, radial]]) {
        const { at } = stage(b => order.map(make => make(b)));
        // The smear along a direction is not switched off by the other track's having no clip, wherever that track stands.
        assert.deepEqual(read(at(20)), [0, 3, 90, [0, 0]]);
        // While both have one, the later track has the last word on what they share.
        assert.deepEqual(read(at(35)), order[1] === radial ? [1, 8, 90, [0.5, 0.5]] : [0, 3, 90, [0.5, 0.5]]);
        assert.deepEqual(read(at(5)).slice(1), [0, 0, [0, 0]]);
    }

    // Three tracks of the incident light, of which one has a clip: the light is that clip's.
    const lights = stage(b => [track(b, "IncidentLight", 0, []), track(b, "IncidentLight", 1, [[10, 10, INCIDENT]]), track(b, "IncidentLight", 2, [[40, 10, INCIDENT]])]);
    assert.deepEqual([15, 30, 45].map(time => incident(lights.at(time))), [INCIDENT_ON, INCIDENT_OFF, INCIDENT_ON]);
});

test("what stays after a clip is what the clip that ended last left, however the moment is come to", () => {
    const { at } = stage(b => [
        track(b, "LightOverlay", 2, [[30, 10, { brightPosition: stay(xy(0.5, 0.5)) }], [10, 10, { brightPosition: go(xy(0, 0), xy(1, -2)) }]]),
        track(b, "ScreenDistortion", 1, [[10, 10, { scale: go(4, 8) }]]),
        track(b, "ScreenDistortion", 0, [[10, 40, { intensity: stay(0.5) }]]),
    ]);
    const read = time => {
        const effect = at(time);
        return [[...effect.brightPosition], effect.distortionScale];
    };
    const expected = { 5: [[0, 0], 0], 15: [[0.5, -1], 6], 25: [[1, -2], 8], 35: [[0.5, 0.5], 8], 45: [[0.5, 0.5], 8] };
    // Forwards, backwards, and each moment come to from the start.
    for (const times of [[5, 15, 25, 35, 45], [45, 35, 25, 15, 5], [45, 5, 35, 25, 5, 15]]) {
        for (const time of times) assert.deepEqual(read(time), expected[time], `at ${time}`);
    }
});

test("past the end of the timeline the settings are those of its last moment, where its last clips still play", () => {
    const { at, luts } = stage(b => [
        track(b, "FadeOut", 0, [[40, 10, { fadeOut: go(0.5, 0) }]]),
        track(b, "Saturation", 0, [[20, 10, { saturation: stay(0.25) }]]),
        b.track(`${GAME}LutTrack`, "Lut Track", { clips: [b.clip({ start: 30, duration: 20, asset: b.asset(`${GAME}LutClip`, { template: { texture3D: null, isWholeLut: 1 } }) })] }),
    ], 50);
    const lut = luts[0].clips[0].lut = { size: 16 };
    const read = time => {
        const effect = at(time);
        return [effect.fadeOut, effect.saturation, effect.frontLut.lut, effect.frontLut.blend];
    };
    assert.deepEqual(read(45), [0.25, 1, lut, 1]);
    // At the end, and wherever past it the video is: the fade is through, and the look-up still there.
    assert.deepEqual([50, 50.001, 400].map(read), [[0, 1, lut, 1], [0, 1, lut, 1], [0, 1, lut, 1]]);
    // Back from there the timeline plays again.
    assert.deepEqual(read(25), [0.5, 0.25, null, 0]);
});

test("a clip of the look-up track is read with its texture and where its look-up is", () => {
    const b = new TimelineBuilder();
    const texture = b.add({ class: "Texture3D", class_id: 117, name: "lut", fields: {} });
    const clips = [
        b.clip({ start: 2, duration: 3, asset: b.asset(`${GAME}LutClip`, { template: { texture3D: texture, isWholeLut: 0, lutPosition: xy(0.25, 0.75), nonLutPosition: xy(0.5, -1) } }) }),
        b.clip({ start: 6, duration: 1, asset: b.asset(`${GAME}LutClip`, { template: { texture3D: null, isWholeLut: 1, lutPosition: xy(0, 0), nonLutPosition: xy(0, 0) } }) }),
        b.clip({ start: 8, duration: 1, asset: b.asset(`${GAME}LutClip`, {}) }),
    ];
    const director = new MvDirector(parseTimeline(b.document([b.track(`${GAME}LutTrack`, "Lut Track", { clips })])));
    assert.equal(director.outputs[0].track.type, MV_TRACK_LUT);
    assert.deepEqual(director.outputs[0].layers[0].clips.map(readLutClip), [
        { start: 2, duration: 3, texture: texture.$ref, lut: null, whole: false, point: [0.25, 0.75], nonPoint: [0.5, -1] },
        { start: 6, duration: 1, texture: -1, lut: null, whole: true, point: [0, 0], nonPoint: [0, 0] },
        { start: 8, duration: 1, texture: -1, lut: null, whole: false, point: [0, 0], nonPoint: [0, 0] },
    ]);
});

test("the look-up track gives the look-up the picture comes from and the one it goes to, each as strong as its clip weighs", () => {
    const template = (whole, point = xy(0, 0), nonPoint = xy(0, 0)) => ({ template: { texture3D: null, isWholeLut: whole, lutPosition: point, nonLutPosition: nonPoint } });
    const { at, luts } = stage(b => [b.track(`${GAME}LutTrack`, "Lut Track", {
        clips: [
            b.clip({ start: 10, duration: 20, blendOut: 10, asset: b.asset(`${GAME}LutClip`, template(1, xy(0.1, 0.2), xy(0.3, 0.4))) }),
            b.clip({ start: 20, duration: 20, blendIn: 10, asset: b.asset(`${GAME}LutClip`, template(0, xy(0.25, 0.75), xy(0.5, -1))) }),
        ],
    })]);
    const [first, second] = luts[0].clips;
    first.lut = { size: 16 };
    second.lut = { size: 32 };
    const read = time => {
        const effect = at(time);
        return [effect.frontLut, effect.backLut].map(lut => [lut.lut, lut.blend, [...lut.point], [...lut.nonPoint]]).concat(effect.lutActive);
    };
    const none = [null, 0, [0, 0], [0, 0]];
    assert.deepEqual(read(5), [none, none, false]);
    // A look-up that is in full everywhere has its ends off the picture, whatever its clip says of them.
    assert.deepEqual(read(15), [[first.lut, 1, [2, 2], [3, 3]], none, true]);
    // Where two clips cross, each weighs what the crossing gives it.
    assert.deepEqual(read(25), [[first.lut, 0.5, [2, 2], [3, 3]], [second.lut, 0.5, [0.25, 0.75], [0.5, -1]], true]);
    // A clip counts at its very end as well, where it weighs nothing any more.
    assert.deepEqual(read(30), [[first.lut, 0, [2, 2], [3, 3]], [second.lut, 1, [0.25, 0.75], [0.5, -1]], true]);
    assert.deepEqual(read(35), [[second.lut, 1, [0.25, 0.75], [0.5, -1]], none, true]);
    assert.deepEqual(read(40), [[second.lut, 0, [0.25, 0.75], [0.5, -1]], none, false]);
    assert.deepEqual(read(45), [none, none, false]);
    // A clip whose look-up could not be read shows nothing.
    second.lut = null;
    assert.deepEqual(read(35), [[null, 1, [0.25, 0.75], [0.5, -1]], none, false]);
});

test("of the clips of the look-up track that play at once, the first two count", () => {
    const clip = (start, duration, size) => ({ start, duration, texture: -1, lut: { size }, whole: true, point: [0, 0], nonPoint: [0, 0] });
    const clips = [clip(0, 10, 4), clip(5, 10, 8), clip(6, 10, 16), clip(20, 0, 32)];
    const effect = new MvPostEffect();
    applyLutTrack(effect, clips, [0.25, 0.5, 0.75, 1], 7);
    assert.deepEqual([effect.frontLut.lut, effect.frontLut.blend, effect.backLut.lut, effect.backLut.blend], [clips[0].lut, 0.25, clips[1].lut, 0.5]);
    // The look-up the picture went to is gone with its clip, and with every clip both are.
    applyLutTrack(effect, clips, [0, 0, 1, 0], 15.5);
    assert.deepEqual([effect.frontLut.lut, effect.frontLut.blend, effect.backLut.lut, effect.backLut.blend], [clips[2].lut, 1, null, 0]);
    applyLutTrack(effect, clips, [0, 0, 0, 0], 17);
    assert.deepEqual([effect.frontLut.lut, effect.frontLut.blend, effect.backLut.lut, effect.backLut.blend], [null, 0, null, 0]);
    // A clip without length is never the one.
    applyLutTrack(effect, clips, [0, 0, 0, 1], 20);
    assert.equal(effect.frontLut.lut, null);
});

test("a texture of a timeline is a look-up when it is a cube of bytes or half floats with its texels", () => {
    const image = (changes = {}, bytes = { size: 16 ** 3 * 4, sha256: "abc", member: "bytes/abc" }) => ({
        class: "Texture3D", name: "lut",
        fields: { m_Width: 16, m_Height: 16, m_Depth: 16, m_Format: 8, m_TextureSettings: { m_FilterMode: 1 }, "image data": bytes && { $bytes: bytes }, ...changes },
    });
    assert.deepEqual(readLutImage(image()), { member: "bytes/abc", key: "abc", size: 16, half: false, nearest: false });
    assert.deepEqual(
        readLutImage(image({ m_Width: 32, m_Height: 32, m_Depth: 32, m_Format: 48, m_TextureSettings: { m_FilterMode: 0 } }, { size: 32 ** 3 * 8, sha256: "def", member: "bytes/def" })),
        { member: "bytes/def", key: "def", size: 32, half: true, nearest: true },
    );
    // What is not one says why.
    assert.equal(readLutImage(null), "not a Texture3D");
    assert.equal(readLutImage({ ...image(), class: "Texture2D" }), "not a Texture3D");
    assert.equal(readLutImage(image({ m_Depth: 1 })), "not a cube: 16x16x1");
    assert.equal(readLutImage(image({ m_Width: 0, m_Height: 0, m_Depth: 0 })), "not a cube: 0x0x0");
    assert.equal(readLutImage(image({ m_Format: 4 })), "format 4");
    assert.equal(readLutImage(image({}, null)), "no texels");
    assert.equal(readLutImage(image({}, { size: 16 ** 3 * 4, sha256: "abc" })), "no texels");
    assert.equal(readLutImage(image({ m_Format: 48 })), "16384 bytes of texels");
});

/** Tracks of each kind a sweep handles over a minute, a clip shorter than a frame among them, and their outputs as `mvSweepPost` takes them. */
function sweptTracks() {
    const b = new TimelineBuilder();
    const tracks = [
        track(b, "Saturation", 0, [[10, 10, { saturation: stay(0.25) }]]),
        // Shorter than a frame of the sweep, and between two of them.
        track(b, "DirectionalBlur", 1, [[30.002, 0.005, { radialBlurStrength: stay(8), radialBlurCenterPosition: stay(xy(0.5, 0.5)) }]]),
        b.track(`${GAME}LutTrack`, "Lut Track", { clips: [b.clip({ start: 15, duration: 20, asset: b.asset(`${GAME}LutClip`, { template: { texture3D: null, isWholeLut: 1 } }) })] }),
        b.track(MESH_OFF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: 60, asset: b.asset(MESH_OFF_CLIP) })] }),
    ];
    const director = new MvDirector(parseTimeline(b.document(tracks)));
    const outputs = [];
    for (const state of director.outputs) {
        const type = state.track.type, mixer = state.layers[0];
        if (type === MV_TRACK_LUT) outputs.push({ director, state, track: null, lut: [{ ...readLutClip(mixer.clips[0]), lut: { size: 16 } }] });
        else if (isPostTrack(type)) outputs.push({ director, state, track: new MvPostTrack(state.track, mixer.clips), lut: null });
    }
    return { director, outputs };
}

test("a sweep over the tracks sees what post-processing does at every moment, a clip shorter than a frame among it, and leaves the timeline as it was", () => {
    const { director, outputs } = sweptTracks();
    const seen = new Set();
    let moments = 0;
    mvSweepPost(outputs, new MvPostEffect(), 10, effect => {
        moments++;
        seen.add([effect.saturationActive, effect.blurActive, effect.lutActive].map(Number).join(""));
    });
    // Every frame of the timeline's minute, and both ends of each of the three clips of these tracks.
    assert.ok(moments >= 600 + 6, String(moments));
    assert.deepEqual([...seen].sort(), ["000", "001", "011", "100", "101"]);
    // The timeline that is played was not evaluated.
    assert.ok(Number.isNaN(director.time));
});

test("a sweep over no tracks sees the effect as it stands once, the glow it starts with drawn by the composite", () => {
    const seen = [];
    mvSweepPost([], new MvPostEffect(), 60, effect => seen.push([...MvUber.keywordsOf(effect)].sort()));
    assert.deepEqual(seen, [["_BLOOM"]]);
});

test("a sweep in slices sees what the one in one go does, gives the page moments between, and stops where it is told to", async () => {
    const whole = [];
    mvSweepPost(sweptTracks().outputs, new MvPostEffect(), 10, effect => whole.push(effect.blurActive));
    const sliced = [];
    let moments = 0;
    const page = setInterval(() => moments++, 0);
    try {
        await mvSweepPostSliced(sweptTracks().outputs, new MvPostEffect(), 10, effect => sliced.push(effect.blurActive), 0);
    } finally {
        clearInterval(page);
    }
    assert.deepEqual(sliced, whole);
    assert.ok(moments > 0);
    const stop = new AbortController();
    let after = 0;
    await assert.rejects(mvSweepPostSliced(sweptTracks().outputs, new MvPostEffect(), 10, () => {
        after++;
        stop.abort();
    }, 0, stop.signal), { name: "AbortError" });
    assert.equal(after, 1);
});

test("the variants of the composite are each set of keywords a sweep sees once, and the glow it starts with where there are no tracks", async () => {
    assert.deepEqual((await mvPostVariants([])).map(keywords => [...keywords].sort()), [["_BLOOM"]]);
    const keys = new Set();
    mvSweepPost(sweptTracks().outputs, new MvPostEffect(), 60, effect => keys.add([...MvUber.keywordsOf(effect)].sort().join(" ")));
    const variants = (await mvPostVariants(sweptTracks().outputs)).map(keywords => [...keywords].sort().join(" "));
    assert.equal(new Set(variants).size, variants.length);
    assert.deepEqual(variants.sort(), [...keys].sort());
    assert.ok(variants.length >= 4, String(variants));
});
