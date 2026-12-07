/**
 * The particle systems of an effect (`effect.ts`) in the scene: what each draws, as Unity's
 * `ParticleSystemRenderer` draws it, of the particles `core/particles.ts` works out.
 *
 * Every frame the particles of each system alive at the time its effect has played are worked
 * out anew, and drawn as one primitive with the first material of the renderer (the second is
 * that of the trails): a square for each particle, made here in Unity's space, its corners in the
 * order Unity makes them (`MvDraw.unitySpace`). The vertices carry the streams Unity gives a
 * particle by default: the place, the colour, and the texture's coordinates.
 *
 * A square faces the camera of the picture (`View`), lies along the axes of the world or of the
 * system (`World`, `Local`), faces the camera's place (`Facing`), lies flat (`Horizontal`) or
 * stands up facing the camera (`Vertical`); no larger than the renderer's largest size, a part of
 * the height of the picture. The screens' camera sees them as they face the picture's. Particles
 * drawn stretched along their velocity or as meshes are not drawn yet, and are noted; their
 * renderers are there for clips to animate all the same.
 *
 * The renderer is put in order with the others by the box of its particles, at the distance from
 * the camera its sorting fudge adds (`MvDrawRenderer.fudge`); its particles are drawn in the order
 * its sort mode says, the earliest emitted first where it says none.
 */
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import { crc32 } from "./core/hash.ts";
import {
    MV_PARTICLE_BIRTH, MV_SCALING_HIERARCHY, MV_SCALING_LOCAL, particleAt, particleBirth, particleKey, particleList, particleRandom, particleRotation,
    particlesAlive, particleState, readParticleSystem, rotateByQuaternion, type MvParticleList, type MvParticleSystem,
} from "./core/particles.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { drawPlace, drawRenderer, MV_IDENTITY, rendererDrawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvScenery } from "./scenery.ts";

/** The kind of note of the particles. */
export const MV_NOTE_PARTICLES = "particles";

/** Unity's ways of drawing a particle (`m_RenderMode`) and of facing a square (`m_RenderAlignment`). */
const MODE_BILLBOARD = 0;
const MODE_STRETCH = 1;
const MODE_HORIZONTAL = 2;
const MODE_VERTICAL = 3;
const MODE_MESH = 4;
const ALIGN_VIEW = 0;
const ALIGN_WORLD = 1;
const ALIGN_LOCAL = 2;
const ALIGN_FACING = 3;
const ALIGN_VELOCITY = 4;
/** Unity's orders of the particles of a system (`m_SortMode`): none, by distance, the oldest in front, the youngest in front. */
const SORT_DISTANCE = 1;
const SORT_OLDEST_IN_FRONT = 3;

/** The most particles one system draws, whatever it holds. */
const MAX_DRAWN = 16000;
/** What the random numbers of the renderer are for, beside the particles' own. */
const R_FLIP_X = 1000, R_FLIP_Y = 1001;

/** The fields of a `ParticleSystemRenderer` the player reads. */
interface StoredRenderer {
    m_RenderMode?: number;
    m_RenderAlignment?: number;
    m_SortMode?: number;
    m_SortingFudge?: number;
    m_MaxParticleSize?: number;
    m_Pivot?: { x?: number; y?: number; z?: number };
    m_Flip?: { x?: number; y?: number; z?: number };
    m_Materials?: Array<{ $ref?: { material?: number } } | null>;
    m_SortingOrder?: number;
    m_UseCustomVertexStreams?: boolean;
    m_MaskInteraction?: number;
}

/** One system that draws, and what it draws with. */
interface System {
    readonly node: THREE.Object3D;
    readonly spec: MvParticleSystem;
    readonly seed: number;
    readonly mode: number;
    readonly alignment: number;
    readonly sortMode: number;
    readonly maxSize: number;
    readonly pivot: readonly [number, number];
    readonly flip: readonly [number, number];
    readonly renderer: MvDrawRenderer;
    draw: MvDraw | null;
    /** The particles alive as they were last worked out. */
    readonly alive: MvParticleList;
    /** What each particle alive was given as it was emitted (`particleBirth`), by its key; the frame it was last drawn in. */
    readonly births: Map<number, { record: Float64Array; stamp: number }>;
    /** Records of particles no longer alive, for those emitted next. */
    readonly free: Float64Array[];
    stamp: number;
    /** The time the particles were last worked out at. */
    time: number;
    /** How many particles the buffers hold room for. */
    capacity: number;
    positions: Float32Array;
    colors: Float32Array;
    uvs: Float32Array;
}

