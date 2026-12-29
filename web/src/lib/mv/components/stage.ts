/**
 * The scripts of the models of a stage, as the assets of the models list them
 * (`MvScenery.components`), and what they do while a video plays. A script does nothing while it
 * is not enabled, or while its node or a node above it is not there; what it did last stays.
 *
 * - `ShaderProperty` gives the materials of the renderer of its node a colour and the way its
 *   node points upwards, and may switch the renderer off. The game hands the renderer copies
 *   of its materials for this, so the colour is the renderer's alone (`MvMaterialOverrides`).
 * - `ShaderPropertyGroup` gives the `ShaderProperty` scripts it lists its own colour or strength.
 * - `CharacterAdjuster` scales its node to the height of a performer, once, as a model is put up.
 * - `CopyTransform` puts its node where an object it names is: the main camera for all but a few.
 * - `LookAtAxis` turns its node about one axis towards the camera.
 * - `PlanarReflection` makes the meshes of its node and of those below it a mirror (`mirrors`),
 *   and moves the first material of each to the queue just before the transparent ones, once,
 *   as the model is put up. The game marks the first part of each mesh as the mirror, at the
 *   place of the script's node; the stages that have one keep the mesh on that node.
 * - `WaterSurfaceController` gives the renderer of its node, the water, to the track of the water
 *   (`MvWaterSurfaceHandler`).
 * - `BrightnessMaterial`, on the particle systems of effects, gives the renderer of its node a
 *   strength and the tiling and offset of its texture.
 * - `EffectDrawCameraSelectController`, on effects, chooses the cameras that draw its node and
 *   all below it; it is kept here (`effectCameras`) for the effects to run (`effect.ts`).
 * - `LiveMonitor` makes the mesh of its node a screen: it shows the tiles of the texture of its
 *   material one after another, or what the main camera sees, which is the picture of the frame
 *   before. One that shows what the camera of the screens sees is given the picture as well, as
 *   the player has no such camera; where that camera draws the performers one by one over the
 *   screen's own background, the screen shows its background alone.
 *
 * The first two and the screens run after the animation of a frame (`update`); the other two
 * when the camera of the frame stands (`follow`). All work in Unity's space where its handedness matters: the
 * scene is its mirror image along x (`space.ts`).
 *
 * In the game the scripts of a frame run before its animation, and a group after both. So a
 * `ShaderProperty` paints with what the animation of the frame before left, and what it says of
 * whether its renderer draws is lost where a clip animates that as well. Here the scripts see
 * the animation of the same frame, and leave a renderer a clip switches on and off to the clip.
 * A `ShaderProperty` paints once as its node is first there, whether it is enabled or not.
 */
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import { MV_NOTE_IGNORED } from "../binding.ts";
import { mvFillComponent, mvFlag, type MvComponent } from "../core/components.ts";
import {
    MV_BRIGHTNESS_MATERIAL, MV_CHARACTER_ADJUSTER, MV_COPY_TRANSFORM, MV_DRAW_CAMERA_SELECT, MV_EFFECT_DRAW_CAMERA_SELECT, MV_LIVE_MONITOR, MV_LOOK_AT_AXIS, MV_PLANAR_REFLECTION,
    MV_SHADER_PROPERTY, MV_SHADER_PROPERTY_GROUP, MV_STAGE_SCRIPTS, MV_WATER_SURFACE,
} from "../core/scripts.ts";
import { MV_NOTE_SCENERY } from "../core/stagePlan.ts";
import type { MvDrawRenderer } from "../draw.ts";
import type { MvPlanarMirror } from "../renderer.ts";
import { MvMaterialOverrides, type MvMaterial, type MvTextureSource } from "../material.ts";
import type { MvScenery } from "../scenery.ts";
import type { MvStats } from "../stats.ts";

