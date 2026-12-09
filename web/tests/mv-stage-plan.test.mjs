/**
 * Which models make up the stage of a video (src/lib/mv/core/stagePlan.ts). The videos are made up.
 * Run with: node --experimental-strip-types --test tests/mv-stage-plan.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { mvCameraDecorationAsset, mvDecorationAsset, mvPenlightAsset, mvStageAsset, mvStagePlan, mvStageTextureDirectory } from "../src/lib/mv/core/stagePlan.ts";

const video = (id, stageInfo) => ({ id, stageInfo: { overrideTexture: 0, stageDecorationInfos: [], inheritStage: 0, skipBaseStageLoad: 0, ...stageInfo } });
const model = (name, asset, retextured = false, fallback = null) => ({ name, asset, fallback, retextured });

const DEFAULT = "live_pv/model/stage/0001/stage";

test("assets are named by ids of at least four digits", () => {
    assert.equal(mvStageAsset(7), "live_pv/model/stage/0007/stage");
    assert.equal(mvDecorationAsset(728), "live_pv/model/stage_decoration/0728/decoration");
    assert.equal(mvDecorationAsset(104242), "live_pv/model/stage_decoration/104242/decoration");
    assert.equal(mvStageTextureDirectory(74), "live_pv/model/stage_override_texture/0074/");
    assert.equal(mvPenlightAsset(1), "live_pv/model/penlight/0001/penlight");
    assert.equal(mvCameraDecorationAsset(643), "live_pv/model/camera_decoration/0643/decoration");
    assert.equal(mvCameraDecorationAsset(103450), "live_pv/model/camera_decoration/103450/decoration");
});

test("a video stands on its stage among its decorations", () => {
    assert.deepEqual(mvStagePlan(video(74, { id: 2, stageDecorationInfos: [{ id: 74 }, { id: 9 }] })), {
        models: [
            model("Stage", "live_pv/model/stage/0002/stage", false, DEFAULT),
            model("StageDecoration0", "live_pv/model/stage_decoration/0074/decoration"),
            model("StageDecoration1", "live_pv/model/stage_decoration/0009/decoration"),
        ],
        textures: [],
        subCamera: null,
        penlight: null,
        cameraDecoration: null,
        planarReflection: false,
        planarSorting: false,
    });
    // The stage every other falls back to has nothing to fall back to; a video may have no list of decorations at all.
    assert.deepEqual(mvStagePlan({ id: 1, stageInfo: { id: 1 } }), { models: [model("Stage", DEFAULT)], textures: [], subCamera: null, penlight: null, cameraDecoration: null, planarReflection: false, planarSorting: false });
    assert.deepEqual(mvStagePlan(video(1, { id: 1, stageDecorationInfos: null })).models.length, 1);
});

test("a video's textures replace those of its stage, not of its decorations", () => {
    assert.deepEqual(mvStagePlan(video(74, { id: 2, overrideTexture: 1, stageDecorationInfos: [{ id: 74 }] })), {
        models: [
            model("Stage", "live_pv/model/stage/0002/stage", true, DEFAULT),
            model("StageDecoration0", "live_pv/model/stage_decoration/0074/decoration"),
        ],
        textures: ["live_pv/model/stage_override_texture/0074/"],
        subCamera: null,
        penlight: null,
        cameraDecoration: null,
        planarReflection: false,
        planarSorting: false,
    });
});

test("a video that leaves the stage out brings its decorations alone", () => {
    assert.deepEqual(mvStagePlan(video(728, { id: 21, skipBaseStageLoad: 1, stageDecorationInfos: [{ id: 728 }] })), {
        models: [model("StageDecoration0", "live_pv/model/stage_decoration/0728/decoration")],
        textures: [],
        subCamera: null,
        penlight: null,
        cameraDecoration: null,
        planarReflection: false,
        planarSorting: false,
    });
    // Its textures have nothing to replace: none are read.
    assert.deepEqual(mvStagePlan(video(728, { id: 21, skipBaseStageLoad: 1, overrideTexture: 1, stageDecorationInfos: [{ id: 728 }] })).textures, []);
});

test("a video shown inside another takes that one's stage and decorations over", () => {
    const inside = video(102670, { id: 18, inheritStage: 1, overrideTexture: 1, stageDecorationInfos: [{ id: 102670 }] });
    const parent = video(267, { id: 5, overrideTexture: 1, stageDecorationInfos: [{ id: 267 }, { id: 3 }] });
    assert.deepEqual(mvStagePlan(inside, parent), {
        models: [
            model("Stage", "live_pv/model/stage/0005/stage", true, DEFAULT),
            model("StageDecoration0", "live_pv/model/stage_decoration/102670/decoration"),
            // The other's decorations are counted on from its own, and are given its textures.
            model("StageDecoration1", "live_pv/model/stage_decoration/0267/decoration", true),
            model("StageDecoration2", "live_pv/model/stage_decoration/0003/decoration", true),
        ],
        // Its own textures before the other's.
        textures: ["live_pv/model/stage_override_texture/102670/", "live_pv/model/stage_override_texture/0267/"],
        subCamera: null,
        penlight: null,
        cameraDecoration: null,
        planarReflection: false,
        planarSorting: false,
    });
    // The other's textures are read only where that video replaces textures itself; its own are, whatever its data says.
    const plain = mvStagePlan({ ...inside, stageInfo: { ...inside.stageInfo, overrideTexture: 0 } }, video(267, { id: 5, stageDecorationInfos: [{ id: 267 }] }));
    assert.deepEqual(plain.textures, ["live_pv/model/stage_override_texture/102670/"]);
    assert.deepEqual(plain.models.map(entry => entry.retextured), [true, false, true]);
    // It may leave the stage out and still take the decorations over.
    const bare = mvStagePlan({ ...inside, stageInfo: { ...inside.stageInfo, skipBaseStageLoad: 1 } }, parent);
    assert.deepEqual(bare.models.map(entry => entry.name), ["StageDecoration0", "StageDecoration1", "StageDecoration2"]);
});

test("played on its own, such a video stands on its own stage", () => {
    const inside = video(102670, { id: 18, inheritStage: 1, overrideTexture: 1, stageDecorationInfos: [{ id: 102670 }] });
    assert.deepEqual(mvStagePlan(inside), {
        models: [
            model("Stage", "live_pv/model/stage/0018/stage", true, DEFAULT),
            model("StageDecoration0", "live_pv/model/stage_decoration/102670/decoration"),
        ],
        textures: ["live_pv/model/stage_override_texture/102670/"],
        subCamera: null,
        penlight: null,
        cameraDecoration: null,
        planarReflection: false,
        planarSorting: false,
    });
    // A video that does not take a stage over is not changed by the one it is shown inside.
    const own = video(74, { id: 2, stageDecorationInfos: [{ id: 74 }] });
    assert.deepEqual(mvStagePlan(own, video(267, { id: 5, overrideTexture: 1 })), mvStagePlan(own));
});

test("the camera of the screens is the video's own, with a picture of the size its data gives", () => {
    const own = video(74, { id: 2 });
    assert.equal(mvStagePlan({ ...own, cameraInfo: null }).subCamera, null);
    assert.equal(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 0, subCameraResolution: 1, subCameraCustomWidth: 1536, subCameraCustomHeight: 768 } }).subCamera, null);
    // The default size, whatever else the data says: `Default` and `None` alike.
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1 } }).subCamera, { width: 256, height: 128 });
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1, subCameraResolution: 0, subCameraCustomWidth: 768, subCameraCustomHeight: 768 } }).subCamera, { width: 256, height: 128 });
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1, subCameraResolution: 2, subCameraCustomWidth: 768, subCameraCustomHeight: 768 } }).subCamera, { width: 256, height: 128 });
    // A custom size, and one that would have no pixels.
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1, subCameraResolution: 1, subCameraCustomWidth: 1536, subCameraCustomHeight: 768 } }).subCamera, { width: 1536, height: 768 });
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1, subCameraResolution: 1, subCameraCustomWidth: 0, subCameraCustomHeight: 768 } }).subCamera, { width: 256, height: 128 });
    // Drawing the performers one by one is not the data's to say.
    assert.deepEqual(mvStagePlan({ ...own, cameraInfo: { useSubCamera: 1, isRenderManyCharacter: 1 } }).subCamera, { width: 256, height: 128 });
    // A video shown inside another takes that one's stage over, not its cameras.
    const inside = { ...video(102670, { id: 18, inheritStage: 1 }), cameraInfo: { useSubCamera: 1 } };
    assert.deepEqual(mvStagePlan(inside, { ...video(267, { id: 5 }), cameraInfo: { useSubCamera: 0 } }).subCamera, { width: 256, height: 128 });
});

test("the stage has a mirror of its own where the video's data says so", () => {
    assert.equal(mvStagePlan(video(1, { id: 1 })).planarReflection, false);
    assert.equal(mvStagePlan(video(484, { id: 484, enablePlanarReflection: 1 })).planarReflection, true);
    assert.equal(mvStagePlan(video(484, { id: 484, enablePlanarReflection: 0 })).planarReflection, false);
    // What the mirror shows is drawn from the farthest where the video asks for it, and has a mirror.
    assert.equal(mvStagePlan(video(484, { id: 484, enablePlanarReflection: 1, enablePlanarReflectionSorting: 1 })).planarSorting, true);
    assert.equal(mvStagePlan(video(484, { id: 484, enablePlanarReflection: 1, enablePlanarReflectionSorting: 0 })).planarSorting, false);
    assert.equal(mvStagePlan(video(484, { id: 484, enablePlanarReflection: 0, enablePlanarReflectionSorting: 1 })).planarSorting, false);
});

test("the penlights are the video's own, on its stage or on another's", () => {
    assert.equal(mvStagePlan(video(1, { id: 1, penlightInfo: { id: 1 } })).penlight, "live_pv/model/penlight/0001/penlight");
    assert.equal(mvStagePlan(video(74, { id: 74, penlightInfo: { id: 1000 } })).penlight, "live_pv/model/penlight/1000/penlight");
    const parent = video(10, { id: 10, penlightInfo: { id: 10 } });
    assert.equal(mvStagePlan(video(11, { id: 11, inheritStage: 1, penlightInfo: { id: 11 } }), parent).penlight, "live_pv/model/penlight/0011/penlight");
    assert.equal(mvStagePlan(video(12, { id: 12, inheritStage: 1 }), parent).penlight, null);
});

test("what hangs before the camera is the video's own, where its data says it has any", () => {
    const own = video(643, { id: 643 });
    assert.equal(mvStagePlan(own).cameraDecoration, null);
    assert.equal(mvStagePlan({ ...own, cameraInfo: { hasCameraDecoration: 0 } }).cameraDecoration, null);
    assert.equal(mvStagePlan({ ...own, cameraInfo: { hasCameraDecoration: 1 } }).cameraDecoration, "live_pv/model/camera_decoration/0643/decoration");
    // A video shown inside another has its own, not the other's.
    const inside = { ...video(103450, { id: 18, inheritStage: 1 }), cameraInfo: { hasCameraDecoration: 1 } };
    assert.equal(mvStagePlan(inside, { ...video(345, { id: 5 }), cameraInfo: { hasCameraDecoration: 1 } }).cameraDecoration, "live_pv/model/camera_decoration/103450/decoration");
    assert.equal(mvStagePlan({ ...inside, cameraInfo: {} }, { ...video(345, { id: 5 }), cameraInfo: { hasCameraDecoration: 1 } }).cameraDecoration, null);
});
