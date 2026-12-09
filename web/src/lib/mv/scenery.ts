/**
 * A stage or a decoration of a video in the scene: a model of the form `music-video-stage`
 * (sekai-exporter `docs/spec/music-video-stage.md`) with its materials as its file stores them.
 * The penlights and what a video hangs before its camera are models of the same kind
 * (`components/penlight.ts`, `components/cameraDecoration.ts`), and so are the prefabs of the
 * effects, which are the scenes of one file, each put together as often as a clip places it
 * (`effect.ts`, `readModelFile` and `MvScenery.build`).
 *
 * The game instantiates the prefab of each under a name (`core/stagePlan.ts`). Here the model is
 * a group of that name with the nodes of the prefab below it:
 *
 * - a node whose game object is not active is not visible, and takes what hangs from it along;
 *   a renderer that is not enabled does not draw, and its node stays where it is;
 * - a node that draws a mesh of the engine's own gets that mesh made here (`engineMesh.ts`);
 * - a video may give the model other textures: one of the same name as a texture of the model
 *   takes its place in four properties of the materials. The game goes over the renderers of
 *   the game objects that are active as the model is loaded, so a material only renderers
 *   that are not use keeps its textures. A texture nothing draws with is not read at all.
 *
 * A mesh is known to the renderer by the box it stays within (`core/sort.ts`): that of its
 * vertices where it hangs from a node, and where it follows a skeleton the box its file stores
 * for it, in the space of the root of that skeleton. A mesh that follows a skeleton without such
 * a box is one Unity measures anew each frame; it is drawn wherever the camera looks.
 *
 * The tangents of a mesh that follows a skeleton are those of its file: no pose turns them.
 */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Costume3dAssetDocument, Costume3dComponent, Costume3dFile } from "@/types/costume3d";
import { disposeGroup, imageMembers, loadModel } from "../costume3d/assembly.ts";
import { MV_CAMERA_DECORATION_NAME } from "./components/cameraDecoration.ts";
import { MV_PENLIGHT_NAME, MvPenlight } from "./components/penlight.ts";
import type { MvMusicItemEntry } from "./core/musicItem.ts";
import { mvSettle, mvUnreadReason } from "./core/settle.ts";
import { MV_NOTE_SCENERY, MV_RETEXTURED_PROPERTIES, type MvStageModel, type MvStagePlan } from "./core/stagePlan.ts";
import type { MvBox } from "./core/sort.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { MV_IDENTITY, MvPoser, boxOf, buffersOf, drawPlace, drawRenderer, type MvDraw, type MvDrawRenderer, type MvDrawable } from "./draw.ts";
import { engineMesh } from "./engineMesh.ts";
import type { MvGpuSkinning } from "./gl/skin.ts";
import type { MvTexture } from "./gl/texture.ts";
import { MvMaterial, type MvStoredMaterial, type MvTexturedJson } from "./material.ts";
import { MvDocumentError, type MvPublication } from "./publication.ts";
import type { MvRenderer } from "./renderer.ts";
import { mvMaterialShader, type MvOwnShaders } from "./shaderProgram.ts";
import { MvCpuSkin, sharesVertices } from "./skinCpu.ts";
import { toUnityVertices } from "./space.ts";

export interface MvSceneryOptions {
    /**
     * The textures the video gives the model: the `texture` asset of each by the name, in lower
     * case, of the texture it replaces. None leaves the model its own.
     */
    textures?: ReadonlyMap<string, string> | null;
    /**
     * Draws the meshes in Unity's space (`MvDraw.unitySpace`), for shaders that work out where a
     * vertex goes from the vertex itself: their positions and normals are turned back, and the
     * normals are those the file writes as an attribute of its own (`_NORMAL`) where it does, as
     * it does where they are not directions. Only for meshes that hang from a node.
     */
    unitySpace?: boolean;
    /**
     * For a scene that is a copy of one of the file: the object of the file each of its objects
     * is a copy of. The file says what it does of those.
     */
    original?: ReadonlyMap<THREE.Object3D, THREE.Object3D>;
    signal?: AbortSignal;
}

/** What the file says an object or a material of the model is: the node, the mesh and the primitive, the material (GLTFLoader's associations). */
type Association = { nodes?: number; meshes?: number; primitives?: number; materials?: number };

