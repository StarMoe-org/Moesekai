/**
 * Reading a music video from a published output (src/lib/mv/publication.ts): which assets read as
 * absent, which are refused, and that the documents and binaries arrive checked.
 * Run with: node --experimental-strip-types --test tests/mv-publication.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_CLIENT_ASSETS, MvDocumentError, MvPublication } from "../src/lib/mv/publication.ts";
import { MvFormatError, mvFailureOf } from "../src/lib/mv/core/config.ts";
import { encodeClip } from "./mv-helpers.mjs";

const ROOT = "https://assets.example/jp@v1/";
const CLIENT_ROOT = "https://assets.example/client/jp@7.1.1-c1/";

/** The error the costume pages' reader gives for an asset that is not published. */
class Missing extends Error {
    reason = "missing";
}

const asset = (name, form, members, rest = {}) => ({
    format: "asset", version: 1, name, form, form_version: 1, fingerprint: "", sources: [],
    members: members.map(([role, extension, size = 0]) => ({ role, extension, size, sha256: `hash-of-${role}`, media_type: "" })), references: [], ...rest,
});

/**
 * A published version: `assets` by name, `files` by path under the root. Follows the layout of a
 * real one: an asset of one file is `<name>.<extension>`, one of several `<name>/<role>.<extension>`.
 */
function published(assets, files = {}, client = undefined) {
    const requests = [];
    const lookups = [];
    const source = view(ROOT, assets, lookups);
    const request = async (url, init) => {
        requests.push([url.startsWith(CLIENT_ROOT) ? `client:${url.slice(CLIENT_ROOT.length)}` : url.slice(ROOT.length), init?.signal ?? null]);
        const body = url.startsWith(CLIENT_ROOT) ? files[`client:${url.slice(CLIENT_ROOT.length)}`] : files[url.slice(ROOT.length)];
        if (body === undefined) return new Response("", { status: 503 });
        return new Response(typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body));
    };
    // `client`: the assets of the client view by name; null for a server without one, an error for one that cannot be opened.
    const opens = { count: 0 };
    const open = client === undefined ? undefined : async () => {
        opens.count++;
        if (client instanceof Error) throw client;
        return client && view(CLIENT_ROOT, client, lookups);
    };
    return { publication: new MvPublication(source, request, open), requests, lookups, opens };
}

/** A view at `root` with `assets` by name, as the costume pages' reader gives it. */
function view(root, assets, lookups) {
    return {
        async asset(name) {
            lookups.push(name);
            const found = assets[name];
            if (found instanceof Error) throw found;
            if (!found) throw new Missing(name);
            return found;
        },
        file(document, role) {
            const member = document.members.find(entry => entry.role === role);
            if (!member) return null;
            const path = document.members.length === 1 ? document.name : `${document.name}/${role}`;
            return { sha256: member.sha256, url: `${root}${path}.${member.extension}` };
        },
        async files(directory) {
            lookups.push(directory);
            // The documents of the assets right in the directory, and the files of those of one member.
            return Object.values(assets).filter(found => found.name?.startsWith(directory) && !found.name.slice(directory.length).includes("/"))
                .flatMap(found => [`${found.name.slice(directory.length)}.asset.json`, ...(found.members.length === 1 ? [`${found.name.slice(directory.length)}.${found.members[0].extension}`] : [])]);
        },
    };
}

const refused = (reason, detail) => error => error instanceof MvDocumentError && error.reason === reason && (!detail || error.message.includes(detail));

test("the data of a video is read from the asset of its id", async () => {
    const data = { id: 1, name: "made up", characterInfos: [{ id: 21 }] };
    const { publication, requests, lookups } = published(
        { "live_pv/mv_data/0001/data": asset("live_pv/mv_data/0001/data", "music-video-data", [["data", "json"]]) },
        { "live_pv/mv_data/0001/data.json": data },
    );
    assert.deepEqual(await publication.data(1), data);
    assert.deepEqual(lookups, ["live_pv/mv_data/0001/data"]);
    assert.deepEqual(requests, [["live_pv/mv_data/0001/data.json", null]]);
    assert.equal(await publication.data(728), null, "a video the version does not have");
    assert.equal(lookups[1], "live_pv/mv_data/0728/data");
});

