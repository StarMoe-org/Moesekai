/**
 * What the game's post-processing is set to (src/lib/mv/core/postEffect.ts): the settings as the
 * game makes them, the ranges they are kept within, when each effect shows, and what the passes
 * are told. The expected values follow the game's `PostEffectV2` and the components it writes,
 * worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-post-effect.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_BLUR_RADIAL, MV_CHROMATIC_LATERAL, MV_SATURATION_BLUR_V1, MV_SATURATION_BLUR_V2, MvLutSetting, MvPostEffect } from "../src/lib/mv/core/postEffect.ts";

const f = Math.fround;

/** Everything an effect holds, as plain data. */
const stored = effect => JSON.parse(JSON.stringify(effect));

/** The effects that show, by the names of their conditions. */
const EFFECTS = [
    "dof", "bloom", "lightOverlay", "incidentLight", "saturationBlur", "saturation", "blur", "solarization", "fadeOut", "fadeOutBeforeProp", "lut",
    "chromatic", "vignette", "distortion",
];
const showing = effect => EFFECTS.filter(name => effect[`${name}Active`]);

/** Whether the numbers of `actual` are those of `expected` as far as 32-bit floats go: to six places. */
function near(actual, expected) {
    assert.equal(actual.length, expected.length);
    actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6 * Math.max(1, Math.abs(expected[i])), `${i}: ${value} for ${expected[i]} in [${[...actual]}]`));
}

test("the settings are as the game makes them, and of the effects only the glow shows", () => {
    const effect = new MvPostEffect();
    assert.deepEqual([effect.focusDistance, effect.aperture, effect.focalLength, effect.disableForeBokeh], [10, 32, 0, false]);
    assert.deepEqual([effect.bloomIntensity, effect.bloomScatter, effect.bloomNewBlend], [f(0.05), 2, false]);
    assert.deepEqual([effect.brightColor, effect.darkColor, effect.brightPosition, effect.darkPosition], [[0.5, 0.5, 0.5, 1], [0.5, 0.5, 0.5, 1], [0, 0], [0, 0]]);
    assert.deepEqual([effect.incidentType, effect.incidentColor, effect.incidentPosition, effect.incidentLength], [0, [0, 0, 0, 1], [0, 0], 0]);
    assert.deepEqual([effect.sat, effect.satAlpha, effect.saturation, effect.saturationBlurType], [1, 0, 1, MV_SATURATION_BLUR_V1]);
    assert.deepEqual([effect.blurType, effect.blurStrength, effect.blurDirection, effect.blurCenter], [0, 0, 0, [0, 0]]);
    assert.deepEqual([effect.solarization, effect.uvScrollOffset, effect.uvScrollWrap, effect.uvScrollScreen], [0, [0, 0], 0, false]);
    assert.deepEqual([effect.fadeOut, effect.fadeOutLerp, effect.fadeOutBeforeProp, effect.fadeOutBeforePropLerp], [0.5, 0.5, 0.5, 0.5]);
    assert.deepEqual([effect.chromaticType, effect.chromaticOffsetR, effect.chromaticOffsetG, effect.chromaticOffsetB, effect.chromaticScale], [0, [0, 0], [0, 0], [0, 0], [0, 0, 0]]);
    assert.deepEqual([effect.vignetteColor, effect.vignetteCenter, effect.vignetteIntensity, effect.vignetteSmoothness, effect.vignetteRoundness], [[0, 0, 0], [0, 0], 0, f(0.01), 0]);
    assert.deepEqual([effect.distortionIntensity, effect.distortionScale, effect.distortionOffset, effect.distortionNoise, effect.distortionTime], [0, 0, 0, false, 0]);
    for (const lut of [effect.frontLut, effect.backLut]) assert.deepEqual([lut.lut, lut.blend, lut.point, lut.nonPoint], [null, 0, [0, 0], [0, 0]]);
    assert.deepEqual(showing(effect), ["bloom"]);
});

test("a number is kept within the range the game keeps it in, as a 32-bit float", () => {
    const effect = new MvPostEffect();
    // The name, a value below the range and what it becomes, a value above it and what that becomes.
    const ranges = [
        ["focusDistance", 0, f(0.1), 5000, 5000], ["aperture", -1, 0, 40, 32], ["focalLength", -5, 0, 400, 330],
        ["bloomIntensity", -1, 0, 2, 1], ["bloomScatter", -1, 0, 5, 3], ["sat", -1, 0, 3, 2], ["satAlpha", -1, 0, 2, 1], ["saturation", -1, 0, 2, 1],
        ["blurStrength", -1, 0, 5000, 5000], ["blurDirection", -10, 0, 400, 360], ["solarization", -1, 0, 2, 1],
        ["fadeOut", -1, 0, 2, 1], ["fadeOutLerp", -1, 0, 2, 1], ["fadeOutBeforeProp", -1, 0, 2, 1], ["fadeOutBeforePropLerp", -1, 0, 2, 1],
        ["vignetteIntensity", -1, 0, 2, 1], ["vignetteSmoothness", 0, f(0.01), 2, 1], ["vignetteRoundness", -1, 0, 2, 1],
    ];
    for (const [name, below, low, above, high] of ranges) {
        effect[name] = below;
        assert.equal(effect[name], low, `${name} from below`);
        effect[name] = above;
        assert.equal(effect[name], high, `${name} from above`);
        effect[name] = 0.3;
        assert.equal(effect[name], f(0.3), `${name} within`);
    }
});

