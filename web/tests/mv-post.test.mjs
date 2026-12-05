/**
 * The game's post-processing (src/lib/mv/post/pipeline.ts) and what it draws to and with
 * (src/lib/mv/gl/surface.ts): what the programs of its passes read, when it runs, and that a frame
 * goes through its passes into the picture that is shown. The context, the shaders and the
 * programs are made up.
 * Run with: node --experimental-strip-types --test tests/mv-post.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvBindings } from "../src/lib/mv/gl/bindings.ts";
import { MvPassState } from "../src/lib/mv/gl/state.ts";
import { MvSurface, mvTexelSize } from "../src/lib/mv/gl/surface.ts";
import { MvRenderTarget } from "../src/lib/mv/gl/target.ts";
import { MvTextures } from "../src/lib/mv/gl/texture.ts";
import { MvGlobals } from "../src/lib/mv/globals.ts";
import { MV_NOTE_POST, MvPostPipeline, MvPostSource } from "../src/lib/mv/post/pipeline.ts";
import { MvShaderLibrary, mvShaderAssets } from "../src/lib/mv/shaderProgram.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { passState } from "./mv-helpers.mjs";

const COPY = "Hidden/Sekai/PostEffect/Copy";
const TEXTURE_2D = 0x0de1, TEXTURE_3D = 0x806f;

/**
 * A stand-in for a WebGL2 context: it hands out numbered textures and framebuffers, remembers
 * what each framebuffer has, which is drawn to and what was stored for each texture, and keeps
 * every call. Constants are those of WebGL where the code under test compares them, and numbers
 * of their own otherwise.
 */
function context() {
    let made = 0;
    const calls = [];
    const gl = new Proxy({
        TEXTURE_2D, TEXTURE_3D, FRAMEBUFFER: 0x8d40, COLOR_ATTACHMENT0: 0x8ce0, FRAMEBUFFER_COMPLETE: 0x8cd5, TRIANGLES: 4,
        drawingBufferWidth: 64, drawingBufferHeight: 32,
        attached: new Map(), stored: new Map(), deleted: [], boundTexture: null, target: null,
        createTexture: () => ({ texture: ++made }),
        createFramebuffer: () => ({ framebuffer: ++made }),
        createRenderbuffer: () => ({}),
        createVertexArray: () => ({ array: ++made }),
        checkFramebufferStatus: () => 0x8cd5,
        bindTexture(kind, texture) { this.boundTexture = texture; calls.push(["bindTexture", kind, texture]); },
        bindFramebuffer(kind, framebuffer) { if (kind === this.FRAMEBUFFER) this.target = framebuffer; calls.push(["bindFramebuffer", kind, framebuffer]); },
        texStorage2D(kind, levels, format, width, height) { this.stored.set(this.boundTexture, { levels, width, height }); },
        framebufferTexture2D(kind, attachment, textureKind, texture) { this.attached.set(`${this.target.framebuffer}:${attachment - this.COLOR_ATTACHMENT0}`, texture); },
        deleteTexture(texture) { this.deleted.push(texture); },
        drawArrays(mode, first, count) { calls.push(["drawArrays", mode, first, count, this.target]); },
    }, {
        get(target, name) {
            if (name in target) return target[name];
            if (/^[A-Z0-9_]+$/.test(String(name))) return 0x10000 + [...String(name)].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 0xffff, 0);
            return (...args) => { calls.push([name, ...args]); };
        },
    });
    return { gl, calls };
}

const copyDocument = (passes = 1) => ({
    format: "shader-program", version: 1, name: COPY, fallback: "", properties: [], keywords: [], keyword_flags: [], sources: ["copy.vert", "copy.frag"],
    sub_shaders: [{
        lod: 0, tags: {},
        passes: Array.from({ length: passes }, () => ({
            kind: "pass", name: "BASE", lod: 0, tags: {}, state: passState({ cull: 0, z_test: 8, z_write: 0 }),
            programs: [{ keywords: [], type: 4, requirements: 0, vertex: 0, fragment: 1 }],
        })),
    }],
});

/** Post-processing over a made-up context, with the shaders `documents` gives by asset and programs that keep what they were applied with. */
function pipeline(documents) {
    const { gl, calls } = context();
    const stats = new MvStats(), globals = new MvGlobals(), applied = [];
    const shaders = new MvShaderLibrary(async asset => documents[asset] ?? null, stats);
    const bindings = new MvBindings(gl);
    const host = {
        gl, stats, globals, shaders, bindings, state: new MvPassState(gl),
        program: (pass, variant) => ({
            use() { calls.push(["use", variant.id]); },
            apply(source) { applied.push({ pass: `${pass.shader}/${pass.name}`, picture: source.texture("_BlitTexture", TEXTURE_2D), size: source.value("_BlitTexture_TexelSize"), whole: source.value("_BlitScaleBias") }); },
        }),
    };
    return { gl, calls, stats, applied, post: new MvPostPipeline(host, 64, 32) };
}

test("the size of a picture as a program is told it", () => {
    assert.deepEqual(mvTexelSize(new Float32Array(4), 320, 256), new Float32Array([1 / 320, 1 / 256, 320, 256]));
});

