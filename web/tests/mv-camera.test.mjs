/**
 * What the game's scripts work out for the main camera after its animation
 * (src/lib/mv/core/camera.ts): the field of view for the shape of the picture, and the lift for
 * the performer the camera follows. The expected values are worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-camera.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_CAMERA_ASPECT, cameraLift, verticalFieldOfView } from "../src/lib/mv/core/camera.ts";

const f = Math.fround;
/** The lifts are differences of 32-bit products near 1.5, where two such floats are 1.2e-7 apart. */
const close = (actual, expected, message, tolerance = 5e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${message ?? ""} ${actual} != ${expected}`);
const tanHalf = degrees => Math.tan(degrees * Math.PI / 360);

/** An adjustment that follows nobody, for a camera animated for a performer of 1.6 m. */
const adjustment = fields => ({ defaultHeight: 1.6, secondDefaultHeight: 0, target: -1, secondTarget: -1, targetLerp: 0, ...fields });
/** Performers by their heights, with shoes that lift nobody. */
const performers = (heights, fields = {}) => ({ heights, heelOffsets: heights.map(() => 0), defaultHeelOffsets: heights.map(() => 0), ...fields });

test("a picture of 16 to 9 or wider has the field of view of the animation", () => {
    assert.equal(MV_CAMERA_ASPECT, 16 / 9);
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [854, 480.375], [2560, 1080], [3440, 1440]]) {
        assert.equal(verticalFieldOfView(37.5, width / height), 37.5, `${width}×${height}`);
    }
    // The shapes are compared as 32-bit floats: one that differs from 16 to 9 by less than those tell apart is not narrower.
    assert.equal(verticalFieldOfView(37.5, 1.77777777), 37.5);
    assert.notEqual(verticalFieldOfView(37.5, 1.7777776), 37.5);
});

test("a narrower picture keeps what the animation shows from side to side", () => {
    for (const [fieldOfView, aspect] of [[50, 4 / 3], [26.9915, 1], [60, 9 / 16], [10, 1.5]]) {
        const adjusted = verticalFieldOfView(fieldOfView, aspect);
        assert.ok(adjusted > fieldOfView, `${fieldOfView} at ${aspect}`);
        // Half the width of the picture at a distance of 1 is the same as it was at 16 to 9.
        close(tanHalf(adjusted) * aspect, tanHalf(fieldOfView) * 16 / 9, `${fieldOfView} at ${aspect}`, 1e-12);
    }
    // By hand: tan 25° is 0.4663077, times 4/3 is 0.6217435, whose arc tangent is 31.87102°.
    close(verticalFieldOfView(50, 4 / 3), 63.74203, "50 at 4 to 3", 1e-4);
});

test("a camera that follows nobody is not lifted, nor one that follows a performer of the height it was animated for", () => {
    assert.equal(cameraLift(adjustment(), performers([1.58])), 0);
    // Exactly nothing: the game's own arithmetic is 32-bit, and so is this.
    assert.equal(cameraLift(adjustment({ target: 0 }), performers([1.6])), 0);
    assert.equal(cameraLift(adjustment({ target: 0, defaultHeight: 1.58 }), performers([1.58])), 0);
    assert.equal(cameraLift(adjustment({ target: 1, defaultHeight: 1.58 }), performers([1.7, 1.58, 1.5])), 0);
});

test("the camera is lifted by the difference at eye level, with the shoes of the performer and of the animation", () => {
    // The eyes are at 0.883 of the height: 0.883 × (1.58 - 1.6).
    const lower = cameraLift(adjustment({ target: 0 }), performers([1.58]));
    close(lower, -0.01766);
    assert.equal(lower, f(f(f(1.58) * f(0.883)) - f(f(1.6) * f(0.883))), "to the bit, as 32-bit floats give it");
    close(cameraLift(adjustment({ target: 2 }), performers([1.5, 1.6, 1.8])), 0.1766);
    // Shoes add to the share of the height: 1.5 × (0.03 + 0.883) - 1.6 × (0.02 + 0.883).
    close(cameraLift(adjustment({ target: 0 }), { heights: [1.5], heelOffsets: [0.03], defaultHeelOffsets: [0.02] }), 1.5 * 0.913 - 1.6 * 0.903);
});

test("the lift goes from the first performer the camera follows to the second", () => {
    const pair = performers([1.5, 1.7]);
    const lift = fields => cameraLift(adjustment({ target: 0, secondTarget: 1, ...fields }), pair);
    close(lift({ targetLerp: 0 }), -0.0883);
    close(lift({ targetLerp: 1 }), 0.0883);
    close(lift({ targetLerp: 0.25 }), -0.0883 + 0.1766 * 0.25);
    close(lift({ targetLerp: -3 }), -0.0883, "the share is kept between 0 and 1");
    close(lift({ targetLerp: 7 }), 0.0883);
    close(lift({ targetLerp: NaN }), -0.0883);
    // Only the second: from no lift at all.
    close(cameraLift(adjustment({ secondTarget: 1, targetLerp: 0.5 }), pair), 0.0883 / 2);
    // The second may have been animated for a height of its own.
    assert.equal(lift({ targetLerp: 1, secondDefaultHeight: 1.7 }), 0);
    close(lift({ targetLerp: 0, secondDefaultHeight: 1.7 }), -0.0883, "the first is still measured against the first height");
    // One performer as both: the height of the second counts for both.
    close(cameraLift(adjustment({ target: 0, secondTarget: 0, secondDefaultHeight: 1.4 }), pair), 0.0883);
});

test("a position that has no performer lifts nothing", () => {
    const some = performers([1.5, NaN, 1.7]);
    for (const target of [1, 3, 25, -2, -3, 0x7fc00000]) assert.equal(cameraLift(adjustment({ target }), some), 0, `position ${target}`);
    close(cameraLift(adjustment({ target: 0, secondTarget: 1, targetLerp: 0.5 }), some), -0.0883 / 2, "half way to no lift");
});

test("once performers are exchanged, a position stands for who took it", () => {
    const some = performers([1.5, 1.6, 1.7]);
    const exchanged = { ...some, standIn: position => (position === 0 ? 2 : -1) };
    close(cameraLift(adjustment({ target: 0 }), exchanged), 0.0883, "position 0 is taken by who stands at 2");
    close(cameraLift(adjustment({ target: 2 }), exchanged), 0.0883, "a position nobody took is its own");
    assert.equal(cameraLift(adjustment({ target: 1 }), exchanged), 0);
});
