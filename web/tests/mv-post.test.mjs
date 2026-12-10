/**
 * The game's post-processing (src/lib/mv/post/pipeline.ts) and what it draws to and with
 * (src/lib/mv/gl/surface.ts): what the programs of its passes read, when it runs, and that a frame
 * goes through its passes into the picture that is shown. The context, the shaders and the
 * programs are made up.
 * Run with: node --experimental-strip-types --test tests/mv-post.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_BLUR_RADIAL, MV_SATURATION_BLUR_V2, MvPostEffect } from "../src/lib/mv/core/postEffect.ts";
import { MvBindings } from "../src/lib/mv/gl/bindings.ts";
import { MvPassState } from "../src/lib/mv/gl/state.ts";
import { MvSurface, mvTexelSize } from "../src/lib/mv/gl/surface.ts";
import { MvRenderTarget } from "../src/lib/mv/gl/target.ts";
import { MvTextures } from "../src/lib/mv/gl/texture.ts";
import { MvGlobals } from "../src/lib/mv/globals.ts";
import { MvPostSource } from "../src/lib/mv/post/painter.ts";
import { MV_NOTE_POST, MvPostPipeline } from "../src/lib/mv/post/pipeline.ts";
import { MvUber } from "../src/lib/mv/post/uber.ts";
import { MvShaderLibrary, mvShaderAssets } from "../src/lib/mv/shaderProgram.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { passState } from "./mv-helpers.mjs";

const COPY = "Hidden/Sekai/PostEffect/Copy";
const UBER = "Hidden/Sekai/V2/UberPost";
const FADE = "Hidden/AfterPostProcess/FadeOutBlend";
const BLOOM = "Hidden/SekaiRP/PostEffect/Bloom";
const DOF = "Hidden/Sekai/V2/SekaiDepthOfField";
const BOX = "Hidden/CP/PostEffect/BoxBlur";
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

/** The keywords of the composite the made-up shader has variants for. */
const UBER_KEYWORDS = ["_LIGHT_OVERLAY", "_COLOR_LUT"];

/** The composite as the game has it: the copy again, then its own passes, of which the second has a variant for every choice of its keywords. */
const uberDocument = (passes = ["Final", "SaturationBlur", "PreDrectionalBlur", "DirectionalBlur"]) => ({
    format: "shader-program", version: 1, name: UBER, fallback: "", properties: [], keywords: UBER_KEYWORDS, keyword_flags: UBER_KEYWORDS.map(() => 1), sources: ["uber.vert", "uber.frag"],
    sub_shaders: [{
        lod: 0, tags: {},
        passes: [{ kind: "use", use: `${COPY}/BASE` }, ...passes.map(name => ({
            kind: "pass", name, lod: 0, tags: {}, state: passState({ cull: 0, z_test: 8, z_write: 0 }),
            programs: [[], [0], [1], [0, 1]].map(keywords => ({ keywords, type: 4, requirements: 0, vertex: 0, fragment: 1 })),
        }))],
    }],
});

/** The glow as the game has it: five passes of its own and the copy again. */
const bloomDocument = () => ({
    ...copyDocument(), name: BLOOM,
    sub_shaders: [{ lod: 0, tags: {}, passes: [...["BASE", "Blur1", "Blur2", "Conbine", "ConbineURP"].map(name => ({ ...copyDocument().sub_shaders[0].passes[0], name })), { kind: "use", use: `${COPY}/BASE` }] }],
});

/** The depth of field: nine passes, told apart by where they stand. */
const DOF_PASSES = ["Gather", "Split", "BlurBehind", "BlurBehindHalf", "Halve", "BlurBefore", "BlurBeforeHalf", "Apply", "ApplyBehind"];
const dofDocument = () => ({
    ...copyDocument(), name: DOF,
    sub_shaders: [{ lod: 0, tags: {}, passes: DOF_PASSES.map(name => ({ ...copyDocument().sub_shaders[0].passes[0], name })) }],
});

/** The box blur: its two passes made twice over, the first of each being the ones that are drawn with. */
const boxDocument = () => ({
    ...copyDocument(), name: BOX,
    sub_shaders: [{ lod: 0, tags: {}, passes: ["DownSample", "UpSample", "DownSample", "UpSample"].map(name => ({ ...copyDocument().sub_shaders[0].passes[0], name })) }],
});

/** The composite with the keywords of the blur that glows, and the smear's that only its own pass knows. */
const SMEAR_KEYWORDS = ["_SATURATION_BLUR_V1", "_SATURATION_BLUR_V2", "_DIRECTIONAL_BLUR", "_RADIAL_BLUR"];
const smearUberDocument = () => {
    const document = uberDocument();
    const programs = lists => lists.map(keywords => ({ keywords, type: 4, requirements: 0, vertex: 0, fragment: 1 }));
    document.keywords = SMEAR_KEYWORDS;
    document.keyword_flags = SMEAR_KEYWORDS.map(() => 1);
    const [, final, saturationBlur, preSmear, smear] = document.sub_shaders[0].passes;
    final.programs = programs([[], [0], [1]]);
    saturationBlur.programs = programs([[]]);
    preSmear.programs = programs([[], [0], [1]]);
    smear.programs = programs([[], [2], [3]]);
    return document;
};

const fadeDocument = () => ({ ...copyDocument(), name: FADE, sub_shaders: [{ lod: 0, tags: {}, passes: [{ ...copyDocument().sub_shaders[0].passes[0], name: "FadeOutBlend" }] }] });

