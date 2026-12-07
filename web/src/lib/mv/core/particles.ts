/**
 * Unity's particle systems (`ParticleSystem`) as pure functions of time: which particles a system
 * has alive a given time after it started playing, and where each is, how big, how turned and of
 * which colour, in the system's own space, from the fields a component document stores
 * (sekai-exporter `docs/spec/music-video-effect.md`).
 *
 * The game restarts each system of an effect as its clip starts playing, and lets it play on its
 * own (`core/effect.ts`): a system at a time `t` into its clip is one that has played for `t`
 * seconds. Instead of stepping its particles frame after frame, as Unity does, the player works out
 * each particle from its start: when it was emitted, and from that and its random numbers,
 * everything else. Unity's random numbers are not the player's, so the particles are not Unity's
 * one for one; how many there are, when they are emitted and how they move and change is.
 *
 * A particle is emitted
 * - at the rate of the emission module, Unity's count of what is to be emitted carrying over from
 *   frame to frame and from one loop to the next; a rate that is chosen at random each frame is
 *   taken at the middle of its choice;
 * - in the bursts of the module, with their cycles and their probability;
 * - over the duration of the system, again and again while it loops, after its delay, and as if
 *   it had played a loop already where it is prewarmed.
 *
 * It then moves at its start speed in the direction its shape gives, with the velocity, the force
 * and the gravity the modules give it over its lifetime added up (`MvMinMaxIntegral`). What the
 * modules that act on a particle from one frame to the next do (noise, limits of velocity, orbits,
 * collisions, the emitters below another) is not worked out: the system notes them.
 */
import { documentNumber } from "./curve.ts";
import {
    constantMinMax, evaluateMinMax, evaluateMinMaxGradient, isZeroMinMax, maxOfMinMax, MvMinMaxIntegral, readMinMaxCurve, readMinMaxGradient,
    type MvMinMaxCurve, type MvMinMaxGradient,
} from "./minMax.ts";
import { emitFromShape, MV_SHAPE_RANDOMS, readParticleShape, rotateByQuaternion, unityEuler, type MvParticleShape } from "./particleShape.ts";

/** Unity's simulation spaces (`moveWithTransform`): the system's own, or the world's. */
const SPACE_WORLD = 1;
/** Unity's scaling modes (`scalingMode`): by the whole hierarchy, by the system's own scale alone, by the shape alone. */
export const MV_SCALING_HIERARCHY = 0;
export const MV_SCALING_LOCAL = 1;
export const MV_SCALING_SHAPE = 2;
/** Unity's `Physics.gravity`, which a gravity modifier of 1 gives a particle. */
export const MV_GRAVITY = -9.81;

/** One burst of the emission module. */
interface Burst {
    readonly time: number;
    readonly count: MvMinMaxCurve;
    /** How many times it bursts in a loop; 0 for as many as fit. */
    readonly cycles: number;
    readonly interval: number;
    readonly probability: number;
}

/** The texture sheet animation module (`UVModule`), with a grid of frames. */
export interface MvParticleSheet {
    readonly tilesX: number;
    readonly tilesY: number;
    /** Whether the frames are all of the sheet; otherwise those of one row. */
    readonly wholeSheet: boolean;
    /** The row of a sheet of rows; -1 for one at random. */
    readonly row: number;
    readonly frameOverTime: MvMinMaxCurve;
    readonly startFrame: MvMinMaxCurve;
    readonly cycles: number;
    /** Frames a second where the frames go by at a rate; 0 where they go by over the lifetime. */
    readonly fps: number;
    readonly flipU: number;
    readonly flipV: number;
}

