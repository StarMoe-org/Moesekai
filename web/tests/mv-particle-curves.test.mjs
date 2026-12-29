/**
 * The fields of particle systems that the clips of an effect animate, and the emission of a system
 * over the distance its own node goes (src/lib/mv/core/particleCurves.ts, src/lib/mv/core/particles.ts):
 * the values taken on a grid of frames from the start of the clip, the rate added up frame after
 * frame, bursts, the speed of a system as a sum over the frames, start values at the frame of a
 * birth, the modules that move a particle at the frame of each step, the size and colour of the frame
 * drawn, and the clips' curves bound to a system's component.
 * Run with: node --experimental-strip-types --test tests/mv-particle-curves.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvRig } from "../src/lib/mv/binding.ts";
import { MvClip } from "../src/lib/mv/core/clipBinary.ts";
import { crc32 } from "../src/lib/mv/core/hash.ts";
import { MV_PARTICLE_CURVE_STEP, MV_PARTICLE_FIELDS, MvParticleCurves, storedParticleField } from "../src/lib/mv/core/particleCurves.ts";
import {
    distanceEmission, evaluateParticle, MV_OWN_SEEK_SECONDS, ownDistance, ownDistanceSeekTimes, particleAt, particleBirth, particleClipTime, particleList, particlePath, particlesAlive, particlesByDistance, particlesByOwnDistance, particleState,
    particleSystemTime, readParticleSystem, subEmission, subSystem, MV_PARTICLE_BIRTH, MV_SUB_BIRTH,
} from "../src/lib/mv/core/particles.ts";
import { mvParticleSystemComponent } from "../src/lib/mv/particles.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { encodeClip } from "./mv-helpers.mjs";

const close = (actual, expected, tolerance = 1e-6, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} ${actual} is not ${expected}`);
const constant = value => ({ minMaxState: 0, scalar: value, minScalar: value });
const between = (low, high) => ({ minMaxState: 3, scalar: high, minScalar: low });
const STEP = MV_PARTICLE_CURVE_STEP;
const IDENTITY = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };

/** The values of each field at the frames of `seconds` of a clip, from what `of` says each is at a time. */
function curves(seconds, of) {
    const frames = Math.ceil(seconds / STEP) + 2;
    return new MvParticleCurves(new Map(Object.entries(of).map(([name, at]) => [name, Float32Array.from({ length: frames }, (_, k) => at(k * STEP))])));
}

/** A particle system as a component document stores it, of the fields given (one particle a second, living a second, by default), animated as `animated` says. */
function system(fields = {}, initial = {}, animated = null) {
    return readParticleSystem({
        lengthInSec: 5, simulationSpeed: 1, looping: true, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1, autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(1), startSpeed: constant(0), startColor: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } },
            startSize: constant(1), startRotation: constant(0), gravityModifier: constant(0), maxNumParticles: 100000, ...initial,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(1), m_BurstCount: 0, m_Bursts: [] },
        ...fields,
    }, () => {}, animated);
}

const alive = (spec, time, seed = 7, list = particleList()) => {
    const count = particlesAlive(spec, seed, time, list);
    return list.all.slice(0, count).map(particle => ({ ...particle }));
};

