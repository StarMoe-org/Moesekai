/**
 * Unity's particle systems as pure functions of time (src/lib/mv/core/minMax.ts,
 * src/lib/mv/core/particleShape.ts, src/lib/mv/core/particles.ts, src/lib/mv/core/noise.ts): the
 * values that may vary and what they add up to, where a shape has a particle start, which particles
 * are alive when, where each is and what it looks like, and the particles stepped from their birth.
 * Run with: node --experimental-strip-types --test tests/mv-particles.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    evaluateGradient, evaluateMinMax, evaluateMinMaxGradient, maxOfMinMax, MvMinMaxIntegral, readGradient, readMinMaxCurve, readMinMaxGradient,
} from "../src/lib/mv/core/minMax.ts";
import { emitFromShape, particleMesh, readParticleShape, rotateByQuaternion, unityEuler } from "../src/lib/mv/core/particleShape.ts";
import {
    alignedTurn, evaluateParticle, MV_PARTICLE_BIRTH, particleRotation, MV_PARTICLE_LIFE_STEPS, MV_PARTICLE_PREWARM_STEPS, MV_PARTICLE_STEP, particleAt, particleBirth, particleList, particlePath, particlePathPlace, particleRandom, particlesAlive,
    particleState, readParticleSystem, sheetSpriteObjects,
} from "../src/lib/mv/core/particles.ts";
import { noise1, noise2, noise3, noise3Times3 } from "../src/lib/mv/core/noise.ts";
import * as THREE from "three";
import { particleMeshOf } from "../src/lib/mv/particles.ts";

const close = (actual, expected, tolerance = 1e-6, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} ${actual} is not ${expected}`);

/** A curve as a component document stores it: keys of time and value, with their slopes. */
const curve = (...keys) => ({ m_Curve: keys.map(([time, value, slope = 0]) => ({ time, value, inSlope: slope, outSlope: slope, weightedMode: 0 })), m_PreInfinity: 2, m_PostInfinity: 2 });
/** The straight line from 0 to 1. */
const RISING = curve([0, 0, 1], [1, 1, 1]);
const constant = value => ({ minMaxState: 0, scalar: value, minScalar: value });
const between = (low, high) => ({ minMaxState: 3, scalar: high, minScalar: low });
const curved = (scalar, stored) => ({ minMaxState: 1, scalar, maxCurve: stored });

test("a value is a constant, a curve times its scalar, or between two of either at the particle's random number", () => {
    assert.equal(evaluateMinMax(readMinMaxCurve(constant(3)), 0.5, 0.9), 3);
    assert.equal(evaluateMinMax(readMinMaxCurve(between(2, 4)), 0.5, 0.25), 2.5);
    close(evaluateMinMax(readMinMaxCurve(curved(2, RISING)), 0.25, 0), 0.5);
    const two = readMinMaxCurve({ minMaxState: 2, scalar: 2, minCurve: curve([0, 0], [1, 0]), maxCurve: RISING });
    close(evaluateMinMax(two, 0.5, 0.5), 0.5);
    // What a document leaves out is the fallback; a curve without keys is 0 along all of it.
    assert.equal(evaluateMinMax(readMinMaxCurve(undefined, 5), 0, 0), 5);
    assert.equal(evaluateMinMax(readMinMaxCurve({ minMaxState: 1, scalar: 3, maxCurve: { m_Curve: [] } }), 0.5, 0), 0);
    // The largest a value may be.
    assert.equal(maxOfMinMax(readMinMaxCurve(between(2, 4))), 4);
    close(maxOfMinMax(readMinMaxCurve(curved(3, RISING))), 3);
});

test("a value adds up over the time of its curve once, as a speed does, and twice, as a force does", () => {
    const steady = new MvMinMaxIntegral(readMinMaxCurve(constant(2)));
    assert.equal(steady.first(0.5, 0), 1);
    assert.equal(steady.second(0.5, 0), 0.25);
    // Of the line from 0 to 1: u²/2, and u³/6.
    const rising = new MvMinMaxIntegral(readMinMaxCurve(curved(1, RISING)));
    close(rising.first(0.5, 0), 0.125, 1e-4);
    close(rising.second(0.5, 0), 0.5 ** 3 / 6, 1e-4);
    close(rising.total, 0.5, 1e-4);
    // When a rate has emitted so much.
    close(rising.reach(0.125), 0.5, 1e-3);
    assert.equal(rising.reach(1), 1);
    close(steady.reach(1), 0.5);
});

test("a gradient blends its colours and its alphas apart, or holds each until the next key", () => {
    const key = (r, g, b, a) => ({ r, g, b, a });
    const stored = {
        key0: key(1, 0, 0, 1), key1: key(0, 0, 1, 0), key2: key(0, 0, 0, 0),
        ctime0: 0, ctime1: 65535, atime0: 0, atime1: 32767, m_Mode: 0, m_NumColorKeys: 2, m_NumAlphaKeys: 2,
    };
    const out = [0, 0, 0, 0];
    evaluateGradient(readGradient(stored), 0.25, out);
    close(out[0], 0.75);
    close(out[2], 0.25);
    close(out[3], 0.5, 1e-4);
    evaluateGradient(readGradient({ ...stored, m_Mode: 1 }), 0.25, out);
    assert.deepEqual(out.slice(0, 3), [0, 0, 1]);
    // A colour of each kind.
    const color = { minMaxState: 2, minColor: key(0, 0, 0, 0), maxColor: key(1, 1, 1, 1), maxGradient: stored, minGradient: stored };
    evaluateMinMaxGradient(readMinMaxGradient(color), 0, 0.5, out);
    assert.deepEqual(out, [0.5, 0.5, 0.5, 0.5]);
    evaluateMinMaxGradient(readMinMaxGradient({ ...color, minMaxState: 4 }), 0, 1, out);
    assert.deepEqual(out.slice(0, 3), [0, 0, 1]);
    evaluateMinMaxGradient(readMinMaxGradient({ ...color, minMaxState: 0 }), 0.7, 0, out);
    assert.deepEqual(out, [1, 1, 1, 1]);
});

/** A particle system as a component document stores it, of the fields given: one particle a second, living a second, by default. */
function system(fields = {}, initial = {}, notes = [], sprites = null) {
    return readParticleSystem({
        lengthInSec: 5, simulationSpeed: 1, looping: true, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1,
        autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(1), startSpeed: constant(0), startColor: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } },
            startSize: constant(1), startRotation: constant(0), gravityModifier: constant(0), maxNumParticles: 1000, ...initial,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(1), m_BurstCount: 0, m_Bursts: [] },
        ...fields,
    }, what => notes.push(what), null, sprites);
}

const alive = (spec, time, seed = 7, list = particleList()) => {
    const count = particlesAlive(spec, seed, time, list);
    return list.all.slice(0, count).map(particle => ({ ...particle }));
};

test("a system emits at its rate from the start, each particle as the count reaches a whole one, and keeps it for its lifetime", () => {
    const spec = system({ EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } });
    assert.equal(alive(spec, 0.05).length, 0);
    assert.equal(alive(spec, 0.1).length, 1);
    const now = alive(spec, 2);
    // Those emitted after 1 second.
    assert.equal(now.length, 10);
    close(now[0].birth, 1.1);
    close(now[9].birth, 2);
    close(now[0].age, 0.9);
    // The emission carries on into the next loop.
    assert.equal(alive(spec, 5.5).length, 10);
    // A system that does not loop stops emitting after its duration.
    assert.equal(alive(system({ looping: false, lengthInSec: 1, EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } }), 1.5).length, 5);
    // A system at twice the speed has played twice as long.
    assert.equal(alive(system({ simulationSpeed: 2, EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } }), 0.05).length, 1);
});

