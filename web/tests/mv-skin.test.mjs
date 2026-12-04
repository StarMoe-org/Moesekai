/**
 * Blend shapes and skinning on the CPU (src/lib/mv/skinCpu.ts): a mesh that follows a skeleton is
 * posed in the space of the scene, and one that hangs from a node keeps the space of that node.
 * Run with: node --experimental-strip-types --test tests/mv-skin.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvCpuSkin, readChannel } from "../src/lib/mv/skinCpu.ts";

const closeAll = (actual, expected) => {
    assert.equal(actual.length, expected.length);
    expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-6, `[${i}] ${actual[i]} != ${value}`));
};

/** Two vertices: one at (1, 0, 0) facing +y, one at (0, 2, 0) facing +x. */
function geometry() {
    const made = new THREE.BufferGeometry();
    made.setAttribute("position", new THREE.Float32BufferAttribute([1, 0, 0, 0, 2, 0], 3));
    made.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 1, 0, 0], 3));
    return made;
}

/** A blend shape that moves the first vertex by (0, 0, 1) and tilts its normal towards +z. */
function withShape(made) {
    made.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0], 3)];
    made.morphAttributes.normal = [new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 0], 3)];
    made.morphTargetsRelative = true;
    return made;
}

test("a channel is read as numbers, with what it lacks filled in", () => {
    const colors = new THREE.Uint8BufferAttribute([255, 0, 0, 0, 255, 0], 3, true);
    closeAll(readChannel(colors, 2, 4, [1, 1, 1, 1]), [1, 0, 0, 1, 0, 1, 0, 1]);
    closeAll(readChannel(undefined, 2, 2, [0.5, 0.25]), [0.5, 0.25, 0.5, 0.25]);
});

test("a mesh that hangs from a node stays in the space of that node", () => {
    const mesh = new THREE.Mesh(geometry());
    mesh.position.set(10, 0, 0);
    mesh.rotation.z = Math.PI / 2;
    mesh.updateMatrixWorld(true);
    const skin = new MvCpuSkin(mesh);
    assert.equal(skin.skinned, false);
    assert.equal(skin.moves, false);
    closeAll(skin.position, [1, 0, 0, 0, 2, 0]);
    closeAll(skin.normal, [0, 1, 0, 1, 0, 0]);
    skin.update();
    closeAll(skin.position, [1, 0, 0, 0, 2, 0]);
});

test("the blend shapes of a mesh that hangs from a node", () => {
    const mesh = new THREE.Mesh(withShape(geometry()));
    mesh.updateMorphTargets();
    const skin = new MvCpuSkin(mesh);
    assert.equal(skin.skinned, false);
    assert.equal(skin.moves, true);
    mesh.morphTargetInfluences[0] = 0.5;
    skin.update();
    closeAll(skin.position, [1, 0, 0.5, 0, 2, 0]);
    // Without a skeleton a normal is left as long as the shapes make it.
    closeAll(skin.normal, [0, 1, 0.5, 1, 0, 0]);
    mesh.morphTargetInfluences[0] = 0;
    skin.update();
    closeAll(skin.position, [1, 0, 0, 0, 2, 0]);
});

test("a mesh that follows a skeleton is posed in the space of the scene", () => {
    const made = withShape(geometry());
    // The first vertex follows the root, the second both bones by half.
    made.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 1, 0, 0], 4));
    made.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0, 0.5, 0.5, 0, 0], 4));
    const root = new THREE.Bone(), tip = new THREE.Bone();
    tip.position.set(0, 1, 0);
    root.add(tip);
    const mesh = new THREE.SkinnedMesh(made);
    mesh.add(root);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([root, tip]), new THREE.Matrix4());
    mesh.updateMorphTargets();
    const skin = new MvCpuSkin(mesh);
    assert.equal(skin.skinned, true);
    assert.equal(skin.moves, true);

    // In the pose it was bound in, every vertex is where its file has it.
    skin.update();
    closeAll(skin.position, [1, 0, 0, 0, 2, 0]);
    closeAll(skin.normal, [0, 1, 0, 1, 0, 0]);

    // The root moves by (0, 0, 5) and grows to twice its size; the tip turns a quarter about z.
    root.position.set(0, 0, 5);
    root.scale.setScalar(2);
    tip.rotation.z = Math.PI / 2;
    mesh.morphTargetInfluences[0] = 1;
    mesh.updateMatrixWorld(true);
    skin.update();
    // The first vertex: (1, 0, 1) after the shape, twice as far from the root, moved with it.
    // The second: by the root (0, 4, 5), by the tip (-2, 2, 5), half of each.
    closeAll(skin.position, [2, 0, 7, -1, 3, 5]);
    // Normals turn with the bones and are of length 1 again: (0, 1, 1) and (1, 0, 0) + (0, 1, 0).
    closeAll(skin.normal, [0, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, 0]);
});
