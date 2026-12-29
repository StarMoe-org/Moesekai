/**
 * What the game's shaders read that no material holds: the camera, the time, and the lights. The
 * game sets these for all shaders at once, each light from its own component; here every setter
 * does what one of those components does each frame.
 *
 * A light of a character lights the character at one position of the video: its values sit in
 * arrays of twelve, one entry a position, and a material reads the entry of its own character.
 *
 * Directions and positions are those of the scene (`space.ts`).
 */
import * as THREE from "three";
import { evaluateCurve, parseCurve, type MvCurve } from "./core/curve.ts";
import { MV_CHARACTER_LIGHTS } from "./core/lineup.ts";
import { mvFrustum } from "./core/sort.ts";
import type { MvColor } from "./core/material.ts";
import type { MvValue } from "./gl/program.ts";
import { setFromUnityWorld } from "./space.ts";

/** The light all characters share (`SekaiDirectionalLight`). */
export interface MvDirectionalLight {
    /** The way the light shines. */
    forward: THREE.Vector3;
    shadowColor: MvColor;
    shadowThreshold: number;
}

/** The fog and the strength of all lights (`SekaiGlobalSettings`). */
export interface MvGlobalSettings {
    fogColor: MvColor;
    /** The distances from the camera between which the fog thickens. No fog where the end is not past the start. */
    fogStart: number;
    fogEnd: number;
    intensity: number;
}

/** The light of the stage (`SekaiAmbientLight`). */
export interface MvAmbientLight {
    ambientColor: MvColor;
    intensity: number;
    /** How bright what glows on the stage is: its screens, its lamps, the beams of its lights. */
    glowIntensity: number;
}

/** The ambient light of the character at one position (`SekaiCharacterAmbientLight`). */
export interface MvCharacterAmbientLight {
    ambientColor: MvColor;
    intensity: number;
    specularColor: MvColor;
    outlineColor: MvColor;
    outlineBlending: number;
}

/** The rim light of the character at one position (`SekaiCharacterRimLight`). */
export interface MvCharacterRimLight {
    /** The way the light shines; any length. */
    direction: THREE.Vector3;
    rimColor: MvColor;
    range: number;
    edgeSmoothness: number;
    emission: number;
    lightInfluence: number;
    /** Whether the rim in shadow has its own colour, or that of the rim in light. */
    useShadowColor: boolean;
    shadowRimColor: MvColor;
    shadowSharpness: number;
}

/**
 * The settings of the outline, which the game keeps with its renderer and not in an asset: the
 * width of the line near and far in hundredths, the distances between which it widens, and the
 * field of view the width is measured against, by the camera's field of view.
 */
const OUTLINE_WIDTH_MIN = 0.04;
const OUTLINE_WIDTH_MAX = 0.95;
const OUTLINE_DISTANCE_NEAR = 0.45;
const OUTLINE_DISTANCE_FAR = 20;
const OUTLINE_FOV_CURVE = parseCurve({
    m_Curve: [
        { time: -0.013763428, value: 27.812466, inSlope: -0.13214514, outSlope: -0.13214514 },
        { time: 100.923416, value: -0.036206245, inSlope: -0.57135975, outSlope: -0.57135975 },
    ],
    m_PreInfinity: 2,
    m_PostInfinity: 2,
}) as MvCurve;

/** Unity's `Mathf.GammaToLinearSpace`. */
function gammaToLinear(value: number): number {
    if (value <= 0.04045) return value / 12.92;
    return value < 1 ? ((value + 0.055) / 1.055) ** 2.4 : value ** 2.2;
}

/** The values set for all shaders, by the name a program reads them under. */
export class MvGlobals {
    /** Where the camera of the frame stands, and the six sides of what it sees (`mvFrustum`): all there is until a camera is set. */
    readonly eye = new THREE.Vector3();
    readonly frustum = new Float64Array(24);
    /** The camera last set and the size of its picture (`setCamera`), for setting it again after another. */
    readonly view: { camera: THREE.PerspectiveCamera | null; width: number; height: number } = { camera: null, width: 0, height: 0 };
    /** The camera's view, and its view and projection, from Unity's world rather than the scene's: for what is drawn in Unity's space (`MvDraw.unitySpace`). */
    readonly unityView = new Float32Array(16);
    readonly unityViewProjection = new Float32Array(16);
    private readonly values = new Map<string, MvValue>();
    /** The textures set for all shaders (Unity's `Shader.SetGlobalTexture`), by name. */
    private readonly textures = new Map<string, WebGLTexture>();
    private readonly viewProjection = new THREE.Matrix4();
    private readonly inverse = new THREE.Matrix4();
    private readonly scratch = new THREE.Vector3();