/** The three shaders post-processing draws with, by asset; `changes` replaces or, with null, leaves out. */
function published(changes = {}) {
    const documents = { [COPY]: copyDocument(), [UBER]: uberDocument(), [FADE]: fadeDocument(), [BLOOM]: bloomDocument(), [DOF]: dofDocument(), [BOX]: boxDocument(), ...changes };
    return Object.fromEntries(Object.entries(documents).filter(([, document]) => document).map(([name, document]) => [mvShaderAssets(name)[0], document]));
}

/** Post-processing over a made-up context, with the shaders `documents` gives by asset and programs that keep what they were applied with. */
function pipeline(documents = published()) {
    const { gl, calls } = context();
    const stats = new MvStats(), globals = new MvGlobals(), applied = [], warmed = [];
    const shaders = new MvShaderLibrary(async asset => documents[asset] ?? null, stats);
    const bindings = new MvBindings(gl);
    const gray = { texture: "gray" };
    const host = {
        gl, stats, globals, shaders, bindings, state: new MvPassState(gl), textures: { named: name => (name === "gray" ? gray : null) },
        warm: (pass, variant) => warmed.push([`${pass.shader}/${pass.name}`, variant.keywords]),
        program: (pass, variant) => ({
            attributes: new Map([["in_POSITION0", 0], ["in_TEXCOORD0", 1], ["in_TEXCOORD1", 2]]),
            use() { calls.push(["use", variant.id]); },
            apply(source) {
                applied.push({
                    pass: `${pass.shader}/${pass.name}`, keywords: variant.keywords, target: gl.target, picture: source.texture("_BlitTexture", TEXTURE_2D),
                    // What the passes read beside their picture, as it is at this draw: it is another at the next.
                    seen: Object.fromEntries(["_BloomTex", "_DepthTexture", "_BlurBgLowTex", "_BlurFgMidTex", "_BlurFgLowTex", "_SatTex"].map(name => [name, source.texture(name, TEXTURE_2D)])),
                    offsets: [...(source.value("_Offsets") ?? [])],
                    size: source.value("_BlitTexture_TexelSize"), whole: source.value("_BlitScaleBias"), value: name => source.value(name), texture: (name, kind = TEXTURE_2D) => source.texture(name, kind),
                });
            },
        }),
    };
    return { gl, calls, stats, applied, warmed, gray, post: new MvPostPipeline(host, 64, 32) };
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
    const { post, stats } = pipeline();
    assert.deepEqual([post.active, post.available], [false, false]);
    assert.equal(await post.load(), true);
    assert.deepEqual([post.active, post.available], [true, true]);
    // Switched off it can still run: a page offers the switch for as long as it can.
    post.enabled = false;
    assert.deepEqual([post.active, post.available], [false, true]);
    assert.deepEqual(stats.all(), {});
});

test("without its shaders a video is shown as it is drawn, with a note", async () => {
    const unpublished = pipeline({});
    assert.equal(await unpublished.post.load(), false);
    assert.equal(unpublished.post.active, false);
    assert.deepEqual(unpublished.stats.list("shader").sort(), [FADE, COPY, UBER, BLOOM, DOF, BOX].sort());
    // Rendering does nothing then.
    unpublished.post.render(null);
    assert.equal(unpublished.calls.some(call => call[0] === "drawArrays"), false);

    // One of them missing is enough.
    const partly = pipeline(published({ [FADE]: null }));
    assert.equal(await partly.post.load(), false);
    assert.deepEqual(partly.stats.list("shader"), [FADE]);

    // A shader that is not made as the game's: its passes are told apart by where they stand.
    const other = pipeline(published({ [COPY]: copyDocument(2), [UBER]: uberDocument(["Final", "SaturationBlur"]) }));
    assert.equal(await other.post.load(), false);
    assert.deepEqual(other.stats.list(MV_NOTE_POST).sort(), [`${COPY}: 2 passes for 1`, `${UBER}: 3 passes for 5`]);
});

