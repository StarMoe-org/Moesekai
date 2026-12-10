/**
 * Where a particle system's shape module (`ShapeModule`) has a particle start, and the way it
 * starts in, in the system's own space as Unity has it: the shapes point along +z, as the cone
 * does, and lie in the plane of x and y where they are flat.
 *
 * A shape is worked out at its own size, moved, turned and scaled as the module says
 * (`m_Position`, `m_Rotation`, `m_Scale`); a box is a cube of side 1 before that. A mesh is
 * the player's to read from the model file and give the shape (`MvParticleShape.mesh`): its
 * vertices, its edges or its triangles, each along its normal. So is the mesh of a renderer for
 * a shape of a renderer (`rendererRef`). Of the shapes that follow a mesh not yet given, a sprite
 * or a renderer the player does not give a mesh for, the particles start at the middle, in any
 * direction.
 */
import { documentNumber } from "./curve.ts";
import { evaluateMinMax, readMinMaxCurve, type MvMinMaxCurve } from "./minMax.ts";

/** Unity's shapes (`ParticleSystemShapeType`) the player emits from. */
export const MV_SHAPE_SPHERE = 0;
export const MV_SHAPE_HEMISPHERE = 2;
export const MV_SHAPE_CONE = 4;
export const MV_SHAPE_BOX = 5;
export const MV_SHAPE_MESH = 6;
export const MV_SHAPE_CONE_VOLUME = 8;
export const MV_SHAPE_CIRCLE = 10;
export const MV_SHAPE_EDGE = 12;
export const MV_SHAPE_BOX_SHELL = 15;
export const MV_SHAPE_BOX_EDGE = 16;
export const MV_SHAPE_DONUT = 17;
export const MV_SHAPE_RECTANGLE = 18;
export const MV_SHAPE_MESH_RENDERER = 13;

const SHAPES = new Set([
    MV_SHAPE_SPHERE, MV_SHAPE_HEMISPHERE, MV_SHAPE_CONE, MV_SHAPE_BOX, MV_SHAPE_CONE_VOLUME, MV_SHAPE_CIRCLE, MV_SHAPE_EDGE, MV_SHAPE_BOX_SHELL,
    MV_SHAPE_BOX_EDGE, MV_SHAPE_DONUT, MV_SHAPE_RECTANGLE,
]);

/** How a place along an arc or an edge is chosen (`mode`): at random, around and around, back and forth, spread over a burst. */
const SPREAD_RANDOM = 0;
const SPREAD_LOOP = 1;
const SPREAD_PING_PONG = 2;
const SPREAD_BURST = 3;

/** How a place along an arc or along an edge is chosen. */
export interface MvShapeSpread {
    /** The arc in radians, or the radius. */
    readonly value: number;
    readonly mode: number;
    /** The steps the place keeps to, as a part of the whole; 0 for none. */
    readonly spread: number;
    /** How many times a second the place goes around, in the modes that move it. */
    readonly speed: MvMinMaxCurve;
}

/** Where on a mesh a particle starts (`placementMode`): at a vertex, along an edge, within a triangle. */
export const MV_MESH_VERTEX = 0;
export const MV_MESH_EDGE = 1;
export const MV_MESH_TRIANGLE = 2;

/**
 * A mesh as particles are drawn as it or start on it, in Unity's space of the mesh: its
 * vertices, with their normals, texture coordinates (Unity's, v upwards) and colours where it
 * has them, and its triangles, as the scene winds them: each of Unity's the other way round.
 */
export interface MvParticleMesh {
    readonly positions: Float32Array;
    readonly normals: Float32Array | null;
    readonly uvs: Float32Array | null;
    /** Red, green, blue and alpha. */
    readonly colors: Float32Array | null;
    readonly indices: Uint32Array;
    /** The areas of the triangles added up, one after another. */
    readonly areas: Float64Array;
}

