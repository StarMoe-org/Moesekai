/**
 * Constants of the music video player's data layer: the document formats and asset forms it reads
 * (sekai-exporter `docs/spec/music-video.md`, `clip-binaries.md`, `shader-program.md`,
 * `music-video-stage.md`, `music-video-penlight.md`, `music-video-camera-decoration.md`,
 * `music-video-effect.md`, `music-video-item.md`), and the names of the assets of one video.
 */

/** The versions of the documents the player understands, by `format`. A document of another version is not read. */
export const MV_FORMATS: Readonly<Record<string, number>> = {
    "music-video-timeline": 1,
    "music-video-effect": 1,
    "shader-program": 1,
    components: 1,
};

/**
 * The `form_version`s of each asset form the player reads. The effects are read in both their
 * versions: the second adds the documents of the shaders only they carry (`MvPublication.ownShader`),
 * and a version is still published in the first until it is made again.
 */
export const MV_FORMS: Readonly<Record<string, readonly number[]>> = {
    "music-video-data": [1],
    "music-video-timeline": [1],
    "shader-program": [1],
    "music-video-stage": [1],
    "music-video-penlight": [1],
    "music-video-camera-decoration": [1],
    "music-video-effect": [1, 2],
    "music-video-item": [1],
    texture: [3],
};

/**
 * The game servers whose published output the player plays, in the order of the site's list of
 * servers. tw, cn and kr are published as well, but their shader programs do not convert (their
 * bundles are built for iOS/Metal) and their asset names have the directory twice
 * (`live_pv/mv_data/0001/mv_data/0001/data`), so the page says it has nothing for them yet and
 * offers these instead. A server is added here once its output plays.
 */
export const MV_REGIONS: readonly string[] = ["jp", "en"];

/** The version of the component documents of the effects: those of a model file of several scenes (`component-documents.md`). */
export const MV_SCENE_COMPONENTS_VERSION = 2;

/** The version of the clip binary format the player reads. */
export const MV_CLIP_BINARY_VERSION = 1;

/**
 * The parts of a video that are published as timelines, by what they drive. A video may lack some
 * of them, and a few videos have a `cutin` part as well. The game's `effect` part is published in a
 * form of its own, with the prefabs it places (`mvEffectAsset`).
 */
export const MV_PARTS = ["character", "camera", "light", "stage", "penlight"] as const;

export type MvPart = (typeof MV_PARTS)[number];

/** The parts the player evaluates. It reads the others only to count what it leaves out. */
export const MV_DRIVEN_PARTS: readonly MvPart[] = ["character", "camera", "light"];
/** The parts it evaluates as well when the video is played on its stage: the stage's, and that of the penlights where they are published. */
export const MV_STAGE_PART: MvPart = "stage";
export const MV_PENLIGHT_PART: MvPart = "penlight";
/** The name the player gives the timeline of the effects, which it reads with the stage (`mvEffectAsset`). */
export const MV_EFFECT_PART = "effect";

/** The name of a video's directories: its id in four digits. */
export function mvDirectory(mvId: number): string {
    return String(mvId).padStart(4, "0");
}

/** The `music-video-data` asset of a video. */
export function mvDataAsset(mvId: number): string {
    return `live_pv/mv_data/${mvDirectory(mvId)}/data`;
}

/** The `music-video-timeline` asset of one part of a video. */
export function mvTimelineAsset(mvId: number, part: string): string {
    return `live_pv/timeline/${mvDirectory(mvId)}/${part}/timeline`;
}

/** The `music-video-effect` asset of a video: the timeline of its effects. */
export function mvEffectAsset(mvId: number): string {
    return mvTimelineAsset(mvId, "effect");
}

/** A document or a binary that does not follow its format: `what` names it, `detail` says how. */
export class MvFormatError extends Error {
    readonly what: string;

    constructor(what: string, detail: string) {
        super(`mv_format:${what}:${detail}`);
        this.what = what;
    }
}

/** Why a video could not be put on the stage, as far as it matters to whoever wanted to watch it. */
export type MvFailure = "notPublished" | "incompatible" | "loadFailed";

/**
 * What kind of failure a failed load is. The readers of the published output give their errors
 * a `reason`, whichever of them it is:
 *
 * - `notPublished`: the video, or something it needs, is not among the published, or could not
 *   be converted when the output was made. Trying again does not help.
 * - `incompatible`: it is published in a form or version this player does not read.
 * - `loadFailed`: anything else, such as a request that failed. It may pass.
 */
export function mvFailureOf(error: unknown): MvFailure {
    const reason = (error as { reason?: unknown } | null)?.reason;
    if (reason === "unpublished" || reason === "missing" || reason === "failed") return "notPublished";
    if (error instanceof MvFormatError || reason === "format") return "incompatible";
    return "loadFailed";
}
