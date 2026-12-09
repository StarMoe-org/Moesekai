/**
 * A stage's own mirror: the views it is drawn with (src/lib/mv/core/planar.ts), and the track of
 * the water that shows it (src/lib/mv/tracks.ts).
 * Run with: node --experimental-strip-types --test tests/mv-planar.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_MIRROR_CUT, mvObliqueProjection, mvReflectionMatrix, mvViewPlane } from "../src/lib/mv/core/planar.ts";
import { readWaterSurface } from "../src/lib/mv/core/tracks.ts";
import { drawRenderer } from "../src/lib/mv/draw.ts";
import { MvWaterSurfaceHandler } from "../src/lib/mv/tracks.ts";

const near = (actual, expected, tolerance = 1e-9) => {
    assert.equal(actual.length, expected.length);
    expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < tolerance, `[${i}] ${actual[i]} != ${value}`));
};

test("the scene turned over about a mirror", () => {
    const matrix = new THREE.Matrix4();
    mvReflectionMatrix(matrix.elements, [0, 1, 0], [5, 1, -3]);
    near(new THREE.Vector3(2, 3, 4).applyMatrix4(matrix).toArray(), [2, -1, 4]);
    // A tilted mirror: a point on it stays, one off it goes as far to the other side.
    const normal = new THREE.Vector3(1, 1, 0).normalize(), point = new THREE.Vector3(1, 0, 0);
    mvReflectionMatrix(matrix.elements, normal.toArray(), point.toArray());
    near(new THREE.Vector3(0, 1, 7).applyMatrix4(matrix).toArray(), [0, 1, 7]);
    const off = point.clone().addScaledVector(normal, 2);
    near(off.applyMatrix4(matrix).toArray(), point.clone().addScaledVector(normal, -2).toArray());
    // It turns the winding around.
    assert.ok(matrix.determinant() < 0);
});

test("a plane in the space of a view faces the way it faced in the world", () => {
    near(mvViewPlane(new THREE.Matrix4().elements, [0, 1, 0], [0, 1, 0]), [0, 1, 0, -1]);
    // A camera two units up, looking down -z: the floor is two units below it.
    const view = new THREE.Matrix4().makeTranslation(0, -2, 0);
    near(mvViewPlane(view.elements, [3, 0, 3], [0, 2, 0]), [0, 1, 0, 2]);
});

test("an oblique projection has the plane for its near plane", () => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    camera.updateProjectionMatrix();
    const projection = camera.projectionMatrix.clone();
    // The plane two units below the camera, facing up: what is above it is seen.
    mvObliqueProjection(projection.elements, [0, 1, 0, 2]);
    const depth = (x, y, z) => {
        const clip = new THREE.Vector4(x, y, z, 1).applyMatrix4(projection);
        return clip.z / clip.w;
    };
    assert.ok(Math.abs(depth(0.5, -2, -10) + 1) < 1e-6);
    assert.ok(Math.abs(depth(-1, -2, -30) + 1) < 1e-6);
    assert.ok(depth(0.5, -1.9, -10) > -1);
    assert.ok(depth(0.5, -2.1, -10) < -1);
    // Where a point is on the picture does not change.
    const before = new THREE.Vector4(0.5, -1, -10, 1).applyMatrix4(camera.projectionMatrix);
    const after = new THREE.Vector4(0.5, -1, -10, 1).applyMatrix4(projection);
    near([after.x / after.w, after.y / after.w], [before.x / before.w, before.y / before.w]);
});

test("the mirror's view leaves out what is below it, a little below included", () => {
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
    camera.position.set(0, 1.5, 6);
    camera.updateMatrixWorld(true);
    const view = new THREE.Matrix4();
    mvReflectionMatrix(view.elements, [0, 1, 0], [0, 0, 0]);
    view.premultiply(camera.matrixWorldInverse);
    const projection = camera.projectionMatrix.clone();
    mvObliqueProjection(projection.elements, mvViewPlane(view.elements, [0, -MV_MIRROR_CUT, 0], [0, 1, 0]));
    const depth = (x, y, z) => {
        const clip = new THREE.Vector4(x, y, z, 1).applyMatrix4(view).applyMatrix4(projection);
        return clip.z / clip.w;
    };
    // A performer's head and the cut-off line are seen; what is deeper below the floor is not.
    assert.ok(depth(0, 1.6, 0) > -1 && depth(0, 1.6, 0) < 1);
    assert.ok(depth(0, -0.05, 0) > -1);
    assert.ok(depth(0, -0.2, 0) < -1);
});

/** A blend of the game's that stays at `value`, or goes from it to `to` in step with the clip. */
const blend = (value, to = value) => ({ blendType: to === value ? 0 : 1, blendCurve: null, beginValue: value, endValue: to });
const water = (start, duration, fields) => ({ start, duration, end: start + duration, asset: { fields } });

test("the track of the water gives it what its clip says while one plays, and the time", () => {
    const fields = {
        _smoothness: blend(0.2, 0.6), _distortionPower: blend(0.1), _distortionDistance: blend(5), _waveMoveSpeed: blend({ x: 0.1, y: -0.5 }),
        _waveNoiseSize: blend({ x: 2, y: 3 }), _normalNoiseSize: blend({ x: 1, y: 1 }), _normalPower: blend(0.5), _brightness: blend(0.9),
        _lightDir: blend({ x: 0.6, y: 1, z: 0.2 }), _useSecondaryNormal: { param: 0 }, _usePolarUV: { param: 1 }, _polarCenterPos: blend({ x: 3, y: -30 }),
        _radialScale: blend(1), _radialSpreadSpeed: blend(0.5), _rotationSpeed: blend(0), _polarCenterMaskSize: blend(1), _polarCenterMaskFade: blend(2),
    };
    const clip = water(10, 4, fields);
    const read = readWaterSurface(clip);
    assert.equal(read.usePolarUV, true);
    assert.deepEqual(read.lightDir.begin, [0.6, 1, 0.2]);

    const renderer = drawRenderer(new THREE.Group(), false);
    const director = { time: 5 };
    const handler = new MvWaterSurfaceHandler(director, [clip], renderer);
    handler.apply();
    // Before the clip the water keeps what its material has.
    assert.equal(renderer.overrides.value("_WaterSurfaceTime"), undefined);
    director.time = 12;
    handler.apply();
    const own = name => renderer.overrides.value(name);
    assert.equal(own("_WaterSurfaceTime"), 12);
    assert.ok(Math.abs(own("_Smoothness") - 0.4) < 1e-6);
    near(Array.from(own("_NoiseTex_ST")), [2, 3, 0, 0]);
    assert.ok(Math.abs(own("_MoveSpeedY") + 0.5) < 1e-6);
    // Directions and points of the world are the scene's: along x the other way.
    near(Array.from(own("_LightDir")), [-0.6, 1, 0.2, 0], 1e-6);
    near(Array.from(own("_CenterPos")), [-3, -30, 0, 0], 1e-6);
    assert.equal(own("_UsePolarUV"), 1);
    assert.equal(own("_UseSecondaryNormal"), 0);
    // After it, what it gave last stays.
    director.time = 20;
    handler.apply();
    assert.equal(own("_WaterSurfaceTime"), 12);
});
