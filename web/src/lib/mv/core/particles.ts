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
 * and the gravity the modules give it over its lifetime added up (`MvMinMaxIntegral`).
 *
 * Where a module acts on a particle by where it is and how fast it goes, from one frame to the
 * next (noise, the limit of its velocity and its drag, the orbit and the push away from the centre
 * of the velocity module, the turn a curve by its speed gives it, and the velocity it takes from a
 * moving emitter frame after frame), what it does cannot be added up from its
 * start alone: a particle of such a system is stepped instead, from its birth, by a fixed step of
 * a sixtieth of a second (longer for one that lives long, `MV_PARTICLE_LIFE_STEPS`; and a few steps
 * for the part of its life before a prewarmed system started, `MV_PARTICLE_PREWARM_STEPS`), and
 * taken between the two steps it lies between (`MvParticlePath`). The steps are counted from the
 * particle's own birth, so a particle played to a time and one sought to it are the same. What the
 * other modules that act from frame to frame do (collisions, the emitters below another) is not
 * worked out: the system notes them.
 *
 * A particle's colour, size and turn may also follow its speed (`MvParticleBySpeed`): the colour and
 * the size by how fast it goes as it is drawn, the turn by a speed of turning that is either fixed,
 * which adds up as the turn over its lifetime does, or a curve of its speed, which is stepped. Its
 * lifetime may follow the speed of its emitter as it is emitted, and in the world's space it may
 * take on a part of the emitter's velocity (`MvParticleFrame.velocity`).
 *
 * The other modules a system may have do nothing that is drawn in the game's videos: no shader of
 * their particles reads the custom data (`CustomDataModule`), and nothing of the game's effects or
 * stages is a wind zone or a force field, which the external forces (`ExternalForcesModule`) are
 * those of.
 */
import { documentNumber } from "./curve.ts";
import {
    constantMinMax, evaluateMinMax, evaluateMinMaxGradient, isZeroMinMax, maxOfMinMax, MV_MIN_MAX_CURVE, MV_MIN_MAX_TWO_CURVES, MvMinMaxIntegral, readMinMaxCurve,
    readMinMaxGradient, type MvMinMaxCurve, type MvMinMaxGradient,
} from "./minMax.ts";
import { noise1, noise2, noise3Times3 } from "./noise.ts";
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

/**
 * The noise module (`NoiseModule`): a smooth field of noise (`core/noise.ts`) that moves each
 * particle at the velocity it has where the particle is, turns it and sizes it. Unity's own field is
 * not published; what is, and what these follow, is how its fields set it:
 * - its strength by axis (all three the first where it is not given by axis), over the particle's
 *   lifetime: the speed, in units a second, at which a noise of 1 moves the particle; damped, it is
 *   divided by the frequency, so that a field of a lower frequency, larger, moves its particles as
 *   far for its size;
 * - its frequency, how many turns it makes in a unit of the space the particles are simulated in,
 *   and layers of it (octaves), each the last times its scale in frequency and its multiplier in
 *   strength, added up;
 * - its quality: in one dimension (each axis's noise along that axis), two (each along the other
 *   two, so that it turns the particles about the axis) or three;
 * - the speed it scrolls at over the system's time, which moves the field along its last axis;
 * - a curve that remaps its noise, from -1 to 1 over a time from 0 to 1;
 * - how much of it moves the particles, turns them (degrees a second) and sizes them (a part of
 *   their size, as much bigger or smaller).
 */
export interface MvParticleNoise {
    readonly strength: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve];
    readonly frequency: number;
    readonly damping: boolean;
    readonly octaves: number;
    readonly octaveMultiplier: number;
    readonly octaveScale: number;
    /** 0, 1 or 2: in one, two or three dimensions. */
    readonly quality: number;
    readonly scroll: MvMinMaxIntegral;
    readonly remap: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] | null;
    readonly positionAmount: MvMinMaxCurve;
    readonly rotationAmount: MvMinMaxCurve;
    readonly sizeAmount: MvMinMaxCurve;
}

/**
 * The limit of velocity over lifetime (`ClampVelocityModule`): the most a particle's speed may be,
 * as a whole or by axis, over its lifetime, and how much of what it goes over by it loses
 * (`dampen`); and the drag on it, which slows it by that part of its velocity a second, times the
 * square of its size and its speed where the module says so.
 */
export interface MvParticleLimit {
    readonly separate: boolean;
    readonly axes: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve];
    readonly magnitude: MvMinMaxCurve;
    /** Whether a limit by axis is along the world's axes. */
    readonly worldSpace: boolean;
    /** The part of what a particle goes over the limit by that it loses in a thirtieth of a second, as Unity has it. */
    readonly dampen: number;
    readonly drag: MvMinMaxCurve | null;
    readonly dragBySize: boolean;
    readonly dragBySpeed: boolean;
}

/**
 * The orbit of the velocity module, and its push from the centre (`VelocityModule.orbital…`,
 * `radial`): each step turns a particle about the axes of the system's own space, through the
 * centre the offset gives in that space, by its orbit (radians a second, as Unity turns by Euler
 * angles, about z, then x, then y), and pushes it away from that centre at the radial speed (units
 * a second), both times the speed modifier. Both move it as the velocity over its lifetime does,
 * without speeding it up: they are not kept in its own velocity.
 */
export interface MvParticleOrbit {
    /** About x, y and z; null where it does not turn. */
    readonly axes: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] | null;
    /** The centre's offset by axis; null where the centre is the system's place. */
    readonly offset: readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] | null;
    readonly radial: MvMinMaxCurve | null;
}