test("a frame goes through the composite into the picture that is shown", async () => {
    const { gl, calls, applied, post, gray } = pipeline();
    await post.load();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    target.begin([0, 0, 0]);
    calls.length = 0;
    // Without the glow, which the settings have as the game makes them.
    post.effect.bloomIntensity = 0;
    post.render(target);
    // One triangle, drawn to a framebuffer of post-processing's own, reading the picture of the frame.
    const draws = calls.filter(call => call[0] === "drawArrays");
    assert.equal(draws.length, 1);
    assert.deepEqual(draws[0].slice(0, 4), ["drawArrays", gl.TRIANGLES, 0, 3]);
    const output = draws[0][4];
    assert.equal(gl.attached.get(`${output.framebuffer}:0`), post.picture);
    assert.notEqual(post.picture, target.texture(0));
    assert.equal(applied.length, 1);
    assert.deepEqual([applied[0].pass, applied[0].keywords, applied[0].picture, applied[0].size], [`${UBER}/Final`, [], target.texture(0), target.texel]);
    assert.deepEqual([...applied[0].whole], [1, 1, 0, 0]);
    assert.deepEqual(calls.filter(call => call[0] === "viewport").at(-1), ["viewport", 0, 0, 64, 32]);
    // With no effect showing the composite is told to leave the picture as it is.
    const told = applied[0];
    assert.deepEqual([...told.value("_Vignette_Params2")], [0, 0, 0, Math.fround(0.01)]);
    assert.deepEqual([[...told.value("_SekaiScreenDistortionParam")], told.value("_Solarisation"), told.value("_FadeOutBeforeProp"), told.value("_FadeOutBeforePropLerp")], [[0, 0, 0, 0], 0, 0, 0]);
    assert.deepEqual([[...told.value("_MainCameraUvScrollOffset")], told.value("_MainCameraUvScrollWrapMode"), told.value("_MainCameraUvScrollApplyToScreenPos")], [[0, 0], 0, 0]);
    // The ripple reads a noise that moves nothing until a video brings one.
    assert.equal(told.texture("_ScreenDistortionNoiseTexture"), gray);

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

test("the composite has the variant of the effects that show", async () => {
    const { gl, applied, post } = pipeline();
    await post.load();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.brightColor[0] = 1;
    effect.brightPosition[1] = 0.5;
    post.render(target);
    assert.deepEqual(applied.map(drawn => [drawn.pass, drawn.keywords]), [[`${UBER}/Final`, ["_LIGHT_OVERLAY"]]]);
    assert.deepEqual([[...applied[0].value("_BrightColor")], [...applied[0].value("_LightVector")]], [[1, 0.5, 0.5, 1], [0, 0.5, 0.5, 4]]);

    // A look-up of three dimensions; where there is one only, the other is one that shows nothing.
    const lut = { size: 16, handle: { texture: "lut" } };
    Object.assign(effect.frontLut, { lut, blend: 0.75 });
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied[0].keywords, ["_LIGHT_OVERLAY", "_COLOR_LUT"]);
    assert.equal(applied[0].texture("_FrontLut", TEXTURE_3D), lut.handle);
    const empty = applied[0].texture("_BackLut", TEXTURE_3D);
    assert.ok(empty && empty !== lut.handle);
    assert.deepEqual([applied[0].value("_FrontLutBlend"), applied[0].value("_BackLutBlend")], [0.75, 0]);

    // The effects are those of the moment: none again once the settings say so.
    effect.reset();
    effect.bloomIntensity = 0;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.map(drawn => [drawn.pass, drawn.keywords]), [[`${UBER}/Final`, []]]);
});

test("a fade of the whole picture is drawn from the picture copied back over the frame", async () => {
    const { gl, applied, post } = pipeline();
    await post.load();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    post.effect.bloomIntensity = 0;
    post.effect.fadeOut = 0.25;
    post.render(target);
    assert.deepEqual(applied.map(drawn => drawn.pass), [`${UBER}/Final`, `${COPY}/BASE`, `${FADE}/FadeOutBlend`]);
    const [composite, copy, fade] = applied;
    // The composite into the picture; the picture over the frame, and over nothing else of it; the fade from there into the picture again.
    assert.deepEqual([composite.picture, copy.picture, fade.picture], [target.texture(0), post.picture, target.texture(0)]);
    assert.equal(gl.attached.get(`${composite.target.framebuffer}:0`), post.picture);
    assert.equal(gl.attached.get(`${copy.target.framebuffer}:0`), target.texture(0));
    assert.equal(gl.attached.has(`${copy.target.framebuffer}:1`), false);
    assert.equal(fade.target, composite.target);
    assert.deepEqual([...fade.value("_FadeOutParams")], [-0.5, 0, 0, 0]);

    // No fade, no more than the composite.
    post.effect.fadeOut = 0.5;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.map(drawn => drawn.pass), [`${UBER}/Final`]);
});

/** A stand-in for what the programs of the passes read, that keeps what it is told. */
function told() {
    const values = new Map(), textures = new Map();
    return {
        values, textures,
        set: (name, value) => values.set(name, typeof value === "number" ? value : [...value]),
        sample: (name, texture, texel, kind) => textures.set(name, [texture, kind]),
    };
}

