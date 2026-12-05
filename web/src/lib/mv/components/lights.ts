/**
 * The lights of a video that reach its characters, as the game's prefabs have them
 * (`core/common/light`). Each is an object of its own that a track of the light timeline
 * animates by name, and each has a script that hands its values to the shaders every frame; a
 * script that is not enabled hands nothing on, and what it set last stays.
 *
 * - `DirectionalLight`: the light all characters share. It shines along its object's forward
 *   axis; a second script on it says how the characters' shadows are drawn.
 * - `Character<n>AmbientLight`, `Character<n>RimLight`: the lights of the character at one
 *   position. `<n>` counts the main performers and the inserted ones apart (`lightTracks`); the
 *   shaders read the lights by the position itself.
 * - `GlobalSettings`: the fog and the strength of all lights.
 *
 * `AmbientLight` is the light of the stage, which no character's shader reads.
 */
import * as THREE from "three";
import { mvFlag, type MvComponent } from "../core/components.ts";
import {
    MV_AMBIENT_LIGHT, MV_CHARACTER_AMBIENT_LIGHT, MV_CHARACTER_DIRECTIONAL_LIGHT, MV_CHARACTER_RIM_LIGHT, MV_CHARACTER_SHADOW_LIGHT,
    MV_DIRECTIONAL_LIGHT, MV_GLOBAL_SETTINGS,
} from "../core/scripts.ts";
import { MvRig } from "../binding.ts";
import { MV_CHARACTER_SHADING, type MvCharacterShading } from "../character.ts";
import type { MvGlobals } from "../globals.ts";
import { setUnityVector, unityForward } from "../space.ts";

/** The names of the tracks of the lights there is one of. */
export const MV_DIRECTIONAL_LIGHT_TRACK = "DirectionalLight";
export const MV_GLOBAL_SETTINGS_TRACK = "GlobalSettings";
/** The light of the stage. */
export const MV_AMBIENT_LIGHT_TRACK = "AmbientLight";
/** The light that casts the characters' shadows on the stage: animated, and without effect here. */
export const MV_SHADOW_LIGHT_TRACK = "SekaiGlobalCharacterShadowLight";

type Color = [number, number, number, number];

/** Reads the four fields of a colour. */
function color(component: MvComponent, name: string): () => Color {
    const at = component.type.index(`${name}.r`);
    const values = component.values;
    const out: Color = [0, 0, 0, 0];
    return () => {
        out[0] = values[at];
        out[1] = values[at + 1];
        out[2] = values[at + 2];
        out[3] = values[at + 3];
        return out;
    };
}

const field = (component: MvComponent, name: string): (() => number) => {
    const at = component.type.index(name);
    const values = component.values;
    return () => values[at];
};

/** The light all characters share. */
export class MvDirectionalLightRig {
    readonly rig: MvRig;
    readonly root = new THREE.Group();
    /** The way the light shines, current after `update`. */
    readonly forward = new THREE.Vector3(0, 0, 1);
    /** How the characters' shadows are drawn, current after `update`. */
    readonly shading: MvCharacterShading = { ...MV_CHARACTER_SHADING };
    private readonly light: MvComponent;
    private readonly character: MvComponent;
    private readonly rotation = new THREE.Quaternion();
    private readonly shadowColor: () => Color;
    private readonly shadowThreshold: () => number;
    private readonly read: Record<keyof MvCharacterShading, () => number>;

    constructor() {
        this.rig = new MvRig(MV_DIRECTIONAL_LIGHT_TRACK, this.root);
        this.light = this.rig.attach("", MV_DIRECTIONAL_LIGHT.create());
        this.character = this.rig.attach("", MV_CHARACTER_DIRECTIONAL_LIGHT.create());
        this.shadowColor = color(this.light, "shadowColor");
        this.shadowThreshold = field(this.light, "shadowThreshold");
        const names: Array<keyof MvCharacterShading> = [
            "useFaceShadowLimiter", "faceShadowLimitRange", "shadowTexWeight", "useShadowFade", "fade", "shadowWidth", "useHsvControl", "hue", "saturation", "value", "contrast",
        ];
        this.read = Object.fromEntries(names.map(name => [name, field(this.character, name)])) as Record<keyof MvCharacterShading, () => number>;
    }

    /** The world matrices of the scene must be current. */
    update(globals: MvGlobals): void {
        unityForward(this.forward, this.root.getWorldQuaternion(this.rotation));
        if (this.light.enabled) {
            globals.setDirectionalLight({ forward: this.forward, shadowColor: this.shadowColor(), shadowThreshold: this.shadowThreshold() });
        }
        const { shading, read } = this;
        shading.useFaceShadowLimiter = mvFlag(read.useFaceShadowLimiter());
        shading.faceShadowLimitRange = read.faceShadowLimitRange();
        shading.shadowTexWeight = read.shadowTexWeight();
        shading.useShadowFade = mvFlag(read.useShadowFade());
        shading.fade = read.fade();
        shading.shadowWidth = read.shadowWidth();
        shading.useHsvControl = mvFlag(read.useHsvControl());
        shading.hue = read.hue();
        shading.saturation = read.saturation();
        shading.value = read.value();
        shading.contrast = read.contrast();
    }
}

/** The fog and the strength of all lights. */
export class MvGlobalSettingsRig {
    readonly rig: MvRig;
    readonly root = new THREE.Group();
    private readonly settings: MvComponent;
    private readonly fogColor: () => Color;
    private readonly fogStart: () => number;
    private readonly fogEnd: () => number;
    private readonly intensity: () => number;

