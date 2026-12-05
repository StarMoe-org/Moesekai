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
 *
 * The first two run after the animation of a frame (`update`); the last two when the camera of
 * the frame stands (`follow`). All work in Unity's space where its handedness matters: the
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
import { mvFlag, type MvComponent } from "../core/components.ts";
import {
    MV_CHARACTER_ADJUSTER, MV_COPY_TRANSFORM, MV_DRAW_CAMERA_SELECT, MV_LOOK_AT_AXIS, MV_SHADER_PROPERTY, MV_SHADER_PROPERTY_GROUP, MV_STAGE_SCRIPTS,
} from "../core/scripts.ts";
import { MV_NOTE_SCENERY } from "../core/stagePlan.ts";
import type { MvDrawRenderer } from "../draw.ts";
import { MvMaterialOverrides } from "../material.ts";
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
const ADJUSTED_FORMATION = MV_CHARACTER_ADJUSTER.index("_formationId");
const COLOR_PARTS = ["r", "g", "b", "a"];
const VECTOR_PARTS = ["x", "y", "z", "w"];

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

/** Fills the values of a component from what an asset stores of it: a number, a truth value, or the parts of a colour or a vector. */
function fill(component: MvComponent, fields: Record<string, unknown>): void {
    const type = component.type, values = component.values;
    const set = (name: string, value: unknown): void => {
        const at = type.fields.indexOf(name);
        if (at >= 0 && (typeof value === "number" || typeof value === "boolean")) values[at] = Number(value);
    };
    for (const [name, value] of Object.entries(fields)) {
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            for (const parts of [COLOR_PARTS, VECTOR_PARTS]) for (const part of parts) set(`${name}.${part}`, (value as Record<string, unknown>)[part]);
        } else {
            set(name, value);
        }
    }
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
    private readonly model: MvScenery;
    private readonly stats: MvStats;
    private readonly painters: Painter[] = [];
    private readonly groups: Array<Script & { painters: MvComponent[] }> = [];
    private readonly adjusters: Script[] = [];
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

    constructor(model: MvScenery, stats: MvStats) {
        this.model = model;
        this.stats = stats;
        const renderers = new Map(model.renderers.map(renderer => [renderer.node, renderer]));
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
            fill(component, stored.fields);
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

    /** What the scripts do after the animation of a frame. The world matrices of the scene must be current. */
    update(): void {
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