/** A model file as it is read once, for one model or several (`MvScenery.build`). */
export interface MvModelFile extends MvOwnShaders {
    readonly gltf: GLTF;
    readonly json: SceneryJson;
    /**
     * What the file says each object and material of its scenes is. GLTFLoader keeps this for the
     * last scene it reads alone; every node is known here by its number.
     */
    readonly associations: ReadonlyMap<unknown, Association>;
    /** The member of the asset that holds each image of the file; null for one it does not name. */
    readonly images: ReadonlyArray<Costume3dFile | null>;
    /** The materials of the file as they are dressed, by their numbers in it; those of models whose textures a video replaces are their own. */
    readonly materials: Map<number, Promise<MvMaterial | null>>;
}

/** Reads the model file of `asset`. */
export async function readModelFile(publication: MvPublication, asset: Costume3dAssetDocument): Promise<MvModelFile> {
    const file = publication.file(asset, "model");
    if (!file) throw new Error(`mv_scenery:${asset.name} has no model`);
    const gltf = await loadModel(file.url);
    const json = gltf.parser.json as SceneryJson;
    const associations = new Map<unknown, Association>(gltf.parser.associations as Map<unknown, Association>);
    // The loader made each node once, and has it still.
    const nodes: THREE.Object3D[] = await Promise.all((json.nodes ?? []).map((_, i) => gltf.parser.getDependency("node", i)));
    nodes.forEach((node, i) => associations.set(node, { ...associations.get(node), nodes: i }));
    return {
        gltf, json, associations, images: imageMembers(json.images ?? [], role => publication.file(asset, role)), materials: new Map(),
        asset: asset.name, ownShader: n => publication.ownShader(asset, n),
    };
}

/** The JSON of a model file, as far as it is read here. */
export interface SceneryJson extends MvTexturedJson {
    images?: Array<{ name?: string; uri?: string }>;
    materials?: Array<{ name?: string; extras?: { unity?: MvStoredMaterial } }>;
    nodes?: Array<{ skin?: number }>;
    skins?: Array<{ extras?: { rootBone?: number } }>;
}

/** What a node of a model file says of itself beside its transform (`extras`). */
interface NodeExtras {
    name?: string;
    active?: boolean;
    enabled?: boolean;
    animator?: boolean;
    sortingLayer?: number;
    sortingOrder?: number;
    bounds?: MvBox;
    engineMesh?: { file?: string; pathId?: string; materials?: Array<number | null> };
}

const extrasOf = (object: THREE.Object3D): NodeExtras => object.userData as NodeExtras;

/** One primitive of the model before its material is known: the mesh, the node that draws it, and its material in the file. */
interface Primitive {
    mesh: THREE.Mesh;
    owner: THREE.Object3D;
    material: number;
}

/** A stage or a decoration on the stage. */
export class MvScenery implements MvDrawable {
    /** The name the game gives the model: the tracks of the stage's timeline find it by it. */
    readonly name: string;
    /** The model in the scene. */
    readonly group: THREE.Group;
    /** The root of the prefab: the object a track of the model's name animates. */
    readonly root: THREE.Object3D;
    /** The nodes of the model by their path below its root, as a clip names them. */
    readonly paths: ReadonlyMap<string, THREE.Object3D>;
    /** The primitives of the model, in the order of its file. */
    readonly draws: readonly MvDraw[];
    /** The nodes that draw, in the order of the file. */
    readonly renderers: readonly MvDrawRenderer[];
    /** The scripts of the model its asset lists, each on the node at its path. */
    readonly components: readonly Costume3dComponent[];
    /** Whether the root has an animator: without one, a track bound to the model moves nothing. */
    readonly animated: boolean;
    private readonly skinning: MvGpuSkinning;
    private readonly poser = new MvPoser();
    private readonly materialOf: (index: number) => Promise<MvMaterial | null>;