/** The mesh of `positions` and `indices`, and of what else it has. */
export function particleMesh(
    positions: Float32Array, indices: Uint32Array, normals: Float32Array | null = null, uvs: Float32Array | null = null, colors: Float32Array | null = null,
): MvParticleMesh {
    const areas = new Float64Array(indices.length / 3);
    let sum = 0;
    for (let t = 0; t < areas.length; t++) {
        const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
        const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
        const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
        sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
        areas[t] = sum;
    }
    return { positions, normals, uvs, colors, indices, areas };
}

/** A shape module that is on. */
export interface MvParticleShape {
    readonly type: number;
    /** Whether the player emits from the shape; otherwise from its middle, in any direction. */
    readonly known: boolean;
    readonly radius: MvShapeSpread;
    readonly arc: MvShapeSpread;
    /** How much of the radius particles start within, from the outside: 0 for the surface alone, 1 for all of the shape. */
    readonly radiusThickness: number;
    /** The angle of a cone, in radians, and how long it is. */
    readonly angle: number;
    readonly length: number;
    /** The radius of the ring of a donut. */
    readonly donutRadius: number;
    readonly position: readonly [number, number, number];
    /** Unity's rotation of the shape as a quaternion: x, y, z, w. */
    readonly rotation: readonly [number, number, number, number];
    readonly scale: readonly [number, number, number];
    readonly randomDirection: number;
    readonly sphericalDirection: number;
    readonly randomPosition: number;
    /** The mesh the module names (`m_Mesh`), as the document stores the reference; null for none. */
    readonly meshRef: unknown;
    /**
     * The renderer of a shape of a mesh renderer (`m_MeshRenderer`), by the path of its node in the
     * scene; null for any other shape, or one that names none. Its mesh is the player's to give the
     * shape (`mesh`).
     */
    readonly rendererRef: string | null;
    /** The mesh particles start on, once the player has read it; null until then. */
    mesh: MvParticleMesh | null;
    /** Where on the mesh (`MV_MESH_*`), and how a vertex or an edge is chosen, as a place along all of them. */
    readonly placement: number;
    readonly meshSpawn: MvShapeSpread;
    /** How far out along its normal from the mesh a particle starts. */
    readonly normalOffset: number;
    /** Whether a particle takes on the colour of the mesh where it starts. */
    readonly useMeshColors: boolean;
}

interface StoredVector {
    x?: unknown;
    y?: unknown;
    z?: unknown;
}

function readVector(stored: unknown, fallback: number): [number, number, number] {
    const value = (stored ?? {}) as StoredVector;
    return [documentNumber(value.x ?? fallback), documentNumber(value.y ?? fallback), documentNumber(value.z ?? fallback)];
}

const DEGREES = Math.PI / 180;

/** Unity's `Quaternion.Euler`, in degrees: about z first, then x, then y. */
export function unityEuler(x: number, y: number, z: number): [number, number, number, number] {
    const hx = x * DEGREES / 2, hy = y * DEGREES / 2, hz = z * DEGREES / 2;
    const sx = Math.sin(hx), cx = Math.cos(hx), sy = Math.sin(hy), cy = Math.cos(hy), sz = Math.sin(hz), cz = Math.cos(hz);
    // y * x * z
    return [
        cy * sx * cz + sy * cx * sz,
        sy * cx * cz - cy * sx * sz,
        cy * cx * sz - sy * sx * cz,
        cy * cx * cz + sy * sx * sz,
    ];
}

/** Turns `v` by the quaternion `q` (x, y, z, w), in place. */
export function rotateByQuaternion(q: readonly number[], v: Float64Array | number[], offset = 0): void {
    const [qx, qy, qz, qw] = q;
    const x = v[offset], y = v[offset + 1], z = v[offset + 2];
    // t = 2 q × v; v + w t + q × t
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    v[offset] = x + qw * tx + (qy * tz - qz * ty);
    v[offset + 1] = y + qw * ty + (qz * tx - qx * tz);
    v[offset + 2] = z + qw * tz + (qx * ty - qy * tx);
}

