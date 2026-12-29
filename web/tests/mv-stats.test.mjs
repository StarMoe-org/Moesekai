/**
 * What a stage keeps for its debug panel (src/lib/mv/stats.ts): the notes of what the player
 * does not handle, and the times of its last frames.
 * Run with: node --experimental-strip-types --test tests/mv-stats.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { describeFrameTimes, MvFrameTimes, MvStats } from "../src/lib/mv/stats.ts";

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} != ${expected}`);

test("notes are kept by kind, counted, in the order they were first met", () => {
    const stats = new MvStats();
    stats.note("track", "b");
    stats.note("track", "a");
    stats.note("track", "b");
    stats.note("curve", "c");
    assert.deepEqual(stats.list("track"), ["b", "a"]);
    assert.deepEqual(stats.all(), { track: { b: 2, a: 1 }, curve: { c: 1 } });
    stats.clear("track");
    assert.deepEqual(stats.all(), { curve: { c: 1 } });
    stats.clear();
    assert.deepEqual(stats.all(), {});
});

test("the times of the last frames are averaged", () => {
    const times = new MvFrameTimes(4);
    assert.equal(times.summary(), null);
    // The first frame after a pause follows no other: it has no interval.
    times.add(null, 2, 4);
    assert.deepEqual(times.summary(), { frames: 1, interval: null, slow: null, evaluate: 2, render: 4 });
    times.add(10, 4, 6);
    times.add(30, 6, 8);
    let summary = times.summary();
    assert.equal(summary.frames, 3);
    close(summary.interval, 20);
    close(summary.slow, 30);
    close(summary.evaluate, 4);
    close(summary.render, 6);
    // Only the last four frames are kept: the first two make room.
    times.add(20, 8, 2);
    times.add(20, 2, 2);
    times.add(20, 2, 2);
    summary = times.summary();
    assert.equal(summary.frames, 4);
    close(summary.interval, 22.5);
    close(summary.slow, 30);
    close(summary.evaluate, 4.5);
    close(summary.render, 3.5);
    times.clear();
    assert.equal(times.summary(), null);
});

test("the slow frames are those 95 of 100 stay within", () => {
    const times = new MvFrameTimes(100);
    for (let i = 1; i <= 100; i++) times.add(i, 0, 0);
    close(times.summary().slow, 96);
    close(times.summary().interval, 50.5);
});

test("a summary reads as one line", () => {
    assert.equal(describeFrameTimes({ frames: 120, interval: 16.66, slow: 18.04, evaluate: 1.84, render: 2.96 }, "gpu"),
        "frame 16.7 ms (95%: 18.0) · evaluate 1.8 · draw 3.0 · skinning gpu · 120 frames");
    assert.equal(describeFrameTimes({ frames: 1, interval: null, slow: null, evaluate: 2, render: 4 }, "cpu"),
        "frame - · evaluate 2.0 · draw 4.0 · skinning cpu · 1 frames");
});