/** What a particle system does, as far as the player works it out. */
export interface MvParticleSystem {
    readonly duration: number;
    readonly looping: boolean;
    readonly prewarm: boolean;
    readonly startDelay: MvMinMaxCurve;
    readonly simulationSpeed: number;
    /** Whether the particles stay where they were emitted in the world, rather than move with the system. */
    readonly worldSpace: boolean;
    readonly scalingMode: number;
    /** The seed of the random numbers; null where the system takes a new one each time it plays. */
    readonly seed: number | null;
    readonly maxParticles: number;
    readonly startLifetime: MvMinMaxCurve;
    readonly startSpeed: MvMinMaxCurve;
    /** The start size along x, y and z; all three the first where the size is not given by axis. */
    readonly startSize: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve];
    readonly size3D: boolean;
    /** The start rotation about x, y and z, in radians; about z alone where it is not given by axis. */
    readonly startRotation: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve];
    readonly rotation3D: boolean;
    /** The part of the particles that turn the other way. */
    readonly flipRotation: number;
    readonly startColor: MvMinMaxGradient;
    readonly gravityModifier: MvMinMaxCurve;
    /** The rate of emission over the system's time; null where it emits nothing at a rate. */
    readonly rate: MvMinMaxIntegral | null;
    readonly bursts: readonly Burst[];
    readonly shape: MvParticleShape | null;
    /** Velocity over lifetime, by axis, and whether in the world's space; the speed modifier multiplies it and the start speed. */
    readonly velocity: { readonly axes: readonly [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral]; readonly worldSpace: boolean } | null;
    readonly speedModifier: number;
    /** Force over lifetime, by axis, and whether in the world's space. */
    readonly force: { readonly axes: readonly [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral]; readonly worldSpace: boolean } | null;
    readonly colorOverLifetime: MvMinMaxGradient | null;
    /** Size over lifetime by axis; all three the first where it is not given by axis. */
    readonly sizeOverLifetime: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] | null;
    /** Rotation over lifetime by axis, in radians a second; about z alone where it is not given by axis. */
    readonly rotationOverLifetime: readonly [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral] | null;
    readonly sheet: MvParticleSheet | null;
    /** The longest a particle may live. */
    readonly maxLifetime: number;
}

/** The modules a component document may store that the player does not work out, by what the notes call them. */
const UNWORKED: ReadonlyArray<readonly [string, string]> = [
    ["NoiseModule", "noise"], ["ClampVelocityModule", "limit velocity"], ["TrailModule", "trails"], ["SubModule", "sub emitters"],
    ["CollisionModule", "collision"], ["InheritVelocityModule", "inherit velocity"], ["CustomDataModule", "custom data"],
    ["ExternalForcesModule", "external forces"], ["LifetimeByEmitterSpeedModule", "lifetime by emitter speed"], ["ColorBySpeedModule", "colour by speed"],
    ["SizeBySpeedModule", "size by speed"], ["RotationBySpeedModule", "rotation by speed"], ["LightsModule", "lights"],
];

type Fields = Record<string, unknown>;

const on = (module: unknown): module is Fields => typeof module === "object" && module !== null && (module as { enabled?: boolean }).enabled !== false;
const number = (value: unknown, fallback: number): number => (value === undefined ? fallback : documentNumber(value));

function axes(module: Fields, names: readonly [string, string, string]): [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral] {
    return [new MvMinMaxIntegral(readMinMaxCurve(module[names[0]])), new MvMinMaxIntegral(readMinMaxCurve(module[names[1]])), new MvMinMaxIntegral(readMinMaxCurve(module[names[2]]))];
}

/**
 * The particle system of the stored fields `fields`. What it does that the player does not work
 * out is told to `note`, once for each thing.
 */