function readSpread(stored: unknown, scale: number): MvShapeSpread {
    const value = (stored ?? {}) as { value?: unknown; mode?: number; spread?: unknown; speed?: unknown };
    return {
        value: documentNumber(value.value ?? 0) * scale,
        mode: value.mode ?? SPREAD_RANDOM,
        spread: documentNumber(value.spread ?? 0),
        speed: readMinMaxCurve(value.speed, 1),
    };
}

/**
 * The path of the node of a renderer a document refers to (`{"$ref": {"node", "class"}}`); null for
 * none, and for one of another scene of the file (`{"$ref": {"scene", "node"}}`) or of no node the
 * player reads, which `readParticleSystem` notes.
 */
export function rendererPath(stored: unknown): string | null {
    const ref = (stored as { $ref?: { node?: unknown; scene?: unknown } } | null | undefined)?.$ref;
    return ref && typeof ref.node === "string" && ref.scene === undefined ? ref.node : null;
}

/** The shape module of a component document; null where it is off, or absent, which is the same. */
export function readParticleShape(stored: unknown): MvParticleShape | null {
    const value = stored as (Record<string, unknown> & { enabled?: boolean; type?: number }) | null | undefined;
    if (!value || value.enabled === false) return null;
    const type = value.type ?? MV_SHAPE_CONE;
    const [rx, ry, rz] = readVector(value.m_Rotation, 0);
    const radius = readSpread(value.radius, 1);
    return {
        type,
        known: SHAPES.has(type),
        radius,
        arc: readSpread(value.arc, DEGREES),
        radiusThickness: documentNumber(value.radiusThickness ?? 1),
        angle: documentNumber(value.angle ?? 25) * DEGREES,
        length: documentNumber(value.length ?? 5),
        donutRadius: documentNumber(value.donutRadius ?? 0.2),
        position: readVector(value.m_Position, 0),
        rotation: unityEuler(rx, ry, rz),
        scale: readVector(value.m_Scale, 1),
        randomDirection: documentNumber(value.randomDirectionAmount ?? 0),
        sphericalDirection: documentNumber(value.sphericalDirectionAmount ?? 0),
        randomPosition: documentNumber(value.randomPositionAmount ?? 0),
        meshRef: type === MV_SHAPE_MESH ? value.m_Mesh ?? null : null,
        rendererRef: type === MV_SHAPE_MESH_RENDERER ? rendererPath(value.m_MeshRenderer) : null,
        mesh: null,
        placement: (value.placementMode as number | undefined) ?? MV_MESH_VERTEX,
        meshSpawn: readSpread(value.m_MeshSpawn, 1),
        normalOffset: documentNumber(value.m_MeshNormalOffset ?? 0),
        useMeshColors: value.m_UseMeshColors !== false,
    };
}

/** The random numbers a particle starts with, by what each is for: each from 0 to 1. */
export type MvShapeRandom = (purpose: number) => number;

/** What else the place of a particle may depend on: the time it starts, in seconds of its system, and where it comes in its burst, from 0 to 1. */
export interface MvShapeMoment {
    time: number;
    spread: number;
}

/** What the random numbers of a shape are for (`MvShapeRandom`); the particle system's own come after these. */
export const MV_SHAPE_RANDOMS = 8;
const R_PLACE = 0, R_DIRECTION_Z = 1, R_DIRECTION_TURN = 2, R_RADIUS = 3, R_ALONG = 4, R_FACE = 5, R_JITTER = 6, R_SCATTER = 7;