test("the values of the clips are taken on a grid of frames from the clip's start, each holding back to the frame before", () => {
    const made = curves(1, { simulationSpeed: t => t });
    close(made.step, 1 / 60);
    assert.equal(made.index(0), 0);
    // A time between two frames takes the later; one at a frame, that frame.
    assert.equal(made.index(0.5 / 60), 1);
    assert.equal(made.index(1 / 60), 1);
    assert.equal(made.index(100), made.length - 1);
    assert.deepEqual(made.range("simulationSpeed").map(v => Math.round(v * 60)), [0, 61]);
    assert.equal(made.column("EmissionModule.rateOverTime.scalar"), null);
    // What a system stores, by the path a clip names it by.
    const stored = { EmissionModule: { enabled: true, m_Bursts: [{ countCurve: { scalar: 4 } }] }, simulationSpeed: 2 };
    assert.equal(storedParticleField(stored, "EmissionModule.m_Bursts.Array.data[0].countCurve.scalar"), 4);
    assert.equal(storedParticleField(stored, "EmissionModule.enabled"), 1);
    assert.equal(storedParticleField(stored, "simulationSpeed"), 2);
    assert.equal(storedParticleField(stored, "NoiseModule.strength.scalar"), undefined);
    // Each field a clip may animate is named once.
    assert.equal(new Set(MV_PARTICLE_FIELDS).size, MV_PARTICLE_FIELDS.length);
});

test("a rate the clips animate is added up frame after frame, from none before it rises, and played is what is sought", () => {
    // Off for the first second, then 30 a second, then 60 a second from the second second.
    const spec = system({ EmissionModule: { enabled: true, rateOverTime: constant(5), m_BurstCount: 0, m_Bursts: [] } }, { startLifetime: constant(10) },
        curves(4, { "EmissionModule.rateOverTime.scalar": t => (t < 1 ? 0 : t < 2 ? 30 : 60) }));
    assert.ok(spec.animation?.emission);
    assert.equal(alive(spec, 0.9).length, 0);
    // A frame plays the time up to it with its own values: the frame at 1 s still emits none.
    const atOne = alive(spec, 1.5);
    close(atOne.length, 15, 1);
    assert.ok(atOne[0].birth >= 1 - 1e-9);
    close(alive(spec, 3).length, 30 + 60, 1);
    // Particles each born where the count reaches a whole one, in order.
    const all = alive(spec, 3);
    assert.ok(all.every((p, i) => i === 0 || p.birth >= all[i - 1].birth));
    close(all[29].birth - all[28].birth, 1 / 30, 1e-6);
    close(all[80].birth - all[79].birth, 1 / 60, 1e-6);
    // Brought forward frame by frame the list holds what one worked out anew does.
    const list = particleList();
    for (let frame = 0; frame <= 200; frame++) {
        const time = frame / 50;
        assert.deepEqual(alive(spec, time, 7, list).map(p => p.key), alive(spec, time).map(p => p.key), `at ${time}`);
    }
    // A rate stored as none that a clip raises emits all the same.
    const raised = system({ EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: 0, m_Bursts: [] } }, {}, curves(2, { "EmissionModule.rateOverTime.scalar": () => 10 }));
    assert.ok(raised.rate);
    close(alive(raised, 1).length, 10, 1);
    // Without the clips it stays none.
    assert.equal(system({ EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: 0, m_Bursts: [] } }).rate, null);
});

test("a clip switches the emission off and on, and a burst takes its count and whether it is there at its frame", () => {
    const burst = { time: 0.5, countCurve: constant(3), cycleCount: 0, repeatInterval: 1, probability: 1 };
    const emission = { enabled: true, rateOverTime: constant(10), m_BurstCount: 1, m_Bursts: [burst] };
    const long = { startLifetime: constant(100) };
    // Off from 1 s to 2 s: neither the rate nor the burst at 1.5 s emits.
    const off = system({ EmissionModule: emission }, long, curves(4, { "EmissionModule.enabled": t => (t > 1 && t <= 2 ? 0 : 1) }));
    const count = alive(off, 3).length;
    close(count, 2 * 10 + 3 * 2, 1);
    // Stored off, a clip switches it on.
    const later = system({ EmissionModule: { ...emission, enabled: false } }, long, curves(4, { "EmissionModule.enabled": t => (t > 2 ? 1 : 0) }));
    close(alive(later, 3).length, 10 + 3, 1);
    // A burst count the clip raises at each loop of the burst: 3, then 6, then 9.
    const counted = system({ EmissionModule: { ...emission, rateOverTime: constant(0) } }, long,
        curves(4, { "EmissionModule.m_Bursts.Array.data[0].countCurve.scalar": t => 3 * Math.ceil(t) }));
    assert.equal(alive(counted, 0.6).length, 3);
    assert.equal(alive(counted, 1.6).length, 3 + 6);
    assert.equal(alive(counted, 2.6).length, 3 + 6 + 9);
    // How many bursts there are, by the frame of each.
    const two = system({ EmissionModule: { ...emission, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [burst, { ...burst, time: 0.75 }] } }, long,
        curves(4, { "EmissionModule.m_BurstCount": t => (t < 1 ? 1 : 2) }));
    assert.equal(alive(two, 0.9).length, 3);
    assert.equal(alive(two, 1.9).length, 3 + 6);
});

