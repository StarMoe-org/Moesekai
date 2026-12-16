/**
 * Putting a character together from the `costume-model` assets of a look, for the 3D costume
 * stage and the music video player.
 *
 * - the body's skeleton leads: the face's bones are swapped for the body's bones of the same
 *   name, and the face's own nodes (hair bones, attach points) move under the body bone their
 *   parent names;
 * - another character's hair (cross-role) is that character's face without its face, attached
 *   like the face, whose own hair is taken off;
 * - the accessory hangs from its attach point (`Head/aNN`);
 * - the body's `OffsetValue` holds the shoe height, by which the game lifts the skeleton through
 *   `PositionOffset`;
 * - a node the model marks inactive, or whose renderer it marks disabled, is not shown.
 *
 * Materials are the caller's: a part arrives with the materials of its file, and the images the
 * file names are left to the caller as members of the asset.
 */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Costume3dAssetDocument, Costume3dComponent, Costume3dFile } from "@/types/costume3d";
import type { Costume3dPublication } from "./publication";
import { pinned, resolverFor, type PhysicsSource } from "./physics";
import { fetchUnlessStalled } from "./request";

/** A 1×1 transparent PNG, standing in for the images a GLB names. */
const BLANK_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/** For each image of a `costume-model`'s GLB (`texture/<n>.<extension>`), the asset's member `texture/<n>` as `member` gives it. */
export function imageMembers(images: Array<{ uri?: string }>, member: (role: string) => Costume3dFile | null): Array<Costume3dFile | null> {
    return images.map(image => {
        const n = /^texture\/(\d+)\.\w+$/.exec(image.uri ?? "")?.[1];
        return n == null ? null : member(`texture/${n}`);
    });
}

/** Face onto body (see the module comment); returns how many face nodes moved. */
export function attachFace(body: THREE.Object3D, face: THREE.Object3D): number {
    const bodyNodes = new Map<string, THREE.Object3D>();
    body.traverse(object => { if (object !== body && !bodyNodes.has(object.name)) bodyNodes.set(object.name, object); });
    face.traverse(object => {
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const bones = mesh.skeleton.bones.map(bone => (bodyNodes.get(bone.name) as THREE.Bone | undefined) ?? bone);
        mesh.bind(new THREE.Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix);
    });
    const moves: Array<[THREE.Object3D, THREE.Object3D]> = [];
    face.traverse(object => {
        if (object === face || bodyNodes.has(object.name) || !object.parent || object.parent === face || (object as THREE.Mesh).isMesh) return;
        const target = bodyNodes.get(object.parent.name);
        if (target) moves.push([object, target]);
    });
    for (const [node, target] of moves) target.add(node);
    return moves.length;
}

/** The nodes of a face that are its hair (`Acc`: what the hairstyle wears); the rest is the face. */
export const HAIR_NODES = new Set(["Hair", "Acc"]);

/** Takes the meshes off `model` that `drop` names, before outlines are added. */
export function removeMeshes(model: THREE.Object3D, drop: (name: string) => boolean): void {
    const meshes: THREE.Mesh[] = [];
    model.traverse(object => { if ((object as THREE.Mesh).isMesh && drop(object.name)) meshes.push(object as THREE.Mesh); });
    for (const mesh of meshes) {
        mesh.removeFromParent();
        disposeGroup(mesh);
    }
}

/** Releases the geometries and materials of the meshes below `group`. */
export function disposeGroup(group: THREE.Object3D): void {
    group.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.userData.isOutline) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
    });
}

/** Hides the nodes and renderers that the model marks inactive or disabled. */
export function applyState(root: THREE.Object3D): void {
    root.traverse(object => {
        const extras = object.userData as { active?: boolean; enabled?: boolean };
        if (extras.active === false || extras.enabled === false) object.visible = false;
    });
}

/** The JSON chunk of a model file, as far as it is read here. */
export interface ModelJson {
    images?: Array<{ uri?: string }>;
}

/** A `costume-model` asset of a look: its GLB, its component document and its images. */
export interface Part {
    asset: Costume3dAssetDocument;
    model: GLTF;
    json: ModelJson;
    components: Costume3dComponent[];
    /** For each image of the GLB, the member that holds it. */
    images: Array<Costume3dFile | null>;
}

/** Raw GLB bytes kept in memory (LRU) so switching hair/dye/colour never re-downloads unchanged models. */
const MODEL_BYTES_CACHE_LIMIT = 12;
const modelBytesCache = new Map<string, Promise<ArrayBuffer>>();