/** What follows the speed of a particle, or of its emitter: a curve over a speed from `low` to `high`, from 0 to 1. */
export interface MvParticleBySpeed<T> {
    readonly value: T;
    readonly low: number;
    readonly high: number;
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
    /** Velocity over lifetime, by axis, and whether in the world's space; the speed modifier multiplies it, the start speed, and the orbit and its push (`MvParticleOrbit`). */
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
    readonly noise: MvParticleNoise | null;
    readonly limit: MvParticleLimit | null;
    readonly orbit: MvParticleOrbit | null;
    /**
     * The part of the emitter's velocity its particles take on (`InheritVelocityModule`): once, as
     * each is emitted (`current` false), or at every step while it lives, as the emitter goes. Unity
     * gives it to the particles of a system in the world's space alone; null in its own.
     */
    readonly inherit: { readonly current: boolean; readonly curve: MvMinMaxCurve } | null;
    /** The colour of a particle by its speed (`ColorBySpeedModule`), which multiplies the rest. */
    readonly colorBySpeed: MvParticleBySpeed<MvMinMaxGradient> | null;
    /** Its size by its speed, by axis (`SizeBySpeedModule`); all three the first where it is not given by axis. */
    readonly sizeBySpeed: MvParticleBySpeed<readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve]> | null;
    /**
     * Its speed of turning by its speed (`RotationBySpeedModule`), radians a second, by axis as the
     * rotation over its lifetime is; `curved` where any of them is a curve of the speed, and so stepped.
     */
    readonly rotationBySpeed: (MvParticleBySpeed<readonly [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve]> & { readonly curved: boolean }) | null;
    /** What its start lifetime is multiplied by for the speed of its emitter as it is emitted (`LifetimeByEmitterSpeedModule`). */
    readonly lifetimeBySpeed: MvParticleBySpeed<MvMinMaxCurve> | null;
    /** Whether its particles are stepped from their birth (`MvParticlePath`), rather than worked out from it. */
    readonly stepped: boolean;
    /** How many of the places a stepped particle was at, one a step, it keeps: those of its trail. */
    readonly historyLength: number;
    /** The longest a particle may live. */
    readonly maxLifetime: number;
}

/** The modules a component document may store that the player does not work out, by what the notes call them. */
const UNWORKED: ReadonlyArray<readonly [string, string]> = [
    ["TrailModule", "trails"], ["SubModule", "sub emitters"], ["CollisionModule", "collision"], ["LightsModule", "lights"],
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
    const orbit = velocityModule ? readOrbit(velocityModule) : null;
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

    const noise = readNoise(fields.NoiseModule);
    const limit = readLimit(fields.ClampVelocityModule);
    const worldSpace = fields.moveWithTransform === SPACE_WORLD;
    const inheritModule = worldSpace && on(fields.InheritVelocityModule) ? fields.InheritVelocityModule : null;
    const inheritCurve = inheritModule ? readMinMaxCurve(inheritModule.m_Curve) : null;
    const inherit = inheritModule && inheritCurve && !isZeroMinMax(inheritCurve) ? { current: inheritModule.m_Mode === 1, curve: inheritCurve } : null;
    const colorBySpeed = on(fields.ColorBySpeedModule) ? bySpeed(fields.ColorBySpeedModule, "range", readMinMaxGradient(fields.ColorBySpeedModule.gradient)) : null;
    const sizeBySpeedModule = on(fields.SizeBySpeedModule) ? fields.SizeBySpeedModule : null;
    const sizeBySpeed = sizeBySpeedModule
        ? bySpeed(sizeBySpeedModule, "range", byAxis(sizeBySpeedModule, sizeBySpeedModule.separateAxes === true, ["curve", "y", "z"], 1))
        : null;
    const spinModule = on(fields.RotationBySpeedModule) ? fields.RotationBySpeedModule : null;
    const spinAxes = spinModule
        ? (spinModule.separateAxes ? [readMinMaxCurve(spinModule.x), readMinMaxCurve(spinModule.y), readMinMaxCurve(spinModule.curve)] as const : [constantMinMax(0), constantMinMax(0), readMinMaxCurve(spinModule.curve)] as const)
        : null;
    const rotationBySpeed = spinModule && spinAxes && !spinAxes.every(isZeroMinMax)
        ? { ...bySpeed(spinModule, "range", spinAxes), curved: spinAxes.some(axis => axis.mode === MV_MIN_MAX_CURVE || axis.mode === MV_MIN_MAX_TWO_CURVES) }
        : null;
    const lifetimeModule = on(fields.LifetimeByEmitterSpeedModule) ? fields.LifetimeByEmitterSpeedModule : null;
    const lifetimeBySpeed = lifetimeModule ? bySpeed(lifetimeModule, "m_Range", readMinMaxCurve(lifetimeModule.m_Curve, 1)) : null;
    const stepped = noise !== null || limit !== null || orbit !== null || inherit?.current === true || rotationBySpeed?.curved === true;

    const looping = fields.looping !== false;
    const startLifetime = readMinMaxCurve(initial.startLifetime, 5);
    const size3D = initial.size3D === true, rotation3D = initial.rotation3D === true;
    const startSize = readMinMaxCurve(initial.startSize, 1);
    const startRotation = readMinMaxCurve(initial.startRotation);
    // The emitter's speed may lengthen a life by as much as its curve goes.
    const maxLifetime = Math.max(maxOfMinMax(startLifetime) * (lifetimeBySpeed ? Math.max(maxOfMinMax(lifetimeBySpeed.value), 0) : 1), 0);
    // A trail is as long as a part of its particle's lifetime.
    const trail = stepped && on(fields.TrailModule) ? maxOfMinMax(readMinMaxCurve(fields.TrailModule.lifetime, 1)) * maxLifetime : 0;
    return {
        duration: Math.max(number(fields.lengthInSec, 5), 0.05),
        looping,
        prewarm: looping && fields.prewarm === true,
        startDelay: readMinMaxCurve(fields.startDelay),
        simulationSpeed: number(fields.simulationSpeed, 1),
        worldSpace,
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
        noise,
        limit,
        orbit,
        inherit,
        colorBySpeed,
        sizeBySpeed,
        rotationBySpeed,
        lifetimeBySpeed,
        stepped,
        historyLength: trail > 0 ? Math.min(Math.ceil(trail / MV_PARTICLE_STEP) + 2, MAX_HISTORY) : 0,
        maxLifetime,
    };
}