test("a system's speed a clip animates is the sum of the speed of each frame: it stands still, and goes on", () => {
    // At 1 for a second, still for a second, then at 2.
    const spec = system({}, { startLifetime: constant(10) }, curves(4, { simulationSpeed: t => (t <= 1 ? 1 : t <= 2 ? 0 : 2) }));
    close(particleSystemTime(spec, 7, 1), 1, 1e-6);
    close(particleSystemTime(spec, 7, 1.5), 1, 1e-6);
    close(particleSystemTime(spec, 7, 2), 1, 1e-6);
    close(particleSystemTime(spec, 7, 2.5), 2, 1e-6);
    // And back: the first time of the system's own time.
    close(particleClipTime(spec, 7, 1), 1, 1e-6);
    close(particleClipTime(spec, 7, 1.5), 2.25, 1e-6);
    // Its particles age and are born at its own time: still, none is born and none ages.
    const still = alive(spec, 1.9);
    assert.deepEqual(still.map(p => p.age), alive(spec, 1.2).map(p => p.age));
    assert.equal(alive(spec, 2.5).length, 2);
    // A delay is in the system's own time.
    const delayed = system({ startDelay: constant(0.5) }, {}, curves(4, { simulationSpeed: () => 0.5 }));
    close(particleSystemTime(delayed, 7, 2), 0.5, 1e-6);
    close(particleClipTime(delayed, 7, 0.5), 2, 1e-6);
    // Before the start, as of a prewarmed system's birth, at the speed of the first frame both ways.
    const prewarmed = system({ prewarm: true }, {}, curves(4, { simulationSpeed: t => (t < 1 ? 2 : 1) }));
    close(particleSystemTime(prewarmed, 7, -0.5), -1, 1e-6);
    close(particleClipTime(prewarmed, 7, -1), -0.5, 1e-6);
    close(particleClipTime(spec, 7, -0.25), -0.25, 1e-6);
});

test("a particle takes its start values and its place on its shape at the frame it is born in, and keeps them", () => {
    const shape = { enabled: true, type: 10, radius: { value: 1 }, arc: { value: 360 }, radiusThickness: 1, m_Scale: { x: 1, y: 1, z: 1 } };
    const spec = system({ ShapeModule: shape }, { startSize: constant(1), startSpeed: constant(0) }, curves(4, {
        "InitialModule.startSize.scalar": t => (t <= 1 ? 1 : 3),
        "InitialModule.startColor.maxColor.g": t => (t <= 1 ? 1 : 0),
        "ShapeModule.radius.value": t => (t <= 1 ? 0 : 5),
    }));
    const record = new Float64Array(MV_PARTICLE_BIRTH);
    const state = particleState();
    const sizes = [], greens = [], reach = [];
    for (const particle of alive(spec, 1.8)) {
        particleBirth(spec, 7, particle, IDENTITY, record);
        particleAt(spec, record, particle.age, { ...IDENTITY, clipTime: 1.8 }, state);
        sizes.push(state.size[0]);
        greens.push(state.color[1]);
        reach.push(Math.hypot(state.position[0], state.position[1]));
    }
    // Born at 1 s, and at 2 s, of the frames before and after.
    assert.deepEqual(sizes, [1]);
    assert.deepEqual(greens, [1]);
    close(reach[0], 0, 1e-9);
    const [later] = alive(spec, 2.5);
    close(later.birth, 2);
    particleBirth(spec, 7, later, IDENTITY, record);
    particleAt(spec, record, later.age, { ...IDENTITY, clipTime: 2.5 }, state);
    assert.equal(state.size[0], 3);
    assert.equal(state.color[1], 0);
    const out = Math.hypot(state.position[0], state.position[1]);
    assert.ok(out > 0 && out <= 5, `${out}`);
    // A start lifetime the clips lengthen lengthens the longest a particle may live.
    const lives = system({}, { startLifetime: between(1, 2) }, curves(2, { "InitialModule.startLifetime.scalar": () => 7 }));
    assert.equal(lives.maxLifetime, 7);
});

