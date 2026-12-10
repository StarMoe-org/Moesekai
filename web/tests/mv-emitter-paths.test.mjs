/**
 * Where the node of a particle system has been, and what its particles take of it
 * (src/lib/mv/core/emitterPath.ts, src/lib/mv/core/particles.ts): the path kept as an effect plays,
 * and made again on the grid of a sixtieth of a second after a seek; the place and turn a particle
 * of the world's space starts from, the velocity it inherits, the lifetime its emitter's speed
 * gives it, and the places of a trail a system of its own space leaves in the world, each the same
 * sought to a time as played to it.
 * Run with: node --experimental-strip-types --test tests/mv-emitter-paths.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvEmitterPath } from "../src/lib/mv/core/emitterPath.ts";
import {
    MV_OWN_SEEK_SECONDS, MV_PARTICLE_BIRTH, MV_PARTICLE_STEP, ownDistanceSeekTimes, particleAt, particleBirth, particleList, particlePath, particlesAlive, particleState, particleSystemTime,
    particleTrail, particleTrailRoom, readParticleSystem,
} from "../src/lib/mv/core/particles.ts";
import { MV_TRAIL_POINT } from "../src/lib/mv/core/trail.ts";

const close = (actual, expected, tolerance = 1e-9, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} ${actual} is not ${expected}`);
const constant = value => ({ minMaxState: 0, scalar: value, minScalar: value });
const curve = (...keys) => ({ m_Curve: keys.map(([time, value, slope = 0]) => ({ time, value, inSlope: slope, outSlope: slope, weightedMode: 0 })), m_PreInfinity: 2, m_PostInfinity: 2 });
const RISING = curve([0, 0, 1], [1, 1, 1]);
const white = { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } };
const SEED = 7;

/** A system that emits `rate` particles a second, each living a second, of the fields given. */
function system(fields = {}, initial = {}, rate = 10) {
    return readParticleSystem({
        lengthInSec: 5, simulationSpeed: 1, looping: true, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1, autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(1), startSpeed: constant(0), startColor: white, startSize: constant(1), startRotation: constant(0),
            gravityModifier: constant(0), maxNumParticles: 1000, ...initial,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(rate), m_BurstCount: 0, m_Bursts: [] },
        ShapeModule: { enabled: true, type: 0, radius: { value: 0.5 } },
        ...fields,
    }, () => {});
}

/** How a node that goes round and up stands at `t`: turned about y by `t` radians, at (sin 2t, t², 0) (16 numbers, a column after another). */
function standing(t) {
    const c = Math.cos(t), s = Math.sin(t);
    return Float64Array.from([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, Math.sin(2 * t), t * t, 0, 1]);
}

/** The frame of a system as the node stands at `t`, with the path kept so far. */
function frameAt(t, path) {
    const matrix = standing(t);
    return { matrix, rotation: [matrix[0], matrix[1], matrix[2], matrix[4], matrix[5], matrix[6], matrix[8], matrix[9], matrix[10]], clipTime: t, emitter: path };
}

/** The grid of a sixtieth of a second up to `time`. */
const grid = time => Array.from({ length: Math.round(time / MV_PARTICLE_STEP) + 1 }, (_, k) => k * MV_PARTICLE_STEP);

/**
 * The records of the particles of `spec` alive at `time`, by their keys, as the player has them:
 * played, each frame of the grid keeping the node's place and working out the particles new then;
 * or sought, the path made again on the grid before (`ownDistanceSeekTimes`) and every particle
 * worked out at `time`.
 */
function births(spec, time, played) {
    const path = new MvEmitterPath(3);
    const list = particleList();
    const out = new Map();
    const speedAt = spec.lifetimeBySpeed ? birth => path.speedAt(birth) : 0;
    const work = t => {
        const count = particlesAlive(spec, SEED, t, list, speedAt);
        const frame = frameAt(t, path);
        for (let i = 0; i < count; i++) {
            const particle = list.all[i];
            if (out.has(particle.key)) continue;
            const record = new Float64Array(MV_PARTICLE_BIRTH);
            particleBirth(spec, SEED, particle, frame, record);
            out.set(particle.key, { record, lifetime: particle.lifetime });
        }
        return count;
    };
    if (played) {
        for (const t of grid(time)) {
            path.record(t, particleSystemTime(spec, SEED, t), standing(t));
            work(t);
        }
    } else {
        for (const t of ownDistanceSeekTimes(time, NaN, path.seconds)) path.record(t, particleSystemTime(spec, SEED, t), standing(t));
        path.record(time, particleSystemTime(spec, SEED, time), standing(time));
        work(time);
    }
    // Those alive at the time alone.
    const alive = new Set(list.all.slice(0, particlesAlive(spec, SEED, time, list, speedAt)).map(particle => particle.key));
    return new Map([...out].filter(([key]) => alive.has(key)));
}

