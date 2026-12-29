/**
 * The state of a pass on a context (src/lib/mv/gl/state.ts): Unity's numbers as WebGL's calls,
 * and what of a state is not applied.
 * Run with: node --experimental-strip-types --test tests/mv-state.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvPassState, logicalBlend, unsupportedState } from "../src/lib/mv/gl/state.ts";
import { passState, recordingContext } from "./mv-helpers.mjs";

/** The calls that set `state`, with the properties a state names read from `properties`. */
function applied(state, properties = {}) {
    const gl = recordingContext();
    new MvPassState(gl).apply(state, value => (typeof value === "object" ? properties[value.property] ?? 0 : value));
    return gl.calls;
}

const has = (calls, expected) => calls.some(call => JSON.stringify(call) === JSON.stringify(expected));

test("the plain state of an opaque pass", () => {
    assert.deepEqual(applied(passState()), [
        ["enable", "CULL_FACE"], ["cullFace", "BACK"],
        ["enable", "DEPTH_TEST"], ["depthFunc", "LEQUAL"], ["depthMask", true],
        ["disable", "POLYGON_OFFSET_FILL"], ["disable", "SAMPLE_ALPHA_TO_COVERAGE"],
        ["disable", "BLEND"], ["colorMask", true, true, true, true],
        ["disable", "STENCIL_TEST"],
    ]);
});

test("culling, depth and offset", () => {
    assert.ok(has(applied(passState({ cull: 0 })), ["disable", "CULL_FACE"]));
    assert.ok(has(applied(passState({ cull: 1 })), ["cullFace", "FRONT"]));
    // A comparison that is disabled always passes, like the one that is "always".
    assert.ok(has(applied(passState({ z_test: 0 })), ["depthFunc", "ALWAYS"]));
    assert.ok(has(applied(passState({ z_test: 8 })), ["depthFunc", "ALWAYS"]));
    assert.ok(has(applied(passState({ z_test: 2 })), ["depthFunc", "LESS"]));
    assert.ok(has(applied(passState({ z_write: 0 })), ["depthMask", false]));
    const offset = applied(passState({ offset_factor: 1, offset_units: 2 }));
    assert.ok(has(offset, ["enable", "POLYGON_OFFSET_FILL"]) && has(offset, ["polygonOffset", 1, 2]));
    assert.ok(has(applied(passState({ alpha_to_mask: 1 })), ["enable", "SAMPLE_ALPHA_TO_COVERAGE"]));
});

test("blending and the colour mask", () => {
    const blend = { src: 5, dst: 10, src_alpha: 0, dst_alpha: 1, op: 0, op_alpha: 0, color_mask: 14 };
    const calls = applied(passState({ blend: [blend] }));
    assert.ok(has(calls, ["enable", "BLEND"]));
    assert.ok(has(calls, ["blendFuncSeparate", "SRC_ALPHA", "ONE_MINUS_SRC_ALPHA", "ZERO", "ONE"]));
    assert.ok(has(calls, ["blendEquationSeparate", "FUNC_ADD", "FUNC_ADD"]));
    // Alpha is bit 1, blue 2, green 4, red 8.
    assert.ok(has(calls, ["colorMask", true, true, true, false]));
    // Source over nothing is only "no blending" when it is added.
    const subtract = applied(passState({ blend: [{ ...blend, src: 1, dst: 0, src_alpha: 1, dst_alpha: 0, op: 1 }] }));
    assert.ok(has(subtract, ["enable", "BLEND"]) && has(subtract, ["blendEquationSeparate", "FUNC_SUBTRACT", "FUNC_ADD"]));
});

test("the stencil test reads the material's properties", () => {
    const named = name => ({ property: name, value: 0 });
    const stencil = {
        ref: named("_Stencil"), read_mask: named("_ReadMask"), write_mask: named("_WriteMask"),
        both: { comp: named("_StencilComp"), pass: named("_StencilOp"), fail: named("_StencilFail"), z_fail: named("_StencilZFail") },
        front: { comp: 8, pass: 0, fail: 0, z_fail: 0 }, back: { comp: 8, pass: 0, fail: 0, z_fail: 0 },
    };
    const eye = applied(passState({ stencil }), { _Stencil: 255, _ReadMask: 255, _WriteMask: 4, _StencilComp: 8, _StencilOp: 2 });
    assert.ok(has(eye, ["enable", "STENCIL_TEST"]));
    assert.ok(has(eye, ["stencilFunc", "ALWAYS", 255, 255]));
    assert.ok(has(eye, ["stencilMask", 4]));
    assert.ok(has(eye, ["stencilOp", "KEEP", "KEEP", "REPLACE"]));
    const overlay = applied(passState({ stencil }), { _Stencil: 4, _ReadMask: 4, _WriteMask: 4, _StencilComp: 3, _StencilOp: 1 });
    assert.ok(has(overlay, ["stencilFunc", "EQUAL", 4, 4]) && has(overlay, ["stencilOp", "KEEP", "KEEP", "ZERO"]));
    // Disabled, with nothing written: no test at all.
    assert.ok(has(applied(passState({ stencil }), { _StencilComp: 0 }), ["disable", "STENCIL_TEST"]));
});

test("a frame starts with every mask open", () => {
    const gl = recordingContext();
    new MvPassState(gl).reset();
    assert.deepEqual(gl.calls, [["frontFace", "CCW"], ["colorMask", true, true, true, true], ["depthMask", true], ["stencilMask", 255], ["disable", "SCISSOR_TEST"]]);
});