/** What `MvParticleSystems.draw` needs of the camera, in Unity's world. */
interface Eye {
    right: Float64Array;
    up: Float64Array;
    forward: Float64Array;
    place: Float64Array;
    /** The tangent of half the camera's vertical field of view. */
    slope: number;
}

/** The frame a box of particles is given in: the world, which nothing moves. */
const WORLD = new THREE.Object3D();

/** The particle systems of one instance of an effect. */
export class MvParticleSystems implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The renderers of the systems, each of its node, for clips to animate. */
    readonly renderers: readonly MvDrawRenderer[];
    private readonly systems: System[];
    private readonly group: THREE.Object3D;
    private readonly gl: WebGL2RenderingContext;
    private readonly state = particleState();

    private constructor(gl: WebGL2RenderingContext, group: THREE.Object3D, systems: System[]) {
        this.gl = gl;
        this.group = group;
        this.systems = systems;
        this.renderers = systems.map(system => system.renderer);
    }

    /**
     * The systems of `model`, the instance of an effect clip `label` places, that `components`
     * list on the nodes the game collects (`collected`): each with its renderer, which draws with
     * the materials of the model file.
     */
    static async build(
        renderer: MvRenderer, model: MvScenery, components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>, label: string,
    ): Promise<MvParticleSystems> {
        const stats = renderer.stats;
        const nodeAt = (path: string): THREE.Object3D | undefined => (path === "" ? model.root : model.paths.get(path));
        const renderers = new Map<string, StoredRenderer>();
        for (const component of components) if (component.class === "ParticleSystemRenderer") renderers.set(component.node, component.fields as StoredRenderer);
        const systems: System[] = [];
        const pending: Array<Promise<void>> = [];
        components.forEach((component, index) => {
            if (component.class !== "ParticleSystem") return;
            const node = nodeAt(component.node);
            const stored = renderers.get(component.node);
            if (!node || !stored || !collected.has(node)) return;
            const spec = readParticleSystem(component.fields as Record<string, unknown>, what => stats.note(MV_NOTE_PARTICLES, `${model.name}: ${what}`));
            const mode = stored.m_RenderMode ?? MODE_BILLBOARD;
            if (mode === MODE_STRETCH) stats.note(MV_NOTE_PARTICLES, `${model.name}: stretched`);
            if (mode === MODE_MESH) stats.note(MV_NOTE_PARTICLES, `${model.name}: meshes`);
            // A renderer that draws in a way not worked out yet is there all the same, for clips to animate.
            const drawable = mode === MODE_BILLBOARD || mode === MODE_HORIZONTAL || mode === MODE_VERTICAL;
            const alignment = stored.m_RenderAlignment ?? ALIGN_VIEW;
            if (mode === MODE_BILLBOARD && alignment === ALIGN_VELOCITY) stats.note(MV_NOTE_PARTICLES, `${model.name}: facing the velocity`);
            if (stored.m_UseCustomVertexStreams) stats.note(MV_NOTE_PARTICLES, `${model.name}: vertex streams of its own`);
            if (stored.m_MaskInteraction) stats.note(MV_NOTE_PARTICLES, `${model.name}: masked by sprites`);
            const drawn = drawRenderer(node, false, true);
            drawn.frame = WORLD;
            drawn.bounds = null;
            drawn.order = stored.m_SortingOrder ?? 0;
            drawn.fudge = stored.m_SortingFudge ?? 0;
            // The renderer's own place in the scene, under its node, for whether it is drawn.
            const anchor = new THREE.Object3D();
            node.add(anchor);
            drawn.meshes.push(anchor as THREE.Mesh);
            const system: System = {
                node, spec,
                // A system that takes a new seed each time it plays takes one of its own here, the same each time.
                seed: spec.seed ?? particleKey(crc32(label), index),
                mode, alignment,
                sortMode: stored.m_SortMode ?? 0,
                maxSize: stored.m_MaxParticleSize ?? 0.5,
                pivot: [stored.m_Pivot?.x ?? 0, stored.m_Pivot?.y ?? 0],
                flip: [stored.m_Flip?.x ?? 0, stored.m_Flip?.y ?? 0],
                renderer: drawn, draw: null, alive: particleList(), births: new Map(), free: [], stamp: 0, time: 0, capacity: 0,
                positions: new Float32Array(0), colors: new Float32Array(0), uvs: new Float32Array(0),
            };
            systems.push(system);
            const material = stored.m_Materials?.[0]?.$ref?.material;
            if (!drawable || material === undefined) return;
            pending.push(model.material(material).then(found => {
                if (!found) return;
                drawn.materials.push(found);
                system.draw = {
                    mesh: anchor as THREE.Mesh, renderer: drawn, material: found, skin: null, buffers: null as unknown as MvMeshBuffers, gpu: null,
                    objectToWorld: MV_IDENTITY, worldToObject: MV_IDENTITY, mirrored: false, unitySpace: true, place: drawPlace(),
                };
            }));
        });
        await Promise.all(pending);
        const made = new MvParticleSystems(renderer.gl, model.group, systems);
        for (const system of systems) if (system.draw) made.grow(system, 64);
        return made;
    }

    /** Whether any of the systems may be drawn by the cameras `views`. */
    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.draws.length > 0;
    }

    /** Gives a system's buffers room for `count` particles. */
    private grow(system: System, count: number): void {
        const draw = system.draw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        system.capacity = count;
        system.positions = new Float32Array(count * 12);
        system.colors = new Float32Array(count * 16);
        system.uvs = new Float32Array(count * 8);
        const index = count * 4 > 65536 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
        for (let i = 0; i < count; i++) {
            // Each square as two triangles that face the camera here, as Unity's face it there.
            const v = i * 4;
            index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
        }
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: system.positions, size: 3, changes: true },
            { name: "in_COLOR0", data: system.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: system.uvs, size: 2, changes: true },
        ], index);
        if (!old) this.draws.push(draw);
    }

    /**
     * Works out and writes the particles of every system that the cameras `views` draw, at `time`
     * seconds since the effect started playing, facing `camera`. The world matrices of the scene
     * must be current.
     */
    draw(time: number, camera: THREE.PerspectiveCamera, views = MV_VIEW_MAIN): void {
        const eye = eyeOf(camera);
        for (const system of this.systems) {
            const draw = system.draw;
            if (!draw) continue;
            if (!rendererDrawn(system.renderer, views)) {
                draw.buffers.drawnTriangles = 0;
                forgetAll(system);
                continue;
            }
            this.write(system, time, eye);
        }
    }

    private write(system: System, time: number, eye: Eye): void {
        const { spec, seed } = system;
        const draw = system.draw!;
        // What the particles were given as they were emitted is kept while they live, and forgotten where time goes back.
        if (time < system.time) forgetAll(system);
        system.time = time;
        const count = Math.min(particlesAlive(spec, seed, time, system.alive), MAX_DRAWN);
        const particles = system.alive.all;
        const stamp = ++system.stamp;
        if (count === 0) {
            draw.buffers.drawnTriangles = 0;
            forget(system, stamp);
            return;
        }
        if (count > system.capacity) this.grow(system, Math.min(Math.max(count, system.capacity * 2), MAX_DRAWN));
        const frame = frameOf(system.node, spec.scalingMode);

        // Each particle as it is now, in Unity's world.
        if (worked.length < count * STRIDE) worked = new Float64Array(count * STRIDE * 2);
        const state = this.state;
        for (let n = 0; n < count; n++) {
            const particle = particles[n];
            let birth = system.births.get(particle.key);
            if (!birth) {
                birth = { record: system.free.pop() ?? new Float64Array(MV_PARTICLE_BIRTH), stamp };
                particleBirth(spec, seed, particle, frame, birth.record);
                system.births.set(particle.key, birth);
            }
            birth.stamp = stamp;
            particleAt(spec, birth.record, particle.age, frame, state);
            const center = state.position;
            if (!spec.worldSpace) transform(frame.matrix, center);
            const at = n * STRIDE;
            worked.set(center, at + W_CENTER);
            worked[at + W_WIDTH] = state.size[0] * frame.scale[0];
            worked[at + W_HEIGHT] = state.size[1] * frame.scale[1];
            worked.set(state.rotation, at + W_ROTATION);
            worked.set(state.color, at + W_COLOR);
            worked.set(state.uv, at + W_UV);
            worked[at + W_FLIP_X] = system.flip[0] > 0 && particleRandom(seed, particle.key, R_FLIP_X) < system.flip[0] ? 1 : 0;
            worked[at + W_FLIP_Y] = system.flip[1] > 0 && particleRandom(seed, particle.key, R_FLIP_Y) < system.flip[1] ? 1 : 0;
        }
        forget(system, stamp);
        const order = orderOf(system.sortMode, count, eye);

        const { positions, colors, uvs } = system;
        let low0 = Infinity, low1 = Infinity, low2 = Infinity, high0 = -Infinity, high1 = -Infinity, high2 = -Infinity;
        for (let n = 0; n < count; n++) {
            const at = order[n] * STRIDE;
            const cx0 = worked[at + W_CENTER], cy0 = worked[at + W_CENTER + 1], cz0 = worked[at + W_CENTER + 2];
            center[0] = cx0;
            center[1] = cy0;
            center[2] = cz0;
            let width = worked[at + W_WIDTH], height = worked[at + W_HEIGHT];
            const axes = axesOf(system, frame, eye, center);
            // No larger than the renderer allows, as a part of the height of the picture.
            const depth = (cx0 - eye.place[0]) * eye.forward[0] + (cy0 - eye.place[1]) * eye.forward[1] + (cz0 - eye.place[2]) * eye.forward[2];
            const largest = system.maxSize * 2 * depth * eye.slope;
            const size = Math.max(Math.abs(width), Math.abs(height));
            if (depth > 0 && size > largest) {
                width *= largest / size;
                height *= largest / size;
            }
            // About the axis that faces the camera Unity turns a square the other way.
            const rx = worked[at + W_ROTATION], ry = worked[at + W_ROTATION + 1], rz = worked[at + W_ROTATION + 2];
            const rotation = spec.rotation3D ? particleRotation([rx, ry, -rz]) : null;
            const cos = Math.cos(-rz), sin = Math.sin(-rz);
            const flipX = worked[at + W_FLIP_X] !== 0, flipY = worked[at + W_FLIP_Y] !== 0;
            const u0 = worked[at + W_UV], v0 = worked[at + W_UV + 1], u1 = worked[at + W_UV + 2], v1 = worked[at + W_UV + 3];
            for (let corner = 0; corner < 4; corner++) {
                const right = corner === 1 || corner === 2, top = corner >= 2;
                corners[0] = ((right ? 0.5 : -0.5) + system.pivot[0]) * width;
                corners[1] = ((top ? 0.5 : -0.5) + system.pivot[1]) * height;
                corners[2] = 0;
                if (rotation) {
                    rotateByQuaternion(rotation, corners);
                } else {
                    const x = corners[0], y = corners[1];
                    corners[0] = x * cos - y * sin;
                    corners[1] = x * sin + y * cos;
                }
                const v = (n * 4 + corner) * 3;
                const { right: r, up: u, forward: f } = axes;
                const x = cx0 + r[0] * corners[0] + u[0] * corners[1] + f[0] * corners[2];
                const y = cy0 + r[1] * corners[0] + u[1] * corners[1] + f[1] * corners[2];
                const z = cz0 + r[2] * corners[0] + u[2] * corners[1] + f[2] * corners[2];
                positions[v] = x;
                positions[v + 1] = y;
                positions[v + 2] = z;
                if (x < low0) low0 = x;
                if (x > high0) high0 = x;
                if (y < low1) low1 = y;
                if (y > high1) high1 = y;
                if (z < low2) low2 = z;
                if (z > high2) high2 = z;
                const c = (n * 4 + corner) * 4;
                // Unity gives a particle its colour in bytes.
                for (let i = 0; i < 4; i++) colors[c + i] = Math.min(Math.max(worked[at + W_COLOR + i], 0), 1);
                const t = (n * 4 + corner) * 2;
                uvs[t] = right !== flipX ? u1 : u0;
                uvs[t + 1] = top !== flipY ? v1 : v0;
            }
        }
        const buffers = draw.buffers;
        buffers.update("in_POSITION0", positions, count * 12);
        buffers.update("in_COLOR0", colors, count * 16);
        buffers.update("in_TEXCOORD0", uvs, count * 8);
        buffers.drawnTriangles = count * 2;
        // The box of the particles in Unity's world, in the scene's.
        system.renderer.bounds = {
            center: [-(low0 + high0) / 2, (low1 + high1) / 2, (low2 + high2) / 2],
            extent: [(high0 - low0) / 2, (high1 - low1) / 2, (high2 - low2) / 2],
        };
    }

    /** Releases the buffers. */
    dispose(): void {
        for (const draw of this.draws) draw.buffers.dispose();
        this.draws.length = 0;
    }
}

