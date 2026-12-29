/**
 * What the renderer draws: the primitives of the models in the scene, each with the material it
 * is drawn with, and the nodes that draw them.
 *
 * A primitive that follows a skeleton is posed in the space of the scene and drawn with the
 * identity as its object-to-world matrix; one that hangs from a node is drawn with the matrix of
 * that node (`skinCpu.ts`). A node may mirror what hangs from it, by a scale below zero along
 * one axis or all three: the triangles then wind the other way round on the screen, and Unity
 * turns the faces of such a primitive around as it draws it.
 */
import * as THREE from "three";
import type { MvBox, MvPlace } from "./core/sort.ts";
import { MV_VIEW_ALL, MV_VIEW_MAIN } from "./core/view.ts";
import { MvMeshBuffers, type MvVertexChannel } from "./gl/mesh.ts";
import type { MvGpuSkin, MvGpuSkinning } from "./gl/skin.ts";
import type { MvMaterial, MvMaterialOverrides } from "./material.ts";
import { readChannel, type MvCpuSkin } from "./skinCpu.ts";
import { setUnityMatrix } from "./space.ts";

/** One primitive of a model and the material it is drawn with. */
export interface MvDraw {
    /** The primitive in the scene: it is drawn while its renderer is enabled, and it and the nodes above it are visible. */
    mesh: THREE.Mesh;
    /** The node whose mesh the primitive is of. */
    renderer: MvDrawRenderer;
    material: MvMaterial;
    /** What poses its vertices; null for one whose vertices are made elsewhere, as the particles' are (`particles.ts`). */
    skin: MvCpuSkin | null;
    buffers: MvMeshBuffers;
    /** The mesh among those the GPU poses; null for one that hangs from a node, and where the GPU cannot pose it. */
    gpu: MvGpuSkin | null;
    /** From the space of the vertices to that of the scene, and back: 16 numbers each, a column after another. */
    objectToWorld: Float32Array;
    worldToObject: Float32Array;
    /** Whether `objectToWorld` mirrors the primitive. Never for one that follows a skeleton: Unity draws it without the scale of its skeleton. */
    mirrored: boolean;
    /**
     * Whether the primitive is drawn in Unity's space rather than the scene's (`space.ts`): its
     * vertices are as Unity has them, its matrices take them to Unity's world, and the camera's
     * view and projection are given from there. For a shader that works out where a vertex goes
     * from the vertex itself, which the turn of the scene would turn around too (the penlights).
     * Only one that hangs from a node.
     */
    unitySpace?: boolean;
    /** Where the primitive comes among the draws of the frame being drawn; the renderer's to keep (`renderer.ts`). */
    place: MvPlace;
    /**
     * The cameras the primitive is drawn for, of those its renderer is drawn by (`core/view.ts`);
     * all where not given. Unity builds the vertices of a particle system and of a trail for each
     * camera that draws it, facing that camera: the player keeps a primitive of its own for the
     * camera of the screens where they face a camera (`particles.ts`, `trails.ts`).
     */
    views?: number;
}

/** A node that draws a mesh: a renderer of Unity's. */
export interface MvDrawRenderer {
    node: THREE.Object3D;
    /** The primitives of the mesh, one for each of its materials. */
    meshes: THREE.Mesh[];
    /** The materials the player draws, each once, in the order of the primitives. */
    materials: MvMaterial[];
    /** Whether the mesh follows the skeleton (Unity's `SkinnedMeshRenderer`); one that does not hangs from its node (`MeshRenderer`). */
    skinned: boolean;
    /** Unity's `Renderer.enabled`: whether the mesh is drawn. The node stays in the scene with what hangs from it. */
    enabled: boolean;
    /** Whether a clip animates `enabled`: it is then written every frame, and what a script says of it does not last. */
    enabledAnimated: boolean;
    /** The cameras that draw the mesh (`core/view.ts`): a track of a stage may keep it for one of them alone. */
    cameras: number;
    /** What the renderer has of the properties of its materials for itself; null while it has nothing but theirs. */
    overrides: MvMaterialOverrides | null;
    /** Unity's sorting layer of the renderer and its order within it: what is drawn later, whatever the queues of the materials (`core/sort.ts`). */
    layer: number;
    order: number;
    /**
     * The box the mesh stays within, in the space of `frame`. Null where none is known: the mesh
     * is then drawn wherever the camera looks, and counts as being where `frame` is.
     */
    bounds: MvBox | null;
    /** The node `bounds` moves with: the node of the mesh, or the root of the skeleton the mesh follows. */
    frame: THREE.Object3D;
    /**
     * How much farther from the camera the renderer counts as being than it is, as transparent
     * draws are put in order: a particle system's sorting fudge (`m_SortingFudge`); 0 for others.
     */
    fudge: number;
    /** How the camera being drawn for sees the mesh; the renderer's to keep (`renderer.ts`). */
    view: MvRendererView;
    /** Unity's `maskInteraction` (`core/spriteMask.ts`): whether it is drawn only inside the sprite masks (1), only outside them (2), or wherever (0). */
    mask: number;
    /** Whether it is a sprite mask (`spriteMasks.ts`): it marks the stencil before the transparent picture instead of being drawn in it. */
    writesMask: boolean;
}