test("a system bursts in cycles with their probability, after its delay, and as if it had played a loop where it is prewarmed", () => {
    const burst = (extra = {}) => ({ time: 0.5, countCurve: constant(3), cycleCount: 2, repeatInterval: 0.25, probability: 1, ...extra });
    const emission = bursts => ({ EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: bursts.length, m_Bursts: bursts } });
    const long = { startLifetime: constant(10) };
    assert.equal(alive(system(emission([burst()]), long), 0.6).length, 3);
    assert.equal(alive(system(emission([burst()]), long), 1).length, 6);
    // Particles of one burst start spread over it, for a shape that spreads them.
    assert.deepEqual(alive(system(emission([burst()]), long), 0.6).map(p => p.spread), [0, 1 / 3, 2 / 3]);
    assert.equal(alive(system(emission([burst({ probability: 0 })]), long), 1).length, 0);
    // Each loop bursts again.
    assert.equal(alive(system(emission([burst({ cycleCount: 1 })]), long), 5.6).length, 6);
    // A burst of more particles than are ever worked out stops at that many, however many it names.
    const started = performance.now();
    assert.ok(alive(system(emission([burst({ countCurve: constant(1e9), cycleCount: 1 })]), long), 0.6).length > 0);
    assert.ok(performance.now() - started < 1000, "the burst is not gone through to its end");
    // An interval at Unity's smallest, as stored in single precision, still has its first cycle.
    assert.equal(alive(system(emission([burst({ repeatInterval: Math.fround(1e-4) })]), long), 0.6).length, 3);
    // After the delay.
    assert.equal(alive(system({ ...emission([burst()]), startDelay: constant(1) }, long), 1).length, 0);
    assert.equal(alive(system({ ...emission([burst()]), startDelay: constant(1) }, long), 1.5).length, 3);
    // Prewarmed, a loop of particles is there at once, and the delay does not count.
    const warm = system({ prewarm: true, startDelay: constant(1), EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } });
    assert.equal(alive(warm, 0).length, 10);
    // No more particles than the system holds, the earliest kept.
    const full = alive(system({ EmissionModule: { enabled: true, rateOverTime: constant(100), m_BurstCount: 0, m_Bursts: [] } }, { maxNumParticles: 10 }), 2);
    assert.equal(full.length, 10);
    assert.ok(full.every((p, i) => i === 0 || p.birth >= full[i - 1].birth));
    close(full[0].birth, 1.01);
});

test("a list of particles brought forward frame by frame holds what one worked out anew does", () => {
    const spec = system({
        EmissionModule: {
            enabled: true, rateOverTime: curved(30, curve([0, 0.2, 0], [0.5, 1, 0], [1, 0.4, 0])), m_BurstCount: 2,
            m_Bursts: [
                { time: 0.3, countCurve: between(2, 6), cycleCount: 3, repeatInterval: 0.4, probability: 0.7 },
                { time: 1.2, countCurve: constant(4), cycleCount: 0, repeatInterval: 0.9, probability: 1 },
            ],
        },
        lengthInSec: 2.5,
    }, { startLifetime: between(0.5, 2), maxNumParticles: 40 });
    const list = particleList();
    for (let frame = 0; frame <= 400; frame++) {
        const time = frame / 60;
        const stepped = alive(spec, time, 7, list);
        const anew = alive(spec, time);
        assert.deepEqual(stepped.map(p => p.key), anew.map(p => p.key), `at ${time}`);
        stepped.forEach((p, i) => close(p.age, anew[i].age, 1e-9));
    }
    // Back in time, the list is worked out anew.
    assert.deepEqual(alive(spec, 1, 7, list).map(p => p.key), alive(spec, 1).map(p => p.key));
});

const IDENTITY = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
/** A quarter turn about y, which takes x to -z and z to x, as Unity has it. */
const TURNED = { rotation: [0, 0, -1, 0, 1, 0, 1, 0, 0], matrix: [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 3, 0, 0, 1] };

/** The state of the single particle a system of `fields` and `initial` has alive at `time`. */
function stateAt(fields, initial, time, frame = IDENTITY, sprites = null) {
    const spec = system({ EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 1, probability: 1 }] }, ...fields }, { startLifetime: constant(4), ...initial }, [], sprites);
    const [particle] = alive(spec, time);
    const state = particleState();
    evaluateParticle(spec, 7, particle, frame, state);
    return state;
}

test("a particle moves at its start speed along +z without a shape, and gravity, velocity and force add to that", () => {
    let state = stateAt({}, { startSpeed: constant(2) }, 1.5);
    assert.deepEqual([...state.position], [0, 0, 3]);
    assert.deepEqual([...state.velocity], [0, 0, 2]);
    state = stateAt({}, { gravityModifier: constant(1) }, 2);
    close(state.position[1], -9.81 * 2);
    close(state.velocity[1], -9.81 * 2);
    state = stateAt({ VelocityModule: { enabled: true, x: constant(1), y: constant(0), z: constant(0), speedModifier: constant(1), inWorldSpace: false } }, {}, 2);
    close(state.position[0], 2);
    state = stateAt({ ForceModule: { enabled: true, x: constant(0), y: constant(2), z: constant(0), inWorldSpace: false } }, {}, 2);
    close(state.position[1], 4);
    close(state.velocity[1], 4);
    // A velocity in the world's space, for a system turned a quarter about y: +x of the world is +z of its own.
    state = stateAt({ VelocityModule: { enabled: true, x: constant(1), y: constant(0), z: constant(0), speedModifier: constant(1), inWorldSpace: true } }, {}, 2, TURNED);
    close(state.position[2], 2);
    // A system whose particles stay in the world emits them where it stands.
    state = stateAt({ moveWithTransform: 1 }, { startSpeed: constant(1) }, 1, TURNED);
    assert.deepEqual([...state.position].map(v => Math.round(v * 1e6) / 1e6), [4, 0, 0]);
});

test("a particle's size, colour and turn follow its modules over its lifetime", () => {
    const falling = curve([0, 1, -1], [1, 0, -1]);
    let state = stateAt({ SizeModule: { enabled: true, curve: curved(1, falling), separateAxes: false } }, { startSize: constant(2) }, 1);
    close(state.size[0], 1.5, 1e-6);
    close(state.size[1], 1.5, 1e-6);
    const red = { minMaxState: 0, maxColor: { r: 1, g: 0, b: 0, a: 0.5 } };
    state = stateAt({ ColorModule: { enabled: true, gradient: red } }, { startColor: { minMaxState: 0, maxColor: { r: 0.5, g: 1, b: 1, a: 1 } } }, 1);
    assert.deepEqual([...state.color], [0.5, 0, 0, 0.5]);
    state = stateAt({ RotationModule: { enabled: true, curve: constant(1), x: constant(0), y: constant(0), separateAxes: false } }, { startRotation: constant(0.5) }, 2);
    close(state.rotation[2], 2.5);
    state = stateAt({}, { startRotation: constant(0.5), randomizeRotationDirection: 1 }, 2);
    close(state.rotation[2], -0.5);
});

test("a shape aligns its particles to the way they go, z along it and x level, the start rotation added", () => {
    const turned = (rotation) => {
        const v = [0, 0, 1];
        rotateByQuaternion(particleRotation([rotation[0], rotation[1], -rotation[2]]), v);
        return v;
    };
    const out = new Float64Array(3);
    for (const way of [[1, 0, 0], [0, 0, -1], [0.3, -0.5, 0.8], [0, 1, 0], [0, -2, 0]]) {
        alignedTurn(way, 1, out);
        const length = Math.hypot(...way);
        turned(out).forEach((v, i) => close(v, way[i] / length, 1e-9, `${way}`));
        // Its x stays level: the turn has none about z.
        assert.equal(out[2], 0);
        // A start speed below 0 sends it the other way.
        alignedTurn(way, -1, out);
        turned(out).forEach((v, i) => close(v, -way[i] / length, 1e-9, `${way} reversed`));
    }
    // From a circle in its plane, each particle turned to the way out from the middle; the note is gone.
    const notes = [];
    const circle = { enabled: true, type: 10, radius: { value: 1, mode: 0, spread: 0, speed: constant(1) }, arc: { value: 360, mode: 0, spread: 0, speed: constant(1) }, alignToDirection: true };
    const spec = system({ ShapeModule: circle }, { startSpeed: constant(1), startLifetime: constant(4) }, notes);
    assert.equal(spec.aligned, true);
    assert.deepEqual(notes, []);
    const list = particleList();
    const count = particlesAlive(spec, 7, 3.5, list);
    assert.equal(count, 3);
    const state = particleState();
    for (const particle of list.all.slice(0, count)) {
        evaluateParticle(spec, 7, particle, IDENTITY, state);
        const length = Math.hypot(...state.velocity);
        turned(state.rotation).forEach((v, i) => close(v, state.velocity[i] / length, 1e-9));
    }
    // The start rotation is added to the turn, angle by angle.
    const rotated = system({ ShapeModule: { ...circle, type: 12 } }, { startSpeed: constant(1), startRotation: constant(0.5) });
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particlesAlive(rotated, 7, 1.5, list);
    particleBirth(rotated, 7, list.all[0], IDENTITY, birth);
    particleAt(rotated, birth, 0, IDENTITY, state);
    alignedTurn([0, 1, 0], 1, out);
    close(state.rotation[0], out[0]);
    close(state.rotation[1], out[1]);
    close(state.rotation[2], 0.5);
    // Not aligned, a particle keeps its start rotation alone.
    assert.equal(system({ ShapeModule: { ...circle, alignToDirection: false } }).aligned, false);
});