test("a surface is a framebuffer over textures of its size", () => {
    const { gl, calls } = context();
    const surface = new MvSurface(gl, 455, 256, { colors: 2 });
    const [first, second] = [surface.texture(0), surface.texture(1)];
    assert.notEqual(first, second);
    assert.equal(surface.texture(), first);
    assert.deepEqual(gl.stored.get(first), { levels: 1, width: 455, height: 256 });
    assert.deepEqual(surface.texel, new Float32Array([1 / 455, 1 / 256, 455, 256]));
    // Both colours are written.
    assert.deepEqual(calls.find(call => call[0] === "drawBuffers")[1], [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT0 + 1]);

    // The same size changes nothing; another makes the textures anew.
    surface.resize(455, 256);
    assert.equal(surface.texture(0), first);
    surface.resize(227.5, 128);
    assert.deepEqual(gl.deleted, [first, second]);
    assert.deepEqual(gl.stored.get(surface.texture(0)), { levels: 1, width: 227, height: 128 });
    assert.equal(surface.width, 227);
    // Never less than a pixel.
    surface.resize(0, 0.4);
    assert.deepEqual([surface.width, surface.height], [1, 1]);

    // Draws go to all of it.
    calls.length = 0;
    surface.bind();
    assert.deepEqual(calls.filter(call => call[0] === "viewport"), [["viewport", 0, 0, 1, 1]]);
});

test("a surface with smaller copies stores them down to one pixel", () => {
    const { gl, calls } = context();
    const surface = new MvSurface(gl, 455, 256, { mips: true });
    assert.equal(gl.stored.get(surface.texture()).levels, 9);
    calls.length = 0;
    surface.mipmaps();
    assert.deepEqual(calls.map(call => call[0]), ["bindTexture", "generateMipmap"]);
    // One without keeps none, and makes none.
    const plain = new MvSurface(gl, 455, 256);
    calls.length = 0;
    plain.mipmaps();
    assert.deepEqual(calls, []);
});

test("the programs of the passes read what was set by name, and the rest as every program does", () => {
    const globals = new MvGlobals();
    globals.set("_Somewhere", [1, 2, 3, 4]);
    const source = new MvPostSource(globals);
    // A pass reads all of its picture unless told otherwise.
    assert.deepEqual([...source.value("_BlitScaleBias")], [1, 1, 0, 0]);
    assert.deepEqual(source.value("_Somewhere"), [1, 2, 3, 4]);
    assert.equal(source.value("_Nowhere"), undefined);
    source.set("_Somewhere", 7);
    assert.equal(source.value("_Somewhere"), 7);

    // A picture comes with its size, under the name of its sampler.
    const picture = {}, texel = mvTexelSize(new Float32Array(4), 64, 32);
    assert.equal(source.texture("_BlitTexture", TEXTURE_2D), null);
    source.sample("_BlitTexture", picture, texel);
    assert.equal(source.texture("_BlitTexture", TEXTURE_2D), picture);
    assert.equal(source.value("_BlitTexture_TexelSize"), texel);
    // A sampler of another kind does not read it.
    assert.equal(source.texture("_BlitTexture", TEXTURE_3D), null);
    // A size that was set by name comes first; one without a picture is as any other uniform.
    assert.equal(source.value("_Other_TexelSize"), undefined);
    source.set("_BlitTexture_TexelSize", [9, 9, 9, 9]);
    assert.deepEqual(source.value("_BlitTexture_TexelSize"), [9, 9, 9, 9]);

    const lut = {};
    source.sample("_FrontLut", lut, null, TEXTURE_3D);
    assert.equal(source.texture("_FrontLut", TEXTURE_3D), lut);
    assert.equal(source.value("_FrontLut_TexelSize"), undefined);
    source.drop("_FrontLut");
    assert.equal(source.texture("_FrontLut", TEXTURE_3D), null);
});

test("post-processing runs once its shaders are read, and while it is switched on", async () => {
    const { post, stats } = pipeline({ [mvShaderAssets(COPY)[0]]: copyDocument() });
    assert.equal(post.active, false);
    assert.equal(await post.load(), true);
    assert.equal(post.active, true);
    post.enabled = false;
    assert.equal(post.active, false);
    assert.deepEqual(stats.all(), {});
});

test("without its shaders a video is shown as it is drawn, with a note", async () => {
    const unpublished = pipeline({});
    assert.equal(await unpublished.post.load(), false);
    assert.equal(unpublished.post.active, false);
    assert.deepEqual(unpublished.stats.list("shader"), [COPY]);
    // Rendering does nothing then.
    unpublished.post.render(null);
    assert.equal(unpublished.calls.some(call => call[0] === "drawArrays"), false);

    // A shader that is not made as the game's: its passes are told apart by where they stand.
    const other = pipeline({ [mvShaderAssets(COPY)[0]]: copyDocument(2) });
    assert.equal(await other.post.load(), false);
    assert.deepEqual(other.stats.list(MV_NOTE_POST), [`${COPY}: 2 passes for 1`]);
});

