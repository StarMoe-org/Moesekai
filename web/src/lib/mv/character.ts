/**
 * A character of a video: the models of its look put together (`costume3d/assembly.ts`), and its
 * materials dressed for drawing as the game dresses them.
 *
 * A material arrives with the values its file stores. On top of those the game sets, once:
 *
 * - the place of the character on the stage, by which the shaders pick its lights;
 * - the order it is drawn in and its use of the stencil buffer, by the kind of the material: each
 *   character owns one bit of the stencil, which its eyes, brows and lashes mark and its hair
 *   leaves standing, so that the stage after the opaque one can draw them again through the hair;
 * - the three colours of the character's skin, which belong to the character and not to the model;
 * - whether the hair is shaded around the head, which the video says and not the model;
 *
 * and every frame:
 *
 * - how the shadows are drawn and tinted, from the light all characters share;
 * - on the face, the way the head faces and how the light falls across it, for the shadow that is
 *   drawn from a map of the face instead of from its surface;
 * - on hair that is shaded around the head, where the middle of the head is.
 *
 * A primitive that follows the skeleton is posed in the space of the scene and drawn with the
 * identity as its object-to-world matrix; one that hangs from a node, like most of what is worn
 * on the head, is drawn with the matrix of that node (`skinCpu.ts`).
 */
import * as THREE from "three";
import type { Costume3dPartModel } from "@/types/costume3d";
import { assemble, disposeGroup, loadPart, type Part } from "../costume3d/assembly.ts";
import type { Costume3dPublication } from "../costume3d/publication.ts";
import { MV_NOTE_IGNORED } from "./binding.ts";
import { MV_STENCIL_KEEP, materialType, stencilSetup, type MvColor, type MvMaterialType } from "./core/material.ts";
import { MvMeshBuffers, type MvVertexChannel } from "./gl/mesh.ts";
import type { MvGpuSkin, MvGpuSkinning } from "./gl/skin.ts";
import type { MvUniformSource, MvValue } from "./gl/program.ts";
import type { MvSampler, MvTexture } from "./gl/texture.ts";
import { MvPhysics } from "./physics.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvShader } from "./shaderProgram.ts";
import { MvCpuSkin, readChannel, sharesVertices } from "./skinCpu.ts";
import { setUnityVector, unityYaw } from "./space.ts";

/** How the light all characters share has their shadows drawn (`SekaiCharacterDirectionalLight`). */
export interface MvCharacterShading {
    /** Whether the shadow on a face is kept within a range, and that range. */
    useFaceShadowLimiter: boolean;
    faceShadowLimitRange: number;
    shadowTexWeight: number;
    useShadowFade: boolean;
    /** 0 the shadow fades out, 1 it spreads. */
    fade: number;
    shadowWidth: number;
    /** Whether hue, saturation, value and contrast are adjusted, and by how much, each from 0 to 1. */
    useHsvControl: boolean;
    hue: number;
    saturation: number;
    value: number;
    contrast: number;
}

/** What the component is set to when a video starts. */
export const MV_CHARACTER_SHADING: Readonly<MvCharacterShading> = {
    useFaceShadowLimiter: true,
    faceShadowLimitRange: 0,
    shadowTexWeight: 1,
    useShadowFade: false,
    fade: 1,
    shadowWidth: 0,
    useHsvControl: false,
    hue: 0,
    saturation: 0.5,
    value: 0.5,
    contrast: 0.5,
};

/** The Unity side of a material of a model file (`extras.unity`). */
interface UnityMaterial {
    shader?: string;
    keywords?: { valid?: string[] };
    textures?: Record<string, { texture?: number | null; scale?: [number, number]; offset?: [number, number] }>;
    floats?: Record<string, number>;
    ints?: Record<string, number>;
    colors?: Record<string, number[]>;
}

/** The JSON of a model file, as far as its textures go. */
interface TexturedJson {
    textures?: Array<{ source?: number; sampler?: number }>;
    samplers?: MvSampler[];
}