test("the modules a clip animates move a particle by the frame of each of its steps, so it is stepped; played is what is sought", () => {
    const velocity = { enabled: true, x: constant(0), y: constant(0), z: constant(0), speedModifier: constant(1), inWorldSpace: false };
    const burst = { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 1, probability: 1 }] };
    // Along x at 2 a second for the first second, then still.
    const spec = system({ VelocityModule: velocity, EmissionModule: burst }, { startLifetime: constant(4) }, curves(4, { "VelocityModule.x.scalar": t => (t <= 1 ? 2 : 0) }));
    assert.ok(spec.stepped);
    const state = particleState();
    const at = time => {
        const [particle] = alive(spec, time);
        const record = new Float64Array(MV_PARTICLE_BIRTH);
        particleBirth(spec, 7, particle, IDENTITY, record);
        particleAt(spec, record, particle.age, { ...IDENTITY, clipTime: time }, state, particlePath(spec));
        return state.position[0];
    };
    close(at(0.5), 1, 0.05);
    close(at(1), 2, 0.05);
    close(at(3), 2, 0.05);
    // Played frame by frame along one path, it is where it is sought to.
    const [particle] = alive(spec, 0);
    const record = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, particle, IDENTITY, record);
    const path = particlePath(spec);
    for (let frame = 0; frame <= 150; frame++) particleAt(spec, record, frame / 50, { ...IDENTITY, clipTime: frame / 50 }, state, path);
    close(state.position[0], at(3), 1e-9);
    // Without the clips the same system works out its particles from their start.
    assert.equal(system({ VelocityModule: velocity, EmissionModule: burst }).stepped, false);
    // A rotation over the lifetime the clips animate is added up step by step.
    const spin = system({ RotationModule: { enabled: true, separateAxes: false, curve: constant(1) }, EmissionModule: burst }, { startLifetime: constant(4) },
        curves(4, { "RotationModule.curve.scalar": t => (t <= 1 ? 1 : 0) }));
    assert.ok(spin.stepped && spin.animation.spin);
    const [spun] = alive(spin, 3);
    particleBirth(spin, 7, spun, IDENTITY, record);
    particleAt(spin, record, spun.age, { ...IDENTITY, clipTime: 3 }, state, particlePath(spin));
    close(state.rotation[2], 1, 0.05);
});

test("the size and colour over a lifetime are those the clips give the frame drawn, and a clip switches the size module", () => {
    const burst = { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 1, probability: 1 }] };
    const spec = system({
        EmissionModule: burst, SizeModule: { enabled: false, separateAxes: false, curve: constant(2) },
        ColorModule: { enabled: true, gradient: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } } },
    }, { startLifetime: constant(4) }, curves(4, {
        "SizeModule.enabled": t => (t <= 1 ? 0 : 1), "SizeModule.curve.scalar": t => (t <= 2 ? 2 : 4), "ColorModule.gradient.maxColor.a": t => 1 - t / 4,
    }));
    const state = particleState();
    const at = time => {
        const [particle] = alive(spec, time);
        const record = new Float64Array(MV_PARTICLE_BIRTH);
        particleBirth(spec, 7, particle, IDENTITY, record);
        particleAt(spec, record, particle.age, { ...IDENTITY, clipTime: time }, state);
        return [state.size[0], state.color[3]];
    };
    assert.equal(at(0.5)[0], 1);
    assert.equal(at(1.5)[0], 2);
    assert.equal(at(3)[0], 4);
    close(at(2)[1], 0.5, 0.01);
});