    private constructor(
        name: string, group: THREE.Group, root: THREE.Object3D, paths: Map<string, THREE.Object3D>, draws: MvDraw[], renderers: MvDrawRenderer[],
        components: Costume3dComponent[], skinning: MvGpuSkinning, materialOf: (index: number) => Promise<MvMaterial | null>,
    ) {
        this.name = name;
        this.group = group;
        this.root = root;
        this.paths = paths;
        this.draws = draws;
        this.renderers = renderers;
        this.components = components;
        this.animated = extrasOf(root).animator === true;
        this.skinning = skinning;
        this.materialOf = materialOf;
    }

    /**
     * The material of the model file at `index`, as the model draws it: for what draws with the
     * materials of the file other than its meshes, as particle systems do. Null for one whose
     * shader the player has no document for.
     */
    material(index: number): Promise<MvMaterial | null> {
        return this.materialOf(index);
    }

    /** Whether anything of the model is drawn: it is in the scene. */
    get visible(): boolean {
        return this.group.visible;
    }

    /** Whether any of the model is drawn by the cameras `views`: what each mesh is drawn by is its renderer's to say. */
    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible;
    }

    /**
     * Reads the model of the `music-video-stage` asset `asset` and names it `name`. A material whose
     * shader the player has no document for is left out, with a note.
     */
    static async load(renderer: MvRenderer, publication: MvPublication, asset: Costume3dAssetDocument, name: string, options: MvSceneryOptions = {}): Promise<MvScenery> {
        const { signal } = options;
        const [file, components] = await Promise.all([readModelFile(publication, asset), publication.components(asset, { signal })]);
        signal?.throwIfAborted();
        return MvScenery.build(renderer, publication, file, file.gltf.scene, name, components, options);
    }

    /**
     * Puts together the model of one scene of a model file, `scene`, and names it `name`; the
     * model takes the object over. `components` are the scripts of the scene its asset lists. A
     * scene that is a copy of one of the file (`MvSceneryOptions.original`) shares its meshes
     * and its materials with that one.
     */
    static async build(
        renderer: MvRenderer, publication: MvPublication, file: MvModelFile, scene: THREE.Object3D, name: string, components: Costume3dComponent[],
        options: MvSceneryOptions = {},
    ): Promise<MvScenery> {
        const { signal } = options;
        const json = file.json;
        const known = file.associations;
        const original = options.original;
        const associations = { get: (object: THREE.Object3D | THREE.Material) => known.get(original?.get(object as THREE.Object3D) ?? object) };
        const images = file.images;

        const group = new THREE.Group();
        group.name = name;
        group.add(scene);
        const root = scene.children[0] ?? scene;
        // A game object that is not active is not there, with what hangs from it; whether a renderer draws is its own matter.
        scene.traverse(object => { if (extrasOf(object).active === false) object.visible = false; });

        const paths = new Map<string, THREE.Object3D>();
        const walk = (object: THREE.Object3D, prefix: string): void => {
            for (const child of object.children) {
                const childName = extrasOf(child).name;
                if (childName === undefined) {
                    walk(child, prefix);
                    continue;
                }
                const path = prefix ? `${prefix}/${childName}` : childName;
                if (!paths.has(path)) paths.set(path, child);
                walk(child, path);
            }
        };
        walk(root, "");

        // The primitives of the file, and those of the meshes of the engine that are made here.
        const primitives: Primitive[] = [];
        scene.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
            const material = associations.get(source)?.materials;
            // A mesh of several materials is a group of primitives under the node; one of a single material is the node.
            const owner = associations.get(mesh)?.nodes !== undefined ? mesh : mesh.parent ?? mesh;
            if (material !== undefined) primitives.push({ mesh, owner, material });
        });
        const engineNodes: THREE.Object3D[] = [];
        scene.traverse(object => { if (extrasOf(object).engineMesh) engineNodes.push(object); });
        for (const node of engineNodes) {
            const drawn = extrasOf(node).engineMesh!;
            const geometry = engineMesh(drawn.file ?? "", drawn.pathId ?? "");
            if (!geometry) {
                renderer.stats.note(MV_NOTE_SCENERY, `${name}: engine mesh ${drawn.pathId} of ${drawn.file}`);
                continue;
            }
            // The mesh has one part: the first material draws it, and each further one draws it again.
            for (const material of drawn.materials ?? []) {
                if (material === null) continue;
                const mesh = new THREE.Mesh(geometry);
                node.add(mesh);
                primitives.push({ mesh, owner: node, material });
            }
        }

        // The textures the video replaces: in the materials of the renderers that are active as the model is loaded.
        const active = (object: THREE.Object3D): boolean => {
            for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
            return true;
        };
        const retextured = new Set<number>();
        if (options.textures) for (const { owner, material } of primitives) if (active(owner)) retextured.add(material);
        const replacements = new Map<string, Promise<Costume3dFile | null>>();
        const replacement = (image: string | undefined): Promise<Costume3dFile | null> => {
            const asset = image === undefined ? undefined : options.textures?.get(image.toLowerCase());
            if (asset === undefined) return Promise.resolve(null);
            let found = replacements.get(asset);
            if (!found) {
                // A texture this player does not read leaves the model its own.
                replacements.set(asset, found = publication.image(asset).catch(error => {
                    if (!(error instanceof MvDocumentError)) throw error;
                    renderer.stats.note(MV_NOTE_SCENERY, `${name}: texture ${asset} ${error.reason}`);
                    return null;
                }));
            }
            return found;
        };
        // A file whose textures the video does not replace has its materials dressed once for all its models.
        const materials = options.textures ? new Map<number, Promise<MvMaterial | null>>() : file.materials;
        const materialOf = (index: number): Promise<MvMaterial | null> => {
            let pending = materials.get(index);
            if (!pending) materials.set(index, pending = dress(index));
            return pending;
        };
        const dress = async (index: number): Promise<MvMaterial | null> => {
            const entry = json.materials?.[index];
            const stored = entry?.extras?.unity ?? {};
            const slots = Object.entries(stored.textures ?? {}).filter(([, slot]) => slot.texture != null);
            const [shader, textures] = await Promise.all([
                mvMaterialShader(renderer.shaders, stored, file),
                Promise.all(slots.map(async ([property, slot]): Promise<MvTexture | null> => {
                    const texture = json.textures?.[slot.texture as number];
                    const image = texture?.source;
                    if (image === undefined) return null;
                    const replaced = retextured.has(index) && MV_RETEXTURED_PROPERTIES.includes(property) ? await replacement(json.images?.[image]?.name) : null;
                    const read = replaced ?? images[image];
                    return read ? renderer.textures.load(read, json.samplers?.[texture?.sampler ?? -1], signal) : null;
                })),
            ]);
            if (!shader) return null;
            const material = new MvMaterial(renderer, entry?.name ?? "", shader, stored, []);
            slots.forEach(([property], i) => material.setTexture(property, textures[i]));
            return material;
        };
        const dressed = await Promise.all(primitives.map(primitive => materialOf(primitive.material)));
        signal?.throwIfAborted();

        if (options.unitySpace) {
            // Primitives may share their vertices: each channel is turned once.
            const turned = new Set<unknown>();
            for (const { mesh, owner } of primitives) {
                // The meshes of the engine are shared among the models, and turned for this one alone.
                if (extrasOf(owner).engineMesh) mesh.geometry = mesh.geometry.clone();
                const geometry = mesh.geometry;
                // Three.js names an attribute of the application in lower case.
                const offsets = geometry.getAttribute("_normal");
                if (offsets) geometry.setAttribute("normal", offsets);
                for (const channel of [geometry.getAttribute("position"), geometry.getAttribute("normal")]) {
                    if (!channel || turned.has(channel)) continue;
                    turned.add(channel);
                    toUnityVertices(channel);
                }
            }
        }

        // The nodes of the file by their numbers in it, for the root a skeleton names.
        const nodes = new Map<number, THREE.Object3D>();
        scene.traverse(object => {
            const index = associations.get(object)?.nodes;
            if (index !== undefined && !nodes.has(index)) nodes.set(index, object);
        });
        const skeletonRoot = (owner: THREE.Object3D): THREE.Object3D | null => {
            const skin = json.nodes?.[associations.get(owner)?.nodes ?? -1]?.skin;
            const root = skin === undefined ? undefined : json.skins?.[skin]?.extras?.rootBone;
            return root === undefined ? null : nodes.get(root) ?? null;
        };

        const draws: MvDraw[] = [];
        const renderers = new Map<THREE.Object3D, MvDrawRenderer>();
        // The primitives of a mesh with several materials have the same vertices: they are posed once.
        const skins = new Map<MvDrawRenderer, MvCpuSkin[]>();
        try {
            primitives.forEach(({ mesh, owner }, i) => {
                let drawn = renderers.get(owner);
                if (!drawn) {
                    const extras = extrasOf(owner);
                    renderers.set(owner, drawn = drawRenderer(owner, (mesh as THREE.SkinnedMesh).isSkinnedMesh === true, extras.enabled !== false));
                    drawn.layer = extras.sortingLayer ?? 0;
                    drawn.order = extras.sortingOrder ?? 0;
                    if (drawn.skinned) {
                        drawn.bounds = extras.bounds ?? null;
                        drawn.frame = skeletonRoot(owner) ?? owner;
                    }
                }
                drawn.meshes.push(mesh);
                const material = dressed[i];
                if (!material) return;
                if (!drawn.materials.includes(material)) drawn.materials.push(material);
                let posed = skins.get(drawn);
                if (!posed) skins.set(drawn, posed = []);
                let skin = posed.find(known => sharesVertices(known.mesh, mesh));
                if (!skin) posed.push(skin = new MvCpuSkin(mesh));
                const onGpu = skin.skinned && renderer.skinning.active;
                const buffers = buffersOf(renderer.gl, mesh, skin, onGpu, true);
                draws.push({
                    mesh, renderer: drawn, material, skin, buffers, gpu: onGpu ? renderer.skinning.add(skin, buffers, group) : null,
                    objectToWorld: skin.skinned ? MV_IDENTITY : new Float32Array(16),
                    worldToObject: skin.skinned ? MV_IDENTITY : new Float32Array(16),
                    mirrored: false,
                    unitySpace: options.unitySpace && !skin.skinned,
                    place: drawPlace(),
                });
            });
            for (const drawn of renderers.values()) {
                if (drawn.skinned) continue;
                const box = boxOf(drawn.meshes);
                // The box of vertices in Unity's space, turned back into the scene's.
                drawn.bounds = box && options.unitySpace ? { center: [-box.center[0], box.center[1], box.center[2]], extent: box.extent } : box;
            }
        } catch (error) {
            renderer.skinning.remove(group);
            for (const draw of draws) draw.buffers.dispose();
            disposeGroup(group);
            throw error;
        }
        return new MvScenery(name, group, root, paths, draws, [...renderers.values()], components, renderer.skinning, materialOf);
    }

    /** Poses every primitive that one of the cameras `views` draws (`MvPoser.pose`). The world matrices of the scene must be current. */
    pose(views = MV_VIEW_MAIN): void {
        this.poser.pose(this.draws, this.skinning, this.group, views);
    }

    /** Releases the buffers of the model; its textures stay with the player. */
    dispose(): void {
        this.skinning.remove(this.group);
        for (const draw of this.draws) draw.buffers.dispose();
        this.group.removeFromParent();
        disposeGroup(this.group);
    }
}

