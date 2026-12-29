/**
 * What a draw hands the context (src/lib/mv/gl/bindings.ts, src/lib/mv/gl/program.ts): the
 * program, the textures and the uniforms, and of these only what the draws before left otherwise.
 * Run with: node --experimental-strip-types --test tests/mv-bindings.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvBindings } from "../src/lib/mv/gl/bindings.ts";
import { MvProgram } from "../src/lib/mv/gl/program.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { recordingContext } from "./mv-helpers.mjs";

/**
 * A context that links any program and says it declares `uniforms` (`{ name, type, size, block,
 * offset, stride }`) and blocks of `blocks` bytes. Constants are their names; every other call is recorded.
 */
function programContext(uniforms, blocks = []) {
    const calls = [];
    let buffers = 0;
    const fixed = {
        calls,
        createShader: () => ({}),
        getShaderParameter: () => true,
        createProgram: () => ({ program: true }),
        getProgramParameter: (_program, name) => (name === "LINK_STATUS" ? true : name === "ACTIVE_UNIFORMS" ? uniforms.length : name === "ACTIVE_UNIFORM_BLOCKS" ? blocks.length : 0),
        getActiveUniforms: (_program, indices, name) => indices.map(i => (name === "UNIFORM_BLOCK_INDEX" ? uniforms[i].block ?? -1 : name === "UNIFORM_OFFSET" ? uniforms[i].offset ?? -1 : uniforms[i].stride ?? 0)),
        getActiveUniformBlockParameter: (_program, index) => blocks[index],
        createBuffer: () => ({ buffer: ++buffers }),
        getActiveUniform: (_program, i) => ({ name: uniforms[i].name, type: uniforms[i].type, size: uniforms[i].size ?? 1 }),
        getUniformLocation: (_program, name) => `at ${name}`,
    };
    return new Proxy(fixed, {
        get(target, key) {
            if (key in target) return target[key];
            if (typeof key !== "string") return undefined;
            if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
            return (...args) => { calls.push([key, ...args.map(arg => (ArrayBuffer.isView(arg) ? Array.from(arg) : arg))]); };
        },
    });
}

/** A source of uniforms that reads `values` and `textures`, both by name. */
const sourceOf = (values, textures = {}) => ({ value: name => values[name], texture: name => textures[name] ?? null });

const UNIFORMS = [
    { name: "_Scale", type: "FLOAT" },
    { name: "_Tint", type: "FLOAT_VEC4" },
    { name: "_MainTex", type: "SAMPLER_2D" },
    { name: "_Color", type: "FLOAT_VEC4", block: 0, offset: 0 },
    { name: "_Count", type: "INT", block: 0, offset: 16 },
];

function built(uniforms = UNIFORMS, blocks = [32]) {
    const gl = programContext(uniforms, blocks);
    const program = MvProgram.build(gl, "test", "", "", new MvStats());
    gl.calls.length = 0;
    return { gl, program, bindings: new MvBindings(gl), stats: new MvStats() };
}

const names = calls => calls.map(call => call[0]);

test("the first draw of a program sets everything, zeros included", () => {
    const { gl, program, bindings, stats } = built();
    program.use(bindings);
    program.apply(sourceOf({ _Scale: 0, _Tint: [1, 2, 3, 4], _Color: [0.5, 0, 0, 1], _Count: 3 }, { _MainTex: "skin" }), stats, bindings);
    assert.deepEqual(names(gl.calls), ["useProgram", "bindBuffer", "bufferData", "bindBufferBase", "uniform1fv", "uniform4fv", "activeTexture", "bindTexture"]);
    assert.deepEqual(gl.calls[4], ["uniform1fv", "at _Scale", [0]]);
    assert.deepEqual(gl.calls[5], ["uniform4fv", "at _Tint", [1, 2, 3, 4]]);
    assert.deepEqual(gl.calls[7], ["bindTexture", "TEXTURE_2D", "skin"]);
});

test("a draw like the one before it hands the context nothing", () => {
    const { gl, program, bindings, stats } = built();
    const source = sourceOf({ _Scale: 2, _Tint: [1, 2, 3, 4], _Color: [0.5, 0, 0, 1], _Count: 3 }, { _MainTex: "skin" });
    program.use(bindings);
    program.apply(source, stats, bindings);
    gl.calls.length = 0;
    program.use(bindings);
    program.apply(source, stats, bindings);
    assert.deepEqual(gl.calls, []);
});

