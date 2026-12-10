/**
 * Trails (src/lib/mv/core/trail.ts, and the trails module of src/lib/mv/core/particles.ts): the
 * places a particle's trail is made of, played and sought, the ribbons that join particles, how a
 * texture lies along a trail, the band drawn along it, where a node's trail renderer has been,
 * and its band for each camera.
 * Run with: node --experimental-strip-types --test tests/mv-trail.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    MV_PARTICLE_BIRTH, particleAt, particleBirth, particleHasTrail, particleList, particlePath, particleRibbons, particlesAlive, particleState, particleTrail,
    MV_TRAIL_SAMPLES, particleTrailCache, particleTrailRoom, readParticleSystem,
} from "../src/lib/mv/core/particles.ts";
import {
    MV_TRAIL_COLOR, MV_TRAIL_DISTRIBUTE, MV_TRAIL_POINT, MV_TRAIL_REPEAT, MV_TRAIL_STRETCH, MV_TRAIL_TILE, MV_TRAIL_TRANSFORM_Z, MV_TRAIL_U, MV_TRAIL_VIEW, MV_TRAIL_WIDTH, MvTrailHistory,
    trailAlong, trailMesh, trailSeekTimes, trailStrip, trailStripRounded,
} from "../src/lib/mv/core/trail.ts";

const close = (actual, expected, tolerance = 1e-6, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} ${actual} is not ${expected}`);
const curve = (...keys) => ({ m_Curve: keys.map(([time, value, slope = 0]) => ({ time, value, inSlope: slope, outSlope: slope, weightedMode: 0 })), m_PreInfinity: 2, m_PostInfinity: 2 });
const constant = value => ({ minMaxState: 0, scalar: value, minScalar: value });
const white = { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 1 } };
const IDENTITY = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
const LIMIT = { enabled: true, magnitude: constant(100), dampen: 1, drag: constant(0), separateAxis: false, x: constant(1), y: constant(1), z: constant(1) };

/** A system that emits one particle at 0, living `lifetime` seconds, moving along +z at `speed`, with `fields`. */
function single(fields = {}, { lifetime = 4, speed = 1, count = 1, initial = {} } = {}) {
    return readParticleSystem({
        lengthInSec: 5, simulationSpeed: 1, looping: false, prewarm: false, startDelay: constant(0), moveWithTransform: 0, scalingMode: 1, autoRandomSeed: true,
        InitialModule: {
            enabled: true, startLifetime: constant(lifetime), startSpeed: constant(speed), startColor: white, startSize: constant(1), startRotation: constant(0),
            gravityModifier: constant(0), maxNumParticles: 1000, ...initial,
        },
        EmissionModule: { enabled: true, rateOverTime: constant(0), m_BurstCount: 1, m_Bursts: [{ time: 0, countCurve: constant(count), cycleCount: 1, repeatInterval: 1, probability: 1 }] },
        ...fields,
    }, () => {});
}

/** The trails module as a component document stores it, of the fields given. */
const TRAIL = (fields = {}) => ({
    enabled: true, mode: 0, ratio: 1, lifetime: constant(0.5), minVertexDistance: 0, textureMode: 0, textureScale: { x: 1, y: 1 }, ribbonCount: 1, worldSpace: false,
    dieWithParticles: true, sizeAffectsWidth: true, sizeAffectsLifetime: false, inheritParticleColor: true, colorOverLifetime: white, widthOverTrail: constant(1),
    colorOverTrail: white, ...fields,
});

/** The trail of the first particle of `spec` at `age`, along `path` where it is given: its places as arrays. */
function trailOf(spec, age, { path = null, birth = null, cache = null, frame = IDENTITY } = {}) {
    if (!birth) {
        const list = particleList();
        particlesAlive(spec, 7, 0.001, list);
        birth = new Float64Array(MV_PARTICLE_BIRTH);
        particleBirth(spec, 7, list.all[0], IDENTITY, birth);
    }
    const state = particleState();
    particleAt(spec, birth, Math.min(age, birth[7]), frame, state, path);
    const out = new Float64Array(particleTrailRoom(spec) * MV_TRAIL_POINT);
    const count = particleTrail(spec, birth, age, frame, path, state, Math.abs(state.size[0]), out, 0, cache);
    // It writes no more places than it promises room for.
    assert.ok(count <= particleTrailRoom(spec));
    return Array.from({ length: count }, (_, i) => [...out.subarray(i * MV_TRAIL_POINT, (i + 1) * MV_TRAIL_POINT)]);
}