/** A mesh as one camera sees it in one frame. */
export interface MvRendererView {
    /** The camera of the frame this was worked out for: each that the renderer draws for counts anew. */
    stamp: number;
    /** Whether any of the box of the mesh may be seen. */
    inView: boolean;
    /** The distance from the camera to the middle of the box, and the renderer's `fudge`. */
    distance: number;
}

/** A renderer of the node `node`, with nothing known of where its mesh is. */
export function drawRenderer(node: THREE.Object3D, skinned: boolean, enabled = true): MvDrawRenderer {
    return {
        node, meshes: [], materials: [], skinned, enabled, enabledAnimated: false, cameras: MV_VIEW_ALL, overrides: null, layer: 0, order: 0, bounds: null, frame: node,
        fudge: 0, view: { stamp: 0, inView: true, distance: 0 }, mask: 0, writesMask: false,
    };
}

/** The place of a draw before a frame gives it one. */
export function drawPlace(): MvPlace {
    return { layer: 0, order: 0, queue: 0, distance: 0 };
}

/**
 * Puts `draw` into `draws` right after `after` (at the end where it is not there): a primitive
 * drawn for another camera in place of `after` comes where it does among the others.
 */
export function insertDraw(draws: MvDraw[], draw: MvDraw, after: MvDraw | null): void {
    const at = after ? draws.indexOf(after) : -1;
    if (at < 0) draws.push(draw);
    else draws.splice(at + 1, 0, draw);
}

/** The box that holds the vertices of `meshes` as their files have them, in the space the meshes share; null without a vertex. */
export function boxOf(meshes: readonly THREE.Mesh[]): MvBox | null {
    const box = new THREE.Box3();
    for (const mesh of meshes) {
        const position = mesh.geometry.attributes.position;
        if (position) box.union(new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute));
    }
    if (box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    return { center: [center.x, center.y, center.z], extent: [size.x / 2, size.y / 2, size.z / 2] };
}

/** Something of the scene the renderer draws: a performer, a stage. */
export interface MvDrawable {
    /** Its primitives, in the order they are drawn in within a render queue. */
    readonly draws: readonly MvDraw[];
    /** Whether any of it is drawn by any of the cameras `views` (`core/view.ts`). */
    shownIn(views: number): boolean;
}

/** The matrices of every primitive that is posed in the space of the scene. */
export const MV_IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * Whether a primitive is drawn by any of the cameras `views` (`core/view.ts`): its renderer is
 * enabled and theirs to draw, the primitive is one of theirs (`MvDraw.views`), and it and every
 * node above it is visible.
 */
export function drawn(draw: MvDraw, views = MV_VIEW_MAIN): boolean {
    if (!draw.renderer.enabled || (draw.renderer.cameras & views & (draw.views ?? MV_VIEW_ALL)) === 0) return false;
    for (let node: THREE.Object3D | null = draw.mesh; node; node = node.parent) if (!node.visible) return false;
    return true;
}

/** Whether the mesh of `renderer` is drawn by any of the cameras `views`: as `drawn` is for one of its primitives. */
export function rendererDrawn(renderer: MvDrawRenderer, views = MV_VIEW_MAIN): boolean {
    if (!renderer.enabled || (renderer.cameras & views) === 0) return false;
    for (let node: THREE.Object3D | null = renderer.meshes[0] ?? renderer.node; node; node = node.parent) if (!node.visible) return false;
    return true;
}