const UNIT_TILING: readonly number[] = [1, 1, 0, 0];
const TILING = "_ST";

/**
 * One material of a character and everything a program reads through it: what the game set on
 * it, what its file stores, what its shader declares, and what is set for all shaders, in that
 * order. The matrices of the primitive that is drawn are not the material's (`MvDraw`).
 */
export class MvMaterial implements MvUniformSource {
    readonly name: string;
    readonly type: MvMaterialType;
    readonly shader: MvShader;
    /** Unity's render queue: the lower is drawn first. */
    queue = 2000;
    /** Counts the changes of the keywords, for whoever keeps what follows from them. */
    revision = 0;
    private readonly switched = new Set<string>();
    private readonly renderer: MvRenderer;
    private readonly values = new Map<string, MvValue>();
    private readonly textures = new Map<string, { texture: MvTexture | null; tiling: number[] }>();

    constructor(renderer: MvRenderer, name: string, shader: MvShader, stored: UnityMaterial, textures: Array<MvTexture | null>) {
        this.renderer = renderer;
        this.name = name;
        this.type = materialType(name);
        this.shader = shader;
        for (const keyword of stored.keywords?.valid ?? []) this.switched.add(keyword);
        for (const [property, color] of Object.entries(stored.colors ?? {})) this.values.set(property, color);
        for (const [property, value] of Object.entries(stored.ints ?? {})) this.values.set(property, value);
        for (const [property, value] of Object.entries(stored.floats ?? {})) this.values.set(property, value);
        for (const [property, slot] of Object.entries(stored.textures ?? {})) {
            this.textures.set(property, {
                texture: slot.texture == null ? null : textures[slot.texture] ?? null,
                tiling: [...(slot.scale ?? [1, 1]), ...(slot.offset ?? [0, 0])],
            });
        }
    }

    /** Sets a property, as a script of the game does. */
    set(property: string, value: MvValue): void {
        this.values.set(property, value);
    }

    /** The keywords that are switched on for the material. */
    get keywords(): ReadonlySet<string> {
        return this.switched;
    }

    /** Switches a keyword on or off. */
    keyword(name: string, on: boolean): void {
        if (this.switched.has(name) === on) return;
        if (on) this.switched.add(name);
        else this.switched.delete(name);
        this.revision++;
    }

    value(name: string): MvValue | undefined {
        const set = this.values.get(name);
        if (set !== undefined) return set;
        if (name.endsWith(TILING)) {
            // The scale and offset of a texture property.
            const property = name.slice(0, -TILING.length);
            const slot = this.textures.get(property);
            if (slot) return slot.tiling;
            if (this.shader.properties.get(property)?.texture) return UNIT_TILING;
        }
        return this.shader.properties.get(name)?.default ?? this.renderer.globals.value(name);
    }

    /** The value of a property a pass state names: a number. */
    number(name: string): number {
        const value = this.value(name);
        return typeof value === "number" ? value : value?.[0] ?? 0;
    }

    /** Moves a texture across its surface: Unity's `SetTextureOffset`. */
    offset(property: string, x: number, y: number): void {
        let slot = this.textures.get(property);
        if (!slot) this.textures.set(property, slot = { texture: null, tiling: [1, 1, 0, 0] });
        slot.tiling[2] = x;
        slot.tiling[3] = y;
    }

    texture(name: string, target: number): WebGLTexture | null {
        if (target !== this.renderer.gl.TEXTURE_2D) return null;
        const texture = this.textures.get(name)?.texture;
        if (texture) return texture.handle;
        // A material without the texture reads the one its shader names for the property, and grey where the shader has no such property.
        const property = this.shader.properties.get(name);
        if (!property) this.renderer.stats.note("sampler", name);
        return this.renderer.textures.named(property?.texture?.name ?? "");
    }
}

