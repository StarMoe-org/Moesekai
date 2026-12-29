/**
 * The sub emitters of Unity's particle systems and their collisions with planes
 * (src/lib/mv/core/particles.ts): what the modules hold, a particle that collides with a plane,
 * bounces off it and dies there, played and sought alike, and the particles a sub emitter emits as
 * its parent is born, dies and collides, along its way, and what they take on of it.
 * Run with: node --experimental-strip-types --test tests/mv-sub-emitters.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    distanceEmission, MV_COLLISION, MV_INHERIT_COLOR, MV_INHERIT_ROTATION, MV_INHERIT_SIZE, MV_PARTICLE_BIRTH, MV_PARTICLE_STEP, MV_SUB_BIRTH, MV_SUB_COLLISION,
    MV_SUB_DEATH, particleAt, particleBirth, particleList, particlePath, particlesAlive, particlesByDistance, particleState, readParticleSystem, subEmission, subEmits,
    subParent, subParticleBirth, subSystem,
} from "../src/lib/mv/core/particles.ts";

const close = (actual, expected, tolerance = 1e-6, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} ${actual} is not ${expected}`);
const constant = value => ({ minMaxState: 0, scalar: value, minScalar: value });

/** A particle system as a component document stores it: one particle a second, living a second, by default. */
function system(fields = {}, initial = {}, notes = []) {
    return readParticleSystem({
        lengthInSec: 5, simulationSpeed: 1, looping: true, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1, autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(1), startSpeed: constant(0), startColor: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } },
            startSize: constant(1), startRotation: constant(0), gravityModifier: constant(0), maxNumParticles: 1000, ...initial,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(1), m_BurstCount: 0, m_Bursts: [] },
        ...fields,
    }, what => notes.push(what));
}

const ONCE = { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(1), cycleCount: 1, repeatInterval: 1, probability: 1 }] };
const IDENTITY = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
/** The ground, y = 0, facing up. */
const GROUND = { ...IDENTITY, planes: [0, 1, 0, 0] };
const COLLISION = {
    enabled: true, type: 0, m_Planes: [{ $ref: { node: "Plane" } }], m_Dampen: constant(0), m_Bounce: constant(1), m_EnergyLossOnCollision: constant(0),
    minKillSpeed: 0, maxKillSpeed: 10000, radiusScale: 1,
};

/** One particle shot up at 2 a second from a metre up, pulled down by gravity, of size `size`, with the collision module `collision`. */
const falling = (collision = {}, lifetime = 4, size = 0.2) => system({ EmissionModule: ONCE, ShapeModule: { enabled: false }, CollisionModule: { ...COLLISION, ...collision } }, {
    startLifetime: constant(lifetime), startSpeed: constant(0), gravityModifier: constant(1), startSize: constant(size),
});

/** The single particle of `spec`, its record from its birth and a path, worked out at each of `times` in turn along one path. */
function playThrough(spec, times, frame = GROUND) {
    const list = particleList();
    particlesAlive(spec, 7, 0.0001, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, list.all[0], frame, birth);
    // A metre up.
    birth[1] = 1;
    const path = particlePath(spec);
    return times.map(time => {
        const state = particleState();
        particleAt(spec, birth, time, frame, state, path);
        return { position: [...state.position], velocity: [...state.velocity], color: [...state.color], end: path.end, collisions: path.collisions, path };
    });
}

test("the modules of sub emitters and collision are read; what is not worked out of them is noted", () => {
    const notes = [];
    const spec = system({
        SubModule: {
            enabled: true, subEmitters: [
                { emitter: { $ref: { component: 3 } }, type: 0, properties: -1, emitProbability: 0.5 },
                { emitter: null, type: 2, properties: 0, emitProbability: 1 },
                { emitter: { $ref: { component: 4 } }, type: 2, properties: 3, emitProbability: 1 },
                { emitter: { $ref: { component: 5 } }, type: 3, properties: 0, emitProbability: 1 },
            ],
        },
        CollisionModule: { ...COLLISION, m_Planes: [null, { $ref: { node: "Floor" } }, { $ref: { scene: 1, node: "Elsewhere" } }], radiusScale: 0.5 },
    }, {}, notes);
    assert.deepEqual(spec.subEmitters, [
        { component: 3, type: MV_SUB_BIRTH, inherit: 31, probability: 0.5 },
        { component: 4, type: MV_SUB_DEATH, inherit: 3, probability: 1 },
    ]);
    assert.deepEqual(spec.collision.planes, [null, { node: "Floor", scene: null }, { node: "Elsewhere", scene: 1 }]);
    assert.equal(spec.collision.radiusScale, 0.5);
    assert.equal(spec.stepped, true);
    assert.deepEqual(notes, ["sub emitters on a trigger or by hand"]);
    // With the world, or with no plane, it collides with nothing the player has.
    assert.equal(system({ CollisionModule: { ...COLLISION, type: 1 } }).collision, null);
    assert.equal(system({ CollisionModule: { ...COLLISION, m_Planes: [null] } }).collision, null);
    assert.equal(system({ CollisionModule: { ...COLLISION, m_Planes: [null] } }).stepped, false);
});