/** The properties a `ShaderProperty` sets. */
const COLOR = "_Color";
const Y_AXIS = "_YAxis";
/** Below this, a colour times its strength counts as clear. */
const CLEAR = 0.01;
/** The object `CopyTransform` names for the main camera: the node the camera stands on. */
export const MV_MAIN_CAMERA_NODE = "mainCam";
const DEGREES = 180 / Math.PI;

const PAINT_COLOR = MV_SHADER_PROPERTY.index("color.r");
const PAINT_INTENSITY = MV_SHADER_PROPERTY.index("intensity");
const PAINT_AUTO_DISABLE = MV_SHADER_PROPERTY.index("autoDisableRenderer");
const GROUP_COLOR = MV_SHADER_PROPERTY_GROUP.index("color.r");
const GROUP_OVERRIDE_COLOR = MV_SHADER_PROPERTY_GROUP.index("overrideColor");
const GROUP_INTENSITY = MV_SHADER_PROPERTY_GROUP.index("intensity");
const GROUP_OVERRIDE_INTENSITY = MV_SHADER_PROPERTY_GROUP.index("overrideIntensity");
const TURN_AXIS = MV_LOOK_AT_AXIS.index("axis");
const BRIGHT_INTENSITY = MV_BRIGHTNESS_MATERIAL.index("intensity");
const BRIGHT_TILING = MV_BRIGHTNESS_MATERIAL.index("mainTexST.x");
const ADJUSTED_FORMATION = MV_CHARACTER_ADJUSTER.index("_formationId");

/** The queue `PlanarReflection` gives the materials of a mirror: Unity's `Transparent-1`. */
const MIRROR_QUEUE = 2999;

/** What a screen shows (`imageType`): the picture, what the camera of the screens sees, or the tiles of its own texture. */
const SCREEN_PICTURE = 0;
const SCREEN_SUB_CAMERA = 1;
const SCREEN_TILES = 2;
/** The keyword of a screen's material while the camera of the screens draws the performers one by one. */
export const MV_MANY_CHARACTERS_KEYWORD = "_MANY_CHARACTER";
/** The proportions the game lays its screens out for. */
const SCREEN_ASPECT = 16 / 9;
const SCREEN_TYPE = MV_LIVE_MONITOR.index("imageType");
const SCREEN_TILE_X = MV_LIVE_MONITOR.index("tileX");
const SCREEN_TILE_Y = MV_LIVE_MONITOR.index("tileY");
const SCREEN_FPS = MV_LIVE_MONITOR.index("fps");
const SCREEN_GROUND_OVERRIDE = MV_LIVE_MONITOR.index("isOverrideBgTextureTilingOffset");
const SCREEN_GROUND = ["bgTexTilingX", "bgTexTilingY", "bgTexOffsetX", "bgTexOffsetY"].map(field => MV_LIVE_MONITOR.index(field));
const SCREEN_BRIGHTNESS = MV_LIVE_MONITOR.index("brightness");
const SCREEN_FADE = MV_LIVE_MONITOR.index("fade");
const SCREEN_FADE_COLOR = MV_LIVE_MONITOR.index("fadeColor.r");
const SCREEN_OVERRIDE_INTENSITY = MV_LIVE_MONITOR.index("overrideIntensity");
const SCREEN_INTENSITY = MV_LIVE_MONITOR.index("intensity");
const SCREEN_BASE_COLOR = MV_LIVE_MONITOR.index("baseColor.r");
const SCREEN_CHARACTER = MV_LIVE_MONITOR.index("characterIndex");

/** The camera of the screens as they read it, frame after frame (`components/subCamera.ts`). */
export interface MvScreensCamera {
    /** Whether it draws the performers side by side, one for each screen: the player does not, and such a screen shows its own background. */
    readonly manyCharacters: boolean;
    /**
     * What it drew, whenever it is asked, as `picture` is: while the picture of a frame is drawn,
     * what it drew for the frame; while it draws, what it drew for the frame before.
     */
    picture: () => WebGLTexture;
    /** The width of its picture over its height. */
    readonly aspect: number;
}

