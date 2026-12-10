/**
 * Requests that give up when the loading stalls (src/lib/costume3d/request.ts): nothing arriving
 * for a while, before the answer or within its body, fails the request; a slow body that keeps
 * arriving, or a request waiting while others arrive, does not.
 * Run with: node --experimental-strip-types --test tests/mv-stall.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { FetchStalledError, STALL_SECONDS, fetchUnlessStalled, isStalled } from "../src/lib/costume3d/request.ts";
import { mvUnlessUnread, mvUnreadReason } from "../src/lib/mv/core/settle.ts";

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/** Stands in for `fetch`: `answer(url, signal)` gives the response, and a request that is aborted fails with the reason, as `fetch` does. */
function serve(t, answer) {
    const asked = [];
    t.mock.method(globalThis, "fetch", (url, init = {}) => {
        asked.push({ url, signal: init.signal });
        return new Promise((resolve, reject) => {
            const signal = init.signal;
            if (signal?.aborted) return reject(signal.reason);
            signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
            Promise.resolve(answer(url, signal)).then(resolve, reject);
        });
    });
    return asked;
}

/** A body that gives `chunks` pieces, `every` milliseconds apart, and then hangs where `hang` says, failing with the abort's reason. */
function body(signal, chunks, every, hang = false) {
    let sent = 0;
    return new ReadableStream({
        async pull(out) {
            if (sent === chunks) {
                if (!hang) return out.close();
                await new Promise((resolve, reject) => {
                    if (signal.aborted) reject(signal.reason);
                    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
                });
            }
            await sleep(every);
            sent++;
            out.enqueue(new Uint8Array([sent]));
        },
    });
}

test("the requests give up after half a minute without anything arriving", () => {
    assert.equal(STALL_SECONDS, 30);
});

test("an answer that never comes fails the request as one that stalled, and aborts it", async t => {
    const asked = serve(t, () => new Promise(() => {}));
    const started = performance.now();
    const error = await fetchUnlessStalled("https://example.test/a", {}, 0.05).then(() => null, error => error);
    assert.ok(error instanceof FetchStalledError, String(error));
    assert.ok(isStalled(error));
    assert.equal(error.seconds, 0.05);
    assert.match(error.message, /example\.test\/a/);
    assert.ok(performance.now() - started >= 45);
    assert.equal(asked[0].signal.aborted, true, "the request itself is aborted");
});

test("a body that stops arriving fails as it is read", async t => {
    serve(t, (url, signal) => new Response(body(signal, 2, 5, true), { status: 200 }));
    const response = await fetchUnlessStalled("https://example.test/b", {}, 0.05);
    assert.equal(response.status, 200);
    await assert.rejects(response.arrayBuffer(), error => isStalled(error));
});

test("a slow body that keeps arriving is read whole, however long it takes", async t => {
    // Each piece takes 30 ms, the limit is 60 ms, and the whole 300 ms.
    serve(t, (url, signal) => new Response(body(signal, 10, 30), { status: 200, headers: { "content-type": "application/json" } }));
    const response = await fetchUnlessStalled("https://example.test/c", {}, 0.06);
    assert.equal(response.headers.get("content-type"), "application/json");
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...bytes], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test("a request that waits while another arrives has not stalled", async t => {
    let release;
    const waiting = new Promise(resolve => { release = resolve; });
    serve(t, (url, signal) => (url.endsWith("slow")
        ? new Response(body(signal, 8, 30), { status: 200 })
        : waiting.then(() => new Response("{}", { status: 200 }))));
    const quiet = fetchUnlessStalled("https://example.test/quiet", {}, 0.06);
    const busy = fetchUnlessStalled("https://example.test/slow", {}, 0.06).then(response => response.arrayBuffer());
    // The busy one takes 240 ms, four times the limit; the quiet one is answered once it is done.
    await busy;
    release();
    const response = await quiet;
    assert.deepEqual(await response.json(), {});
});

test("the caller's signal aborts the request with its own reason, not as a stall", async t => {
    serve(t, () => new Promise(() => {}));
    const controller = new AbortController();
    const pending = fetchUnlessStalled("https://example.test/d", { signal: controller.signal }, 5);
    controller.abort(new Error("another video"));
    await assert.rejects(pending, /another video/);
    const aborted = new AbortController();
    aborted.abort(new Error("before"));
    await assert.rejects(fetchUnlessStalled("https://example.test/e", { signal: aborted.signal }, 5), /before/);
});

test("an answer without a body, or a stand-in that is not a Response, is given as it is", async t => {
    const plain = { ok: true, status: 200, body: null, json: async () => ({ plain: true }) };
    serve(t, () => plain);
    assert.equal(await fetchUnlessStalled("https://example.test/f", {}, 0.05), plain);
    // Its timer is gone: nothing fails later.
    await sleep(80);
});

test("a failed answer, whose body is not read, is given as it came and is not aborted later", async t => {
    const asked = serve(t, () => new Response("missing", { status: 404 }));
    const response = await fetchUnlessStalled("https://example.test/i", {}, 0.05);
    assert.equal(response.status, 404);
    await sleep(100);
    assert.equal(asked[0].signal.aborted, false, "its timer is gone");
    assert.equal(await response.text(), "missing");
});

test("a part the video can be shown without fails the load where its request stalled, rather than being left out", () => {
    const stalled = new FetchStalledError("https://example.test/g", 30);
    assert.throws(() => mvUnreadReason(stalled), error => error === stalled);
    assert.equal(mvUnreadReason(new Error("404")), "not read");
    assert.equal(mvUnreadReason({ reason: "missing" }), "missing");
});

test("a shader or texture read from the client package is left out where it cannot be read, but not where its request stalled", async () => {
    const stalled = new FetchStalledError("https://example.test/h", 30);
    assert.equal(await mvUnlessUnread(Promise.reject(new Error("404"))), null);
    assert.equal(await mvUnlessUnread(Promise.resolve("shader")), "shader");
    await assert.rejects(mvUnlessUnread(Promise.reject(stalled)), error => error === stalled);
    const aborted = new AbortController();
    aborted.abort(new Error("another video"));
    await assert.rejects(mvUnlessUnread(Promise.reject(new Error("aborted")), aborted.signal), /aborted/);
});