test("only what is other than the last time is handed over", () => {
    const { gl, program, bindings, stats } = built();
    const values = { _Scale: 2, _Tint: [1, 2, 3, 4], _Color: [0.5, 0, 0, 1], _Count: 3 };
    program.use(bindings);
    program.apply(sourceOf(values, { _MainTex: "skin" }), stats, bindings);
    gl.calls.length = 0;
    program.apply(sourceOf({ ...values, _Tint: [1, 2, 3, 5] }, { _MainTex: "skin" }), stats, bindings);
    assert.deepEqual(gl.calls, [["uniform4fv", "at _Tint", [1, 2, 3, 5]]]);
    gl.calls.length = 0;
    // A member of the block: the buffer is filled again and stays where it is bound.
    program.apply(sourceOf({ ...values, _Tint: [1, 2, 3, 5], _Count: 4 }, { _MainTex: "skin" }), stats, bindings);
    assert.deepEqual(names(gl.calls), ["bindBuffer", "bufferData"]);
    gl.calls.length = 0;
    program.apply(sourceOf({ ...values, _Tint: [1, 2, 3, 5], _Count: 4 }, { _MainTex: "hair" }), stats, bindings);
    assert.deepEqual(gl.calls, [["bindTexture", "TEXTURE_2D", "hair"]]);
});

test("values are compared as they are stored: 0 and -0 differ, a NaN is itself", () => {
    const { gl, program, bindings, stats } = built([{ name: "_Scale", type: "FLOAT" }], []);
    program.apply(sourceOf({ _Scale: 0 }), stats, bindings);
    gl.calls.length = 0;
    program.apply(sourceOf({ _Scale: -0 }), stats, bindings);
    assert.equal(gl.calls.length, 1);
    assert.ok(Object.is(gl.calls[0][2][0], -0));
    program.apply(sourceOf({ _Scale: NaN }), stats, bindings);
    gl.calls.length = 0;
    program.apply(sourceOf({ _Scale: NaN }), stats, bindings);
    assert.deepEqual(gl.calls, []);
});

test("the values stay with their program when another one draws in between", () => {
    const first = built();
    const gl = first.gl, bindings = first.bindings, stats = first.stats;
    const second = MvProgram.build(gl, "other", "", "", new MvStats());
    const source = sourceOf({ _Scale: 2, _Tint: [1, 2, 3, 4], _Color: [0.5, 0, 0, 1], _Count: 3 }, { _MainTex: "skin" });
    bindings.forget();
    first.program.use(bindings);
    first.program.apply(source, stats, bindings);
    second.use(bindings);
    second.apply(source, stats, bindings);
    gl.calls.length = 0;
    first.program.use(bindings);
    first.program.apply(source, stats, bindings);
    // The program and its block are bound again; its uniforms, its buffer and the texture are as they were left.
    assert.deepEqual(names(gl.calls), ["useProgram", "bindBufferBase"]);
});

test("bindings: what is bound is not bound again", () => {
    const gl = recordingContext();
    const bindings = new MvBindings(gl);
    bindings.use("a");
    bindings.use("a");
    bindings.use("b");
    assert.deepEqual(gl.calls, [["useProgram", "a"], ["useProgram", "b"]]);
    gl.calls.length = 0;
    bindings.texture(0, gl.TEXTURE_2D, "skin");
    bindings.texture(0, gl.TEXTURE_2D, "skin");
    bindings.texture(1, gl.TEXTURE_2D, "skin");
    // Another kind of texture on the same unit is a place of its own, and the unit is active already.
    bindings.texture(1, gl.TEXTURE_CUBE_MAP, "sky");
    bindings.texture(0, gl.TEXTURE_2D, "skin");
    assert.deepEqual(gl.calls, [
        ["activeTexture", "TEXTURE00"], ["bindTexture", "TEXTURE_2D", "skin"],
        ["activeTexture", "TEXTURE01"], ["bindTexture", "TEXTURE_2D", "skin"],
        ["bindTexture", "TEXTURE_CUBE_MAP", "sky"],
    ]);
    gl.calls.length = 0;
    bindings.block(0, "x");
    bindings.block(0, "x");
    bindings.block(1, "x");
    assert.deepEqual(gl.calls, [["bindBufferBase", "UNIFORM_BUFFER", 0, "x"], ["bindBufferBase", "UNIFORM_BUFFER", 1, "x"]]);
});

test("bindings: no texture is bound where nothing is known, and everything again once forgotten", () => {
    const gl = recordingContext();
    const bindings = new MvBindings(gl);
    bindings.texture(2, gl.TEXTURE_2D, null);
    assert.deepEqual(gl.calls, [["activeTexture", "TEXTURE02"], ["bindTexture", "TEXTURE_2D", null]]);
    bindings.use("a");
    bindings.block(0, "x");
    bindings.forget();
    gl.calls.length = 0;
    bindings.use("a");
    bindings.texture(2, gl.TEXTURE_2D, null);
    bindings.block(0, "x");
    assert.deepEqual(gl.calls, [["useProgram", "a"], ["activeTexture", "TEXTURE02"], ["bindTexture", "TEXTURE_2D", null], ["bindBufferBase", "UNIFORM_BUFFER", 0, "x"]]);
});