test("a node's path keeps how it stood, and says where it was, how it stood and how fast it went between the places kept", () => {
    const path = new MvEmitterPath(1);
    assert.ok(path.stale(0));
    for (const t of [0, 0.1, 0.2]) path.record(t, t * 2, standing(t));
    assert.ok(!path.stale(0.3));
    // Back in time, or too far on at once, it does not go on.
    assert.ok(path.stale(0.1));
    assert.ok(path.stale(0.5));
    const out = new Float64Array(16);
    path.placeAt(0.15, out);
    close(out[0], (Math.sin(0.2) + Math.sin(0.4)) / 2);
    close(out[1], (0.01 + 0.04) / 2);
    // Before the first, the first; after the last, the last.
    path.placeAt(-1, out);
    close(out[0], 0);
    path.placeAt(5, out);
    close(out[1], 0.04);
    // How it stood by the system's own time, number by number.
    path.matrixAt(0.3, out);
    const [a, b] = [standing(0.1), standing(0.2)];
    for (let i = 0; i < 16; i++) close(out[i], (a[i] + b[i]) / 2);
    // How fast: the way it went over the frame that holds the time, over the system's seconds of that frame (here twice the clip's).
    path.velocityAt(0.3, out);
    close(out[0], (Math.sin(0.4) - Math.sin(0.2)) / 0.2);
    close(out[1], (0.04 - 0.01) / 0.2);
    path.velocityAt(0.4, out);
    close(out[0], (Math.sin(0.4) - Math.sin(0.2)) / 0.2);
    close(path.speedAt(0.3), Math.hypot((Math.sin(0.4) - Math.sin(0.2)) / 0.2, (0.04 - 0.01) / 0.2));
    // None at the first place, before it, or after the last.
    for (const own of [0, -1, 0.5]) {
        path.velocityAt(own, out);
        assert.deepEqual([...out.subarray(0, 3)], [0, 0, 0]);
    }
    // A time no later than the last is not kept; those older than a particle may live are dropped, but for the last of them.
    path.record(0.25, 1, standing(9));
    assert.equal(path.times.length, 4);
    for (let k = 4; k <= 200; k++) path.record(k / 10, k / 5, standing(k / 10));
    assert.ok(path.times[0] <= 20 - 1 && path.times.length < 80, `${path.times[0]} ${path.times.length}`);
    assert.equal(path.matrices.length, path.times.length * 16);
    path.clear();
    assert.ok(path.stale(0));
});

test("a seek poses the instance on the grid as far back as a path is kept for, or from the start", () => {
    assert.deepEqual(ownDistanceSeekTimes(0.05, NaN, 1).length, 3);
    const back = ownDistanceSeekTimes(4, NaN, 1);
    close(back[0], 3);
    close(back.at(-1), 4 - MV_PARTICLE_STEP);
    // Going on from a frame that came late, within the time kept.
    close(ownDistanceSeekTimes(4, 3.5, 1)[0], 3.5 + MV_PARTICLE_STEP);
    close(ownDistanceSeekTimes(4, 2.5, 1)[0], 3);
    // The emission over distance is sought back as before.
    close(ownDistanceSeekTimes(30)[0], 30 - MV_OWN_SEEK_SECONDS);
});

test("a particle of the world's space starts where, and turned as, its node stood as it was born; sought as played", () => {
    const spec = system({ moveWithTransform: 1 });
    const played = births(spec, 2.5, true), sought = births(spec, 2.5, false);
    assert.equal(sought.size, 10);
    assert.deepEqual([...sought.keys()].sort(), [...played.keys()].sort());
    for (const [key, { record }] of sought) assert.deepEqual([...record], [...played.get(key).record], `particle ${key}`);
    // Where the node stood then: a particle born at 2.2 starts within the shape's radius of the node's place at 2.2, not of now.
    const [, { record }] = [...sought].find(([, entry]) => Math.abs(entry.record[36] - 2.2) < 0.05);
    const then = standing(record[36]);
    assert.ok(Math.hypot(record[0] - then[12], record[1] - then[13], record[2] - then[14]) <= 0.5 + 1e-9);
    const now = standing(2.5);
    assert.ok(Math.hypot(record[0] - now[12], record[1] - now[13], record[2] - now[14]) > 0.9);
});