test("a particle that falls onto a plane is put back onto it and bounces off it, as high again where nothing is lost", () => {
    const spec = falling();
    const times = Array.from({ length: 240 }, (_, i) => (i + 1) / 60);
    const states = playThrough(spec, times);
    // Never below the plane by more than its radius (half its size) allows.
    for (const state of states) assert.ok(state.position[1] >= 0.1 - 1e-9, `${state.position[1]}`);
    const first = states.findIndex(state => state.collisions > 0);
    // It falls 0.9 m to touch it, in about 0.43 s, and goes up after.
    close(times[first], Math.sqrt(0.9 * 2 / 9.81), 0.03);
    assert.ok(states[first + 1].velocity[1] > 0);
    const highest = Math.max(...states.slice(first + 1, first + 40).map(state => state.position[1]));
    close(highest, 1, 0.05);
    assert.ok(states.at(-1).end >= 4);
    // What it bounces at, and how fast it goes after.
    const { path } = states[first];
    // At the end of the step the frame lies in.
    close(path.collided[0], times[first], MV_PARTICLE_STEP + 1e-9);
    close(path.collided[2], 0.1, 1e-9);
    assert.ok(path.collided[5] > 0);
    assert.equal(MV_COLLISION, 7);
});

test("the bounce and the dampen take the speed off a particle that collides, and the lifetime loss and the speeds it is killed at end its life", () => {
    const at = time => time + 0.6;
    // No bounce: it stays on the plane.
    let [state] = playThrough(falling({ m_Bounce: constant(0) }), [at(0)]);
    close(state.position[1], 0.1, 1e-9);
    close(state.velocity[1], 0, 1e-9);
    // A bounce of a half, dampened by a half: a quarter of the speed it came at.
    const into = playThrough(falling({ m_Bounce: constant(1) }), [0.42, 0.44, 0.46]);
    const half = playThrough(falling({ m_Bounce: constant(0.5), m_Dampen: constant(0.5) }), [0.42, 0.44, 0.46]);
    const k = into.findIndex(s => s.collisions > 0);
    close(half[k].path.collided[5], into[k].path.collided[5] / 4, 1e-9);
    // All of its lifetime lost: it dies where it collides, and stays there, looking as it did as it died.
    const killed = playThrough(falling({ m_EnergyLossOnCollision: constant(1) }), [0.4, 0.5, 1, 3]);
    assert.ok(killed[1].end <= 0.5 && killed[1].end > 0.4);
    assert.deepEqual(killed[2].position, killed[1].position);
    assert.deepEqual(killed[3].position, killed[1].position);
    close(killed[3].position[1], 0.1, 1e-9);
    // A quarter of it lost each time: a life of 1.2 seconds ends at 0.9, after one collision, before the next.
    const shortened = playThrough(falling({ m_EnergyLossOnCollision: constant(0.25) }, 1.2), [0.85, 1]);
    assert.equal(shortened[0].end, Infinity);
    assert.equal(shortened[1].collisions, 1);
    close(shortened[1].end, 0.9, MV_PARTICLE_STEP + 1e-9);
    // Slower than it is killed at after: dead at the first collision.
    [state] = playThrough(falling({ minKillSpeed: 10000 }), [1]);
    assert.ok(state.end < 0.5);
    [state] = playThrough(falling({ maxKillSpeed: 0 }), [1]);
    assert.ok(state.end < 0.5);
});

