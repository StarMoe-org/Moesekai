/**
 * An object of the scene as the clips of a timeline address it, and the binding of a clip to it.
 *
 * A clip names what each run of its curves drives by hashes: the path of a node below the
 * animated object, and on that node the position, rotation or scale of its transform, a blend
 * shape of its mesh, whether the node is there or its mesh is drawn, a property of the materials
 * of its mesh, or a field of one of its components. A rig lists what an object of the scene has
 * of these; binding a clip registers a property of the rig's animator for each binding that
 * finds its target (`core/animator.ts`), and notes each that does not. A property of a material
 * that no shader of the mesh has is the exception: Unity takes the curve and nothing reads its
 * value, so it is left out without a note.
 *
 * The values of a clip are Unity's; the properties write them into the scene (`space.ts`).
 */
import type * as THREE from "three";
import { MV_BLEND_LINEAR, MV_BLEND_ROTATION, MV_BLEND_STEP, MvAnimator, MvBoundClip, type MvBindOptions } from "./core/animator.ts";
import {
    MV_TRANSFORM_EULER, MV_TRANSFORM_POSITION, MV_TRANSFORM_ROTATION, MV_TRANSFORM_SCALE, type MvClip, type MvClipBinding,
} from "./core/clipBinary.ts";
import { mvFlag, type MvComponent } from "./core/components.ts";
import { crc32 } from "./core/hash.ts";
import { MvMaterialOverrides, type MvMaterial } from "./material.ts";
import type { MvShader } from "./shaderProgram.ts";
import { setUnityRotation, setUnityVector } from "./space.ts";
import type { MvStats } from "./stats.ts";

const CLASS_GAME_OBJECT = 1;
const CLASS_TRANSFORM = 4;
const CLASS_MESH_RENDERER = 23;
const CLASS_RENDERER = 25;
const CLASS_SKINNED_MESH = 137;
const CLASS_PARTICLE_SYSTEM_RENDERER = 199;
const CLASS_TRAIL_RENDERER = 96;
const CLASS_SPRITE_RENDERER = 212;
/** The properties a clip names by the hash of their name: whether a node is there, and whether its mesh is drawn. */
const IS_ACTIVE = crc32("m_IsActive");
const ENABLED = crc32("m_Enabled");
/** `custom_type` of a binding to a blend shape, to a property of the materials of a mesh, and to whether a component is enabled. */
const CUSTOM_BLEND_SHAPE = 20;
const CUSTOM_MATERIAL = 22;
const CUSTOM_ENABLED = 24;
/**
 * A binding to a property of a material names it in the lower 28 bits of its attribute, by those
 * of the hash of the property's name. The bits above say what of the property the curve is: the
 * highest that it is a number, the next that it is a part of a colour and not of a vector, and
 * the lowest two which of the four parts.
 */
const MATERIAL_NAME = 0x0fffffff;
const MATERIAL_SCALAR = 0x8;
const MATERIAL_PART = 0x3;
const TILING = "_ST";
/** Unity's weight of a blend shape that is fully applied. */
const FULL_WEIGHT = 100;

/** The kinds of note a binding leaves: a curve nothing takes, and one of something the player knows and does not act on. */
export const MV_NOTE_CURVE = "curve";
export const MV_NOTE_IGNORED = "ignored";

/** One blend shape of a node: the primitives that have it, where it is among their targets, and the weight that applies it fully. */
interface Shape {
    targets: Array<{ influences: number[]; index: number; full: number }>;
}

/**
 * The mesh of a node as far as a clip animates it: whether it is drawn (Unity's
 * `Renderer.enabled`), and the properties of its materials, which a clip changes for the
 * renderer alone. One without `materials` has none a clip may animate.
 */
export interface MvRigRenderer {
    enabled: boolean;
    /** Set once a clip animates `enabled`. */
    enabledAnimated?: boolean;
    readonly materials?: readonly MvMaterial[];
    overrides?: MvMaterialOverrides | null;
}

/** The names a clip may name a property of each shader by: the properties themselves, and the scale and offset of each texture. */
const propertyNames = new WeakMap<MvShader, Map<number, string>>();

function propertyNamed(shader: MvShader, hash: number): string | undefined {
    let names = propertyNames.get(shader);
    if (!names) {
        propertyNames.set(shader, names = new Map());
        for (const [name, property] of shader.properties) {
            names.set(crc32(name) & MATERIAL_NAME, name);
            if (property.texture) names.set(crc32(name + TILING) & MATERIAL_NAME, name + TILING);
        }
    }
    return names.get(hash);
}

interface Node {
    id: number;
    object: THREE.Object3D;
    components: MvComponent[];
    shapes: Map<number, Shape> | null;
    renderer: MvRigRenderer | null;
}

const hex = (hash: number): string => `#${hash.toString(16).padStart(8, "0")}`;

/** An animated object: its nodes by path, and what a clip can drive on each. */
export class MvRig {
    /** The name the object is bound by: that of its tracks. */
    readonly name: string;
    readonly root: THREE.Object3D;
    readonly animator: MvAnimator;
    private readonly nodes = new Map<number, Node>();