export function readParticleSystem(fields: Fields, note: (what: string) => void): MvParticleSystem {
    const initial = (fields.InitialModule ?? {}) as Fields;
    for (const [module, what] of UNWORKED) if (on(fields[module])) note(what);
    const shapeModule = on(fields.ShapeModule) ? fields.ShapeModule : null;
    if (shapeModule?.alignToDirection === true) note("particles aligned to their start direction");
    const shapeType = shapeModule ? (shapeModule.type as number | undefined) ?? 4 : -1;
    if (shapeType === 6 && !shapeModule!.m_Mesh) note("a shape of no mesh");
    if (shapeType === 13 || shapeType === 14) note("the shape of a renderer");
    if (shapeType === 19 || shapeType === 20) note("the shape of a sprite");

    const emission = on(fields.EmissionModule) ? fields.EmissionModule : null;
    const rateCurve = emission ? readMinMaxCurve(emission.rateOverTime) : constantMinMax(0);
    if (emission && !isZeroMinMax(readMinMaxCurve(emission.rateOverDistance))) note("rate over distance");
    const bursts = ((emission?.m_Bursts ?? []) as Fields[]).slice(0, (emission?.m_BurstCount as number | undefined) ?? Infinity).map(burst => ({
        time: number(burst.time, 0),
        count: readMinMaxCurve(burst.countCurve),
        cycles: (burst.cycleCount as number | undefined) ?? 1,
        interval: number(burst.repeatInterval, 0.01),
        probability: number(burst.probability, 1),
    }));

    const velocityModule = on(fields.VelocityModule) ? fields.VelocityModule : null;
    if (velocityModule) {
        if (["orbitalX", "orbitalY", "orbitalZ"].some(name => !isZeroMinMax(readMinMaxCurve(velocityModule[name])))) note("orbital velocity");
        if (!isZeroMinMax(readMinMaxCurve(velocityModule.radial))) note("radial velocity");
    }
    const speedModifier = velocityModule ? readMinMaxCurve(velocityModule.speedModifier, 1) : constantMinMax(1);
    if (speedModifier.mode !== 0) note("speed modifier over lifetime");
    const forceModule = on(fields.ForceModule) ? fields.ForceModule : null;
    if (forceModule?.randomizePerFrame) note("force at random each frame");

    const sizeModule = on(fields.SizeModule) ? fields.SizeModule : null;
    const sizeCurve = sizeModule ? readMinMaxCurve(sizeModule.curve, 1) : null;
    const sizeOverLifetime = sizeModule && sizeCurve
        ? (sizeModule.separateAxes ? [sizeCurve, readMinMaxCurve(sizeModule.y, 1), readMinMaxCurve(sizeModule.z, 1)] as const : [sizeCurve, sizeCurve, sizeCurve] as const)
        : null;
    const rotationModule = on(fields.RotationModule) ? fields.RotationModule : null;
    const zero = new MvMinMaxIntegral(constantMinMax(0));
    const rotationOverLifetime = rotationModule
        ? (rotationModule.separateAxes ? axes(rotationModule, ["x", "y", "curve"]) : [zero, zero, new MvMinMaxIntegral(readMinMaxCurve(rotationModule.curve))] as const)
        : null;

    const sheetModule = on(fields.UVModule) ? fields.UVModule : null;
    let sheet: MvParticleSheet | null = null;
    if (sheetModule) {
        // Sprites rather than a grid (`mode` 1), and frames by speed (`timeMode` 1), are not worked out.
        if (sheetModule.mode === 1) note("texture sheet of sprites");
        if (sheetModule.timeMode === 1) note("texture sheet by speed");
        sheet = {
            tilesX: Math.max((sheetModule.tilesX as number | undefined) ?? 1, 1),
            tilesY: Math.max((sheetModule.tilesY as number | undefined) ?? 1, 1),
            wholeSheet: (sheetModule.animationType ?? 0) === 0,
            row: sheetModule.rowMode === 1 ? -1 : sheetModule.rowMode === 0 ? (sheetModule.rowIndex as number | undefined) ?? 0 : 0,
            frameOverTime: readMinMaxCurve(sheetModule.frameOverTime),
            startFrame: readMinMaxCurve(sheetModule.startFrame),
            cycles: number(sheetModule.cycles, 1),
            fps: sheetModule.timeMode === 2 ? number(sheetModule.fps, 30) : 0,
            flipU: number(sheetModule.flipU, 0),
            flipV: number(sheetModule.flipV, 0),
        };
        if (sheet.tilesX * sheet.tilesY <= 1 && sheetModule.mode !== 1) sheet = null;
    }

    const looping = fields.looping !== false;
    const startLifetime = readMinMaxCurve(initial.startLifetime, 5);
    const size3D = initial.size3D === true, rotation3D = initial.rotation3D === true;
    const startSize = readMinMaxCurve(initial.startSize, 1);
    const startRotation = readMinMaxCurve(initial.startRotation);
    return {
        duration: Math.max(number(fields.lengthInSec, 5), 0.05),
        looping,
        prewarm: looping && fields.prewarm === true,
        startDelay: readMinMaxCurve(fields.startDelay),
        simulationSpeed: number(fields.simulationSpeed, 1),
        worldSpace: fields.moveWithTransform === SPACE_WORLD,
        scalingMode: (fields.scalingMode as number | undefined) ?? MV_SCALING_LOCAL,
        seed: fields.autoRandomSeed === false ? ((fields.randomSeed as number | undefined) ?? 0) >>> 0 : null,
        maxParticles: Math.max((initial.maxNumParticles as number | undefined) ?? 1000, 0),
        startLifetime,
        startSpeed: readMinMaxCurve(initial.startSpeed, 5),
        startSize: size3D ? [startSize, readMinMaxCurve(initial.startSizeY, 1), readMinMaxCurve(initial.startSizeZ, 1)] : [startSize, startSize, startSize],
        size3D,
        startRotation: rotation3D ? [readMinMaxCurve(initial.startRotationX), readMinMaxCurve(initial.startRotationY), startRotation] : [constantMinMax(0), constantMinMax(0), startRotation],
        rotation3D,
        flipRotation: number(initial.randomizeRotationDirection, 0),
        startColor: readMinMaxGradient(initial.startColor),
        gravityModifier: readMinMaxCurve(initial.gravityModifier),
        rate: isZeroMinMax(rateCurve) ? null : new MvMinMaxIntegral(rateCurve),
        bursts,
        shape: readParticleShape(fields.ShapeModule),
        velocity: velocityModule ? { axes: axes(velocityModule, ["x", "y", "z"]), worldSpace: velocityModule.inWorldSpace === true } : null,
        speedModifier: speedModifier.scalar,
        force: forceModule ? { axes: axes(forceModule, ["x", "y", "z"]), worldSpace: forceModule.inWorldSpace === true } : null,
        colorOverLifetime: on(fields.ColorModule) ? readMinMaxGradient(fields.ColorModule.gradient) : null,
        sizeOverLifetime,
        rotationOverLifetime,
        sheet,
        maxLifetime: Math.max(maxOfMinMax(startLifetime), 0),
    };
}

