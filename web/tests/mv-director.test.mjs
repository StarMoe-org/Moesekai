/**
 * Evaluating a timeline at a time (src/lib/mv/core/director.ts): which clips play, at what time
 * of their own and with what weight; the layers of an animation track; clip boundaries.
 * The expected values follow Unity's Timeline rules, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-director.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvDirector, activationOf, clipLocalTime, clipPlays, clipWeight } from "../src/lib/mv/core/director.ts";
import { parseTimeline } from "../src/lib/mv/core/timeline.ts";
import {
    ACTIVATION_ASSET, ACTIVATION_TRACK, ANIMATION_TRACK, DOF_CLIP, DOF_TRACK, MESH_OFF_CLIP, MESH_OFF_TRACK, TimelineBuilder,
} from "./mv-helpers.mjs";

const HOLD = 1, LOOP = 2, PING_PONG = 3, CONTINUE = 4;
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ""} ${actual} != ${expected}`);

/** A director of the tracks `build` makes, with one more track that keeps the timeline going for `length` seconds. */
function direct(build, length = 40) {
    const b = new TimelineBuilder();
    const tracks = build(b);
    const filler = b.track(DOF_TRACK, "filler", { clips: [b.clip({ start: 0, duration: length, asset: b.asset(DOF_CLIP) })] });
    return new MvDirector(parseTimeline(b.document([...tracks, filler])));
}

/** The clips of an output's layer that play, as `[name, weight, time]`. */
function playing(director, name, layer = 0) {
    const mixer = director.named(name)[0].layers[layer];
    return [...mixer.active.subarray(0, mixer.activeCount)].map(i => [mixer.clips[i].name, mixer.weights[i], mixer.times[i]]);
}

test("the time of a clip's asset follows the clip's start, speed and offset", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "A", {
            clips: [
                b.animation("moving", { start: 6, duration: 10, clipIn: 0.5, timeScale: 2 }),
                b.animation("frozen", { start: 20, duration: 10, clipIn: 0.25, timeScale: 0.0001 }),
            ],
        }),
        b.track(DOF_TRACK, "Dof", { clips: [b.clip({ name: "dof", start: 6, duration: 10, clipIn: 1, timeScale: 3, asset: b.asset(DOF_CLIP) })] }),
    ]);
    director.evaluate(8);
    assert.deepEqual(playing(director, "A"), [["moving", 1, 4.5]]);
    assert.deepEqual(playing(director, "Dof"), [["dof", 1, 2]], "an asset that supports neither runs at the timeline's speed from 0");
    const [a] = director.named("A");
    assert.deepEqual([a.weight, [...a.layerWeights], a.animation], [1, [1], true]);
    assert.equal(director.named("Dof")[0].weight, 1);

    // A clip slowed to the limit moves a thousandth of a second per second: a still.
    director.evaluate(25);
    const [[name, weight, time]] = playing(director, "A");
    assert.deepEqual([name, weight], ["frozen", 1]);
    near(time, 0.255);
    director.evaluate(29.9);
    near(playing(director, "A")[0][2], 0.2599);
    // What stopped keeps the time it stopped at.
    assert.equal(director.named("A")[0].layers[0].times[0], 4.5);
});

test("a clip that holds is extended over the gaps around it, and a gap nothing covers leaves the default", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "first", {
            clips: [b.animation("x", { start: 2, duration: 2, pre: HOLD, post: HOLD }), b.animation("y", { start: 7, duration: 2, pre: HOLD })],
        }),
        b.track(ANIMATION_TRACK, "second", {
            clips: [b.animation("p", { start: 2, duration: 2 }), b.animation("q", { start: 7, duration: 2, pre: HOLD })],
        }),
    ]);
    const at = (time, name) => { director.evaluate(time); return playing(director, name); };
    assert.deepEqual(at(1, "first"), [["x", 1, 0]], "held at its first moment before it starts");
    assert.deepEqual(at(3, "first"), [["x", 1, 1]]);
    assert.deepEqual(at(5.5, "first"), [["x", 1, 2]], "held at its last moment after it ends");
    assert.deepEqual(at(7, "first"), [["y", 1, 0]]);
    assert.deepEqual(at(9.5, "first"), [], "y does not continue after its end");
    assert.deepEqual([director.named("first")[0].weight, [...director.named("first")[0].layerWeights]], [0, [0]]);

    assert.deepEqual(at(1, "second"), []);
    assert.deepEqual(at(3.5, "second"), [["p", 1, 1.5]]);
    assert.deepEqual(at(5, "second"), [["q", 1, 0]], "q is extended back to the end of p");
    assert.equal(director.named("second")[0].weight, 1);
});