test("a particle shows the frame of its texture sheet its time says, the frames running from the top left", () => {
    const sheet = { enabled: true, mode: 0, timeMode: 0, tilesX: 2, tilesY: 2, animationType: 0, rowMode: 1, frameOverTime: curved(0.9999, RISING), startFrame: constant(0), cycles: 1, flipU: 0, flipV: 0 };
    // At 0.6 of its lifetime, the third frame: the bottom left one.
    let state = stateAt({ UVModule: sheet }, {}, 0.6 * 4);
    assert.deepEqual([...state.uv], [0, 0, 0.5, 0.5]);
    state = stateAt({ UVModule: sheet }, {}, 0.1);
    assert.deepEqual([...state.uv], [0, 0.5, 0.5, 1]);
    // At a rate of frames a second.
    state = stateAt({ UVModule: { ...sheet, timeMode: 2, fps: 10 } }, {}, 0.15);
    assert.deepEqual([...state.uv], [0.5, 0.5, 1, 1]);
    // By its speed: 3.5 of the range 0 to 4 is the fourth frame, whatever its age, the range standing for the lifetime.
    const bySpeed = { ...sheet, timeMode: 1, speedRange: { x: 0, y: 4 } };
    for (const time of [0.1, 3]) {
        state = stateAt({ UVModule: bySpeed }, { startSpeed: constant(3.5) }, time);
        assert.deepEqual([...state.uv], [0.5, 0, 1, 0.5]);
    }
    state = stateAt({ UVModule: bySpeed }, { startSpeed: constant(0.5) }, 3);
    assert.deepEqual([...state.uv], [0, 0.5, 0.5, 1]);
    // Faster than the range, the last frame; twice through as the speed rises, 1.6 is the fourth frame again.
    state = stateAt({ UVModule: bySpeed }, { startSpeed: constant(9) }, 3);
    assert.deepEqual([...state.uv], [0.5, 0, 1, 0.5]);
    state = stateAt({ UVModule: { ...bySpeed, cycles: 2 } }, { startSpeed: constant(1.6) }, 3);
    assert.deepEqual([...state.uv], [0.5, 0, 1, 0.5]);
    // Next to no cycles: the start frame, however fast it goes.
    for (const speed of [0.5, 3.5]) {
        state = stateAt({ UVModule: { ...bySpeed, cycles: 0.0001, startFrame: constant(0.25) } }, { startSpeed: constant(speed) }, 3);
        assert.deepEqual([...state.uv], [0.5, 0.5, 1, 1]);
    }
});

test("a texture sheet of sprites goes through its sprites as a grid of one row, each frame the part of the texture its sprite covers", () => {
    // As 0260's: over the lifetime, the curve falling from the last frame to the first, three cycles; the sprites as the module lists them.
    const sheet = {
        enabled: true, mode: 1, timeMode: 0, tilesX: 1, tilesY: 1, animationType: 0, rowMode: 1, frameOverTime: curved(0.9999, curve([0, 1, -1], [1, 0, -1])),
        startFrame: constant(0), cycles: 3, flipU: 0, flipV: 0,
        sprites: [{ sprite: { $ref: { object: 53 } } }, { sprite: { $ref: { object: 54 } } }, { sprite: null }],
    };
    assert.deepEqual(sheetSpriteObjects({ UVModule: sheet }), [53, 54, -1]);
    assert.equal(sheetSpriteObjects({ UVModule: { ...sheet, mode: 0 } }), null);
    assert.equal(sheetSpriteObjects({ UVModule: { ...sheet, enabled: false } }), null);
    const rects = [[0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1], [0, 0, 0.5, 0.5]];
    // A third into the first cycle (lifetime 4): the curve gives 1 - 1/3 of the frames, the second of three.
    let state = stateAt({ UVModule: sheet }, {}, 4 / 9, IDENTITY, rects);
    assert.deepEqual([...state.uv], [0.5, 0.5, 1, 1]);
    // Early in the second cycle, the last sprite again.
    state = stateAt({ UVModule: sheet }, {}, 4 / 3 + 0.05, IDENTITY, rects);
    assert.deepEqual([...state.uv], [0, 0, 0.5, 0.5]);
    // Flipped along u, the sprite's corners swap.
    state = stateAt({ UVModule: { ...sheet, flipU: 1 } }, {}, 4 / 9, IDENTITY, rects);
    assert.deepEqual([...state.uv], [1, 0.5, 0.5, 1]);
    // By speed, as 0423's: 0.5 of the range 0 to 1 is the middle sprite.
    state = stateAt({ UVModule: { ...sheet, timeMode: 1, cycles: 1, speedRange: { x: 0, y: 1 }, frameOverTime: curved(0.9999, RISING) } }, { startSpeed: constant(0.5) }, 1, IDENTITY, rects);
    assert.deepEqual([...state.uv], [0.5, 0.5, 1, 1]);
    // Without the sprites read, the whole texture, and a note.
    const notes = [];
    const spec = system({ UVModule: sheet }, {}, notes);
    assert.equal(spec.sheet.sprites, null);
    assert.ok(notes.includes("texture sheet of sprites not read"));
    state = stateAt({ UVModule: sheet }, {}, 4 / 9);
    assert.deepEqual([...state.uv], [0, 0, 1, 1]);
    // Not the grid the module stores beside its sprites (0260's 2×2, 0423's 5×5), which Unity's Sprites mode does not use.
    const gridded = { ...sheet, tilesX: 2, tilesY: 2 };
    assert.equal(system({ UVModule: gridded }).sheet.tilesX * system({ UVModule: gridded }).sheet.tilesY, 1);
    for (const time of [4 / 9, 4 / 3 + 0.05, 3]) assert.deepEqual([...stateAt({ UVModule: gridded }, {}, time).uv], [0, 0, 1, 1]);
    // With them read, the stored grid does not count either: the sprites are the frames.
    assert.deepEqual([...stateAt({ UVModule: gridded }, {}, 4 / 9, IDENTITY, rects).uv], [0.5, 0.5, 1, 1]);
});

test("the noise is smooth, about -1 to 1, 0 at whole-numbered places, and the same each time", () => {
    for (const [noise, dimensions] of [[noise1, 1], [noise2, 2], [noise3, 3]]) {
        const at = (...xyz) => noise(...xyz.slice(0, dimensions));
        assert.equal(at(3, -2, 5), 0);
        let low = Infinity, high = -Infinity, jump = 0;
        for (let i = 0; i < 4000; i++) {
            const x = i * 0.0137 - 20, y = i * 0.0071 + 3, z = -i * 0.0113;
            const value = at(x, y, z);
            low = Math.min(low, value);
            high = Math.max(high, value);
            jump = Math.max(jump, Math.abs(at(x + 1e-4, y, z) - value));
            assert.equal(value, at(x, y, z));
        }
        assert.ok(low > -1.2 && high < 1.2 && high - low > 0.8, `${dimensions}: ${low} to ${high}`);
        assert.ok(jump < 1e-3, `${dimensions}: jumps by ${jump}`);
    }
    // Three at once, unlike each other, each smooth as one alone is, 0 at whole-numbered places.
    const three = (x, y, z) => { const out = new Float64Array(3); noise3Times3(x, y, z, 1, out); return [...out]; };
    assert.deepEqual(three(2, 7, -3), [0, 0, 0]);
    let apart = 0;
    for (let i = 0; i < 500; i++) {
        const x = i * 0.031, y = 1.3 - i * 0.017, z = i * 0.007;
        const [a, b, c] = three(x, y, z);
        apart += Math.abs(a - b) + Math.abs(b - c);
        three(x + 1e-4, y, z).forEach((value, k) => assert.ok(Math.abs(value - [a, b, c][k]) < 1e-3));
        assert.ok(Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) < 1.2);
    }
    assert.ok(apart / 500 > 0.1);
});

/** A system of one particle emitted at 0 that lives `lifetime` seconds, with `fields`. */
const single = (fields, initial = {}, lifetime = 4) => system({
    EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 1, probability: 1 }] }, ...fields,
}, { startLifetime: constant(lifetime), ...initial });

/** The particle of a system of one, stepped at `times` one after another along one path; its state at each. */
function stepThrough(spec, times, frame = IDENTITY) {
    const [particle] = alive(spec, 0.001);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, particle, frame, birth);
    const path = particlePath(spec);
    return times.map(time => {
        const state = particleState();
        particleAt(spec, birth, time, frame, state, path);
        return { position: [...state.position], velocity: [...state.velocity], size: [...state.size], rotation: [...state.rotation], path };
    });
}

