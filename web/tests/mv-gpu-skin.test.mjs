/**
 * Skinning on the GPU (src/lib/mv/gl/skin.ts), as far as it shows without a GPU: how the meshes
 * are laid out in the buffers, how their joints are numbered through the skeletons, which
 * stretches of vertices a frame runs the program over, and what is written again.
 * Run with: node --experimental-strip-types --test tests/mv-gpu-skin.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvGpuSkinning } from "../src/lib/mv/gl/skin.ts";
import { MvCpuSkin } from "../src/lib/mv/skinCpu.ts";

/**
 * A stand-in for a WebGL2 context: it keeps the calls made on it, hands out an object for
 * everything that is created, and links every program unless `links` is false.
 */
function context({ links = true } = {}) {
    const calls = [];
    let made = 0;
    return new Proxy({ calls }, {
        get(target, key) {
            if (key in target) return target[key];
            if (typeof key !== "string") return undefined;
            if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
            return (...args) => {
                calls.push([key, ...args]);
                if (key.startsWith("create")) return { made: ++made, kind: key.slice(6) };
                if (key === "getProgramParameter") return links;
                if (key === "getUniformLocation") return { uniform: args[1] };
                if (key === "isContextLost") return false;
                if (key === "getProgramInfoLog") return "no transform feedback today";
                return undefined;
            };
        },
    });
}

function skeletonOf(bones) {
    const made = Array.from({ length: bones }, () => new THREE.Bone());
    for (const bone of made) bone.updateMatrixWorld(true);
    return new THREE.Skeleton(made);
}

/** The vertices of a mesh of `count` vertices that all follow joint `joint` of `skeleton`; with a blend shape if `shaped`. */
function skinOf(count, skeleton, joint = 0, shaped = false) {
    const made = new THREE.BufferGeometry();
    made.setAttribute("position", new THREE.Float32BufferAttribute(new Array(count * 3).fill(0), 3));
    made.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(count * 3).fill(0), 3));
    made.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? joint : 0)), 4));
    made.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    if (shaped) {
        made.morphAttributes.position = [new THREE.Float32BufferAttribute(new Array(count * 3).fill(1), 3)];
        made.morphTargetsRelative = true;
    }
    const mesh = new THREE.SkinnedMesh(made);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.updateMorphTargets();
    return new MvCpuSkin(mesh);
}

/** A primitive that keeps where it was told to read its posed vertices from. */
function primitive() {
    return { reads: {}, read(name, buffer, offset) { this.reads[name] = { buffer, offset }; } };
}

const named = (calls, name) => calls.filter(call => call[0] === name);
/** The stretches of vertices the program ran over: `[first, count]` each. */
const runs = calls => named(calls, "drawArrays").map(call => [call[2], call[3]]);

test("without the program the meshes are left to the CPU", () => {
    const problems = [];
    const skinning = new MvGpuSkinning(context({ links: false }), detail => problems.push(detail));
    assert.equal(skinning.active, false);
    assert.equal(skinning.add(skinOf(2, skeletonOf(1)), primitive(), {}), null);
    assert.match(problems[0], /skinning program: no transform feedback today/);
    // Switched off, a context that has the program is not used either.
    const off = new MvGpuSkinning(context());
    off.enabled = false;
    assert.equal(off.add(skinOf(2, skeletonOf(1)), primitive(), {}), null);
    // A mesh that hangs from a node has nothing to pose here.
    const hung = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3)));
    assert.equal(new MvGpuSkinning(context()).add(new MvCpuSkin(hung), primitive(), {}), null);
});

test("the meshes lie one after another, those of an owner together", () => {
    const gl = context();
    const skinning = new MvGpuSkinning(gl);
    const a = {}, b = {};
    const bones = skeletonOf(3);
    const a1 = primitive(), b1 = primitive(), a2 = primitive();
    // Added in turns, as two characters that load side by side might be.
    const first = skinning.add(skinOf(2, bones), a1, a);
    const other = skinning.add(skinOf(4, skeletonOf(2)), b1, b);
    const second = skinning.add(skinOf(3, bones), a2, a);
    assert.deepEqual(skinning.size, { meshes: 3, vertices: 9, joints: 5 });

    skinning.pose(a);
    skinning.pose(b);
    skinning.flush();
    assert.deepEqual([first.first, second.first, other.first], [0, 2, 5]);
    // Twelve bytes a vertex in the buffers the primitives read.
    assert.deepEqual([a1.reads.in_POSITION0.offset, a2.reads.in_NORMAL0.offset, b1.reads.in_POSITION0.offset], [0, 24, 60]);
    assert.notEqual(a1.reads.in_POSITION0.buffer, a1.reads.in_NORMAL0.buffer);
    assert.equal(a1.reads.in_POSITION0.buffer, b1.reads.in_POSITION0.buffer);
    // Both owners lie next to each other: one run over all nine vertices.
    assert.deepEqual(runs(gl.calls), [[0, 9]]);
    assert.equal(skinning.runs, 1);
    assert.deepEqual(named(gl.calls, "bindBufferRange").map(call => [call[2], call[4], call[5]]), [[0, 0, 108], [1, 0, 108]]);
    // The context is left as a draw expects it.
    assert.deepEqual(gl.calls.at(-1), ["useProgram", null]);
    assert.ok(gl.calls.some(call => call[0] === "disable" && call[1] === "RASTERIZER_DISCARD"));
    assert.ok(gl.calls.some(call => call[0] === "bindTransformFeedback" && call[2] === null));
});