/** Poses the primitives of one model, frame after frame. */
export class MvPoser {
    /** The vertices the CPU posed in this `pose`, and whether they changed. */
    private readonly posed = new Map<MvCpuSkin, boolean>();
    private readonly inverse = new THREE.Matrix4();

    /**
     * Poses every primitive of `draws` that is shown: its vertices, or the matrix it is drawn
     * with. The world matrices of the scene must be current. The meshes that follow a skeleton
     * are posed on the GPU where that is possible, all those added for `owner` together, when
     * the renderer next draws (`gl/skin.ts`); on the CPU otherwise, and then one that none of
     * the cameras `views` draws is not posed at all.
     */
    pose(draws: readonly MvDraw[], skinning: MvGpuSkinning, owner: object, views = MV_VIEW_MAIN): void {
        let onGpu = false;
        const posed = this.posed;
        posed.clear();
        for (const draw of draws) {
            if (draw.gpu) {
                onGpu = true;
                continue;
            }
            const skin = draw.skin;
            if (!skin || !drawn(draw, views)) continue;
            // Primitives that share their vertices are posed once, and each keeps the result in its own buffers.
            let changed = posed.get(skin);
            if (changed === undefined) posed.set(skin, changed = skin.update());
            if (changed) {
                draw.buffers.update("in_POSITION0", skin.position);
                draw.buffers.update("in_NORMAL0", skin.normal);
            }
            if (!skin.skinned) {
                const world = draw.mesh.matrixWorld;
                this.inverse.copy(world).invert();
                if (draw.unitySpace) {
                    setUnityMatrix(draw.objectToWorld, world.elements);
                    setUnityMatrix(draw.worldToObject, this.inverse.elements);
                } else {
                    draw.objectToWorld.set(world.elements);
                    draw.worldToObject.set(this.inverse.elements);
                }
                // Turning both spaces around mirrors nothing more.
                draw.mirrored = world.determinant() < 0;
            }
        }
        if (onGpu) skinning.pose(owner);
    }
}

/**
 * The buffers of a primitive. Texture coordinates go back to Unity's, whose v grows upwards.
 * A mesh posed on the GPU keeps no vertices of its own: it reads them where they are posed.
 * The tangents are kept only `withTangents`, for the shaders that read them; they are those of
 * the file, which no pose moves.
 */
export function buffersOf(gl: WebGL2RenderingContext, mesh: THREE.Mesh, skin: MvCpuSkin, onGpu: boolean, withTangents = false): MvMeshBuffers {
    const geometry = mesh.geometry;
    const count = geometry.attributes.position.count;
    const channels: MvVertexChannel[] = [
        { name: "in_POSITION0", data: onGpu ? undefined : skin.position, size: 3, changes: skin.moves },
        { name: "in_NORMAL0", data: onGpu ? undefined : skin.normal, size: 3, changes: skin.moves },
    ];
    if (geometry.attributes.color) channels.push({ name: "in_COLOR0", data: readChannel(geometry.attributes.color, count, 4, [1, 1, 1, 1]), size: 4 });
    if (withTangents && geometry.attributes.tangent) channels.push({ name: "in_TANGENT0", data: readChannel(geometry.attributes.tangent, count, 4, [1, 0, 0, 1]), size: 4 });
    for (const [attribute, name] of [["uv", "in_TEXCOORD0"], ["uv1", "in_TEXCOORD1"], ["uv2", "in_TEXCOORD2"], ["uv3", "in_TEXCOORD3"]]) {
        if (!geometry.attributes[attribute]) continue;
        const data = readChannel(geometry.attributes[attribute], count, 2, [0, 0]);
        for (let i = 0; i < count; i++) data[i * 2 + 1] = 1 - data[i * 2 + 1];
        channels.push({ name, data, size: 2 });
    }
    const index = geometry.index?.array;
    if (!index) throw new Error("mv_draw:mesh without indices");
    return new MvMeshBuffers(gl, channels, index instanceof Uint32Array || index instanceof Uint16Array ? index : Uint16Array.from(index));
}