test("the composite is told of an effect while it shows, and has its keyword then", () => {
    const uber = new MvUber(), effect = new MvPostEffect(), noLut = { texture: "none" };
    const update = () => {
        const source = told();
        uber.update(effect, source, noLut);
        return source;
    };
    // What every variant reads is told whatever shows.
    const always = [
        "_Vignette_Params1", "_Vignette_Params2", "_SekaiScreenDistortionParam", "_SekaiScreenDistortionNoiseTextureParam", "_MainCameraUvScrollOffset",
        "_MainCameraUvScrollWrapMode", "_MainCameraUvScrollApplyToScreenPos", "_Solarisation", "_FadeOutBeforeProp", "_FadeOutBeforePropLerp",
    ];
    let source = update();
    assert.deepEqual([...source.values.keys()].sort(), [...always].sort());
    assert.deepEqual([[...uber.keywords], source.textures.size], [[], 0]);

    effect.vignetteIntensity = 0.5;
    effect.vignetteRoundness = 1;
    effect.vignetteColor[0] = 0.25;
    effect.solarization = 0.5;
    effect.uvScrollOffset[0] = 0.25;
    effect.uvScrollWrap = 2;
    effect.uvScrollScreen = true;
    effect.fadeOutBeforeProp = 1;
    effect.distortionIntensity = 0.5;
    effect.distortionScale = 5;
    source = update();
    assert.deepEqual(always.map(name => source.values.get(name)), [[0.25, 0, 0, 1], [0, 0, 0.5, Math.fround(0.01)], [0.5, 5, 0, 0], [0, 0, 0, 0], [0.25, 0], 2, 1, 0.5, 1, 0]);
    assert.deepEqual([...uber.keywords], []);

    // Each effect with a keyword, alone.
    const effects = [
        ["_LIGHT_OVERLAY", () => { effect.darkColor[2] = 1; effect.darkPosition[0] = -1; effect.brightPosition[0] = 1; }, { _BrightColor: [0.5, 0.5, 0.5, 1], _DarkColor: [0.5, 0.5, 1, 1], _DarkPosition: [-1, 0], _LightVector: [2, 0, 2, 0.25] }],
        ["_INCIDENT_LIGHT", () => { effect.incidentLength = 2; effect.incidentType = 1; effect.incidentColor[1] = 0.5; effect.incidentPosition[1] = 0.75; }, { _IncidentLightColor: [0, 0.5, 0, 1], _IncidentLightVector: [0, 0.75, 0.25, 1] }],
        ["_SATURATION", () => { effect.saturation = 0.25; }, { _Saturation: 0.25 }],
        [
            "_CHROMATIC_ABERRATION", () => { effect.chromaticType = 1; effect.chromaticScale[0] = 0.5; effect.chromaticOffsetB[1] = 0.25; },
            { _ChromaticAberrationParamType: 1, _ChromaticAberrationOffsetR: [0, 0], _ChromaticAberrationOffsetG: [0, 0], _ChromaticAberrationOffsetB: [0, 0.25], _ChromaticAberrationScale: [0.5, 0, 0] },
        ],
    ];
    for (const [keyword, change, expected] of effects) {
        effect.reset();
        change();
        source = update();
        assert.deepEqual([...uber.keywords], [keyword]);
        assert.deepEqual(Object.fromEntries(Object.keys(expected).map(name => [name, source.values.get(name)])), expected, keyword);
        assert.equal(source.values.size, always.length + Object.keys(expected).length, keyword);
    }

    // All of them at once.
    effect.reset();
    for (const [, change] of effects) change();
    update();
    assert.deepEqual([...uber.keywords], effects.map(([keyword]) => keyword));
});

test("the composite is told of the colour look-ups that are there", () => {
    const uber = new MvUber(), effect = new MvPostEffect(), noLut = { texture: "none" };
    const front = { size: 16, handle: { texture: "front" } }, back = { size: 32, handle: { texture: "back" } };
    const update = () => {
        const source = told();
        uber.update(effect, source, noLut);
        return source;
    };
    const read = source => Object.fromEntries(["_FrontNonLutPosition", "_FrontLutVector", "_FrontLutBlend", "_BackNonLutPosition", "_BackLutVector", "_BackLutBlend", "_HalfCol", "_Threshold"].map(name => [name, source.values.get(name)]));

    // The one the picture comes from alone: a colour is found by its size, and the other shows nothing.
    Object.assign(effect.frontLut, { lut: front, blend: 0.75 });
    effect.frontLut.point.fill(2);
    effect.frontLut.nonPoint.fill(3);
    let source = update();
    assert.deepEqual([...uber.keywords], ["_COLOR_LUT"]);
    assert.deepEqual([source.textures.get("_FrontLut"), source.textures.get("_BackLut")], [[front.handle, TEXTURE_3D], [noLut, TEXTURE_3D]]);
    const all = read(source);
    assert.deepEqual([all._FrontNonLutPosition, all._FrontLutBlend, all._BackNonLutPosition, all._BackLutVector, all._BackLutBlend], [[3, 3], 0.75, [0, 0], [0, 0, 0, 0], 0]);
    assert.deepEqual([all._FrontLutVector.slice(0, 2), all._FrontLutVector[3], all._HalfCol, all._Threshold], [[-1, -1], 0.5, 0.5 / 16, 15 / 16]);

    // Both: by the size of the one the picture goes to.
    Object.assign(effect.backLut, { lut: back, blend: 0.25 });
    effect.backLut.point.splice(0, 2, 1, 0);
    source = update();
    assert.deepEqual([source.textures.get("_FrontLut"), source.textures.get("_BackLut")], [[front.handle, TEXTURE_3D], [back.handle, TEXTURE_3D]]);
    assert.deepEqual([read(source)._BackLutVector, read(source)._BackLutBlend, read(source)._HalfCol, read(source)._Threshold], [[1, 0, 1, 1], 0.25, 0.5 / 32, 31 / 32]);

    // The one it goes to alone, the other weighing something still: that one shows nothing.
    effect.frontLut.lut = null;
    source = update();
    assert.deepEqual([...uber.keywords], ["_COLOR_LUT"]);
    assert.deepEqual([source.textures.get("_FrontLut"), read(source)._FrontLutBlend, read(source)._HalfCol], [[noLut, TEXTURE_3D], 0, 0.5 / 32]);

    // Neither shows: nothing of them is told.
    effect.backLut.blend = 0;
    source = update();
    assert.deepEqual([[...uber.keywords], source.textures.size, read(source)._HalfCol], [[], 0, undefined]);
});