test("a colliding particle played frame by frame is where one sought to the time is, collisions, death and all", () => {
    const spec = falling({ m_Bounce: constant(0.7), m_Dampen: constant(0.1), m_EnergyLossOnCollision: constant(0.3) }, 3);
    const times = [];
    for (let t = 0, i = 0; t < 4; i++) times.push(t += [1 / 60, 1 / 30, 1 / 144, 0.05, 1 / 75][i % 5]);
    const played = playThrough(spec, times);
    assert.ok(played.at(-1).collisions >= 2 && played.at(-1).end < 3);
    for (const at of [10, 40, 90, times.length - 1]) {
        const [sought] = playThrough(spec, [times[at]]);
        assert.deepEqual(sought.position, played[at].position);
        assert.deepEqual(sought.velocity, played[at].velocity);
        assert.equal(sought.end, played[at].end);
        assert.equal(sought.collisions, played[at].collisions);
    }
});

test("a plane turned and moved keeps the particles on the side its up is on", () => {
    // A wall at x = 1 facing -x; the particle goes along +x at 3 a second.
    const spec = system({ EmissionModule: ONCE, ShapeModule: { enabled: false }, CollisionModule: COLLISION }, { startLifetime: constant(2), startSpeed: constant(3), startSize: constant(0) });
    const frame = { rotation: [0, 0, -1, 0, 1, 0, 1, 0, 0], matrix: IDENTITY.matrix, planes: [-1, 0, 0, -1] };
    const list = particleList();
    particlesAlive(spec, 7, 0.0001, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, list.all[0], IDENTITY, birth);
    const path = particlePath(spec);
    const state = particleState();
    // Without a shape it goes along +z; the frame's turn has nothing to do with that, so it is sent along +x by hand.
    birth[3] = 1;
    birth[5] = 0;
    particleAt(spec, birth, 1, frame, state, path);
    assert.ok(state.position[0] <= 1 + 1e-9 && state.velocity[0] < 0, `${state.position[0]} ${state.velocity[0]}`);
});

test("a sub emitter emits over its parent's life, no longer, and its particles may live as long as is left of it", () => {
    const sub = subSystem(system({ EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } }, { startLifetime: constant(1) }), MV_SUB_BIRTH);
    const bounds = subEmission();
    bounds.until = 0.5;
    const list = particleList();
    const count = particlesAlive(sub, 3, 0.8, list, 0, bounds);
    assert.ok(count >= 4 && count <= 5, `${count}`);
    assert.ok(list.all.slice(0, count).every(particle => particle.birth <= 0.5));
    // Of a parent of 2 seconds, it lives its own lifetime times the part of its parent's life left as it is born.
    bounds.inheritLifetime = true;
    bounds.lifetime = 2;
    bounds.age = 0.5;
    const inherited = particleList();
    particlesAlive(sub, 3, 0.45, inherited, 0, bounds);
    assert.ok(inherited.count > 0);
    for (const particle of inherited.all.slice(0, inherited.count)) close(particle.lifetime, (2 - 0.5 - particle.birth) / 2, 1e-9);
    // One of a death bursts alone, without its rate.
    const death = subSystem(system({ EmissionModule: { ...ONCE, rateOverTime: constant(10) } }), MV_SUB_DEATH);
    assert.equal(death.rate, null);
    assert.equal(particlesAlive(death, 3, 0.5, particleList(), 0, { ...subEmission(), until: death.duration }), 1);
    assert.equal(subSystem(system({ prewarm: true, startDelay: constant(2) }), MV_SUB_COLLISION).prewarm, false);
});

test("a parent that lives long gives its sub emitter's particles no longer lives than their own, played and sought alike", () => {
    const sub = subSystem(system({ EmissionModule: { enabled: true, rateOverTime: constant(10), m_BurstCount: 0, m_Bursts: [] } }, { startLifetime: constant(1) }), MV_SUB_BIRTH);
    const bounds = { ...subEmission(), until: 5, lifetime: 5, inheritLifetime: true };
    const played = particleList();
    for (let frame = 1; frame <= 180; frame++) particlesAlive(sub, 3, frame / 60, played, 0, bounds);
    const sought = particleList();
    const count = particlesAlive(sub, 3, 3, sought, 0, bounds);
    assert.equal(count, played.count);
    assert.deepEqual(sought.all.slice(0, count).map(particle => particle.key), played.all.slice(0, count).map(particle => particle.key));
    for (const particle of sought.all.slice(0, count)) assert.ok(particle.lifetime <= 1 + 1e-9);
});