/** The most places a stepped particle keeps for its trail: ten seconds of steps. */
const MAX_HISTORY = 600;

/** Three values by axis, all the first where the module does not give them by axis. */
function byAxis(module: Fields, separate: boolean, names: readonly [string, string, string], fallback: number): [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] {
    const first = readMinMaxCurve(module[names[0]], fallback);
    return separate ? [first, readMinMaxCurve(module[names[1]], fallback), readMinMaxCurve(module[names[2]], fallback)] : [first, first, first];
}

/** What follows a speed in `module`: `value`, over the speeds of its range (`name`). */
function bySpeed<T>(module: Fields, name: string, value: T): MvParticleBySpeed<T> {
    const range = (module[name] ?? {}) as { x?: unknown; y?: unknown };
    return { value, low: number(range.x, 0), high: number(range.y, 1) };
}

/** Where `speed` lies in the range of `by`, from 0 to 1. */
function speedIn(by: MvParticleBySpeed<unknown>, speed: number): number {
    const span = by.high - by.low;
    return span === 0 ? (speed >= by.high ? 1 : 0) : Math.min(Math.max((speed - by.low) / span, 0), 1);
}

/** The orbit and the push from the centre of the velocity module of the stored fields; null where it has neither. */
function readOrbit(module: Fields): MvParticleOrbit | null {
    const axes = byAxis(module, true, ["orbitalX", "orbitalY", "orbitalZ"], 0);
    const radial = readMinMaxCurve(module.radial);
    const turns = !axes.every(isZeroMinMax), pushes = !isZeroMinMax(radial);
    if (!turns && !pushes) return null;
    const offset = byAxis(module, true, ["orbitalOffsetX", "orbitalOffsetY", "orbitalOffsetZ"], 0);
    return { axes: turns ? axes : null, offset: offset.every(isZeroMinMax) ? null : offset, radial: pushes ? radial : null };
}

/** The noise module of the stored fields; null where it is off, or does nothing. */
function readNoise(module: unknown): MvParticleNoise | null {
    if (!on(module)) return null;
    const separate = module.separateAxes === true;
    const strength = byAxis(module, separate, ["strength", "strengthY", "strengthZ"], 1);
    const positionAmount = readMinMaxCurve(module.positionAmount, 1);
    const rotationAmount = readMinMaxCurve(module.rotationAmount, 0), sizeAmount = readMinMaxCurve(module.sizeAmount, 0);
    if (strength.every(isZeroMinMax) || [positionAmount, rotationAmount, sizeAmount].every(isZeroMinMax)) return null;
    return {
        strength,
        frequency: Math.max(number(module.frequency, 0.5), 1e-4),
        damping: module.damping !== false,
        octaves: Math.min(Math.max((module.octaves as number | undefined) ?? 1, 1), 4),
        octaveMultiplier: number(module.octaveMultiplier, 0.5),
        octaveScale: number(module.octaveScale, 2),
        quality: (module.quality as number | undefined) ?? 2,
        scroll: new MvMinMaxIntegral(readMinMaxCurve(module.scrollSpeed)),
        remap: module.remapEnabled === true ? byAxis(module, separate, ["remap", "remapY", "remapZ"], 1) : null,
        positionAmount, rotationAmount, sizeAmount,
    };
}