test("a clip extended as a loop starts again, and one that turns back runs backwards", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "loop", { clips: [b.animation("l", { start: 2, duration: 2, post: LOOP, timeScale: 2, clipIn: 0.1 })] }),
        b.track(ANIMATION_TRACK, "pingpong", { clips: [b.animation("pp", { start: 2, duration: 2, post: PING_PONG })] }),
        b.track(ANIMATION_TRACK, "before", { clips: [b.animation("pre", { start: 10, duration: 4, pre: LOOP })] }),
        b.track(ANIMATION_TRACK, "back", { clips: [b.animation("pre", { start: 10, duration: 4, pre: PING_PONG })] }),
        b.track(ANIMATION_TRACK, "on", { clips: [b.animation("c", { start: 2, duration: 2, post: CONTINUE })] }),
    ]);
    const time = (at, name) => { director.evaluate(at); return playing(director, name)[0][2]; };
    // 5.5 seconds after the start of a clip of 2: 1.5 into its third run, at twice the speed, from 0.1.
    near(time(7.5, "loop"), 1.5 * 2 + 0.1);
    near(time(3, "loop"), 1 * 2 + 0.1, "inside the clip");
    near(time(5, "pingpong"), 1, "one second past the end, on the way back");
    near(time(6.5, "pingpong"), 0.5, "forward again");
    near(time(7, "before"), 1, "three seconds before the start is one second into the run before");
    near(time(7, "back"), 3);
    near(time(7, "on"), 5, "runs on past its end");
});

test("the weight of a clip follows its eases; an animation track brings the weights of a layer to 1", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "eased", { clips: [b.animation("e", { start: 10, duration: 10, easeIn: 1, easeOut: 2 })] }),
        b.track(MESH_OFF_TRACK, "MeshOff", { clips: [b.clip({ name: "m", start: 10, duration: 10, easeIn: 1, easeOut: 2, asset: b.asset(MESH_OFF_CLIP) })] }),
        b.track(DOF_TRACK, "Dof", { clips: [b.clip({ name: "d", start: 10, duration: 10, easeIn: 1, easeOut: 2, asset: b.asset(DOF_CLIP) })] }),
    ]);
    const eased = director.named("eased")[0].layers[0].clips[0];
    const expected = [[10, 0], [10.25, 0.15625], [10.5, 0.5], [11, 1], [15, 1], [18, 1], [18.5, 0.84375], [19, 0.5], [19.75, 0.04296875]];
    for (const [time, weight] of expected) {
        assert.equal(clipWeight(eased, time), weight, `the clip at ${time}`);
        director.evaluate(time);
        // The game's own mixers read the weight as the clip gives it.
        assert.deepEqual(playing(director, "MeshOff"), [["m", weight, time - 10]], `a track of the game at ${time}`);
        assert.deepEqual(playing(director, "Dof"), [["d", 1, time - 10]], "a clip that does not blend has all its weight");
        // On an animation track the clip gets the whole layer, and the output keeps what the clip gave.
        const output = director.named("eased")[0];
        assert.deepEqual(playing(director, "eased"), [["e", weight === 0 ? 0 : 1, time - 10]], `the layer at ${time}`);
        assert.deepEqual([output.weight, [...output.layerWeights]], [weight, [weight === 0 ? 0 : 1]], `the output at ${time}`);
    }
});

test("two clips that blend into each other share the weight", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "blend", {
            clips: [b.animation("u", { start: 0, duration: 6, blendOut: 2 }), b.animation("v", { start: 4, duration: 6, blendIn: 2 })],
        }),
    ]);
    director.evaluate(3);
    assert.deepEqual(playing(director, "blend"), [["u", 1, 3]]);
    director.evaluate(4.5);
    assert.deepEqual(playing(director, "blend"), [["u", 0.84375, 4.5], ["v", 0.15625, 0.5]]);
    director.evaluate(5);
    assert.deepEqual(playing(director, "blend"), [["u", 0.5, 5], ["v", 0.5, 1]]);
    assert.deepEqual([director.named("blend")[0].weight, [...director.named("blend")[0].layerWeights]], [1, [1]]);
    director.evaluate(7);
    assert.deepEqual(playing(director, "blend"), [["v", 1, 3]]);
});