/** One primitive of a character and the material it is drawn with. */
export interface MvDraw {
    /** The primitive in the scene: it is drawn while its renderer is enabled, and it and the nodes above it are visible. */
    mesh: THREE.Mesh;
    /** The node whose mesh the primitive is of. */
    renderer: MvCharacterRenderer;
    material: MvMaterial;
    skin: MvCpuSkin;
    buffers: MvMeshBuffers;
    /** The mesh among those the GPU poses; null for one that hangs from a node, and where the GPU cannot pose it. */
    gpu: MvGpuSkin | null;
    /** From the space of the vertices to that of the scene, and back: 16 numbers each, a column after another. */
    objectToWorld: Float32Array;
    worldToObject: Float32Array;
}

/** A node of a character that draws a mesh: a renderer of Unity's. */
export interface MvCharacterRenderer {
    node: THREE.Object3D;
    /** The primitives of the mesh, one for each of its materials. */
    meshes: THREE.Mesh[];
    /** The materials the player draws, each once, in the order of the primitives. */
    materials: MvMaterial[];
    /** Whether the mesh follows the skeleton (Unity's `SkinnedMeshRenderer`); one that does not hangs from its node (`MeshRenderer`). */
    skinned: boolean;
    /** Unity's `Renderer.enabled`: whether the mesh is drawn. The node stays in the scene with what hangs from it. */
    enabled: boolean;
}

/** The matrices of every primitive that is posed in the space of the scene. */
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** The models of a character's look: its body, its face with its hair, and what it wears on its head. */
export interface MvCharacterParts {
    body: Costume3dPartModel;
    face: string | null;
    accessory: { model: Costume3dPartModel; attach: string | null } | null;
}

/** What the game knows of a character when it puts it on the stage. */
export interface MvCharacterSetup {
    /** The place of the character on the stage, from 0: its bit of the stencil, and its entry in the lights of characters, until a track gives it others (`MvCharacter.place`). */
    place: number;
    /** The character's height in metres; the models are one unit tall. */
    height: number;
    /** Whether the skeleton is lifted by the height of the shoes (`isHeelOffset` of the video's data). */
    heelOffset: boolean;
    /** The colours of the character's skin in light and in the two depths of shadow; null leaves the models' own. */
    skin: { base: MvColor; shadow1: MvColor; shadow2: MvColor } | null;
    /** Whether the hair is shaded around the head (`useHairShadow` of the video's data); null leaves the hair as its model has it. */
    hairShadow: boolean | null;
}

/** The nodes the game finds by name, wherever they are in a model. */
const HEIGHT_NODE = "Position";
const HEEL_NODE = "PositionOffset";
const HEAD_NODE = "Head";
/** The joint of the head by its path, as the game finds it for what is worn on it. */
const HEAD_PATH = "Position/PositionOffset/Hip/Waist/Spine/Chest/Neck/Head";
/** The nodes whose meshes the game treats apart: the face, and the hair. */
const FACE_RENDERER = "Face";
const HAIR_RENDERER = "Hair";

const FACE_SHADOW_LIMIT = "_FACE_SHADOW_RANGE_LIMIT";
/** The two keywords of hair that is shaded around the head: the game switches both on or both off. */
const HAIR_SHADOW = "_HAIR_SHADOW";
const LAMBERT = "_LAMBERT";
/**
 * The middle of the head from its joint, in the joint's own space and Unity's coordinates. The
 * game keeps it with the hair of each face (`SekaiCharacterHair`), where the published models do
 * not carry it; it is the same on every face looked at, the default face of each character among
 * them.
 */
const HEAD_CENTER: readonly [number, number, number] = [-0.07, 0, 0];

/** The name a model file gives a node; the loader keeps it apart from the name it makes unique. */
const fileName = (object: THREE.Object3D): string | undefined => (object.userData as { name?: string }).name;