    constructor() {
        // Until the components of a video set them: no fog, no spot light, the lights at full strength.
        this.set("unity_OrthoParams", [0, 0, 0, 0]);
        this.set("_GlobalMipBias", [0, 0]);
        // The depth test of Unity's UI shaders (`ZTest [unity_GUIZTestMode]`): the engine's own is LessEqual, which only a
        // canvas drawn over the screen turns to Always. The meshes that draw with them here are no such canvas.
        this.set("unity_GUIZTestMode", 4);
        // The scene has none of Unity's own lights: the main light of its render pipeline is the one it has for none.
        this.set("_MainLightPosition", [0, 0, 1, 0]);
        this.set("_SekaiAllLightIntensity", 1);
        this.set("_SekaiAmbientLightColor", [0.503, 0.503, 0.503, 1]);
        this.set("_SekaiLightIntensity", 1);
        this.set("_SekaiGlowLightIntensity", 1);
        this.set("_SekaiGlobalSpotLightEnabled", 0);
        this.set("_SekaiGlobalSpotLightPos", [0, 0, 0]);
        this.set("_SekaiGlobalSpotLightColor", [0, 0, 0, 0]);
        this.set("_SekaiGlobalSpotLightRadiusNear", 0);
        this.set("_SekaiGlobalSpotLightRadiusFar", 1);
        this.set("_SekaiFogFactor", [1, 0]);
        this.set("_SekaiFogColor", [0, 0, 0, 0]);
        this.set("_SekaiOutlineWidth", [OUTLINE_WIDTH_MIN * 0.01, OUTLINE_WIDTH_MAX * 0.01, 0, 0]);
        // A matrix is four vectors under these names.
        for (const name of ["hlslcc_mtx4x4unity_MatrixV", "hlslcc_mtx4x4unity_MatrixVP", "hlslcc_mtx4x4unity_MatrixInvV", "hlslcc_mtx4x4glstate_matrix_projection"]) {
            this.set(name, new Float32Array(16));
        }
        for (const name of ["_SekaiCharacterAmbientLightIntensityArray", "_SekaiCharacterOutlineBlendingArray", "_SekaiRimLightShadowSharpnessArray"]) {
            this.set(name, new Float32Array(MV_CHARACTER_LIGHTS));
        }
        for (const name of [
            "_SekaiCharacterAmbientLightColorArray", "_SekaiCharacterSpecularColorArray", "_SekaiCharacterOutlineColorArray",
            "_SekaiRimLightArray", "_SekaiRimLightColorArray", "_SekaiShadowRimLightColorArray", "_SekaiRimLightFactor",
        ]) {
            this.set(name, new Float32Array(MV_CHARACTER_LIGHTS * 4));
        }
    }

    /** The value set under `name`; undefined when nothing set one. */
    value(name: string): MvValue | undefined {
        return this.values.get(name);
    }

    /** Sets the value all shaders read under `name`. */
    set(name: string, value: MvValue): void {
        this.values.set(name, value);
    }

    /** The texture set under `name` for all shaders; undefined when none is. */
    texture(name: string): WebGLTexture | undefined {
        return this.textures.get(name);
    }

    /** Sets the texture all shaders read under `name` where their material has no such property, or takes it away. */
    setTexture(name: string, texture: WebGLTexture | null): void {
        if (texture) this.textures.set(name, texture);
        else this.textures.delete(name);
    }

    private array(name: string): Float32Array {
        return this.values.get(name) as Float32Array;
    }

    /**
     * The camera the frame is seen through and the size of the picture in pixels. The camera's
     * position, rotation, field of view and planes are read; its matrices are brought up to date.
     */
    setCamera(camera: THREE.PerspectiveCamera, width: number, height: number): void {
        const view = this.view;
        view.camera = camera;
        view.width = width;
        view.height = height;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        const { near, far } = camera;
        this.array("hlslcc_mtx4x4unity_MatrixV").set(camera.matrixWorldInverse.elements);
        this.array("hlslcc_mtx4x4unity_MatrixVP").set(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements);
        setFromUnityWorld(this.unityView, camera.matrixWorldInverse.elements);
        setFromUnityWorld(this.unityViewProjection, this.viewProjection.elements);
        this.array("hlslcc_mtx4x4unity_MatrixInvV").set(camera.matrixWorld.elements);
        this.array("hlslcc_mtx4x4glstate_matrix_projection").set(camera.projectionMatrix.elements);
        this.set("_WorldSpaceCameraPos", camera.getWorldPosition(this.eye).toArray());
        mvFrustum(this.frustum, this.viewProjection.elements);
        this.set("_ProjectionParams", [1, near, far, 1 / far]);
        this.set("_ZBufferParams", [1 - far / near, far / near, (1 - far / near) / far, 1 / near]);
        this.set("_ScreenParams", [width, height, 1 + 1 / width, 1 + 1 / height]);
        // The outline pass, which the game sets up for each camera.
        this.set("_SekaiOutlineFactor", [
            OUTLINE_DISTANCE_NEAR, 1 / (OUTLINE_DISTANCE_FAR - OUTLINE_DISTANCE_NEAR), camera.fov / evaluateCurve(OUTLINE_FOV_CURVE, camera.fov), 0,
        ]);
    }