/**
 * Puts up the models of a stage (`core/stagePlan.ts`), in their order. A model that is not
 * published, or that this player cannot read, is left out with a note, and the video is played
 * without it; anything else that keeps one from being read is an error, and nothing is put up.
 */
export async function loadStage(renderer: MvRenderer, publication: MvPublication, plan: MvStagePlan, signal?: AbortSignal): Promise<MvScenery[]> {
    const stats = renderer.stats;
    const find = async (model: MvStageModel): Promise<Costume3dAssetDocument | null> => {
        try {
            const asset = await publication.stageModel(model.asset) ?? (model.fallback === null ? null : await publication.stageModel(model.fallback));
            if (!asset) stats.note(MV_NOTE_SCENERY, `${model.name}: ${model.asset} missing`);
            return asset;
        } catch (error) {
            if (!(error instanceof MvDocumentError)) throw error;
            stats.note(MV_NOTE_SCENERY, `${model.name}: ${model.asset} ${error.reason}`);
            return null;
        }
    };
    // Of two textures of one name, that of the earlier directory replaces.
    const textures = new Map<string, string>();
    for (const found of await Promise.all(plan.textures.map(directory => publication.assets(directory)))) {
        for (const [name, asset] of found) if (!textures.has(name)) textures.set(name, asset);
    }
    const loaded = await Promise.allSettled(plan.models.map(async model => {
        const asset = await find(model);
        return asset && MvScenery.load(renderer, publication, asset, model.name, { textures: model.retextured ? textures : null, signal });
    }));
    const models = loaded.flatMap(result => (result.status === "fulfilled" && result.value ? [result.value] : []));
    const failed = loaded.find(result => result.status === "rejected");
    if (failed) {
        for (const model of models) model.dispose();
        throw (failed as PromiseRejectedResult).reason;
    }
    return models;
}