test("where a clip is extended it has the weight of the end it is extended from", () => {
    const director = direct(b => [
        b.track(ANIMATION_TRACK, "in", { clips: [b.animation("i", { start: 5, duration: 5, pre: HOLD, post: HOLD, easeIn: 1 })] }),
        b.track(ANIMATION_TRACK, "out", { clips: [b.animation("o", { start: 5, duration: 5, pre: HOLD, post: HOLD, easeOut: 1 })] }),
    ]);
    director.evaluate(3);
    assert.deepEqual(playing(director, "in"), [["i", 0, 0]], "before a clip that eases in there is nothing of it yet");
    assert.equal(director.named("in")[0].weight, 0);
    assert.deepEqual(playing(director, "out"), [["o", 1, 0]]);
    director.evaluate(20);
    assert.deepEqual(playing(director, "in"), [["i", 1, 5]]);
    assert.deepEqual(playing(director, "out"), [["o", 0, 5]], "after a clip that eases out nothing of it is left");
});

test("a track that overrides takes its weight from the track below it", () => {
    const gaps = direct(b => {
        const override = b.track(ANIMATION_TRACK, "Override 0", { clips: [b.animation("o", { start: 5, duration: 5, easeIn: 1, easeOut: 1 })] });
        return [b.track(ANIMATION_TRACK, "MainCamera", {
            clips: [b.animation("m1", { start: 0, duration: 4 }), b.animation("m2", { start: 12, duration: 8 })], children: [override],
        })];
    });
    const state = (director, time) => {
        director.evaluate(time);
        const output = director.named("MainCamera")[0];
        return [output.weight, [...output.layerWeights], playing(director, "MainCamera", 0).map(([name, weight]) => [name, weight]),
            playing(director, "MainCamera", 1).map(([name, weight]) => [name, weight])];
    };
    assert.equal(gaps.outputs.length, 2, "the overriding track has no output of its own");
    assert.deepEqual(state(gaps, 2), [1, [1, 0], [["m1", 1]], []]);
    assert.deepEqual(state(gaps, 4.5), [0, [0, 0], [], []], "nothing plays: the object has its default");
    // Half way into its ease the override is alone: it gets the whole layer, the layer the whole output, and the output half the result.
    assert.deepEqual(state(gaps, 5.5), [0.5, [0, 1], [], [["o", 1]]]);
    assert.deepEqual(state(gaps, 7), [1, [0, 1], [], [["o", 1]]]);
    assert.deepEqual(state(gaps, 13), [1, [1, 0], [["m2", 1]], []]);

    const covered = direct(b => {
        const override = b.track(ANIMATION_TRACK, "Override 0", { clips: [b.animation("o", { start: 5, duration: 5, easeIn: 1, easeOut: 1 })] });
        return [b.track(ANIMATION_TRACK, "MainCamera", { clips: [b.animation("m", { start: 0, duration: 20 })], children: [override] })];
    });
    // Over a track that plays, the override comes in with its own weight.
    assert.deepEqual(state(covered, 5.5), [1, [1, 0.5], [["m", 1]], [["o", 1]]]);
    assert.deepEqual(state(covered, 7), [1, [1, 1], [["m", 1]], [["o", 1]]]);
    assert.deepEqual(state(covered, 9.75), [1, [1, 0.15625], [["m", 1]], [["o", 1]]]);
    assert.deepEqual(state(covered, 11), [1, [1, 0], [["m", 1]], []]);
});

test("a clip plays from the tick of its start up to the tick of its end", () => {
    const director = direct(b => [
        b.track(DOF_TRACK, "Dof", { clips: [b.clip({ name: "d", start: 1, duration: 1, asset: b.asset(DOF_CLIP) })] }),
    ]);
    const clip = director.named("Dof")[0].layers[0].clips[0];
    const plays = time => { director.evaluate(time); return playing(director, "Dof").length === 1; };
    // Times are compared in ticks of a picosecond, rounded to the nearest.
    assert.equal(plays(1 - 6e-13), false);
    assert.equal(plays(1 - 4e-13), true, "less than half a tick before the start is the start");
    assert.ok(Math.abs(director.named("Dof")[0].layers[0].times[0]) < 1e-12);
    assert.equal(plays(1), true);
    assert.equal(plays(2 - 6e-13), true);
    assert.equal(plays(2 - 4e-13), false, "less than half a tick before the end is the end");
    assert.equal(plays(2), false);
    assert.deepEqual([0.5, 1, 1.5, 2].map(time => clipPlays(clip, time)), [false, true, true, false]);
    assert.equal(clipLocalTime(clip, 1.25), 0.25);
});

