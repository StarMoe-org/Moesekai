/**
 * Unity's space and the scene's (src/lib/mv/space.ts): positions, rotations, the rotation of a
 * camera, the direction an object faces and its angle about the vertical.
 * Run with: node --experimental-strip-types --test tests/mv-space.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { setUnityCameraRotation, setUnityRotation, setUnityVector, unityForward, unityYaw } from "../src/lib/mv/space.ts";

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ""} ${actual} != ${expected}`);
const closeVector = (actual, expected) => expected.forEach((value, i) => close(actual.getComponent(i), value, `component ${i}`));

/** Unity's quaternion of a turn of `degrees` about an axis of its left-handed space: the same numbers as in a right-handed one. */
const unityTurn = (x, y, z, degrees) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), degrees * Math.PI / 180);

/** What Unity's rotation `q` makes of Unity's vector `v`, by its own rule, in Unity's space. */
function unityRotated(q, v) {
    // The formula of a rotation by a quaternion does not know the handedness of the space.
    return new THREE.Vector3(...v).applyQuaternion(q).toArray();
}

test("a position is mirrored along x", () => {
    assert.deepEqual(setUnityVector(new THREE.Vector3(), 1, 2, 3).toArray(), [-1, 2, 3]);
});

test("a rotation turns the mirrored vector into the mirror image of what Unity's makes", () => {
    for (const [axis, degrees, vector] of [[[0, 1, 0], 90, [0, 0, 1]], [[1, 0, 0], 30, [0, 1, 0]], [[0, 0, 1], -45, [1, 0, 0]], [[1, 2, 3], 77, [0.3, -0.5, 0.8]]]) {
        const q = unityTurn(...axis, degrees);
        const [x, y, z] = unityRotated(q, vector);
        const inScene = setUnityVector(new THREE.Vector3(), ...vector).applyQuaternion(setUnityRotation(new THREE.Quaternion(), q.x, q.y, q.z, q.w));
        closeVector(inScene, [-x, y, z]);
    }
});

test("a camera of the scene looks where Unity's does", () => {
    for (const [axis, degrees] of [[[0, 1, 0], 0], [[0, 1, 0], 90], [[1, 0, 0], -20], [[2, -1, 0.5], 140]]) {
        const q = unityTurn(...axis, degrees);
        const rotation = setUnityCameraRotation(new THREE.Quaternion(), q.x, q.y, q.z, q.w);
        // The same as the object's rotation followed by half a turn about its own y.
        const expected = setUnityRotation(new THREE.Quaternion(), q.x, q.y, q.z, q.w).multiply(new THREE.Quaternion(0, 1, 0, 0));
        rotation.toArray().forEach((value, i) => close(value, expected.toArray()[i], `quaternion ${i}`));
        // Unity's camera looks along its +z and has +x on its right; the scene's looks along its -z.
        const [fx, fy, fz] = unityRotated(q, [0, 0, 1]);
        closeVector(new THREE.Vector3(0, 0, -1).applyQuaternion(rotation), [-fx, fy, fz]);
        const [rx, ry, rz] = unityRotated(q, [1, 0, 0]);
        closeVector(new THREE.Vector3(1, 0, 0).applyQuaternion(rotation), [-rx, ry, rz]);
        const [ux, uy, uz] = unityRotated(q, [0, 1, 0]);
        closeVector(new THREE.Vector3(0, 1, 0).applyQuaternion(rotation), [-ux, uy, uz]);
    }
});

test("the direction an object faces, and its angle about the vertical", () => {
    for (const degrees of [0, 30, 90, 180, 270, 359]) {
        const q = unityTurn(0, 1, 0, degrees);
        const forward = unityForward(new THREE.Vector3(), setUnityRotation(new THREE.Quaternion(), q.x, q.y, q.z, q.w));
        // Unity turns +z towards +x, which is -x in the scene.
        closeVector(forward, [-Math.sin(degrees * Math.PI / 180), 0, Math.cos(degrees * Math.PI / 180)]);
        close(unityYaw(forward), degrees);
    }
    // Looking down a little does not change the angle about the vertical.
    const tilted = unityTurn(0, 1, 0, 120).multiply(unityTurn(1, 0, 0, 25));
    close(unityYaw(unityForward(new THREE.Vector3(), setUnityRotation(new THREE.Quaternion(), tilted.x, tilted.y, tilted.z, tilted.w))), 120);
});