test("a particle takes on its emitter's velocity of the frame it is born in, sought as played", () => {
    const spec = system({ moveWithTransform: 1, InheritVelocityModule: { enabled: true, m_Mode: 0, m_Curve: constant(0.5) } }, {}, 7);
    const played = births(spec, 2.5, true), sought = births(spec, 2.5, false);
    assert.equal(sought.size, 7);
    for (const [key, { record }] of sought) assert.deepEqual([...record], [...played.get(key).record], `particle ${key}`);
    // Half the velocity of the frame it is born in: of one born at 15/7 seconds, the frame from 128/60 to 129/60.
    const born = [...sought.values()].find(({ record }) => Math.abs(record[36] - 15 / 7) < 1e-6);
    const [a, b] = [standing(128 * MV_PARTICLE_STEP), standing(129 * MV_PARTICLE_STEP)];
    close(born.record[47], 0.5 * (b[12] - a[12]) / MV_PARTICLE_STEP, 1e-6);
    close(born.record[48], 0.5 * (b[13] - a[13]) / MV_PARTICLE_STEP, 1e-6);
    // Where it goes, as it does played.
    const state = particleState();
    particleAt(spec, born.record, 2.5 - born.record[36], frameAt(2.5, null), state);
    close(state.position[1], born.record[1] + born.record[48] * (2.5 - born.record[36]), 1e-9);
});

test("a particle lives by the speed of its emitter as it is born, sought as played", () => {
    const spec = system({ LifetimeByEmitterSpeedModule: { enabled: true, m_Curve: { minMaxState: 1, scalar: 2, maxCurve: RISING }, m_Range: { x: 0, y: 10 } } });
    const played = births(spec, 1.8, true), sought = births(spec, 1.8, false);
    assert.ok(sought.size > 0);
    assert.deepEqual([...sought.keys()].sort(), [...played.keys()].sort());
    for (const [key, { lifetime }] of sought) close(lifetime, played.get(key).lifetime, 1e-12, `particle ${key}`);
    // Each by the speed of its own frame: the node goes faster and faster up, so those born later live longer.
    const lifetimes = [...sought.values()].sort((x, y) => x.record[36] - y.record[36]).map(entry => entry.lifetime);
    for (let i = 1; i < lifetimes.length; i++) assert.ok(lifetimes[i] > lifetimes[i - 1]);
});

test("the trail of a system of its own space left in the world stays where it was left, sought as played", () => {
    // Lasting half the particle's lifetime of 2 seconds.
    const trail = { enabled: true, mode: 0, ratio: 1, lifetime: constant(0.5), minVertexDistance: 0, textureMode: 0, textureScale: { x: 1, y: 1 }, ribbonCount: 1,
        dieWithParticles: true, sizeAffectsWidth: true, sizeAffectsLifetime: false, inheritParticleColor: true, colorOverLifetime: white, widthOverTrail: constant(1), colorOverTrail: white };
    const left = system({ TrailModule: { ...trail, worldSpace: true } }, { startSpeed: constant(1), startLifetime: constant(2) }, 0);
    const kept = system({ TrailModule: { ...trail, worldSpace: false } }, { startSpeed: constant(1), startLifetime: constant(2) }, 0);
    assert.equal(left.trail.leftInWorld, true);
    assert.equal(kept.trail.leftInWorld, false);
    // One particle, born at 0 in the middle of the shape, going along +z of the system.
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    const particle = { key: 1, birth: 0, loopTime: 0, spread: 0, age: 0, lifetime: 2 };
    const placesOf = (spec, path, time) => {
        particleBirth(spec, SEED, particle, frameAt(0, path), birth);
        birth.fill(0, 0, 3);
        birth.set([0, 0, 1], 3);
        const state = particleState(), frame = frameAt(time, path);
        particleAt(spec, birth, time, frame, state);
        const out = new Float64Array(particleTrailRoom(spec) * MV_TRAIL_POINT);
        const count = particleTrail(spec, birth, time, frame, null, state, 1, out, 0);
        return Array.from({ length: count }, (_, i) => [...out.subarray(i * MV_TRAIL_POINT, i * MV_TRAIL_POINT + 3)]);
    };
    const played = new MvEmitterPath(3), sought = new MvEmitterPath(3);
    for (const t of grid(1.5)) played.record(t, t, standing(t));
    for (const t of ownDistanceSeekTimes(1.5, NaN, 3)) sought.record(t, t, standing(t));
    sought.record(1.5, 1.5, standing(1.5));
    const places = placesOf(left, sought, 1.5);
    assert.deepEqual(places, placesOf(left, played, 1.5));
    // The particle where the node stands now; the end of its trail, a second back, where the node stood then: (0, 0, 0.5) of its space at 0.5.
    const now = standing(1.5), then = standing(0.5);
    close(places[0][0], now[8] * 1.5 + now[12]);
    close(places.at(-1)[0], then[8] * 0.5 + then[12], 1e-6);
    close(places.at(-1)[1], then[13], 1e-6);
    // A trail kept in the system's space goes with it as it stands now.
    const moved = placesOf(kept, sought, 1.5);
    close(moved.at(-1)[0], now[8] * 0.5 + now[12], 1e-6);
    close(moved.at(-1)[1], now[13], 1e-6);
});

