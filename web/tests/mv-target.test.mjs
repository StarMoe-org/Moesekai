/**
 * Where a frame is drawn (src/lib/mv/gl/target.ts): the picture of the frame before, which a
 * frame may read while it is drawn. The context is made up: it hands out numbered textures and
 * remembers what the framebuffer has.
 * Run with: node --experimental-strip-types --test tests/mv-target.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvRenderTarget } from "../src/lib/mv/gl/target.ts";

function context() {
    let made = 0;
    const calls = [];
    const gl = new Proxy({
        FRAMEBUFFER: 1, COLOR_ATTACHMENT0: 100, TEXTURE_2D: 2, FRAMEBUFFER_COMPLETE: 3, NONE: 0,
        drawingBufferWidth: 64, drawingBufferHeight: 32,
        /** What the framebuffer has for each colour, and the textures that were deleted. */
        attached: new Map(), deleted: [],
        createTexture: () => ({ texture: ++made }),
        createFramebuffer: () => ({}),
        createRenderbuffer: () => ({}),
        checkFramebufferStatus: () => 3,
        framebufferTexture2D(target, attachment, kind, texture) { this.attached.set(attachment - 100, texture); },
        deleteTexture(texture) { this.deleted.push(texture.texture); },
    }, {
        get(target, name) {
            if (name in target) return target[name];
            // Any other constant is a number of its own; any other call is noted.
            if (/^[A-Z0-9_]+$/.test(String(name))) return 1000 + String(name).length;
            return (...args) => { calls.push([name, ...args]); };
        },
    });
    return { gl, calls };
}

test("a frame is drawn to the texture that does not hold the picture before it", () => {
    const { gl } = context();
    const target = new MvRenderTarget(gl, 64, 32, 2);
    const first = gl.attached.get(0), focus = gl.attached.get(1);
    // Nobody reads the last picture: every frame is drawn to the same texture.
    target.begin([0, 0, 0]);
    target.present();
    target.begin([0, 0, 0]);
    assert.equal(gl.attached.get(0), first);
    target.present();
    // Once it is asked for there is a second texture, with nothing on it before a frame is shown.
    const empty = target.last;
    assert.notEqual(empty, first);
    assert.equal(target.last, empty);
    target.begin([0, 0, 0]);
    assert.equal(gl.attached.get(0), first);
    target.present();
    // The frame that was shown is the last picture, and the next is drawn to the other texture.
    assert.equal(target.last, first);
    target.begin([0, 0, 0]);
    assert.equal(gl.attached.get(0), empty);
    assert.equal(target.last, first);
    target.present();
    assert.equal(target.last, empty);
    target.begin([0, 0, 0]);
    assert.equal(gl.attached.get(0), first);
    // The other colours stay where they are.
    assert.equal(gl.attached.get(1), focus);
});

test("a new size makes both pictures anew", () => {
    const { gl } = context();
    const target = new MvRenderTarget(gl, 64, 32);
    const first = gl.attached.get(0), kept = target.last;
    target.begin([0, 0, 0]);
    target.present();
    target.resize(128, 64);
    assert.deepEqual(gl.deleted.sort(), [first.texture, kept.texture].sort());
    const fresh = gl.attached.get(0);
    assert.notEqual(target.last, fresh);
    // The frame after is drawn to what the framebuffer has.
    target.begin([0, 0, 0]);
    assert.equal(gl.attached.get(0), fresh);
    target.dispose();
    assert.equal(gl.deleted.length, 4);
});