/** What the screens of a stage show, from whoever draws the frames. */
export interface MvStageScreens {
    /** The camera of the screens, where the video has one. */
    subCamera: MvScreensCamera | null;
    /**
     * The picture of the frame before the one that is drawn, whenever it is asked: a screen is
     * given the function, and reads what it returns as it is drawn.
     */
    picture: () => WebGLTexture;
    /** Unity's white texture, and one with nothing on it. */
    white: WebGLTexture;
    clear: WebGLTexture;
}

/** One script of a model. */
interface Script {
    component: MvComponent;
    /** The path of its node below the root of the model. */
    path: string;
    node: THREE.Object3D;
    /** What the asset stores of the script that is not a number: names, and the scripts and nodes it points to. */
    fields: Record<string, unknown>;
}

/** A `ShaderProperty` and the renderer it paints. */
interface Painter extends Script {
    renderer: MvDrawRenderer;
    color: Float32Array;
    up: Float32Array;
    /** Whether it has painted once. */
    awake: boolean;
}

/** A `LiveMonitor`, the renderer it makes a screen, and what it gives it. */
interface Screen extends Script {
    renderer: MvDrawRenderer;
    /** The material the game gives the screen's own keywords. */
    material: MvMaterial;
    /** The strength the material has of its own. */
    intensity: number;
    tiles: Float32Array;
    tiling: Float32Array;
    ground: Float32Array;
    baseColor: Float32Array;
    fadeColor: Float32Array;
}

/** Whether `node` and every node above it, up to the scene, is there. */
function present(node: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
    return true;
}

/** How deep a node hangs. */
function depth(node: THREE.Object3D): number {
    let levels = 0;
    for (let at = node.parent; at; at = at.parent) levels++;
    return levels;
}

/**
 * Unity's Euler angles of a rotation, in degrees: about z first, then x, then y. Where the
 * rotation about x is a quarter turn the other two are not told apart, and z is 0.
 */
export function unityEulerAngles(out: number[], x: number, y: number, z: number, w: number): number[] {
    const m12 = 2 * (y * z - w * x);
    if (m12 < 0.999) {
        if (m12 > -0.999) {
            out[0] = Math.asin(-m12);
            out[1] = Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
            out[2] = Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z));
        } else {
            out[0] = Math.PI / 2;
            out[1] = Math.atan2(2 * (x * y - w * z), 1 - 2 * (y * y + z * z));
            out[2] = 0;
        }
    } else {
        out[0] = -Math.PI / 2;
        out[1] = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (y * y + z * z));
        out[2] = 0;
    }
    for (let i = 0; i < 3; i++) out[i] *= DEGREES;
    return out;
}

/** The scripts of one model of a stage. */
export class MvStageScripts {
    /** The scripts a clip may animate, each with the path of its node. */
    readonly attached: ReadonlyArray<{ path: string; component: MvComponent }>;
    /** The nodes whose scripts say which cameras draw them, in the order of the model: the tracks of the model find them by their number. */
    readonly cameraSelected: readonly THREE.Object3D[];
    /** The scripts of an effect that choose the cameras of its node (`EffectDrawCameraSelectController`), in the order of the model: `effect.ts` runs them. */
    readonly effectCameras: Array<{ path: string; node: THREE.Object3D; component: MvComponent }> = [];
    /** The mirrors of the model (`PlanarReflection`), in its order: the game uses the last that is in the scene. */
    readonly mirrors: MvPlanarMirror[] = [];
    /** The renderers of the water of the model (`WaterSurfaceController`), in its order, for the track of the water. */
    readonly waters: MvDrawRenderer[] = [];
    /** The screens in the scene that show what the camera of the screens sees, as of the last `update`: that camera draws while there is one. */
    readonly watching: MvDrawRenderer[] = [];
    private readonly model: MvScenery;
    private readonly stats: MvStats;
    private readonly painters: Painter[] = [];
    private readonly groups: Array<Script & { painters: MvComponent[] }> = [];
    private readonly monitors: Screen[] = [];
    private readonly screens: MvStageScreens | null;
    private readonly adjusters: Script[] = [];
    private readonly brightened: Array<Script & { renderer: MvDrawRenderer; tiling: Float32Array }> = [];
    private readonly copies: Array<Script & { name: string }> = [];
    /** Those that turn towards the camera, a node before what hangs from it. */
    private readonly turning: Script[] = [];
    private readonly rotation = new THREE.Quaternion();
    private readonly above = new THREE.Quaternion();
    private readonly basis = new THREE.Matrix4();
    private readonly forward = new THREE.Vector3();
    private readonly right = new THREE.Vector3();
    private readonly upward = new THREE.Vector3();
    private readonly position = new THREE.Vector3();
    private readonly angles = [0, 0, 0];

