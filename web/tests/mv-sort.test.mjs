/**
 * What a camera draws of a scene and in which order (src/lib/mv/core/sort.ts): the sides of its
 * view, the box of a mesh against them, and the order of opaque and of transparent draws.
 * Run with: node --experimental-strip-types --test tests/mv-sort.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import {
    MV_QUEUE_END, MV_QUEUE_OPAQUE_END, mvBoxInView, mvFrustum, mvOpaqueOrder, mvTransparent, mvTransparentOrder, mvWorldBox,
} from "../src/lib/mv/core/sort.ts";

/** The sides of the view of a camera at `position` that looks at `target`. */
function sides(position, target, fov = 60, aspect = 16 / 9, near = 0.1, far = 100) {
    const camera = new THREE.PerspectiveCamera(fov, aspect, near, far);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld(true);
    const viewProjection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return mvFrustum(new Float64Array(24), viewProjection.elements);
}

const IDENTITY = new THREE.Matrix4().elements;
const box = (center, extent, matrix = IDENTITY) => mvWorldBox(new Float64Array(6), matrix, { center, extent });
const place = (queue, distance = 0, layer = 0, order = 0) => ({ layer, order, queue, distance });

test("a box is seen where any of it lies within the six sides of the view", () => {
    // From the origin along -z, 60 degrees high, between 0.1 and 100 away.
    const planes = sides([0, 0, 0], [0, 0, -1]);
    assert.ok(mvBoxInView(planes, box([0, 0, -10], [1, 1, 1])));
    // Behind the camera, nearer than the near side, and past the far one.
    assert.ok(!mvBoxInView(planes, box([0, 0, 10], [1, 1, 1])));
    assert.ok(!mvBoxInView(planes, box([0, 0, -0.04], [0.02, 0.02, 0.02])));
    assert.ok(!mvBoxInView(planes, box([0, 0, -102], [1, 1, 1])));
    assert.ok(mvBoxInView(planes, box([0, 0, -100.5], [1, 1, 1])));
    // The view is tan(30°) high for each unit of distance: at 10 away it reaches 5.77 up, and 10.26 to the side.
    assert.ok(mvBoxInView(planes, box([0, 6.5, -10], [1, 1, 1])));
    assert.ok(!mvBoxInView(planes, box([0, 8, -10], [1, 1, 1])));
    assert.ok(mvBoxInView(planes, box([11, 0, -10], [1, 1, 1])));
    assert.ok(!mvBoxInView(planes, box([-13, 0, -10], [1, 1, 1])));
    // A box around the camera, and one that holds all the camera sees.
    assert.ok(mvBoxInView(planes, box([0, 0, 0], [0.5, 0.5, 0.5])));
    assert.ok(mvBoxInView(planes, box([0, 0, 0], [500, 500, 500])));
});

test("the sides follow the camera", () => {
    const planes = sides([5, 2, 5], [5, 2, 20]);
    assert.ok(mvBoxInView(planes, box([5, 2, 12], [0.5, 0.5, 0.5])));
    assert.ok(!mvBoxInView(planes, box([5, 2, -3], [0.5, 0.5, 0.5])));
    assert.ok(!mvBoxInView(planes, box([30, 2, 12], [0.5, 0.5, 0.5])));
});

test("before a camera is set everything is seen", () => {
    assert.ok(mvBoxInView(new Float64Array(24), box([1e6, -1e6, 1e6], [0, 0, 0])));
});

test("a box of another space is held by one along the axes of the scene", () => {
    // Moved, scaled, and turned a quarter about y: x goes to -z, z to x.
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(10, 0, -5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), new THREE.Vector3(2, 3, 4));
    const world = box([1, 1, 1], [1, 2, 3], matrix.elements);
    const close = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `[${i}] ${value} != ${expected[i]}`));
    close([...world], [14, 3, -7, 12, 6, 2]);
    // Half a turn about no axis of the box: the box grows to hold it.
    const turned = new THREE.Matrix4().makeRotationZ(Math.PI / 4);
    close([...box([0, 0, 0], [1, 1, 0], turned.elements)], [0, 0, 0, Math.SQRT2, Math.SQRT2, 0]);
    // A mirror keeps the size.
    close([...box([1, 0, 0], [1, 2, 3], new THREE.Matrix4().makeScale(-1, 1, 1).elements)], [-1, 0, 0, 1, 2, 3]);
});

test("opaque draws go by layer, order in the layer, and queue", () => {
    assert.ok(mvOpaqueOrder(place(2000), place(2450)) < 0);
    assert.ok(mvOpaqueOrder(place(2450, 0, 0, 0), place(2000, 0, 0, 1)) < 0);
    assert.ok(mvOpaqueOrder(place(2450, 0, 0, 5), place(2000, 0, 1, -5)) < 0);
    // How far they are does not count.
    assert.equal(mvOpaqueOrder(place(2000, 1), place(2000, 9)), 0);
});

test("transparent draws of one queue go from the farthest to the nearest", () => {
    assert.ok(mvTransparentOrder(place(3000, 9), place(3000, 1)) < 0);
    assert.ok(mvTransparentOrder(place(3000, 1), place(3000, 9)) > 0);
    assert.equal(mvTransparentOrder(place(3000, 4), place(3000, 4)), 0);
    // The queue comes before the distance, the order in the layer before the queue, the layer before all.
    assert.ok(mvTransparentOrder(place(2999, 1), place(3000, 9)) < 0);
    assert.ok(mvTransparentOrder(place(3500, 1, 0, -1), place(3000, 9, 0, 0)) < 0);
    assert.ok(mvTransparentOrder(place(3500, 1, 0, 3), place(3000, 9, 1, 0)) < 0);
    const sorted = [place(3000, 1), place(3100, 5), place(3000, 7), place(2998, 0), place(3000, 3)].sort(mvTransparentOrder);
    assert.deepEqual(sorted.map(entry => [entry.queue, entry.distance]), [[2998, 0], [3000, 7], [3000, 3], [3000, 1], [3100, 5]]);
});

test("the queues of transparent materials start past the opaque ones", () => {
    assert.equal(MV_QUEUE_OPAQUE_END, 2500);
    assert.equal(MV_QUEUE_END, 5000);
    assert.ok(!mvTransparent(2450) && !mvTransparent(2500));
    assert.ok(mvTransparent(2501) && mvTransparent(3000));
});
