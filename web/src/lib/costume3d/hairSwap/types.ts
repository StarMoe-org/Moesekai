export type ForeheadMode = "rebake" | "clean" | "raw";

export type HairMaterialKind =
    | "face"
    | "eye"
    | "eyelight"
    | "eyelash"
    | "eyebrow"
    | "hair"
    | "accessory";

export interface HairSwapTweaks {
    fitBlend: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
    offsetYMm: number;
    offsetZMm: number;
}

export const DEFAULT_HAIR_SWAP_TWEAKS: HairSwapTweaks = {
    fitBlend: 1,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    offsetYMm: 0,
    offsetZMm: 0,
};

export interface HairSwapConfig {
    enabled: boolean;
    donorCharacterId: number;
    donorUnit: string;
    donorHairId: number | null;
    /** Optional donor `head_and_hair` dedicated headwear costume3dId. */
    donorHeadId: number | null;
    dyeEnabled: boolean;
    foreheadMode: ForeheadMode;
    stripDonorAcc: boolean;
    tweaks: HairSwapTweaks;
}

export const DEFAULT_HAIR_SWAP_CONFIG: HairSwapConfig = {
    enabled: false,
    donorCharacterId: 0,
    donorUnit: "",
    donorHairId: null,
    donorHeadId: null,
    dyeEnabled: true,
    foreheadMode: "rebake",
    stripDonorAcc: true,
    tweaks: { ...DEFAULT_HAIR_SWAP_TWEAKS },
};

export interface ExtractedSubMesh {
    materialName: string;
    materialKind: HairMaterialKind;
    indices: Uint32Array;
    texMainIndex: number | null;
    texShadowIndex: number | null;
}

export interface ExtractedMesh {
    name: string;
    /** Vertex positions in Unity left-handed space (`unity.x = -gltf.x`). Length = `vertexCount * 3`. */
    positionsUnity: Float32Array;
    /** UV0 in Unity convention (`v_unity = 1 - v_gltf`, where `v_unity = 1` is top). Length = `vertexCount * 2`. */
    uv0: Float32Array;
    /** Summed skinning weight on `Head` and `Neck` bones (`0..1`). Length = `vertexCount`. */
    headWeights: Float32Array;
    submeshes: ExtractedSubMesh[];
}

export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

export interface FaceAnatomyMetrics {
    halfWidth: number;
    yMax: number;
    yMin: number;
    zForehead: number;
    eyeY: number;
    browY: number;
}

export interface HairSwapFitMetrics {
    widthRatio: number;
    foreheadDeltaMm: number;
    eyeDeltaMm: number;
    clipBeforeMaxMm: number;
    clipBeforeCount: number;
    clipAfterMaxMm: number;
    clipAfterCount: number;
    earSeamSnapped: number;
    vertexCount: number;
}

export interface HairSwapFitResult {
    fittedPositionsUnity: Float32Array;
    deltasUnity: Float32Array;
    skullPivotUnity: [number, number, number];
    deltaBytes: Uint8Array;
    metrics: HairSwapFitMetrics;
}

export type HairDyeModeTag = "split_lr" | "gradient_y" | "oklab" | "keep" | "fallback";

export interface HairSwapSwatches {
    sourceHex: string;
    targetHex: string;
    resultHex: string;
    modeTag: HairDyeModeTag;
    targetSplitLR: boolean;
    targetGradientY: boolean;
    sourceSplitLR: boolean;
    accContactVerts: number;
}

export interface HairSwapDyeResult {
    image: RgbaImage;
    swatches: HairSwapSwatches;
}

export interface HairSwapSummary {
    metrics: HairSwapFitMetrics;
    swatches: HairSwapSwatches;
    elapsedMs: number;
}
