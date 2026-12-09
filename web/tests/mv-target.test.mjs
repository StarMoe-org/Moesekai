/**
 * Where a frame is drawn (src/lib/mv/gl/target.ts): the picture of the frame before, which a
 * frame may read while it is drawn, and the colours post-processing reads. The context is made
 * up: it hands out numbered textures and remembers what the framebuffer has.
 * Run with: node --experimental-strip-types --test tests/mv-target.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvRenderTarget } from "../src/lib/mv/gl/target.ts";

function context() {
    let made = 0;
    const calls = [];
    const gl = new Proxy({
        FRAMEBUFFER: 1, COLOR_ATTACHMENT0: 100, TEXTURE_2D: 2, FRAMEBUFFER_COMPLETE: 3, NONE: 0, COLOR: 4,
        NEAREST: 11, LINEAR: 12, REPEAT: 13, CLAMP_TO_EDGE: 14, TEXTURE_MIN_FILTER: 21, TEXTURE_MAG_FILTER: 22, TEXTURE_WRAP_S: 23, TEXTURE_WRAP_T: 24,
        drawingBufferWidth: 64, drawingBufferHeight: 32,
        /** What the framebuffer has for each colour, the textures that were deleted, and how each texture is read. */
        attached: new Map(), deleted: [], read: new Map(), bound: null,
        createTexture: () => ({ texture: ++made }),
        createFramebuffer: () => ({}),
        createRenderbuffer: () => ({}),
        checkFramebufferStatus: () => 3,
        bindTexture(kind, texture) { this.bound = texture; },
        texParameteri(kind, name, value) { this.read.set(this.bound, { ...this.read.get(this.bound), [name]: value }); },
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
    const target = new MvRenderTarget(gl, 64, 32, { colors: 2 });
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

test("the colours post-processing reads are kept the way the game keeps them", () => {
    const { gl, calls } = context();
    const target = new MvRenderTarget(gl, 64, 32);
    const alone = gl.attached.get(0);
    assert.deepEqual(gl.read.get(alone), { 21: gl.LINEAR, 22: gl.LINEAR, 23: gl.CLAMP_TO_EDGE, 24: gl.CLAMP_TO_EDGE });
    assert.deepEqual([...target.texel], [1 / 64, 1 / 32, 64, 32]);

    // Three colours, read at the nearest pixel and over again past the edges: all of them are made anew.
    target.configure(3, true);
    const colors = [0, 1, 2].map(i => gl.attached.get(i));
    assert.deepEqual(gl.deleted, [alone.texture]);
    assert.equal(new Set(colors).size, 3);
    for (const color of colors) assert.deepEqual(gl.read.get(color), { 21: gl.NEAREST, 22: gl.NEAREST, 23: gl.REPEAT, 24: gl.REPEAT });
    assert.deepEqual([0, 1, 2, 5].map(i => target.texture(i)), [...colors, colors[2]]);
    // The same again changes nothing.
    target.configure(3, true);
    assert.equal(gl.attached.get(0), colors[0]);

    // Every colour is cleared to nothing, opaque; the picture to its background.
    calls.length = 0;
    target.begin([0.25, 0.5, 0.75]);
    assert.deepEqual(calls.filter(call => call[0] === "clearBufferfv").map(call => [call[2], [...call[3]]]), [[0, [0.25, 0.5, 0.75, 1]], [1, [0, 0, 0, 1]], [2, [0, 0, 0, 1]]]);

    // Back to the picture alone: the other colours are let go of.
    target.configure(1, false);
    assert.deepEqual([1, 2].map(i => gl.attached.get(i)), [null, null]);
    assert.deepEqual(gl.deleted.sort(), [alone, ...colors].map(color => color.texture).sort());
    assert.deepEqual(gl.read.get(gl.attached.get(0))[21], gl.LINEAR);
    assert.equal(target.texture(2), gl.attached.get(0));
});

test("the depth and stencil of a frame are let go once it is drawn, on the target's own framebuffer", () => {
    const { gl, calls } = context();
    const target = new MvRenderTarget(gl, 64, 32);
    calls.length = 0;
    target.invalidateDepth();
    const bound = calls.find(([name]) => name === "bindFramebuffer");
    const invalidated = calls.find(([name]) => name === "invalidateFramebuffer");
    assert.ok(bound && invalidated);
    assert.ok(calls.indexOf(bound) < calls.indexOf(invalidated));
    assert.deepEqual(invalidated[2], [gl.DEPTH_STENCIL_ATTACHMENT]);
});