test("resetting leaves everything as the game makes it, but the make of the blur a video names", () => {
    const effect = new MvPostEffect();
    // Whatever it holds, the private numbers behind the ranges too: so that nothing new is forgotten.
    for (const [name, value] of Object.entries(effect)) {
        if (typeof value === "number") effect[name] = 0.7;
        else if (typeof value === "boolean") effect[name] = true;
        else if (Array.isArray(value)) value.fill(0.7);
        else if (value instanceof MvLutSetting) Object.assign(value, { lut: { size: 16 }, blend: 0.7 }, value.point.fill(0.7) && value.nonPoint.fill(0.7) && {});
        else assert.fail(`${name} is of a kind this test does not change`);
    }
    effect.saturationBlurType = MV_SATURATION_BLUR_V2;
    assert.equal(showing(effect).length, EFFECTS.length);
    effect.reset();
    assert.deepEqual(stored(effect), { ...stored(new MvPostEffect()), saturationBlurType: MV_SATURATION_BLUR_V2 });
    assert.deepEqual(showing(effect), ["bloom"]);
});

test("an effect shows by its numbers alone", () => {
    /** Whether effect `name` shows once `change` is made to the settings as the game makes them. */
    const shows = (name, change) => {
        const effect = new MvPostEffect();
        change(effect);
        return effect[`${name}Active`];
    };
    const each = (name, changes) => changes.map(change => shows(name, change));

    // Depth of field by the lens, whatever its opening.
    assert.deepEqual(each("dof", [e => { e.aperture = 2; }, e => { e.focalLength = 0.001; }]), [false, true]);
    assert.deepEqual(each("bloom", [e => { e.bloomIntensity = 0; }, e => { e.bloomIntensity = 0.001; }]), [false, true]);
    // The light overlay by either colour being another than the one that changes nothing, as far as Unity tells colours apart.
    assert.deepEqual(each("lightOverlay", [
        e => { e.brightPosition[0] = 1; }, e => { e.brightColor[0] = 0.5 + 1e-6; }, e => { e.brightColor[0] = 0.51; }, e => { e.darkColor[3] = 0.9; },
    ]), [false, false, true, true]);
    assert.deepEqual(each("incidentLight", [e => { e.incidentColor[0] = 1; }, e => { e.incidentLength = 0.5; }]), [false, true]);
    assert.deepEqual(each("saturationBlur", [e => { e.sat = 2; }, e => { e.satAlpha = 0.1; }]), [false, true]);
    // Saturation and the fades by being more than a hundredth off what leaves the picture alone.
    assert.deepEqual(each("saturation", [e => { e.saturation = 0.99; }, e => { e.saturation = 0.98; }, e => { e.saturation = 0; }]), [false, true, true]);
    assert.deepEqual(each("fadeOut", [
        e => { e.fadeOut = 0.51; }, e => { e.fadeOut = 0.52; }, e => { e.fadeOut = 0.48; }, e => { e.fadeOutLerp = 0.4; }, e => { e.fadeOutBeforeProp = 0; },
    ]), [false, true, true, true, false]);
    assert.deepEqual(each("fadeOutBeforeProp", [
        e => { e.fadeOutBeforeProp = 0.51; }, e => { e.fadeOutBeforeProp = 1; }, e => { e.fadeOutBeforePropLerp = 0.6; }, e => { e.fadeOut = 0; },
    ]), [false, true, true, false]);
    assert.deepEqual(each("blur", [e => { e.blurType = MV_BLUR_RADIAL; }, e => { e.blurStrength = 0.5; }]), [false, true]);
    assert.deepEqual(each("solarization", [e => { e.solarization = 0.5; }]), [true]);
    // A look-up by being there and showing.
    assert.deepEqual(each("lut", [
        e => { e.frontLut.lut = { size: 16 }; }, e => { e.frontLut.blend = 1; }, e => { e.frontLut.lut = { size: 16 }; e.frontLut.blend = 0.5; },
        e => { e.backLut.lut = { size: 32 }; e.backLut.blend = 1; },
    ]), [false, false, true, true]);
    assert.deepEqual(each("chromatic", [
        e => { e.chromaticType = MV_CHROMATIC_LATERAL; }, e => { e.chromaticOffsetR[0] = 1e-6; }, e => { e.chromaticOffsetG[1] = 0.001; },
        e => { e.chromaticOffsetB[0] = -0.01; }, e => { e.chromaticScale[2] = 0.5; },
    ]), [false, false, true, true, true]);
    assert.deepEqual(each("vignette", [e => { e.vignetteSmoothness = 1; }, e => { e.vignetteIntensity = 0.2; }]), [false, true]);
    assert.deepEqual(each("distortion", [e => { e.distortionScale = 5; }, e => { e.distortionIntensity = 0.2; }]), [false, true]);
});

