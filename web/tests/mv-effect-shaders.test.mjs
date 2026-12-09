/**
 * The shaders only the effects carry (src/lib/mv/publication.ts, src/lib/mv/shaderProgram.ts): the
 * effects' asset is read in both its versions, the second holding the shader-program documents of
 * those shaders as members `shader/<n>` that its materials name in `shaderProgram`. The documents
 * are made up after those of the game (`Universal Render Pipeline/Particles/Unlit`,
 * `Particles/Standard Unlit`, `Universal Render Pipeline/Lit`).
 * Run with: node --experimental-strip-types --test tests/mv-effect-shaders.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MvDocumentError, MvPublication } from "../src/lib/mv/publication.ts";
import { MV_FORMS } from "../src/lib/mv/core/config.ts";
import { MV_STAGE_BASE, MvShaderLibrary, mvMaterialShader, passOf, pickVariant } from "../src/lib/mv/shaderProgram.ts";
import { MvStats } from "../src/lib/mv/stats.ts";
import { MvGlobals } from "../src/lib/mv/globals.ts";
import { MvMaterial } from "../src/lib/mv/material.ts";
import { MvPassState } from "../src/lib/mv/gl/state.ts";
import { passState, recordingContext } from "./mv-helpers.mjs";

const ROOT = "https://assets.example/jp@v1/";
const EFFECT = "live_pv/timeline/0282/effect/timeline";
const URP_UNLIT = "Universal Render Pipeline/Particles/Unlit";
const URP_LIT = "Universal Render Pipeline/Lit";
const STANDARD_UNLIT = "Particles/Standard Unlit";

const GLES3 = 4, METAL = 23;
const program = (keywords, vertex, fragment, type = GLES3) => ({ keywords, type, requirements: 0, vertex, fragment });
const pass = (name, tags, programs) => ({ kind: "pass", name, lod: 0, tags, state: passState(), programs });
const grab = () => ({ kind: "grab", texture: "_GrabTexture", tags: { LIGHTMODE: "GRABPASS" } });
const shaderDocument = (name, passes, { keywords = [], sources = [] } = {}) => ({
    format: "shader-program", version: 1, name, fallback: "", properties: [], keywords, keyword_flags: keywords.map(() => 1),
    sub_shaders: [{ lod: 0, tags: { RenderPipeline: "UniversalPipeline" }, passes }], sources,
});

/** URP's particle shader: the pass drawn, with no `LIGHTMODE`, then the passes of depth alone. */
const urpUnlit = () => shaderDocument(URP_UNLIT, [
    pass("ForwardLit", { RenderType: "Opaque" }, [program([], 0, 1), program([0], 2, 3), program([0, 1], 4, 5)]),
    pass("DepthOnly", { LIGHTMODE: "DepthOnly" }, [program([], 6, 7)]),
    pass("DepthNormalsOnly", { LIGHTMODE: "DepthNormalsOnly" }, []),
], { keywords: ["_SURFACE_TYPE_TRANSPARENT", "INSTANCING_ON"], sources: ["v", "f", "v transparent", "f transparent", "v instanced", "f instanced", "v depth", "f depth"] });

const member = (role, extension = "json") => ({ role, extension, size: 0, sha256: `hash-of-${role}`, media_type: "" });
const effectAsset = (version, roles) => ({
    format: "asset", version: 1, name: EFFECT, form: "music-video-effect", form_version: version, fingerprint: "", sources: [],
    members: [member("timeline"), member("model", "glb"), ...roles.map(role => member(role))], references: [],
});

/** A version that publishes the effects' asset `found` and the files `files` under the root. */
function published(found, files) {
    const requests = [];
    const source = {
        async asset(name) {
            if (name !== EFFECT) throw Object.assign(new Error(name), { reason: "missing" });
            return found;
        },
        file(document, role) {
            const entry = document.members.find(item => item.role === role);
            return entry ? { sha256: entry.sha256, url: `${ROOT}${document.name}/${role}.${entry.extension}` } : null;
        },
        async files() {
            return [];
        },
    };
    const request = async url => {
        requests.push(url.slice(ROOT.length));
        const body = files[url.slice(ROOT.length)];
        return body === undefined ? new Response("", { status: 503 }) : new Response(JSON.stringify(body));
    };
    return { publication: new MvPublication(source, request), requests };
}

/** A library whose shaders found by name are `byName`, with the notes it makes and the assets it read. */
function library(byName = {}) {
    const stats = new MvStats(), read = [];
    const shaders = new MvShaderLibrary(async asset => {
        read.push(asset);
        return byName[asset] ?? null;
    }, stats);
    return { shaders, stats, read };
}

/** The shaders a model file's asset holds, by member, counting how often each is read. */
function holding(asset, documents) {
    const reads = [];
    return {
        file: {
            asset,
            async ownShader(n) {
                reads.push(n);
                return documents[n] ?? null;
            },
        },
        reads,
    };
}