test("a frame is copied into the picture that is shown", async () => {
    const { gl, calls, applied, post } = pipeline({ [mvShaderAssets(COPY)[0]]: copyDocument() });
    await post.load();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    target.begin([0, 0, 0]);
    calls.length = 0;
    post.render(target);
    // One triangle, drawn to a framebuffer of post-processing's own, reading the picture of the frame.
    const draws = calls.filter(call => call[0] === "drawArrays");
    assert.equal(draws.length, 1);
    assert.deepEqual(draws[0].slice(0, 4), ["drawArrays", gl.TRIANGLES, 0, 3]);
    const output = draws[0][4];
    assert.equal(gl.attached.get(`${output.framebuffer}:0`), post.picture);
    assert.notEqual(post.picture, target.texture(0));
    assert.deepEqual(applied, [{ pass: `${COPY}/BASE`, picture: target.texture(0), size: target.texel, whole: applied[0].whole }]);
    assert.deepEqual([...applied[0].whole], [1, 1, 0, 0]);
    assert.deepEqual(calls.filter(call => call[0] === "viewport").at(-1), ["viewport", 0, 0, 64, 32]);

    // Showing copies that framebuffer to the canvas.
    calls.length = 0;
    post.show();
    assert.deepEqual(calls.find(call => call[0] === "bindFramebuffer"), ["bindFramebuffer", gl.READ_FRAMEBUFFER, output]);
    assert.equal(calls.filter(call => call[0] === "blitFramebuffer").length, 1);

    // The picture is the same texture frame after frame, and made anew for another size.
    const before = post.picture;
    post.render(target);
    assert.equal(post.picture, before);
    post.resize(128, 64);
    assert.notEqual(post.picture, before);
    assert.deepEqual(gl.stored.get(post.picture), { levels: 1, width: 128, height: 64 });
});

test("a colour look-up is a texture of three dimensions, read once and released with the textures of a video", async () => {
    const { gl, calls } = context();
    const textures = new MvTextures(gl, async () => new Response("", { status: 503 }));
    const before = textures.size;
    let asked = 0;
    const texels = bytes => async () => {
        asked++;
        return Uint8Array.from({ length: bytes }, (_, i) => i).buffer;
    };
    const stored = handle => {
        const at = calls.findIndex(call => call[0] === "bindTexture" && call[2] === handle);
        const made = calls.slice(at + 1).find(call => call[0] === "texImage3D");
        const set = calls.slice(at + 1).filter(call => call[0] === "texParameteri").slice(0, 5);
        return { made, set: Object.fromEntries(set.map(call => [call[2], call[3]])), kinds: new Set([calls[at][1], made[1], ...set.map(call => call[1])]) };
    };

    // Four bytes a texel, read between the texels and not past the edges.
    const bytes = await textures.cube("abc", 2, false, false, texels(32));
    assert.deepEqual([bytes.width, bytes.height, bytes.bytes, textures.size - before], [2, 2, 32, 32]);
    const first = stored(bytes.handle);
    assert.deepEqual(first.made.slice(2, 10), [0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE]);
    assert.ok(first.made[10] instanceof Uint8Array && first.made[10].length === 32);
    assert.deepEqual([...first.kinds], [TEXTURE_3D]);
    assert.deepEqual(first.set, {
        [gl.TEXTURE_MIN_FILTER]: gl.LINEAR, [gl.TEXTURE_MAG_FILTER]: gl.LINEAR,
        [gl.TEXTURE_WRAP_S]: gl.CLAMP_TO_EDGE, [gl.TEXTURE_WRAP_T]: gl.CLAMP_TO_EDGE, [gl.TEXTURE_WRAP_R]: gl.CLAMP_TO_EDGE,
    });
    // Whoever names the same texels has the same texture.
    assert.equal(await textures.cube("abc", 2, false, false, texels(32)), bytes);
    assert.equal(asked, 1);

    // Four half floats a texel, read at the nearest.
    const halves = await textures.cube("def", 2, true, true, texels(64));
    const second = stored(halves.handle);
    assert.deepEqual(second.made.slice(2, 10), [0, gl.RGBA16F, 2, 2, 2, 0, gl.RGBA, gl.HALF_FLOAT]);
    assert.ok(second.made[10] instanceof Uint16Array && second.made[10].length === 32);
    assert.deepEqual([second.set[gl.TEXTURE_MIN_FILTER], second.set[gl.TEXTURE_MAG_FILTER]], [gl.NEAREST, gl.NEAREST]);
    assert.equal(textures.size - before, 96);

    // Texels that are not as many as the cube has are refused, and asked for again the next time.
    await assert.rejects(textures.cube("short", 2, false, false, texels(31)), /mv_texture:cube short has 31 bytes for 32/);
    await assert.rejects(textures.cube("short", 2, false, false, texels(31)));
    assert.equal(asked, 4);
    assert.equal(textures.size - before, 96);

    textures.release();
    await new Promise(resolve => setTimeout(resolve));
    assert.deepEqual(gl.deleted, [bytes.handle, halves.handle]);
    assert.equal(textures.size, before);
});