test("the clips animate nothing of a system as it emits for a parent", () => {
    const spec = system({}, {}, curves(2, { "EmissionModule.rateOverTime.scalar": () => 50 }));
    assert.ok(spec.animation);
    assert.equal(subSystem(spec, MV_SUB_BIRTH).animation, null);
});

test("a system emitting over its parent's distance takes no lifetime the clips give it, whatever was read before", () => {
    const emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(4), m_BurstCount: 0, m_Bursts: [] };
    const spec = system({ EmissionModule: emission }, { startLifetime: constant(0.5) }, curves(4, { "InitialModule.startLifetime.scalar": t => (t < 1 ? 0.5 : 3) }));
    assert.ok(spec.animation);
    const sub = subSystem(spec, MV_SUB_BIRTH);
    const placeAt = (time, out) => out.set([3 * time, 0, 0]);
    const bounds = { ...subEmission(), until: 2 };
    const lifetimes = () => {
        const emitted = distanceEmission();
        const count = particlesByDistance(sub, 9, 1.5, emitted, bounds, placeAt);
        return emitted.all.slice(0, count).map(p => p.lifetime);
    };
    const clean = lifetimes();
    assert.ok(clean.length > 0 && clean.every(lifetime => lifetime === 0.5));
    // The animated system read late in its clip, where its lifetime is 3, leaves nothing behind for the one it emits for a parent.
    particleBirth(spec, 7, { key: 1, birth: 3.5, age: 0, lifetime: 3, loopTime: 0.7, spread: 0 }, IDENTITY, new Float64Array(MV_PARTICLE_BIRTH));
    assert.deepEqual(lifetimes(), clean);
});

test("a system emits over the distance its own node goes, on the grid of frames, played as sought", () => {
    const emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(4), m_BurstCount: 0, m_Bursts: [] };
    const spec = system({ EmissionModule: emission }, { startLifetime: constant(10) });
    assert.ok(spec.rateOverDistance);
    // Still for a second, then along x at 3 a second.
    const placeAt = (time, out) => out.set([Math.max(time - 1, 0) * 3, 0, 0]);
    assert.equal(particlesByOwnDistance(spec, 7, 1, ownDistance(), placeAt), 0);
    const sought = ownDistance();
    const count = particlesByOwnDistance(spec, 7, 2, sought, placeAt);
    close(count, 12, 1);
    // Each born where its node had gone a quarter on, a twelfth of a second apart.
    const births = sought.all.slice(0, count).map(p => p.birth);
    close(births[1] - births[0], 1 / 12, 1e-6);
    assert.ok(births[0] >= 1);
    const played = ownDistance();
    let last = 0;
    for (let frame = 0; frame <= 100; frame++) last = particlesByOwnDistance(spec, 7, frame / 50, played, placeAt);
    assert.equal(last, count);
    assert.deepEqual(played.all.slice(0, last).map(p => p.key), sought.all.slice(0, count).map(p => p.key));
    // Back in time it is worked out anew.
    assert.equal(particlesByOwnDistance(spec, 7, 1.5, played, placeAt), particlesByOwnDistance(spec, 7, 1.5, ownDistance(), placeAt));
    // After its delay alone, and at the rate a clip gives it.
    const delayed = system({ EmissionModule: emission, startDelay: constant(1.5) }, { startLifetime: constant(10) });
    close(particlesByOwnDistance(delayed, 7, 2, ownDistance(), placeAt), 6, 1);
    const animated = system({ EmissionModule: { ...emission, rateOverDistance: constant(0) } }, { startLifetime: constant(10) },
        curves(3, { "EmissionModule.rateOverDistance.scalar": t => (t <= 1.5 ? 0 : 8) }));
    assert.ok(animated.rateOverDistance);
    close(particlesByOwnDistance(animated, 7, 2, ownDistance(), placeAt), 12, 1);
});