test("the effects are read in both versions of their form, and in no other", async () => {
    assert.deepEqual(MV_FORMS["music-video-effect"], [1, 2]);
    const timeline = { format: "music-video-effect", version: 1, objects: [] };
    for (const version of [1, 2]) {
        const { publication } = published(effectAsset(version, []), { [`${EFFECT}/timeline.json`]: timeline });
        const found = await publication.effectAsset(282);
        assert.equal(found.form_version, version);
        // The document of the timeline is of its first version in both.
        assert.deepEqual(await publication.effectTimeline(found), timeline);
    }
    for (const version of [0, 3]) {
        await assert.rejects(published(effectAsset(version, []), {}).publication.effectAsset(282), error => error instanceof MvDocumentError && error.reason === "format");
    }
});

test("a shader only the effects carry is read from the member of their asset", async () => {
    const urp = urpUnlit();
    const { publication, requests } = published(effectAsset(2, ["shader/0", "shader/1"]), {
        [`${EFFECT}/shader/0.json`]: urp,
        [`${EFFECT}/shader/1.json`]: { ...urp, version: 2 },
    });
    const found = await publication.effectAsset(282);
    assert.deepEqual(await publication.ownShader(found, 0), urp);
    assert.deepEqual(requests, [`${EFFECT}/shader/0.json`]);
    // A member the asset does not have is asked for nowhere; one of a version the player does not read is refused.
    assert.equal(await publication.ownShader(found, 2), null);
    assert.equal(requests.length, 1);
    await assert.rejects(publication.ownShader(found, 1), error => error instanceof MvDocumentError && error.reason === "format");
    // An asset of the first version has no such members.
    const old = published(effectAsset(1, []), {});
    assert.equal(await old.publication.ownShader(await old.publication.effectAsset(282), 0), null);
});

test("a material that names a member draws with its document, any other with the shader of its name", async () => {
    const named = shaderDocument("Sekai/Particles/Additive", [pass("Base", {}, [program([], 0, 1)])], { sources: ["v", "f"] });
    const { shaders, stats, read } = library({ "shader/particles/particle add": named });
    const { file, reads } = holding(EFFECT, { 0: urpUnlit() });
    const own = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file);
    assert.equal(own.name, URP_UNLIT);
    // Another material of the same member is the same shader, read once.
    assert.equal(await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file), own);
    assert.deepEqual(reads, [0]);
    // A material without the key finds its shader by name, as in the first version: URP's has no asset of its name.
    assert.equal((await mvMaterialShader(shaders, { shader: "Sekai/Particles/Additive" }, file)).name, "Sekai/Particles/Additive");
    assert.equal(await mvMaterialShader(shaders, { shader: URP_UNLIT }, file), null);
    assert.deepEqual(read, ["shader/particles/particle add"]);
    assert.deepEqual(stats.list("shader"), [URP_UNLIT]);
});

test("URP's pass without a LIGHTMODE is drawn in the opaque stage, the passes of depth alone in none", async () => {
    const { shaders, stats } = library();
    const { file } = holding(EFFECT, { 0: urpUnlit() });
    const shader = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file);
    assert.deepEqual(shader.passes.map(entry => [entry.name, entry.stage]), [["ForwardLit", MV_STAGE_BASE], ["DepthOnly", "DEPTHONLY"], ["DepthNormalsOnly", "DEPTHNORMALSONLY"]]);
    const base = passOf(shader, MV_STAGE_BASE);
    assert.equal(base.name, "ForwardLit");
    // The game's transparent particle materials have the keyword of a transparent surface, and are not drawn instanced.
    assert.equal(pickVariant(base, new Set(["_SURFACE_TYPE_TRANSPARENT"])).vertex, "v transparent");
    assert.equal(pickVariant(base, new Set()).vertex, "v");
    assert.deepEqual(stats.all(), {});
});

test("a pass that grabs the picture is not drawn, and the pass after it is", async () => {
    const standardUnlit = shaderDocument(STANDARD_UNLIT, [grab(), pass("", { RenderType: "Opaque" }, [program([], 0, 1), program([0], 2, 3)])], {
        keywords: ["_ALPHABLEND_ON"], sources: ["v", "f", "v blend", "f blend"],
    });
    const { shaders } = library();
    const shader = await mvMaterialShader(shaders, { shader: STANDARD_UNLIT, shaderProgram: 0 }, holding(EFFECT, { 0: standardUnlit }).file);
    assert.equal(shader.passes.length, 1);
    assert.equal(shader.passes[0].stage, MV_STAGE_BASE);
    assert.equal(pickVariant(shader.passes[0], new Set(["_ALPHABLEND_ON"])).fragment, "f blend");
});