/** A place from 0 to 1 along an arc or an edge, as `spread` chooses it. */
function along(spread: MvShapeSpread, random: number, moment: MvShapeMoment): number {
    let u: number;
    const turns = (): number => moment.time * evaluateMinMax(spread.speed, 0, 0.5);
    switch (spread.mode) {
        case SPREAD_LOOP:
            u = turns() - Math.floor(turns());
            break;
        case SPREAD_PING_PONG: {
            const t = turns() - Math.floor(turns() / 2) * 2;
            u = t > 1 ? 2 - t : t;
            break;
        }
        case SPREAD_BURST:
            u = moment.spread;
            break;
        default:
            u = random;
    }
    if (spread.spread > 0) u = Math.floor(u / spread.spread) * spread.spread;
    return u;
}

/** How far out from the middle a particle starts, from 0 to 1, for a shape of `dimensions` dimensions, with its thickness. */
function radial(thickness: number, random: number, dimensions: number): number {
    const inner = Math.pow(Math.max(1 - thickness, 0), dimensions);
    return Math.pow(inner + (1 - inner) * random, 1 / dimensions);
}

/** A direction from two random numbers, any of all of them alike, into `out`. */
function anyDirection(z: number, turn: number, out: Float64Array | number[], offset = 0): void {
    const cz = 2 * z - 1, around = 2 * Math.PI * turn, r = Math.sqrt(Math.max(0, 1 - cz * cz));
    out[offset] = r * Math.cos(around);
    out[offset + 1] = r * Math.sin(around);
    out[offset + 2] = cz;
}

function normalize(v: Float64Array | number[], offset = 0): void {
    const length = Math.hypot(v[offset], v[offset + 1], v[offset + 2]);
    if (length > 0) for (let i = 0; i < 3; i++) v[offset + i] /= length;
}

const scratch = new Float64Array(3);

/** Adds `weight` of the channel of `size` numbers a vertex of the vertex `at` to `out` from `offset` on. */
function addVertex(channel: Float32Array, size: number, at: number, weight: number, out: Float64Array, offset: number): void {
    for (let i = 0; i < size; i++) out[offset + i] += channel[at * size + i] * weight;
}

/** The vertices of a mesh a particle starts between, up to three, and the weight of each. */
const corner = new Uint32Array(3);
const weight = new Float64Array(3);

/**
 * Where on `mesh` a particle starts, into `position`; the direction of the mesh's normals there,
 * into `direction`; and the mesh's colour there, into `color`, where the mesh has colours and
 * the shape gives them.
 */
function emitFromMesh(
    shape: MvParticleShape, mesh: MvParticleMesh, random: MvShapeRandom, moment: MvShapeMoment, position: Float64Array, direction: Float64Array,
    color: Float64Array | null,
): void {
    const indices = mesh.indices, triangles = mesh.areas.length;
    const vertices = mesh.positions.length / 3;
    let count = 1;
    corner.fill(0);
    weight.fill(0);
    weight[0] = 1;
    if (shape.placement === MV_MESH_TRIANGLE && triangles > 0) {
        // A triangle in proportion to its area, and a place within it.
        const target = random(R_FACE) * mesh.areas[triangles - 1];
        let low = 0, high = triangles - 1;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (mesh.areas[middle] < target) low = middle + 1;
            else high = middle;
        }
        let s = random(R_ALONG), t = random(R_RADIUS);
        if (s + t > 1) {
            s = 1 - s;
            t = 1 - t;
        }
        corner.set(indices.subarray(low * 3, low * 3 + 3));
        weight[0] = 1 - s - t;
        weight[1] = s;
        weight[2] = t;
        count = 3;
    } else if (shape.placement === MV_MESH_EDGE && triangles > 0) {
        // The edges of the triangles one after another, and a place along all of them.
        const place = along(shape.meshSpawn, random(R_PLACE), moment) * triangles * 3;
        const edge = Math.min(Math.floor(place), triangles * 3 - 1), t = Math.min(place - edge, 1);
        const triangle = Math.floor(edge / 3), side = edge % 3;
        corner[0] = indices[triangle * 3 + side];
        corner[1] = indices[triangle * 3 + (side + 1) % 3];
        weight[0] = 1 - t;
        weight[1] = t;
        count = 2;
    } else if (vertices > 0) {
        corner[0] = Math.min(Math.floor(along(shape.meshSpawn, random(R_PLACE), moment) * vertices), vertices - 1);
    } else {
        return;
    }
    direction.fill(0);
    for (let i = 0; i < count; i++) {
        addVertex(mesh.positions, 3, corner[i], weight[i], position, 0);
        if (mesh.normals) addVertex(mesh.normals, 3, corner[i], weight[i], direction, 0);
    }
    if (Math.hypot(direction[0], direction[1], direction[2]) < 1e-9) anyDirection(random(R_DIRECTION_Z), random(R_DIRECTION_TURN), direction);
    else normalize(direction);
    for (let i = 0; i < 3; i++) position[i] += direction[i] * shape.normalOffset;
    if (color && mesh.colors && shape.useMeshColors) {
        color.fill(0);
        for (let i = 0; i < count; i++) addVertex(mesh.colors, 4, corner[i], weight[i], color, 0);
    }
}

