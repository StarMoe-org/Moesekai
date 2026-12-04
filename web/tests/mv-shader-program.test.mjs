/**
 * The game's shaders as the player draws with them (src/lib/mv/shaderProgram.ts): the stage and
 * the programs of each pass, passes that stand for those of another shader, and the choice of a
 * program by keywords. The documents are made up.
 * Run with: node --experimental-strip-types --test tests/mv-shader-program.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_SHADER_ASSETS, MV_STAGE_BASE, MV_STAGE_EYELASH, MV_STAGE_OUTLINE, MvShaderLibrary, passOf, pickVariant } from "../src/lib/mv/shaderProgram.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { passState } from "./mv-helpers.mjs";

const TOON_V3 = "Sekai/Live/Character/Toon-v3";
const HIDDEN_V3 = "Hidden/Sekai/Live/Character/Toon-v3";
const HIDDEN_V1 = "Hidden/Sekai/Live/Character/Toon";
const EYE = "Sekai/Live/Character/Eye-Base";

const GLES3 = 4, GLES31 = 3;
const program = (keywords, vertex, fragment, type = GLES3) => ({ keywords, type, requirements: 0, vertex, fragment });
const pass = (name, tags, programs, state = passState()) => ({ kind: "pass", name, lod: 0, tags, state, programs });
const use = name => ({ kind: "use", use: name });
const property = (name, value, texture) => ({ name, type: texture ? 4 : 2, flags: 0, default: [value, 0, 0, 0], ...(texture ? { texture: { name: texture, dimension: 2 } } : {}) });
const document = (name, { keywords = [], properties = [], subShaders, sources = [] }) => ({
    format: "shader-program", version: 1, name, fallback: "", properties, keywords, keyword_flags: keywords.map(() => 1),
    sub_shaders: subShaders.map(passes => ({ lod: 0, tags: {}, passes })), sources,
});

/** A library over made-up documents by shader name, with the notes it makes and the assets it read. */
function library(documents) {
    const stats = new MvStats(), read = [];
    const byAsset = new Map(documents.map(entry => [MV_SHADER_ASSETS[entry.name], entry]));
    const shaders = new MvShaderLibrary(async asset => {
        read.push(asset);
        return byAsset.get(asset) ?? null;
    }, stats);
    return { shaders, stats, read };
}

const hiddenV3 = () => document(HIDDEN_V3, {
    keywords: ["_LAMBERT", "_UseFaceSDF", "USE_DITHER_ALPHA"],
    properties: [property("_OnlyHidden", 3)],
    sources: ["base.vert", "base.frag", "lambert.vert", "lambert.frag", "lash.vert", "lash.frag", "es31.vert", "es31.frag"],
    subShaders: [[
        pass("Base", { LIGHTMODE: "SRPDEFAULTUNLIT" }, [program([], 0, 1), program([0], 2, 3), program([0, 1], 6, 7, GLES31)]),
        pass("Outline", { LIGHTMODE: "SekaiOutline" }, []),
        pass("Eyelash", { LightMode: "SekaiEyelash" }, [program([], 4, 5)]),
    ]],
});
const hiddenV1 = () => document(HIDDEN_V1, {
    sources: ["outline.vert", "outline.frag"],
    subShaders: [[pass("OUTLINE", { LIGHTMODE: "SekaiOutline" }, [program([], 0, 1)], passState({ cull: 1 }))]],
});
const toonV3 = passes => document(TOON_V3, { properties: [property("_MainTex", 0, "white"), property("_DitherAlpha", 1)], subShaders: [passes, []] });

test("the keywords that are on choose a program of a pass", () => {
    const variant = (...keywords) => ({ id: keywords.join("+"), keywords, vertex: "", fragment: "" });
    const variants = [variant(), variant("A"), variant("B"), variant("A", "B"), variant("A", "C")];
    const known = { shader: "s", name: "p", stage: MV_STAGE_BASE, state: passState(), variants, known: new Set(["A", "B", "C"]) };
    const chosen = (...on) => pickVariant(known, new Set(on))?.id;
    assert.equal(chosen(), "");
    assert.equal(chosen("A"), "A");
    assert.equal(chosen("B", "A"), "A+B");
    // A keyword the pass was not built for does not count.
    assert.equal(chosen("A", "Z"), "A");
    // No program for exactly these: the one for the most of them, the earlier of two.
    assert.equal(chosen("A", "B", "C"), "A+B");
    assert.equal(chosen("C"), "");
    assert.equal(chosen("B", "C"), "B");
    assert.equal(pickVariant({ ...known, variants: [], known: new Set() }, new Set(["A"])), null);
});

test("a shader's own passes: stage, programs and keywords", async () => {
    const { shaders, stats } = library([hiddenV3(), hiddenV1()]);
    const shader = await shaders.load(HIDDEN_V3);
    assert.equal(shader.name, HIDDEN_V3);
    assert.deepEqual(shader.passes.map(entry => [entry.shader, entry.name, entry.stage]), [
        [HIDDEN_V3, "Base", MV_STAGE_BASE],
        // The pass without programs gives way to the one that is drawn in its place.
        [HIDDEN_V1, "OUTLINE", MV_STAGE_OUTLINE],
        [HIDDEN_V3, "Eyelash", MV_STAGE_EYELASH],
    ]);
    const base = passOf(shader, MV_STAGE_BASE);
    // Only the programs of OpenGL ES 3.0 are kept.
    assert.deepEqual(base.variants.map(variant => [variant.keywords, variant.vertex, variant.fragment]), [[[], "base.vert", "base.frag"], [["_LAMBERT"], "lambert.vert", "lambert.frag"]]);
    assert.deepEqual([...base.known], ["_LAMBERT"]);
    assert.equal(new Set(shader.passes.flatMap(entry => entry.variants.map(variant => variant.id))).size, 4);
    assert.equal(passOf(shader, MV_STAGE_OUTLINE).state.cull, 1);
    assert.equal(passOf(shader, "SEKAIMONITOR"), null);
    assert.deepEqual(stats.all(), {});
});

