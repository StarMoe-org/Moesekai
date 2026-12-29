/**
 * What is set for all shaders (src/lib/mv/globals.ts): the camera, the time, the light of the
 * stage, the light all characters share, and the lights of the characters of each place.
 * Run with: node --experimental-strip-types --test tests/mv-globals.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_CHARACTER_LIGHTS } from "../src/lib/mv/core/lineup.ts";
import { MvGlobals } from "../src/lib/mv/globals.ts";

const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ""} ${actual} != ${expected}`);
const closeAll = (actual, expected, message) => {
    assert.equal(actual.length, expected.length, message);
    expected.forEach((value, i) => close(actual[i], value, `${message ?? ""}[${i}]`));
};

/** A matrix of four vectors, as the game's programs hold one, times a point. */
function transformed(matrix, [x, y, z]) {
    return [0, 1, 2, 3].map(row => matrix[row] * x + matrix[4 + row] * y + matrix[8 + row] * z + matrix[12 + row]);
}

test("what nothing sets in a video without a stage", () => {
    const globals = new MvGlobals();
    assert.equal(globals.value("_SekaiAllLightIntensity"), 1);
    assert.equal(globals.value("_SekaiGlobalSpotLightEnabled"), 0);
    // CompareFunction.LessEqual, the depth test of UI shaders off a canvas.
    assert.equal(globals.value("unity_GUIZTestMode"), 4);
    assert.deepEqual(globals.value("_SekaiFogFactor"), [1, 0]);
    closeAll(globals.value("_SekaiOutlineWidth"), [0.0004, 0.0095, 0, 0]);
    assert.equal(globals.value("_SekaiRimLightArray").length, MV_CHARACTER_LIGHTS * 4);
    assert.equal(globals.value("_SekaiCharacterAmbientLightIntensityArray").length, MV_CHARACTER_LIGHTS);
    assert.equal(globals.value("_NoSuchValue"), undefined);
    globals.set("_NoSuchValue", 3);
    assert.equal(globals.value("_NoSuchValue"), 3);
});

test("the camera", () => {
    const globals = new MvGlobals();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 500);
    camera.position.set(1, 2, 3);
    camera.lookAt(1, 2, -10);
    globals.setCamera(camera, 1280, 720);

    // A point ten units ahead of the camera, half a unit to its right.
    const point = [1.5, 2, -7];
    closeAll(transformed(globals.value("hlslcc_mtx4x4unity_MatrixV"), point), [0.5, 0, -10, 1], "view");
    const projected = new THREE.Vector3(...point).project(camera);
    const clip = transformed(globals.value("hlslcc_mtx4x4unity_MatrixVP"), point);
    closeAll(clip.slice(0, 3).map(value => value / clip[3]), projected.toArray(), "clip");
    close(clip[3], 10, "w");
    closeAll(transformed(globals.value("hlslcc_mtx4x4unity_MatrixInvV"), [0.5, 0, -10]), [...point, 1], "inverse view");
    assert.deepEqual([...globals.value("hlslcc_mtx4x4glstate_matrix_projection")], camera.projectionMatrix.toArray().map(Math.fround));

    closeAll(globals.value("_WorldSpaceCameraPos"), [1, 2, 3]);
    closeAll(globals.value("_ProjectionParams"), [1, 0.1, 500, 1 / 500]);
    closeAll(globals.value("_ZBufferParams"), [1 - 5000, 5000, (1 - 5000) / 500, 10]);
    closeAll(globals.value("_ScreenParams"), [1280, 720, 1 + 1 / 1280, 1 + 1 / 720]);

    // The matrices are the globals' own: moving the camera afterwards changes nothing until it is set again.
    const before = [...globals.value("hlslcc_mtx4x4unity_MatrixV")];
    camera.position.set(9, 9, 9);
    camera.updateMatrixWorld(true);
    assert.deepEqual([...globals.value("hlslcc_mtx4x4unity_MatrixV")], before);
});

test("the width of the outline follows the field of view", () => {
    // The curve of the game's renderer: two keys, eased between by their slopes.
    const curve = fov => {
        const t0 = -0.013763428, v0 = 27.812466, m0 = -0.13214514, t1 = 100.923416, v1 = -0.036206245, m1 = -0.57135975;
        const dt = t1 - t0, x = (fov - t0) / dt, x2 = x * x, x3 = x2 * x;
        return (2 * x3 - 3 * x2 + 1) * v0 + (x3 - 2 * x2 + x) * dt * m0 + (-2 * x3 + 3 * x2) * v1 + (x3 - x2) * dt * m1;
    };
    const globals = new MvGlobals();
    for (const fov of [8.5, 25, 37.85, 60]) {
        globals.setCamera(new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 500), 1280, 720);
        const factor = globals.value("_SekaiOutlineFactor");
        closeAll(factor.slice(0, 2), [0.45, 1 / 19.55]);
        close(factor[2] / (fov / curve(fov)), 1, `fov ${fov}`);
        assert.equal(factor[3], 0);
    }
});

test("the time and the focus", () => {
    const globals = new MvGlobals();
    globals.setTime(30);
    assert.equal(globals.value("_SekaiGlobalEyeTime"), 30);
    assert.equal(globals.value("_PerformanceElapsedTime"), 30);
    assert.deepEqual(globals.value("_Time"), [1.5, 30, 60, 90]);
    // The distance in focus, and how blurred what is far from it is: nothing, unless told.
    globals.setFocus(4.5);
    assert.deepEqual(globals.value("_CoCParams"), [4.5, 0, 0, 0]);
    globals.setFocus(3, 0.25);
    assert.deepEqual(globals.value("_CoCParams"), [3, 0.25, 0, 0]);
});

