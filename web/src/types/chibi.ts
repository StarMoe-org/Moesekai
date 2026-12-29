export type ChibiFamily = "main" | "v2" | "mob";

export type ChibiSourceRegion = "jp" | "en" | "cn";

export type ChibiBackgroundMode = "transparent" | "light" | "dark" | "green" | "custom" | "image";

export type ChibiAnimationCategory = "all" | "pose" | "walk" | "emotion" | "other";

export type ChibiAnimationExportFormat = "webm" | "gif" | "webp" | "png-zip";

export interface ICostume2d {
    id: number;
    costume2dGroupId: number;
    character2dId: number;
    fromMmddhh?: string;
    toMmddhh?: string;
    live2dAssetbundleName?: string;
    spineAssetbundleName?: string;
}

export interface IChibiCharacter2d {
    id: number;
    characterType: string;
    characterId: number;
    unit?: string;
    assetName?: string;
}

export interface IChibiGameCharacter {
    id: number;
    firstName?: string;
    givenName: string;
    unit: string;
}

export interface ChibiCatalogCharacter {
    id: number;
    unit: string;
    firstName: string;
    givenName: string;
    fullName: string;
}

export interface ChibiCatalogItem {
    modelName: string;
    family: ChibiFamily;
    sourceRegion: ChibiSourceRegion;
    /** True when the model is absent from JP storage and served from EN or CN archive storage. */
    isArchive: boolean;
    /** True when the model exists in storage but is absent from JP costume2ds.json. */
    isExtra: boolean;
    /** Playable game character ID (1..26), or null for mob/staff/special models. */
    characterId: number | null;
    character2dId: number | null;
    unit: string | null;
    /** Parsed costume suffix from the assetbundle name, e.g. "casual", "band_r", "mob001". */
    costumeCode: string;
    /** True for real-world hologram variants ending with "_r". */
    isRealWorldVariant: boolean;
    costume2dGroupIds: number[];
}

export interface ChibiCatalogData {
    items: ChibiCatalogItem[];
    characters: ChibiCatalogCharacter[];
    counts: {
        total: number;
        jp: number;
        archive: number;
        extra: number;
    };
}

export interface ChibiBackgroundConfig {
    mode: ChibiBackgroundMode;
    customColor: string;
    /** Optional PJSK scenario background asset ID (e.g. "bg_a000001") when mode is "image". */
    imageName?: string | null;
    /** File name of a user-uploaded custom background image when mode is "image" and imageName is null. */
    customImageName?: string | null;
    /** Resolved CORS-enabled image URL for the active background image when mode is "image". */
    imageUrl?: string | null;
}

export interface ChibiStageInstance {
    instanceId: string;
    modelName: string;
    family: ChibiFamily;
    sourceRegion: ChibiSourceRegion;
    isArchive: boolean;
    characterId: number | null;
    status: "loading" | "ready" | "error";
    errorMessage?: string;
    animations: string[];
    animation: string;
    /** Duration of the active animation in seconds, or 0 if unavailable. */
    animationDuration: number;
    playing: boolean;
    loop: boolean;
    speed: number;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    flipX: boolean;
    visible: boolean;
    shadow: boolean;
}

export interface ChibiStageState {
    instances: ChibiStageInstance[];
    selectedInstanceId: string | null;
    globalPlaying: boolean;
    background: ChibiBackgroundConfig;
    webglSupported: boolean;
    stageWidth: number;
    stageHeight: number;
}

export interface ChibiPngExportOptions {
    target: "stage" | "selected";
    /** Optional explicit instance ID when target is "selected". Falls back to currently selected instance. */
    instanceId?: string;
    resolution: 1 | 2 | 3;
    autoCrop: boolean;
    transparent: boolean;
    /** Optional override for shadow visibility during export (defaults to each chibi's current setting). */
    includeShadow?: boolean;
    padding?: number;
}

export interface ChibiExportProgress {
    phase: "preparing" | "capturing" | "encoding" | "done";
    current: number;
    total: number;
    /** Normalized progress from 0 to 1. */
    ratio: number;
}

export interface ChibiAnimatedExportOptions {
    format: ChibiAnimationExportFormat;
    target: "stage" | "selected";
    instanceId?: string;
    fps: number;
    /** Duration in seconds. Omit or pass <= 0 to auto-detect from active animation duration. */
    duration?: number;
    /** Longest output side in pixels (e.g. 256, 512, 768, 1024). */
    dimension: number;
    transparent: boolean;
    /** Optional override for shadow visibility during export (defaults to each chibi's current setting). */
    includeShadow?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: ChibiExportProgress) => void;
}