test("an activation track is on while a clip plays", () => {
    const director = direct(b => [
        b.track(ACTIVATION_TRACK, "Character0_insert", {
            clips: [
                b.clip({ start: 3, duration: 2, easeIn: 1, asset: b.asset(ACTIVATION_ASSET) }),
                b.clip({ start: 8, duration: 1, asset: b.asset(ACTIVATION_ASSET) }),
            ],
        }),
    ]);
    const output = director.named("Character0_insert")[0];
    const on = time => { director.evaluate(time); return output.playing; };
    assert.deepEqual([2.9, 3, 4.99, 5, 7, 8.5, 9].map(on), [false, true, true, false, false, true, false]);
    director.evaluate(3);
    assert.equal(output.layers[0].weights[0], 1, "an activation clip does not blend");
});

test("when its timeline has played, an activation track leaves its object as its post-playback state says", () => {
    // A clip from 2 to 6, on a timeline that plays for `length` seconds.
    const track = (after, length, initial = false) => {
        const director = direct(b => [b.track(ACTIVATION_TRACK, "Character0", {
            clips: [b.clip({ start: 2, duration: 4, asset: b.asset(ACTIVATION_ASSET) })], fields: after === undefined ? {} : { m_PostPlaybackState: after },
        })], length);
        const output = director.named("Character0")[0];
        return time => { director.evaluate(time); return activationOf(output, director.ended, initial); };
    };
    const ACTIVE = 0, INACTIVE = 1, REVERT = 2, LEAVE = 3;
    assert.deepEqual([1, 3, 7, 9.99, 10, 12].map(track(LEAVE, 10, true)), [false, true, false, false, false, false], "left as the end found it: gone");
    assert.deepEqual([1, 3, 5.99, 6, 8].map(track(LEAVE, 6)), [false, true, true, true, true], "left as the end found it: there");
    assert.deepEqual([1, 3, 6, 8].map(track(undefined, 6)), [false, true, true, true], "a track that does not say leaves it");
    assert.deepEqual([7, 9.99, 10, 12].map(track(ACTIVE, 10)), [false, false, true, true]);
    assert.deepEqual([3, 5.99, 6, 8].map(track(INACTIVE, 6, true)), [true, true, false, false]);
    assert.deepEqual([3, 7, 10, 12].map(track(REVERT, 10, true)), [true, false, true, true], "as it was before the timeline: there");
    assert.deepEqual([3, 5.99, 6, 8].map(track(REVERT, 6, false)), [true, true, false, false], "as it was before the timeline: gone");
});

test("a clip without a playable never plays, and a time outside the timeline is brought into it", () => {
    const b = new TimelineBuilder();
    const track = b.track(ANIMATION_TRACK, "A", {
        clips: [b.clip({ name: "empty", start: 0, duration: 5, asset: b.animationAsset(null), pre: HOLD, post: HOLD }), b.animation("a", { start: 5, duration: 5 })],
    });
    const same = b.track(ANIMATION_TRACK, "A", { clips: [b.animation("other", { start: 0, duration: 3 })] });
    const director = new MvDirector(parseTimeline(b.document([track, same])));
    assert.equal(Number.isNaN(director.time), true);
    assert.equal(director.named("A").length, 2, "tracks of one name are bound to the same object");
    director.evaluate(2);
    assert.deepEqual(playing(director, "A"), []);
    assert.equal(director.named("A")[0].weight, 0);
    assert.deepEqual(playing(director, "A", 0), []);
    assert.deepEqual([...director.named("A")[1].layers[0].weights], [1]);

    // Past the end the timeline has stopped at its last moment, where its last clip still plays.
    director.evaluate(1e9);
    assert.equal(director.time, director.timeline.duration);
    assert.ok(director.time < 10 && 10 - director.time < 2e-12);
    assert.equal(playing(director, "A")[0][0], "a");
    for (const time of [-5, NaN]) {
        director.evaluate(time);
        assert.equal(director.time, 0);
    }
    assert.deepEqual(director.named("nobody"), []);
});