/** A character on the stage. */
export class MvCharacter {
    /** The root of the character in the scene. */
    readonly group: THREE.Group;
    /** The nodes of the character by their path below its root, as a clip names them. */
    readonly paths: ReadonlyMap<string, THREE.Object3D>;
    /** The primitives of the character, in the order of its models. */
    readonly draws: readonly MvDraw[];
    /** The nodes that draw, in the order of the models. */
    readonly renderers: readonly MvCharacterRenderer[];
    readonly setup: MvCharacterSetup;
    /** The joint of the head. */
    readonly head: THREE.Object3D | null;
    /** How far the shoes lift the skeleton, in the units of the model; 0 for a character the video does not lift. */
    readonly heelOffset: number;
    /**
     * What hangs from the joint of the head without following the skeleton: what the character
     * wears on its head, as far as a track of a video shows and hides it.
     */
    readonly headWear: readonly MvCharacterRenderer[];
    /** What of the character follows its motion: the nodes that are held to others, and the hair and the clothes that swing. */
    readonly physics: MvPhysics;
    /** Whether the main camera draws the character: a video may keep one for the camera of the stage's screens alone. */
    onCamera = true;
    private lightPlace: number;
    private stencilPlace: number;
    private readonly heightNode: THREE.Object3D | null;
    private readonly heelNode: THREE.Object3D | null;
    private readonly materials: MvMaterial[];
    private readonly faceMaterials: readonly MvMaterial[];
    private readonly hairMaterials: readonly MvMaterial[];
    private readonly headForward = new THREE.Vector3();
    private readonly headUp = new THREE.Vector3();
    private readonly headCenter = new THREE.Vector3();
    private readonly inverse = new THREE.Matrix4();
    private readonly skinning: MvGpuSkinning;
    /** The vertices the CPU posed in this `pose`, and whether they changed. */
    private readonly posed = new Map<MvCpuSkin, boolean>();

    private constructor(
        group: THREE.Group, paths: Map<string, THREE.Object3D>, draws: MvDraw[], renderers: MvCharacterRenderer[],
        nodes: { head: THREE.Object3D | null; height: THREE.Object3D | null; heel: THREE.Object3D | null }, heelOffset: number, setup: MvCharacterSetup,
        physics: MvPhysics, skinning: MvGpuSkinning,
    ) {
        this.group = group;
        this.physics = physics;
        this.skinning = skinning;
        this.heelOffset = heelOffset;
        this.paths = paths;
        this.draws = draws;
        this.renderers = renderers;
        this.materials = [...new Set(draws.map(draw => draw.material))];
        this.faceMaterials = this.rendererOf(FACE_RENDERER)?.materials ?? [];
        this.hairMaterials = this.rendererOf(HAIR_RENDERER)?.materials ?? [];
        this.head = nodes.head;
        this.heightNode = nodes.height;
        this.heelNode = nodes.heel;
        this.setup = setup;
        this.lightPlace = this.stencilPlace = setup.place;
        const worn = paths.get(HEAD_PATH);
        this.headWear = worn ? renderers.filter(renderer => !renderer.skinned && isBelow(renderer.node, worn)) : [];
        // The game sets the hair of a character up once, by what the video says of it.
        if (setup.hairShadow !== null) {
            for (const material of this.hairMaterials) {
                material.keyword(HAIR_SHADOW, setup.hairShadow);
                material.keyword(LAMBERT, setup.hairShadow);
            }
        }
    }

    /** The first node of the name a model file gives it that draws, as the game finds the face and the hair of a character. */
    rendererOf(name: string): MvCharacterRenderer | null {
        return this.renderers.find(renderer => fileName(renderer.node) === name) ?? null;
    }

    /**
     * The node the game keeps under the name `name` as the character's face, body, hair or
     * accessory: the last of the name as the game goes over a character, the meshes that hang
     * from the skeleton before those that follow it.
     */
    part(name: string): MvCharacterRenderer | null {
        let hung: MvCharacterRenderer | null = null, following: MvCharacterRenderer | null = null;
        for (const renderer of this.renderers) {
            if (fileName(renderer.node) !== name) continue;
            if (renderer.skinned) following = renderer;
            else hung = renderer;
        }
        return following ?? hung;
    }

