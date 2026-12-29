/**
 * What the particles' inner loops are made faster with gives the same numbers as what it stands
 * for: the hypotenuse of `core/hypot.ts` and `Math.hypot` (in V8, whose algorithm it follows), and
 * the places an emitter's path finds a time between (`MvEmitterPath.matrixAt`, `matrixAtTime`) by
 * the place it found last and by halves alike, standing still or not, after places are dropped;
 * and the buffers of interleaved channels the particles' vertices are written to (`gl/mesh.ts`).
 * Run with: node --experimental-strip-types --test tests/mv-particle-perf.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { mvHypot2, mvHypot3 } from "../src/lib/mv/core/hypot.ts";
import { MvEmitterPath } from "../src/lib/mv/core/emitterPath.ts";

/** Random numbers of a seed of their own, the same each run. */
function randoms(seed) {
    return () => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        return seed / 4294967296;
    };
}

test("the hypotenuse is Math.hypot's, number for number", () => {
    const random = randoms(12345);
    const special = [0, -0, NaN, Infinity, -Infinity, 5e-324, 1e-310, 1e308, -1e308, 1, -1];
    const pick = () => (random() < 0.05 ? special[Math.floor(random() * special.length)] : (random() - 0.5) * 10 ** (Math.floor(random() * 40) - 20));
    for (let i = 0; i < 200000; i++) {
        const x = pick(), y = pick(), z = pick();
        assert.ok(Object.is(mvHypot3(x, y, z), Math.hypot(x, y, z)), `${x} ${y} ${z}`);
        assert.ok(Object.is(mvHypot2(x, y), Math.hypot(x, y)), `${x} ${y}`);
    }
    // The sizes of a particle's world.
    for (let i = 0; i < 200000; i++) {
        const x = random() * 4 - 2, y = random() * 4 - 2, z = random() * 40 - 20;
        assert.ok(Object.is(mvHypot3(x, y, z), Math.hypot(x, y, z)));
    }
});

/** The matrix of a path kept by `path` at `own` as it would be found by halves alone. */
function reference(own, matrices, at) {
    const n = own.length;
    let low = 0, high = n - 1;
    if (at <= own[0]) high = 0;
    else if (at >= own[n - 1]) low = high = n - 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (own[middle] <= at) low = middle;
        else high = middle;
    }
    const span = own[high] - own[low], s = span > 0 ? (at - own[low]) / span : 0;
    return Array.from({ length: 16 }, (_, i) => matrices[low * 16 + i] + (matrices[high * 16 + i] - matrices[low * 16 + i]) * s);
}

test("a path finds a time between its places as by halves, whatever it found before", () => {
    const random = randoms(99);
    const path = new MvEmitterPath(2);
    let time = 0, own = 0;
    const matrix = new Float64Array(16);
    const out = new Float64Array(16);
    for (let frame = 0; frame < 900; frame++) {
        time += 1 / 60;
        // The system stands still now and then: its own times stand.
        if (random() > 0.2) own += (random() * 2) / 60;
        for (let i = 0; i < 16; i++) matrix[i] = Math.sin(frame * 0.05 + i) * (i + 1);
        path.record(time, own, matrix);
        // Times one after another, as a particle stepped on asks for them, and times anywhere, as its others do.
        const asked = [];
        let t = own - random() * 0.5;
        for (let k = 0; k < 12; k++) asked.push(t += random() * 0.03);
        for (let k = 0; k < 12; k++) asked.push(own - random() * 3, path.own[Math.floor(random() * path.own.length)], own + random(), NaN);
        for (const at of asked) {
            path.matrixAt(at, out);
            const expected = reference(path.own, path.matrices, at);
            for (let i = 0; i < 16; i++) assert.ok(Object.is(out[i], expected[i]), `matrixAt(${at}) [${i}] ${out[i]} is not ${expected[i]}`);
            const atTime = time - (own - at);
            path.matrixAtTime(atTime, out);
            const byTime = reference(path.times, path.matrices, atTime);
            for (let i = 0; i < 16; i++) assert.ok(Object.is(out[i], byTime[i]), `matrixAtTime(${atTime}) [${i}]`);
        }
    }
});

test("interleaved channels are one buffer, read a vertex's numbers apart and written with one call", async () => {
    const { MvMeshBuffers } = await import("../src/lib/mv/gl/mesh.ts");
    const { recordingContext } = await import("./mv-helpers.mjs");
    // Buffers and vertex arrays that are objects, as a context makes them.
    const recorded = recordingContext();
    const gl = new Proxy(recorded, { get: (target, key) => (key === "createBuffer" || key === "createVertexArray" ? () => ({}) : target[key]) });
    const data = new Float32Array(4 * 9);
    const buffers = new MvMeshBuffers(gl, [{ name: "in_POSITION0", size: 3 }, { name: "in_COLOR0", size: 4 }, { name: "in_TEXCOORD0", size: 2 }], new Uint16Array([0, 1, 2, 0, 2, 3]), false, data);
    assert.equal(gl.calls.filter(([name, target]) => name === "bufferData" && target === "ARRAY_BUFFER").length, 1);
    const program = { attributes: new Map([["in_POSITION0", 0], ["in_COLOR0", 1], ["in_TEXCOORD0", 2], ["in_NORMAL0", 3]]) };
    buffers.draw(program);
    const pointers = gl.calls.filter(([name]) => name === "vertexAttribPointer").map(([, ...args]) => args);
    assert.deepEqual(pointers, [[0, 3, "FLOAT", false, 36, 0], [1, 4, "FLOAT", false, 36, 12], [2, 2, "FLOAT", false, 36, 28]]);
    // Without a channel of its own, the normal reads as a constant.
    assert.ok(gl.calls.some(([name, location]) => name === "vertexAttrib4f" && location === 3));
    gl.calls.length = 0;
    buffers.updateInterleaved(data, 2 * 9);
    assert.deepEqual(gl.calls.map(([name]) => name), ["bindBuffer", "bufferSubData"]);
    assert.equal(gl.calls[1][5], 18);
    // A channel of the shared buffer is not written, nor read from elsewhere, alone.
    gl.calls.length = 0;
    buffers.update("in_COLOR0", new Float32Array(16));
    buffers.read("in_COLOR0", {}, 0);
    assert.deepEqual(gl.calls, []);
});