/**
 * Where a particle starts in the space of its system, and the direction it starts in, into
 * `position` and `direction` (3 numbers each, Unity's). Without a shape module it starts at the
 * middle of the system, along +z. A shape of a mesh with colours the particles take on writes
 * the colour where it starts into `color`, where one is given; it is left as it is otherwise.
 */
export function emitFromShape(
    shape: MvParticleShape | null, random: MvShapeRandom, moment: MvShapeMoment, position: Float64Array, direction: Float64Array, color: Float64Array | null = null,
): void {
    position.fill(0);
    direction[0] = 0;
    direction[1] = 0;
    direction[2] = 1;
    if (!shape) return;
    const thickness = shape.radiusThickness;
    switch (shape.known ? shape.type : shape.mesh ? MV_SHAPE_MESH : -1) {
        case MV_SHAPE_MESH:
            emitFromMesh(shape, shape.mesh!, random, moment, position, direction, color);
            break;
        case MV_SHAPE_SPHERE:
        case MV_SHAPE_HEMISPHERE: {
            anyDirection(random(R_DIRECTION_Z), random(R_DIRECTION_TURN), direction);
            if (shape.type === MV_SHAPE_HEMISPHERE) direction[2] = Math.abs(direction[2]);
            const r = shape.radius.value * radial(thickness, random(R_RADIUS), 3);
            for (let i = 0; i < 3; i++) position[i] = direction[i] * r;
            break;
        }
        case MV_SHAPE_CONE:
        case MV_SHAPE_CONE_VOLUME: {
            const around = shape.arc.value * along(shape.arc, random(R_PLACE), moment);
            const n = radial(thickness, random(R_RADIUS), 2);
            const c = Math.cos(around), s = Math.sin(around);
            position[0] = c * n * shape.radius.value;
            position[1] = s * n * shape.radius.value;
            // A particle leans out from the axis as far as it starts from it, up to the angle of the cone.
            const lean = Math.sin(shape.angle) * n;
            direction[0] = c * lean;
            direction[1] = s * lean;
            direction[2] = Math.cos(shape.angle);
            normalize(direction);
            if (shape.type === MV_SHAPE_CONE_VOLUME && direction[2] > 0) {
                const up = shape.length * random(R_ALONG) / direction[2];
                for (let i = 0; i < 3; i++) position[i] += direction[i] * up;
            }
            break;
        }
        case MV_SHAPE_BOX:
            position[0] = random(R_PLACE) - 0.5;
            position[1] = random(R_ALONG) - 0.5;
            position[2] = random(R_RADIUS) - 0.5;
            break;
        case MV_SHAPE_BOX_SHELL:
        case MV_SHAPE_BOX_EDGE: {
            const [sx, sy, sz] = shape.scale.map(Math.abs);
            // A face, or an edge, in proportion to its size once the box is scaled.
            const sizes = shape.type === MV_SHAPE_BOX_SHELL ? [sy * sz, sx * sz, sx * sy] : [sx, sy, sz];
            const total = sizes[0] + sizes[1] + sizes[2];
            const pick = random(R_FACE) * (total > 0 ? total : 3);
            const axis = pick < (total > 0 ? sizes[0] : 1) ? 0 : pick < (total > 0 ? sizes[0] + sizes[1] : 2) ? 1 : 2;
            const side = (u: number): number => (u < 0.5 ? -0.5 : 0.5);
            const free = [random(R_PLACE) - 0.5, random(R_ALONG) - 0.5, random(R_RADIUS) - 0.5];
            if (shape.type === MV_SHAPE_BOX_SHELL) {
                // On a face across the axis.
                for (let i = 0; i < 3; i++) position[i] = i === axis ? side(random(R_JITTER)) : free[i];
            } else {
                // On an edge along the axis.
                const turn = random(R_JITTER);
                const others = [0, 1, 2].filter(i => i !== axis);
                position[axis] = free[axis];
                position[others[0]] = side(turn < 0.5 ? turn * 2 : turn * 2 - 1);
                position[others[1]] = side(turn);
            }
            break;
        }
        case MV_SHAPE_CIRCLE: {
            const around = shape.arc.value * along(shape.arc, random(R_PLACE), moment);
            const r = shape.radius.value * radial(thickness, random(R_RADIUS), 2);
            direction[0] = Math.cos(around);
            direction[1] = Math.sin(around);
            direction[2] = 0;
            position[0] = direction[0] * r;
            position[1] = direction[1] * r;
            break;
        }
        case MV_SHAPE_EDGE:
            position[0] = shape.radius.value * (2 * along(shape.radius, random(R_PLACE), moment) - 1);
            direction[1] = 1;
            direction[2] = 0;
            break;
        case MV_SHAPE_DONUT: {
            const around = shape.arc.value * along(shape.arc, random(R_PLACE), moment);
            const tube = 2 * Math.PI * random(R_ALONG);
            const r = shape.donutRadius * radial(thickness, random(R_RADIUS), 2);
            const c = Math.cos(around), s = Math.sin(around);
            // Out from the middle of the ring's tube.
            direction[0] = c * Math.cos(tube);
            direction[1] = s * Math.cos(tube);
            direction[2] = Math.sin(tube);
            position[0] = c * shape.radius.value + direction[0] * r;
            position[1] = s * shape.radius.value + direction[1] * r;
            position[2] = direction[2] * r;
            break;
        }
        case MV_SHAPE_RECTANGLE:
            position[0] = random(R_PLACE) - 0.5;
            position[1] = random(R_ALONG) - 0.5;
            break;
        default:
            anyDirection(random(R_DIRECTION_Z), random(R_DIRECTION_TURN), direction);
    }
    if (shape.randomPosition > 0) {
        anyDirection(random(R_JITTER), random(R_SCATTER), scratch);
        const r = shape.randomPosition * Math.cbrt(random(R_FACE));
        for (let i = 0; i < 3; i++) position[i] += scratch[i] * r;
    }
    if (shape.sphericalDirection > 0) {
        scratch.set(position);
        normalize(scratch);
        for (let i = 0; i < 3; i++) direction[i] += (scratch[i] - direction[i]) * shape.sphericalDirection;
        normalize(direction);
    }
    if (shape.randomDirection > 0) {
        anyDirection(random(R_SCATTER), random(R_JITTER), scratch);
        for (let i = 0; i < 3; i++) direction[i] += (scratch[i] - direction[i]) * shape.randomDirection;
        normalize(direction);
    }
    for (let i = 0; i < 3; i++) position[i] *= shape.scale[i];
    rotateByQuaternion(shape.rotation, position);
    rotateByQuaternion(shape.rotation, direction);
    for (let i = 0; i < 3; i++) position[i] += shape.position[i];
}