    /**
     * Shows or hides every mesh of the character, as the game does with a performer that waits
     * out of sight: the character itself stays in the scene, and is animated like any other.
     */
    show(visible: boolean): void {
        for (const renderer of this.renderers) renderer.enabled = visible;
    }

    /** Whether anything of the character is drawn: it is in the scene (`group.visible`), the camera draws it, and a mesh of it is shown. */
    get visible(): boolean {
        return this.group.visible && this.onCamera && this.renderers.some(renderer => renderer.enabled);
    }

    /**
     * Gives the character the lights of the place `lights` and the bit of the stencil of the
     * place `stencil`, as a track does that puts it in the place of another performer.
     */
    place(lights: number, stencil: number): void {
        if (lights === this.lightPlace && stencil === this.stencilPlace) return;
        this.lightPlace = lights;
        this.stencilPlace = stencil;
        for (const material of this.materials) place(material, lights, stencil);
    }

    /** Puts the character at a point of the stage, in Unity's coordinates. */
    stand(x: number, y: number, z: number): void {
        setUnityVector(this.group.position, x, y, z);
    }

    /** Lifts the skeleton by the height of the shoes, or takes the lift away. A character the video does not lift stays as it is. */
    lift(lifted: boolean): void {
        if (this.heelNode) this.heelNode.position.y = lifted ? this.heelOffset : 0;
    }

    /**
     * Scales the skeleton to `ratio` times the height of the character; 1 is the character's own.
     * What swings is as much longer, and starts from rest.
     */
    stretch(ratio: number): void {
        this.heightNode?.scale.setScalar(this.setup.height * ratio);
        this.physics.stretch(ratio);
    }