test("the joints are numbered through all the skeletons", () => {
    const gl = context();
    const skinning = new MvGpuSkinning(gl);
    const owner = {};
    const body = skeletonOf(3), hair = skeletonOf(2);
    skinning.add(skinOf(1, body, 2), primitive(), owner);
    skinning.add(skinOf(2, hair, 1), primitive(), owner);
    skinning.add(skinOf(1, body, 1), primitive(), owner);
    skinning.pose(owner);
    skinning.flush();
    const joints = named(gl.calls, "bufferData").map(call => call[2]).find(data => data instanceof Uint16Array);
    // The hair's joints come after the body's three.
    assert.deepEqual([...joints], [2, 0, 0, 0, 4, 3, 3, 3, 4, 3, 3, 3, 1, 0, 0, 0]);
    // A row of the texture holds 256 joints of four texels; the matrices of every skeleton are written each frame.
    const written = named(gl.calls, "texSubImage2D")[0];
    assert.deepEqual(written.slice(5, 7), [1024, 1]);
    assert.equal(written[9].length, 256 * 16);
});

test("only the owners that were posed are run, in as few runs as they lie in", () => {
    const gl = context();
    const skinning = new MvGpuSkinning(gl);
    const owners = [{}, {}, {}, {}];
    owners.forEach((owner, i) => skinning.add(skinOf(i + 1, skeletonOf(1)), primitive(), owner));
    // Nothing posed: nothing run, though the buffers are laid out.
    skinning.flush();
    assert.deepEqual(runs(gl.calls), []);

    // The second owner is not shown: the first is one stretch, the third and fourth another.
    for (const i of [0, 2, 3]) skinning.pose(owners[i]);
    skinning.flush();
    assert.deepEqual(runs(gl.calls), [[0, 1], [3, 7]]);
    assert.equal(skinning.runs, 2);

    // What was posed is forgotten with the frame.
    gl.calls.length = 0;
    skinning.flush();
    assert.deepEqual(runs(gl.calls), []);
    skinning.pose(owners[1]);
    skinning.flush();
    assert.deepEqual(runs(gl.calls), [[1, 2]]);
    assert.deepEqual(named(gl.calls, "bindBufferRange").map(call => [call[4], call[5]]), [[12, 24], [12, 24]]);
});

test("primitives that share their vertices are posed once", () => {
    const gl = context();
    const skinning = new MvGpuSkinning(gl);
    const owner = {};
    const face = skinOf(5, skeletonOf(1));
    const skin = primitive(), lashes = primitive();
    assert.equal(skinning.add(face, skin, owner), skinning.add(face, lashes, owner));
    skinning.add(skinOf(2, skeletonOf(1)), primitive(), owner);
    assert.deepEqual(skinning.size, { meshes: 2, vertices: 7, joints: 2 });
    skinning.pose(owner);
    skinning.flush();
    assert.deepEqual(runs(gl.calls), [[0, 7]]);
    assert.deepEqual(skin.reads, lashes.reads);
});

test("blend shapes are handed over when they change, and meshes that go make room", () => {
    const gl = context();
    const skinning = new MvGpuSkinning(gl);
    const a = {}, b = {};
    skinning.add(skinOf(3, skeletonOf(1)), primitive(), a);
    const shaped = skinOf(2, skeletonOf(1), 0, true);
    const kept = primitive();
    skinning.add(shaped, kept, b);
    skinning.pose(b);
    skinning.flush();
    // The first frame the shapes count as changed: both channels, from the mesh's first vertex on.
    assert.deepEqual(named(gl.calls, "bufferSubData").map(call => [call[2], call[3].length]), [[36, 6], [36, 6]]);
    gl.calls.length = 0;
    skinning.pose(b);
    skinning.flush();
    assert.deepEqual(named(gl.calls, "bufferSubData"), []);
    shaped.mesh.morphTargetInfluences[0] = 0.5;
    skinning.pose(b);
    skinning.flush();
    assert.equal(named(gl.calls, "bufferSubData").length, 2);

    // The first owner goes: what is left moves to the front, and its primitives are told.
    gl.calls.length = 0;
    skinning.remove(a);
    assert.deepEqual(skinning.size, { meshes: 1, vertices: 2, joints: 1 });
    skinning.pose(b);
    skinning.flush();
    assert.equal(kept.reads.in_POSITION0.offset, 0);
    assert.deepEqual(runs(gl.calls), [[0, 2]]);
    assert.ok(named(gl.calls, "deleteBuffer").length >= 6);
    // An owner that is gone is not posed, even when it was asked for.
    skinning.pose(a);
    gl.calls.length = 0;
    skinning.flush();
    assert.deepEqual(runs(gl.calls), []);
});
