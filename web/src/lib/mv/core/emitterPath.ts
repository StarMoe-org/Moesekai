/**
 * Where the node of a particle system has been in Unity's world (`MvEmitterPath`), for what its
 * particles take of it: the distance it goes (`particlesByOwnDistance`), the velocity it has as a
 * particle is emitted (`InheritVelocityModule`) and the speed a lifetime goes by
 * (`LifetimeByEmitterSpeedModule`), and, for the trails a system of its own space leaves in the
 * world (`TrailModule.worldSpace`), how it stood as each place of a trail was left (`matrixAt`).
 *
 * Unity knows these from the frames it has played. So does the player while it plays: each frame
 * it keeps how the node stands. After a seek (or a frame that came long after the last) it has no
 * such frames, and poses the instance and what it hangs from at the earlier times again
 * (`MvParticleSystems.seek`), on a grid of a sixtieth of a second (`ownDistanceSeekTimes`), so that
 * the path a seek finds is the one played on that grid. Between two kept places the node is taken
 * to go along a straight line, its matrix between the two numbers by numbers; how fast it goes in
 * a frame is the way it went from the frame before, over the seconds of its system between them,
 * as Unity takes an emitter's velocity from the way its transform moved over the frame.
 */
import { mvHypot3 } from "./hypot.ts";
import { MV_TRAIL_GAP } from "./trail.ts";

/** A system's node's pose in the world, kept as its effect plays: by the time since its clip started, and the system's own time then. */
export class MvEmitterPath {
    /** The times since the effect's clip started of the places kept, rising. */
    readonly times: number[] = [];
    /** The system's own time at each (`particleSystemTime`), rising or standing. */
    readonly own: number[] = [];
    /** The matrix of each, 16 numbers, a column after another (`MvParticleFrame.matrix`). */
    readonly matrices: number[] = [];
    /** The last time kept; NaN for none. */
    time = NaN;
    /** How long ago a place is kept for. */
    readonly seconds: number;
    /** The places `matrixAt` and `matrixAtTime` last found their times after (`between`). */
    private hint = -1;
    private timeHint = -1;

    constructor(seconds: number) {
        this.seconds = seconds;
    }

    /** Whether the path does not go on to `time`: there is none, or time went back, or on too far at once (`MV_TRAIL_GAP`). */
    stale(time: number): boolean {
        return Number.isNaN(this.time) || time < this.time || time - this.time > MV_TRAIL_GAP;
    }

    clear(): void {
        this.times.length = 0;
        this.own.length = 0;
        this.matrices.length = 0;
        this.time = NaN;
    }

    /** Keeps how the node stands at `time`, the system's own time `own`, as `matrix` (16 numbers): one at a time no later than the last is not kept. */
    record(time: number, own: number, matrix: ArrayLike<number>): void {
        if (time <= this.time) return;
        this.times.push(time);
        this.own.push(own);
        for (let i = 0; i < 16; i++) this.matrices.push(matrix[i]);
        this.time = time;
        // The places older than any particle may live, but for the last of them.
        let drop = 0;
        while (drop + 1 < this.times.length && this.times[drop + 1] < time - this.seconds) drop++;
        if (drop > 64 || drop * 2 > this.times.length) {
            this.times.splice(0, drop);
            this.own.splice(0, drop);
            this.matrices.splice(0, drop * 16);
        }
    }

    /** Where the node was at `time` since the clip started, into `out`: along a straight line between the places kept on either side, the first before them, the last after. */
    placeAt(time: number, out: Float64Array): void {
        const n = this.times.length;
        if (n === 0) return;
        const s = between(this.times, time), low = foundLow, high = foundHigh;
        const m = this.matrices;
        for (let i = 0; i < 3; i++) out[i] = m[low * 16 + 12 + i] + (m[high * 16 + 12 + i] - m[low * 16 + 12 + i]) * s;
    }

    /** How the node stood at the system's own time `own`, into `out` (16 numbers): between the two kept on either side, number by number; the first before them, the last after. */
    matrixAt(own: number, out: Float64Array): void {
        const n = this.own.length;
        if (n === 0) return;
        const s = between(this.own, own, this.hint), low = foundLow, high = foundHigh;
        this.hint = low;
        const m = this.matrices;
        const a = low * 16, b = high * 16;
        for (let i = 0; i < 16; i++) out[i] = m[a + i] + (m[b + i] - m[a + i]) * s;
    }

    /** How the node stood at `time` since the clip started, into `out` (16 numbers), as `matrixAt` takes it by the system's own time. */
    matrixAtTime(time: number, out: Float64Array): void {
        const n = this.times.length;
        if (n === 0) return;
        const s = between(this.times, time, this.timeHint), low = foundLow, high = foundHigh;
        this.timeHint = low;
        const m = this.matrices;
        const a = low * 16, b = high * 16;
        for (let i = 0; i < 16; i++) out[i] = m[a + i] + (m[b + i] - m[a + i]) * s;
    }

    /**
     * How fast the node went at the system's own time `own`, and which way, in units a second of
     * the system, into `out` (3 numbers): the way it went over the frame kept that holds that time
     * (the first after the one before it), over the system's seconds of that frame. None before the
     * second place kept, after the last, and over a frame in which the system did not play on.
     */
    velocityAt(own: number, out: Float64Array): void {
        out[0] = out[1] = out[2] = 0;
        const times = this.own, n = times.length;
        if (n < 2 || !(own > times[0]) || own > times[n - 1]) return;
        // The first kept at or after it.
        let low = 0, high = n - 1;
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (times[middle] < own) low = middle;
            else high = middle;
        }
        const seconds = times[high] - times[high - 1];
        if (!(seconds > 0)) return;
        const m = this.matrices, a = (high - 1) * 16 + 12, b = high * 16 + 12;
        for (let i = 0; i < 3; i++) out[i] = (m[b + i] - m[a + i]) / seconds;
    }

    /** How fast the node went at the system's own time `own` (`velocityAt`), in units a second of the system. */
    speedAt(own: number): number {
        this.velocityAt(own, speedScratch);
        return mvHypot3(speedScratch[0], speedScratch[1], speedScratch[2]);
    }
}

const speedScratch = new Float64Array(3);
/** The two places `between` found last. */
let foundLow = 0, foundHigh = 0;

/**
 * How far between the two places of the rising `times` on either side of `time` it is, those two
 * into `foundLow` and `foundHigh`: the first twice before them, the last twice after. Between them,
 * the first is the last place at or before `time`, whichever way it is found: on from the place
 * `hint` found the last time (the particles of a system ask for times near each other one after
 * another), then between the last two places (most ask for the time of now), and otherwise by
 * halves.
 */
function between(times: readonly number[], time: number, hint = -1): number {
    const n = times.length;
    let low = 0, high = n - 1;
    if (time <= times[0]) high = 0;
    else if (time >= times[n - 1]) low = high = n - 1;
    else if (hint >= 0 && hint < n - 1 && times[hint] <= time) {
        // On from the place found last, a few places at most: a particle stepped on asks for one time after another.
        let at = hint;
        while (at < hint + 3 && at + 1 < n - 1 && times[at + 1] <= time) at++;
        if (time < times[at + 1]) high = (low = at) + 1;
        else if (times[n - 2] <= time) high = (low = n - 2) + 1;
        else low = at;
    } else if (n >= 2 && times[n - 2] <= time) high = (low = n - 2) + 1;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (times[middle] <= time) low = middle;
        else high = middle;
    }
    const span = times[high] - times[low];
    foundLow = low;
    foundHigh = high;
    return span > 0 ? (time - times[low]) / span : 0;
}
