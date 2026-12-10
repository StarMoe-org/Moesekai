/**
 * The trails of an effect's nodes (`TrailRenderer`): a band behind a node as it moves, drawn with
 * the renderer's material (`core/trail.ts`).
 *
 * The game's trail renderers all emit from the start and lay their textures along them once; a
 * trail lasts its time (`m_Time`), has a new place each time its node has gone its least distance
 * (`m_MinVertexDistance`) on from the last, is as wide as its width curve times its multiplier says
 * along it, from the node (0) to its end (1), and of the colour its gradient says there; it faces
 * the camera (`View`) or the z axis of its node (`TransformZ`). Its corners and its ends may be
 * rounded (`numCornerVertices`, `numCapVertices`; `trailStripRounded`, whose way of making them
 * is the player's own: Unity's is not published). Unity builds the band for each camera that draws
 * it: one that faces the camera is written again for the camera of the screens, where that camera
 * draws it, into a primitive of its own (`Trail.sub`).
 *
 * As the video plays, where each node is in the world is kept frame after frame, as Unity keeps
 * it. Where the time of the effect jumps (a seek, the first frame, the clip starting again) the
 * history is made anew instead (`MvTrailRenderers.seek`): the effect's own clips are played at the
 * times of the trail back from now (`trailSeekTimes`), each node's place taken at each, under its
 * parent as it stands now. A trail whose node moves by the effect's clips alone, under a parent
 * that stands still (the effects placed below `Effect`), is therefore much the same played and
 * sought to; one that hangs from something that moves, or that the scripts move, starts from where
 * its node is now after a seek, and grows from there as it plays.
 */
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import type { MvComponent } from "./core/components.ts";
import { MV_TRAIL_RENDERER } from "./core/scripts.ts";
import { mvUnityBox } from "./core/sort.ts";
import { parseCurve, evaluateCurve, type MvCurve } from "./core/curve.ts";
import { evaluateGradient, readGradient, type MvGradient } from "./core/minMax.ts";
import {
    MV_TRAIL_COLOR, MV_TRAIL_POINT, MV_TRAIL_TRANSFORM_Z, MV_TRAIL_VIEW, MV_TRAIL_WIDTH, MvTrailHistory, trailAlong, trailMesh, trailSeekTimes, trailStrip,
    trailStripRounded,
    type MvTrailMesh,
} from "./core/trail.ts";
import { MV_VIEW_MAIN, MV_VIEW_SUB } from "./core/view.ts";
import { drawPlace, drawRenderer, insertDraw, MV_IDENTITY, rendererDrawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvScenery } from "./scenery.ts";
import type { MvAnimationCurve } from "@/types/mv";

/** The fields of a `TrailRenderer` the player reads. */
interface StoredTrail {
    m_Time?: number;
    m_MinVertexDistance?: number;
    m_Emitting?: boolean;
    m_SortingOrder?: number;
    m_Materials?: Array<{ $ref?: { material?: number } } | null>;
    m_Parameters?: {
        widthMultiplier?: number;
        widthCurve?: MvAnimationCurve;
        colorGradient?: unknown;
        numCornerVertices?: number;
        numCapVertices?: number;
        alignment?: number;
        textureMode?: number;
        textureScale?: { x?: number; y?: number };
    };
}

/** One trail renderer, and what it draws with. */
interface Trail extends TrailPicture {
    readonly node: THREE.Object3D;
    readonly path: string;
    readonly history: MvTrailHistory;
    /** What a clip animates of it: the multiplier of its width. */
    readonly component: MvComponent;
    readonly widthCurve: MvCurve | null;
    readonly gradient: MvGradient;
    readonly alignment: number;
    readonly textureMode: number;
    readonly textureScale: readonly [number, number];
    /** How many vertices more each corner and each end is rounded with (`numCornerVertices`, `numCapVertices`). */
    readonly corners: number;
    readonly caps: number;
    readonly renderer: MvDrawRenderer;
    /**
     * Its band as the camera of the screens draws it, for one that faces the camera, once that
     * camera has drawn it; null until then. Its own is the picture's, and the screens' too for
     * one that faces the z axis of its node.
     */
    sub: TrailPicture | null;
}

/** The band of a trail as one camera draws it, and the room its buffers hold. Unity builds it for each camera that draws the trail. */
interface TrailPicture {
    readonly draw: MvDraw;
    readonly mesh: MvTrailMesh;
    /** How many vertices and indices the buffers hold room for. */
    room: number;
    indexRoom: number;
}

