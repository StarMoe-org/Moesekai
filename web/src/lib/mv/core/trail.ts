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
 * evenly apart, or repeated at each (`MV_TRAIL_STRETCH`…). The band bends sharply at each place
 * and ends square, unless a trail renderer asks for rounded corners and caps
 * (`numCornerVertices`, `numCapVertices`, `trailStripRounded`).
 *
 * Where a thing has been is kept as it goes (`MvTrailHistory`): a new place each time it has gone
 * the least distance on from the last one kept, the places dropped as they grow older than the
 * trail lasts. The tail is taken where the line was as long ago as the trail lasts, between the
 * last place kept that is younger and the one before it, so that the trail shortens smoothly
 * rather than a place at a time.
 */
import { mvHypot3 } from "./hypot.ts";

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
        length += mvHypot3(data[b] - data[a], data[b + 1] - data[a + 1], data[b + 2] - data[a + 2]);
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
    const view = alignment === MV_TRAIL_VIEW, facingX = facing[0], facingY = facing[1], facingZ = facing[2];
    // The side the band goes out to, kept from one place to the next.
    let sideX = 0, sideY = 1, sideZ = 0;
    for (let i = 0; i < count; i++) {
        const at = (start + i) * MV_TRAIL_POINT;
        const before = (start + Math.max(i - 1, 0)) * MV_TRAIL_POINT, after = (start + Math.min(i + 1, count - 1)) * MV_TRAIL_POINT;
        const tx = data[after] - data[before], ty = data[after + 1] - data[before + 1], tz = data[after + 2] - data[before + 2];
        const sx = view ? data[at] - facingX : facingX, sy = view ? data[at + 1] - facingY : facingY, sz = view ? data[at + 2] - facingZ : facingZ;
        // Across the way the line goes and the way it is seen; where those are one, as at the place before.
        const x = sy * tz - sz * ty, y = sz * tx - sx * tz, z = sx * ty - sy * tx;
        const length = mvHypot3(x, y, z);
        if (length > 1e-12) {
            sideX = x / length;
            sideY = y / length;
            sideZ = z / length;
            sided = true;
        } else if (!sided) {
            sideX = 0;
            sideY = 1;
            sideZ = 0;
        }
        const half = data[at + MV_TRAIL_WIDTH] / 2;
        // Unity gives a trail its colour in bytes.
        const red = Math.min(Math.max(data[at + MV_TRAIL_COLOR], 0), 1), green = Math.min(Math.max(data[at + MV_TRAIL_COLOR + 1], 0), 1);
        const blue = Math.min(Math.max(data[at + MV_TRAIL_COLOR + 2], 0), 1), alpha = Math.min(Math.max(data[at + MV_TRAIL_COLOR + 3], 0), 1);
        const u = data[at + MV_TRAIL_U];
        for (let edge = 0; edge < 2; edge++) {
            const v = base + i * 2 + edge, sign = edge === 0 ? 1 : -1;
            const px = data[at] + sideX * half * sign, py = data[at + 1] + sideY * half * sign, pz = data[at + 2] + sideZ * half * sign;
            positions[v * 3] = px;
            positions[v * 3 + 1] = py;
            positions[v * 3 + 2] = pz;
            widen(px, py, pz);
            colors[v * 4] = red;
            colors[v * 4 + 1] = green;
            colors[v * 4 + 2] = blue;
            colors[v * 4 + 3] = alpha;
            uvs[v * 2] = u;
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

const roundSeen = new Float64Array(3), roundBefore = new Float64Array(3), roundAfter = new Float64Array(3), roundSide = new Float64Array(3);
const roundOut = new Float64Array(3), roundDirection = new Float64Array(3);
let roundSegments = new Float64Array(64 * 3);
/** The vertices, for each place, that the band before it ends at and the band after it starts at: the one on the side `+`, then the one on `-`. */
let roundEnds = new Int32Array(64 * 4);
const roundRing: number[] = [];
const UP = [0, 1, 0];

/**
 * Adds to `mesh` the band of a trail as `trailStrip` does, with Unity's rounded corners and caps
 * (`LineRenderer.numCornerVertices`, `numCapVertices`) where `corners` or `caps` is more than 0.
 *
 * Unity's own way of making them is not published; what is made here follows what its manual
 * says they look like, and every choice of it is an assumption:
 * - at each place between two others where the line turns, the band before the place ends across
 *   its own way and the band after starts across its own, both on the outer side of the turn, and
 *   the gap between them is filled by a fan of `corners` vertices more on an arc of half the
 *   width about the place, from the vertex on the inner side, which the two bands share and which
 *   lies where `trailStrip` puts it. A place where the line does not turn (less than about a
 *   hundredth of a degree) gets no corner, nor one where it turns right back. The vertices of the arc take the place's colour and its
 *   u, and the v of the outer side;
 * - at the head and at the tail, a half disc of half the width about the end, out beyond it, of
 *   `caps` vertices on its arc between the band's two vertices there, fanned from a vertex at the
 *   end itself. They take the end's colour and its u; across the band, the v of the place they
 *   are across from (the middle of the texture at the end itself).
 * Each triangle faces the way those of the band do.
 */
export function trailStripRounded(
    data: Float64Array, start: number, count: number, alignment: number, facing: ArrayLike<number>, scaleV: number, corners: number, caps: number,
    mesh: MvTrailMesh, widen: (x: number, y: number, z: number) => void,
): void {
    if (count < 2) return;
    corners = Math.max(Math.floor(corners), 0);
    caps = Math.max(Math.floor(caps), 0);
    growTrailMesh(mesh, count * 2 + Math.max(count - 2, 0) * (corners + 1) + 2 * (caps + 1), (count - 1) * 6 + Math.max(count - 2, 0) * (corners + 1) * 3 + 2 * (caps + 1) * 3);
    if (roundSegments.length < count * 3) roundSegments = new Float64Array(count * 6);
    if (roundEnds.length < count * 4) roundEnds = new Int32Array(count * 8);
    const segments = roundSegments, ends = roundEnds;
    // The way each piece of the line goes, from one place to the next; a piece of no length goes the way of the nearest that has one.
    let found = -1;
    for (let j = 0; j < count - 1; j++) {
        const a = (start + j) * MV_TRAIL_POINT, b = a + MV_TRAIL_POINT;
        const x = data[b] - data[a], y = data[b + 1] - data[a + 1], z = data[b + 2] - data[a + 2];
        const length = mvHypot3(x, y, z);
        if (length > 1e-12) {
            segments[j * 3] = x / length;
            segments[j * 3 + 1] = y / length;
            segments[j * 3 + 2] = z / length;
            if (found < 0) for (let k = 0; k < j; k++) segments.copyWithin(k * 3, j * 3, j * 3 + 3);
            found = j;
        } else if (found >= 0) {
            segments.copyWithin(j * 3, found * 3, found * 3 + 3);
        }
    }
    const { positions, colors, uvs, indices } = mesh;
    let vertex = mesh.vertices, next = mesh.indexCount;
    const put = (place: number, x: number, y: number, z: number, v: number): number => {
        const at = (start + place) * MV_TRAIL_POINT;
        positions[vertex * 3] = x;
        positions[vertex * 3 + 1] = y;
        positions[vertex * 3 + 2] = z;
        widen(x, y, z);
        for (let c = 0; c < 4; c++) colors[vertex * 4 + c] = Math.min(Math.max(data[at + MV_TRAIL_COLOR + c], 0), 1);
        uvs[vertex * 2] = data[at + MV_TRAIL_U];
        uvs[vertex * 2 + 1] = v;
        return vertex++;
    };
    // A triangle wound as the band's are: (b - a) × (c - b) along the way the place is seen.
    const triangle = (a: number, b: number, c: number): void => {
        const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
        const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
        const wx = positions[c * 3] - positions[b * 3], wy = positions[c * 3 + 1] - positions[b * 3 + 1], wz = positions[c * 3 + 2] - positions[b * 3 + 2];
        const along = (uy * wz - uz * wy) * roundSeen[0] + (uz * wx - ux * wz) * roundSeen[1] + (ux * wy - uy * wx) * roundSeen[2];
        indices[next++] = a;
        indices[next++] = along < 0 ? c : b;
        indices[next++] = along < 0 ? b : c;
    };
    const fan = (centre: number, ring: readonly number[]): void => {
        for (let k = 0; k + 1 < ring.length; k++) triangle(centre, ring[k], ring[k + 1]);
    };
    let sided = false;
    for (let i = 0; i < count; i++) {
        const at = (start + i) * MV_TRAIL_POINT;
        const px = data[at], py = data[at + 1], pz = data[at + 2], half = data[at + MV_TRAIL_WIDTH] / 2;
        for (let k = 0; k < 3; k++) roundSeen[k] = alignment === MV_TRAIL_VIEW ? data[at + k] - facing[k] : facing[k];
        // Across the way the line goes about the place and the way it is seen, as `trailStrip` has it.
        const before = (start + Math.max(i - 1, 0)) * MV_TRAIL_POINT, after = (start + Math.min(i + 1, count - 1)) * MV_TRAIL_POINT;
        for (let k = 0; k < 3; k++) roundDirection[k] = data[after + k] - data[before + k];
        // Where those are one, as at the place before.
        if (across(roundSeen, roundDirection, roundSide)) sided = true;
        else if (!sided) roundSide.set(UP);
        let turned = false;
        if (corners > 0 && i > 0 && i < count - 1 && found >= 0) {
            roundDirection.set(segments.subarray((i - 1) * 3, i * 3));
            const hasBefore = across(roundSeen, roundDirection, roundBefore);
            roundDirection.set(segments.subarray(i * 3, i * 3 + 3));
            const hasAfter = across(roundSeen, roundDirection, roundAfter);
            const cos = roundBefore[0] * roundAfter[0] + roundBefore[1] * roundAfter[1] + roundBefore[2] * roundAfter[2];
            const angle = Math.acos(Math.min(Math.max(cos, -1), 1));
            // A line that turns right back has no outer side to round.
            if (hasBefore && hasAfter && angle > 2e-4 && angle < Math.PI - 2e-4) {
                turned = true;
                // The line turns towards the side its piece after goes along: the outer side is the other.
                const towards = roundDirection[0] * roundBefore[0] + roundDirection[1] * roundBefore[1] + roundDirection[2] * roundBefore[2];
                const outer = towards > 0 ? -1 : 1;
                const inner = put(i, px - roundSide[0] * half * outer, py - roundSide[1] * half * outer, pz - roundSide[2] * half * outer, outer > 0 ? 0 : scaleV);
                const v = outer > 0 ? scaleV : 0;
                roundRing.length = 0;
                const sin = Math.sin(angle);
                for (let k = 0; k <= corners + 1; k++) {
                    const s = k / (corners + 1);
                    const wb = Math.sin((1 - s) * angle) / sin, wa = Math.sin(s * angle) / sin;
                    const dx = (roundBefore[0] * wb + roundAfter[0] * wa) * outer, dy = (roundBefore[1] * wb + roundAfter[1] * wa) * outer, dz = (roundBefore[2] * wb + roundAfter[2] * wa) * outer;
                    roundRing.push(put(i, px + dx * half, py + dy * half, pz + dz * half, v));
                }
                fan(inner, roundRing);
                const plusBefore = outer > 0 ? roundRing[0] : inner, minusBefore = outer > 0 ? inner : roundRing[0];
                const plusAfter = outer > 0 ? roundRing[corners + 1] : inner, minusAfter = outer > 0 ? inner : roundRing[corners + 1];
                ends[i * 4] = plusBefore;
                ends[i * 4 + 1] = minusBefore;
                ends[i * 4 + 2] = plusAfter;
                ends[i * 4 + 3] = minusAfter;
            }
        }
        if (!turned) {
            const plus = put(i, px + roundSide[0] * half, py + roundSide[1] * half, pz + roundSide[2] * half, scaleV);
            const minus = put(i, px - roundSide[0] * half, py - roundSide[1] * half, pz - roundSide[2] * half, 0);
            ends[i * 4] = ends[i * 4 + 2] = plus;
            ends[i * 4 + 1] = ends[i * 4 + 3] = minus;
        }
        if (caps > 0 && (i === 0 || i === count - 1) && half !== 0 && found >= 0) {
            // Out beyond the end, across the band in the plane it is seen in.
            const piece = (i === 0 ? 0 : count - 2) * 3, sign = i === 0 ? -1 : 1;
            across(roundSide, roundSeen, roundOut);
            const outwards = (roundOut[0] * segments[piece] + roundOut[1] * segments[piece + 1] + roundOut[2] * segments[piece + 2]) * sign;
            if (outwards < 0) for (let k = 0; k < 3; k++) roundOut[k] = -roundOut[k];
            const centre = put(i, px, py, pz, scaleV / 2);
            roundRing.length = 0;
            roundRing.push(ends[i * 4]);
            for (let k = 1; k <= caps; k++) {
                const phi = Math.PI * k / (caps + 1), c = Math.cos(phi), s = Math.sin(phi);
                roundRing.push(put(
                    i, px + (roundSide[0] * c + roundOut[0] * s) * half, py + (roundSide[1] * c + roundOut[1] * s) * half, pz + (roundSide[2] * c + roundOut[2] * s) * half,
                    scaleV * (1 + c) / 2,
                ));
            }
            roundRing.push(ends[i * 4 + 1]);
            fan(centre, roundRing);
        }
    }
    for (let i = 0; i < count - 1; i++) {
        // From one side of a place along to the next and across, as `trailStrip` winds them.
        const plus = ends[i * 4 + 2], minus = ends[i * 4 + 3], nextPlus = ends[(i + 1) * 4], nextMinus = ends[(i + 1) * 4 + 1];
        indices[next++] = minus;
        indices[next++] = nextMinus;
        indices[next++] = nextPlus;
        indices[next++] = minus;
        indices[next++] = nextPlus;
        indices[next++] = plus;
    }
    mesh.vertices = vertex;
    mesh.indexCount = next;
}

/** The unit vector across `seen` and `direction` (`seen` × `direction`), into `out`; false, leaving `out` as it was, where they are one. */
function across(seen: ArrayLike<number>, direction: ArrayLike<number>, out: Float64Array): boolean {
    const x = seen[1] * direction[2] - seen[2] * direction[1], y = seen[2] * direction[0] - seen[0] * direction[2], z = seen[0] * direction[1] - seen[1] * direction[0];
    const length = mvHypot3(x, y, z);
    if (!(length > 1e-12)) return false;
    out[0] = x / length;
    out[1] = y / length;
    out[2] = z / length;
    return true;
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
        const far = last < 0 || mvHypot3(x - places[last * 3], y - places[last * 3 + 1], z - places[last * 3 + 2]) >= this.minVertexDistance;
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
