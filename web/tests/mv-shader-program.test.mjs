/**
 * The game's shaders as the player draws with them (src/lib/mv/shaderProgram.ts): the asset of a
 * shader by its name, its render queue, the stage and the programs of each pass, passes that
 * stand for those of another shader, and the choice of a program by keywords. The documents are
 * made up.
 * Run with: node --experimental-strip-types --test tests/mv-shader-program.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    MV_QUEUE_DEFAULT, MV_SHADER_ASSETS, MV_SHADERS_NOT_DRAWN, MV_STAGE_BASE, MV_STAGE_EYELASH, MV_STAGE_OUTLINE, MvShaderLibrary, mvQueueOf, mvShaderAssets, passOf,
    pickVariant,
} from "../src/lib/mv/shaderProgram.ts";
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
const document = (name, { keywords = [], properties = [], subShaders, sources = [], tags = {} }) => ({
    format: "shader-program", version: 1, name, fallback: "", properties, keywords, keyword_flags: keywords.map(() => 1),
    sub_shaders: subShaders.map(passes => ({ lod: 0, tags, passes })), sources,
});
/** The asset a shader is looked for first. */
const assetOf = name => mvShaderAssets(name)[0];

/** A library over made-up documents by shader name, with the notes it makes and the assets it read. */
function library(documents) {
    const stats = new MvStats(), read = [];
    const byAsset = new Map(documents.map(entry => [entry.asset ?? assetOf(entry.name), entry]));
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

test("the name of a shader gives the assets it may be", () => {
    // A live shader is a file named after it, in one of the two directories of live shaders.
    assert.deepEqual(mvShaderAssets("Sekai/Live/Stage/LightMap"), ["shader/live/stage-lightmap", "shader/extend_live/stage-lightmap"]);
    assert.deepEqual(mvShaderAssets("Sekai/Live/Brightness/ColorMap-Add"), ["shader/live/brightness-colormap-add", "shader/extend_live/brightness-colormap-add"]);
    assert.deepEqual(mvShaderAssets("Hidden/Sekai/Live/Reflection"), ["shader/live/hidden-reflection", "shader/extend_live/hidden-reflection"]);
    assert.deepEqual(mvShaderAssets(HIDDEN_V1), ["shader/live/hidden-character-toon", "shader/extend_live/hidden-character-toon"]);
    // One that is kept elsewhere is listed, and looked for nowhere else.
    assert.deepEqual(mvShaderAssets(TOON_V3), ["shader/live/characterbrushup/character-toon-v3"]);
    assert.deepEqual(mvShaderAssets("Sekai/Live/Stage/LightMap-Cutout"), ["shader/extend_live/stage-lightmap-cutout"]);
    // One whose file is named otherwise than the shader: the cast shadows of the performers.
    assert.deepEqual(mvShaderAssets("Sekai/Live/Character/Shadow-Directional"), ["shader/live/character-directionalshadow"]);
    assert.deepEqual(mvShaderAssets("Sandbox/Standard"), ["shader/sandbox/standard"]);
    assert.deepEqual(mvShaderAssets("Sekai/Particles/Additive+AlphaBlend"), ["shader/particles/particle add + alpha blend"]);
    // The shaders of the engine and of Unity's pipeline that the effects' bundle carries compiled have none.
    assert.deepEqual(mvShaderAssets("Particles/Standard Unlit"), []);
    assert.deepEqual(mvShaderAssets("Universal Render Pipeline/Particles/Unlit"), []);
    // The shaders of post-processing come with the game itself, under the paths it loads them by.
    assert.deepEqual(mvShaderAssets("Hidden/Sekai/V2/UberPost"), ["player/shaders/sekaiuberpostv2"]);
    assert.deepEqual(mvShaderAssets("Hidden/Sekai/PostEffect/Copy"), ["player/shaders/posteffect/hidden/copy"]);
    // Any other shader is not one of the live shows.
    assert.deepEqual(mvShaderAssets("Universal Render Pipeline/Lit"), []);
    assert.deepEqual(mvShaderAssets("Sekai/Live/"), []);
    assert.deepEqual(mvShaderAssets("Sekai/Stage/Unknown"), []);
    for (const [name, asset] of Object.entries(MV_SHADER_ASSETS)) assert.deepEqual(mvShaderAssets(name), [asset]);
});

/** The shaders the materials of the game's stages and decorations name, and the asset of each. */
const STAGE_SHADERS = [
    ["Sandbox/Standard", "shader/sandbox/standard"],
    ["Sekai/Live/Brightness/Add", "shader/live/brightness-add"],
    ["Sekai/Live/Brightness/Billboard-Add", "shader/live/brightness-billboard-add"],
    ["Sekai/Live/Brightness/Billboard-Transparent", "shader/live/brightness-billboard-transparent"],
    ["Sekai/Live/Brightness/ColorMap", "shader/live/brightness-colormap"],
    ["Sekai/Live/Brightness/ColorMap-Add", "shader/live/brightness-colormap-add"],
    ["Sekai/Live/Brightness/LightMap", "shader/live/brightness-lightmap"],
    ["Sekai/Live/Brightness/Monitor", "shader/live/brightness-monitor"],
    ["Sekai/Live/Brightness/RimDark-Add", "shader/live/brightness-rimdark-add"],
    ["Sekai/Live/Brightness/RimDark-Transparent", "shader/live/brightness-rimdark-transparent"],
    ["Sekai/Live/Brightness/SphereMap", "shader/extend_live/brightness-spheremap"],
    ["Sekai/Live/Brightness/Transparent", "shader/live/brightness-transparent"],
    ["Sekai/Live/CameraProp/Default", "shader/live/cameraprop-default"],
    ["Sekai/Live/CameraProp/Transparent", "shader/live/cameraprop-transparent"],
    ["Sekai/Live/Character/Toon", "shader/live/character-toon"],
    ["Sekai/Live/Default/Add", "shader/live/default-add"],
    ["Sekai/Live/Default/ColorMap-Add", "shader/live/default-colormap-add"],
    ["Sekai/Live/Default/ColorMap-Add-Smoke", "shader/live/default-colormap-add-smoke"],
    ["Sekai/Live/Default/ColorMap-Smoke", "shader/extend_live/default-colormap-smoke"],
    ["Sekai/Live/Default/Soft-Transparent", "shader/extend_live/default-soft-transparent"],
    ["Sekai/Live/Default/Texture", "shader/live/default-texture"],
    ["Sekai/Live/Default/Transparent", "shader/live/default-transparent"],
    ["Sekai/Live/Flare/ColorMap-Add", "shader/live/flare-colormap-add"],
    ["Sekai/Live/Particle/ColorMap-Transparent", "shader/extend_live/particle-colormap-transparent"],
    ["Sekai/Live/Particle/Uber-Brightness", "shader/live/particle-uber-brightness"],
    ["Sekai/Live/Particle/Uber-Opaque", "shader/live/particle-uber-opaque"],
    ["Sekai/Live/Particle/Uber-Transparent", "shader/live/particle-uber-transparent"],
    ["Sekai/Live/Specular/Transparent", "shader/live/specular-transparent"],
    ["Sekai/Live/Stage/ColorMap", "shader/live/stage-colormap"],
    ["Sekai/Live/Stage/LightMap", "shader/live/stage-lightmap"],
    ["Sekai/Live/Stage/LightMap-Cutout", "shader/extend_live/stage-lightmap-cutout"],
    ["Sekai/Live/Stage/LightMap-Emission", "shader/extend_live/stage-lightmap-emission"],
    ["Sekai/Live/Stage/LightMap-Reflection", "shader/live/stage-lightmap-reflection"],
    ["Sekai/Live/Stage/LightMap-Transparent", "shader/extend_live/stage-lightmap-transparent"],
    ["Sekai/Live/Stage/Texture", "shader/live/stage-texture"],
];

test("every shader of the stages is found where it is kept, the listed ones at once", () => {
    for (const [name, asset] of STAGE_SHADERS) {
        const assets = mvShaderAssets(name);
        assert.ok(assets.includes(asset), name);
        // One that is not in the first directory is listed, so that nothing is asked for in vain.
        if (!asset.startsWith("shader/live/")) assert.deepEqual(assets, [asset], name);
    }
});

test("a shader is found in the second directory when the first has none of its name", async () => {
    const name = "Sekai/Live/Stage/Made-Up";
    const made = { ...document(name, { sources: ["v", "f"], subShaders: [[pass("", {}, [program([], 0, 1)])]] }), asset: "shader/extend_live/stage-made-up" };
    // The file of the name in the first directory holds another shader.
    const other = { ...document("Sekai/Live/Stage/Other", { subShaders: [[]] }), asset: "shader/live/stage-made-up" };
    const { shaders, stats, read } = library([made, other]);
    assert.equal((await shaders.load(name)).name, name);
    assert.deepEqual(read, ["shader/live/stage-made-up", "shader/extend_live/stage-made-up"]);
    assert.deepEqual(stats.all(), {});
});

test("the queue tag of a shader gives the render queue of its materials", async () => {
    assert.equal(mvQueueOf({}), MV_QUEUE_DEFAULT);
    assert.equal(mvQueueOf({ RenderType: "Opaque" }), 2000);
    assert.equal(mvQueueOf({ QUEUE: "Background" }), 1000);
    assert.equal(mvQueueOf({ QUEUE: "Geometry" }), 2000);
    assert.equal(mvQueueOf({ QUEUE: "Geometry+1" }), 2001);
    assert.equal(mvQueueOf({ QUEUE: "AlphaTest" }), 2450);
    assert.equal(mvQueueOf({ Queue: "Transparent" }), 3000);
    assert.equal(mvQueueOf({ queue: "transparent-1" }), 2999);
    assert.equal(mvQueueOf({ QUEUE: "Transparent+10" }), 3010);
    assert.equal(mvQueueOf({ QUEUE: "Overlay" }), 4000);
    // Not a queue: the shader's materials are drawn with the opaque ones.
    assert.equal(mvQueueOf({ QUEUE: "Somewhere" }), 2000);
    assert.equal(mvQueueOf({ QUEUE: "" }), 2000);
    // The queue of a shader is that of the sub-shader its passes are taken from.
    const glass = document("Sekai/Live/Stage/Glass", { tags: { QUEUE: "Transparent-1", RenderType: "Transparent" }, subShaders: [[]] });
    assert.equal((await library([glass]).shaders.load("Sekai/Live/Stage/Glass")).queue, 2999);
    assert.equal((await library([hiddenV1()]).shaders.load(HIDDEN_V1)).queue, 2000);
});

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
    assert.deepEqual([...read].sort(), [assetOf(TOON_V3), assetOf(HIDDEN_V3), assetOf(HIDDEN_V1)].sort());
    assert.deepEqual(stats.all(), {});
});

test("the passes that mirror a character on the floor are left out unread", async () => {
    const wrapper = toonV3([use(`${HIDDEN_V3}/Base`), use("Hidden/Sekai/Live/Reflection/Character-Caster")]);
    const { shaders, stats, read } = library([wrapper, hiddenV3(), hiddenV1()]);
    const shader = await shaders.load(TOON_V3);
    assert.deepEqual(shader.passes.map(entry => entry.name), ["Base"]);
    assert.deepEqual(read, [assetOf(TOON_V3), assetOf(HIDDEN_V3)]);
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

test("a shader the game draws nothing of is neither read nor noted", async () => {
    const { shaders, stats, read } = library([]);
    for (const name of MV_SHADERS_NOT_DRAWN) assert.equal(await shaders.load(name), null);
    assert.ok(MV_SHADERS_NOT_DRAWN.has("Universal Render Pipeline/Lit"));
    assert.deepEqual(read, []);
    assert.deepEqual(stats.all(), {});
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

