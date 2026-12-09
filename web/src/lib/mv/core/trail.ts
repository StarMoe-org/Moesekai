/**
 * Trails, as Unity draws them behind a moving thing: the trails of particles (`TrailModule`,
 * `core/particles.ts`) and the trail of a node (`TrailRenderer`, `trails.ts`).
 *
 * A trail is a line of places, from the thing that leaves it (the head) to its end (the tail),
 * each with how wide the trail is there and of which colour. It is drawn as a band along them:
 * at each place two vertices, one to each side of the line, across the way the line goes and the
 * way it is seen from: from the camera (`View`), or along the z axis of the node it is of
 * (`TransformZ`). The texture runs along the band from the head (Unity's u of 0) and across it
 * (v from 0 to 1, times the scale of the texture); along it, it is stretched over the whole length
 * once, tiled by the length in units of the world, spread over the places as though they were
 * evenly apart, or repeated at each (`MV_TRAIL_STRETCH`…). Unity's rounded corners and caps
 * (`numCornerVertices`, `numCapVertices`) are not made: the band bends sharply at each place and
 * ends square.
 *
 * Where a thing has been is kept as it goes (`MvTrailHistory`): a new place each time it has gone
 * the least distance on from the last one kept, the places dropped as they grow older than the
 * trail lasts. The tail is taken where the line was as long ago as the trail lasts, between the
 * last place kept that is younger and the one before it, so that the trail shortens smoothly
 * rather than a place at a time.
 */

/** What a place of a trail is, `MV_TRAIL_POINT` numbers: where it is in Unity's world, how wide the trail is there, its colour, and the texture's u. */
export const MV_TRAIL_POINT = 9;
export const MV_TRAIL_WIDTH = 3, MV_TRAIL_COLOR = 4, MV_TRAIL_U = 8;

/** Unity's ways of laying a texture along a trail (`LineTextureMode`, `ParticleSystemTrailTextureMode`). */
export const MV_TRAIL_STRETCH = 0;
export const MV_TRAIL_TILE = 1;
export const MV_TRAIL_DISTRIBUTE = 2;
export const MV_TRAIL_REPEAT = 3;

/** Unity's ways of facing a trail (`LineAlignment`): the camera, or the z axis of the node. */
export const MV_TRAIL_VIEW = 0;
export const MV_TRAIL_TRANSFORM_Z = 1;

/**
 * Lays the texture along the trail of `count` places in `data` from `start` (`MV_TRAIL_POINT`
 * numbers each, from the head): fills in each place's u as `mode` says, times `scale`, and says
 * in `along` how far along the length each place lies, from 0 at the head to 1 at the tail.
 */
export function trailAlong(data: Float64Array, start: number, count: number, mode: number, scale: number, along: Float64Array): void {
    let length = 0;
    along[0] = 0;
    for (let i = 1; i < count; i++) {
        const a = (start + i - 1) * MV_TRAIL_POINT, b = a + MV_TRAIL_POINT;
        length += Math.hypot(data[b] - data[a], data[b + 1] - data[a + 1], data[b + 2] - data[a + 2]);
        along[i] = length;
    }
    for (let i = 0; i < count; i++) {
        const distance = along[i];
        along[i] = length > 0 ? distance / length : count > 1 ? i / (count - 1) : 0;
        const u = mode === MV_TRAIL_TILE ? distance : mode === MV_TRAIL_DISTRIBUTE ? (count > 1 ? i / (count - 1) : 0) : mode === MV_TRAIL_REPEAT ? i : along[i];
        data[(start + i) * MV_TRAIL_POINT + MV_TRAIL_U] = u * scale;
    }
}

/** The vertices of trails drawn, and the room for them. */
export interface MvTrailMesh {
    positions: Float32Array;
    colors: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    /** How many vertices and indices are written. */
    vertices: number;
    indexCount: number;
}

/** A mesh of trails with room for `vertices` vertices and `indices` indices, of none written. */
export function trailMesh(vertices: number, indices: number): MvTrailMesh {
    return {
        positions: new Float32Array(vertices * 3), colors: new Float32Array(vertices * 4), uvs: new Float32Array(vertices * 2), indices: new Uint32Array(indices),
        vertices: 0, indexCount: 0,
    };
}