const NOISE = { enabled: true, strength: constant(1), frequency: 1, damping: false, octaves: 2, octaveMultiplier: 0.5, octaveScale: 2, quality: 2, scrollSpeed: constant(0.5), positionAmount: constant(1), rotationAmount: constant(90), sizeAmount: constant(0.5) };
const LIMIT = { enabled: true, magnitude: constant(1), dampen: 1, drag: constant(0), separateAxis: false, x: constant(1), y: constant(1), z: constant(1) };

test("a system with noise or a limit of velocity steps its particles; one that does nothing with them does not", () => {
    assert.equal(single({ NoiseModule: NOISE }).stepped, true);
    assert.equal(single({ ClampVelocityModule: LIMIT }).stepped, true);
    assert.equal(single({ NoiseModule: { ...NOISE, strength: constant(0) } }).stepped, false);
    assert.equal(single({}).stepped, false);
    assert.equal(single({ NoiseModule: { ...NOISE, enabled: false } }).stepped, false);
    // A limit with no dampen takes none of the excess off, and with no drag nothing slows the particle.
    assert.equal(single({ ClampVelocityModule: { ...LIMIT, dampen: 0 } }).stepped, false);
    assert.equal(single({ ClampVelocityModule: { ...LIMIT, dampen: 0, drag: constant(0.5) } }).stepped, true);
});

test("a stepped particle with nothing to hold it back goes as one worked out from its start does", () => {
    // A limit too high to reach: the force, the gravity and the velocity over its lifetime alone move it.
    const fields = {
        ClampVelocityModule: { ...LIMIT, magnitude: constant(1000) },
        VelocityModule: { enabled: true, x: curved(1, RISING), y: constant(0.5), z: constant(0), speedModifier: constant(1) },
        ForceModule: { enabled: true, x: constant(0), y: constant(0), z: curved(2, RISING) },
    };
    const initial = { startSpeed: constant(2), gravityModifier: constant(0.5) };
    const spec = single(fields, initial);
    const pure = single({ VelocityModule: fields.VelocityModule, ForceModule: fields.ForceModule }, initial);
    for (const time of [0.5, 1.3, 3.9]) {
        const [stepped] = stepThrough(spec, [time]);
        const state = stateAt({ VelocityModule: fields.VelocityModule, ForceModule: fields.ForceModule }, initial, time);
        assert.equal(pure.stepped, false);
        stepped.position.forEach((value, i) => close(value, state.position[i], 0.02, `at ${time}, ${i}:`));
        stepped.velocity.forEach((value, i) => close(value, state.velocity[i], 0.05, `at ${time}, ${i}:`));
    }
});

test("a limit of velocity holds a particle to its speed, losing its dampen of what it goes over, and drag slows it", () => {
    const fast = { startSpeed: constant(5) };
    // Fully damped, it is held to the limit at its first step.
    let [state] = stepThrough(single({ ClampVelocityModule: LIMIT }, fast), [0.5]);
    close(Math.hypot(...state.velocity), 1, 1e-9);
    // Half damped, it comes down to it over time; along its way still.
    const half = stepThrough(single({ ClampVelocityModule: { ...LIMIT, dampen: 0.5 } }, fast), [MV_PARTICLE_STEP, 0.1, 2]);
    assert.ok(Math.hypot(...half[0].velocity) > 2 && Math.hypot(...half[1].velocity) < Math.hypot(...half[0].velocity));
    close(Math.hypot(...half[2].velocity), 1, 1e-3);
    close(half[2].velocity[0], 0, 1e-12);
    // By axis.
    [state] = stepThrough(single({ ClampVelocityModule: { ...LIMIT, separateAxis: true, z: constant(0.25) } }, fast), [1]);
    close(state.velocity[2], 0.25, 1e-9);
    // Drag of 1 a second takes about a part of 1 − e⁻¹ of the speed in a second; by the square of the size, a quarter as much for a size of a half.
    [state] = stepThrough(single({ ClampVelocityModule: { ...LIMIT, magnitude: constant(100), drag: constant(1), multiplyDragByParticleSize: false, multiplyDragByParticleVelocity: false } }, fast), [1]);
    close(Math.hypot(...state.velocity), 5 * Math.exp(-1), 0.02);
    [state] = stepThrough(single({ ClampVelocityModule: { ...LIMIT, magnitude: constant(100), drag: constant(4), multiplyDragByParticleSize: true, multiplyDragByParticleVelocity: false } }, { ...fast, startSize: constant(0.5) }), [1]);
    close(Math.hypot(...state.velocity), 5 * Math.exp(-1), 0.02);
});

test("noise moves, turns and sizes a particle smoothly, stronger at a strength over its frequency where damped", () => {
    const spec = single({ NoiseModule: NOISE });
    const times = Array.from({ length: 121 }, (_, i) => i / 30);
    const states = stepThrough(spec, times);
    // It leaves where it started, at no more than its strength (two octaves of noise, 1.5 at the most).
    assert.ok(Math.hypot(...states.at(-1).position) > 0.05);
    for (const state of states) assert.ok(Math.hypot(...state.velocity) < 1.5 * Math.sqrt(3) * 1.2);
    for (let i = 1; i < states.length; i++) assert.ok(Math.hypot(...states[i].position.map((v, k) => v - states[i - 1].position[k])) < 0.1);
    assert.ok(states.some(state => state.rotation[2] !== 0));
    assert.ok(states.some(state => state.size[0] !== 1) && states.every(state => state.size[0] >= 0));
    // Damped at a frequency of 2, it moves at half the speed for a field half as large.
    const damped = stepThrough(single({ NoiseModule: { ...NOISE, damping: true, frequency: 2, octaves: 1 } }), [MV_PARTICLE_STEP / 2]);
    const plain = stepThrough(single({ NoiseModule: { ...NOISE, damping: false, frequency: 2, octaves: 1 } }), [MV_PARTICLE_STEP / 2]);
    damped[0].velocity.forEach((value, i) => close(value, plain[0].velocity[i] / 2, 1e-12));
});

test("the scroll moves the noise of every channel in one and two dimensions, so a particle at rest turns and sizes unevenly", () => {
    // At rest, only turned and sized: with no scroll its noise stays the same, so it turns at a steady rate and keeps its size.
    const still = { startSpeed: constant(0) };
    const times = Array.from({ length: 31 }, (_, i) => 0.5 + i / 10);
    for (const quality of [0, 1]) {
        const noise = { ...NOISE, quality, positionAmount: constant(0) };
        const rates = scroll => {
            const states = stepThrough(single({ NoiseModule: { ...noise, scrollSpeed: constant(scroll) } }, still), times);
            return { turns: states.slice(1).map((state, i) => state.rotation[2] - states[i].rotation[2]), sizes: states.map(state => state.size[0]) };
        };
        const steady = rates(0), scrolling = rates(0.5);
        for (const turn of steady.turns) close(turn, steady.turns[0], 1e-9, `quality ${quality}:`);
        for (const size of steady.sizes) close(size, steady.sizes[0], 1e-12, `quality ${quality}:`);
        assert.ok(Math.max(...scrolling.turns) - Math.min(...scrolling.turns) > 1e-3, `quality ${quality} turns unevenly`);
        assert.ok(Math.max(...scrolling.sizes) - Math.min(...scrolling.sizes) > 1e-3, `quality ${quality} sizes unevenly`);
    }
});

test("drag by the size takes the largest of its sizes by axis over its lifetime, each axis by its own curve", () => {
    const fast = { startSpeed: constant(5), startSize: constant(0.5) };
    const drag = { ...LIMIT, magnitude: constant(100), drag: constant(4), multiplyDragByParticleSize: true, multiplyDragByParticleVelocity: false };
    // Its x shrinks to nothing, its y stays: the drag is that of a size of a half, as with no size over its lifetime.
    const [byAxis] = stepThrough(single({ ClampVelocityModule: drag, SizeModule: { enabled: true, separateAxes: true, curve: constant(0), y: constant(1), z: constant(0) } }, fast), [1]);
    close(Math.hypot(...byAxis.velocity), 5 * Math.exp(-1), 0.02);
});

