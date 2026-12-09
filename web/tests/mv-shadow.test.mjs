/**
 * The shadows of the performers on the floor (src/lib/mv/core/shadow.ts) and the materials a
 * timeline keeps for them (readTimelineMaterial, src/lib/mv/core/material.ts). The expected values
 * follow the game's `CharacterCrossShadow`, `CharacterDirectionalShadow` and the mixer of its
 * `CharacterShadowTrack`, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-shadow.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { readTimelineMaterial } from "../src/lib/mv/core/material.ts";
import {
    MV_SHADOW_TOES, directionalShadowAlpha, directionalShadowPlace, readShadowClip, shadowFade, shadowMix, shadowPaths,
} from "../src/lib/mv/core/shadow.ts";

const close = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} is not ${expected}`);

/** A mixer whose inputs weigh `weights`, those above nothing being active. */
function mixer(weights) {
    const active = weights.flatMap((weight, input) => (weight > 0 ? [input] : []));
    return { weights, active, activeCount: active.length };
}

/** A clip of a shadow track as a timeline has it, from `start` to `end`, its template's data `data`. */
function clip(start, end, data) {
    return { start, end, asset: { fields: { template: { data } } } };
}

test("the nodes of a performer's shadows are named after its position and the toes", () => {
    assert.deepEqual(MV_SHADOW_TOES, ["Left_Toe", "Right_Toe"]);
    assert.deepEqual(shadowPaths(3), {
        root: "CharacterShadow3",
        toes: [
            { toe: "CharacterShadow3/Left_Toe", cross: "CharacterShadow3/Left_Toe/CharacterCrossShadow", directional: "CharacterShadow3/Left_Toe/CharacterDirectionalShadow" },
            { toe: "CharacterShadow3/Right_Toe", cross: "CharacterShadow3/Right_Toe/CharacterCrossShadow", directional: "CharacterShadow3/Right_Toe/CharacterDirectionalShadow" },
        ],
    });
});

test("a shadow fades out over the first 0.2 metres a toe rises", () => {
    assert.equal(shadowFade(0), 1);
    close(shadowFade(0.05), 0.75, "a quarter of the way up");
    close(shadowFade(0.1), 0.5, "half way up");
    assert.equal(shadowFade(0.2), 0);
    assert.equal(shadowFade(1), 0);
    // Below where it starts to fade, all of it; Unity's `Mathf.Min` gives 1 for a height that is not a number.
    assert.equal(shadowFade(-0.3), 1);
    assert.equal(shadowFade(Number.NaN), 0);
});

test("a cast shadow points away from the light and is pushed along it as the toe rises", () => {
    // The toe 5 metres from the light, along (0.6, 0.8); the shadow 2 metres long; the performer 1 metre tall.
    const toe = [3, 0.51, 4];
    const adjusted = directionalShadowPlace(toe, [0, 0], 2, true, 1);
    assert.deepEqual(adjusted, { x: 3, z: 4, forwardX: 0.6, forwardZ: 0.8 });
    // Pushed by 2 × (0.51 − 0.01) / 1 = 1 metre.
    const pushed = directionalShadowPlace(toe, [0, 0], 2, false, 1);
    close(pushed.x, 3.6, "x");
    close(pushed.z, 4.8, "z");
    // A toe on the floor is not pushed at all.
    const grounded = directionalShadowPlace([3, 0.01, 4], [0, 0], 2, false, 1);
    close(grounded.x, 3, "x on the floor");
    close(grounded.z, 4, "z on the floor");
    // Without a light, or right at it, the shadow points along z.
    assert.deepEqual(directionalShadowPlace([3, 0.01, 4], null, 2, true, 1), { x: 3, z: 4, forwardX: 0, forwardZ: 1 });
    assert.deepEqual(directionalShadowPlace([3, 0.01, 4], [3, 4], 2, true, 1), { x: 3, z: 4, forwardX: 0, forwardZ: 1 });
});