function fetchModelBytes(url: string, cacheKey?: string): Promise<ArrayBuffer> {
    const key = cacheKey || url;
    let pending = modelBytesCache.get(key);
    if (pending) {
        modelBytesCache.delete(key);
        modelBytesCache.set(key, pending);
        return pending;
    }
    pending = fetchUnlessStalled(url).then(response => {
        if (!response.ok) throw new Error(`${response.status} ${url}`);
        return response.arrayBuffer();
    });
    pending.catch(() => {
        if (modelBytesCache.get(key) === pending) modelBytesCache.delete(key);
    });
    modelBytesCache.set(key, pending);
    while (modelBytesCache.size > MODEL_BYTES_CACHE_LIMIT) {
        const oldest = modelBytesCache.keys().next().value;
        if (!oldest || oldest === key) break;
        modelBytesCache.delete(oldest);
    }
    return pending;
}

/**
 * The model file at `url`. Its images are files of their own, which the caller reads as it
 * needs them; the loader gets a blank image for each of them. The file is read here, not by the
 * loader, so that a request that stalls is given up (`fetchUnlessStalled`), and raw bytes are
 * kept in an LRU cache (keyed by `sha256` when given) so GLTFLoader parses fresh scenes locally.
 */
export async function loadModel(url: string, sha256?: string): Promise<GLTF> {
    const bytes = await fetchModelBytes(url, sha256);
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(requested => (requested === url ? url : BLANK_IMAGE));
    return new GLTFLoader(manager).parseAsync(bytes, THREE.LoaderUtils.extractUrlBase(url));
}

/** The GLB of a `costume-model` asset, whose images are the asset's `texture/<n>` members. */
export async function loadPart(publication: Costume3dPublication, name: string): Promise<Part> {
    const asset = await publication.asset(name);
    const modelFile = publication.member(asset, "model");
    const [model, componentsDoc] = await Promise.all([
        loadModel(modelFile.url, modelFile.sha256),
        publication.components(asset),
    ]);
    applyState(model.scene);
    const json = model.parser.json as ModelJson;
    return {
        asset,
        model,
        json,
        components: componentsDoc.components,
        images: imageMembers(json.images ?? [], role => publication.file(asset, role)),
    };
}

/** The parts of a look put together (see the module comment). */
export interface Assembly {
    group: THREE.Group;
    /** The root of the body's prefab: components and motions name nodes by path below it. */
    bodyRoot: THREE.Object3D;
    /** The meshes of the face that have blend shapes. */
    faceMeshes: THREE.Mesh[];
    /** The components of the parts, with the nodes they name. */
    physicsSources: PhysicsSource[];
}

/** Puts the parts of a look together; the accessory hangs from the node named `attach`. */
export function assemble(bodyPart: Part, facePart: Part | null, accessoryPart: Part | null, hairPart: Part | null, attach: string | null | undefined): Assembly {
    const group = new THREE.Group();
    const faceMeshes: THREE.Mesh[] = [];
    // The components name nodes by path below each prefab's root; the face's are found before
    // attachFace moves them, and the bones it shares with the body are the body's.
    const bodyRoot = bodyPart.model.scene.getObjectByName("body") ?? bodyPart.model.scene;
    const physicsSources: PhysicsSource[] = [];
    if (bodyPart.components.length) {
        physicsSources.push({ components: bodyPart.components, resolve: pinned(bodyPart.components, resolverFor(bodyRoot)) });
    }
    const bodyNodes = new Map<string, THREE.Object3D>();
    bodyRoot.traverse(object => { if (object !== bodyRoot && !bodyNodes.has(object.name)) bodyNodes.set(object.name, object); });
    for (const source of [facePart, hairPart]) {
        if (!source || !source.components.length) continue;
        const root = source.model.scene.getObjectByName("face") ?? source.model.scene;
        physicsSources.push({ components: source.components, resolve: pinned(source.components, resolverFor(root, bodyNodes)) });
    }
    if (facePart && hairPart) {
        removeMeshes(facePart.model.scene, name => HAIR_NODES.has(name));
        removeMeshes(hairPart.model.scene, name => !HAIR_NODES.has(name));
    }
    group.add(bodyPart.model.scene);
    if (facePart) {
        facePart.model.scene.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (mesh.isMesh && mesh.morphTargetDictionary) faceMeshes.push(mesh);
        });
        group.add(facePart.model.scene);
        attachFace(bodyPart.model.scene, facePart.model.scene);
    }
    if (hairPart) {
        group.add(hairPart.model.scene);
        attachFace(bodyPart.model.scene, hairPart.model.scene);
    }
    if (accessoryPart) {
        let anchor: THREE.Object3D | null = null;
        group.traverse(object => { if (!anchor && attach && object.name === attach) anchor = object; });
        (anchor ?? group).add(accessoryPart.model.scene);
    }
    const offsetValue = bodyPart.model.scene.getObjectByName("OffsetValue");
    const positionOffset = bodyPart.model.scene.getObjectByName("PositionOffset");
    if (offsetValue && positionOffset) positionOffset.position.copy(offsetValue.position);
    return { group, bodyRoot, faceMeshes, physicsSources };
}