    /**
     * Has the shaders see the scene through `view` and `projection` (Unity's
     * `CommandBuffer.SetViewProjectionMatrices`), and what is culled be what those see. Where the
     * camera stands, the size of its picture and its planes stay those of the camera last set.
     */
    setMatrices(view: THREE.Matrix4, projection: THREE.Matrix4): void {
        this.array("hlslcc_mtx4x4unity_MatrixV").set(view.elements);
        this.array("hlslcc_mtx4x4unity_MatrixVP").set(this.viewProjection.multiplyMatrices(projection, view).elements);
        setFromUnityWorld(this.unityView, view.elements);
        setFromUnityWorld(this.unityViewProjection, this.viewProjection.elements);
        this.array("hlslcc_mtx4x4unity_MatrixInvV").set(this.inverse.copy(view).invert().elements);
        this.array("hlslcc_mtx4x4glstate_matrix_projection").set(projection.elements);
        mvFrustum(this.frustum, this.viewProjection.elements);
    }

    /**
     * The distance the camera focuses at, and the size of the blur of what is far out of focus
     * (`MvPostEffect.cocParams`): by these every program says how far out of focus a pixel is.
     * Nothing is blurred without the depth of field: no blur.
     */
    setFocus(distance: number, blur = 0): void {
        this.set("_CoCParams", [distance, blur, 0, 0]);
    }

    /**
     * The time of the video in seconds, which the game's shaders animate by: the game counts the
     * time a video has played for the shaders of the eyes and for those of the stage, and Unity's
     * own clock is set to the same.
     */
    setTime(seconds: number): void {
        this.set("_SekaiGlobalEyeTime", seconds);
        this.set("_PerformanceElapsedTime", seconds);
        this.set("_Time", [seconds / 20, seconds, seconds * 2, seconds * 3]);
    }

    setGlobalSettings(settings: MvGlobalSettings): void {
        const { fogStart, fogEnd } = settings;
        // How clear the air is at a distance: 1 up to the start, 0 from the end on.
        this.set("_SekaiFogFactor", fogStart < fogEnd ? [fogEnd / (fogEnd - fogStart), 1 / (fogEnd - fogStart)] : [1, 0]);
        this.set("_SekaiFogColor", settings.fogColor);
        this.set("_SekaiAllLightIntensity", settings.intensity);
    }

    setAmbientLight(light: MvAmbientLight): void {
        this.set("_SekaiAmbientLightColor", light.ambientColor);
        this.set("_SekaiLightIntensity", light.intensity);
        this.set("_SekaiGlowLightIntensity", light.glowIntensity);
    }

    setDirectionalLight(light: MvDirectionalLight): void {
        const forward = [light.forward.x, light.forward.y, light.forward.z, 0];
        this.set("_WorldSpaceLightPos0", forward);
        this.set("_SekaiDirectionalLight", forward);
        this.set("_SekaiShadowColor", light.shadowColor);
        this.set("_SekaiShadowThreshold", light.shadowThreshold);
    }

    /** `place`: the position of the character the light is for (`MvSlot.formation`), below `MV_CHARACTER_LIGHTS`. */
    setCharacterAmbientLight(place: number, light: MvCharacterAmbientLight): void {
        this.array("_SekaiCharacterAmbientLightIntensityArray")[place] = light.intensity;
        this.array("_SekaiCharacterAmbientLightColorArray").set(light.ambientColor, place * 4);
        this.array("_SekaiCharacterSpecularColorArray").set(light.specularColor, place * 4);
        this.array("_SekaiCharacterOutlineColorArray").set(light.outlineColor, place * 4);
        this.array("_SekaiCharacterOutlineBlendingArray")[place] = light.outlineBlending;
    }

    /** `place`: as for the ambient light. */
    setCharacterRimLight(place: number, light: MvCharacterRimLight): void {
        const direction = this.scratch.copy(light.direction).normalize();
        this.array("_SekaiRimLightArray").set([direction.x, direction.y, direction.z, 0], place * 4);
        this.array("_SekaiRimLightColorArray").set(light.rimColor, place * 4);
        this.array("_SekaiShadowRimLightColorArray").set(light.useShadowColor ? light.shadowRimColor : light.rimColor, place * 4);
        this.array("_SekaiRimLightFactor").set([light.range, light.emission, light.edgeSmoothness, gammaToLinear(light.lightInfluence)], place * 4);
        this.array("_SekaiRimLightShadowSharpnessArray")[place] = light.shadowSharpness;
    }
}