test("what is drawn over the picture of a frame goes to the picture alone", () => {
    const { gl, calls } = context();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    target.begin([0, 0, 0]);
    const frame = gl.target;
    target.bindPicture();
    const over = gl.target;
    assert.notEqual(over, frame);
    assert.equal(gl.attached.get(`${over.framebuffer}:0`), target.texture(0));
    assert.deepEqual([1, 2].map(i => gl.attached.has(`${over.framebuffer}:${i}`)), [false, false]);
    assert.deepEqual(calls.filter(call => call[0] === "viewport").at(-1), ["viewport", 0, 0, 64, 32]);
    // The frame after is drawn as before, and the picture of a target made anew is the one drawn over.
    target.begin([0, 0, 0]);
    assert.equal(gl.target, frame);
    target.resize(128, 64);
    target.bindPicture();
    assert.equal(gl.target, over);
    assert.equal(gl.attached.get(`${over.framebuffer}:0`), target.texture(0));
    assert.deepEqual(gl.stored.get(target.texture(0)), { levels: 1, width: 128, height: 64 });
    assert.deepEqual(calls.filter(call => call[0] === "viewport").at(-1), ["viewport", 0, 0, 128, 64]);
});


test("the glow is made from the brightness of the frame on a small picture, and the composite adds it", async () => {
    const { gl, calls, applied, post } = pipeline(published({ [UBER]: { ...uberDocument(), keywords: ["_LIGHT_OVERLAY", "_BLOOM"] } }));
    await post.load();
    // A frame of 128 by 64 pixels: the small picture is 512 by 256, its sheet 526 by 412.
    post.resize(128, 64);
    const target = new MvRenderTarget(gl, 128, 64, { colors: 3, point: true });
    post.effect.bloomIntensity = 0.25;
    post.effect.bloomScatter = 2;
    post.effect.bloomNewBlend = true;
    calls.length = 0;
    post.render(target);
    assert.deepEqual(applied.map(drawn => drawn.pass), [`${COPY}/BASE`, `${BLOOM}/BASE`, `${BLOOM}/Blur1`, `${BLOOM}/Blur2`, `${BLOOM}/ConbineURP`, `${UBER}/Final`]);
    const [copy, toSheet, across, up, fromSheet, composite] = applied;
    const sizeOf = drawn => gl.stored.get(gl.attached.get(`${drawn.target.framebuffer}:0`));
    const drawnTo = drawn => gl.attached.get(`${drawn.target.framebuffer}:0`);

    // The brightness, the third colour of the frame, to the small picture, which keeps its smaller copies.
    assert.deepEqual([copy.picture, copy.size], [target.texture(2), target.texel]);
    assert.deepEqual(sizeOf(copy), { levels: 10, width: 512, height: 256 });
    assert.equal(calls.filter(call => call[0] === "generateMipmap").length, 1);
    // Its sizes onto the sheet, as a mesh.
    assert.equal(toSheet.seen._BloomTex, drawnTo(copy));
    assert.deepEqual(sizeOf(toSheet), { levels: 1, width: 526, height: 412 });
    assert.deepEqual([...toSheet.value("_BloomTex_ST")], [1, 1, 0, 0]);
    assert.deepEqual([...toSheet.value("hlslcc_mtx4x4glstate_matrix_projection")], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    // Blurred across to a second sheet and up and down back to the first.
    assert.deepEqual([across.picture, [...across.size]], [drawnTo(toSheet), [1 / 526, 1 / 412, 526, 412].map(Math.fround)]);
    assert.deepEqual(sizeOf(across), { levels: 1, width: 526, height: 412 });
    assert.notEqual(drawnTo(across), drawnTo(toSheet));
    assert.deepEqual([up.picture, drawnTo(up)], [drawnTo(across), drawnTo(toSheet)]);
    // The places of the sheet over one another into the glow, as strong as the settings say.
    assert.equal(fromSheet.seen._BloomTex, drawnTo(toSheet));
    assert.deepEqual(sizeOf(fromSheet), { levels: 1, width: 512, height: 256 });
    assert.deepEqual([fromSheet.value("_BloomIntensity"), fromSheet.value("_BloomScatter"), fromSheet.value("_BloomScatterWeight")], [0.25, 2, Math.fround(100 / 127)]);
    // Two of the passes are meshes of eight quads; the others one triangle over everything.
    assert.deepEqual(calls.filter(call => call[0] === "drawElements").map(call => call[2]), [48, 48]);
    assert.equal(calls.filter(call => call[0] === "drawArrays").length, 4);

    // The composite reads the picture of the frame and the glow, in the variant that has one.
    assert.deepEqual([composite.keywords, composite.picture, composite.seen._BloomTex, composite.value("_BloomBlendMode")], [["_BLOOM"], target.texture(0), drawnTo(fromSheet), 1]);

    // The pictures of the glow stay from frame to frame, and are made anew for a frame of other proportions.
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.map(drawnTo).slice(0, 5), [copy, toSheet, across, up, fromSheet].map(drawnTo));
    post.resize(64, 64);
    applied.length = 0;
    post.render(target);
    assert.deepEqual(sizeOf(applied[0]), { levels: 9, width: 256, height: 256 });
    assert.deepEqual(sizeOf(applied[1]), { levels: 1, width: 270, height: 412 });
});