test("a particle's trail runs from it back to where it was as long ago as the trail lasts, its texture stretched along it", () => {
    // Half of a life of 4 seconds: 2 seconds back.
    const spec = single({ TrailModule: TRAIL({ widthOverTrail: { minMaxState: 1, scalar: 1, maxCurve: curve([0, 1, -1], [1, 0, -1]) } }) });
    const places = trailOf(spec, 3);
    close(places[0][2], 3, 1e-9);
    close(places.at(-1)[2], 1, 1e-9);
    for (let i = 1; i < places.length; i++) assert.ok(places[i][2] < places[i - 1][2]);
    // On a grid from the particle's birth: a sixtieth of a second apart, or for a long trail a part of it (`MV_TRAIL_SAMPLES`).
    close(places[1][2], 3 - 2 / MV_TRAIL_SAMPLES, 1e-9);
    close(trailOf(single({ TrailModule: TRAIL({ lifetime: constant(0.1) }) }), 3)[1][2], 3 - 1 / 60, 1e-9);
    close(places[0][MV_TRAIL_U], 0, 1e-12);
    close(places.at(-1)[MV_TRAIL_U], 1, 1e-12);
    // As wide as the curve along it says, times the particle's size.
    close(places[0][MV_TRAIL_WIDTH], 1, 1e-9);
    close(places.at(-1)[MV_TRAIL_WIDTH], 0, 1e-9);
    // Young, it reaches back to where it was born.
    close(trailOf(spec, 0.5).at(-1)[2], 0, 1e-9);
});

test("the places of a trail kept from frame to frame are those worked out anew, played on, back and past what is kept", () => {
    const spec = single({
        TrailModule: TRAIL({ lifetime: { minMaxState: 1, scalar: 0.5, maxCurve: curve([0, 0.2, 0.8], [1, 1, 0.8]) } }),
        VelocityModule: { enabled: true, x: { minMaxState: 1, scalar: 2, maxCurve: curve([0, 0, 3], [1, 1, -1]) }, y: constant(0.5), z: constant(0), speedModifier: constant(1) },
    }, { lifetime: 6 });
    const list = particleList();
    particlesAlive(spec, 7, 0.001, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, list.all[0], IDENTITY, birth);
    const cache = particleTrailCache();
    for (const age of [0.2, 0.21, 0.5, 1.7, 1.71, 3, 5.9, 2, 2.03, 5.99]) {
        assert.deepEqual(trailOf(spec, age, { birth, cache }), trailOf(spec, age, { birth }), `at ${age}`);
    }
    assert.ok(cache.high > 0);
    assert.deepEqual(trailOf(spec, 0.4, { birth, cache }), trailOf(spec, 0.4, { birth }));
});

test("a trail the particle's size makes longer is sought on a grid as much coarser, within the room promised", () => {
    const spec = single({ TrailModule: TRAIL({ lifetime: constant(0.1), sizeAffectsLifetime: true, minVertexDistance: 0 }) },
        { lifetime: 10, speed: 20, initial: { startSize: constant(5) } });
    const places = trailOf(spec, 6);
    // Five seconds back, from the particle at 6 seconds' going.
    close(places[0][2], 120, 1e-9);
    close(places.at(-1)[2], 20, 1e-9);
    assert.ok(places.length <= particleTrailRoom(spec));
    for (const place of places) for (const value of place) assert.ok(Number.isFinite(value));
    // Five times the grid of one its size does not lengthen.
    close(places[1][2] - places[2][2], 20 * 5 * 0.1 * 10 / MV_TRAIL_SAMPLES, 1e-9);
});

