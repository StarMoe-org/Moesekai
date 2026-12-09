/**
 * Building a program in two steps (src/lib/mv/gl/program.ts): handing it to the context, and
 * asking how it came out once the context says it is done, which is what lets a context that
 * builds programs on threads of its own (`KHR_parallel_shader_compile`) do so while the page
 * goes on.
 * Run with: node --experimental-strip-types --test tests/mv-program.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvProgram, MvProgramError } from "../src/lib/mv/gl/program.ts";
import { MvStats } from "../src/lib/mv/stats.ts";

const COMPLETION_STATUS = 0x91b1;

/**
 * A context that builds programs declaring nothing. `failing` is the stage that does not
 * compile, or "link"; a program is done once `finished` holds it. Every call is recorded.
 */
function context(failing = null) {
    const calls = [];
    const finished = new Set();
    let made = 0;
    const gl = {
        calls, finished, VERTEX_SHADER: "VERTEX_SHADER", FRAGMENT_SHADER: "FRAGMENT_SHADER", COMPILE_STATUS: "COMPILE_STATUS", LINK_STATUS: "LINK_STATUS",
        createShader: type => ({ shader: ++made, type }),
        shaderSource: (shader, source) => calls.push(["shaderSource", shader.type, source]),
        compileShader: shader => calls.push(["compileShader", shader.type]),
        createProgram: () => ({ program: ++made }),
        attachShader: () => {},
        linkProgram: program => calls.push(["linkProgram", program.program]),
        deleteShader: shader => calls.push(["deleteShader", shader.type]),
        deleteProgram: program => calls.push(["deleteProgram", program.program]),
        getShaderParameter: shader => (failing === "vertex" ? shader.type !== "VERTEX_SHADER" : failing === "fragment" ? shader.type !== "FRAGMENT_SHADER" : true),
        getShaderInfoLog: shader => `${shader.type} log`,
        getProgramInfoLog: () => "link log",
        getProgramParameter: (program, name) => {
            calls.push(["getProgramParameter", name]);
            if (name === COMPLETION_STATUS) return finished.has(program.program);
            if (name === "LINK_STATUS") return failing === null;
            return 0;
        },
        getActiveUniforms: () => [],
        useProgram: () => {},
    };
    return gl;
}

const PARALLEL = {};

test("a program is handed to the context and not asked about until it is finished", () => {
    const gl = context();
    const pending = MvProgram.start(gl, "test", "#define UNITY_SUPPORTS_UNIFORM_LOCATION 1\nvoid main(){}", "void main(){}");
    // Both stages are compiled and linked at once, and nothing is asked that would wait for the context.
    assert.deepEqual(gl.calls.map(call => call[0]), ["shaderSource", "compileShader", "shaderSource", "compileShader", "linkProgram"]);
    // The switch for explicit uniform locations, which WebGL2 does not have, is turned off.
    assert.match(gl.calls[0][2], /UNITY_SUPPORTS_UNIFORM_LOCATION 0/);
    gl.calls.length = 0;

    // Where the context builds programs on threads of its own, the program is done once it says so.
    assert.equal(pending.done(PARALLEL), false);
    gl.finished.add(3);
    assert.equal(pending.done(PARALLEL), true);
    assert.deepEqual(gl.calls, [["getProgramParameter", COMPLETION_STATUS], ["getProgramParameter", COMPLETION_STATUS]]);
    // Elsewhere it always is: asking waits for the context however things stand.
    assert.equal(MvProgram.start(context(), "test", "", "").done(null), true);

    const program = pending.finish(new MvStats());
    assert.ok(program instanceof MvProgram);
    assert.deepEqual(program.outputs, [0]);
    // The stages are given up once the program is linked.
    assert.deepEqual(gl.calls.filter(call => call[0] === "deleteShader").map(call => call[1]), ["VERTEX_SHADER", "FRAGMENT_SHADER"]);
});

test("a program that does not build says which stage failed, and is given up", () => {
    for (const [failing, stage, log] of [["vertex", "vertex", "VERTEX_SHADER log"], ["fragment", "fragment", "FRAGMENT_SHADER log"], ["link", "link", "link log"]]) {
        const gl = context(failing);
        const pending = MvProgram.start(gl, "label", "", "");
        assert.throws(() => pending.finish(new MvStats()), error => error instanceof MvProgramError && error.stage === stage && error.message === `mv_program:${stage}:label:${log}`);
        assert.deepEqual(gl.calls.filter(call => call[0].startsWith("delete")).map(call => call[0]), ["deleteProgram", "deleteShader", "deleteShader"], failing);
    }
    // Building at once is starting and finishing.
    assert.throws(() => MvProgram.build(context("fragment"), "label", "", "", new MvStats()), /mv_program:fragment:label/);
});

test("a program given up unasked leaves nothing behind", () => {
    const gl = context();
    MvProgram.start(gl, "test", "", "").dispose();
    assert.deepEqual(gl.calls.filter(call => call[0].startsWith("delete")).map(call => call[0]), ["deleteShader", "deleteShader", "deleteProgram"]);
});