test("URP's lit shader and the engine's Standard stay undrawn, their members unread", async () => {
    const { shaders, stats } = library();
    const lit = shaderDocument(URP_LIT, [pass("DepthOnly", { LIGHTMODE: "DepthOnly" }, [program([], 0, 1)])], { sources: ["v", "f"] });
    const { file, reads } = holding(EFFECT, { 0: lit, 1: shaderDocument("Standard", []) });
    assert.equal(await mvMaterialShader(shaders, { shader: URP_LIT, shaderProgram: 0 }, file), null);
    assert.equal(await mvMaterialShader(shaders, { shader: "Standard", shaderProgram: 1 }, file), null);
    assert.deepEqual(reads, []);
    assert.deepEqual(stats.all(), {});
});

test("a member that is not there, or holds another shader, is noted and not drawn", async () => {
    const { shaders, stats } = library();
    const { file } = holding(EFFECT, { 1: urpUnlit() });
    assert.equal(await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file), null);
    assert.equal(await mvMaterialShader(shaders, { shader: "Mobile/Particles/Multiply", shaderProgram: 1 }, file), null);
    assert.deepEqual(stats.list("shader"), [`${URP_UNLIT} (${EFFECT}#shader/0)`, `Mobile/Particles/Multiply (${EFFECT}#shader/1)`]);
});

test("a shader built without programs of OpenGL ES 3.0 has passes that draw nothing", async () => {
    const metal = shaderDocument(URP_UNLIT, [pass("ForwardLit", {}, [program([], 0, 1, METAL)])], { sources: ["metal v", "metal f"] });
    const { shaders, stats } = library();
    const shader = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, holding(EFFECT, { 0: metal }).file);
    const base = passOf(shader, MV_STAGE_BASE);
    assert.deepEqual(base.variants, []);
    assert.equal(pickVariant(base, new Set()), null);
    assert.deepEqual(stats.all(), {});
});

test("documents of one name in two assets are two shaders, whose programs are told apart", async () => {
    const { shaders } = library();
    const first = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, holding(EFFECT, { 0: urpUnlit() }).file);
    const other = "live_pv/timeline/0537/effect/timeline";
    const changed = urpUnlit();
    changed.sources[0] = "v of another build";
    const second = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, holding(other, { 0: changed }).file);
    assert.notEqual(first, second);
    const ids = shader => shader.passes.flatMap(entry => entry.variants.map(variant => variant.id));
    assert.equal(ids(first).filter(id => ids(second).includes(id)).length, 0);
    assert.equal(passOf(second, MV_STAGE_BASE).variants[0].vertex, "v of another build");
});

test("a member that could not be read is read again", async () => {
    const { shaders } = library();
    let attempts = 0;
    const file = {
        asset: EFFECT,
        async ownShader() {
            if (attempts++ === 0) throw new Error("offline");
            return urpUnlit();
        },
    };
    await assert.rejects(mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file), /offline/);
    assert.equal((await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file)).name, URP_UNLIT);
    assert.equal(attempts, 2);
});

/** A material of `shader` with what its file stores, on a renderer that has only what is set for all shaders. */
function materialOf(shader, stored = {}) {
    const stats = new MvStats();
    return { material: new MvMaterial({ globals: new MvGlobals(), stats }, "fx", shader, stored, []), stats };
}

test("a UI shader's depth test is Unity's own for meshes off a canvas: less or equal", async () => {
    const { shaders } = library();
    const ui = shaderDocument("Sekai/RankLive/UI/AlphaClip", [
        pass("Default", {}, [program([], 0, 1)]),
    ], { sources: ["v", "f"] });
    ui.sub_shaders[0].passes[0].state = passState({ z_test: { property: "unity_GUIZTestMode", value: 0 } });
    const { file } = holding(EFFECT, { 0: ui });
    const shader = await mvMaterialShader(shaders, { shader: "Sekai/RankLive/UI/AlphaClip", shaderProgram: 0 }, file);
    const { material } = materialOf(shader);
    const gl = recordingContext();
    new MvPassState(gl).apply(shader.passes[0].state, value => (typeof value === "object" ? material.number(value.property) : value));
    assert.ok(gl.calls.some(call => call[0] === "depthFunc" && call[1] === "LEQUAL"), JSON.stringify(gl.calls));
});

test("URP's blend operation from a property is noted only where it is one OpenGL ES does not have", async () => {
    const { shaders } = library();
    const document = urpUnlit();
    const forward = document.sub_shaders[0].passes[0];
    forward.state = passState();
    forward.state.blend = [{ ...forward.state.blend[0], op: { property: "_BlendOp", value: 0 } }];
    const { file } = holding(EFFECT, { 0: document });
    const shader = await mvMaterialShader(shaders, { shader: URP_UNLIT, shaderProgram: 0 }, file);
    assert.deepEqual(materialOf(shader, { floats: { _BlendOp: 0 } }).stats.all(), {});
    assert.deepEqual(materialOf(shader).stats.all(), {});
    assert.deepEqual(materialOf(shader, { floats: { _BlendOp: 6 } }).stats.list("pass state"), [`${URP_UNLIT}/ForwardLit: blend operation`]);
});