test("a stepped particle played frame by frame is where one sought to the time is, and sought back it is worked out again", () => {
    const spec = single({ NoiseModule: { ...NOISE, quality: 1 }, ClampVelocityModule: { ...LIMIT, magnitude: constant(0.8), dampen: 0.3, drag: constant(0.5) } }, { startSpeed: constant(3), gravityModifier: constant(0.1) }, 6);
    // Frames of uneven length.
    const times = [];
    for (let t = 0, i = 0; t < 5.5; i++) times.push(t += [1 / 60, 1 / 30, 1 / 144, 0.05, 1 / 75][i % 5]);
    const played = stepThrough(spec, times);
    for (const at of [7, 50, times.length - 1]) {
        const [sought] = stepThrough(spec, [times[at]]);
        assert.deepEqual(sought.position, played[at].position);
        assert.deepEqual(sought.velocity, played[at].velocity);
        assert.deepEqual(sought.rotation, played[at].rotation);
        assert.deepEqual(sought.size, played[at].size);
    }
    // Back on the same path.
    const path = played[0].path;
    const back = particleState();
    const [particle] = alive(spec, 0.001);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, particle, IDENTITY, birth);
    particleAt(spec, birth, times[50], IDENTITY, back, path);
    assert.deepEqual([...back.position], played[50].position);
    // A frame between two steps lies between them.
    const [a, b, c] = stepThrough(spec, [1, 1 + MV_PARTICLE_STEP / 2, 1 + MV_PARTICLE_STEP]);
    b.position.forEach((value, i) => close(value, (a.position[i] + c.position[i]) / 2, 1e-12));
});

test("a long-lived stepped particle takes no more steps over its life than it may, and played is still where it is sought", () => {
    const spec = single({ NoiseModule: NOISE, ClampVelocityModule: { ...LIMIT, magnitude: constant(0.8), dampen: 0.3 } }, { startSpeed: constant(3) }, 30);
    const [end] = stepThrough(spec, [29.9]);
    assert.ok(end.path.steps <= MV_PARTICLE_LIFE_STEPS + 1);
    close(end.path.step, 30 / MV_PARTICLE_LIFE_STEPS, 1e-12);
    const times = [];
    for (let t = 0, i = 0; t < 12; i++) times.push(t += [1 / 60, 1 / 30, 0.2, 1 / 75][i % 4]);
    const played = stepThrough(spec, times);
    for (const at of [3, 40, times.length - 1]) {
        const [sought] = stepThrough(spec, [times[at]]);
        assert.deepEqual(sought.position, played[at].position);
        assert.deepEqual(sought.velocity, played[at].velocity);
    }
    // One that lives a short while steps by a sixtieth.
    assert.equal(stepThrough(single({ NoiseModule: NOISE }, {}, 2), [1])[0].path.step, MV_PARTICLE_STEP);
});

test("the particles of a prewarmed stepped system come up to its start in a few steps, and played are where they are sought", () => {
    const spec = system({ prewarm: true, NoiseModule: NOISE, ClampVelocityModule: { ...LIMIT, magnitude: constant(0.8), dampen: 0.3, drag: constant(0.2) } },
        { startLifetime: constant(4), startSpeed: constant(2) });
    // Its first frame: the old particles each take their few steps, and one more.
    const first = alive(spec, 0.001);
    assert.ok(first.length >= 3 && first.some(p => p.birth < -2.5));
    const paths = new Map(), births = new Map();
    const at = (time) => {
        const out = new Map();
        for (const particle of alive(spec, time)) {
            if (!paths.has(particle.key)) {
                const birth = new Float64Array(MV_PARTICLE_BIRTH);
                particleBirth(spec, 7, particle, IDENTITY, birth);
                births.set(particle.key, birth);
                paths.set(particle.key, particlePath(spec));
            }
            const state = particleState();
            particleAt(spec, births.get(particle.key), particle.age, IDENTITY, state, paths.get(particle.key));
            out.set(particle.key, { position: [...state.position], velocity: [...state.velocity], steps: paths.get(particle.key).steps });
        }
        return out;
    };
    for (const [, state] of at(0.001)) assert.ok(state.steps <= MV_PARTICLE_PREWARM_STEPS + 1);
    // Played frame by frame to a time, each is where one sought to it is.
    let played, time = 0;
    for (let t = 0.001; t <= 6; t += 1 / 50) played = at(time = t);
    for (const particle of alive(spec, time)) {
        const birth = new Float64Array(MV_PARTICLE_BIRTH);
        particleBirth(spec, 7, particle, IDENTITY, birth);
        const state = particleState();
        particleAt(spec, birth, particle.age, IDENTITY, state, particlePath(spec));
        assert.deepEqual([...state.position], played.get(particle.key).position);
        assert.deepEqual([...state.velocity], played.get(particle.key).velocity);
    }
});

test("a stepped particle of a system with trails keeps the places it was at, a step apart, for its trail", () => {
    const spec = single({ ClampVelocityModule: LIMIT, TrailModule: { enabled: true, lifetime: constant(0.25) } }, { startSpeed: constant(0.5) }, 2);
    assert.equal(spec.historyLength, Math.ceil(0.5 / MV_PARTICLE_STEP) + 2);
    const [state] = stepThrough(spec, [1]);
    const place = [0, 0, 0];
    assert.ok(particlePathPlace(state.path, 0, place));
    close(place[2], 0.5 * 61 * MV_PARTICLE_STEP, 1e-9);
    assert.ok(particlePathPlace(state.path, 10, place));
    close(place[2], 0.5 * 51 * MV_PARTICLE_STEP, 1e-9);
    assert.equal(particlePathPlace(state.path, spec.historyLength, place), false);
    // Without trails it keeps none.
    assert.equal(single({ ClampVelocityModule: LIMIT }).historyLength, 0);
});

test("what a system does that is not worked out is noted", () => {
    const notes = [];
    system({ CollisionModule: { enabled: true, type: 1 }, TrailModule: { enabled: true }, SubModule: { enabled: false }, LightsModule: { enabled: true } }, {}, notes);
    assert.deepEqual(notes, ["lights", "collision with the world"]);
    // A trigger module that lists no collider kills nothing inside one, as all of the game's do; one that lists one, or acts on what is
    // outside them all, is noted.
    notes.length = 0;
    system({ TriggerModule: { enabled: true, inside: 1, outside: 0, enter: 0, exit: 0, radiusScale: 1, primitives: [] } }, {}, notes);
    assert.deepEqual(notes, []);
    system({ TriggerModule: { enabled: true, inside: 1, outside: 0, enter: 0, exit: 0, primitives: [{ $ref: { node: "box", class: "BoxCollider" } }] } }, {}, notes);
    system({ TriggerModule: { enabled: true, inside: 0, outside: 1, primitives: [] } }, {}, notes);
    system({ TriggerModule: { enabled: false, inside: 0, outside: 1, primitives: [] } }, {}, notes);
    assert.deepEqual(notes, ["triggers", "triggers"]);
    // Custom data no shader reads, and external forces with nothing to give them, do nothing drawn.
    notes.length = 0;
    system({ CustomDataModule: { enabled: true, mode0: 1 }, ExternalForcesModule: { enabled: true, multiplierCurve: constant(1) } }, {}, notes);
    assert.deepEqual(notes, []);
});

const ZERO3 = { x: constant(0), y: constant(0), z: constant(0) };
/** A velocity module of an orbit about each axis (radians a second), a push from the centre and the centre's offset. */
const orbiting = ([ox, oy, oz] = [0, 0, 0], radial = 0, [cx, cy, cz] = [0, 0, 0], modifier = 1) => ({
    VelocityModule: {
        enabled: true, ...ZERO3, speedModifier: constant(modifier), inWorldSpace: false, orbitalX: constant(ox), orbitalY: constant(oy), orbitalZ: constant(oz),
        radial: constant(radial), orbitalOffsetX: constant(cx), orbitalOffsetY: constant(cy), orbitalOffsetZ: constant(cz),
    },
});

test("an orbit or a push from the centre steps a particle; a velocity module of neither does not", () => {
    assert.equal(single(orbiting([0, 1, 0])).stepped, true);
    assert.equal(single(orbiting([0, 0, 0], 1)).stepped, true);
    assert.equal(single(orbiting()).stepped, false);
    assert.equal(single(orbiting()).orbit, null);
});