test("how far out of focus a pixel is follows the lens, and nothing is while there is no lens", () => {
    const effect = new MvPostEffect();
    const coc = new Float32Array(4).fill(9);
    effect.focusDistance = 3;
    effect.aperture = 15;
    assert.deepEqual([...effect.cocParams(coc)], [3, 0, 0, 0]);
    // A lens of 110 mm: (f / 1000) * (f / aperture) / (distance - f / 1000).
    effect.focalLength = 110;
    assert.equal(effect.cocParams(coc), coc);
    near(coc, [3, 0.11 * (110 / 15) / (3 - 0.11), 0, 0]);
    // The nearest the focus goes is a tenth of a metre.
    effect.focusDistance = 0;
    effect.focalLength = 50;
    near(effect.cocParams(coc), [0.1, 0.05 * (50 / 15) / (0.1 - 0.05), 0, 0]);
});

test("the passes are told the lights, the look-ups and the smear as the game works them out", () => {
    const effect = new MvPostEffect();
    const out = new Float32Array(4);

    // From the dark end to the bright end, the length of that and one over it.
    assert.deepEqual([...effect.lightVector(out)], [0, 0, 0, 0]);
    effect.brightPosition.splice(0, 2, 0.5, 0.25);
    effect.darkPosition.splice(0, 2, 0.2, -0.15);
    near(effect.lightVector(out), [0.3, 0.4, 0.5, 2]);

    // Where the light comes from, one over the square of how far it reaches, and its kind.
    assert.deepEqual([...effect.incidentLightVector(out)], [0, 0, 0, 0]);
    effect.incidentPosition.splice(0, 2, 0.25, -0.5);
    effect.incidentLength = 2;
    effect.incidentType = 1;
    assert.deepEqual([...effect.incidentLightVector(out)], [0.25, -0.5, 0.25, 1]);

    // A look-up that is in full everywhere has its ends off the picture.
    effect.frontLut.point.fill(2);
    effect.frontLut.nonPoint.fill(3);
    near(effect.lutVector(out, effect.frontLut), [-1, -1, Math.SQRT2, Math.SQRT1_2]);
    assert.deepEqual([...effect.lutVector(out, effect.backLut)], [0, 0, 0, 0]);

    // 0 degrees is upwards and 90 to the right.
    const way = new Float32Array(2);
    const ways = [0, 90, 180, 45].map(direction => {
        effect.blurDirection = direction;
        return [...effect.blurVector(way)];
    });
    near(ways.flat(), [0, 1, 1, 0, 0, -1, Math.SQRT1_2, Math.SQRT1_2]);
});

test("the passes are told the vignette, the ripple and the fades", () => {
    const effect = new MvPostEffect();
    const out = new Float32Array(4);

    effect.vignetteColor.splice(0, 3, 1, 0.5, 0.25);
    effect.vignetteCenter.splice(0, 2, 0.25, 0.75);
    effect.vignetteIntensity = 0.5;
    effect.vignetteSmoothness = 0.25;
    effect.vignetteRoundness = 1;
    assert.deepEqual([...effect.vignetteParams1(out)], [1, 0.5, 0.25, 1]);
    assert.deepEqual([...effect.vignetteParams2(out)], [0.25, 0.75, 0.5, 0.25]);

    // Nothing of the ripple while it has no strength.
    effect.distortionScale = 5;
    effect.distortionOffset = 1;
    effect.distortionNoise = true;
    effect.distortionNoiseScale.splice(0, 2, 2, 3);
    effect.distortionNoiseSpeed.splice(0, 2, 0.5, 0.25);
    effect.distortionTime = 10;
    assert.deepEqual([[...effect.distortionParam(out)], [...effect.distortionNoiseParam(out)]], [[0, 0, 0, 0], [0, 0, 0, 0]]);
    effect.distortionIntensity = 0.5;
    assert.deepEqual([[...effect.distortionParam(out)], [...effect.distortionNoiseParam(out)]], [[0.5, 5, 1, 1], [2, 3, 5, 2.5]]);
    effect.distortionNoise = false;
    assert.deepEqual([...effect.distortionParam(out)], [0.5, 5, 1, 0]);

    // A fade from -1 to 1, with 0 for none.
    assert.deepEqual([...effect.fadeOutParams(out)], [0, 0, 0, 0]);
    effect.fadeOut = 0.75;
    effect.fadeOutLerp = 0.25;
    assert.deepEqual([...effect.fadeOutParams(out)], [0.5, -0.5, 0, 0]);
    // The fade before what is in front of the camera is nothing until it shows, and then both its numbers.
    const before = new Float32Array(2).fill(9);
    assert.deepEqual([...effect.fadeOutBeforePropParams(before)], [0, 0]);
    effect.fadeOutBeforePropLerp = 0.505;
    assert.deepEqual([...effect.fadeOutBeforePropParams(before)], [0, 0]);
    effect.fadeOutBeforeProp = 1;
    near(effect.fadeOutBeforePropParams(before), [1, 0.01]);
});