/**
 * Reads what a video hangs before its camera, the `music-video-camera-decoration` asset `asset`,
 * as a model of the stage's kind (`components/cameraDecoration.ts`). One that is not published,
 * or that this player cannot read, is left out with a note; anything else that keeps it from
 * being read is an error.
 */
export async function loadCameraDecoration(renderer: MvRenderer, publication: MvPublication, asset: string, signal?: AbortSignal): Promise<MvScenery | null> {
    const note = (reason: string): null => {
        renderer.stats.note(MV_NOTE_SCENERY, `${MV_CAMERA_DECORATION_NAME}: ${asset} ${reason}`);
        return null;
    };
    try {
        const document = await publication.cameraDecorationModel(asset);
        if (!document) return note("missing");
        return await MvScenery.load(renderer, publication, document, MV_CAMERA_DECORATION_NAME, { signal });
    } catch (error) {
        if (!(error instanceof MvDocumentError)) throw error;
        return note(error.reason);
    }
}

/**
 * Reads the penlights of the `music-video-penlight` asset `asset` (`components/penlight.ts`).
 * Penlights that are not published, or that this player cannot read, are left out with a note;
 * anything else that keeps them from being read is an error.
 */
export async function loadPenlight(renderer: MvRenderer, publication: MvPublication, asset: string, signal?: AbortSignal): Promise<MvPenlight | null> {
    const note = (reason: string): null => {
        renderer.stats.note(MV_NOTE_SCENERY, `${MV_PENLIGHT_NAME}: ${asset} ${reason}`);
        return null;
    };
    try {
        const document = await publication.penlightModel(asset);
        if (!document) return note("missing");
        return new MvPenlight(await MvScenery.load(renderer, publication, document, MV_PENLIGHT_NAME, { unitySpace: true, signal }));
    } catch (error) {
        if (!(error instanceof MvDocumentError)) throw error;
        return note(error.reason);
    }
}

