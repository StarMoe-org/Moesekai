/**
 * Browser-side 3D hair-swap orchestrator + Canvas2D / Three.js texture bridges.
 * Used both by `/costume-3d` (Three.js stage) and `/gacha-simulator` (Unity WebGL handoff).
 */
import * as THREE from "three";
import { dyeHairTextureOklab } from "./dye.ts";
import { computeHairFitDelta, packShfdDelta, parseShfdDelta } from "./fit.ts";
import { processFaceForeheadTexture } from "./forehead.ts";
import {
    classifyMaterialKind,
    extractMeshFromThree,
    findRoleNode,
    isAccPartNodeName,
    isHairPartNodeName,
    parseGlbFaceModel,
    prefabRootOf,
    prefabTopChild,
} from "./geometry.ts";
import { applySplitPosXSubmeshThree, HairSwapRuntime } from "./runtime.ts";
import type {
    ExtractedMesh,
    ForeheadMode,
    HairSwapConfig,
    HairSwapFitResult,
    HairSwapSwatches,
    RgbaImage,
} from "./types.ts";

export * from "./types.ts";
export {
    applySplitPosXSubmeshThree,
    classifyMaterialKind,
    computeHairFitDelta,
    dyeHairTextureOklab,
    extractMeshFromThree,
    findRoleNode,
    HairSwapRuntime,
    isAccPartNodeName,
    isHairPartNodeName,
    packShfdDelta,
    parseGlbFaceModel,
    parseShfdDelta,
    prefabRootOf,
    prefabTopChild,
    processFaceForeheadTexture,
};