test("what is out of focus is blurred on small pictures and drawn back over the picture of the frame", async () => {
    const { gl, applied, post } = pipeline();
    await post.load();
    // A frame of 128 by 64 pixels: the small pictures are 512 by 256, and 256 by 128 at half of that.
    post.resize(128, 64);
    const target = new MvRenderTarget(gl, 128, 64, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.focalLength = 50;
    post.render(target);
    const passes = () => applied.map(drawn => drawn.pass.replace(`${DOF}/`, ""));
    assert.deepEqual(passes(), [
        "Gather", "Split", "BlurBehind", "BlurBehind", "Halve", "BlurBehindHalf", "BlurBehindHalf",
        "BlurBefore", "BlurBefore", "Halve", "BlurBeforeHalf", "BlurBeforeHalf", "Apply", `${UBER}/Final`,
    ]);
    const [gather, split, behindUp, behindAcross, behindHalve, behindHalfUp, behindHalfAcross, beforeUp, beforeAcross, beforeHalve, beforeHalfUp, beforeHalfAcross, apply, composite] = applied;
    const drawnTo = (drawn, color = 0) => gl.attached.get(`${drawn.target.framebuffer}:${color}`);
    const sizeOf = (drawn, color = 0) => gl.stored.get(drawnTo(drawn, color));
    const small = { levels: 1, width: 512, height: 256 }, half = { levels: 1, width: 256, height: 128 };
    const up = [0, 1.75 / 512], across = [1.75 / 1024, 0];

    // The picture and how far out of focus, the second colour of the frame, into one picture of the size of the frame.
    assert.deepEqual([gather.picture, gather.seen._DepthTexture, gather.size], [target.texture(0), target.texture(1), target.texel]);
    assert.deepEqual(sizeOf(gather), { levels: 1, width: 128, height: 64 });
    // Two small pictures from it at once.
    assert.equal(split.picture, drawnTo(gather));
    assert.deepEqual([sizeOf(split, 0), sizeOf(split, 1)], [small, small]);
    assert.notEqual(drawnTo(split, 0), drawnTo(split, 1));
    assert.deepEqual([...split.value("_InvRenderTargetSize")], [1 / 256, 1 / 128]);

    // What is behind the focus: blurred up and down and then across, halved, and blurred again where it is.
    assert.deepEqual([behindUp.picture, behindUp.offsets, sizeOf(behindUp)], [drawnTo(split, 0), up, small]);
    assert.deepEqual([behindAcross.picture, behindAcross.offsets, sizeOf(behindAcross)], [drawnTo(behindUp), across, small]);
    assert.deepEqual([behindHalve.picture, sizeOf(behindHalve)], [drawnTo(behindAcross), half]);
    assert.deepEqual([behindHalfUp.picture, behindHalfUp.offsets, sizeOf(behindHalfUp)], [drawnTo(behindHalve), up, half]);
    assert.deepEqual([behindHalfAcross.picture, behindHalfAcross.offsets, drawnTo(behindHalfAcross)], [drawnTo(behindHalfUp), across, drawnTo(behindHalve)]);

    // What is before the focus: both draws of a blur read how far out of focus the picture was before it, which is never the one drawn to.
    assert.deepEqual([beforeUp.picture, beforeUp.seen._BlurFgMidTex, beforeUp.offsets, drawnTo(beforeUp)], [drawnTo(split, 1), drawnTo(split, 1), up, drawnTo(behindUp)]);
    assert.deepEqual([beforeAcross.picture, beforeAcross.seen._BlurFgMidTex, beforeAcross.offsets, sizeOf(beforeAcross)], [drawnTo(beforeUp), drawnTo(split, 1), across, small]);
    assert.ok(![drawnTo(split, 0), drawnTo(split, 1), drawnTo(behindAcross), drawnTo(beforeUp)].includes(drawnTo(beforeAcross)));
    assert.deepEqual([beforeHalve.picture, sizeOf(beforeHalve)], [drawnTo(beforeAcross), half]);
    assert.deepEqual([beforeHalfUp.picture, beforeHalfUp.seen._BlurFgLowTex, drawnTo(beforeHalfUp)], [drawnTo(beforeHalve), drawnTo(beforeHalve), drawnTo(behindHalfUp)]);
    assert.deepEqual([beforeHalfAcross.picture, beforeHalfAcross.seen._BlurFgLowTex, sizeOf(beforeHalfAcross)], [drawnTo(beforeHalfUp), drawnTo(beforeHalve), half]);
    assert.ok(![drawnTo(behindHalve), drawnTo(beforeHalve), drawnTo(beforeHalfUp)].includes(drawnTo(beforeHalfAcross)));

    // The picture again with both blurs, over the picture of the frame and nothing else of it; the composite goes on from there.
    assert.deepEqual([apply.picture, apply.seen._BlurBgLowTex, apply.seen._BlurFgLowTex], [drawnTo(gather), drawnTo(behindHalve), drawnTo(beforeHalfAcross)]);
    assert.equal(drawnTo(apply), target.texture(0));
    assert.equal(gl.attached.has(`${apply.target.framebuffer}:1`), false);
    assert.deepEqual([composite.picture, composite.keywords], [target.texture(0), []]);

    // With what is before the focus left sharp there is the blur of what is behind alone.
    effect.disableForeBokeh = true;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(passes(), ["Gather", "Split", "BlurBehind", "BlurBehind", "Halve", "BlurBehindHalf", "BlurBehindHalf", "ApplyBehind", `${UBER}/Final`]);
    assert.deepEqual([applied[7].picture, applied[7].seen._BlurBgLowTex, drawnTo(applied[7])], [drawnTo(gather), drawnTo(behindHalve), target.texture(0)]);
    // The pictures stay from frame to frame.
    assert.deepEqual(applied.slice(0, 7).map(drawn => drawnTo(drawn)), [gather, split, behindUp, behindAcross, behindHalve, behindHalfUp, behindHalfAcross].map(drawn => drawnTo(drawn)));

    // Nothing of it while nothing is out of focus, and before the glow when there is one.
    effect.focalLength = 0;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(passes(), [`${UBER}/Final`]);
    effect.focalLength = 50;
    effect.bloomIntensity = 0.5;
    applied.length = 0;
    post.render(target);
    assert.deepEqual([passes()[7], passes()[8]], ["ApplyBehind", `${COPY}/BASE`]);
});

test("the blur that glows over the picture is made small, its colours made vivid, and the composite reads it", async () => {
    const { gl, applied, post } = pipeline(published({ [UBER]: smearUberDocument() }));
    await post.load();
    post.resize(128, 64);
    const target = new MvRenderTarget(gl, 128, 64, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.sat = 1.5;
    effect.satAlpha = 0.25;
    post.render(target);
    assert.deepEqual(applied.map(drawn => drawn.pass), [
        `${COPY}/BASE`, `${BOX}/DownSample`, `${BOX}/DownSample`, `${BOX}/UpSample`, `${BOX}/UpSample`, `${UBER}/SaturationBlur`, `${UBER}/Final`,
    ]);
    const [copy, down, downAgain, up, upAgain, saturation, composite] = applied;
    const drawnTo = drawn => gl.attached.get(`${drawn.target.framebuffer}:0`);
    const sizeOf = drawn => gl.stored.get(drawnTo(drawn));
    const small = { levels: 1, width: 512, height: 256 }, half = { levels: 1, width: 256, height: 128 };

    // The picture of the frame to the small picture, which is halved twice by the box blur's first pass and brought back up by its second.
    assert.deepEqual([copy.picture, copy.size, sizeOf(copy)], [target.texture(0), target.texel, small]);
    assert.deepEqual([down.picture, sizeOf(down)], [drawnTo(copy), small]);
    assert.deepEqual([downAgain.picture, [...downAgain.size], sizeOf(downAgain)], [drawnTo(down), [1 / 512, 1 / 256, 512, 256].map(Math.fround), half]);
    assert.deepEqual([up.picture, [...up.size], drawnTo(up), sizeOf(up)], [drawnTo(downAgain), [1 / 256, 1 / 128, 256, 128].map(Math.fround), drawnTo(down), small]);
    assert.deepEqual([upAgain.picture, drawnTo(upAgain)], [drawnTo(up), drawnTo(copy)]);

    // Its colours as vivid as the settings say, on a picture of its own, which the composite reads with the keyword of the make.
    assert.deepEqual([saturation.picture, saturation.value("_Sat"), saturation.value("_SatAlpha"), sizeOf(saturation)], [drawnTo(upAgain), 1.5, 0.25, small]);
    assert.ok(![drawnTo(copy), drawnTo(down)].includes(drawnTo(saturation)));
    assert.deepEqual([composite.keywords, composite.seen._SatTex, composite.value("_SatAlpha")], [["_SATURATION_BLUR_V1"], drawnTo(saturation), 0.25]);

    // The other make of the blur is another variant of the composite.
    effect.saturationBlurType = 1;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.at(-1).keywords, ["_SATURATION_BLUR_V2"]);

    // The settings of the moment: with no blur there is none of it, and the composite is the one with nothing.
    effect.satAlpha = 0;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.map(drawn => [drawn.pass, drawn.keywords]), [[`${UBER}/Final`, []]]);
});