test("an asset that cannot be read is refused, each for its reason", async () => {
    const name = "live_pv/mv_data/0002/data";
    const cases = [
        [asset(name, "music-video-data", [], { error: { code: "unsupported", message: "" } }), {}, refused("failed", "unsupported")],
        [asset(name, "music-video-data", [["data", "json"]], { form_version: 2 }), {}, refused("format", "music-video-data 2")],
        [asset(name, "music-video-timeline", [["data", "json"]]), {}, refused("format")],
        [asset(name, "music-video-data", [["other", "json"]]), {}, refused("missing", `${name}#data`)],
        [asset(name, "music-video-data", [["data", "json"]]), { "live_pv/mv_data/0002/data.json": { id: 2 } }, error => error instanceof MvFormatError && error.what === "data"],
        [asset(name, "music-video-data", [["data", "json"]]), { "live_pv/mv_data/0002/data.json": "null" }, error => error instanceof MvFormatError],
        [asset(name, "music-video-data", [["data", "json"]]), {}, error => !(error instanceof MvDocumentError) && /^503 /.test(error.message)],
        [new Error("offline"), {}, error => error.message === "offline"],
        [Object.assign(new Error("another version"), { reason: "format" }), {}, error => error.reason === "format"],
    ];
    for (const [document, files, expected] of cases) {
        await assert.rejects(published({ [name]: document }, files).publication.data(2), expected);
    }
});

test("a timeline is read part by part, and a part the video lacks is absent", async () => {
    const name = "live_pv/timeline/0074/camera/timeline";
    const document = { format: "music-video-timeline", version: 1, objects: [] };
    const clip = encodeClip({ name: "camera_0074", stop: 3, constants: [1.5], bindings: [[7, 99, 114, 0, -1, 0]] });
    const texels = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const several = asset(name, "music-video-timeline", [["timeline", "json", 20], ["clip/3", "bin", clip.length], ["bytes/abc", "bin", texels.length]]);
    const { publication, requests } = published({ [name]: several }, {
        "live_pv/timeline/0074/camera/timeline/timeline.json": document,
        "live_pv/timeline/0074/camera/timeline/clip/3.bin": clip,
        "live_pv/timeline/0074/camera/timeline/bytes/abc.bin": texels,
    });
    const found = await publication.timelineAsset(74, "camera");
    assert.equal(found, several);
    assert.equal(await publication.timelineAsset(74, "cutin"), null);
    assert.deepEqual(await publication.timeline(found), document);
    assert.deepEqual([publication.size(found, "timeline"), publication.size(found, "clip/3"), publication.size(found, "clip/4")], [20, clip.length, 0]);

    const signal = new AbortController().signal;
    const read = await publication.clip(found, "clip/3", { signal });
    assert.deepEqual([read.name, read.stopTime, read.curveCount], ["camera_0074", 3, 1]);
    assert.deepEqual(requests.at(-1), ["live_pv/timeline/0074/camera/timeline/clip/3.bin", signal]);
    await assert.rejects(publication.clip(found, "clip/4"), refused("missing", "clip/4"));
    // What an object of the timeline holds beside the document comes as it is.
    assert.deepEqual([...new Uint8Array(await publication.bytes(found, "bytes/abc", { signal }))], [...texels]);
    assert.deepEqual(requests.at(-1), ["live_pv/timeline/0074/camera/timeline/bytes/abc.bin", signal]);
    await assert.rejects(publication.bytes(found, "bytes/def"), refused("missing", "bytes/def"));

    // A timeline without clips is an asset of one file.
    const alone = "live_pv/timeline/0074/penlight/timeline";
    const single = published({ [alone]: asset(alone, "music-video-timeline", [["timeline", "json"]]) }, { "live_pv/timeline/0074/penlight/timeline.json": document });
    assert.deepEqual(await single.publication.timeline(await single.publication.timelineAsset(74, "penlight")), document);
});