test("a seek works out the emission over its node's distance frame by frame from the start, or goes on from a frame that came late", () => {
    const frames = times => times.map(t => Math.round(t * 60));
    assert.deepEqual(frames(ownDistanceSeekTimes(0.05)), [0, 1, 2]);
    assert.deepEqual(ownDistanceSeekTimes(0), []);
    // Long after the start, from as long before as is sought back over.
    assert.equal(frames(ownDistanceSeekTimes(30))[0], (30 - MV_OWN_SEEK_SECONDS) * 60);
    // After a frame that came late, on from it; after one too long before, as from nothing.
    assert.deepEqual(frames(ownDistanceSeekTimes(1, 0.5)).slice(0, 2), [31, 32]);
    assert.equal(frames(ownDistanceSeekTimes(1, 0.5)).at(-1), 59);
    assert.deepEqual(ownDistanceSeekTimes(30, 10), ownDistanceSeekTimes(30));
    assert.deepEqual(ownDistanceSeekTimes(1, 2), ownDistanceSeekTimes(1));
    // Worked out at each, the particles are those played into the moment, born as they were.
    const emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(4), m_BurstCount: 0, m_Bursts: [] };
    const spec = system({ EmissionModule: emission }, { startLifetime: constant(0.7) });
    const placeAt = (time, out) => out.set([Math.sin(time * 3) * 2, time, 0]);
    const played = ownDistance();
    for (let k = 1; k <= 150; k++) particlesByOwnDistance(spec, 7, k / 60, played, placeAt);
    const sought = ownDistance();
    for (const at of ownDistanceSeekTimes(2.5)) particlesByOwnDistance(spec, 7, at, sought, placeAt);
    const count = particlesByOwnDistance(spec, 7, 2.5, sought, placeAt);
    assert.ok(count > 10);
    assert.deepEqual(sought.all.slice(0, count).map(p => [p.key, p.birth]), played.all.slice(0, played.count).map(p => [p.key, p.birth]));
});

test("a clip's curves of a particle system's fields bind to its component; one of a field the player does not know is noted", () => {
    const root = new THREE.Group(), node = new THREE.Group();
    root.add(node);
    const rig = new MvRig("effect", root);
    rig.node("Fx", node);
    const component = mvParticleSystemComponent({ EmissionModule: { rateOverTime: constant(3) } });
    assert.equal(component.values[component.type.index("EmissionModule.rateOverTime.scalar")], 3);
    rig.attach("Fx", component);
    const stats = new MvStats();
    const clip = MvClip.parse(encodeClip({
        constants: [5, 1],
        bindings: [[crc32("Fx"), crc32("EmissionModule.rateOverTime.scalar"), 198, 27, -1, 0], [crc32("Fx"), crc32("UVModule.cycles"), 198, 27, -1, 0]],
    }));
    rig.bind(clip, false, stats);
    const notes = JSON.stringify(stats.all());
    assert.ok(!notes.includes("class 198"), notes);
    assert.ok(notes.includes("ParticleSystem has no field"), notes);
});

test("a system no clip animates is worked out as it was", () => {
    const spec = system({ EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } });
    assert.equal(spec.animation, null);
    const state = particleState();
    const [particle] = alive(spec, 0.5);
    evaluateParticle(spec, 7, particle, IDENTITY, state);
    assert.equal(state.size[0], 1);
    close(particleClipTime(spec, 7, 0.5), 0.5);
});