test("an orbit turns a particle about the centre its offset gives, and the push takes it away from that centre", () => {
    // Emitted at the system's place, a unit from a centre a unit along -x, it goes round it a radian a second about y, +x towards -z.
    const spec = single(orbiting([0, 1, 0], 0, [-1, 0, 0]));
    for (const time of [0.5, 1, 2.5]) {
        const [state] = stepThrough(spec, [time]);
        close(state.position[0], -1 + Math.cos(time), 2e-4, `at ${time}, x:`);
        close(state.position[1], 0, 1e-9);
        close(state.position[2], -Math.sin(time), 2e-4, `at ${time}, z:`);
        // It moves along its circle, at a unit a second, though its own velocity is none.
        close(Math.hypot(...state.velocity), 1, 1e-3);
    }
    // A push of 2 a second from a centre a unit behind it.
    const [pushed] = stepThrough(single(orbiting([0, 0, 0], 2, [0, 0, -1])), [1.5]);
    pushed.position.forEach((value, i) => close(value, [0, 0, 3][i], 1e-9));
    // In the world's space, the centre is where the offset is of the system as it stands; the orbit about its own axes.
    const world = single({ ...orbiting([0, 1, 0], 0, [-1, 0, 0]), moveWithTransform: 1 });
    const [turned] = stepThrough(world, [1], TURNED);
    // Its own -x is +z of the world, and its own y the world's: the centre is at (3, 0, 1), the particle starting at (3, 0, 0).
    const own = [-1 + Math.cos(1), 0, -Math.sin(1)];
    [3 + own[2], own[1], -own[0]].forEach((value, i) => close(turned.position[i], value, 2e-4, `${i}:`));
});

test("the speed modifier slows an orbit and its push as it does the velocity", () => {
    // Four radians a second at a quarter is one: the same circle as an orbit of one.
    const [slowed] = stepThrough(single(orbiting([0, 4, 0], 0, [-1, 0, 0], 0.25)), [1.5]);
    const [plain] = stepThrough(single(orbiting([0, 1, 0], 0, [-1, 0, 0])), [1.5]);
    slowed.position.forEach((value, i) => close(value, plain.position[i], 1e-9, `${i}:`));
    // A push of 2 a second at a half goes a unit a second.
    const [pushed] = stepThrough(single(orbiting([0, 0, 0], 2, [0, 0, -1], 0.5)), [1.5]);
    pushed.position.forEach((value, i) => close(value, [0, 0, 1.5][i], 1e-9));
});

test("an orbiting particle played frame by frame is where one sought to the time is", () => {
    const spec = single({ ...orbiting([0.7, 1.3, -0.4], 0.6, [0.2, 0, -1]), RotationBySpeedModule: { enabled: true, separateAxes: false, curve: curved(2, RISING), x: constant(0), y: constant(0), range: { x: 0, y: 3 } } }, { startSpeed: constant(1.5), gravityModifier: constant(0.2) }, 5);
    const times = [];
    for (let t = 0, i = 0; t < 4.5; i++) times.push(t += [1 / 60, 1 / 30, 1 / 144, 0.05, 1 / 75][i % 5]);
    const played = stepThrough(spec, times);
    for (const at of [3, 40, times.length - 1]) {
        const [sought] = stepThrough(spec, [times[at]]);
        assert.deepEqual(sought.position, played[at].position);
        assert.deepEqual(sought.velocity, played[at].velocity);
        assert.deepEqual(sought.rotation, played[at].rotation);
    }
});

test("a particle of a system in the world's space takes on a part of its emitter's velocity, once or as it goes; one in its own takes none", () => {
    const moving = { ...IDENTITY, velocity: [3, 0, 0] };
    const inherit = (mode, part) => ({ moveWithTransform: 1, InheritVelocityModule: { enabled: true, m_Mode: mode, m_Curve: constant(part) } });
    let state = stateAt(inherit(0, 0.5), { startSpeed: constant(1) }, 2, moving);
    close(state.velocity[0], 1.5);
    close(state.position[0], 3);
    close(state.position[2], 2);
    assert.equal(single(inherit(0, 0.5)).stepped, false);
    // In the system's own space, Unity leaves the module out.
    assert.equal(single({ ...inherit(0, 0.5), moveWithTransform: 0 }).inherit, null);
    state = stateAt({ ...inherit(0, 0.5), moveWithTransform: 0 }, { startSpeed: constant(1) }, 2, moving);
    close(state.velocity[0], 0);
    // As the emitter goes: at every step, as it goes then.
    const current = single(inherit(1, 0.5));
    assert.equal(current.stepped, true);
    const [first] = stepThrough(current, [1], moving);
    close(first.position[0], 1.5, 1e-9);
    close(first.velocity[0], 1.5, 1e-9);
});

test("a particle's colour, size and turn follow its speed over the range of their modules", () => {
    const key = (r, g, b, a) => ({ r, g, b, a });
    const greying = { minMaxState: 1, maxGradient: { key0: key(0, 0, 0, 1), key1: key(1, 1, 1, 1), ctime0: 0, ctime1: 65535, atime0: 0, atime1: 65535, m_Mode: 0, m_NumColorKeys: 2, m_NumAlphaKeys: 2 } };
    // Moving at 2 a second, half way through a range from 0 to 4.
    let state = stateAt({ ColorBySpeedModule: { enabled: true, gradient: greying, range: { x: 0, y: 4 } } }, { startSpeed: constant(2) }, 1);
    [0.5, 0.5, 0.5, 1].forEach((value, i) => close(state.color[i], value, 1e-3));
    state = stateAt({ SizeBySpeedModule: { enabled: true, separateAxes: false, curve: curved(1, RISING), y: constant(1), z: constant(1), range: { x: 1, y: 5 } } }, { startSpeed: constant(2), startSize: constant(2) }, 1);
    close(state.size[0], 0.5);
    close(state.size[2], 0.5);
    // Faster than the range, the end of it.
    state = stateAt({ SizeBySpeedModule: { enabled: true, separateAxes: false, curve: curved(1, RISING), y: constant(1), z: constant(1), range: { x: 0, y: 1 } } }, { startSpeed: constant(3) }, 1);
    close(state.size[0], 1);
    // A fixed speed of turning adds up over its age, and is not stepped; one by a curve of its speed is.
    const fixed = { RotationBySpeedModule: { enabled: true, separateAxes: false, curve: constant(0.5), x: constant(0), y: constant(0), range: { x: 0, y: 1 } } };
    assert.equal(single(fixed).stepped, false);
    state = stateAt(fixed, { startRotation: constant(0.25) }, 2);
    close(state.rotation[2], 1.25);
    const curvedSpin = { RotationBySpeedModule: { enabled: true, separateAxes: false, curve: curved(2, RISING), x: constant(0), y: constant(0), range: { x: 0, y: 4 } } };
    const spec = single(curvedSpin, { startSpeed: constant(2) });
    assert.equal(spec.stepped, true);
    // At half its range, a radian a second.
    const [spun] = stepThrough(spec, [2]);
    close(spun.rotation[2], 2, 1e-9);
});

test("a particle lives the longer or the shorter for the speed of its emitter as it is emitted", () => {
    const spec = single({ LifetimeByEmitterSpeedModule: { enabled: true, m_Curve: curved(2, RISING), m_Range: { x: 0, y: 10 } } }, {}, 1);
    // Up to twice its start lifetime.
    assert.equal(spec.maxLifetime, 2);
    const list = particleList();
    particlesAlive(spec, 7, 0.001, list, 5);
    close(list.all[0].lifetime, 1);
    const fast = particleList();
    particlesAlive(spec, 7, 0.001, fast, 10);
    close(fast.all[0].lifetime, 2);
    // It keeps the lifetime it was given as the emitter changes speed.
    particlesAlive(spec, 7, 1.5, fast, 0);
    assert.equal(fast.count, 1);
    close(fast.all[0].lifetime, 2);
});

/** Where `count` particles of `shape` start, and the directions they start in. */
function emitted(stored, count = 200, moment = () => ({ time: 0, spread: 0 })) {
    const shape = readParticleShape({ enabled: true, ...stored });
    return Array.from({ length: count }, (_, i) => {
        const position = new Float64Array(3), direction = new Float64Array(3);
        emitFromShape(shape, purpose => particleRandom(3, i, purpose), moment(i), position, direction);
        return { position: [...position], direction: [...direction] };
    });
}
const spread = (radius = 1, mode = 0) => ({ value: radius, mode, spread: 0, speed: constant(1) });