test("a document of a format or version the player does not know is refused", async () => {
    const name = "live_pv/timeline/0001/light/timeline";
    for (const document of [{ format: "music-video-timeline", version: 2, objects: [] }, { format: "virtual-live-timeline", version: 1, objects: [] }, "null", "[]"]) {
        const { publication } = published({ [name]: asset(name, "music-video-timeline", [["timeline", "json"]]) }, { "live_pv/timeline/0001/light/timeline.json": document });
        await assert.rejects(publication.timeline(await publication.timelineAsset(1, "light")), refused("format", name));
    }
    const { publication } = published({ [name]: asset(name, "music-video-timeline", [["timeline", "json"], ["clip/1", "bin"]]) }, {
        "live_pv/timeline/0001/light/timeline/clip/1.bin": new Uint8Array(32),
    });
    await assert.rejects(publication.clip(await publication.timelineAsset(1, "light"), "clip/1"), error => error instanceof MvFormatError && error.what === "clip");
});

test("a shader is read by the name of its asset", async () => {
    const name = "shader/live/made-up";
    const document = { format: "shader-program", version: 1, name: "Made/Up", fallback: "", properties: [], keywords: [], keyword_flags: [], sub_shaders: [], sources: [] };
    const { publication } = published({ [name]: asset(name, "shader-program", [["shader", "json"]]) }, { "shader/live/made-up.json": document });
    assert.deepEqual(await publication.shader(name), document);
    assert.equal(await publication.shader("shader/live/other"), null);
    const old = published({ [name]: asset(name, "shader-program", [["shader", "json"]]) }, { "shader/live/made-up.json": { ...document, version: 0 } });
    await assert.rejects(old.publication.shader(name), refused("format"));
});

test("a shader of the client package is read from the client view, which is opened once", async () => {
    const name = `${MV_CLIENT_ASSETS}shaders/made-up`;
    const document = { format: "shader-program", version: 1, name: "Hidden/Made/Up", fallback: "", properties: [], keywords: [], keyword_flags: [], sub_shaders: [], sources: [] };
    const { publication, requests, lookups, opens } = published(
        {}, { [`client:${name}.json`]: document }, { [name]: asset(name, "shader-program", [["shader", "json"]]) },
    );
    assert.deepEqual(await publication.shader(name), document);
    assert.deepEqual(await publication.shader(name), document);
    assert.deepEqual(requests.map(([path]) => path), [`client:${name}.json`, `client:${name}.json`]);
    assert.equal(opens.count, 1);
    assert.deepEqual(lookups, [name, name]);
});

test("a shader of the client package is not published where the server has no client view", async () => {
    const name = `${MV_CLIENT_ASSETS}shaders/made-up`;
    // The version of the downloads has an asset of that name, which is not looked at.
    const here = published({ [name]: asset(name, "shader-program", [["shader", "json"]]) }, {}, null);
    assert.equal(await here.publication.shader(name), null);
    assert.deepEqual(here.lookups, []);
    // Without a way to open one, as by default.
    const none = published({ [name]: asset(name, "shader-program", [["shader", "json"]]) });
    assert.equal(await none.publication.shader(name), null);
    assert.deepEqual(none.lookups, []);
});

test("a client view that cannot be opened is tried again", async () => {
    const name = `${MV_CLIENT_ASSETS}shaders/made-up`;
    const { publication, opens } = published({}, {}, new Error("offline"));
    await assert.rejects(publication.shader(name), /offline/);
    await assert.rejects(publication.shader(name), /offline/);
    assert.equal(opens.count, 2);
});

test("a model is published when its asset is one that was converted, and the answer is kept", async () => {
    const body = "live_pv/model/characterv2/body/made/up/body";
    let offline = true;
    const flaky = "live_pv/model/characterv2/face/made/up/face";
    const assets = {
        [body]: asset(body, "costume-model", [["model", "glb"]], { form_version: 2 }),
        failed: asset("failed", "costume-model", [], { form_version: 2, error: { code: "unsupported", message: "" } }),
        texture: asset("texture", "texture", [["image", "png"]], { form_version: 3 }),
    };
    const { publication, lookups } = published(assets);
    assert.deepEqual(await Promise.all([body, "failed", "texture", "nothing", body, "nothing"].map(name => publication.hasModel(name))), [true, false, false, false, true, false]);
    assert.deepEqual(lookups, [body, "failed", "texture", "nothing"], "each asset is asked about once");

    // A failure to ask is not an answer: the next call asks again.
    Object.defineProperty(assets, flaky, { enumerable: true, get: () => (offline ? new Error("offline") : asset(flaky, "costume-model", [["model", "glb"]], { form_version: 2 })) });
    await assert.rejects(publication.hasModel(flaky), /offline/);
    offline = false;
    assert.equal(await publication.hasModel(flaky), true);
});