/** A whole number from whole numbers, alike in none of its bits for any two that differ. */
function mix(h: number): number {
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

/** A key for a particle, or anything else that needs random numbers of its own, from what tells it apart. */
export function particleKey(...parts: number[]): number {
    let h = 0x2545f491;
    for (const part of parts) h = mix(h ^ mix((part | 0) + 0x9e3779b9));
    return h;
}

/** The random number from 0 to 1 that what `key` names has, for `purpose`, in the system of seed `seed`. */
export function particleRandom(seed: number, key: number, purpose: number): number {
    return mix(seed ^ mix(key + Math.imul(purpose + 1, 0x9e3779b9))) / 4294967296;
}

/** What the random numbers of a particle are for, after those of its shape. */
const R_LIFETIME = MV_SHAPE_RANDOMS, R_SPEED = R_LIFETIME + 1, R_SIZE = R_SPEED + 1, R_ROTATION = R_SIZE + 3, R_FLIP_ROTATION = R_ROTATION + 3,
    R_COLOR = R_FLIP_ROTATION + 1, R_GRAVITY = R_COLOR + 1, R_VELOCITY = R_GRAVITY + 1, R_FORCE = R_VELOCITY + 3, R_COLOR_OVER = R_FORCE + 3,
    R_SIZE_OVER = R_COLOR_OVER + 1, R_SPIN = R_SIZE_OVER + 1, R_SHEET_START = R_SPIN + 3, R_SHEET = R_SHEET_START + 1, R_SHEET_ROW = R_SHEET + 1,
    R_FLIP_U = R_SHEET_ROW + 1, R_FLIP_V = R_FLIP_U + 1;
/** The random numbers of the system itself, and of a burst, by the key they have. */
const R_DELAY = 0, R_PROBABILITY = 1, R_COUNT = 2;
/** What a particle is emitted by, in its key. */
const BY_RATE = 0, BY_BURST = 1;
/** The key of the system's own random numbers. */
const SYSTEM_KEY = particleKey(-1);

/** One particle alive at a time. */
export interface MvParticle {
    /** What tells the particle apart from every other of its system, for its random numbers. */
    key: number;
    /** When it was emitted, in seconds of its system, which may be before 0 where the system was prewarmed. */
    birth: number;
    /** The time through the loop it was emitted in, from 0 to 1, over which the system's curves run. */
    loopTime: number;
    /** Where it came in its burst, from 0 to 1; 0 for one emitted at a rate. */
    spread: number;
    age: number;
    lifetime: number;
}

/** The time of the system `time` seconds after it started playing: after its delay, at its speed; below 0 before it starts. */
export function particleSystemTime(system: MvParticleSystem, seed: number, time: number): number {
    // A prewarmed system starts at once.
    const delay = system.prewarm ? 0 : evaluateMinMax(system.startDelay, 0, particleRandom(seed, SYSTEM_KEY, R_DELAY));
    return time * system.simulationSpeed - delay;
}

/** The particles of a system alive at a time (`particlesAlive`), kept from one time to the next. */
export interface MvParticleList {
    /** The time of the system they are of; NaN before the first. */
    time: number;
    /** All that are alive, the earliest emitted first, however many the system holds. */
    readonly all: MvParticle[];
    count: number;
}

/** A list of no particles, of no time yet. */
export function particleList(): MvParticleList {
    return { time: NaN, all: [], count: 0 };
}

/** The particle in `list` at `index`, made where there is none yet. */
function slot(list: MvParticle[], index: number): MvParticle {
    let particle = list[index];
    if (!particle) list[index] = particle = { key: 0, birth: 0, loopTime: 0, spread: 0, age: 0, lifetime: 0 };
    return particle;
}

const sortScratch: MvParticle[] = [];
const byBirth = (a: MvParticle, b: MvParticle): number => a.birth - b.birth;

/** No more particles than this are worked out at a time, whatever a system says. */
const MAX_WORKED = 20000;

/**
 * Brings `list` to the particles of the system of seed `seed` alive `time` seconds after it
 * started playing, the earliest emitted first, and says how many of them the system shows: where
 * it holds fewer, the latest emitted are left out, as it would not have emitted them. A list of
 * an earlier time keeps those still alive and adds those emitted since; one of a later time is
 * worked out anew.
 */
export function particlesAlive(system: MvParticleSystem, seed: number, time: number, list: MvParticleList): number {
    const now = particleSystemTime(system, seed, time);
    const all = list.all;
    if (now < 0) {
        list.time = now;
        list.count = 0;
        return 0;
    }
    const duration = system.duration;
    const start = system.prewarm ? -duration : 0;
    // Those emitted after `after` (all since `from` where nothing is kept) are added; the earlier ones kept that still live.
    const kept = list.time <= now;
    const from = Math.max(start, now - system.maxLifetime);
    const after = kept ? list.time : -Infinity;
    let count = 0;
    if (kept) {
        for (let i = 0; i < list.count; i++) {
            const particle = all[i];
            particle.age = now - particle.birth;
            if (!(particle.age < particle.lifetime)) continue;
            // Moved down over the dead, swapping so that each object stays in the list once.
            if (i !== count) [all[count], all[i]] = [all[i], all[count]];
            count++;
        }
    }
    const firstNew = count;
    // A particle emitted at the rate is new by its number, however its time is reckoned; one of a burst by its time.
    const consider = (key: number, birth: number, loopTime: number, spread: number, counted = false): void => {
        if (birth < from || (!counted && birth <= after) || birth > now || count >= MAX_WORKED) return;
        const lifetime = evaluateMinMax(system.startLifetime, loopTime, particleRandom(seed, key, R_LIFETIME));
        const age = now - birth;
        if (!(age < lifetime)) return;
        const particle = slot(all, count++);
        particle.key = key;
        particle.birth = birth;
        particle.loopTime = loopTime;
        particle.spread = spread;
        particle.age = age;
        particle.lifetime = lifetime;
    };
    const earliest = Math.max(from, after);
    // The loops that emitted what may be new.
    const lastLoop = system.looping ? Math.floor((now - start) / duration) : 0;
    const firstLoop = system.looping ? Math.max(Math.floor((earliest - start) / duration), 0) : 0;

    const rate = system.rate;
    if (rate) {
        // What a loop emits at the rate, which carries over into the next; Unity emits a particle each time the count reaches a whole one.
        const perLoop = rate.total * duration;
        const emitted = (t: number): number => {
            const since = t - start;
            const loop = system.looping ? Math.floor(since / duration) : 0;
            const into = Math.min(since - loop * duration, duration);
            return loop * perLoop + rate.first(into / duration, 0.5) * duration;
        };
        if (perLoop > 0) {
            const first = kept && after >= from ? Math.floor(emitted(after) + 1e-9) + 1 : Math.floor(emitted(from)) + 1;
            const last = Math.floor(emitted(now) + 1e-9);
            for (let n = Math.max(first, last - MAX_WORKED * 4); n <= last && count < MAX_WORKED; n++) {
                const loop = system.looping ? Math.max(Math.ceil(n / perLoop) - 1, 0) : 0;
                const loopTime = rate.reach((n - loop * perLoop) / duration);
                consider(particleKey(BY_RATE, n), Math.min(start + (loop + loopTime) * duration, now), loopTime, 0, true);
            }
        }
    }

    system.bursts.forEach((burst, b) => {
        const interval = burst.interval > 1e-4 ? burst.interval : Infinity;
        const cycles = burst.cycles > 0 ? burst.cycles : Infinity;
        for (let loop = firstLoop; loop <= lastLoop; loop++) {
            const loopStart = start + loop * duration;
            for (let cycle = 0; cycle < cycles; cycle++) {
                const at = burst.time + cycle * interval;
                if (!(at <= duration) || loopStart + at > now) break;
                const burstKey = particleKey(BY_BURST, b, loop, cycle);
                if (loopStart + at < from - 1e-9 || loopStart + at <= after || particleRandom(seed, burstKey, R_PROBABILITY) >= burst.probability) continue;
                const n = Math.max(Math.floor(evaluateMinMax(burst.count, at / duration, particleRandom(seed, burstKey, R_COUNT))), 0);
                for (let i = 0; i < n; i++) consider(particleKey(BY_BURST, b, loop, cycle, i), loopStart + at, at / duration, n > 1 ? i / n : 0);
            }
        }
    });

    // The earliest first; those emitted together in the order they were. What is emitted at a rate is in order already, and
    // what is new comes after what was kept.
    let sorted = true;
    for (let i = firstNew + 1; i < count && sorted; i++) sorted = all[i - 1].birth <= all[i].birth;
    if (!sorted) {
        const fresh = sortScratch;
        fresh.length = count - firstNew;
        for (let i = firstNew; i < count; i++) fresh[i - firstNew] = all[i];
        fresh.sort(byBirth);
        for (let i = firstNew; i < count; i++) all[i] = fresh[i - firstNew];
    }
    list.time = now;
    list.count = count;
    return Math.min(count, system.maxParticles);
}

/** A particle as it is drawn, in the space of its system: where it is, how big along each axis, how turned, of which colour, and which frame of its texture. */
export interface MvParticleState {
    readonly position: Float64Array;
    /** How fast it moves, and which way. */
    readonly velocity: Float64Array;
    readonly size: Float64Array;
    /** About x, y and z, in radians. */
    readonly rotation: Float64Array;
    readonly color: Float64Array;
    /** The part of the texture it shows: u and v of one corner, and of the other; the first is greater where the frame is flipped. */
    readonly uv: Float64Array;
}

export function particleState(): MvParticleState {
    return {
        position: new Float64Array(3), velocity: new Float64Array(3), size: new Float64Array(3), rotation: new Float64Array(3), color: new Float64Array(4),
        uv: new Float64Array(4),
    };
}

/** How the system stands in the world: what turns a direction of its own space into one of the world (Unity's), 9 numbers, a column after another. */
export interface MvParticleFrame {
    readonly rotation: ArrayLike<number>;
    /** What takes a place of the system's own space to the world (Unity's), 16 numbers, a column after another: for a system whose particles stay in the world. */
    readonly matrix: ArrayLike<number>;
}

const scratch = new Float64Array(4);
const moved = new Float64Array(3);

/** `v` (3 numbers from `offset`) turned by the rotation `r` (9 numbers), or by its inverse. */
function turn(r: ArrayLike<number>, v: Float64Array, inverse: boolean, offset = 0): void {
    const x = v[offset], y = v[offset + 1], z = v[offset + 2];
    for (let row = 0; row < 3; row++) {
        v[offset + row] = inverse ? r[row * 3] * x + r[row * 3 + 1] * y + r[row * 3 + 2] * z : r[row] * x + r[3 + row] * y + r[6 + row] * z;
    }
}

/**
 * What a particle is given as it is emitted, which its age does not change (`particleBirth`): a
 * record of `MV_PARTICLE_BIRTH` numbers. Where it starts and the way it goes are in the space it is
 * simulated in; the rest is its start values and the random numbers of the modules that act on it.
 */
export const MV_PARTICLE_BIRTH = 36;
const B_POSITION = 0, B_DIRECTION = 3, B_SPEED = 6, B_LIFETIME = 7, B_GRAVITY = 8, B_SIZE = 9, B_ROTATION = 12, B_COLOR = 15, B_R_VELOCITY = 19,
    B_R_FORCE = 22, B_R_COLOR_OVER = 25, B_R_SIZE_OVER = 26, B_R_SHEET = 27, B_R_SPIN = 29, B_SHEET_START = 32, B_SHEET_ROW = 33, B_FLIP_U = 34,
    B_FLIP_V = 35;

const emittedAt = new Float64Array(3), emittedTo = new Float64Array(3), emittedColor = new Float64Array(4);

/**
 * What the particle `particle` of the system of seed `seed` is given as it is emitted, into `out`
 * (`MV_PARTICLE_BIRTH` numbers). `frame` is how the system stands as it is emitted: a system whose
 * particles stay in the world emits them from there.
 */
export function particleBirth(system: MvParticleSystem, seed: number, particle: MvParticle, frame: MvParticleFrame, out: Float64Array): void {
    const { key, loopTime } = particle;
    emittedColor.fill(1);
    emitFromShape(system.shape, purpose => particleRandom(seed, key, purpose), { time: particle.birth, spread: particle.spread }, emittedAt, emittedTo, emittedColor);
    if (system.worldSpace) {
        const m = frame.matrix;
        const [x, y, z] = emittedAt;
        for (let row = 0; row < 3; row++) emittedAt[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
        turn(frame.rotation, emittedTo, false);
    }
    out.set(emittedAt, B_POSITION);
    out.set(emittedTo, B_DIRECTION);
    out[B_SPEED] = evaluateMinMax(system.startSpeed, loopTime, particleRandom(seed, key, R_SPEED)) * system.speedModifier;
    out[B_LIFETIME] = particle.lifetime;
    out[B_GRAVITY] = evaluateMinMax(system.gravityModifier, loopTime, particleRandom(seed, key, R_GRAVITY)) * MV_GRAVITY;
    for (let i = 0; i < 3; i++) out[B_SIZE + i] = evaluateMinMax(system.startSize[i], loopTime, particleRandom(seed, key, R_SIZE + (system.size3D ? i : 0)));
    const flip = particleRandom(seed, key, R_FLIP_ROTATION) < system.flipRotation ? -1 : 1;
    for (let i = 0; i < 3; i++) out[B_ROTATION + i] = evaluateMinMax(system.startRotation[i], loopTime, particleRandom(seed, key, R_ROTATION + i)) * flip;
    evaluateMinMaxGradient(system.startColor, loopTime, particleRandom(seed, key, R_COLOR), out, B_COLOR);
    // The colour of the mesh it starts on.
    for (let i = 0; i < 4; i++) out[B_COLOR + i] *= emittedColor[i];
    for (let i = 0; i < 3; i++) {
        out[B_R_VELOCITY + i] = particleRandom(seed, key, R_VELOCITY + i);
        out[B_R_FORCE + i] = particleRandom(seed, key, R_FORCE + i);
        // The turn over its lifetime goes the way its start does: the sign of its random number says which.
        out[B_R_SPIN + i] = particleRandom(seed, key, R_SPIN + i) * flip;
    }
    out[B_R_COLOR_OVER] = particleRandom(seed, key, R_COLOR_OVER);
    out[B_R_SIZE_OVER] = particleRandom(seed, key, R_SIZE_OVER);
    out[B_R_SHEET] = particleRandom(seed, key, R_SHEET);
    const sheet = system.sheet;
    out[B_SHEET_START] = sheet ? evaluateMinMax(sheet.startFrame, loopTime, particleRandom(seed, key, R_SHEET_START)) : 0;
    out[B_SHEET_ROW] = sheet && !sheet.wholeSheet ? (sheet.row >= 0 ? Math.min(sheet.row, sheet.tilesY - 1) : Math.floor(particleRandom(seed, key, R_SHEET_ROW) * sheet.tilesY)) : 0;
    out[B_FLIP_U] = sheet && particleRandom(seed, key, R_FLIP_U) < sheet.flipU ? 1 : 0;
    out[B_FLIP_V] = sheet && particleRandom(seed, key, R_FLIP_V) < sheet.flipV ? 1 : 0;
}

/** Adds what a module of velocity or of force by axis moves a particle by at the time `u` of its lifetime, into `out`. */
function addModule(
    module: { readonly axes: readonly MvMinMaxIntegral[]; readonly worldSpace: boolean }, birth: Float64Array, randoms: number, u: number, lifetime: number,
    world: boolean, frame: MvParticleFrame, twice: boolean, factor: number, out: MvParticleState,
): void {
    for (let i = 0; i < 3; i++) {
        const axis = module.axes[i], r = birth[randoms + i];
        const once = axis.first(u, r) * lifetime;
        moved[i] = twice ? axis.second(u, r) * lifetime * lifetime : once;
        scratch[i] = twice ? once : evaluateMinMax(axis.value, u, r);
    }
    // A module in a space other than the one simulated in is turned into it.
    if (module.worldSpace !== world) {
        turn(frame.rotation, moved, !world);
        turn(frame.rotation, scratch, !world);
    }
    for (let i = 0; i < 3; i++) {
        out.position[i] += moved[i] * factor;
        out.velocity[i] += scratch[i] * factor;
    }
}

/**
 * Works out the particle of `birth` (`particleBirth`) at the age `age` into `out`, in the space
 * it is simulated in: the system's own, or the world's (`MvParticleSystem.worldSpace`). `frame` is
 * how the system stands in the world now.
 */
export function particleAt(system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, out: MvParticleState): void {
    const lifetime = birth[B_LIFETIME];
    const u = lifetime > 0 ? age / lifetime : 0;
    const world = system.worldSpace;
    const { position, velocity, size, rotation, color, uv } = out;
    const speed = birth[B_SPEED];
    for (let i = 0; i < 3; i++) {
        const direction = birth[B_DIRECTION + i];
        position[i] = birth[B_POSITION + i] + direction * speed * age;
        velocity[i] = direction * speed;
    }
    if (system.velocity) addModule(system.velocity, birth, B_R_VELOCITY, u, lifetime, world, frame, false, system.speedModifier, out);
    if (system.force) addModule(system.force, birth, B_R_FORCE, u, lifetime, world, frame, true, 1, out);
    const gravity = birth[B_GRAVITY];
    if (gravity !== 0) {
        moved[0] = 0;
        moved[1] = gravity;
        moved[2] = 0;
        if (!world) turn(frame.rotation, moved, true);
        for (let i = 0; i < 3; i++) {
            position[i] += moved[i] * age * age / 2;
            velocity[i] += moved[i] * age;
        }
    }

    const sizeOver = system.sizeOverLifetime;
    // One curve for all three axes is evaluated once.
    let over = 1;
    for (let i = 0; i < 3; i++) {
        if (sizeOver && (i === 0 || sizeOver[i] !== sizeOver[i - 1])) over = evaluateMinMax(sizeOver[i], u, birth[B_R_SIZE_OVER]);
        size[i] = birth[B_SIZE + i] * over;
    }
    const spin = system.rotationOverLifetime;
    for (let i = 0; i < 3; i++) {
        const r = birth[B_R_SPIN + i];
        // The sign of the random number says which way the particle turns.
        rotation[i] = birth[B_ROTATION + i] + (spin ? (r < 0 || Object.is(r, -0) ? -1 : 1) * spin[i].first(u, Math.abs(r)) * lifetime : 0);
    }
    for (let i = 0; i < 4; i++) color[i] = birth[B_COLOR + i];
    if (system.colorOverLifetime) {
        evaluateMinMaxGradient(system.colorOverLifetime, u, birth[B_R_COLOR_OVER], scratch);
        for (let i = 0; i < 4; i++) color[i] *= scratch[i];
    }

    uv[0] = 0;
    uv[1] = 0;
    uv[2] = 1;
    uv[3] = 1;
    const sheet = system.sheet;
    if (sheet) {
        const frames = sheet.wholeSheet ? sheet.tilesX * sheet.tilesY : sheet.tilesX;
        const startFrame = birth[B_SHEET_START];
        let at: number;
        if (sheet.fps > 0) {
            at = Math.floor(startFrame * frames + age * sheet.fps);
        } else {
            const cycled = u * sheet.cycles;
            at = Math.floor((startFrame + evaluateMinMax(sheet.frameOverTime, cycled - Math.floor(cycled), birth[B_R_SHEET])) * frames);
        }
        at = ((at % frames) + frames) % frames;
        const row = sheet.wholeSheet ? Math.floor(at / sheet.tilesX) : birth[B_SHEET_ROW];
        const column = sheet.wholeSheet ? at % sheet.tilesX : at;
        // The frames run from the top left of the sheet, and Unity's v from the bottom.
        const flipU = birth[B_FLIP_U] !== 0, flipV = birth[B_FLIP_V] !== 0;
        uv[flipU ? 2 : 0] = column / sheet.tilesX;
        uv[flipU ? 0 : 2] = (column + 1) / sheet.tilesX;
        uv[flipV ? 3 : 1] = 1 - (row + 1) / sheet.tilesY;
        uv[flipV ? 1 : 3] = 1 - row / sheet.tilesY;
    }
}

const onceBirth = new Float64Array(MV_PARTICLE_BIRTH);

/**
 * Works out the particle `particle` of the system of seed `seed` into `out` (`particleBirth`,
 * then `particleAt`), `frame` standing for how the system stood when the particle was emitted too.
 */
export function evaluateParticle(system: MvParticleSystem, seed: number, particle: MvParticle, frame: MvParticleFrame, out: MvParticleState): void {
    particleBirth(system, seed, particle, frame, onceBirth);
    particleAt(system, onceBirth, particle.age, frame, out);
}

/** The rotation of Unity's Euler angles in radians for a particle (`MvParticleState.rotation`), as a quaternion. */
export function particleRotation(rotation: ArrayLike<number>): [number, number, number, number] {
    const degrees = 180 / Math.PI;
    return unityEuler(rotation[0] * degrees, rotation[1] * degrees, rotation[2] * degrees);
}

export { rotateByQuaternion };