    constructor() {
        this.rig = new MvRig(MV_GLOBAL_SETTINGS_TRACK, this.root);
        this.settings = this.rig.attach("", MV_GLOBAL_SETTINGS.create());
        this.fogColor = color(this.settings, "fogColor");
        this.fogStart = field(this.settings, "fogStart");
        this.fogEnd = field(this.settings, "fogEnd");
        this.intensity = field(this.settings, "intensity");
    }

    update(globals: MvGlobals): void {
        if (!this.settings.enabled) return;
        globals.setGlobalSettings({ fogColor: this.fogColor(), fogStart: this.fogStart(), fogEnd: this.fogEnd(), intensity: this.intensity() });
    }
}

/** The light of the stage. */
export class MvAmbientLightRig {
    readonly rig: MvRig;
    readonly root = new THREE.Group();
    private readonly light: MvComponent;
    private readonly ambientColor: () => Color;
    private readonly intensity: () => number;
    private readonly glowIntensity: () => number;

    constructor() {
        this.rig = new MvRig(MV_AMBIENT_LIGHT_TRACK, this.root);
        this.light = this.rig.attach("", MV_AMBIENT_LIGHT.create());
        this.ambientColor = color(this.light, "ambientColor");
        this.intensity = field(this.light, "intensity");
        this.glowIntensity = field(this.light, "glowIntensity");
    }

    update(globals: MvGlobals): void {
        if (!this.light.enabled) return;
        globals.setAmbientLight({ ambientColor: this.ambientColor(), intensity: this.intensity(), glowIntensity: this.glowIntensity() });
    }
}

/** The direction of a rim light: along its object, or fixed on the screen. */
const DIRECTION_FORWARD = 0;
const DIRECTION_SCREEN = 1;

/** The two lights of the character at one position. */
export class MvCharacterLightRig {
    /** The position of the character (`MvSlot.formation`). */
    readonly place: number;
    readonly ambientRig: MvRig;
    readonly rimRig: MvRig;
    readonly ambientRoot = new THREE.Group();
    readonly rimRoot = new THREE.Group();
    private readonly ambient: MvComponent;
    private readonly rim: MvComponent;
    private readonly rotation = new THREE.Quaternion();
    private readonly direction = new THREE.Vector3();
    private readonly ambientColor: () => Color;
    private readonly specularColor: () => Color;
    private readonly outlineColor: () => Color;
    private readonly rimColor: () => Color;
    private readonly shadowRimColor: () => Color;
    private readonly number: Record<string, () => number>;

    /** `tracks`: the names of the tracks of the two lights (`lightTracks`). */
    constructor(place: number, tracks: { rim: string; ambient: string }) {
        this.place = place;
        this.ambientRig = new MvRig(tracks.ambient, this.ambientRoot);
        this.rimRig = new MvRig(tracks.rim, this.rimRoot);
        this.ambient = this.ambientRig.attach("", MV_CHARACTER_AMBIENT_LIGHT.create());
        this.rim = this.rimRig.attach("", MV_CHARACTER_RIM_LIGHT.create());
        this.ambientColor = color(this.ambient, "ambientColor");
        this.specularColor = color(this.ambient, "specularColor");
        this.outlineColor = color(this.ambient, "outlineColor");
        this.rimColor = color(this.rim, "rimColor");
        this.shadowRimColor = color(this.rim, "shadowRimColor");
        this.number = {
            ...Object.fromEntries(["intensity", "outlineBlending"].map(name => [name, field(this.ambient, name)])),
            ...Object.fromEntries([
                "range", "edgeSmoothness", "emission", "directionMode", "rimDirectionVector.x", "rimDirectionVector.y", "rimDirectionVector.z",
                "lightInfluence", "isUseShadowColor", "shadowSharpness",
            ].map(name => [name, field(this.rim, name)])),
        };
    }

    /**
     * `camera` is the node of the main camera, with Unity's sense of forward. The world matrices
     * of the scene must be current.
     */
    update(globals: MvGlobals, camera: THREE.Object3D): void {
        const number = this.number;
        if (this.ambient.enabled) {
            globals.setCharacterAmbientLight(this.place, {
                ambientColor: this.ambientColor(), intensity: number.intensity(), specularColor: this.specularColor(),
                outlineColor: this.outlineColor(), outlineBlending: number.outlineBlending(),
            });
        }
        if (!this.rim.enabled) return;
        const direction = this.direction;
        const mode = number.directionMode();
        if (mode === DIRECTION_SCREEN) {
            // Against the vector, as the camera stands; a vector of no length gives no direction.
            setUnityVector(direction, -number["rimDirectionVector.x"](), -number["rimDirectionVector.y"](), -number["rimDirectionVector.z"]());
            const { x, y, z } = direction, m = camera.matrixWorld.elements;
            direction.set(m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z);
            if (!(direction.length() > 1e-5)) direction.set(0, 0, 0);
        } else if (mode === DIRECTION_FORWARD) {
            unityForward(direction, this.rimRoot.getWorldQuaternion(this.rotation));
        } else {
            // The game's script fails on any other mode, and what it set last stays.
            return;
        }
        globals.setCharacterRimLight(this.place, {
            direction, rimColor: this.rimColor(), range: number.range(), edgeSmoothness: number.edgeSmoothness(), emission: number.emission(),
            lightInfluence: number.lightInfluence(), useShadowColor: mvFlag(number.isUseShadowColor()), shadowRimColor: this.shadowRimColor(),
            shadowSharpness: number.shadowSharpness(),
        });
    }
}

/** The light of the characters' shadows on the stage, which the player does not draw: the object and its script, so that its curves are known for what they are. */
export function shadowLightRig(): MvRig {
    const rig = new MvRig(MV_SHADOW_LIGHT_TRACK, new THREE.Group());
    rig.attach("", MV_CHARACTER_SHADOW_LIGHT.create());
    return rig;
}