/** Loads a CORS-enabled image URL into raw RGBA pixels via Canvas2D. */
export async function loadRgbaImage(url: string): Promise<RgbaImage> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch texture: ${response.status} ${url}`);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas2D context unavailable");
        ctx.drawImage(bitmap, 0, 0);
        const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return { width: imgData.width, height: imgData.height, data: imgData.data };
    } finally {
        bitmap.close();
    }
}

/** Extracts raw RGBA pixels from an already-loaded `THREE.Texture`. */
export function threeTextureToRgba(texture: THREE.Texture | null): RgbaImage | null {
    const img = texture?.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
    if (!img) return null;
    const width = "naturalWidth" in img && img.naturalWidth ? img.naturalWidth : img.width;
    const height = "naturalHeight" in img && img.naturalHeight ? img.naturalHeight : img.height;
    if (!width || !height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    return { width: imgData.width, height: imgData.height, data: imgData.data };
}

/** Converts raw RGBA pixels into a Three.js sRGB `CanvasTexture` (`flipY = false` for glTF UVs). */
export function rgbaToThreeTexture(img: RgbaImage): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
        const imageData = ctx.createImageData(img.width, img.height);
        imageData.data.set(img.data);
        ctx.putImageData(imageData, 0, 0);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
}

/** Encodes raw RGBA pixels as a PNG `data:image/png;base64,...` data URL (for Unity WebGL handoff). */
export function rgbaToPngDataUrl(img: RgbaImage): string {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas2D context unavailable");
    const imageData = ctx.createImageData(img.width, img.height);
    imageData.data.set(img.data);
    ctx.putImageData(imageData, 0, 0);
    return canvas.toDataURL("image/png");
}

/** Encodes binary bytes (such as SHFD fit delta) to Base64. */
export function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

export interface HairSwapPipelineInput {
    targetFaceMesh: ExtractedMesh;
    targetHairMesh: ExtractedMesh | null;
    donorFaceMesh: ExtractedMesh;
    donorHairMesh: ExtractedMesh;
    donorAccMesh: ExtractedMesh | null;
    donorMainImg: RgbaImage | null;
    donorShadowImg: RgbaImage | null;
    targetHairMainImg: RgbaImage | null;
    targetHairShadowImg: RgbaImage | null;
    targetFaceMainImg: RgbaImage | null;
    targetFaceShadowImg: RgbaImage | null;
    skinShadowHex: string;
    dyeEnabled: boolean;
    foreheadMode: ForeheadMode;
    stripDonorAcc: boolean;
}

export interface HairSwapPipelineOutput {
    fit: HairSwapFitResult;
    swatches: HairSwapSwatches;
    dyedMain: RgbaImage | null;
    dyedShadow: RgbaImage | null;
    dyedPosXMain: RgbaImage | null;
    dyedPosXShadow: RgbaImage | null;
    foreheadMain: RgbaImage | null;
    foreheadShadow: RgbaImage | null;
    elapsedMs: number;
}

/**
 * Runs the complete browser-side hair-swap computation:
 * 1. 3D skull + eye-level fit + open-border Shepard IDW seam stitch + SHFD packing;
 * 2. Spatial 3-zone OKLab hair dyeing (+ optional two-tone split PosX outputs);
 * 3. Target forehead old-shadow cleanup + new donor bang silhouette rebake.
 */
export function runHairSwapPipeline(input: HairSwapPipelineInput): HairSwapPipelineOutput {
    const t0 = performance.now();

    const fit = computeHairFitDelta(input.donorHairMesh, input.donorFaceMesh, input.targetFaceMesh);
    const accForDye = input.stripDonorAcc ? input.donorAccMesh : null;

    let swatches: HairSwapSwatches = {
        sourceHex: "#888888",
        targetHex: "#888888",
        resultHex: "#888888",
        modeTag: "keep",
        targetSplitLR: false,
        targetGradientY: false,
        sourceSplitLR: false,
        accContactVerts: 0,
    };

    let dyedMain: RgbaImage | null = null;
    let dyedShadow: RgbaImage | null = null;
    let dyedPosXMain: RgbaImage | null = null;
    let dyedPosXShadow: RgbaImage | null = null;

    if (input.dyeEnabled && input.donorMainImg && input.targetHairMainImg) {
        const resMain = dyeHairTextureOklab(input.donorMainImg, input.targetHairMainImg, {
            srcHairMesh: input.donorHairMesh,
            tgtHairMesh: input.targetHairMesh,
            srcAccMesh: accForDye,
        });
        swatches = resMain.swatches;

        if (swatches.targetSplitLR) {
            const negMain = dyeHairTextureOklab(input.donorMainImg, input.targetHairMainImg, {
                srcHairMesh: input.donorHairMesh,
                tgtHairMesh: input.targetHairMesh,
                srcAccMesh: accForDye,
                forceTargetSide: "negX",
            });
            const posMain = dyeHairTextureOklab(input.donorMainImg, input.targetHairMainImg, {
                srcHairMesh: input.donorHairMesh,
                tgtHairMesh: input.targetHairMesh,
                srcAccMesh: accForDye,
                forceTargetSide: "posX",
            });
            dyedMain = negMain.image;
            dyedPosXMain = posMain.image;
        } else {
            dyedMain = resMain.image;
        }

        if (input.donorShadowImg && input.targetHairShadowImg) {
            if (swatches.targetSplitLR) {
                const negShad = dyeHairTextureOklab(input.donorShadowImg, input.targetHairShadowImg, {
                    srcHairMesh: input.donorHairMesh,
                    tgtHairMesh: input.targetHairMesh,
                    srcAccMesh: accForDye,
                    forceTargetSide: "negX",
                });
                const posShad = dyeHairTextureOklab(input.donorShadowImg, input.targetHairShadowImg, {
                    srcHairMesh: input.donorHairMesh,
                    tgtHairMesh: input.targetHairMesh,
                    srcAccMesh: accForDye,
                    forceTargetSide: "posX",
                });
                dyedShadow = negShad.image;
                dyedPosXShadow = posShad.image;
            } else {
                const resShad = dyeHairTextureOklab(input.donorShadowImg, input.targetHairShadowImg, {
                    srcHairMesh: input.donorHairMesh,
                    tgtHairMesh: input.targetHairMesh,
                    srcAccMesh: accForDye,
                });
                dyedShadow = resShad.image;
            }
        }
    }

    let foreheadMain: RgbaImage | null = null;
    let foreheadShadow: RgbaImage | null = null;
    if (input.foreheadMode !== "raw") {
        if (input.targetFaceMainImg) {
            foreheadMain = processFaceForeheadTexture(
                input.targetFaceMainImg,
                input.targetFaceMesh,
                fit.fittedPositionsUnity,
                input.donorHairMesh,
                input.skinShadowHex,
                input.foreheadMode,
            );
        }
        if (input.targetFaceShadowImg) {
            foreheadShadow = processFaceForeheadTexture(
                input.targetFaceShadowImg,
                input.targetFaceMesh,
                fit.fittedPositionsUnity,
                input.donorHairMesh,
                input.skinShadowHex,
                input.foreheadMode,
            );
        }
    }

    return {
        fit,
        swatches,
        dyedMain,
        dyedShadow,
        dyedPosXMain,
        dyedPosXShadow,
        foreheadMain,
        foreheadShadow,
        elapsedMs: Math.round(performance.now() - t0),
    };
}

/** Checks if two character figures belong to the same body group (`female` vs `male`). */
export function bodyGroupOfFigure(figure: string | null | undefined): "female" | "male" {
    const f = (figure ?? "").toLowerCase();
    return f === "mens" || f === "boys" || f === "male" ? "male" : "female";
}

/** True when `config` requests an active hair swap with a valid donor selection. */
export function isHairSwapActive(config: HairSwapConfig | null | undefined): config is HairSwapConfig {
    return Boolean(config && config.enabled && config.donorCharacterId > 0);
}