test("a stage model gives its files and the scripts it lists", async () => {
    const stage = "live_pv/model/stage/0001/stage", bare = "live_pv/model/stage_decoration/0074/decoration";
    const components = { format: "components", version: 1, components: [{ class: "MonoBehaviour", script: "Made.Up", node: "floor", enabled: true, fields: { intensity: 2 } }] };
    const { publication, requests } = published({
        [stage]: asset(stage, "music-video-stage", [["model", "glb"], ["components", "json"], ["texture/0", "png"]]),
        [bare]: asset(bare, "music-video-stage", [["model", "glb"]]),
        old: asset("old", "music-video-stage", [["model", "glb"]], { form_version: 0 }),
        failed: asset("failed", "music-video-stage", [], { error: { code: "malformed", message: "" } }),
    }, { [`${stage}/components.json`]: components });
    const found = await publication.stageModel(stage);
    assert.equal(publication.file(found, "model").url, `${ROOT}${stage}/model.glb`);
    assert.equal(publication.file(found, "texture/0").url, `${ROOT}${stage}/texture/0.png`);
    assert.equal(publication.file(found, "texture/1"), null);
    assert.deepEqual(await publication.components(found), components.components);
    // A model without scripts has no such member, and nothing is asked for.
    const before = requests.length;
    assert.deepEqual(await publication.components(await publication.stageModel(bare)), []);
    assert.equal(requests.length, before);
    assert.equal(await publication.stageModel("live_pv/model/stage/0002/stage"), null);
    await assert.rejects(publication.stageModel("old"), refused("format", "music-video-stage 0"));
    await assert.rejects(publication.stageModel("failed"), refused("failed", "malformed"));
});

test("the effects of a video are a timeline of their own, with a document of components for each scene that has them", async () => {
    const name = "live_pv/timeline/0001/effect/timeline";
    const timeline = { format: "music-video-effect", version: 1, objects: [{ script: "Unity.Timeline/UnityEngine.Timeline.TimelineAsset", fields: {} }] };
    const scene = { format: "components", version: 2, components: [{ class: "ParticleSystem", script: null, node: "root", enabled: true, fields: {} }] };
    const { publication, requests } = published({
        [name]: asset(name, "music-video-effect", [["timeline", "json"], ["model", "glb"], ["components/2", "json"], ["components/5", "json"]]),
        "live_pv/timeline/0002/effect/timeline": asset("live_pv/timeline/0002/effect/timeline", "music-video-timeline", [["timeline", "json"]]),
    }, {
        [`${name}/timeline.json`]: timeline,
        [`${name}/components/2.json`]: scene,
        [`${name}/components/5.json`]: { ...scene, version: 1 },
    });
    const found = await publication.effectAsset(1);
    assert.deepEqual(await publication.effectTimeline(found), timeline);
    assert.deepEqual(await publication.sceneComponents(found, 2), scene.components);
    // A scene without components has no member, and nothing is asked for.
    const before = requests.length;
    assert.deepEqual(await publication.sceneComponents(found, 0), []);
    assert.equal(requests.length, before);
    // The documents of the scenes are of the version of a model file of several scenes.
    await assert.rejects(publication.sceneComponents(found, 5), refused("format", "components 1"));
    // A video without effects, and one whose effects are of another form.
    assert.equal(await publication.effectAsset(3), null);
    await assert.rejects(publication.effectAsset(2), refused("format", "music-video-timeline"));
});