test("the places of a trail kept for a particle whose way turns with its system are worked out anew as the system turns", () => {
    const spec = single({ TrailModule: TRAIL({ lifetime: constant(0.5) }) }, { lifetime: 4, initial: { gravityModifier: constant(1) } });
    const list = particleList();
    particlesAlive(spec, 7, 0.001, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, list.all[0], IDENTITY, birth);
    const cache = particleTrailCache();
    const turned = angle => {
        const c = Math.cos(angle), s = Math.sin(angle);
        return { rotation: [c, s, 0, -s, c, 0, 0, 0, 1], matrix: [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
    };
    for (let k = 1; k <= 120; k++) {
        const frame = turned(0.02 * k);
        if (k % 20 === 0 || k === 120) assert.deepEqual(trailOf(spec, k / 60, { birth, cache, frame }), trailOf(spec, k / 60, { birth, frame }), `frame ${k}`);
        else trailOf(spec, k / 60, { birth, cache, frame });
    }
    // Standing still, the system's grid is kept.
    const still = turned(1);
    trailOf(spec, 2.5, { birth, cache, frame: still });
    const high = cache.high;
    assert.deepEqual(trailOf(spec, 2.51, { birth, cache, frame: still }), trailOf(spec, 2.51, { birth, frame: still }));
    assert.ok(high > 0 && cache.low <= high);
});

test("a trail keeps a place where the particle has gone the least distance on from the last, the oldest and the particle always", () => {
    const spec = single({ TrailModule: TRAIL({ minVertexDistance: 0.25 }) });
    const places = trailOf(spec, 3);
    close(places[0][2], 3, 1e-9);
    close(places.at(-1)[2], 1, 1e-9);
    for (let i = 1; i < places.length - 1; i++) assert.ok(places[i][2] - places[i + 1][2] >= 0.25 - 1e-9);
    assert.ok(places.length <= 2 / 0.25 + 2);
});

test("a trail's colour is its colour over the trail times its colour over the particle's life and the particle's own", () => {
    const gradient = { minMaxState: 1, maxGradient: { m_Mode: 0, m_NumColorKeys: 2, m_NumAlphaKeys: 2, key0: { r: 1, g: 0, b: 0, a: 1 }, key1: { r: 0, g: 0, b: 1, a: 0 }, ctime0: 0, ctime1: 65535, atime0: 0, atime1: 65535 } };
    const spec = single({ TrailModule: TRAIL({ colorOverTrail: gradient, colorOverLifetime: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 1, a: 0.5 } } }) },
        { initial: { startColor: { minMaxState: 0, maxColor: { r: 1, g: 1, b: 0.5, a: 1 } } } });
    const places = trailOf(spec, 3);
    assert.deepEqual(places[0].slice(MV_TRAIL_COLOR, MV_TRAIL_COLOR + 4), [1, 0, 0, 0.5]);
    const tail = places.at(-1).slice(MV_TRAIL_COLOR, MV_TRAIL_COLOR + 4).map(v => Math.round(v * 1e9) / 1e9);
    assert.deepEqual(tail, [0, 0, 0.5, 0]);
});