    /**
     * `screens`: what the screens of the model show; without it they are left as their materials
     * are. `more`: the renderers of the model's nodes other than its meshes', as those of particle
     * systems, for the scripts that act on a renderer.
     */
    constructor(model: MvScenery, stats: MvStats, screens: MvStageScreens | null = null, more: readonly MvDrawRenderer[] = []) {
        this.model = model;
        this.stats = stats;
        this.screens = screens;
        const renderers = new Map([...model.renderers, ...more].map(renderer => [renderer.node, renderer]));
        // By their places in the asset, which is how one script points to another.
        const scripts: Array<Script | null> = model.components.map((stored: Costume3dComponent): Script | null => {
            const type = stored.script === null ? undefined : MV_STAGE_SCRIPTS.get(stored.script);
            const node = stored.node === "" ? model.root : model.paths.get(stored.node);
            if (!type || !node) {
                stats.note(MV_NOTE_SCENERY, `${model.name}: ${type ? `no node ${stored.node}` : `script ${stored.script ?? stored.class}`}`);
                return null;
            }
            const component = type.create();
            component.enabled = stored.enabled;
            mvFillComponent(component, stored.fields);
            return { component, path: stored.node, node, fields: stored.fields };
        });
        const cameraSelected: THREE.Object3D[] = [];
        for (const script of scripts) {
            if (!script) continue;
            const type = script.component.type;
            if (type.ignored) stats.note(MV_NOTE_IGNORED, `${model.name}: ${type.name}`);
            if (type === MV_SHADER_PROPERTY) {
                // A property without a renderer the player draws has nothing to paint.
                const renderer = renderers.get(script.node);
                if (renderer) this.painters.push({ ...script, renderer, color: new Float32Array(4), up: new Float32Array(4), awake: false });
            } else if (type === MV_SHADER_PROPERTY_GROUP) {
                const listed = Array.isArray(script.fields.properties) ? script.fields.properties : [];
                const painters = listed.flatMap((entry): MvComponent[] => {
                    const at = (entry as { $ref?: { component?: number } } | null)?.$ref?.component;
                    const painter = at === undefined ? null : scripts[at];
                    return painter && painter.component.type === MV_SHADER_PROPERTY ? [painter.component] : [];
                });
                this.groups.push({ ...script, painters });
            } else if (type === MV_LIVE_MONITOR) {
                // The game hands the renderer a copy of its first material; the screens of the game's stages have one material each.
                const renderer = renderers.get(script.node), material = renderer?.materials[0];
                if (!screens || !renderer || !material) continue;
                this.monitors.push({
                    ...script, renderer, material, intensity: material.number("_Intensity"),
                    tiles: new Float32Array(4), tiling: new Float32Array(4), ground: new Float32Array(4), baseColor: new Float32Array(4), fadeColor: new Float32Array(4),
                });
            } else if (type === MV_BRIGHTNESS_MATERIAL) {
                const renderer = renderers.get(script.node);
                if (renderer) this.brightened.push({ ...script, renderer, tiling: new Float32Array(4) });
            } else if (type === MV_CHARACTER_ADJUSTER) {
                this.adjusters.push(script);
            } else if (type === MV_COPY_TRANSFORM) {
                const name = script.fields.parentNodeName;
                // One that names nothing has no object to follow, and stays.
                if (typeof name === "string" && name !== "") this.copies.push({ ...script, name });
            } else if (type === MV_LOOK_AT_AXIS) {
                this.turning.push(script);
            } else if (type === MV_DRAW_CAMERA_SELECT) {
                cameraSelected.push(script.node);
            } else if (type === MV_EFFECT_DRAW_CAMERA_SELECT) {
                this.effectCameras.push(script);
            } else if (type === MV_WATER_SURFACE) {
                const renderer = renderers.get(script.node);
                if (renderer) this.waters.push(renderer);
            } else if (type === MV_PLANAR_REFLECTION) {
                const within = (object: THREE.Object3D): boolean => {
                    for (let at: THREE.Object3D | null = object; at; at = at.parent) if (at === script.node) return true;
                    return false;
                };
                // Of the meshes of its node and below, the first part each; their renderers' first materials go before the transparent queue.
                const mirrored = model.renderers.filter(renderer => within(renderer.node) && present(renderer.node));
                for (const renderer of mirrored) if (renderer.materials[0]) renderer.materials[0].queue = MIRROR_QUEUE;
                const first = new Set(mirrored.map(renderer => renderer.meshes[0]));
                this.mirrors.push({ node: script.node, draws: model.draws.filter(draw => first.has(draw.mesh)) });
            }
        }
        this.turning.sort((a, b) => depth(a.node) - depth(b.node));
        this.attached = scripts.flatMap(script => (script ? [{ path: script.path, component: script.component }] : []));
        this.cameraSelected = cameraSelected;
    }