test("the fog and the strength of all lights", () => {
    const globals = new MvGlobals();
    const settings = { fogColor: [0.2, 0.3, 0.4, 1], fogStart: 1, fogEnd: 300, intensity: 0.8 };
    globals.setGlobalSettings(settings);
    assert.deepEqual(globals.value("_SekaiFogColor"), [0.2, 0.3, 0.4, 1]);
    assert.equal(globals.value("_SekaiAllLightIntensity"), 0.8);
    // How clear the air is at a distance is the first less the distance times the second: all clear at the start of the fog, none at its end.
    const [clear, fall] = globals.value("_SekaiFogFactor");
    closeAll([clear, fall], [300 / 299, 1 / 299]);
    close(clear - fall * 1, 1);
    close(clear - fall * 300, 0);
    // A fog that does not end after it starts is none.
    globals.setGlobalSettings({ ...settings, fogStart: 50, fogEnd: 50 });
    assert.deepEqual(globals.value("_SekaiFogFactor"), [1, 0]);
    globals.setGlobalSettings({ ...settings, fogStart: 80, fogEnd: 20 });
    assert.deepEqual(globals.value("_SekaiFogFactor"), [1, 0]);
});

test("the light of the stage", () => {
    const globals = new MvGlobals();
    // Before a video sets it, the light is the one the game puts up for every video.
    assert.deepEqual(globals.value("_SekaiAmbientLightColor"), [0.503, 0.503, 0.503, 1]);
    assert.equal(globals.value("_SekaiLightIntensity"), 1);
    assert.equal(globals.value("_SekaiGlowLightIntensity"), 1);
    globals.setAmbientLight({ ambientColor: [0.1, 0.2, 0.3, 1], intensity: 0.75, glowIntensity: 0.25 });
    assert.deepEqual(globals.value("_SekaiAmbientLightColor"), [0.1, 0.2, 0.3, 1]);
    assert.equal(globals.value("_SekaiLightIntensity"), 0.75);
    assert.equal(globals.value("_SekaiGlowLightIntensity"), 0.25);
    // None of Unity's own lights is in the scene.
    assert.deepEqual(globals.value("_MainLightPosition"), [0, 0, 1, 0]);
});

test("the light all characters share", () => {
    const globals = new MvGlobals();
    globals.setDirectionalLight({ forward: new THREE.Vector3(0, -0.6, 0.8), shadowColor: [0.5, 0.6, 0.7, 1], shadowThreshold: 0.4 });
    assert.deepEqual(globals.value("_SekaiDirectionalLight"), [0, -0.6, 0.8, 0]);
    assert.deepEqual(globals.value("_WorldSpaceLightPos0"), [0, -0.6, 0.8, 0]);
    assert.deepEqual(globals.value("_SekaiShadowColor"), [0.5, 0.6, 0.7, 1]);
    assert.equal(globals.value("_SekaiShadowThreshold"), 0.4);
});

test("the lights of the characters of one place fill that place's entries", () => {
    const globals = new MvGlobals();
    globals.setCharacterAmbientLight(2, { ambientColor: [0.1, 0.2, 0.3, 1], intensity: 0.75, specularColor: [1, 1, 0.5, 1], outlineColor: [0, 0, 0.25, 1], outlineBlending: 0.5 });
    closeAll([...globals.value("_SekaiCharacterAmbientLightIntensityArray")].slice(0, 4), [0, 0, 0.75, 0]);
    closeAll([...globals.value("_SekaiCharacterAmbientLightColorArray")].slice(4, 12), [0, 0, 0, 0, 0.1, 0.2, 0.3, 1]);
    closeAll([...globals.value("_SekaiCharacterSpecularColorArray")].slice(8, 12), [1, 1, 0.5, 1]);
    closeAll([...globals.value("_SekaiCharacterOutlineColorArray")].slice(8, 12), [0, 0, 0.25, 1]);
    closeAll([...globals.value("_SekaiCharacterOutlineBlendingArray")].slice(1, 4), [0, 0.5, 0]);

    const rim = {
        direction: new THREE.Vector3(0, 3, 4), rimColor: [1, 0.5, 0.25, 1], range: 9, edgeSmoothness: 0.001, emission: 0.2, lightInfluence: 0.5,
        useShadowColor: false, shadowRimColor: [0, 0, 1, 1], shadowSharpness: 0.3,
    };
    globals.setCharacterRimLight(11, rim);
    closeAll([...globals.value("_SekaiRimLightArray")].slice(44), [0, 0.6, 0.8, 0]);
    closeAll([...globals.value("_SekaiRimLightColorArray")].slice(44), [1, 0.5, 0.25, 1]);
    // Without a colour of its own, the rim in shadow has the colour of the rim in light.
    closeAll([...globals.value("_SekaiShadowRimLightColorArray")].slice(44), [1, 0.5, 0.25, 1]);
    // The influence of the light goes from gamma to linear.
    closeAll([...globals.value("_SekaiRimLightFactor")].slice(44), [9, 0.2, 0.001, ((0.5 + 0.055) / 1.055) ** 2.4]);
    close(globals.value("_SekaiRimLightShadowSharpnessArray")[11], 0.3);
    globals.setCharacterRimLight(11, { ...rim, useShadowColor: true, lightInfluence: 0.04 });
    closeAll([...globals.value("_SekaiShadowRimLightColorArray")].slice(44), [0, 0, 1, 1]);
    close(globals.value("_SekaiRimLightFactor")[47], 0.04 / 12.92);
    globals.setCharacterRimLight(11, { ...rim, lightInfluence: 1 });
    close(globals.value("_SekaiRimLightFactor")[47], 1);
    // The other places are untouched.
    assert.ok([...globals.value("_SekaiRimLightColorArray")].slice(0, 44).every(value => value === 0));
});
