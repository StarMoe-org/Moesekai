/**
 * Which models make up the stage of a video and whose textures they are given, as the game
 * decides it from the video's data (`stageInfo`).
 *
 * - The stage is a model of its own, shared by many videos. A video may leave it out
 *   (`skipBaseStageLoad`) and bring everything as decorations.
 * - Each decoration of the video is a model.
 * - A video may replace textures of its stage by its own (`overrideTexture`): the textures of
 *   the same names, in four properties of the materials. Its own decorations keep theirs.
 * - A video that is shown inside another, in place of a part of it, may take that video's stage
 *   over (`inheritStage`): it then stands on the other's stage, among the other's decorations
 *   after its own, and both are given its textures, and the other's where that one replaces
 *   textures too.
 *
 * The game puts up the audience's penlights with the stage, and hangs what a video has before
 * its camera (`cameraInfo.hasCameraDecoration`) before the main camera; the tracks of both are
 * in timelines that are played with the stage's, so the player puts them up with the stage too.
 */
import { mvDirectory } from "./config.ts";

/** What a video's data says of its stage, as far as it is read here. Unity writes a flag as 0 or 1. */
export interface MvStageInfo {
    id: number;
    overrideTexture?: boolean | number;
    stageDecorationInfos?: ReadonlyArray<{ id: number }> | null;
    inheritStage?: boolean | number;
    skipBaseStageLoad?: boolean | number;
    enablePlanarReflection?: boolean | number;
    enablePlanarReflectionSorting?: boolean | number;
    penlightInfo?: { id: number } | null;
}

/** A video as far as its stage goes. */
export interface MvStageVideo {
    id: number;
    stageInfo: MvStageInfo;
    /**
     * What the video's data says of its cameras: `useSubCamera` and the size of that camera's
     * picture, and `hasCameraDecoration`, are read.
     */
    cameraInfo?: Readonly<Record<string, unknown>> | null;
}

/**
 * The camera of the screens of a stage, which shows them another view than the picture's: the
 * size of its picture in pixels. Whether it draws the performers side by side is not the video
 * data's to say but its timeline's (`components/subCamera.ts`).
 */
export interface MvStageSubCamera {
    width: number;
    height: number;
}

/** The size of the sub camera's picture unless the video's data gives one of its own (`subCameraResolution` 1, `Custom`). */
const SUB_CAMERA_WIDTH = 256;
const SUB_CAMERA_HEIGHT = 128;
const SUB_CAMERA_CUSTOM = 1;

/** The camera of the screens the video's data `camera` (`cameraInfo`) asks for; null for none. */
export function mvSubCamera(camera: Readonly<Record<string, unknown>> | null | undefined): MvStageSubCamera | null {
    if (!camera?.useSubCamera) return null;
    const { subCameraCustomWidth: width, subCameraCustomHeight: height } = camera;
    // A custom size that would have no pixels is taken for the default.
    if (camera.subCameraResolution === SUB_CAMERA_CUSTOM && typeof width === "number" && typeof height === "number" && width >= 1 && height >= 1) {
        return { width: Math.floor(width), height: Math.floor(height) };
    }
    return { width: SUB_CAMERA_WIDTH, height: SUB_CAMERA_HEIGHT };
}

/** One model of the stage. */
export interface MvStageModel {
    /** The name of the model in the scene, by which the tracks of the stage's timeline find it. */
    name: string;
    /** The `music-video-stage` asset. */
    asset: string;
    /** The asset that is read where the first is not published; null when nothing stands in for it. */
    fallback: string | null;
    /** Whether the textures of `MvStagePlan.textures` replace those of the model. */
    retextured: boolean;
}

/** The stage of a video. */
export interface MvStagePlan {
    /** The models, in the order the game puts them on the stage. */
    models: MvStageModel[];
    /**
     * The directories of the textures that replace those of the models: one asset of the
     * `texture` form a texture. Of two textures of one name, that of the earlier directory is
     * used. Empty when no model is given other textures.
     */
    textures: string[];
    /** The camera of the screens; null for a video without one. */
    subCamera: MvStageSubCamera | null;
    /**
     * The `music-video-penlight` asset of the audience's penlights, which the game puts up with
     * the stage; null where the video's data names none. The penlights of many videos are an
     * empty model.
     */
    penlight: string | null;
    /**
     * The `music-video-camera-decoration` asset of what the video hangs before the main camera
     * (`components/cameraDecoration.ts`); null where its data says it has none. It is the video's
     * own, even on a stage it takes over.
     */
    cameraDecoration: string | null;
    /**
     * Whether the stage has a mirror of its own (`enablePlanarReflection`): the floor then shows
     * what is above it, and the performers have no mirror image of their own drawn below it.
     */
    planarReflection: boolean;
    /** Whether what the mirror shows is drawn from the farthest to the nearest (`enablePlanarReflectionSorting`), rather than as opaque things are. */
    planarSorting: boolean;
}