    /** Scales the nodes that stand for a performer to the performer's height: `height` gives it in metres for a position, NaN where none stands. */
    adjust(height: (formation: number) => number): void {
        for (const { component, node } of this.adjusters) {
            const metres = height(component.values[ADJUSTED_FORMATION]);
            if (metres === metres) node.scale.setScalar(metres);
        }
    }

    /** What the screens show at `time`, in seconds from the start of the video. */
    private show(time: number): void {
        const screens = this.screens;
        const watching = this.watching;
        watching.length = 0;
        if (!screens) return;
        for (const screen of this.monitors) {
            const values = screen.component.values, type = values[SCREEN_TYPE];
            // The game has the camera of the screens draw while a screen that shows it is in the scene, whether or not it is enabled.
            if (type === SCREEN_SUB_CAMERA && present(screen.node)) watching.push(screen.renderer);
            if (!screen.component.enabled || !present(screen.node)) continue;
            // With a camera of the screens, the material follows how that camera draws.
            if (screens.subCamera) screen.material.keyword(MV_MANY_CHARACTERS_KEYWORD, screens.subCamera.manyCharacters);
            const { tiles, tiling } = screen;
            // What the material reads in place of its texture, null for its own; and whether the picture fills the screen.
            let texture: MvTextureSource | null = null, whole = true;
            if (type === SCREEN_TILES) {
                const across = values[SCREEN_TILE_X], down = values[SCREEN_TILE_Y], fps = values[SCREEN_FPS];
                tiles[0] = across >= 2 ? 1 / across : 1;
                tiles[1] = down >= 2 ? 1 / down : 1;
                tiles[2] = across * down > 0 ? across * down : 1;
                tiles[3] = fps > 0 ? fps : 1;
            } else if (type === SCREEN_PICTURE) {
                texture = screens.picture;
            } else if (type === SCREEN_SUB_CAMERA) {
                // Without a camera of the screens the game has no texture for one, and the material reads Unity's white, laid out as it was.
                if (!screens.subCamera) texture = screens.white;
                else if (screens.subCamera.manyCharacters) texture = screens.clear;
                else texture = screens.subCamera.picture;
                whole = !!screens.subCamera && screens.subCamera.manyCharacters;
            } else {
                continue;
            }
            // A picture is kept from the first time it is asked for, which is not to happen while a frame is drawn.
            if (typeof texture === "function") texture();
            const overrides = screen.renderer.overrides ??= new MvMaterialOverrides();
            if (type !== SCREEN_TILES) tiles.fill(1);
            overrides.setTexture("_MainTex", texture);
            overrides.set("_SheetValue", tiles);
            if (type !== SCREEN_SUB_CAMERA || whole) {
                tiling.set([1, 1, 0, 0]);
                overrides.set("_MainTex_ST", tiling);
            } else if (screens.subCamera) {
                // What the camera of the screens draws is cut to the proportions of the game's screens, about its middle.
                const ratio = SCREEN_ASPECT / screens.subCamera.aspect;
                const across = Math.min(ratio, 1), down = Math.min(1 / ratio, 1);
                tiling.set([across, down, (1 - across) / 2, (1 - down) / 2]);
                overrides.set("_MainTex_ST", tiling);
            }
            if (mvFlag(values[SCREEN_GROUND_OVERRIDE])) {
                SCREEN_GROUND.forEach((field, i) => { screen.ground[i] = values[field]; });
                overrides.set("_BgTex_ST", screen.ground);
            }
            for (let i = 0; i < 4; i++) {
                screen.baseColor[i] = values[SCREEN_BASE_COLOR + i];
                screen.fadeColor[i] = values[SCREEN_FADE_COLOR + i];
            }
            overrides.set("_BaseColor", screen.baseColor);
            overrides.set("_Brightness", values[SCREEN_BRIGHTNESS]);
            overrides.set("_LocalTime", time);
            overrides.set("_Intensity", mvFlag(values[SCREEN_OVERRIDE_INTENSITY]) ? values[SCREEN_INTENSITY] : screen.intensity);
            overrides.set("_Fade", values[SCREEN_FADE]);
            overrides.set("_FadeColor", screen.fadeColor);
            overrides.set("_CharacterId", values[SCREEN_CHARACTER]);
        }
    }