    /** `root` is the animated object itself: the node at the empty path. */
    constructor(name: string, root: THREE.Object3D) {
        this.name = name;
        this.root = root;
        this.animator = new MvAnimator(name);
        this.node("", root);
    }

    /** Makes `object` the node at `path` below the animated object. The first node of a path stays. */
    node(path: string, object: THREE.Object3D): void {
        const hash = crc32(path);
        if (!this.nodes.has(hash)) this.nodes.set(hash, { id: this.nodes.size, object, components: [], shapes: null, renderer: null });
    }

    private at(path: string): Node {
        const node = this.nodes.get(crc32(path));
        if (!node) throw new Error(`mv_rig:${this.name} has no node ${path}`);
        return node;
    }

    /** Gives the node at `path` a component, and returns it. */
    attach(path: string, component: MvComponent): MvComponent {
        this.at(path).components.push(component);
        return component;
    }

    /** Says that the node at `path` draws a mesh: a clip may switch `renderer` on and off. */
    renderer(path: string, renderer: MvRigRenderer): void {
        this.at(path).renderer = renderer;
    }

    /** Gives the node at `path` the blend shapes of the primitives of its mesh. */
    shapes(path: string, meshes: readonly THREE.Mesh[]): void {
        const node = this.at(path);
        for (const mesh of meshes) {
            const influences = mesh.morphTargetInfluences;
            if (!mesh.morphTargetDictionary || !influences) continue;
            const full = (mesh.userData as { fullWeights?: number[] }).fullWeights ?? [];
            for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
                const hash = crc32(name);
                node.shapes ??= new Map();
                let shape = node.shapes.get(hash);
                if (!shape) node.shapes.set(hash, shape = { targets: [] });
                shape.targets.push({ influences, index, full: full[index] || FULL_WEIGHT });
            }
        }
    }

    /** The property a binding of a clip drives, registered with the animator; -1 for one that finds nothing, with a note where the game would have found something. */
    private resolve(binding: MvClipBinding, stats: MvStats): number {
        const node = this.nodes.get(binding.path);
        if (!node) {
            stats.note(MV_NOTE_CURVE, `${this.name}: no node ${hex(binding.path)}`);
            return -1;
        }
        const animator = this.animator;
        if (binding.classId === CLASS_TRANSFORM) {
            const object = node.object;
            if (binding.attribute === MV_TRANSFORM_POSITION) {
                const { x, y, z } = object.position;
                return animator.property(`${node.id}/position`, MV_BLEND_LINEAR, [-x, y, z], (values, offset) => {
                    setUnityVector(object.position, values[offset], values[offset + 1], values[offset + 2]);
                });
            }
            if (binding.attribute === MV_TRANSFORM_SCALE) {
                return animator.property(`${node.id}/scale`, MV_BLEND_LINEAR, object.scale.toArray(), (values, offset) => {
                    object.scale.set(values[offset], values[offset + 1], values[offset + 2]);
                });
            }
            if (binding.attribute !== MV_TRANSFORM_ROTATION && binding.attribute !== MV_TRANSFORM_EULER) {
                stats.note(MV_NOTE_CURVE, `${this.name}: no transform property ${binding.attribute}`);
                return -1;
            }
            // A rotation, whether the clip stores it as a quaternion or as Euler angles.
            const { x, y, z, w } = object.quaternion;
            return animator.property(`${node.id}/rotation`, MV_BLEND_ROTATION, [x, -y, -z, w], (values, offset) => {
                setUnityRotation(object.quaternion, values[offset], values[offset + 1], values[offset + 2], values[offset + 3]).normalize();
            });
        }
        if (binding.classId === CLASS_SKINNED_MESH && binding.customType === CUSTOM_BLEND_SHAPE) {
            const shape = node.shapes?.get(binding.attribute);
            if (!shape) {
                stats.note(MV_NOTE_CURVE, `${this.name}: no blend shape ${hex(binding.attribute)}`);
                return -1;
            }
            const targets = shape.targets;
            const first = targets[0];
            return animator.property(`${node.id}/shape/${binding.attribute}`, MV_BLEND_LINEAR, [first.influences[first.index] * first.full], (values, offset) => {
                for (const target of targets) target.influences[target.index] = values[offset] / target.full;
            });
        }
        if (binding.classId === CLASS_GAME_OBJECT && binding.attribute === IS_ACTIVE) {
            // A node that is not there takes what hangs from it along.
            const object = node.object;
            return animator.property(`${node.id}/active`, MV_BLEND_LINEAR, [object.visible ? 1 : 0], (values, offset) => {
                object.visible = mvFlag(values[offset]);
            });
        }
        const ofRenderer = binding.classId === CLASS_SKINNED_MESH || binding.classId === CLASS_MESH_RENDERER || binding.classId === CLASS_RENDERER
            || binding.classId === CLASS_PARTICLE_SYSTEM_RENDERER || binding.classId === CLASS_TRAIL_RENDERER || binding.classId === CLASS_SPRITE_RENDERER;
        if (ofRenderer && binding.customType === CUSTOM_MATERIAL) {
            const drawn = node.renderer;
            const hash = binding.attribute & MATERIAL_NAME, kind = binding.attribute >>> 28;
            let name: string | undefined;
            let material: MvMaterial | undefined;
            for (const candidate of drawn?.materials ?? []) {
                name = propertyNamed(candidate.shader, hash);
                if (name === undefined) continue;
                material = candidate;
                break;
            }
            if (!drawn) {
                stats.note(MV_NOTE_CURVE, `${this.name}: no mesh on node ${node.id}`);
                return -1;
            }
            // A property none of the shaders of the mesh has is one nothing reads, in the game as here: the curve is left out, and that is not worth a note.
            if (name === undefined || !material) return -1;
            const property = name;
            const overrides = drawn.overrides ??= new MvMaterialOverrides();
            const current = overrides.value(property) ?? material.value(property);
            if (kind & MATERIAL_SCALAR) {
                const initial = typeof current === "number" ? current : current?.[0] ?? 0;
                return animator.property(`${node.id}/material/${property}`, MV_BLEND_LINEAR, [initial], (values, offset) => {
                    overrides.animate(property, values[offset]);
                });
            }
            // A curve for each part of a colour or a vector; the parts no curve drives keep what the material has.
            const part = kind & MATERIAL_PART;
            const vector = overrides.vector(property, current);
            return animator.property(`${node.id}/material/${property}/${part}`, MV_BLEND_LINEAR, [vector[part]], (values, offset) => {
                vector[part] = values[offset];
            });
        }
        if (ofRenderer && binding.attribute === ENABLED) {
            const drawn = node.renderer;
            if (!drawn) {
                stats.note(MV_NOTE_CURVE, `${this.name}: no mesh on node ${node.id}`);
                return -1;
            }
            drawn.enabledAnimated = true;
            return animator.property(`${node.id}/drawn`, MV_BLEND_LINEAR, [drawn.enabled ? 1 : 0], (values, offset) => {
                drawn.enabled = mvFlag(values[offset]);
            });
        }
        const index = node.components.findIndex(component => component.type.classId === binding.classId && component.type.script === binding.script);
        if (index < 0) {
            const what = binding.script ? binding.script.slice(binding.script.lastIndexOf(".") + 1) : `a component of class ${binding.classId}`;
            stats.note(MV_NOTE_CURVE, `${this.name}: no ${what} on node ${node.id}`);
            return -1;
        }
        const component = node.components[index];
        const type = component.type;
        if (type.ignored) {
            stats.note(MV_NOTE_IGNORED, `${this.name}: ${type.name}`);
            return -1;
        }
        if (binding.customType === CUSTOM_ENABLED) {
            return animator.property(`${node.id}/${index}/enabled`, MV_BLEND_LINEAR, [component.enabled ? 1 : 0], (values, offset) => {
                component.enabled = mvFlag(values[offset]);
            });
        }
        const field = type.find(binding.attribute);
        if (field < 0) {
            const unused = type.unused(binding.attribute);
            if (unused) stats.note(MV_NOTE_IGNORED, `${this.name}: ${type.name}.${unused}`);
            else stats.note(MV_NOTE_CURVE, `${this.name}: ${type.name} has no field ${hex(binding.attribute)}`);
            return -1;
        }
        const values = component.values;
        return animator.property(`${node.id}/${index}/${field}`, type.stepped[field] ? MV_BLEND_STEP : MV_BLEND_LINEAR, [values[field]], (animated, offset) => {
            values[field] = animated[offset];
        });
    }

    /**
     * Binds one use of `clip` on a timeline to the object. `loop` is the looping of the timeline
     * clip (`MV_LOOP_*`). Call before the first frame, or between frames.
     */
    bind(clip: MvClip, loop: number, stats: MvStats, options: MvBindOptions = {}): MvBoundClip {
        return new MvBoundClip(clip, loop, binding => this.resolve(binding, stats), options);
    }
}

/** A model of the stage's kind as its rig needs it (`MvScenery`): its root, its nodes by their paths, and the nodes that draw. */
export interface MvRigModel {
    readonly root: THREE.Object3D;
    readonly paths: ReadonlyMap<string, THREE.Object3D>;
    readonly renderers: ReadonlyArray<MvRigRenderer & { readonly node: THREE.Object3D; readonly meshes: readonly THREE.Mesh[] }>;
}

/**
 * The rig of `model` under the name `name`: its root, every node by its path below the root, and
 * of each node that draws its renderer and the blend shapes of its meshes. The scripts of the
 * model are the caller's to attach.
 */
export function mvModelRig(name: string, model: MvRigModel): MvRig {
    const rig = new MvRig(name, model.root);
    const pathOf = new Map<THREE.Object3D, string>([[model.root, ""]]);
    for (const [path, node] of model.paths) {
        rig.node(path, node);
        pathOf.set(node, path);
    }
    for (const drawn of model.renderers) {
        const path = pathOf.get(drawn.node);
        if (path === undefined) continue;
        rig.shapes(path, drawn.meshes);
        rig.renderer(path, drawn);
    }
    return rig;
}