test("a mirrored primitive has its faces wound the other way round", () => {
    const gl = recordingContext();
    const state = new MvPassState(gl);
    state.winding(false);
    assert.deepEqual(gl.calls, []);
    state.winding(true);
    state.winding(true);
    assert.deepEqual(gl.calls, [["frontFace", "CW"]]);
    gl.calls.length = 0;
    state.winding(false);
    assert.deepEqual(gl.calls, [["frontFace", "CCW"]]);
    // The next frame starts the usual way round, and a mirrored primitive turns it again.
    state.winding(true);
    state.reset();
    gl.calls.length = 0;
    state.winding(true);
    assert.deepEqual(gl.calls, [["frontFace", "CW"]]);
});

test("what a state asks for that is not applied", () => {
    assert.deepEqual(unsupportedState(passState()), []);
    assert.deepEqual(unsupportedState(passState({ z_clip: 0 })), ["depth clamp"]);
    assert.deepEqual(unsupportedState(passState({ conservative: 1 })), ["conservative rasterization"]);
    const blend = passState().blend[0];
    assert.deepEqual(unsupportedState(passState({ blend: [blend, blend] })), ["blending by target"]);
    assert.deepEqual(unsupportedState(passState({ blend: [{ ...blend, op: 4 }] })), []);
    assert.deepEqual(unsupportedState(passState({ blend: [{ ...blend, op: 5 }] })), ["blend operation"]);
    // One a property gives is the material's to tell.
    const named = { property: "_BlendOp", value: 0 };
    assert.deepEqual(unsupportedState(passState({ blend: [{ ...blend, op: named }] })), []);
    const of = properties => value => (typeof value === "object" ? properties[value.property] ?? 0 : value);
    assert.equal(logicalBlend(passState({ blend: [{ ...blend, op: named }] }), of({ _BlendOp: 0 })), false);
    assert.equal(logicalBlend(passState({ blend: [{ ...blend, op: named }] }), of({ _BlendOp: 4 })), false);
    assert.equal(logicalBlend(passState({ blend: [{ ...blend, op: named }] }), of({ _BlendOp: 5 })), true);
    assert.equal(logicalBlend(passState({ blend: [{ ...blend, op: 5 }] }), of({})), false);
    const stencil = passState().stencil;
    assert.deepEqual(unsupportedState(passState({ stencil: { ...stencil, front: { comp: 3, pass: 0, fail: 0, z_fail: 0 } } })), ["stencil by face"]);
    assert.deepEqual(unsupportedState(passState({ stencil: { ...stencil, back: { comp: 8, pass: { property: "_Op", value: 0 }, fail: 0, z_fail: 0 } } })), ["stencil by face"]);
});

test("within a frame a pass sets only what the one before left otherwise", () => {
    const gl = recordingContext();
    const state = new MvPassState(gl);
    const plain = value => (typeof value === "object" ? 0 : value);
    state.apply(passState(), plain);
    gl.calls.length = 0;
    state.apply(passState(), plain);
    assert.deepEqual(gl.calls, []);
    // The outline of the same mesh: the other faces, and nothing else.
    state.apply(passState({ cull: 1 }), plain);
    assert.deepEqual(gl.calls, [["cullFace", "FRONT"]]);
    gl.calls.length = 0;
    state.apply(passState({ cull: 0, z_write: 0 }), plain);
    assert.deepEqual(gl.calls, [["disable", "CULL_FACE"], ["depthMask", false]]);
    gl.calls.length = 0;
    // Culling comes back with the face it had: it is not set again.
    state.apply(passState({ cull: 1, z_write: 0 }), plain);
    assert.deepEqual(gl.calls, [["enable", "CULL_FACE"]]);
});

test("the stencil reference of the next character is all that changes between two of them", () => {
    const named = name => ({ property: name, value: 0 });
    const stencil = {
        ref: named("_Stencil"), read_mask: 255, write_mask: 255,
        both: { comp: 8, pass: 2, fail: 0, z_fail: 0 }, front: { comp: 8, pass: 0, fail: 0, z_fail: 0 }, back: { comp: 8, pass: 0, fail: 0, z_fail: 0 },
    };
    const gl = recordingContext();
    const state = new MvPassState(gl);
    const of = properties => value => (typeof value === "object" ? properties[value.property] ?? 0 : value);
    state.apply(passState({ stencil }), of({ _Stencil: 1 }));
    assert.ok(has(gl.calls, ["stencilFunc", "ALWAYS", 1, 255]) && has(gl.calls, ["stencilMask", 255]) && has(gl.calls, ["stencilOp", "KEEP", "KEEP", "REPLACE"]));
    gl.calls.length = 0;
    state.apply(passState({ stencil }), of({ _Stencil: 2 }));
    assert.deepEqual(gl.calls, [["stencilFunc", "ALWAYS", 2, 255]]);
});

test("after the start of a frame nothing counts as set", () => {
    const gl = recordingContext();
    const state = new MvPassState(gl);
    const plain = value => (typeof value === "object" ? 0 : value);
    state.apply(passState(), plain);
    const first = gl.calls.slice();
    state.reset();
    gl.calls.length = 0;
    state.apply(passState(), plain);
    assert.deepEqual(gl.calls, first);
});