    /**
     * What the scripts do after the animation of a frame, `time` seconds from the start of the
     * video. The world matrices of the scene must be current.
     */
    update(time = 0): void {
        this.show(time);
        for (const group of this.groups) {
            if (!group.component.enabled || !present(group.node)) continue;
            const values = group.component.values;
            const overrideColor = mvFlag(values[GROUP_OVERRIDE_COLOR]), overrideIntensity = mvFlag(values[GROUP_OVERRIDE_INTENSITY]);
            if (!overrideColor && !overrideIntensity) continue;
            for (const painter of group.painters) {
                if (overrideColor) for (let i = 0; i < 4; i++) painter.values[PAINT_COLOR + i] = values[GROUP_COLOR + i];
                if (overrideIntensity) painter.values[PAINT_INTENSITY] = values[GROUP_INTENSITY];
            }
        }
        for (const painter of this.painters) {
            if (!present(painter.node) || (painter.awake && !painter.component.enabled)) continue;
            painter.awake = true;
            const values = painter.component.values, intensity = values[PAINT_INTENSITY];
            const { renderer, color, up } = painter;
            for (let i = 0; i < 4; i++) color[i] = values[PAINT_COLOR + i] * intensity;
            // The way the node points upwards, in the scene.
            const m = painter.node.matrixWorld.elements;
            const length = Math.hypot(m[4], m[5], m[6]) || 1;
            up[0] = m[4] / length;
            up[1] = m[5] / length;
            up[2] = m[6] / length;
            const overrides = renderer.overrides ??= new MvMaterialOverrides();
            overrides.set(COLOR, color);
            overrides.set(Y_AXIS, up);
            if (!renderer.enabledAnimated) renderer.enabled = color[3] > CLEAR || !mvFlag(values[PAINT_AUTO_DISABLE]);
        }
        for (const bright of this.brightened) {
            if (!bright.component.enabled || !present(bright.node)) continue;
            const values = bright.component.values;
            for (let i = 0; i < 4; i++) bright.tiling[i] = values[BRIGHT_TILING + i];
            const overrides = bright.renderer.overrides ??= new MvMaterialOverrides();
            overrides.set("_Intensity", values[BRIGHT_INTENSITY]);
            overrides.set("_MainTex_ST", bright.tiling);
        }
    }