const corners = new Float64Array(3);
const center = new Float64Array(3);

/** What is worked out of each particle before its square is made, `STRIDE` numbers each: where it is, its width and height, its turn, colour, frame, and flips. */
const STRIDE = 18;
const W_CENTER = 0, W_WIDTH = 3, W_HEIGHT = 4, W_ROTATION = 5, W_COLOR = 8, W_UV = 12, W_FLIP_X = 16, W_FLIP_Y = 17;
let worked = new Float64Array(1024 * STRIDE);

/** Forgets every particle of a system, for it to be worked out anew: it was not drawn, or time went back. */
function forgetAll(system: System): void {
    system.alive.time = NaN;
    system.alive.count = 0;
    forget(system, NaN);
}

/** Forgets what the particles a system no longer has were given, keeping the records for those it emits next. */
function forget(system: System, stamp: number): void {
    for (const [key, birth] of system.births) {
        if (birth.stamp === stamp) continue;
        system.births.delete(key);
        system.free.push(birth.record);
    }
}

/** How a system stands in Unity's world as its scaling mode has it: the matrix of its space, its rotation, and the scale of its particles' sizes. */
interface Frame {
    matrix: Float64Array;
    rotation: Float64Array;
    scale: Float64Array;
}

const frameScratch: Frame = { matrix: new Float64Array(16), rotation: new Float64Array(9), scale: new Float64Array(3) };