test("a stepped particle that a module of the system's own space moves turns as the system stood at each step, sought as played", () => {
    // In the world, moved along its system's x at 1 a second; held back by a limit far above that, which steps it.
    const limit = { enabled: true, magnitude: constant(100), dampen: 1, drag: constant(0), separateAxis: false, x: constant(1), y: constant(1), z: constant(1) };
    const spec = system({
        moveWithTransform: 1, ShapeModule: { enabled: false },
        VelocityModule: { enabled: true, inWorldSpace: false, x: constant(1), y: constant(0), z: constant(0), orbitalX: constant(0), orbitalY: constant(0), orbitalZ: constant(0), radial: constant(0), speedModifier: constant(1) },
        ClampVelocityModule: limit,
    }, { startLifetime: constant(5) }, 0);
    assert.equal(spec.stepped, true);
    const particle = { key: 1, birth: 0, loopTime: 0, spread: 0, age: 0, lifetime: 5 };
    const record = new Float64Array(MV_PARTICLE_BIRTH);
    const placeAt = (time, played) => {
        const path = new MvEmitterPath(6);
        const steps = particlePath(spec), state = particleState();
        for (const t of played ? grid(time) : [...ownDistanceSeekTimes(time, NaN, 6), time]) {
            path.record(t, t, standing(t));
            if (t === 0) particleBirth(spec, SEED, particle, frameAt(0, path), record);
            if (played || t === time) particleAt(spec, record, t, frameAt(t, path), state, steps);
        }
        return [...state.position];
    };
    const sought = placeAt(2, false);
    assert.deepEqual(sought, placeAt(2, true));
    // The node turns about y by a radian a second: its x is (cos t, 0, −sin t), which over two seconds goes (sin 2, 0, cos 2 − 1) from
    // where it started; each step turned as at its start, to within a step's worth.
    close(sought[0], Math.sin(2), 0.02);
    close(sought[2], Math.cos(2) - 1, 0.02);
    close(sought[1], 0, 1e-9);
});

test("a stepped particle takes on its emitter's velocity as it goes (the Current mode) alike sought and played", () => {
    // Taking on all of the node's velocity, step by step, it rises with the node: y = t² = 4 at 2 seconds, to within the frame
    // it is late by and the steps' worth.
    const spec = system({ moveWithTransform: 1, ShapeModule: { enabled: false }, InheritVelocityModule: { enabled: true, m_Mode: 1, m_Curve: constant(1) } }, { startLifetime: constant(5) }, 0);
    assert.equal(spec.stepped, true);
    const particle = { key: 1, birth: 0, loopTime: 0, spread: 0, age: 0, lifetime: 5 };
    const record = new Float64Array(MV_PARTICLE_BIRTH);
    const placeAt = (time, played) => {
        const path = new MvEmitterPath(6);
        const steps = particlePath(spec), state = particleState();
        for (const t of played ? grid(time) : [...ownDistanceSeekTimes(time, NaN, 6), time]) {
            path.record(t, t, standing(t));
            if (t === 0) particleBirth(spec, SEED, particle, frameAt(0, path), record);
            if (played || t === time) particleAt(spec, record, t, frameAt(t, path), state, steps);
        }
        return [...state.position];
    };
    const sought = placeAt(2, false);
    assert.deepEqual(sought, placeAt(2, true));
    close(sought[1], 4, 0.1);
    close(sought[2], 0, 1e-9);
});