    /**
     * What follows the camera, once it stands for the frame: `eye` is where it is, `find` gives
     * the object of a name. The world matrices of the scene must be current, and are again after.
     */
    follow(eye: THREE.Vector3, find: (name: string) => THREE.Object3D | null): void {
        const { rotation, above, position } = this;
        for (const copy of this.copies) {
            if (!copy.component.enabled || !present(copy.node)) continue;
            const target = find(copy.name);
            const node = copy.node, parent = node.parent;
            if (!target || !parent) continue;
            // The place and the turn of the other, in the space of the node's parent; the node keeps its scale.
            node.position.copy(parent.worldToLocal(target.getWorldPosition(position)));
            node.quaternion.copy(parent.getWorldQuaternion(above).invert().multiply(target.getWorldQuaternion(rotation)));
            node.updateMatrixWorld(true);
        }
        const { forward, right, upward, basis, angles } = this;
        for (const turn of this.turning) {
            if (!turn.component.enabled || !present(turn.node)) continue;
            const node = turn.node, m = node.matrixWorld.elements;
            // In Unity's space, whose x is the scene's turned around: from the camera to the node.
            forward.set(-(m[12] - eye.x), m[13] - eye.y, m[14] - eye.z);
            if (forward.lengthSq() < 1e-12) continue;
            forward.normalize();
            right.set(0, 1, 0).cross(forward);
            // Straight above or below the camera there is no way to keep upright: the node stays as it is.
            if (right.lengthSq() < 1e-12) continue;
            right.normalize();
            upward.crossVectors(forward, right);
            rotation.setFromRotationMatrix(basis.makeBasis(right, upward, forward));
            // The turn above the node: those of the nodes above it, one after another.
            above.identity();
            for (let at = node.parent; at; at = at.parent) above.premultiply(at.quaternion);
            // The scene's turn (x, y, z, w) is Unity's (x, -y, -z, w), and undoing that one is (-x, y, z, w): the look as the node's parent sees it.
            above.set(-above.x, above.y, above.z, above.w);
            rotation.premultiply(above);
            unityEulerAngles(angles, rotation.x, rotation.y, rotation.z, rotation.w);
            // Of the angles, the one about the script's axis is kept.
            const axis = turn.component.values[TURN_AXIS];
            const half = (axis === 0 || axis === 1 || axis === 2 ? angles[axis] : 0) / DEGREES / 2;
            const sine = Math.sin(half);
            if (axis === 0) node.quaternion.set(sine, 0, 0, Math.cos(half));
            else if (axis === 1) node.quaternion.set(0, -sine, 0, Math.cos(half));
            else if (axis === 2) node.quaternion.set(0, 0, -sine, Math.cos(half));
            else continue;
            node.updateMatrixWorld(true);
        }
    }

    /** The object `CopyTransform` finds under `name` in this model: the first node of the name that is there. Null when it has none. */
    find(name: string): THREE.Object3D | null {
        let found: THREE.Object3D | null = null;
        this.model.root.traverseVisible(node => {
            if (!found && (node.userData as { name?: string }).name === name) found = node;
        });
        return found;
    }
}