    /**
     * Reads the models of a look and puts the character together. A material whose shader the
     * player has no document for is left out, with a note.
     */
    static async load(renderer: MvRenderer, publication: Costume3dPublication, parts: MvCharacterParts, setup: MvCharacterSetup, signal?: AbortSignal): Promise<MvCharacter> {
        const [bodyPart, facePart, accessoryPart] = await Promise.all([
            loadPart(publication, parts.body.asset),
            parts.face ? loadPart(publication, parts.face) : null,
            parts.accessory ? loadPart(publication, parts.accessory.model.asset) : null,
        ]);
        signal?.throwIfAborted();
        const loaded = [bodyPart, facePart, accessoryPart].filter((part): part is Part => part !== null);

        // What each mesh is drawn with is settled part by part, before the parts become one tree.
        const meshes: Array<{ mesh: THREE.Mesh; material: Promise<MvMaterial | null>; owner: THREE.Object3D }> = [];
        for (const part of loaded) {
            const json = part.model.parser.json as TexturedJson;
            const associations = part.model.parser.associations;
            const textures = (json.textures ?? []).map(texture => {
                const file = texture.source === undefined ? null : part.images[texture.source];
                return file ? renderer.textures.load(file, json.samplers?.[texture.sampler ?? -1], signal) : Promise.resolve(null);
            });
            const ofFile = new Map<number | THREE.Material, Promise<MvMaterial | null>>();
            part.model.scene.traverse(object => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh) return;
                const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
                // The loader may hand out copies of one material of the file; they are one material here.
                const key = associations.get(source)?.materials ?? source;
                let material = ofFile.get(key);
                if (!material) {
                    const stored = ((source.userData as { unity?: UnityMaterial }).unity ?? {}) as UnityMaterial;
                    material = Promise.all([renderer.shaders.load(stored.shader ?? ""), Promise.all(textures)])
                        .then(([shader, read]) => (shader ? new MvMaterial(renderer, source.name, shader, stored, read) : null));
                    ofFile.set(key, material);
                }
                // A mesh of several materials is a group of primitives under the node; one of a single material is the node.
                const node = associations.get(mesh)?.nodes !== undefined ? mesh : mesh.parent;
                meshes.push({ mesh, material, owner: node ?? mesh });
            });
        }
        const materials = await Promise.all(meshes.map(entry => entry.material));
        signal?.throwIfAborted();

        // The game lifts the skeleton by the height of the shoes only where the video asks for it.
        const heel = bodyPart.model.scene.getObjectByName(HEEL_NODE);
        const flat = heel?.position.clone();
        const { group, bodyRoot, physicsSources } = assemble(bodyPart, facePart, accessoryPart, null, parts.accessory?.attach);
        if (heel && flat && !setup.heelOffset) heel.position.copy(flat);

        // The parts are one object to the game: a path of a clip starts at the root of any of them.
        const paths = new Map<string, THREE.Object3D>();
        const walk = (object: THREE.Object3D, prefix: string): void => {
            for (const child of object.children) {
                const name = fileName(child);
                if (name === undefined) {
                    walk(child, prefix);
                    continue;
                }
                const path = prefix ? `${prefix}/${name}` : name;
                if (!paths.has(path)) paths.set(path, child);
                walk(child, path);
            }
        };
        walk(bodyRoot, "");
        if (facePart) walk(facePart.model.scene.getObjectByName("face") ?? facePart.model.scene, "");
        const named = (name: string): THREE.Object3D | null => {
            let found: THREE.Object3D | null = null;
            group.traverse(object => { if (!found && fileName(object) === name) found = object; });
            return found;
        };
        const height = named(HEIGHT_NODE);
        height?.scale.setScalar(setup.height);
        // What swings is measured on the character as it stands on the stage: at its height, and at rest.
        group.updateMatrixWorld(true);
        const physics = MvPhysics.build(physicsSources, detail => renderer.stats.note(MV_NOTE_IGNORED, `physics: ${detail}`));

        const draws: MvDraw[] = [];
        const renderers = new Map<THREE.Object3D, MvCharacterRenderer>();
        const dressed = new Set<MvMaterial>();
        // The primitives of a mesh with several materials have the same vertices: they are posed once.
        const skins = new Map<MvCharacterRenderer, MvCpuSkin[]>();
        try {
            meshes.forEach(({ mesh, owner }, i) => {
                let drawn = renderers.get(owner);
                if (!drawn) renderers.set(owner, drawn = { node: owner, meshes: [], materials: [], skinned: (mesh as THREE.SkinnedMesh).isSkinnedMesh === true, enabled: true });
                drawn.meshes.push(mesh);
                const material = materials[i];
                if (!material) return;
                if (!dressed.has(material)) {
                    dressed.add(material);
                    dress(material, setup);
                }
                if (!drawn.materials.includes(material)) drawn.materials.push(material);
                let posed = skins.get(drawn);
                if (!posed) skins.set(drawn, posed = []);
                let skin = posed.find(known => sharesVertices(known.mesh, mesh));
                if (!skin) posed.push(skin = new MvCpuSkin(mesh));
                const onGpu = skin.skinned && renderer.skinning.active;
                const buffers = buffersOf(renderer.gl, mesh, skin, onGpu);
                draws.push({
                    mesh, renderer: drawn, material, skin, buffers, gpu: onGpu ? renderer.skinning.add(skin, buffers, group) : null,
                    objectToWorld: skin.skinned ? IDENTITY : new Float32Array(16),
                    worldToObject: skin.skinned ? IDENTITY : new Float32Array(16),
                });
            });
        } catch (error) {
            renderer.skinning.remove(group);
            for (const draw of draws) draw.buffers.dispose();
            disposeGroup(group);
            throw error;
        }
        const lifted = heel && setup.heelOffset ? heel : null;
        return new MvCharacter(group, paths, draws, [...renderers.values()], { head: named(HEAD_NODE), height, heel: lifted }, lifted ? lifted.position.y : 0, setup, physics, renderer.skinning);
    }

    /**
     * What the game sets on the materials every frame, from the light all characters share:
     * `forward` is the way it shines. The world matrices of the scene must be current.
     */
    update(forward: THREE.Vector3, shading: MvCharacterShading): void {
        const hue = shading.hue * 2 * Math.PI;
        for (const material of this.materials) {
            material.set("_ShadowTexWeight", shading.shadowTexWeight);
            if (shading.useShadowFade) material.set("_FadeMode", shading.fade);
            material.set("_ShadowWidth", shading.useShadowFade ? shading.shadowWidth : 0);
            material.set("_HueSinAngle", shading.useHsvControl ? Math.sin(hue) : 0);
            material.set("_HueCosAngle", shading.useHsvControl ? Math.cos(hue) : 1);
            material.set("_Saturation", shading.useHsvControl ? shading.saturation : 0.5);
            material.set("_Value", shading.useHsvControl ? shading.value : 0.5);
            material.set("_Contrast", shading.useHsvControl ? shading.contrast : 0.5);
        }
        if (!this.head) return;
        const world = this.head.matrixWorld;
        if (this.setup.hairShadow) {
            const center = setUnityVector(this.headCenter, HEAD_CENTER[0], HEAD_CENTER[1], HEAD_CENTER[2]).applyMatrix4(world);
            for (const material of this.hairMaterials) material.set("_HeadPosition", [center.x, center.y, center.z, 0]);
        }
        if (this.faceMaterials.length === 0) return;
        const headForward = this.headForward.setFromMatrixColumn(world, 2).normalize();
        const headUp = this.headUp.setFromMatrixColumn(world, 1).normalize();
        // Seen from above: how far the light comes from the top of the head, and how far around the head it stands.
        const upLength = Math.hypot(headUp.x, headUp.z), lightLength = Math.hypot(forward.x, forward.z);
        const upX = upLength > 1e-5 ? -headUp.x / upLength : 0, upZ = upLength > 1e-5 ? -headUp.z / upLength : 0;
        const lightX = lightLength > 1e-5 ? forward.x / lightLength : 0, lightZ = lightLength > 1e-5 ? forward.z / lightLength : 0;
        const across = upX * lightX + upZ * lightZ;
        const around = Math.abs(Math.abs(unityYaw(forward) - unityYaw(headForward)) - 180) / -180 + 1;
        for (const material of this.faceMaterials) {
            material.set("_FaceFront", [headForward.x, headForward.y, headForward.z, 0]);
            material.keyword(FACE_SHADOW_LIMIT, shading.useFaceShadowLimiter);
            material.set("_RangeLimit", shading.faceShadowLimitRange);
            material.set("_HeadDotDirectionalLightValues", [across, around, 0, 0]);
        }
    }

    /**
     * Poses every primitive that is shown: its vertices, or the matrix it is drawn with. The world
     * matrices of the scene must be current. The meshes that follow a skeleton are posed on the
     * GPU where that is possible, all of the character together, when the renderer next draws
     * (`gl/skin.ts`); on the CPU otherwise, and then one that is not shown is not posed at all.
     */
    pose(): void {
        let onGpu = false;
        const posed = this.posed;
        posed.clear();
        for (const draw of this.draws) {
            if (draw.gpu) {
                onGpu = true;
                continue;
            }
            if (!drawn(draw)) continue;
            // Primitives that share their vertices are posed once, and each keeps the result in its own buffers.
            let changed = posed.get(draw.skin);
            if (changed === undefined) posed.set(draw.skin, changed = draw.skin.update());
            if (changed) {
                draw.buffers.update("in_POSITION0", draw.skin.position);
                draw.buffers.update("in_NORMAL0", draw.skin.normal);
            }
            if (!draw.skin.skinned) {
                draw.objectToWorld.set(draw.mesh.matrixWorld.elements);
                draw.worldToObject.set(this.inverse.copy(draw.mesh.matrixWorld).invert().elements);
            }
        }
        if (onGpu) this.skinning.pose(this.group);
    }

    /** Releases the buffers of the character; its textures stay with the player. */
    dispose(): void {
        this.skinning.remove(this.group);
        for (const draw of this.draws) draw.buffers.dispose();
        this.group.removeFromParent();
        disposeGroup(this.group);
    }
}