test("a clip of a shadow track is read from its template, with the game's defaults for what it lacks", () => {
    assert.deepEqual(readShadowClip(clip(1, 2, {
        width: 0.34, height: 0.2, color: { r: 0, g: 0.5, b: 0, a: 0.25 }, material: { $ref: 135 }, isAdjustShadow: 1,
    })), { start: 1, end: 2, width: 0.34, height: 0.2, color: [0, 0.5, 0, 0.25], material: 135, adjust: true });
    assert.deepEqual(readShadowClip(clip(3, 4, { material: null })), { start: 3, end: 4, width: 1, height: 1, color: [0, 0, 0, 1], material: -1, adjust: false });
    assert.deepEqual(readShadowClip({ start: 5, end: 6 }), { start: 5, end: 6, width: 1, height: 1, color: [0, 0, 0, 1], material: -1, adjust: false });
});

test("a shadow track adds its clips by their weights, and casts the shadows while a clip plays", () => {
    const clips = [
        readShadowClip(clip(0, 10, { width: 1, height: 2, color: { r: 1, g: 0, b: 0, a: 1 }, material: { $ref: 7 }, isAdjustShadow: 0 })),
        readShadowClip(clip(9, 20, { width: 3, height: 4, color: { r: 0, g: 0, b: 1, a: 0.5 }, material: { $ref: 8 }, isAdjustShadow: 1 })),
    ];
    // Mid-way through the blend: the second weighs more, and started last.
    const blended = shadowMix(clips, mixer([0.25, 0.75]), 9.5);
    assert.equal(blended.directional, true);
    close(blended.width, 2.5, "width");
    close(blended.height, 3.5, "height");
    assert.deepEqual(blended.color, [0.25, 0, 0.75, 0.625]);
    assert.equal(blended.adjust, true);
    assert.equal(blended.started, 1);
    // The heavier decides whether the shadow is adjusted.
    assert.equal(shadowMix(clips, mixer([0.75, 0.25]), 9.5).adjust, false);
    // A clip plays to its end, that included.
    assert.equal(shadowMix(clips, mixer([0, 1]), 20).directional, true);
    // After the last, no clip plays: crosses, the material of the last kept.
    const after = shadowMix(clips, mixer([0, 0]), 25);
    assert.deepEqual(after, { directional: false, width: 0, height: 0, color: [0, 0, 0, 0], adjust: false, started: 1 });
    // Before the first, nothing has started.
    assert.equal(shadowMix([clips[1]], mixer([0]), 5).started, -1);
});

test("a cast shadow fades as the toe rises from where it stood only where the track says so", () => {
    assert.equal(directionalShadowAlpha(0.5, false, 0.3, 0.1), 0.5);
    close(directionalShadowAlpha(0.5, true, 0.2, 0.1), 0.25, "half faded");
    assert.equal(directionalShadowAlpha(0.5, true, 0.05, 0.1), 0.5);
});

test("a material of a timeline's document is read with its shader, keywords, queue, values and textures", () => {
    const material = readTimelineMaterial({
        m_Shader: { $ref: 12 },
        m_ValidKeywords: ["_FOO", 3],
        m_CustomRenderQueue: 3001,
        m_SavedProperties: {
            m_TexEnvs: [
                ["_MainTex", { m_Texture: { $ref: 201 }, m_Scale: { x: 2, y: 3 }, m_Offset: { x: 0.5, y: 0.25 } }],
                ["_BumpMap", { m_Texture: null, m_Scale: { x: 1, y: 1 }, m_Offset: { x: 0, y: 0 } }],
            ],
            m_Floats: [["_Alpha", 1], ["_Cull", 2], ["_Broken", "x"]],
            m_Ints: [["_Stencil", 4]],
            m_Colors: [["_Color", { r: 1, g: 0.5, b: 0.25, a: 1 }], ["_Partial", { r: 1 }]],
        },
    });
    assert.deepEqual(material, {
        shader: 12, keywords: ["_FOO"], renderQueue: 3001,
        floats: { _Alpha: 1, _Cull: 2 }, ints: { _Stencil: 4 },
        colors: { _Color: [1, 0.5, 0.25, 1], _Partial: [1, 0, 0, 0] },
        textures: { _MainTex: { object: 201, scale: [2, 3], offset: [0.5, 0.25] }, _BumpMap: { object: -1, scale: [1, 1], offset: [0, 0] } },
    });
    assert.deepEqual(readTimelineMaterial({}), { shader: -1, keywords: [], renderQueue: -1, floats: {}, ints: {}, colors: {}, textures: {} });
});
