/**
 * Blend shapes and skinning on the CPU (src/lib/mv/skinCpu.ts): a mesh that follows a skeleton is
 * posed in the space of the scene, and one that hangs from a node keeps the space of that node.
 * Run with: node --experimental-strip-types --test tests/mv-skin.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MvCpuSkin, readChannel, sharesVertices } from "../src/lib/mv/skinCpu.ts";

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

/** A mesh of `count` vertices in a row along x that follows `skeleton`, with `shapes` blend shapes that each lift one vertex. */
function strip(count, skeleton, shapes = 0) {
    const made = new THREE.BufferGeometry();
    made.setAttribute("position", new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i % 3 === 0 ? i / 3 : 0)), 3));
    made.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    made.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Array(count * 4).fill(0), 4));
    made.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    if (shapes > 0) {
        made.morphAttributes.position = Array.from({ length: shapes }, (_, shape) =>
            new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i === shape * 3 + 2 ? 1 : 0)), 3));
        made.morphTargetsRelative = true;
    }
    const mesh = new THREE.SkinnedMesh(made);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.updateMorphTargets();
    return mesh;
}

function skeletonOf(bones = 1) {
    const made = Array.from({ length: bones }, () => new THREE.Bone());
    for (const bone of made) bone.updateMatrixWorld(true);
    return new THREE.Skeleton(made);
}

test("the blend shapes are applied again only when their weights change", () => {
    const mesh = strip(4, skeletonOf(), 2);
    const skin = new MvCpuSkin(mesh);
    assert.equal(skin.shaped, true);
    // The first time counts as a change, whatever the weights.
    assert.equal(skin.shape(), true);
    closeAll(skin.shapedPosition, [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
    assert.equal(skin.shape(), false);
    // A weight that a float of 32 bits cannot hold exactly is still the same weight the next time.
    mesh.morphTargetInfluences[1] = 0.1;
    assert.equal(skin.shape(), true);
    closeAll(skin.shapedPosition, [0, 0, 0, 1, 0, 0.1, 2, 0, 0, 3, 0, 0]);
    assert.equal(skin.shape(), false);
    // A shape moves the vertices it names and no other; taking it back leaves the file's.
    mesh.morphTargetInfluences[0] = 2;
    mesh.morphTargetInfluences[1] = 0;
    assert.equal(skin.shape(), true);
    closeAll(skin.shapedPosition, [0, 0, 2, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
    // Without blend shapes nothing ever changes, and the vertices before the skeleton are the file's.
    const plain = new MvCpuSkin(strip(4, skeletonOf()));
    assert.equal(plain.shaped, false);
    assert.equal(plain.shape(), false);
    closeAll(plain.shapedPosition, [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0]);
});

test("update says whether the posed vertices may have changed", () => {
    // A mesh that follows a skeleton always may; one that only has blend shapes when their weights did.
    const followed = new MvCpuSkin(strip(2, skeletonOf()));
    assert.equal(followed.update(), true);
    assert.equal(followed.update(), true);
    const hung = new THREE.Mesh(withShape(geometry()));
    hung.updateMorphTargets();
    const shaped = new MvCpuSkin(hung);
    assert.equal(shaped.update(), true);
    assert.equal(shaped.update(), false);
    hung.morphTargetInfluences[0] = 1;
    assert.equal(shaped.update(), true);
    assert.equal(new MvCpuSkin(new THREE.Mesh(geometry())).update(), false);
});

test("the primitives of one mesh share their vertices", () => {
    const bones = skeletonOf(2);
    const first = strip(3, bones, 1);
    // Another primitive of the mesh: the same channels, other triangles, and a skeleton of its own over the same joints.
    const second = new THREE.SkinnedMesh(first.geometry.clone());
    for (const name of ["position", "normal", "skinIndex", "skinWeight"]) second.geometry.setAttribute(name, first.geometry.attributes[name]);
    second.geometry.morphAttributes.position = [...first.geometry.morphAttributes.position];
    second.bind(new THREE.Skeleton(bones.bones, bones.boneInverses.map(inverse => inverse.clone())), new THREE.Matrix4());
    assert.equal(sharesVertices(first, second), true);
    // A file may write the same numbers out twice.
    const copy = strip(3, bones, 1);
    assert.equal(sharesVertices(first, copy), true);

    // Other vertices, other shapes, another skeleton, or none: each is a mesh of its own.
    assert.equal(sharesVertices(first, strip(4, bones, 1)), false);
    assert.equal(sharesVertices(first, strip(3, bones, 0)), false);
    assert.equal(sharesVertices(first, strip(3, skeletonOf(2), 1)), false);
    const moved = strip(3, bones, 1);
    moved.geometry.attributes.position.setX(1, 9);
    assert.equal(sharesVertices(first, moved), false);
    const bound = new THREE.Skeleton(bones.bones, bones.boneInverses.map(inverse => inverse.clone()));
    bound.boneInverses[1].makeTranslation(1, 0, 0);
    const elsewhere = new THREE.SkinnedMesh(first.geometry);
    elsewhere.bind(bound, new THREE.Matrix4());
    assert.equal(sharesVertices(first, elsewhere), false);
    assert.equal(sharesVertices(first, new THREE.Mesh(first.geometry)), false);
});