/** Whether a primitive is drawn: its renderer is enabled, and it and every node above it is visible. */
export function drawn(draw: MvDraw): boolean {
    if (!draw.renderer.enabled) return false;
    for (let node: THREE.Object3D | null = draw.mesh; node; node = node.parent) if (!node.visible) return false;
    return true;
}

/** Whether `node` is `above` or hangs below it. */
function isBelow(node: THREE.Object3D, above: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (at === above) return true;
    return false;
}

/** What the game sets on a material once, when it puts the character on the stage. */
function dress(material: MvMaterial, setup: MvCharacterSetup): void {
    place(material, setup.place, setup.place);
    if (setup.skin) {
        material.set("_DefaultSkinColor", setup.skin.base);
        material.set("_Shadow1SkinColor", setup.skin.shadow1);
        material.set("_Shadow2SkinColor", setup.skin.shadow2);
    }
}

/** What follows from the place of a character on the stage: the lights its materials take, the order they are drawn in and their use of the stencil. */
function place(material: MvMaterial, lights: number, stencil: number): void {
    const { queue, base, overlay } = stencilSetup(material.type, stencil);
    material.queue = queue;
    material.set("_CharacterId", lights);
    material.set("_Stencil", base.reference);
    material.set("_ReadMask", base.readMask);
    material.set("_WriteMask", base.writeMask);
    material.set("_StencilComp", base.comparison);
    material.set("_StencilOp", base.pass);
    material.set("_StencilFail", MV_STENCIL_KEEP);
    material.set("_StencilZFail", MV_STENCIL_KEEP);
    material.set("_EyelashStencil", overlay.reference);
    material.set("_EyelashReadMask", overlay.readMask);
    material.set("_EyelashWriteMask", overlay.writeMask);
    material.set("_EyelashStencilComp", overlay.comparison);
    material.set("_EyelashStencilOp", overlay.pass);
    material.set("_EyelashStencilFail", MV_STENCIL_KEEP);
    material.set("_EyelashStencilZFail", MV_STENCIL_KEEP);
}