/** Gives `mesh` room for `vertices` more vertices and `indices` more indices, keeping what it holds. */
export function growTrailMesh(mesh: MvTrailMesh, vertices: number, indices: number): boolean {
    const needVertices = mesh.vertices + vertices, needIndices = mesh.indexCount + indices;
    if (needVertices * 3 <= mesh.positions.length && needIndices <= mesh.indices.length) return false;
    const grow = <T extends Float32Array | Uint32Array>(old: T, size: number, made: (n: number) => T): T => {
        if (size <= old.length) return old;
        const next = made(Math.max(size, old.length * 2));
        next.set(old);
        return next;
    };
    mesh.positions = grow(mesh.positions, needVertices * 3, n => new Float32Array(n));
    mesh.colors = grow(mesh.colors, needVertices * 4, n => new Float32Array(n));
    mesh.uvs = grow(mesh.uvs, needVertices * 2, n => new Float32Array(n));
    mesh.indices = grow(mesh.indices, needIndices, n => new Uint32Array(n));
    return true;
}

const tangent = new Float64Array(3), seen = new Float64Array(3), side = new Float64Array(3);

/**
 * Adds to `mesh` the band of the trail of `count` places in `data` from `start` (at least two),
 * seen from the place `facing` (`MV_TRAIL_VIEW`) or along the direction `facing`
 * (`MV_TRAIL_TRANSFORM_Z`), its texture across it to `scaleV`. Each triangle faces the way a
 * particle's square does (`particles.ts`). `widen` is told of each vertex.
 */
export function trailStrip(
    data: Float64Array, start: number, count: number, alignment: number, facing: ArrayLike<number>, scaleV: number, mesh: MvTrailMesh,
    widen: (x: number, y: number, z: number) => void,
): void {
    if (count < 2) return;
    growTrailMesh(mesh, count * 2, (count - 1) * 6);
    const { positions, colors, uvs, indices } = mesh;
    const base = mesh.vertices;
    let sided = false;
    for (let i = 0; i < count; i++) {
        const at = (start + i) * MV_TRAIL_POINT;
        const before = (start + Math.max(i - 1, 0)) * MV_TRAIL_POINT, after = (start + Math.min(i + 1, count - 1)) * MV_TRAIL_POINT;
        for (let k = 0; k < 3; k++) {
            tangent[k] = data[after + k] - data[before + k];
            seen[k] = alignment === MV_TRAIL_VIEW ? data[at + k] - facing[k] : facing[k];
        }
        // Across the way the line goes and the way it is seen; where those are one, as at the place before.
        const x = seen[1] * tangent[2] - seen[2] * tangent[1], y = seen[2] * tangent[0] - seen[0] * tangent[2], z = seen[0] * tangent[1] - seen[1] * tangent[0];
        const length = Math.hypot(x, y, z);
        if (length > 1e-12) {
            side[0] = x / length;
            side[1] = y / length;
            side[2] = z / length;
            sided = true;
        } else if (!sided) {
            side[0] = 0;
            side[1] = 1;
            side[2] = 0;
        }
        const half = data[at + MV_TRAIL_WIDTH] / 2;
        for (let edge = 0; edge < 2; edge++) {
            const v = base + i * 2 + edge, sign = edge === 0 ? 1 : -1;
            const px = data[at] + side[0] * half * sign, py = data[at + 1] + side[1] * half * sign, pz = data[at + 2] + side[2] * half * sign;
            positions[v * 3] = px;
            positions[v * 3 + 1] = py;
            positions[v * 3 + 2] = pz;
            widen(px, py, pz);
            // Unity gives a trail its colour in bytes.
            for (let c = 0; c < 4; c++) colors[v * 4 + c] = Math.min(Math.max(data[at + MV_TRAIL_COLOR + c], 0), 1);
            uvs[v * 2] = data[at + MV_TRAIL_U];
            uvs[v * 2 + 1] = edge === 0 ? scaleV : 0;
        }
    }
    let next = mesh.indexCount;
    for (let i = 0; i < count - 1; i++) {
        const a = base + i * 2;
        // From one side of a place along to the next and across, as a square's corners go along its right and up.
        indices[next++] = a + 1;
        indices[next++] = a + 3;
        indices[next++] = a + 2;
        indices[next++] = a + 1;
        indices[next++] = a + 2;
        indices[next++] = a;
    }
    mesh.vertices = base + count * 2;
    mesh.indexCount = next;
}

/** The longest a time may go on from one frame to the next for a trail to go on from where it was; a longer jump is a seek. */
export const MV_TRAIL_GAP = 0.25;

/**
 * Where a moving thing has been over the last `seconds`, as Unity's `TrailRenderer` keeps it: the
 * times and the places in Unity's world, the oldest first.
 */
export class MvTrailHistory {
    readonly seconds: number;
    readonly minVertexDistance: number;
    /** The time of the last place given (`record`); NaN for none. */
    time = NaN;
    private times: number[] = [];
    private places: number[] = [];

    constructor(seconds: number, minVertexDistance: number) {
        this.seconds = seconds;
        this.minVertexDistance = minVertexDistance;
    }