test("where the depth of field has blurred the picture it is that blur that glows", async () => {
    const { gl, applied, post } = pipeline(published({ [UBER]: smearUberDocument() }));
    await post.load();
    post.resize(128, 64);
    const target = new MvRenderTarget(gl, 128, 64, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.focalLength = 50;
    effect.disableForeBokeh = true;
    effect.satAlpha = 0.5;
    post.render(target);
    const names = applied.map(drawn => drawn.pass.replace(/^Hidden\/[A-Za-z/0-9]+\//, ""));
    // The box blur is not made; the copy of what the depth of field blurred stands in for it.
    assert.ok(applied.every(drawn => !drawn.pass.startsWith(BOX)));
    assert.deepEqual(names.slice(-4), ["ApplyBehind", "BASE", "SaturationBlur", "Final"]);
    const drawnTo = drawn => gl.attached.get(`${drawn.target.framebuffer}:0`);
    const blurredBehind = applied[3];
    assert.equal(blurredBehind.pass, `${DOF}/BlurBehind`);
    const copy = applied.at(-3), saturation = applied.at(-2);
    assert.deepEqual([copy.picture, gl.stored.get(drawnTo(copy))], [drawnTo(blurredBehind), { levels: 1, width: 512, height: 256 }]);
    assert.equal(saturation.picture, drawnTo(copy));
});

test("a smear is the composite as it is before it, and the pass after it that blurs what that drew", async () => {
    const { gl, applied, post } = pipeline(published({ [UBER]: smearUberDocument() }));
    await post.load();
    post.resize(128, 64);
    const target = new MvRenderTarget(gl, 128, 64, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.blurType = 0;
    effect.blurStrength = 4;
    effect.blurDirection = 90;
    post.render(target);
    // Not the composite, and not both of them in the picture that is shown.
    assert.deepEqual(applied.map(drawn => [drawn.pass, drawn.keywords]), [[`${UBER}/PreDrectionalBlur`, []], [`${UBER}/DirectionalBlur`, ["_DIRECTIONAL_BLUR"]]]);
    const [pre, smear] = applied;
    const drawnTo = drawn => gl.attached.get(`${drawn.target.framebuffer}:0`);
    assert.deepEqual([pre.picture, gl.stored.get(drawnTo(pre))], [target.texture(0), { levels: 1, width: 128, height: 64 }]);
    assert.deepEqual([smear.picture, [...smear.size], drawnTo(smear)], [drawnTo(pre), [1 / 128, 1 / 64, 128, 64].map(Math.fround), post.picture]);
    assert.deepEqual([smear.value("_DirBlurStrength"), [...smear.value("_DirBlurDirection")]], [4, [1, 0]]);

    // Away from a point, with the blur that glows over the picture in the composite before it. The smear's keywords are for its own pass.
    effect.blurType = 1;
    effect.blurCenter[0] = 0.25;
    effect.blurCenter[1] = 0.5;
    effect.satAlpha = 0.5;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.slice(-2).map(drawn => [drawn.pass, drawn.keywords]), [[`${UBER}/PreDrectionalBlur`, ["_SATURATION_BLUR_V1"]], [`${UBER}/DirectionalBlur`, ["_RADIAL_BLUR"]]]);
    assert.deepEqual([...applied.at(-1).value("_DirBlurCenterPosition")], [0.25, 0.5]);

    // The picture is the same one frame after frame, and the fade goes on from the smear as from the composite.
    effect.fadeOut = 0.25;
    applied.length = 0;
    post.render(target);
    assert.deepEqual(applied.slice(-4).map(drawn => drawn.pass), [`${UBER}/PreDrectionalBlur`, `${UBER}/DirectionalBlur`, `${COPY}/BASE`, `${FADE}/FadeOutBlend`]);
    assert.equal(drawnTo(applied.at(-1)), post.picture);
});

test("a ripple that wants the noise of its video's data says that it has none", async () => {
    const { gl, stats, post } = pipeline();
    await post.load();
    const target = new MvRenderTarget(gl, 64, 32, { colors: 3, point: true });
    const { effect } = post;
    effect.bloomIntensity = 0;
    effect.distortionIntensity = 0.5;
    post.render(target);
    assert.deepEqual(stats.list("post"), []);
    effect.distortionNoise = true;
    post.render(target);
    assert.deepEqual(stats.list("post"), ["screen distortion: noise texture not read"]);
});

test("the composite built ahead for some settings is the one a frame with them draws", async () => {
    const { applied, warmed, post } = pipeline(published({ [UBER]: smearUberDocument() }));
    assert.equal(await post.load(), true);
    const target = new MvRenderTarget(context().gl, 64, 32, { colors: 3 });
    const settings = [
        () => {},
        () => { post.effect.satAlpha = 0.5; },
        () => { post.effect.satAlpha = 0.5; post.effect.saturationBlurType = MV_SATURATION_BLUR_V2; post.effect.blurStrength = 0.25; },
        () => { post.effect.blurStrength = 0.25; post.effect.blurType = MV_BLUR_RADIAL; post.effect.bloomIntensity = 1; },
    ];
    const composite = ([pass]) => pass.startsWith(UBER) && !pass.endsWith("SaturationBlur");
    for (const set of settings) {
        post.effect.reset();
        set();
        applied.length = warmed.length = 0;
        post.prepare([MvUber.keywordsOf(post.effect)]);
        post.render(target);
        assert.deepEqual(warmed.filter(composite), applied.map(drawn => [drawn.pass, drawn.keywords]).filter(composite));
    }
    // The glow's keyword is among them unless asked not to be, as the composite is told before the glow is made.
    post.effect.reset();
    post.effect.bloomIntensity = 1;
    assert.deepEqual([[...MvUber.keywordsOf(post.effect)], [...MvUber.keywordsOf(post.effect, new Set(), false)]], [["_BLOOM"], []]);
});

test("post-processing has the composites a video asks for built ahead, and no others", async () => {
    const { warmed, post } = pipeline(published({ [UBER]: smearUberDocument() }));
    // Before its shaders are read there is nothing to build.
    post.prepare();
    assert.deepEqual(warmed, []);
    assert.equal(await post.load(), true);
    const others = [`${COPY}/BASE`, `${FADE}/FadeOutBlend`];
    post.prepare([new Set(["_SATURATION_BLUR_V1"]), new Set(["_SATURATION_BLUR_V2", "_DIRECTIONAL_BLUR"])]);
    const composites = warmed.filter(([pass]) => pass.startsWith(UBER) && !pass.endsWith("SaturationBlur"));
    assert.deepEqual(composites, [
        [`${UBER}/Final`, ["_SATURATION_BLUR_V1"]],
        [`${UBER}/PreDrectionalBlur`, ["_SATURATION_BLUR_V2"]],
        [`${UBER}/DirectionalBlur`, ["_DIRECTIONAL_BLUR"]],
    ]);
    // The passes before the composite have one variant each, and are all built.
    for (const pass of others) assert.ok(warmed.some(([name]) => name === pass), pass);
    assert.ok(warmed.some(([name]) => name === `${UBER}/SaturationBlur`));
    assert.equal(warmed.filter(([name]) => name.startsWith(DOF)).length, DOF_PASSES.length);
    // Asked for nothing in particular: the composite of no effect.
    warmed.length = 0;
    post.prepare();
    assert.deepEqual(warmed.filter(([pass]) => pass.startsWith(UBER) && !pass.endsWith("SaturationBlur")), [[`${UBER}/Final`, []]]);
});