/**
 * The kind of note what is missing of a stage leaves: a model or a texture that is not published
 * or not read by this player, a mesh of the engine the player cannot make, and a script of a
 * model the player does not know.
 */
export const MV_NOTE_SCENERY = "scenery";

/** The names the game gives the models: the tracks of the stage's timeline are bound by them. */
export const MV_STAGE_NAME = "Stage";
export const MV_DECORATION_NAME = "StageDecoration";

/** The stage the game puts up where a video names one it has no model of. */
const DEFAULT_STAGE = 1;

/** The properties of a material whose texture a video may replace. */
export const MV_RETEXTURED_PROPERTIES: readonly string[] = ["_MainTex", "_ColorTex", "_LightMapTex", "_SubTex"];

/** The `music-video-stage` asset of stage `id`. */
export function mvStageAsset(id: number): string {
    return `live_pv/model/stage/${mvDirectory(id)}/stage`;
}

/** The `music-video-stage` asset of decoration `id`. */
export function mvDecorationAsset(id: number): string {
    return `live_pv/model/stage_decoration/${mvDirectory(id)}/decoration`;
}

/** The `music-video-penlight` asset of penlights `id`. */
export function mvPenlightAsset(id: number): string {
    return `live_pv/model/penlight/${mvDirectory(id)}/penlight`;
}

/** The `music-video-camera-decoration` asset of what video `mvId` hangs before its camera. */
export function mvCameraDecorationAsset(mvId: number): string {
    return `live_pv/model/camera_decoration/${mvDirectory(mvId)}/decoration`;
}

/** The directory of the textures video `mvId` replaces those of its stage by. */
export function mvStageTextureDirectory(mvId: number): string {
    return `live_pv/model/stage_override_texture/${mvDirectory(mvId)}/`;
}

/**
 * The stage of `video`. `parent` is the video it is shown inside, when it is; a video that is
 * played on its own has none, and stands on its own stage even where it would take another's.
 */
export function mvStagePlan(video: MvStageVideo, parent: MvStageVideo | null = null): MvStagePlan {
    const own = video.stageInfo;
    const inherited = own.inheritStage && parent ? parent.stageInfo : null;
    const stage = inherited ? inherited.id : own.id;
    const retextured = inherited ? true : !!own.overrideTexture;
    const textures: string[] = [];
    if (retextured) {
        textures.push(mvStageTextureDirectory(video.id));
        if (inherited?.overrideTexture && parent) textures.push(mvStageTextureDirectory(parent.id));
    }
    const models: MvStageModel[] = [];
    if (!own.skipBaseStageLoad) {
        const asset = mvStageAsset(stage);
        const fallback = mvStageAsset(DEFAULT_STAGE);
        models.push({ name: MV_STAGE_NAME, asset, fallback: fallback === asset ? null : fallback, retextured });
    }
    let decorations = 0;
    const decorate = (infos: MvStageInfo["stageDecorationInfos"], given: boolean): void => {
        for (const info of infos ?? []) {
            models.push({ name: `${MV_DECORATION_NAME}${decorations++}`, asset: mvDecorationAsset(info.id), fallback: null, retextured: given });
        }
    };
    // The video's own decorations keep their textures; those it takes over with the stage are given the video's.
    decorate(own.stageDecorationInfos, false);
    if (inherited) decorate(inherited.stageDecorationInfos, retextured);
    // The penlights are the video's own, even on a stage it takes over.
    const penlight = typeof own.penlightInfo?.id === "number" ? mvPenlightAsset(own.penlightInfo.id) : null;
    return {
        models, textures: models.some(model => model.retextured) ? textures : [], subCamera: mvSubCamera(video.cameraInfo), penlight,
        cameraDecoration: video.cameraInfo?.hasCameraDecoration ? mvCameraDecorationAsset(video.id) : null,
        planarReflection: !!own.enablePlanarReflection,
        planarSorting: !!own.enablePlanarReflection && !!own.enablePlanarReflectionSorting,
    };
}