test("a shape has a particle start within it, and in the direction it points", () => {
    // A cone of no angle: within its base, along +z.
    for (const { position, direction } of emitted({ type: 4, angle: 0, radius: spread(1), arc: spread(360), radiusThickness: 1 })) {
        assert.ok(Math.hypot(position[0], position[1]) <= 1 + 1e-9 && position[2] === 0);
        assert.deepEqual(direction.map(v => Math.round(v * 1e9) / 1e9), [0, 0, 1]);
    }
    // A cone leans out to its angle at its rim.
    for (const { position, direction } of emitted({ type: 4, angle: 30, radius: spread(1), arc: spread(360), radiusThickness: 0 })) {
        close(Math.hypot(position[0], position[1]), 1, 1e-9);
        close(Math.acos(direction[2]), Math.PI / 6, 1e-9);
    }
    // The surface of a sphere, outwards.
    for (const { position, direction } of emitted({ type: 0, radius: spread(2), radiusThickness: 0 })) {
        close(Math.hypot(...position), 2, 1e-9);
        position.forEach((v, i) => close(v / 2, direction[i], 1e-9));
    }
    // An edge along x, upwards.
    for (const { position, direction } of emitted({ type: 12, radius: spread(3) })) {
        assert.ok(Math.abs(position[0]) <= 3 && position[1] === 0 && position[2] === 0);
        assert.deepEqual(direction, [0, 1, 0]);
    }
    // A box of side 1, scaled.
    for (const { position } of emitted({ type: 5, m_Scale: { x: 2, y: 4, z: 6 } })) {
        position.forEach((v, i) => assert.ok(Math.abs(v) <= [1, 2, 3][i]));
    }
    // A circle spread over a burst: evenly round it.
    const round = emitted({ type: 10, radius: spread(1), arc: spread(360, 3), radiusThickness: 0 }, 4, i => ({ time: 0, spread: i / 4 }));
    assert.deepEqual(round.map(({ direction }) => direction.map(v => Math.round(v * 1e9) / 1e9)), [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [-0, -1, 0]]);
    // Turned a quarter about x, the shape points down; moved, it starts elsewhere.
    const [down] = emitted({ type: 4, angle: 0, radius: spread(0), arc: spread(360), m_Rotation: { x: 90, y: 0, z: 0 }, m_Position: { x: 1, y: 2, z: 3 } }, 1);
    assert.deepEqual(down.direction.map(v => Math.round(v * 1e9) / 1e9), [0, -1, 0]);
    assert.deepEqual(down.position.map(v => Math.round(v * 1e9) / 1e9), [1, 2, 3]);
    // Without a shape module, from the middle along +z.
    const position = new Float64Array(3), direction = new Float64Array(3);
    emitFromShape(null, () => 0.5, { time: 0, spread: 0 }, position, direction);
    assert.deepEqual([...position, ...direction], [0, 0, 0, 0, 0, 1]);
});

test("a shape of a mesh has particles start at its vertices, along its edges or within its triangles, along its normals", () => {
    // Two triangles of a square of side 2 in the plane of x and y, facing -z, the colour of each corner its own.
    const mesh = particleMesh(
        new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), new Uint32Array([0, 1, 2, 0, 2, 3]),
        new Float32Array([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]), null,
        new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 0]),
    );
    assert.deepEqual([...mesh.areas], [2, 4]);
    const shape = (placementMode, extra = {}) => {
        const read = readParticleShape({ enabled: true, type: 6, m_Mesh: { $ref: { mesh: 0 } }, placementMode, m_MeshSpawn: spread(1, 0), ...extra });
        read.mesh = mesh;
        return read;
    };
    const emit = (read, i, moment = { time: 0, spread: 0 }) => {
        const position = new Float64Array(3), direction = new Float64Array(3), color = new Float64Array(4).fill(1);
        emitFromShape(read, purpose => particleRandom(5, i, purpose), moment, position, direction, color);
        return { position: [...position], direction: [...direction], color: [...color] };
    };
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 50; i++) {
        const at = emit(shape(0), i);
        const corner = corners.findIndex(([x, y]) => x === at.position[0] && y === at.position[1]);
        assert.ok(corner >= 0);
        assert.deepEqual(at.direction, [0, 0, -1]);
        assert.deepEqual(at.color, [...mesh.colors.slice(corner * 4, corner * 4 + 4)]);
        // Along an edge: on the border of the square or across it, from one corner to the next.
        const edge = emit(shape(1), i).position;
        assert.ok(Math.abs(Math.abs(edge[0]) - 1) < 1e-6 || Math.abs(Math.abs(edge[1]) - 1) < 1e-6 || Math.abs(edge[0] - edge[1]) < 1e-6);
        // Within it, out along the normal as far as the offset says.
        const within = emit(shape(2, { m_MeshNormalOffset: 0.5 }), i).position;
        assert.ok(Math.abs(within[0]) <= 1 && Math.abs(within[1]) <= 1);
        close(within[2], -0.5);
    }
    // Around the vertices in their order, once a second.
    const looped = shape(0, { m_MeshSpawn: spread(1, 1) });
    assert.deepEqual([0, 0.25, 0.5, 0.75].map(time => emit(looped, 0, { time, spread: 0 }).position.slice(0, 2)), corners);
    // Without the mesh's colours, the particle's own.
    assert.deepEqual(emit(shape(0, { m_UseMeshColors: false }), 3).color, [1, 1, 1, 1]);
    // Until the mesh is read, from the middle in any direction.
    const unread = readParticleShape({ enabled: true, type: 6, m_Mesh: { $ref: { mesh: 0 } } });
    assert.deepEqual(emit(unread, 1).position, [0, 0, 0]);
    // A shape of a mesh renderer names the renderer's node, whose mesh it starts its particles on once given.
    const renderer = readParticleShape({ enabled: true, type: 13, m_MeshRenderer: { $ref: { node: "root/item", class: "MeshRenderer" } }, placementMode: 0, m_MeshSpawn: spread(1, 0) });
    assert.equal(renderer.rendererRef, "root/item");
    assert.equal(renderer.meshRef, null);
    assert.deepEqual(emit(renderer, 1).position, [0, 0, 0]);
    renderer.mesh = mesh;
    assert.ok(corners.some(([x, y]) => x === emit(renderer, 1).position[0] && y === emit(renderer, 1).position[1]));
    // One that names none, from the middle.
    assert.equal(readParticleShape({ enabled: true, type: 13, m_MeshRenderer: null }).rendererRef, null);
    // One of a renderer of another scene of the file is given no mesh, from the middle too, and is noted; one of its own is not.
    const elsewhere = { $ref: { scene: 1, node: "root/item", class: "MeshRenderer" } };
    assert.equal(readParticleShape({ enabled: true, type: 13, m_MeshRenderer: elsewhere }).rendererRef, null);
    const notes = [];
    system({ ShapeModule: { enabled: true, type: 13, m_MeshRenderer: elsewhere } }, {}, notes);
    assert.deepEqual(notes, ["a shape of a renderer of another scene"]);
    const own = [];
    system({ ShapeModule: { enabled: true, type: 13, m_MeshRenderer: { $ref: { node: "root/item", class: "MeshRenderer" } } } }, {}, own);
    assert.deepEqual(own, []);
    const none = [];
    system({ ShapeModule: { enabled: true, type: 13, m_MeshRenderer: null } }, {}, none);
    assert.deepEqual(none, ["a shape of a renderer that names none"]);
});

test("Unity's Euler angles turn about z, then x, then y", () => {
    const turned = (x, y, z, v) => {
        const out = [...v];
        rotateByQuaternion(unityEuler(x, y, z), out);
        return out.map(n => Math.round(n * 1e9) / 1e9 + 0);
    };
    assert.deepEqual(turned(0, 90, 0, [0, 0, 1]), [1, 0, 0]);
    assert.deepEqual(turned(90, 0, 0, [0, 0, 1]), [0, -1, 0]);
    // z first: +x to +y, then x takes +y to +z.
    assert.deepEqual(turned(90, 0, 90, [1, 0, 0]), [0, 0, 1]);
});

test("a particle's random numbers are its own, and the same each time", () => {
    const values = Array.from({ length: 1000 }, (_, i) => particleRandom(1, i, 0));
    assert.ok(values.every(v => v >= 0 && v < 1));
    assert.equal(particleRandom(1, 5, 0), values[5]);
    assert.notEqual(particleRandom(2, 5, 0), values[5]);
    const mean = values.reduce((a, b) => a + b) / values.length;
    close(mean, 0.5, 0.05);
});