/** The limit of velocity of the stored fields; null where it is off, or does nothing: with no dampen, a limit takes none of the excess off, and with no drag nothing else slows it. */
function readLimit(module: unknown): MvParticleLimit | null {
    if (!on(module)) return null;
    const drag = readMinMaxCurve(module.drag);
    const dampen = Math.min(Math.max(number(module.dampen, 0), 0), 1);
    if (dampen === 0 && isZeroMinMax(drag)) return null;
    return {
        separate: module.separateAxis === true,
        axes: byAxis(module, true, ["x", "y", "z"], 1),
        magnitude: readMinMaxCurve(module.magnitude, 1),
        worldSpace: module.inWorldSpace === true,
        dampen,
        drag: isZeroMinMax(drag) ? null : drag,
        dragBySize: module.multiplyDragByParticleSize !== false,
        dragBySpeed: module.multiplyDragByParticleVelocity !== false,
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
    R_FLIP_U = R_SHEET_ROW + 1, R_FLIP_V = R_FLIP_U + 1, R_NOISE = R_FLIP_V + 1, R_NOISE_AMOUNT = R_NOISE + 1, R_LIMIT = R_NOISE_AMOUNT + 1,
    R_DRAG = R_LIMIT + 1, R_ORBIT = R_DRAG + 1, R_RADIAL = R_ORBIT + 3, R_OFFSET = R_RADIAL + 1, R_INHERIT = R_OFFSET + 1, R_SPEED_SPIN = R_INHERIT + 1,
    R_LIFETIME_SPEED = R_SPEED_SPIN + 3;
/** The random numbers of the system itself, and of a burst, by the key they have. */
const R_DELAY = 0, R_PROBABILITY = 1, R_COUNT = 2, R_FIELD = 3;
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
 * worked out anew. `emitterSpeed` is how fast the system's node goes, for a lifetime by it: those
 * added are given the lifetime of that speed, those kept keep theirs.
 */
export function particlesAlive(system: MvParticleSystem, seed: number, time: number, list: MvParticleList, emitterSpeed = 0): number {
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
        const bySpeed = system.lifetimeBySpeed;
        const lifetime = evaluateMinMax(system.startLifetime, loopTime, particleRandom(seed, key, R_LIFETIME))
            * (bySpeed ? evaluateMinMax(bySpeed.value, speedIn(bySpeed, emitterSpeed), particleRandom(seed, key, R_LIFETIME_SPEED)) : 1);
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
    /**
     * How fast the system's node goes in the world, and which way, in units a second of the system:
     * what a particle takes a part of where it inherits its emitter's velocity. Absent for one at rest.
     */
    readonly velocity?: ArrayLike<number>;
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
export const MV_PARTICLE_BIRTH = 54;
const B_POSITION = 0, B_DIRECTION = 3, B_SPEED = 6, B_LIFETIME = 7, B_GRAVITY = 8, B_SIZE = 9, B_ROTATION = 12, B_COLOR = 15, B_R_VELOCITY = 19,
    B_R_FORCE = 22, B_R_COLOR_OVER = 25, B_R_SIZE_OVER = 26, B_R_SHEET = 27, B_R_SPIN = 29, B_SHEET_START = 32, B_SHEET_ROW = 33, B_FLIP_U = 34,
    B_FLIP_V = 35, B_BIRTH = 36, B_FIELD = 37, B_R_NOISE = 38, B_R_NOISE_AMOUNT = 39, B_R_LIMIT = 40, B_R_DRAG = 41, B_R_ORBIT = 42, B_R_RADIAL = 45,
    B_R_OFFSET = 46, B_INHERIT = 47, B_R_INHERIT = 50, B_R_SPEED_SPIN = 51;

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
    out[B_BIRTH] = particle.birth;
    // Where in the noise the field of the system lies: the same for all its particles.
    out[B_FIELD] = particleRandom(seed, SYSTEM_KEY, R_FIELD) * 256;
    out[B_R_NOISE] = particleRandom(seed, key, R_NOISE);
    out[B_R_NOISE_AMOUNT] = particleRandom(seed, key, R_NOISE_AMOUNT);
    out[B_R_LIMIT] = particleRandom(seed, key, R_LIMIT);
    out[B_R_DRAG] = particleRandom(seed, key, R_DRAG);
    for (let i = 0; i < 3; i++) {
        out[B_R_ORBIT + i] = particleRandom(seed, key, R_ORBIT + i);
        out[B_R_SPEED_SPIN + i] = particleRandom(seed, key, R_SPEED_SPIN + i) * flip;
    }
    out[B_R_RADIAL] = particleRandom(seed, key, R_RADIAL);
    out[B_R_OFFSET] = particleRandom(seed, key, R_OFFSET);
    out[B_R_INHERIT] = particleRandom(seed, key, R_INHERIT);
    // The part of its emitter's velocity it takes on as it is emitted, in the world's space, the only one Unity gives it in.
    const inherit = system.inherit, emitter = frame.velocity;
    const part = inherit && !inherit.current && emitter ? evaluateMinMax(inherit.curve, 0, out[B_R_INHERIT]) : 0;
    for (let i = 0; i < 3; i++) out[B_INHERIT + i] = part === 0 ? 0 : emitter![i] * part;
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

/** The fixed step, in seconds of the system, a stepped particle (`MvParticlePath`) is worked out by. */
export const MV_PARTICLE_STEP = 1 / 60;

/**
 * The most steps a stepped particle takes over its life: one that lives longer than four seconds
 * steps by a part of its lifetime instead, so that one sought to late in a long life is not
 * stepped thousands of times. The steps of a particle still lie on a grid of its own, from its
 * birth, so that played and sought it is the same.
 */
export const MV_PARTICLE_LIFE_STEPS = 240;

/**
 * The most steps a particle of a prewarmed system takes over the part of its life before the
 * system started playing. Unity simulates a prewarmed system through a whole loop before its first
 * frame; here the way a particle came to where it is at the system's start is taken in so many
 * equal steps at the most, and on from there by its own step, so that the first frame of an effect
 * whose particles are old already is not spent stepping each from its birth. Where it is at the
 * start is the coarser for it; what it does after, as fine as ever.
 */
export const MV_PARTICLE_PREWARM_STEPS = 8;

/** The step of the particle of `birth`, in seconds of its system. */
function stepOf(birth: Float64Array): number {
    return Math.max(MV_PARTICLE_STEP, birth[B_LIFETIME] / MV_PARTICLE_LIFE_STEPS);
}

/**
 * The way a stepped particle has come from its birth (`MvParticleSystem.stepped`), kept from one
 * time to the next: how it stood after each of its last two steps, and the places it was at.
 */
export interface MvParticlePath {
    /** How many steps it has been taken; -1 for one not yet started. */
    steps: number;
    /** Its age after the last step, and after the one before. */
    age: number;
    beforeAge: number;
    /** Its own step (`MV_PARTICLE_STEP`, or longer for a long life), and the part the limit of velocity takes off the excess in one. */
    step: number;
    dampen: number;
    /** The steps it took before its system started playing (`MV_PARTICLE_PREWARM_STEPS`), and the age it was then; 0 for one born since. */
    prewarmSteps: number;
    prewarmAge: number;
    /**
     * How it stands after the last step, and after the one before, `MV_PATH` numbers each: where it
     * is; its own velocity, that its start, the force and the gravity give it; the velocity it last
     * moved at, with what the modules of velocity and noise add to it; the turn noise has given it,
     * and the part of its size noise gives it.
     */
    readonly now: Float64Array;
    readonly before: Float64Array;
    /**
     * The places it was at, one a step from its birth, three numbers each, round a ring of
     * `MvParticleSystem.historyLength`. They are in the space it is simulated in, and a step of its
     * own apart (those before a prewarmed system started, further). A trail in the world's space of
     * a system in its own will need the world's places, or how the system stood at each step: these
     * do not keep that.
     */
    readonly history: Float64Array;
    /** How many places the history holds, and where the next goes. */
    filled: number;
    head: number;
}

const P_POSITION = 0, P_VELOCITY = 3, P_MOVED = 6, P_SPIN = 9, P_SIZE = 12;
export const MV_PATH = 13;

/** A path of no steps yet, for a particle of `system`. */
export function particlePath(system: MvParticleSystem): MvParticlePath {
    return {
        steps: -1, age: 0, beforeAge: 0, step: MV_PARTICLE_STEP, dampen: 0, prewarmSteps: 0, prewarmAge: 0,
        now: new Float64Array(MV_PATH), before: new Float64Array(MV_PATH), history: new Float64Array(system.historyLength * 3), filled: 0, head: 0,
    };
}

/** The place a stepped particle was at `back` steps before its last (0 for the last), into `out`; false where it holds none so far back. */
export function particlePathPlace(path: MvParticlePath, back: number, out: Float64Array | number[]): boolean {
    const length = path.history.length / 3;
    if (back < 0 || back >= path.filled) return false;
    const at = ((path.head - 1 - back) % length + length) % length * 3;
    for (let i = 0; i < 3; i++) out[i] = path.history[at + i];
    return true;
}

function remember(path: MvParticlePath): void {
    const length = path.history.length / 3;
    if (length === 0) return;
    for (let i = 0; i < 3; i++) path.history[path.head * 3 + i] = path.now[P_POSITION + i];
    path.head = (path.head + 1) % length;
    path.filled = Math.min(path.filled + 1, length);
}

/** Starts the path of the particle of `birth` where it is emitted, moving at its start velocity. */
function startPath(system: MvParticleSystem, birth: Float64Array, frame: MvParticleFrame, path: MvParticlePath): void {
    const now = path.now;
    now.fill(0);
    for (let i = 0; i < 3; i++) {
        now[P_POSITION + i] = birth[B_POSITION + i];
        now[P_VELOCITY + i] = birth[B_DIRECTION + i] * birth[B_SPEED] + birth[B_INHERIT + i];
    }
    animated.fill(0);
    if (system.velocity) moduleValue(system.velocity, birth, B_R_VELOCITY, 0, system.worldSpace, frame, system.speedModifier, animated);
    for (let i = 0; i < 3; i++) now[P_MOVED + i] = now[P_VELOCITY + i] + animated[i];
    now[P_SIZE] = 1;
    path.before.set(now);
    path.steps = 0;
    path.age = 0;
    path.beforeAge = 0;
    path.step = stepOf(birth);
    path.dampen = system.limit ? dampenOver(system.limit, path.step) : 0;
    // A particle emitted before its prewarmed system started playing comes up to the start in a few steps.
    const before = -birth[B_BIRTH];
    path.prewarmSteps = before > 0 ? Math.min(Math.max(Math.ceil(before / path.step - 1e-9), 1), MV_PARTICLE_PREWARM_STEPS) : 0;
    path.prewarmAge = path.prewarmSteps > 0 ? before : 0;
    path.filled = 0;
    path.head = 0;
    remember(path);
}

/** The part of the excess over a limit of velocity it takes off in `seconds`: Unity takes off its dampen of it a thirtieth of a second. */
function dampenOver(limit: MvParticleLimit, seconds: number): number {
    return limit.dampen === 0 || limit.dampen === 1 ? limit.dampen : 1 - (1 - limit.dampen) ** (seconds * 30);
}

/** The age of a particle on `path` after its `steps` steps: on a grid from its birth, not added up, so that it is the same however it got there. */
function ageAfter(path: MvParticlePath, steps: number): number {
    const prewarm = path.prewarmSteps;
    return steps <= prewarm ? (prewarm > 0 ? path.prewarmAge * steps / prewarm : 0) : path.prewarmAge + (steps - prewarm) * path.step;
}

/** The value of a module of velocity or of force by axis at the time `u` of a particle's lifetime, in the space simulated in, times `factor`, added to `out`. */
function moduleValue(
    module: { readonly axes: readonly MvMinMaxIntegral[]; readonly worldSpace: boolean }, birth: Float64Array, randoms: number, u: number, world: boolean,
    frame: MvParticleFrame, factor: number, out: Float64Array,
): void {
    for (let i = 0; i < 3; i++) moved[i] = evaluateMinMax(module.axes[i].value, u, birth[randoms + i]) * factor;
    if (module.worldSpace !== world) turn(frame.rotation, moved, !world);
    for (let i = 0; i < 3; i++) out[i] += moved[i];
}

const animated = new Float64Array(3), accelerated = new Float64Array(3), total = new Float64Array(3), strength = new Float64Array(3), noised = new Float64Array(3);

/**
 * The noise of `noise` at `x`, `y`, `z` of its field (already at its frequency), remapped, into
 * `out`: of the three channels from `group` on, 0 for the axes of its velocity, 1 for those of its
 * turn, 2 for its size (the first of them). Each group lies elsewhere in the noise; in two
 * dimensions, each axis's noise is along the other two, and in one along its own.
 */
function noiseAt(noise: MvParticleNoise, field: number, x: number, y: number, z: number, group: number, random: number, out: Float64Array): void {
    const offset = field + group * 111.37;
    out.fill(0);
    let amplitude = 1, scale = 1;
    for (let octave = 0; octave < noise.octaves; octave++) {
        const a = x * scale + offset, b = y * scale + offset * 0.61, c = z * scale + offset * 1.37;
        if (noise.quality >= 2) {
            noise3Times3(a, b, c, amplitude, out);
        } else if (noise.quality === 1) {
            out[0] += amplitude * noise2(b, c);
            out[1] += amplitude * noise2(c + 17.1, a);
            out[2] += amplitude * noise2(a, b + 31.7);
        } else {
            out[0] += amplitude * noise1(a);
            out[1] += amplitude * noise1(b + 17.1);
            out[2] += amplitude * noise1(c + 31.7);
        }
        amplitude *= noise.octaveMultiplier;
        scale *= noise.octaveScale;
    }
    const remap = noise.remap;
    if (remap) for (let i = 0; i < 3; i++) out[i] = evaluateMinMax(remap[i], (out[i] + 1) / 2, random);
}

/** How far the noise's field has scrolled at the time `t` of the system, its speed being a curve over its duration `duration`. */
function scrolled(noise: MvParticleNoise, t: number, duration: number): number {
    const scroll = noise.scroll;
    if (scroll.constant) return scroll.first(1, 0.5) * t;
    const loops = Math.floor(t / duration);
    return (loops * scroll.total + scroll.first(t / duration - loops, 0.5)) * duration;
}

const centre = new Float64Array(3), around = new Float64Array(3), orbited = new Float64Array(3);

/**
 * Adds the velocity the orbit and the push from the centre (`MvParticleOrbit`) give the particle of
 * `birth` over a step of `h` seconds from where it is (`now`), at the time `u` of its lifetime, into
 * `out`, in the space simulated in: what takes it to where the orbit turns it in the step, and the
 * push along the way from the centre. The orbit turns about the axes of the system's own space, through
 * the centre its offset gives there, whichever space the particle is in. The speed modifier `speed`
 * multiplies both, as Unity's manual says it does the speed of particles along and around the way
 * they go: the turn's rate and the push.
 */
function addOrbit(orbit: MvParticleOrbit, birth: Float64Array, u: number, h: number, speed: number, world: boolean, frame: MvParticleFrame, now: Float64Array, out: Float64Array): void {
    const offset = orbit.offset;
    for (let i = 0; i < 3; i++) centre[i] = offset ? evaluateMinMax(offset[i], u, birth[B_R_OFFSET]) : 0;
    if (world) {
        const m = frame.matrix;
        const [x, y, z] = centre;
        for (let row = 0; row < 3; row++) around[row] = now[P_POSITION + row] - (m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]);
        turn(frame.rotation, around, true);
    } else {
        for (let i = 0; i < 3; i++) around[i] = now[P_POSITION + i] - centre[i];
    }
    orbited.fill(0);
    const axes = orbit.axes;
    if (axes) {
        // Unity's Euler angles of the turn in the step, about z, then x, then y, as a quaternion.
        const half = speed * h / 2;
        const hx = evaluateMinMax(axes[0], u, birth[B_R_ORBIT]) * half, hy = evaluateMinMax(axes[1], u, birth[B_R_ORBIT + 1]) * half;
        const hz = evaluateMinMax(axes[2], u, birth[B_R_ORBIT + 2]) * half;
        const sx = Math.sin(hx), cx = Math.cos(hx), sy = Math.sin(hy), cy = Math.cos(hy), sz = Math.sin(hz), cz = Math.cos(hz);
        const qx = cy * sx * cz + sy * cx * sz, qy = sy * cx * cz - cy * sx * sz, qz = cy * cx * sz - sy * sx * cz, qw = cy * cx * cz + sy * sx * sz;
        const [x, y, z] = around;
        const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
        orbited[0] = (qw * tx + (qy * tz - qz * ty)) / h;
        orbited[1] = (qw * ty + (qz * tx - qx * tz)) / h;
        orbited[2] = (qw * tz + (qx * ty - qy * tx)) / h;
    }
    if (orbit.radial) {
        const length = Math.sqrt(around[0] * around[0] + around[1] * around[1] + around[2] * around[2]);
        if (length > 0) {
            const push = evaluateMinMax(orbit.radial, u, birth[B_R_RADIAL]) * speed / length;
            for (let i = 0; i < 3; i++) orbited[i] += around[i] * push;
        }
    }
    if (world) turn(frame.rotation, orbited, false);
    for (let i = 0; i < 3; i++) out[i] += orbited[i];
}

/**
 * Takes the path of the particle of `birth` one step on (`MvParticlePath.step`). Over the step its own
 * velocity gains what the force and the gravity give it, and it moves at the middle of that, with
 * what the module of velocity, its orbit, the emitter's velocity and the noise add, as they are at
 * the middle of the step and where it is at its start; the limit of velocity and the drag take off what they take, of all of it, from
 * its own velocity.
 */
function step(system: MvParticleSystem, birth: Float64Array, frame: MvParticleFrame, path: MvParticlePath): void {
    const { now, before } = path;
    before.set(now);
    const next = ageAfter(path, path.steps + 1);
    const h = next - path.age;
    const lifetime = birth[B_LIFETIME];
    const middle = path.age + h / 2;
    const u = lifetime > 0 ? Math.min(middle / lifetime, 1) : 0;
    const world = system.worldSpace;

    // The force and the gravity, which speed its own velocity up.
    accelerated.fill(0);
    if (system.force) moduleValue(system.force, birth, B_R_FORCE, u, world, frame, 1, accelerated);
    const gravity = birth[B_GRAVITY];
    if (gravity !== 0) {
        moved[0] = 0;
        moved[1] = gravity;
        moved[2] = 0;
        if (!world) turn(frame.rotation, moved, true);
        for (let i = 0; i < 3; i++) accelerated[i] += moved[i];
    }
    // What moves it besides: the module of velocity, and the noise where it is.
    animated.fill(0);
    if (system.velocity) moduleValue(system.velocity, birth, B_R_VELOCITY, u, world, frame, system.speedModifier, animated);
    if (system.orbit) addOrbit(system.orbit, birth, u, h, system.speedModifier, world, frame, now, animated);
    // The emitter's velocity as it goes now, of a system in the world's space.
    const inherit = system.inherit, emitter = frame.velocity;
    if (inherit?.current && emitter) {
        const part = evaluateMinMax(inherit.curve, u, birth[B_R_INHERIT]);
        for (let i = 0; i < 3; i++) animated[i] += emitter[i] * part;
    }
    const noise = system.noise;
    let size = 1, spinX = 0, spinY = 0, spinZ = 0;
    if (noise) {
        const r = birth[B_R_NOISE], field = birth[B_FIELD];
        const f = noise.frequency;
        const x = now[P_POSITION] * f, y = now[P_POSITION + 1] * f, z = now[P_POSITION + 2] * f + scrolled(noise, birth[B_BIRTH] + middle, system.duration);
        // One curve for all three axes is evaluated once.
        strength[0] = evaluateMinMax(noise.strength[0], u, r) / (noise.damping ? f : 1);
        strength[1] = noise.strength[1] === noise.strength[0] ? strength[0] : evaluateMinMax(noise.strength[1], u, r) / (noise.damping ? f : 1);
        strength[2] = noise.strength[2] === noise.strength[0] ? strength[0] : evaluateMinMax(noise.strength[2], u, r) / (noise.damping ? f : 1);
        const position = evaluateMinMax(noise.positionAmount, u, birth[B_R_NOISE_AMOUNT]);
        if (position !== 0) {
            noiseAt(noise, field, x, y, z, 0, r, noised);
            for (let i = 0; i < 3; i++) animated[i] += noised[i] * strength[i] * position;
        }
        // Degrees a second.
        const turning = evaluateMinMax(noise.rotationAmount, u, birth[B_R_NOISE_AMOUNT]) * Math.PI / 180;
        if (turning !== 0) {
            noiseAt(noise, field, x, y, z, 1, r, noised);
            if (system.rotation3D) {
                spinX = noised[0] * strength[0] * turning;
                spinY = noised[1] * strength[1] * turning;
            }
            spinZ = noised[2] * strength[2] * turning;
        }
        const sizing = evaluateMinMax(noise.sizeAmount, u, birth[B_R_NOISE_AMOUNT]);
        if (sizing !== 0) {
            noiseAt(noise, field, x, y, z, 2, r, noised);
            size = Math.max(1 + noised[0] * strength[0] * sizing, 0);
        }
    }

    for (let i = 0; i < 3; i++) total[i] = now[P_VELOCITY + i] + accelerated[i] * h + animated[i];
    const limit = system.limit;
    if (limit) {
        const r = birth[B_R_LIMIT];
        const dampen = h === path.step ? path.dampen : dampenOver(limit, h);
        if (limit.separate) {
            // Along the axes of the space the limit is in.
            const turned = limit.worldSpace !== world;
            if (turned) turn(frame.rotation, total, world);
            for (let i = 0; i < 3; i++) {
                const most = Math.abs(evaluateMinMax(limit.axes[i], u, r)), along = Math.abs(total[i]);
                if (along > most) total[i] *= (along - (along - most) * dampen) / along;
            }
            if (turned) turn(frame.rotation, total, !world);
        } else {
            const most = Math.abs(evaluateMinMax(limit.magnitude, u, r)), speed = Math.sqrt(total[0] * total[0] + total[1] * total[1] + total[2] * total[2]);
            if (speed > most) {
                const kept = (speed - (speed - most) * dampen) / speed;
                for (let i = 0; i < 3; i++) total[i] *= kept;
            }
        }
        if (limit.drag) {
            let drag = evaluateMinMax(limit.drag, u, birth[B_R_DRAG]);
            if (limit.dragBySize) {
                const over = system.sizeOverLifetime ? evaluateMinMax(system.sizeOverLifetime[0], u, birth[B_R_SIZE_OVER]) : 1;
                const largest = Math.max(Math.abs(birth[B_SIZE]), Math.abs(birth[B_SIZE + 1]), Math.abs(birth[B_SIZE + 2])) * over * size;
                drag *= largest * largest;
            }
            if (limit.dragBySpeed) drag *= Math.sqrt(total[0] * total[0] + total[1] * total[1] + total[2] * total[2]);
            // Over the step, as it would slow it bit by bit; a long step takes it no further than to a stop.
            const kept = Math.exp(-drag * h);
            for (let i = 0; i < 3; i++) total[i] *= kept;
        }
    }
    for (let i = 0; i < 3; i++) {
        const own = total[i] - animated[i];
        now[P_POSITION + i] += ((now[P_VELOCITY + i] + own) / 2 + animated[i]) * h;
        now[P_VELOCITY + i] = own;
        now[P_MOVED + i] = total[i];
    }
    // The turn a curve of its speed gives it, at the speed it moved at over the step; a fixed one adds up as the turn over its lifetime does (`particleAt`).
    const bySpeed = system.rotationBySpeed;
    if (bySpeed?.curved) {
        const at = speedIn(bySpeed, Math.sqrt(total[0] * total[0] + total[1] * total[1] + total[2] * total[2]));
        for (let i = 0; i < 3; i++) {
            const axis = bySpeed.value[i];
            if (axis.mode !== MV_MIN_MAX_CURVE && axis.mode !== MV_MIN_MAX_TWO_CURVES) continue;
            const r = birth[B_R_SPEED_SPIN + i];
            const turning = (r < 0 || Object.is(r, -0) ? -1 : 1) * evaluateMinMax(axis, at, Math.abs(r));
            if (i === 0) spinX += turning;
            else if (i === 1) spinY += turning;
            else spinZ += turning;
        }
    }
    now[P_SPIN] += spinX * h;
    now[P_SPIN + 1] += spinY * h;
    now[P_SPIN + 2] += spinZ * h;
    now[P_SIZE] = size;
    path.steps++;
    path.beforeAge = path.age;
    path.age = next;
    remember(path);
}

/**
 * Takes the path of the particle of `birth` to the steps on either side of the age `age`: on from
 * where it is, or from its birth again where it has gone past them. Says how far between the two
 * the age lies, from 0 to 1.
 */
export function stepParticlePath(system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, path: MvParticlePath): number {
    age = Math.max(age, 0);
    if (path.steps < 0 || path.beforeAge > age) startPath(system, birth, frame, path);
    while (path.age <= age) step(system, birth, frame, path);
    return (age - path.beforeAge) / (path.age - path.beforeAge);
}

/**
 * Works out the particle of `birth` (`particleBirth`) at the age `age` into `out`, in the space
 * it is simulated in: the system's own, or the world's (`MvParticleSystem.worldSpace`). `frame` is
 * how the system stands in the world now. A particle of a stepped system is taken along its path
 * `path` where it is given, the frame standing for how the system stood at each step it takes.
 */
export function particleAt(
    system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, out: MvParticleState, path: MvParticlePath | null = null,
): void {
    const lifetime = birth[B_LIFETIME];
    const u = lifetime > 0 ? age / lifetime : 0;
    const world = system.worldSpace;
    const { position, velocity, size, rotation, color, uv } = out;
    let sized = 1;
    if (system.stepped && path) {
        const between = stepParticlePath(system, birth, age, frame, path);
        const { now, before } = path;
        for (let i = 0; i < 3; i++) {
            position[i] = before[P_POSITION + i] + (now[P_POSITION + i] - before[P_POSITION + i]) * between;
            velocity[i] = before[P_MOVED + i] + (now[P_MOVED + i] - before[P_MOVED + i]) * between;
            rotation[i] = before[P_SPIN + i] + (now[P_SPIN + i] - before[P_SPIN + i]) * between;
        }
        sized = before[P_SIZE] + (now[P_SIZE] - before[P_SIZE]) * between;
    } else {
        const speed = birth[B_SPEED];
        for (let i = 0; i < 3; i++) {
            const direction = birth[B_DIRECTION + i];
            const start = direction * speed + birth[B_INHERIT + i];
            position[i] = birth[B_POSITION + i] + start * age;
            velocity[i] = start;
            rotation[i] = 0;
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
    }

    const sizeOver = system.sizeOverLifetime;
    const { colorBySpeed, sizeBySpeed, rotationBySpeed } = system;
    const speed = colorBySpeed || sizeBySpeed || rotationBySpeed ? Math.sqrt(velocity[0] * velocity[0] + velocity[1] * velocity[1] + velocity[2] * velocity[2]) : 0;
    // One curve for all three axes is evaluated once.
    let over = 1, bySpeed = 1;
    for (let i = 0; i < 3; i++) {
        if (sizeOver && (i === 0 || sizeOver[i] !== sizeOver[i - 1])) over = evaluateMinMax(sizeOver[i], u, birth[B_R_SIZE_OVER]);
        if (sizeBySpeed && (i === 0 || sizeBySpeed.value[i] !== sizeBySpeed.value[i - 1])) bySpeed = evaluateMinMax(sizeBySpeed.value[i], speedIn(sizeBySpeed, speed), birth[B_R_SIZE_OVER]);
        size[i] = birth[B_SIZE + i] * over * bySpeed * sized;
    }
    const spin = system.rotationOverLifetime;
    for (let i = 0; i < 3; i++) {
        const r = birth[B_R_SPIN + i];
        // The sign of the random number says which way the particle turns; what noise turns it by is in already.
        rotation[i] += birth[B_ROTATION + i] + (spin ? (r < 0 || Object.is(r, -0) ? -1 : 1) * spin[i].first(u, Math.abs(r)) * lifetime : 0);
    }
    if (rotationBySpeed) {
        // A fixed speed of turning, whatever the particle's speed, adds up over its age; one by a curve of its speed is stepped.
        for (let i = 0; i < 3; i++) {
            const axis = rotationBySpeed.value[i];
            if (axis.mode === MV_MIN_MAX_CURVE || axis.mode === MV_MIN_MAX_TWO_CURVES) continue;
            const r = birth[B_R_SPEED_SPIN + i];
            rotation[i] += (r < 0 || Object.is(r, -0) ? -1 : 1) * evaluateMinMax(axis, 0, Math.abs(r)) * age;
        }
    }
    for (let i = 0; i < 4; i++) color[i] = birth[B_COLOR + i];
    if (system.colorOverLifetime) {
        evaluateMinMaxGradient(system.colorOverLifetime, u, birth[B_R_COLOR_OVER], scratch);
        for (let i = 0; i < 4; i++) color[i] *= scratch[i];
    }
    if (colorBySpeed) {
        evaluateMinMaxGradient(colorBySpeed.value, speedIn(colorBySpeed, speed), birth[B_R_COLOR_OVER], scratch);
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
    particleAt(system, onceBirth, particle.age, frame, out, system.stepped ? particlePath(system) : null);
}

/** The rotation of Unity's Euler angles in radians for a particle (`MvParticleState.rotation`), as a quaternion. */
export function particleRotation(rotation: ArrayLike<number>): [number, number, number, number] {
    const degrees = 180 / Math.PI;
    return unityEuler(rotation[0] * degrees, rotation[1] * degrees, rotation[2] * degrees);
}

export { rotateByQuaternion };