const placeScratch = new Float64Array(3);
let points = new Float64Array(256 * MV_TRAIL_POINT), ages = new Float64Array(256), along = new Float64Array(256);
const color = new Float64Array(4), facing = new Float64Array(3), eye = new Float64Array(3), subEye = new Float64Array(3);
/** The frame the box of a trail is given in: the world, which nothing moves. */
const WORLD = new THREE.Object3D();
/** The box of the vertices written, in Unity's world. */
const low = new Float64Array(3), high = new Float64Array(3);

function widen(x: number, y: number, z: number): void {
    if (x < low[0]) low[0] = x;
    if (x > high[0]) high[0] = x;
    if (y < low[1]) low[1] = y;
    if (y > high[1]) high[1] = y;
    if (z < low[2]) low[2] = z;
    if (z > high[2]) high[2] = z;
}

/** Where `node` is in Unity's world, into `out`: the scene's x turned around. */
function placeOf(node: THREE.Object3D, out: Float64Array): Float64Array {
    const e = node.matrixWorld.elements;
    out[0] = -e[12];
    out[1] = e[13];
    out[2] = e[14];
    return out;
}

/** The trail renderers of one instance of an effect. */
export class MvTrailRenderers implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The renderers of the trails, each of its node, and what of each a clip animates, by its path in the model. */
    readonly renderers: readonly MvDrawRenderer[];
    readonly attached: ReadonlyArray<{ readonly path: string; readonly component: MvComponent }>;
    private readonly trails: Trail[];
    private readonly gl: WebGL2RenderingContext;
    private readonly group: THREE.Object3D;
    /** The longest a trail lasts. */
    readonly seconds: number;

    private constructor(gl: WebGL2RenderingContext, group: THREE.Object3D, trails: Trail[]) {
        this.gl = gl;
        this.group = group;
        this.trails = trails;
        this.renderers = trails.map(trail => trail.renderer);
        this.attached = trails.map(trail => ({ path: trail.path, component: trail.component }));
        this.seconds = trails.reduce((most, trail) => Math.max(most, trail.history.seconds), 0);
        for (const trail of trails) this.grow(trail, 256, 384);
    }

    /**
     * The trail renderers that `components` list on the nodes of `model`, each drawing with its
     * material. Unlike the particle systems the game does not collect them: a trail is drawn
     * whenever its node is there, as a clip switches it on and off.
     */
    static async build(renderer: MvRenderer, model: MvScenery, components: readonly Costume3dComponent[]): Promise<MvTrailRenderers> {
        const made = await Promise.all(components.map(async (component): Promise<Trail | null> => {
            if (component.class !== "TrailRenderer") return null;
            const node = component.node === "" ? model.root : model.paths.get(component.node);
            if (!node) return null;
            const stored = component.fields as StoredTrail;
            const parameters = stored.m_Parameters ?? {};
            if (stored.m_Emitting === false) return null;
            const index = stored.m_Materials?.[0]?.$ref?.material;
            const material = index === undefined ? null : await model.material(index);
            if (!material) return null;
            const drawn = drawRenderer(node, false, component.enabled !== false);
            drawn.frame = WORLD;
            drawn.bounds = null;
            drawn.order = stored.m_SortingOrder ?? 0;
            drawn.materials.push(material);
            // The renderer's own place in the scene, under its node, for whether it is drawn.
            const anchor = new THREE.Object3D();
            node.add(anchor);
            drawn.meshes.push(anchor as THREE.Mesh);
            const scale = parameters.textureScale ?? {};
            const animated = MV_TRAIL_RENDERER.create();
            animated.values[0] = parameters.widthMultiplier ?? 1;
            return {
                node,
                history: new MvTrailHistory(Math.max(stored.m_Time ?? 5, 0), Math.max(stored.m_MinVertexDistance ?? 0.1, 0)),
                path: component.node, component: animated,
                widthCurve: parseCurve(parameters.widthCurve),
                gradient: readGradient(parameters.colorGradient),
                alignment: parameters.alignment === MV_TRAIL_TRANSFORM_Z ? MV_TRAIL_TRANSFORM_Z : MV_TRAIL_VIEW,
                textureMode: parameters.textureMode ?? 0,
                textureScale: [scale.x ?? 1, scale.y ?? 1],
                corners: Math.max(Math.floor(parameters.numCornerVertices ?? 0), 0),
                caps: Math.max(Math.floor(parameters.numCapVertices ?? 0), 0),
                renderer: drawn,
                draw: {
                    mesh: anchor as THREE.Mesh, renderer: drawn, material, skin: null, buffers: null as unknown as MvMeshBuffers, gpu: null,
                    objectToWorld: MV_IDENTITY, worldToObject: MV_IDENTITY, mirrored: false, unitySpace: true, place: drawPlace(),
                },
                mesh: trailMesh(0, 0), room: 0, indexRoom: 0, sub: null,
            };
        }));
        return new MvTrailRenderers(renderer.gl, model.group, made.filter((trail): trail is Trail => trail !== null));
    }

    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.trails.length > 0;
    }

    /** Whether any trail does not go on to `time`, the time since the effect's clip started, and must be made anew (`seek`). */
    stale(time: number): boolean {
        return this.trails.some(trail => trail.history.stale(time));
    }

    /**
     * Makes the history of the trails anew for `time`: `poseAt` poses the instance at each earlier
     * time of its clip, from which each node's place is taken; the caller poses it at `time` again
     * after. Each trail is sought on the grid of its own length (`trailSeekTimes`), so that a short
     * one beside a long one comes back as fine as it is played; the instance is posed once at each
     * time any of them takes. What the instance hangs from is posed by `poseAt` too, where it hangs
     * below something that moves (`MvEffects.animate`).
     */
    seek(time: number, poseAt: (time: number) => void): void {
        for (const trail of this.trails) trail.history.clear();
        if (this.trails.length === 0) return;
        const grids = new Map<number, number[]>();
        for (const trail of this.trails) {
            const seconds = trail.history.seconds;
            if (!grids.has(seconds)) grids.set(seconds, trailSeekTimes(time, seconds));
        }
        const all = [...new Set([...grids.values()].flat())].sort((a, b) => a - b);
        const next = new Map<number, number>();
        for (const seconds of grids.keys()) next.set(seconds, 0);
        for (const at of all) {
            poseAt(at);
            for (const seconds of grids.keys()) {
                const grid = grids.get(seconds)!, k = next.get(seconds)!;
                if (grid[k] !== at) continue;
                next.set(seconds, k + 1);
                for (const trail of this.trails) {
                    if (trail.history.seconds !== seconds) continue;
                    trail.node.updateWorldMatrix(true, false);
                    const p = placeOf(trail.node, placeScratch);
                    trail.history.record(at, p[0], p[1], p[2]);
                }
            }
        }
    }

    /**
     * Adds where each node is now, at `time` since the clip started, to its trail, once for each
     * time, and writes the bands that the cameras `views` draw, facing `camera`; and facing `sub`,
     * the camera of the screens, where it is given and `views` has it draw, for the trails that
     * face the camera, which it then draws from bands of their own (`TrailPicture`). The world
     * matrices must be current.
     */
    draw(time: number, camera: THREE.PerspectiveCamera, views = MV_VIEW_MAIN, sub: THREE.PerspectiveCamera | null = null): void {
        placeOf(camera, eye);
        const toScreens = sub !== null && (views & MV_VIEW_SUB) !== 0;
        if (toScreens) placeOf(sub, subEye);
        for (const trail of this.trails) {
            const { history, node } = trail;
            const p = placeOf(node, placeScratch);
            if (history.stale(time)) history.clear();
            if (time !== history.time) history.record(time, p[0], p[1], p[2]);
            const toSub = toScreens && rendererDrawn(trail.renderer, MV_VIEW_SUB);
            const own = toSub && trail.alignment === MV_TRAIL_VIEW;
            const toMain = rendererDrawn(trail.renderer, views & MV_VIEW_MAIN) || (toSub && !own);
            if (!toMain) trail.draw.buffers.drawnTriangles = 0;
            if (!own && trail.sub) trail.sub.draw.buffers.drawnTriangles = 0;
            if (!toMain && !own) continue;
            if (points.length < (history.count + 2) * MV_TRAIL_POINT) {
                points = new Float64Array((history.count + 2) * MV_TRAIL_POINT * 2);
                ages = new Float64Array((history.count + 2) * 2);
                along = new Float64Array((history.count + 2) * 2);
            }
            const count = history.points(time, p[0], p[1], p[2], points, 0, ages);
            if (count < 2) {
                for (const picture of [trail, trail.sub]) {
                    if (!picture) continue;
                    picture.mesh.vertices = 0;
                    picture.mesh.indexCount = 0;
                    picture.draw.buffers.drawnTriangles = 0;
                }
                continue;
            }
            trailAlong(points, 0, count, trail.textureMode, trail.textureScale[0], along);
            for (let i = 0; i < count; i++) {
                const at = i * MV_TRAIL_POINT;
                points[at + MV_TRAIL_WIDTH] = trail.component.values[0] * (trail.widthCurve ? evaluateCurve(trail.widthCurve, along[i]) : 1);
                evaluateGradient(trail.gradient, along[i], color);
                for (let c = 0; c < 4; c++) points[at + MV_TRAIL_COLOR + c] = color[c];
            }
            if (trail.alignment === MV_TRAIL_TRANSFORM_Z) {
                const m = node.matrixWorld.elements;
                facing[0] = -m[8];
                facing[1] = m[9];
                facing[2] = m[10];
            }
            low.fill(Infinity);
            high.fill(-Infinity);
            // For each camera that draws it, the same places; the box holds both bands.
            if (toMain) this.band(trail, trail, count, trail.alignment === MV_TRAIL_VIEW ? eye : facing);
            if (own) this.band(trail, trail.sub ?? this.subPicture(trail), count, subEye);
            // The box of the band in Unity's world, in the scene's, which nothing moves.
            trail.renderer.bounds = mvUnityBox(low, high, trail.renderer.bounds);
        }
    }

    /** Writes into `picture` the band of `trail` along the `count` places `points` holds, facing `toward` (a place, or a way, as its alignment says). */
    private band(trail: Trail, picture: TrailPicture, count: number, toward: Float64Array): void {
        const mesh = picture.mesh;
        mesh.vertices = 0;
        mesh.indexCount = 0;
        if (trail.corners > 0 || trail.caps > 0) trailStripRounded(points, 0, count, trail.alignment, toward, trail.textureScale[1], trail.corners, trail.caps, mesh, widen);
        else trailStrip(points, 0, count, trail.alignment, toward, trail.textureScale[1], mesh, widen);
        if (mesh.vertices > picture.room || mesh.indexCount > picture.indexRoom) this.grow(picture, mesh.vertices * 2, mesh.indexCount * 2);
        const written = picture.draw.buffers;
        written.update("in_POSITION0", mesh.positions, mesh.vertices * 3);
        written.update("in_COLOR0", mesh.colors, mesh.vertices * 4);
        written.update("in_TEXCOORD0", mesh.uvs, mesh.vertices * 2);
        written.updateIndex(mesh.indices, mesh.indexCount);
    }

    /**
     * The band of `trail` for the camera of the screens (`Trail.sub`), made as that camera first
     * draws it: a primitive of its own beside the picture's, which that camera no longer draws
     * (`MvDraw.views`), put among the draws right after it.
     */
    private subPicture(trail: Trail): TrailPicture {
        const picture: TrailPicture = { draw: { ...trail.draw, buffers: null as unknown as MvMeshBuffers, place: drawPlace(), views: MV_VIEW_SUB }, mesh: trailMesh(0, 0), room: 0, indexRoom: 0 };
        trail.draw.views = MV_VIEW_MAIN;
        trail.sub = picture;
        return picture;
    }

    /** Gives the buffers of a trail's band room for `vertices` vertices and `indices` indices, keeping the vertices its mesh holds. */
    private grow(picture: TrailPicture, vertices: number, indices: number): void {
        const old = picture.draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        picture.room = vertices;
        picture.indexRoom = indices;
        const mesh = picture.mesh, room = trailMesh(vertices, indices);
        room.positions.set(mesh.positions.subarray(0, Math.min(mesh.positions.length, room.positions.length)));
        room.colors.set(mesh.colors.subarray(0, Math.min(mesh.colors.length, room.colors.length)));
        room.uvs.set(mesh.uvs.subarray(0, Math.min(mesh.uvs.length, room.uvs.length)));
        room.indices.set(mesh.indices.subarray(0, Math.min(mesh.indices.length, room.indices.length)));
        mesh.positions = room.positions;
        mesh.colors = room.colors;
        mesh.uvs = room.uvs;
        mesh.indices = room.indices;
        picture.draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: mesh.positions, size: 3, changes: true },
            { name: "in_COLOR0", data: mesh.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: mesh.uvs, size: 2, changes: true },
        ], mesh.indices, true);
        picture.draw.buffers.drawnTriangles = 0;
        if (!old) insertDraw(this.draws, picture.draw, this.trails.find(trail => trail.sub === picture)?.draw ?? null);
    }

    dispose(): void {
        for (const draw of this.draws) draw.buffers.dispose();
        this.draws.length = 0;
    }
}