test("a mesh particles are drawn as is read from the model file, all its primitives as one, back in Unity's space", async () => {
    // Two primitives of a mesh as a model file has them: x negated, v downwards.
    const primitive = (positions, uvs, indices, color) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
        geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(positions.length).fill(0).map((_, i) => (i % 3 === 0 ? 1 : 0)), 3));
        geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uvs), 2));
        if (color) geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(color), 4));
        geometry.setIndex(indices);
        return new THREE.Mesh(geometry);
    };
    const group = new THREE.Group();
    group.add(primitive([1, 0, 0, 2, 0, 0, 1, 1, 0], [0, 0, 1, 0, 0, 0.25], [0, 1, 2]));
    group.add(primitive([3, 0, 0, 4, 0, 0, 3, 1, 0], [0, 0, 1, 0, 0, 1], [0, 2, 1], [0.5, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 1, 1, 1]));
    let asked = 0;
    const file = { gltf: { parser: { getDependency: async (kind, index) => { asked++; assert.deepEqual([kind, index], ["mesh", 4]); return group; } } } };
    const mesh = await particleMeshOf(file, { $ref: { mesh: 4 } });
    assert.deepEqual([...mesh.positions], [-1, 0, 0, -2, 0, 0, -1, 1, 0, -3, 0, 0, -4, 0, 0, -3, 1, 0]);
    assert.deepEqual([...mesh.normals.slice(0, 3)], [-1, 0, 0]);
    assert.deepEqual([...mesh.uvs.slice(0, 6)], [0, 1, 1, 1, 0, 0.75]);
    assert.deepEqual([...mesh.indices], [0, 1, 2, 3, 5, 4]);
    // The colours of the primitive without them are white.
    assert.deepEqual([...mesh.colors.slice(0, 4)], [1, 1, 1, 1]);
    assert.deepEqual([...mesh.colors.slice(12, 16)], [0.5, 0.5, 0.5, 1]);
    // Read once for the file.
    assert.equal(await particleMeshOf(file, { $ref: { mesh: 4 } }), mesh);
    assert.equal(asked, 1);
    // The engine's cube, and nothing for a reference to no mesh.
    const cube = await particleMeshOf(file, { $ref: { external: "Library/unity default resources", id: "10202" } });
    assert.equal(cube.positions.length, 24 * 3);
    close(cube.areas[cube.areas.length - 1], 6);
    assert.equal(await particleMeshOf(file, null), null);
    assert.equal(await particleMeshOf(file, { $ref: { external: "Library/unity default resources", id: "10207" } }), null);
});

test("a speed modifier over its lifetime steps a particle, slowing the whole of its speed as it ages", () => {
    // From 1 at its birth to 0 at its death: a particle at 2 units a second goes as far as 2 · 4 / 2 over its lifetime of 4.
    const FALLS = curve([0, 1, -1], [1, 0, -1]);
    const spec = single({ VelocityModule: { enabled: true, x: constant(0), y: constant(0), z: constant(0), speedModifier: curved(1, FALLS), inWorldSpace: false } }, { startSpeed: constant(2) });
    assert.equal(spec.stepped, true);
    assert.equal(single({ VelocityModule: { enabled: true, x: constant(0), y: constant(0), z: constant(0), speedModifier: constant(0.5), inWorldSpace: false } }).stepped, false);
    const [half, end] = stepThrough(spec, [2, 3.99]);
    close(half.position[2], 2 * (2 - 2 * 2 / 8), 0.01);
    close(end.position[2], 4, 0.02);
    // It moves at its speed times the modifier, and keeps the speed of its own.
    close(half.velocity[2], 1, 0.02);
    // Played frame by frame, it is where one sought to the time is.
    const times = [];
    for (let t = 0, i = 0; t < 3.5; i++) times.push(t += [1 / 60, 1 / 30, 0.05][i % 3]);
    const played = stepThrough(spec, times);
    assert.deepEqual(stepThrough(spec, [times[40]])[0].position, played[40].position);
});

test("a speed modifier moves a particle alike, fixed or random between two of the same, gravity and all, and the limit holds what it moves at", () => {
    const velocity = modifier => ({ enabled: true, x: constant(0), y: constant(1), z: constant(0), speedModifier: modifier, inWorldSpace: false });
    const initial = { startSpeed: constant(2), gravityModifier: constant(0.5) };
    const fixed = single({ VelocityModule: velocity(constant(2)) }, initial), random = single({ VelocityModule: velocity(between(2, 2)) }, initial);
    assert.equal(fixed.stepped, false);
    assert.equal(random.stepped, true);
    const [a] = stepThrough(fixed, [1.5]), [b] = stepThrough(random, [1.5]);
    // All of it twice: its start speed, the velocity module and what gravity gave it.
    const g = -9.81 * 0.5;
    close(a.position[2], 2 * 2 * 1.5, 1e-9);
    close(a.position[1], 2 * (1 * 1.5 + g * 1.5 * 1.5 / 2), 1e-9);
    for (let i = 0; i < 3; i++) {
        close(b.position[i], a.position[i], 0.01);
        close(b.velocity[i], a.velocity[i], 0.01);
    }
    // A limit of 1 holds it to 1, however the modifier would speed it up.
    for (const modifier of [constant(3), between(3, 3)]) {
        const [held] = stepThrough(single({ VelocityModule: velocity(modifier), ClampVelocityModule: LIMIT }, { startSpeed: constant(2) }), [2]);
        close(Math.hypot(...held.velocity), 1, 1e-6);
    }
});

test("the squares of a system the camera of the screens draws face that camera, from the same particles, in a primitive of their own", async () => {
    const { MvParticleSystems } = await import("../src/lib/mv/particles.ts");
    const { drawn } = await import("../src/lib/mv/draw.ts");
    const { MV_VIEW_ALL, MV_VIEW_MAIN, MV_VIEW_SUB } = await import("../src/lib/mv/core/view.ts");
    const { recordingContext } = await import("./mv-helpers.mjs");
    const root = new THREE.Group(), node = new THREE.Object3D();
    root.add(node);
    const model = { name: "m", root, group: root, paths: new Map([["P", node]]), material: async () => ({}) };
    const fields = {
        lengthInSec: 5, simulationSpeed: 1, looping: true, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1, autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(1), startSpeed: constant(0), startColor: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } },
            startSize: constant(1), startRotation: constant(0), gravityModifier: constant(0), maxNumParticles: 1000,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] },
    };
    const components = [
        { class: "ParticleSystem", node: "P", enabled: true, fields },
        { class: "ParticleSystemRenderer", node: "P", enabled: true, fields: { m_RenderMode: 0, m_MaxParticleSize: 100, m_Materials: [{ $ref: { material: 0 } }] } },
    ];
    const systems = await MvParticleSystems.build({ gl: recordingContext(), stats: { note() {} } }, {}, model, components, new Set([node]), "test");
    const camera = (x, z) => {
        const made = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
        made.position.set(x, 0, z);
        made.lookAt(0, 0, 0);
        made.updateMatrixWorld(true);
        return made;
    };
    root.updateMatrixWorld(true);
    const main = camera(0, 10), sub = camera(10, 0);
    // Drawn by the picture alone, one primitive serves.
    systems.draw(0.5, main, MV_VIEW_MAIN, sub);
    const [system] = systems.systems;
    assert.equal(system.sub, null);
    assert.deepEqual(systems.draws.map(draw => draw.views), [undefined]);
    systems.draw(0.55, main, MV_VIEW_ALL, sub);
    assert.ok(system.sub, "the screens' vertices");
    assert.deepEqual(systems.draws.map(draw => draw.views), [MV_VIEW_MAIN, MV_VIEW_SUB]);
    const count = system.draw.buffers.triangles / 2;
    assert.ok(count >= 5);
    assert.equal(system.sub.draw.buffers.triangles, count * 2);
    // The vertices of a square as its buffer holds them, nine numbers each, its place first.
    const spread = (vertices, axis) => {
        let most = 0;
        for (let n = 0; n < count; n++) for (let corner = 1; corner < 4; corner++) most = Math.max(most, Math.abs(vertices[(n * 4 + corner) * 9 + axis] - vertices[n * 4 * 9 + axis]));
        return most;
    };
    // Squares across the way each camera looks: the picture's along the scene's z, the screens' along its x.
    close(spread(system.vertices, 2), 0, 1e-6, "the picture's squares along z");
    close(spread(system.vertices, 0), 1, 1e-6, "the picture's squares across x");
    close(spread(system.sub.vertices, 0), 0, 1e-6, "the screens' squares along x");
    close(spread(system.sub.vertices, 2), 1, 1e-6, "the screens' squares across z");
    assert.equal(drawn(system.draw, MV_VIEW_SUB), false);
    assert.equal(drawn(system.sub.draw, MV_VIEW_MAIN), false);
    // The camera of the screens no longer drawing, its primitive holds nothing.
    systems.draw(0.6, main, MV_VIEW_MAIN, null);
    assert.equal(system.sub.draw.buffers.triangles, 0);
    assert.ok(system.draw.buffers.triangles > 0);
});