/** `v` (3 numbers) taken by the matrix `m` (16 numbers), in place. */
function transform(m: Float64Array, v: Float64Array): void {
    const [x, y, z] = v;
    for (let row = 0; row < 3; row++) v[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
}

/**
 * How the system of `node` stands in Unity's world. By the whole hierarchy its space is its
 * node's; by its own scale alone, that of its node with no scale but its own; by its shape alone,
 * that of its node unscaled.
 */
function frameOf(node: THREE.Object3D, scalingMode: number): Frame {
    const { matrix, rotation, scale } = frameScratch;
    const e = node.matrixWorld.elements;
    // The scene's matrix in Unity's world: x turned around on both sides.
    for (let i = 0; i < 16; i++) matrix[i] = e[i];
    for (let i = 1; i < 4; i++) {
        matrix[i] = -e[i];
        matrix[i * 4] = -e[i * 4];
    }
    for (let column = 0; column < 3; column++) {
        const length = Math.hypot(matrix[column * 4], matrix[column * 4 + 1], matrix[column * 4 + 2]) || 1;
        for (let row = 0; row < 3; row++) rotation[column * 3 + row] = matrix[column * 4 + row] / length;
        const own = scalingMode === MV_SCALING_HIERARCHY ? length : scalingMode === MV_SCALING_LOCAL ? Math.abs(node.scale.getComponent(column)) : 1;
        scale[column] = own;
        for (let row = 0; row < 3; row++) matrix[column * 4 + row] = rotation[column * 3 + row] * own;
    }
    return frameScratch;
}

/** The camera in Unity's world. */
function eyeOf(camera: THREE.PerspectiveCamera): Eye {
    const e = camera.matrixWorld.elements;
    // The scene's camera looks along its -z.
    return {
        right: new Float64Array([-e[0], e[1], e[2]]),
        up: new Float64Array([-e[4], e[5], e[6]]),
        forward: new Float64Array([e[8], -e[9], -e[10]]),
        place: new Float64Array([-e[12], e[13], e[14]]),
        slope: Math.tan(camera.fov * Math.PI / 360),
    };
}

/** The axes a square is laid along: right, up, and forward, away from whoever it faces. */
interface Axes {
    right: Float64Array;
    up: Float64Array;
    forward: Float64Array;
}

const X = new Float64Array([1, 0, 0]), Y = new Float64Array([0, 1, 0]), Z = new Float64Array([0, 0, 1]), DOWN = new Float64Array([0, -1, 0]);
const axesScratch: Axes = { right: new Float64Array(3), up: new Float64Array(3), forward: new Float64Array(3) };

function cross(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array): Float64Array {
    const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
    const length = Math.hypot(x, y, z) || 1;
    out[0] = x / length;
    out[1] = y / length;
    out[2] = z / length;
    return out;
}

/** The axes the squares of `system` are laid along, for one at `center`, in Unity's world. */
function axesOf(system: System, frame: Frame, eye: Eye, center: Float64Array): Axes {
    const out = axesScratch;
    if (system.mode === MODE_HORIZONTAL) {
        out.right.set(X);
        out.up.set(Z);
        out.forward.set(DOWN);
        return out;
    }
    if (system.mode === MODE_VERTICAL) {
        // Upright, facing the way the camera looks across the floor.
        out.up.set(Y);
        const flat = Math.hypot(eye.forward[0], eye.forward[2]) > 1e-6;
        out.forward[0] = flat ? eye.forward[0] : 0;
        out.forward[1] = 0;
        out.forward[2] = flat ? eye.forward[2] : 1;
        cross(Y, out.forward, out.right);
        cross(out.right, Y, out.forward);
        return out;
    }
    switch (system.alignment) {
        case ALIGN_WORLD:
            out.right.set(X);
            out.up.set(Y);
            out.forward.set(Z);
            return out;
        case ALIGN_LOCAL: {
            const r = frame.rotation;
            out.right.set(r.subarray(0, 3));
            out.up.set(r.subarray(3, 6));
            out.forward.set(r.subarray(6, 9));
            return out;
        }
        case ALIGN_FACING: {
            for (let i = 0; i < 3; i++) out.forward[i] = center[i] - eye.place[i];
            cross(eye.up, out.forward, out.right);
            cross(out.forward, out.right, out.up);
            const length = Math.hypot(out.forward[0], out.forward[1], out.forward[2]) || 1;
            for (let i = 0; i < 3; i++) out.forward[i] /= length;
            return out;
        }
        default:
            out.right.set(eye.right);
            out.up.set(eye.up);
            out.forward.set(eye.forward);
            return out;
    }
}

const sortScratch: number[] = [];
const distanceScratch: number[] = [];

/** The order the particles are drawn in, as their places among those worked out (`worked`): the first drawn first. */
function orderOf(sortMode: number, count: number, eye: Eye): number[] {
    const order = sortScratch;
    order.length = count;
    for (let i = 0; i < count; i++) order[i] = i;
    if (sortMode === SORT_OLDEST_IN_FRONT) {
        order.reverse();
    } else if (sortMode === SORT_DISTANCE) {
        // From the farthest.
        distanceScratch.length = count;
        for (let i = 0; i < count; i++) {
            const at = i * STRIDE + W_CENTER;
            distanceScratch[i] = (worked[at] - eye.place[0]) ** 2 + (worked[at + 1] - eye.place[1]) ** 2 + (worked[at + 2] - eye.place[2]) ** 2;
        }
        order.sort((a, b) => distanceScratch[b] - distanceScratch[a]);
    }
    return order;
}