test("the trail of a stepped particle is the same played to an age and sought to it", () => {
    const spec = single({ TrailModule: TRAIL(), ClampVelocityModule: LIMIT, NoiseModule: { enabled: true, strength: constant(2), frequency: 1, damping: false, octaves: 1, quality: 2, scrollSpeed: constant(0), positionAmount: constant(1), rotationAmount: constant(0), sizeAmount: constant(0) } });
    assert.ok(spec.stepped && spec.historyLength > 0);
    const list = particleList();
    particlesAlive(spec, 7, 0.001, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    particleBirth(spec, 7, list.all[0], IDENTITY, birth);
    const played = particlePath(spec);
    for (const age of [0.01, 0.3, 0.31, 0.9, 1.45, 2.2]) trailOf(spec, age, { path: played, birth });
    const playedTrail = trailOf(spec, 2.75, { path: played, birth });
    const soughtTrail = trailOf(spec, 2.75, { path: particlePath(spec), birth });
    assert.ok(playedTrail.length > 10);
    assert.deepEqual(playedTrail, soughtTrail);
    // The trail of a stepped particle with nothing but its start to move it lies where the one worked out does.
    const plain = single({ TrailModule: TRAIL(), ClampVelocityModule: LIMIT });
    const stepped = trailOf(plain, 2.5, { path: particlePath(plain) });
    close(stepped[0][2], 2.5, 1e-6);
    close(stepped.at(-1)[2], 0.5, 1e-6);
});

test("a trail that does not die with its particle stays in the list after, shortening from its end", () => {
    const spec = single({ TrailModule: TRAIL({ dieWithParticles: false }) }, { lifetime: 2 });
    // A quarter of a life of 2 seconds lasts half a second.
    assert.equal(spec.linger, 1);
    const list = particleList();
    assert.equal(particlesAlive(spec, 7, 2.2, list), 1);
    assert.ok(list.all[0].age >= list.all[0].lifetime);
    const places = trailOf(spec, 2.25);
    close(places[0][2], 2, 1e-9);
    close(places.at(-1)[2], 1.25, 1e-9);
    assert.equal(trailOf(spec, 3).length, 0);
    assert.equal(particlesAlive(spec, 7, 3.1, particleList()), 0);
    // One that dies with its particle goes with it.
    assert.equal(particlesAlive(single({ TrailModule: TRAIL() }, { lifetime: 2 }), 7, 2.2, particleList()), 0);
});

test("the ratio picks the particles that leave a trail", () => {
    const spec = single({ TrailModule: TRAIL({ ratio: 0.25 }) }, { count: 400 });
    const list = particleList();
    const count = particlesAlive(spec, 7, 0.5, list);
    const birth = new Float64Array(MV_PARTICLE_BIRTH);
    let trailed = 0;
    for (let i = 0; i < count; i++) {
        particleBirth(spec, 7, list.all[i], IDENTITY, birth);
        if (particleHasTrail(birth)) trailed++;
    }
    assert.ok(trailed > 60 && trailed < 140, `${trailed}`);
    // A ratio of none leaves no trails.
    assert.equal(single({ TrailModule: TRAIL({ ratio: 0 }) }).trail, null);
});

test("ribbons join the particles one to the next, the youngest first, in as many ribbons as the module says", () => {
    const spec = single({ TrailModule: TRAIL({ mode: 1, ribbonCount: 2 }) });
    const places = new Float64Array(5 * MV_TRAIL_POINT);
    for (let i = 0; i < 5; i++) {
        places[i * MV_TRAIL_POINT] = i;
        places[i * MV_TRAIL_POINT + MV_TRAIL_WIDTH] = 0.5;
        places.fill(1, i * MV_TRAIL_POINT + MV_TRAIL_COLOR, i * MV_TRAIL_POINT + MV_TRAIL_COLOR + 4);
    }
    const data = new Float64Array(5 * MV_TRAIL_POINT), ribbons = [];
    assert.equal(particleRibbons(spec.trail, places, 5, new Float64Array(5), new Float64Array(5), data, 0, ribbons), 5);
    assert.deepEqual(ribbons, [0, 3, 3, 2]);
    assert.deepEqual([0, 1, 2].map(i => data[i * MV_TRAIL_POINT]), [4, 2, 0]);
    assert.deepEqual([3, 4].map(i => data[i * MV_TRAIL_POINT]), [3, 1]);
    close(data[MV_TRAIL_WIDTH], 0.5, 1e-12);
});

test("ribbons that hang from the system's node start at its place, before the youngest, and one particle is enough", () => {
    const spec = single({ TrailModule: TRAIL({ mode: 1, ribbonCount: 2, attachRibbonsToTransform: true }) });
    assert.equal(spec.trail.attachToTransform, true);
    const places = new Float64Array(3 * MV_TRAIL_POINT);
    for (let i = 0; i < 3; i++) {
        places[i * MV_TRAIL_POINT] = i + 1;
        places[i * MV_TRAIL_POINT + MV_TRAIL_WIDTH] = 0.5;
        places.fill(1, i * MV_TRAIL_POINT + MV_TRAIL_COLOR, i * MV_TRAIL_POINT + MV_TRAIL_COLOR + 4);
    }
    const data = new Float64Array(5 * MV_TRAIL_POINT), ribbons = [];
    assert.equal(particleRibbons(spec.trail, places, 3, new Float64Array(3), new Float64Array(3), data, 0, ribbons, [0, 7, 0]), 5);
    // The first ribbon of the particles 2 and 0, the second of 1 alone: each from the node.
    assert.deepEqual(ribbons, [0, 3, 3, 2]);
    assert.deepEqual([0, 1, 2, 3, 4].map(i => [data[i * MV_TRAIL_POINT], data[i * MV_TRAIL_POINT + 1]]), [[0, 7], [3, 0], [1, 0], [0, 7], [2, 0]]);
    close(data[MV_TRAIL_WIDTH], 0.5, 1e-12);
    // Without the node's place, as ribbons that do not hang from it.
    assert.equal(particleRibbons(spec.trail, places, 3, new Float64Array(3), new Float64Array(3), data, 0, ribbons), 2);
    assert.deepEqual(ribbons, [0, 2]);
});

test("a texture is stretched along a trail, tiled by its length, spread over its places or repeated at each", () => {
    const data = new Float64Array(3 * MV_TRAIL_POINT), along = new Float64Array(3);
    data[MV_TRAIL_POINT] = 1;
    data[2 * MV_TRAIL_POINT] = 4;
    const us = (mode, scale = 1) => {
        trailAlong(data, 0, 3, mode, scale, along);
        return [0, 1, 2].map(i => data[i * MV_TRAIL_POINT + MV_TRAIL_U]);
    };
    assert.deepEqual(us(MV_TRAIL_STRETCH), [0, 0.25, 1]);
    assert.deepEqual([...along], [0, 0.25, 1]);
    assert.deepEqual(us(MV_TRAIL_TILE, 0.5), [0, 0.5, 2]);
    assert.deepEqual(us(MV_TRAIL_DISTRIBUTE), [0, 0.5, 1]);
    assert.deepEqual(us(MV_TRAIL_REPEAT), [0, 1, 2]);
});

test("a trail's band is as wide as its places say, across the way it goes and the way it is seen, facing the camera", () => {
    const data = new Float64Array(3 * MV_TRAIL_POINT);
    for (let i = 0; i < 3; i++) {
        data[i * MV_TRAIL_POINT] = i;
        data[i * MV_TRAIL_POINT + MV_TRAIL_WIDTH] = 2 - i * 0.5;
    }
    const mesh = trailMesh(2, 2), seen = [];
    // The camera on -z looking along +z, as Unity's looks.
    trailStrip(data, 0, 3, MV_TRAIL_VIEW, [0, 0, -10], 1, mesh, (x, y, z) => seen.push([x, y, z]));
    assert.equal(mesh.vertices, 6);
    assert.equal(mesh.indexCount, 12);
    assert.equal(seen.length, 6);
    for (let i = 0; i < 3; i++) {
        close(Math.abs(mesh.positions[i * 6 + 1] - mesh.positions[i * 6 + 4]), 2 - i * 0.5, 1e-6);
        close(mesh.positions[i * 6 + 2], 0, 1e-9);
    }
    // Every triangle winds as a particle's square does, seen from the camera: (b - a) × (c - b) along the way it looks.
    const p = i => [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
    for (let t = 0; t < mesh.indexCount; t += 3) {
        const [a, b, c] = [0, 1, 2].map(k => p(mesh.indices[t + k]));
        const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
        assert.ok(e1[0] * e2[1] - e1[1] * e2[0] > 0);
    }
    // Two places at least.
    const none = trailMesh(0, 0);
    trailStrip(data, 0, 1, MV_TRAIL_VIEW, [0, 0, -10], 1, none, () => {});
    assert.equal(none.vertices, 0);
});

test("a trail renderer's rounded corners fill the outer side of a turn on an arc, and its caps are half discs beyond the ends", () => {
    // Along +x, then turning a right angle to +y at x = 2: half a width of 0.5, facing along z.
    const places = [[0, 0], [2, 0], [2, 2]];
    const data = new Float64Array(3 * MV_TRAIL_POINT);
    places.forEach(([x, y], i) => {
        data[i * MV_TRAIL_POINT] = x;
        data[i * MV_TRAIL_POINT + 1] = y;
        data[i * MV_TRAIL_POINT + MV_TRAIL_WIDTH] = 1;
        data[i * MV_TRAIL_POINT + MV_TRAIL_COLOR + 3] = 1;
    });
    const p = (mesh, i) => [mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2]];
    const windsAsTheBand = mesh => {
        for (let t = 0; t < mesh.indexCount; t += 3) {
            const [a, b, c] = [0, 1, 2].map(k => p(mesh, mesh.indices[t + k]));
            const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
            assert.ok(e1[0] * e2[1] - e1[1] * e2[0] >= -1e-12, `triangle ${t / 3}`);
        }
    };
    // Nothing rounded: the band of trailStrip, vertex for vertex.
    const plain = trailMesh(0, 0), same = trailMesh(0, 0);
    trailStrip(data, 0, 3, MV_TRAIL_TRANSFORM_Z, [0, 0, 1], 1, plain, () => {});
    trailStripRounded(data, 0, 3, MV_TRAIL_TRANSFORM_Z, [0, 0, 1], 1, 0, 0, same, () => {});
    assert.equal(same.vertices, plain.vertices);
    assert.deepEqual([...same.positions.subarray(0, same.vertices * 3)], [...plain.positions.subarray(0, plain.vertices * 3)]);
    assert.deepEqual([...same.indices.subarray(0, same.indexCount)], [...plain.indices.subarray(0, plain.indexCount)]);

    const corner = trailMesh(0, 0);
    trailStripRounded(data, 0, 3, MV_TRAIL_TRANSFORM_Z, [0, 0, 1], 1, 4, 0, corner, () => {});
    // Two at each end, at the turn one inside and six on the arc; the band's four triangles and the corner's five.
    assert.equal(corner.vertices, 2 + 7 + 2);
    assert.equal(corner.indexCount, (4 + 5) * 3);
    // The arc lies half the width from the turn, on its outer side (+x, -y), from across the piece before to across the one after.
    for (let v = 3; v < 9; v++) {
        const [x, y] = p(corner, v);
        close(Math.hypot(x - 2, y), 0.5, 1e-6);
        assert.ok(x >= 2 - 1e-6 && y <= 1e-6);
    }
    close(p(corner, 3)[0], 2, 1e-6);
    close(p(corner, 3)[1], -0.5, 1e-6);
    close(p(corner, 8)[0], 2.5, 1e-6);
    close(p(corner, 8)[1], 0, 1e-6);
    windsAsTheBand(corner);

    const capped = trailMesh(0, 0);
    trailStripRounded(data, 0, 3, MV_TRAIL_TRANSFORM_Z, [0, 0, 1], 1, 0, 3, capped, () => {});
    // At each end the middle and three on the half disc.
    assert.equal(capped.vertices, 6 + 2 * 4);
    assert.equal(capped.indexCount, (4 + 2 * 4) * 3);
    let behind = 0, beyond = 0;
    for (let v = 0; v < capped.vertices; v++) {
        const [x, y] = p(capped, v);
        if (x < -1e-6) {
            behind++;
            close(Math.hypot(x, y), 0.5, 1e-6);
        }
        if (y > 2 + 1e-6) {
            beyond++;
            close(Math.hypot(x - 2, y - 2), 0.5, 1e-6);
        }
    }
    assert.equal(behind, 3);
    assert.equal(beyond, 3);
    windsAsTheBand(capped);
});

test("a trail renderer keeps where its node has been, drops what is older than it lasts, and ends between two places", () => {
    const history = new MvTrailHistory(1, 0.05);
    for (let k = 0; k <= 30; k++) history.record(k / 10, k / 10, 0, 0);
    // Moving 0.1 a tenth of a second, farther than the least distance: a place each.
    const data = new Float64Array(64 * MV_TRAIL_POINT), ages = new Float64Array(64);
    const n = history.points(3, 3, 0, 0, data, 0, ages);
    close(data[0], 3, 1e-12);
    close(data[(n - 1) * MV_TRAIL_POINT], 2, 1e-9);
    assert.equal(n, 11);
    // Not far enough on from the last place: only the head moves.
    history.record(3.05, 3.05, 0, 0);
    assert.equal(history.count <= 12, true);
    const m = history.points(3.05, 3.05, 0, 0, data, 0, ages);
    close(data[0], 3.05, 1e-12);
    close(data[(m - 1) * MV_TRAIL_POINT], 2.05, 1e-9);
    // Stale after a jump, or time going back.
    assert.equal(history.stale(3.1), false);
    assert.equal(history.stale(3.5), true);
    assert.equal(history.stale(2), true);
});

test("a trail sought to is made from the times before on a grid, and goes on as one played does", () => {
    const times = trailSeekTimes(5, 1);
    close(times[0], 4, 1e-12);
    assert.ok(times.at(-1) < 5);
    for (let i = 1; i < times.length; i++) close(times[i] - times[i - 1], 1 / 60, 1e-9);
    // Not before the thing started; a long trail on a coarser grid.
    assert.deepEqual(trailSeekTimes(0.05, 1), [0, 1 / 60, 2 / 60]);
    assert.equal(trailSeekTimes(0, 1).length, 0);
    assert.ok(trailSeekTimes(20, 10).length <= 61);
    for (const at of trailSeekTimes(20, 10)) close(at * 6, Math.round(at * 6), 1e-9);
    // Each time a whole number of sixtieths, alike for trails of every length, so that those of a short trail are among a longer one's frames.
    assert.ok(trailSeekTimes(20, 1.5).length <= 61);
    const frames = new Set(trailSeekTimes(20, 5).slice(1));
    for (const at of trailSeekTimes(20, 2.5).slice(1)) assert.ok(frames.has(at) || Math.round(at * 60) % 5 !== 0);
    for (const at of trailSeekTimes(20, 1).slice(1)) close(at * 60, Math.round(at * 60), 1e-9);
    // However long the trail, the last time sought back over is near enough not to leave it stale.
    for (const seconds of [4, 15, 16, 20, 60]) for (const time of [30.3, 61.01, 90]) {
        const history = new MvTrailHistory(seconds, 0.001);
        for (const at of trailSeekTimes(time, seconds)) history.record(at, at, 0, 0);
        assert.equal(history.stale(time), false, `${seconds} s at ${time}`);
    }

    // A node moving along x at a unit a second, sought at 5 then played on, against one played from the start.
    const sought = new MvTrailHistory(1, 0.001), played = new MvTrailHistory(1, 0.001);
    for (const at of trailSeekTimes(5, 1)) sought.record(at, at, 0, 0);
    for (let k = 0; k <= 300; k++) played.record(k / 60, k / 60, 0, 0);
    // The frame sought to adds where the node is then, as the first frame played after it does.
    sought.record(5, 5, 0, 0);
    for (let k = 1; k <= 30; k++) {
        sought.record(5 + k / 60, 5 + k / 60, 0, 0);
        played.record(5 + k / 60, 5 + k / 60, 0, 0);
    }
    const a = new Float64Array(128 * MV_TRAIL_POINT), b = new Float64Array(128 * MV_TRAIL_POINT), ages = new Float64Array(128);
    const na = sought.points(5.5, 5.5, 0, 0, a, 0, ages), nb = played.points(5.5, 5.5, 0, 0, b, 0, ages);
    assert.equal(na, nb);
    for (let i = 0; i < na; i++) close(a[i * MV_TRAIL_POINT], b[i * MV_TRAIL_POINT], 1e-9);
});

test("a trail renderer that faces the camera has a band of its own for the camera of the screens, one that faces its node's z shares the picture's", async () => {
    const { MvTrailRenderers } = await import("../src/lib/mv/trails.ts");
    const { drawn, insertDraw } = await import("../src/lib/mv/draw.ts");
    const { MV_VIEW_ALL, MV_VIEW_MAIN, MV_VIEW_SUB } = await import("../src/lib/mv/core/view.ts");
    const THREE = await import("three");
    const { recordingContext } = await import("./mv-helpers.mjs");
    const root = new THREE.Group();
    const viewed = new THREE.Object3D(), along = new THREE.Object3D();
    root.add(viewed, along);
    const model = { name: "m", root, group: root, paths: new Map([["View", viewed], ["Z", along]]), material: async () => ({}) };
    const trail = (node, alignment) => ({ class: "TrailRenderer", node, enabled: true, fields: { m_Time: 5, m_MinVertexDistance: 0.01, m_Materials: [{ $ref: { material: 0 } }], m_Parameters: { widthMultiplier: 1, alignment } } });
    const trails = await MvTrailRenderers.build({ gl: recordingContext(), stats: { note() {} } }, model, [trail("View", 0), trail("Z", 1)]);
    const camera = (x, z) => {
        const made = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
        made.position.set(x, 0.5, z);
        made.lookAt(0, 0.5, 0);
        made.updateMatrixWorld(true);
        return made;
    };
    // The picture's camera looks along the scene's -z, the screens' along its -x; the nodes go up.
    const main = camera(0, 10), sub = camera(10, 0);
    for (const [time, y] of [[0, 0], [0.1, 1]]) {
        for (const node of [viewed, along]) node.position.set(0, y, 0);
        root.updateMatrixWorld(true);
        trails.draw(time, main, MV_VIEW_ALL, sub);
    }
    const [viewTrail, zTrail] = trails.trails;
    assert.ok(viewTrail.sub, "the band for the screens");
    assert.equal(zTrail.sub, null);
    assert.deepEqual(trails.draws.map(draw => draw.views), [MV_VIEW_MAIN, MV_VIEW_SUB, undefined]);
    assert.equal(trails.draws[1], viewTrail.sub.draw);
    // Each band lies across the way the trail goes and the way its camera looks at it.
    const spread = (mesh, axis) => {
        let low = Infinity, high = -Infinity;
        for (let v = 0; v < mesh.vertices; v++) {
            low = Math.min(low, mesh.positions[v * 3 + axis]);
            high = Math.max(high, mesh.positions[v * 3 + axis]);
        }
        return high - low;
    };
    close(spread(viewTrail.mesh, 0), 1, 1e-6, "the picture's band across x");
    close(spread(viewTrail.mesh, 2), 0, 1e-6, "the picture's band along z");
    close(spread(viewTrail.sub.mesh, 2), 1, 1e-6, "the screens' band across z");
    close(spread(viewTrail.sub.mesh, 0), 0, 1e-6, "the screens' band along x");
    // Each camera draws its own band alone.
    assert.equal(drawn(trails.draws[0], MV_VIEW_SUB), false);
    assert.equal(drawn(trails.draws[1], MV_VIEW_MAIN), false);
    assert.equal(drawn(trails.draws[1], MV_VIEW_ALL), true);
    assert.equal(drawn(trails.draws[2], MV_VIEW_SUB), true);
    // Where the screens' camera does not draw, its band holds nothing.
    trails.draw(0.2, main, MV_VIEW_MAIN, null);
    assert.equal(viewTrail.sub.draw.buffers.triangles, 0);
    const draws = ["a", "b", "c"];
    insertDraw(draws, "x", "a");
    insertDraw(draws, "y", null);
    assert.deepEqual(draws, ["a", "x", "b", "c", "y"]);
});