/** The kind of note an item of a performer leaves that is not put up. */
export const MV_NOTE_MUSIC_ITEM = "music item";

/**
 * Reads the models of what the performers hold, one for each of `entries`, in their order: each
 * a model of the stage's kind, named after the item's tracks (`components/musicItem.ts` sets it
 * up). Two entries of one item read its asset once and have a model each. An item that is not
 * published, or that cannot be read for whatever reason, is left out with a note, and the video is
 * played without it; only a load that was given up on is an error, and nothing is kept then.
 */
export async function loadMusicItems(
    renderer: MvRenderer, publication: MvPublication, entries: readonly MvMusicItemEntry[], signal?: AbortSignal,
): Promise<Array<MvScenery | null>> {
    const assets = new Map<number, Promise<Costume3dAssetDocument | null>>();
    const { values, failure } = await mvSettle(entries.map(async (entry): Promise<MvScenery | null> => {
        let asset = assets.get(entry.id);
        if (!asset) assets.set(entry.id, asset = publication.musicItemModel(entry.id));
        try {
            const document = await asset;
            if (!document) {
                renderer.stats.note(MV_NOTE_MUSIC_ITEM, `${entry.tracks.name}: item ${entry.id} missing`);
                return null;
            }
            return await MvScenery.load(renderer, publication, document, entry.tracks.name, { signal });
        } catch (error) {
            renderer.stats.note(MV_NOTE_MUSIC_ITEM, `${entry.tracks.name}: item ${entry.id} ${mvUnreadReason(error, signal)}`);
            return null;
        }
    }));
    if (failure) {
        for (const model of values) model?.dispose();
        throw failure.error;
    }
    return values.map(model => model ?? null);
}