test("a pass without a tag belongs to the opaque stage", async () => {
    const eye = document(EYE, { sources: ["v", "f"], subShaders: [[pass("Base", { QUEUE: "Geometry" }, [program([], 0, 1)])]] });
    const shader = await library([eye]).shaders.load(EYE);
    assert.equal(passOf(shader, MV_STAGE_BASE).name, "Base");
});

test("a pass that stands for another shader's is that shader's pass, under the first shader's properties", async () => {
    const wrapper = toonV3([use(`${HIDDEN_V3}/BASE`), use(`${HIDDEN_V3}/eyelash`), use(`${HIDDEN_V3}/Outline`)]);
    const { shaders, stats, read } = library([wrapper, hiddenV3(), hiddenV1()]);
    const [shader, hidden] = await Promise.all([shaders.load(TOON_V3), shaders.load(HIDDEN_V3)]);
    assert.deepEqual(shader.passes.map(entry => `${entry.shader}/${entry.name}`), [`${HIDDEN_V3}/Base`, `${HIDDEN_V3}/Eyelash`, `${HIDDEN_V1}/OUTLINE`]);
    // The same pass, not a copy: a program is built once whichever shader names it.
    assert.equal(shader.passes[0], hidden.passes[0]);
    assert.deepEqual([...shader.properties.keys()], ["_MainTex", "_DitherAlpha"]);
    assert.equal(shader.properties.get("_MainTex").texture.name, "white");
    assert.deepEqual([...hidden.properties.keys()], ["_OnlyHidden"]);
    // Every document is read once.
    assert.deepEqual([...read].sort(), [MV_SHADER_ASSETS[TOON_V3], MV_SHADER_ASSETS[HIDDEN_V3], MV_SHADER_ASSETS[HIDDEN_V1]].sort());
    assert.deepEqual(stats.all(), {});
});

test("the passes that mirror a character on the floor are left out unread", async () => {
    const wrapper = toonV3([use(`${HIDDEN_V3}/Base`), use("Hidden/Sekai/Live/Reflection/Character-Caster")]);
    const { shaders, stats, read } = library([wrapper, hiddenV3(), hiddenV1()]);
    const shader = await shaders.load(TOON_V3);
    assert.deepEqual(shader.passes.map(entry => entry.name), ["Base"]);
    assert.deepEqual(read, [MV_SHADER_ASSETS[TOON_V3], MV_SHADER_ASSETS[HIDDEN_V3]]);
    assert.deepEqual(stats.all(), {});
});

test("what cannot be found is noted, and the rest is drawn", async () => {
    const wrapper = toonV3([use(`${HIDDEN_V3}/Base`), use(`${HIDDEN_V3}/Missing`), use("Some/Other/Shader/Base")]);
    const { shaders, stats } = library([wrapper, hiddenV3()]);
    const shader = await shaders.load(TOON_V3);
    assert.deepEqual(shader.passes.map(entry => entry.name), ["Base"]);
    assert.deepEqual(stats.list("shader pass"), [`${HIDDEN_V3}/Missing`]);
    assert.deepEqual(stats.list("shader"), ["Some/Other/Shader"]);
    // A shader the player has no asset for, and one whose asset is not published.
    assert.equal(await shaders.load("Sekai/Stage/Unknown"), null);
    assert.equal(await shaders.load(EYE), null);
    assert.deepEqual(stats.list("shader"), ["Some/Other/Shader", "Sekai/Stage/Unknown", EYE]);
    // The stand-in of the outline is not published either: the pass stays, without programs.
    const hidden = await shaders.load(HIDDEN_V3);
    assert.deepEqual(passOf(hidden, MV_STAGE_OUTLINE).variants, []);
    assert.ok(stats.list("shader").includes(HIDDEN_V1));
});

test("a document that could not be read is read again", async () => {
    const stats = new MvStats();
    let attempts = 0;
    const shaders = new MvShaderLibrary(async () => {
        if (attempts++ === 0) throw new Error("offline");
        return document(EYE, { sources: ["v", "f"], subShaders: [[pass("Base", {}, [program([], 0, 1)])]] });
    }, stats);
    await assert.rejects(shaders.load(EYE), /offline/);
    assert.equal((await shaders.load(EYE)).passes.length, 1);
    assert.equal(attempts, 2);
});

test("state that is not applied is noted once for a pass", async () => {
    const odd = document(HIDDEN_V3, { sources: ["v", "f"], subShaders: [[pass("Base", {}, [program([], 0, 1)], passState({ z_clip: 0 }))]] });
    const { shaders, stats } = library([toonV3([use(`${HIDDEN_V3}/Base`)]), odd]);
    await shaders.load(TOON_V3);
    await shaders.load(HIDDEN_V3);
    assert.deepEqual(stats.all(), { "pass state": { [`${HIDDEN_V3}/Base: depth clamp`]: 1 } });
});