/**
 * The buffers of a primitive. Texture coordinates go back to Unity's, whose v grows upwards.
 * A mesh posed on the GPU keeps no vertices of its own: it reads them where they are posed.
 */
function buffersOf(gl: WebGL2RenderingContext, mesh: THREE.Mesh, skin: MvCpuSkin, onGpu: boolean): MvMeshBuffers {
    const geometry = mesh.geometry;
    const count = geometry.attributes.position.count;
    const channels: MvVertexChannel[] = [
        { name: "in_POSITION0", data: onGpu ? undefined : skin.position, size: 3, changes: skin.moves },
        { name: "in_NORMAL0", data: onGpu ? undefined : skin.normal, size: 3, changes: skin.moves },
    ];
    if (geometry.attributes.color) channels.push({ name: "in_COLOR0", data: readChannel(geometry.attributes.color, count, 4, [1, 1, 1, 1]), size: 4 });
    for (const [attribute, name] of [["uv", "in_TEXCOORD0"], ["uv1", "in_TEXCOORD1"], ["uv2", "in_TEXCOORD2"]]) {
        if (!geometry.attributes[attribute]) continue;
        const data = readChannel(geometry.attributes[attribute], count, 2, [0, 0]);
        for (let i = 0; i < count; i++) data[i * 2 + 1] = 1 - data[i * 2 + 1];
        channels.push({ name, data, size: 2 });
    }
    const index = geometry.index?.array;
    if (!index) throw new Error("mv_character:mesh without indices");
    return new MvMeshBuffers(gl, channels, index instanceof Uint32Array || index instanceof Uint16Array ? index : Uint16Array.from(index));
}
