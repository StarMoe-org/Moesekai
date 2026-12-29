/**
 * How the parts of a video read side by side are waited for (src/lib/mv/core/settle.ts): where
 * one fails, every other is waited for and handed back, so that the objects it holds can be
 * released; and a part the video can be shown without is left out with a note, unless its load
 * was given up on.
 * Run with: node --experimental-strip-types --test tests/mv-settle.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvFormatError } from "../src/lib/mv/core/config.ts";
import { mvSettle, mvUnreadReason } from "../src/lib/mv/core/settle.ts";

/** A made-up part that holds something until it is released. */
class Part {
    released = false;
    dispose() {
        this.released = true;
    }
}

const later = (value, ms) => new Promise(resolve => setTimeout(() => resolve(value), ms));
const failing = (error, ms) => new Promise((_, reject) => setTimeout(() => reject(error), ms));

test("every part read is handed back, and the first failure", async () => {
    const stage = new Part(), effects = new Part();
    const error = new Error("503 stage");
    // The effects finish after the stage failed: they are waited for all the same.
    const { values, failure } = await mvSettle([failing(error, 1), later(effects, 20), later(stage, 5), failing(new Error("second"), 30)]);
    assert.deepEqual(values, [undefined, effects, stage, undefined]);
    assert.equal(failure.error, error);
    // What a load that fails does with them: nothing is left unreleased, whenever it finished.
    for (const part of values) part?.dispose();
    assert.ok(effects.released && stage.released);
});

test("without a failure every value is given in order", async () => {
    const { values, failure } = await mvSettle([later(1, 5), Promise.resolve("two"), later(null, 1)]);
    assert.deepEqual(values, [1, "two", null]);
    assert.equal(failure, null);
});

test("a part that cannot be read is left out, with why", () => {
    const document = Object.assign(new Error("mv_document:missing:x"), { reason: "missing" });
    assert.equal(mvUnreadReason(document), "missing");
    // A timeline with a clip this player cannot read, and a request that failed, are no reason to fail the video.
    assert.equal(mvUnreadReason(new MvFormatError("timeline", "track listed twice")), "format");
    assert.equal(mvUnreadReason(new Error("503 https://example.invalid/effect")), "not read");
    assert.equal(mvUnreadReason(new TypeError("Failed to fetch")), "not read");
});

test("a load that was given up on is not left out: its error goes on", () => {
    const controller = new AbortController();
    controller.abort();
    const error = new DOMException("aborted", "AbortError");
    assert.throws(() => mvUnreadReason(error, controller.signal), thrown => thrown === error);
    // Nor any other error that comes after the signal was aborted.
    assert.throws(() => mvUnreadReason(new MvFormatError("timeline", "x"), controller.signal), MvFormatError);
});
