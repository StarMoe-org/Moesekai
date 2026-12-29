/**
 * What the music video player reads from a published exporter output: the documents of the forms
 * `music-video-data`, `music-video-timeline` and `shader-program`, and the header of a clip binary
 * (sekai-exporter `docs/spec/music-video.md`, `clip-binaries.md`, `shader-program.md`).
 */

/** How a performer's motion tracks are named (`motionInfo.motionType`). */
export interface MvMotionInfo {
    /** 0 single, 1 by gender, 2 unique, 3 unique by gender. */
    motionType: number;
    uniqueCharacterIds: number[];
}

/** One position on the stage (`characterInfos[i]`). Switches are 0 or 1. */
export interface MvCharacterInfo {
    /** 1 to 26: a game character. 27 to 31: Hatsune Miku as she appears in another unit. */
    id: number;
    /** The bundle names of the parts the video names, below the directory of their kind; empty when it names none. */
    headOptional: string;
    face: string;
    body: string;
    colorVariation: string;
    headOptionalColorVariation: string;
    /** 0 the default body, 1 seated, 2 with a guitar. */
    prefabType: number;
    isHeelOffset: number;
    defaultHeelOffset: number;
    motionInfo: MvMotionInfo;
    musicItemInfos: Array<{ id: number; useNonDefaultShader: number }>;
    useHairShadow: number;
    disinheritCharacterInfo: number;
    isLoadInActive: number;
    /** 1 for a performer the video adds to its main performers. */
    isInsertCharacter: number;
    isUseSpringBoneController: number;
}

/** `music-video-data`: who performs a video and on which stage. */
export interface MvData {
    id: number;
    name: string;
    characterInfos: MvCharacterInfo[];
    stageInfo: {
        id: number;
        penlightInfo?: { id: number };
        stageDecorationInfos?: Array<{ id: number }>;
        /** Unity writes these flags as 0 or 1. */
        overrideTexture?: number | boolean;
        inheritStage?: number | boolean;
        skipBaseStageLoad?: number | boolean;
    } & Record<string, unknown>;
    cameraInfo: Record<string, unknown>;
    postEffectInfo: Record<string, unknown>;
    cutinInfo: { ChildIds: number[]; ParentId: number };
}

/** A reference to an object of a timeline document, by position in `objects`. */
export type MvReference = { $ref: number } | null;

/** One object of a timeline document. Scripts and shaders have no `fields`. */
export interface MvObject {
    file: string;
    id: string;
    class: string;
    class_id: number;
    /** For a `MonoBehaviour`, its script as `<assembly>/<namespace>.<class>`. */
    script?: string;
    name?: string;
    /** The role of the member that holds the object's content: `clip/<n>` or `texture/<n>`. */
    member?: string;
    fields?: Record<string, unknown>;
}

/** `music-video-timeline`: a timeline and every object it reaches, the timeline first. */
export interface MvTimelineDocument {
    format: "music-video-timeline" | "music-video-effect";
    version: number;
    objects: MvObject[];
}

/** One key of a Unity `AnimationCurve`. */
export interface MvCurveKey {
    time: number;
    value: number;
    inSlope: number;
    outSlope: number;
    weightedMode?: number;
    inWeight?: number;
    outWeight?: number;
}

/** A Unity `AnimationCurve` as a timeline document stores it. */
export interface MvAnimationCurve {
    m_Curve: MvCurveKey[];
    m_PreInfinity: number;
    m_PostInfinity: number;
    m_RotationOrder?: number;
}

/** One clip of a track (`m_Clips[i]`), as stored. Times are in seconds. */
export interface MvStoredClip {
    m_Start: number;
    m_ClipIn: number;
    m_Asset: MvReference;
    m_Duration: number;
    m_TimeScale: number;
    m_EaseInDuration: number;
    m_EaseOutDuration: number;
    m_BlendInDuration: number;
    m_BlendOutDuration: number;
    m_MixInCurve: MvAnimationCurve | null;
    m_MixOutCurve: MvAnimationCurve | null;
    m_PostExtrapolationMode: number;
    m_PreExtrapolationMode: number;
    /** A number, or `"Infinity"`: a document writes a number that is not finite as a string. */
    m_PostExtrapolationTime: number | string;
    m_PreExtrapolationTime: number | string;
    /** A clip that animates the parameters of the asset over the clip. */
    m_AnimationCurves?: MvReference;
    m_DisplayName?: string;
}

/** The header of a clip binary. */
export interface MvClipHeader {
    name: string;
    sample_rate: number;
    start_time: number;
    stop_time: number;
    loop: boolean;
    /** Whether the clip drives the transform of the animated object itself. */
    root_transform: boolean;
    streamed: { words: number; curves: number; discrete_curves: number };
    dense: { words: number; curves: number; frames: number; sample_rate: number; begin_time: number };
    constant: { words: number; curves: number };
    scripts: string[];
    bindings: {
        path: number[];
        attribute: number[];
        class_id: number[];
        custom_type: number[];
        script: number[];
        value_type: number[];
    };
    objects: null[];
    events: Array<{ time: number; function: string; data: string; float: number; int: number }>;
}

/** A value of a pass state: a number, or the property it is read from. */
export type MvShaderStateValue = number | { property: string; value: number };

export interface MvShaderStencilOp {
    comp: MvShaderStateValue;
    pass: MvShaderStateValue;
    fail: MvShaderStateValue;
    z_fail: MvShaderStateValue;
}

export interface MvShaderBlend {
    src: MvShaderStateValue;
    dst: MvShaderStateValue;
    src_alpha: MvShaderStateValue;
    dst_alpha: MvShaderStateValue;
    op: MvShaderStateValue;
    op_alpha: MvShaderStateValue;
    color_mask: MvShaderStateValue;
}

export interface MvShaderState {
    cull: MvShaderStateValue;
    z_test: MvShaderStateValue;
    z_write: MvShaderStateValue;
    z_clip: MvShaderStateValue;
    conservative: MvShaderStateValue;
    offset_factor: MvShaderStateValue;
    offset_units: MvShaderStateValue;
    alpha_to_mask: MvShaderStateValue;
    blend: MvShaderBlend[];
    stencil: {
        ref: MvShaderStateValue;
        read_mask: MvShaderStateValue;
        write_mask: MvShaderStateValue;
        both: MvShaderStencilOp;
        front: MvShaderStencilOp;
        back: MvShaderStencilOp;
    };
}

/** One program of a pass: the keywords that select it and the positions of its stages in `sources`. */
export interface MvShaderProgram {
    keywords: number[];
    /** 4: OpenGL ES 3.0. 3: OpenGL ES 3.1. */
    type: number;
    requirements: number;
    vertex: number;
    fragment: number;
}

export type MvShaderPass =
    | { kind: "pass"; name: string; lod: number; tags: Record<string, string>; state: MvShaderState; programs: MvShaderProgram[] }
    | { kind: "use"; use: string }
    | { kind: "grab"; texture: string; tags: Record<string, string> };

export interface MvShaderProperty {
    name: string;
    /** 0 a colour, 1 a vector, 2 a float, 3 a float with a range, 4 a texture. */
    type: number;
    flags: number;
    default: [number, number, number, number];
    texture?: { name: string; dimension: number };
}

/** `shader-program`: the passes of one shader and the text of their programs. */
export interface MvShaderDocument {
    format: "shader-program";
    version: number;
    name: string;
    fallback: string;
    properties: MvShaderProperty[];
    keywords: string[];
    keyword_flags: number[];
    sub_shaders: Array<{ lod: number; tags: Record<string, string>; passes: MvShaderPass[] }>;
    sources: string[];
}