test("the textures of a directory are found by the names of their files, whatever the case", async () => {
    const directory = "live_pv/model/stage_override_texture/0074/";
    const { publication } = published({
        [`${directory}tex_bg_n_stage_01`]: asset(`${directory}tex_bg_n_stage_01`, "texture", [["image", "png"]], { form_version: 3 }),
        [`${directory}Tex_Light`]: asset(`${directory}Tex_Light`, "texture", [["image", "png"]], { form_version: 3 }),
        [`${directory}deeper/tex_other`]: asset(`${directory}deeper/tex_other`, "texture", [["image", "png"]], { form_version: 3 }),
        [`${directory}old`]: asset(`${directory}old`, "texture", [["image", "png"]], { form_version: 2 }),
        "live_pv/model/stage/0001/stage": asset("live_pv/model/stage/0001/stage", "music-video-stage", [["model", "glb"]]),
    });
    const found = await publication.assets(directory);
    assert.deepEqual([...found], [["tex_bg_n_stage_01", `${directory}tex_bg_n_stage_01`], ["tex_light", `${directory}Tex_Light`], ["old", `${directory}old`]]);
    assert.deepEqual([...await publication.assets("live_pv/model/stage_override_texture/9999/")], []);
    assert.equal((await publication.image(found.get("tex_light"))).url, `${ROOT}${directory}Tex_Light.png`);
    assert.equal(await publication.image(`${directory}missing`), null);
    // A texture in a version this reader does not know, and an asset that is not a texture.
    await assert.rejects(publication.image(found.get("old")), refused("format", "texture 2"));
    await assert.rejects(publication.image("live_pv/model/stage/0001/stage"), refused("format", "music-video-stage"));
});

test("a failed load is told by what can be done about it", () => {
    // Not among the published, or not converted when the output was made: trying again does not help.
    assert.equal(mvFailureOf(Object.assign(new Error("mv_stage:unpublished:2"), { reason: "unpublished" })), "notPublished");
    assert.equal(mvFailureOf(new Missing("costume3d_document:missing:live_pv/model/x")), "notPublished");
    assert.equal(mvFailureOf(new MvDocumentError("failed", "live_pv/timeline/0767/character/timeline unsupported")), "notPublished");
    assert.equal(mvFailureOf(new MvDocumentError("missing", "live_pv/timeline/0001/camera/timeline#clip/3")), "notPublished");
    // Published as this player does not read it.
    assert.equal(mvFailureOf(new MvDocumentError("format", "live_pv/mv_data/0001/data music-video-data 2")), "incompatible");
    assert.equal(mvFailureOf(new MvFormatError("clip", "version 2")), "incompatible");
    // Anything else may pass.
    assert.equal(mvFailureOf(new TypeError("Failed to fetch")), "loadFailed");
    assert.equal(mvFailureOf(new Error("503 https://assets.example/a.mp3")), "loadFailed");
    assert.equal(mvFailureOf(Object.assign(new Error("costume3d_unavailable:network"), { reason: "network" })), "loadFailed");
    assert.equal(mvFailureOf(null), "loadFailed");
    assert.equal(mvFailureOf("a string"), "loadFailed");
});

test("what a performer holds is asked of the listing of its directory first, and is not asked for where the listing lacks it", async () => {
    const item = "live_pv/model/music_item/0002/item";
    const { publication, lookups } = published({
        [item]: asset(item, "music-video-item", [["model", "glb"], ["texture/0", "png"]]),
        "live_pv/model/music_item/0003/sourceimages/tex": asset("live_pv/model/music_item/0003/sourceimages/tex", "texture", [["image", "png"]], { form_version: 3 }),
        "live_pv/model/music_item/0004/item": asset("live_pv/model/music_item/0004/item", "music-video-stage", [["model", "glb"]]),
    });
    const found = await publication.musicItemModel(2);
    assert.equal(publication.file(found, "model").url, `${ROOT}${item}/model.glb`);
    assert.deepEqual(lookups, ["live_pv/model/music_item/0002/", item]);
    // A version that publishes the item's textures and not its model: the listing says so, and the asset is never asked for.
    lookups.length = 0;
    assert.equal(await publication.musicItemModel(3), null);
    assert.equal(await publication.musicItemModel(55), null);
    assert.deepEqual(lookups, ["live_pv/model/music_item/0003/", "live_pv/model/music_item/0055/"]);
    await assert.rejects(publication.musicItemModel(4), refused("format", "music-video-stage 1"));
});