    /** How many places are kept. */
    get count(): number {
        return this.times.length;
    }

    /** Whether the history does not go on to `time`: there is none, or time went back, or on too far at once. */
    stale(time: number): boolean {
        return Number.isNaN(this.time) || time < this.time || time - this.time > MV_TRAIL_GAP;
    }

    clear(): void {
        this.times.length = 0;
        this.places.length = 0;
        this.time = NaN;
    }

    /**
     * Gives where the thing is at `time`: kept where it has gone the least distance on from the
     * last place kept, or there is none; the places older than the trail lasts are dropped, all
     * but the youngest of them, which the tail is taken towards.
     */
    record(time: number, x: number, y: number, z: number): void {
        const { times, places } = this;
        const last = times.length - 1;
        const far = last < 0 || Math.hypot(x - places[last * 3], y - places[last * 3 + 1], z - places[last * 3 + 2]) >= this.minVertexDistance;
        if (far && (last < 0 || time > times[last])) {
            times.push(time);
            places.push(x, y, z);
        }
        this.time = time;
        let old = 0;
        while (old + 1 < times.length && times[old + 1] <= time - this.seconds) old++;
        if (old > 0) {
            times.splice(0, old);
            places.splice(0, old * 3);
        }
    }

    /**
     * Writes the trail at `time` into `data` from `start` (`MV_TRAIL_POINT` numbers a place, the
     * place only): the head where the thing is now (`x`, `y`, `z`), then the places kept younger
     * than the trail lasts, the youngest first, then the tail. Says how many places it wrote, and
     * gives in `ages` how long ago each was.
     */
    points(time: number, x: number, y: number, z: number, data: Float64Array, start: number, ages: Float64Array): number {
        const { times, places } = this;
        const oldest = time - this.seconds;
        writeTrailPlace(data, start, ages, 0, x, y, z, 0);
        let n = 1;
        let youngerTime = time, yx = x, yy = y, yz = z;
        for (let i = times.length - 1; i >= 0; i--) {
            const t = times[i];
            if (t >= time) continue;
            const px = places[i * 3], py = places[i * 3 + 1], pz = places[i * 3 + 2];
            if (t <= oldest) {
                // The tail, between this place and the younger one.
                const s = youngerTime > t ? (oldest - t) / (youngerTime - t) : 0;
                writeTrailPlace(data, start, ages, n++, px + (yx - px) * s, py + (yy - py) * s, pz + (yz - pz) * s, this.seconds);
                break;
            }
            writeTrailPlace(data, start, ages, n++, px, py, pz, time - t);
            youngerTime = t;
            yx = px;
            yy = py;
            yz = pz;
        }
        return n;
    }
}

/** The most places a trail of so many seconds is sought back over (`trailSeekTimes`). */
export const MV_TRAIL_SEEK_STEPS = 60;

/** The most frames of 60 a second between the times a trail is sought back over: fewer than `MV_TRAIL_GAP` makes. */
export const MV_TRAIL_SEEK_EVERY = Math.ceil(MV_TRAIL_GAP * 60) - 1;

/**
 * The times a trail of `seconds` that does not go on to `time` (`MvTrailHistory.stale`) is made
 * anew over, the oldest first: where the thing was as long ago as the trail lasts (but not before
 * `since`, when it started), and on a grid of the frames of a video at 60 a second, every frame for
 * a trail of up to a second and every so many for a longer one (as many as its seconds, rounded
 * up), so that it is sought back over no more than about `MV_TRAIL_SEEK_STEPS` places, but never
 * more than `MV_TRAIL_SEEK_EVERY` frames apart, so that the last of them is near enough to `time`
 * for the trail made anew not to be stale at once; up to before `time`. The grids of trails of different lengths share their frames: each time is a whole
 * number of sixtieths, worked out alike for all.
 */
export function trailSeekTimes(time: number, seconds: number, since = 0): number[] {
    const every = Math.min(Math.max(1, Math.ceil(seconds * 60 / MV_TRAIL_SEEK_STEPS - 1e-9)), MV_TRAIL_SEEK_EVERY);
    const from = Math.max(time - seconds, since);
    const out: number[] = [];
    if (!(from < time)) return out;
    out.push(from);
    for (let k = Math.floor(from * 60 / every) + 1; k * every / 60 < time; k++) if (k * every / 60 > from) out.push(k * every / 60);
    return out;
}

/** Writes the place `n` of a trail (`MvTrailHistory.points`) into `data` from `start`, and how long ago it was into `ages`. */
function writeTrailPlace(data: Float64Array, start: number, ages: Float64Array, n: number, x: number, y: number, z: number, age: number): void {
    const at = (start + n) * MV_TRAIL_POINT;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = z;
    ages[n] = age;
}