test("a sub emitter's particle starts about where its parent was, and takes on its colour, size and turn as it says", () => {
    const sub = system({ EmissionModule: ONCE, ShapeModule: { enabled: false } }, { startSize: constant(2), startColor: { minMaxState: 0, maxColor: { r: 1, g: 0.5, b: 1, a: 1 } }, startRotation: constant(0.25) });
    const [particle] = (() => { const list = particleList(); particlesAlive(sub, 3, 0.0001, list); return list.all; })();
    const parent = subParent();
    parent.place.set([1, 2, 3]);
    parent.color.set([0.5, 1, 1, 0.5]);
    parent.size.set([3, 3, 3]);
    parent.rotation.set([0, 0, 1]);
    const out = new Float64Array(MV_PARTICLE_BIRTH);
    // The system moved to (10, 0, 0) and twice as big: its own space has the parent at (-4.5, 1, 1.5).
    const frame = { rotation: IDENTITY.rotation, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 10, 0, 0, 1] };
    subParticleBirth(sub, 3, particle, frame, parent, MV_INHERIT_COLOR | MV_INHERIT_SIZE | MV_INHERIT_ROTATION, out);
    assert.deepEqual([...out.slice(0, 3)], [-4.5, 1, 1.5]);
    const record = particleState();
    particleAt(sub, out, 0, frame, record);
    assert.deepEqual([...record.color], [0.5, 0.5, 1, 0.5]);
    assert.deepEqual([...record.size], [6, 6, 6]);
    close(record.rotation[2], 1.25, 1e-12);
    // In the world's space, where the parent was; taking on nothing, its own.
    const world = system({ EmissionModule: ONCE, ShapeModule: { enabled: false }, moveWithTransform: 1 }, { startSize: constant(2) });
    subParticleBirth(world, 3, particle, frame, parent, 0, out);
    assert.deepEqual([...out.slice(0, 3)], [1, 2, 3]);
    particleAt(world, out, 0, frame, record);
    assert.deepEqual([...record.size], [2, 2, 2]);
});

test("a sub emitter emits at its parents' events as often as its probability says, the same each time", () => {
    let emits = 0;
    for (let parent = 0; parent < 2000; parent++) if (subEmits(5, parent, 0, -1, 0.3)) emits++;
    assert.ok(emits > 500 && emits < 700, `${emits}`);
    assert.equal(subEmits(5, 17, 0, -1, 0.3), subEmits(5, 17, 0, -1, 0.3));
    assert.equal(subEmits(5, 17, 0, -1, 1), true);
});

test("a rate over distance emits along the way its parent goes, as many as the distance says, played as sought", () => {
    const sub = subSystem(system({ EmissionModule: { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(4), m_BurstCount: 0, m_Bursts: [] } }, { startLifetime: constant(0.5) }), MV_SUB_BIRTH);
    assert.ok(sub.rateOverDistance);
    // A parent going along x at 3 a second, for 2 seconds.
    const placeAt = (time, out) => out.set([3 * time, 0, 0]);
    const bounds = { ...subEmission(), until: 2 };
    const sought = distanceEmission();
    const count = particlesByDistance(sub, 9, 1.5, sought, bounds, placeAt);
    // 4 a unit over 3 units a second: 12 a second, those of the last half second alive.
    assert.ok(Math.abs(count - 6) <= 1, `${count}`);
    const played = distanceEmission();
    const times = [];
    for (let t = 0, i = 0; t < 1.5; i++) times.push(t = Math.min(t + [1 / 60, 1 / 30, 0.05][i % 3], 1.5));
    let last = 0;
    for (const time of times) last = particlesByDistance(sub, 9, time, played, bounds, placeAt);
    assert.equal(last, count);
    assert.deepEqual(played.all.slice(0, last).map(p => [p.key, p.birth, p.lifetime]), sought.all.slice(0, count).map(p => [p.key, p.birth, p.lifetime]));
    // None after the parent's emission ends; back in time, worked out anew.
    const after = distanceEmission();
    particlesByDistance(sub, 9, 3, after, bounds, placeAt);
    assert.ok(after.all.slice(0, after.count).every(p => p.birth <= 2));
    assert.equal(particlesByDistance(sub, 9, 1.5, played, bounds, placeAt), count);
    assert.equal(particlesByDistance(sub, 9, 0.25, played, bounds, placeAt), particlesByDistance(sub, 9, 0.25, distanceEmission(), bounds, placeAt));
    void MV_PARTICLE_STEP;
});
