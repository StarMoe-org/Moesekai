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
 * of the velocity module, the turn a curve by its speed gives it, the velocity it takes from a
 * moving emitter frame after frame, and a speed modifier that changes over its lifetime), what it does cannot be added up from its
 * start alone: a particle of such a system is stepped instead, from its birth, by a fixed step of
 * a sixtieth of a second (longer for one that lives long, `MV_PARTICLE_LIFE_STEPS`; and a few steps
 * for the part of its life before a prewarmed system started, `MV_PARTICLE_PREWARM_STEPS`), and
 * taken between the two steps it lies between (`MvParticlePath`). The steps are counted from the
 * particle's own birth, so a particle played to a time and one sought to it are the same. So is a
 * particle that collides with the planes of the collision module (`MvParticleCollision`): each step
 * it is pushed back out of a plane it went into, bounces off it, and may lose its life there.
 *
 * A system may emit the particles of others, its sub emitters (`MvSubEmitter`): as each of its own
 * is born, over that one's life, from where it is; as it dies, where it died; and as it collides,
 * where it did. Such a system does not emit on its own. Where and when the particles of a sub
 * emitter are born follows from its parent's path, so they are worked out as the others are: each
 * parent's emission (`subEmission`, `MvDistanceEmission`) is a system of its own that started at
 * the event, of random numbers of its own (`subSeed`), and its particles take on what the sub
 * emitter says of their parent's colour, size, turn, lifetime and time (`subParticleBirth`).
 *
 * A particle's colour, size and turn may also follow its speed (`MvParticleBySpeed`): the colour and
 * the size by how fast it goes as it is drawn, the turn by a speed of turning that is either fixed,
 * which adds up as the turn over its lifetime does, or a curve of its speed, which is stepped; and
 * the frame of its texture sheet may follow its speed as it is drawn (`MvParticleSheet.bySpeed`). Its
 * lifetime may follow the speed of its emitter as it is emitted, and in the world's space it may
 * take on a part of the emitter's velocity.
 *
 * What a particle takes of its emitter is taken from where the emitter has been
 * (`MvParticleFrame.emitter`, `core/emitterPath.ts`), at the particle's birth, not as the emitter
 * stands when the particle is first worked out: a particle of the world's space starts where, and
 * turned as, its system stood as it was born, between the frames kept; it inherits the velocity
 * of the frame it was born in (or, as it goes, that of the frame ending at the start of each of
 * its steps), and lives by the speed of that frame; and the places of the trail a system of its
 * own space leaves in the world (`MvParticleTrail.leftInWorld`) are each where the system stood as
 * it was left. Played to a time
 * or sought to it, the path is that of the same frames, so the particles are the same.
 *
 * A particle may leave a trail (`MvParticleTrail`, `particleTrail`): where it has been over the
 * last part of its lifetime, sought again each frame from its path (on a grid from its birth for
 * one worked out from its start, the places of its steps for one stepped), so that a trail played
 * and sought is the same; one that does not die with its particle keeps the particle in the list
 * for as long as it outlasts it. Or its system's particles alive are joined into ribbons by their
 * age (`particleRibbons`), which may hang from the system's node (`attachToTransform`).
 *
 * A system's collision planes may be nodes of another scene of the effects' bundle, a prefab no clip
 * places: they stand where that prefab puts them (`MvCollisionPlane`).
 *
 * The other modules a system may have do nothing that is drawn in the game's videos: no shader of
 * their particles reads the custom data (`CustomDataModule`), and nothing of the game's effects or
 * stages is a wind zone or a force field, which the external forces (`ExternalForcesModule`) are
 * those of.
 *
 * The trigger module of the game's effects lists no collider to test its particles against, so it
 * does nothing (`triggerActs`). A shape may turn each particle to the way it starts to go
 * (`alignedTurn`).
 *
 * The clips of an effect may animate the fields of its systems (`MvParticleAnimation`,
 * `core/particleCurves.ts`): the values they give are taken on a grid of frames from the start of
 * the clip, as the game's animator writes them each frame before the system plays it. How fast a
 * system plays is then the sum of its speed over the frames up to a time (`particleSystemTime`);
 * what it emits at its rate is added up frame after frame (`emissionCells`), and its bursts take
 * their count at their frame; a particle takes its start values, and its place on its shape, at the
 * frame it is born in; and the modules that move and turn a particle as it goes take theirs at the
 * frame of each of its steps, so that a system of such a module is stepped. The size and the colour
 * over a lifetime take those of the frame drawn.
 *
 * A system may also emit over the distance its node goes in the world (`particlesByOwnDistance`),
 * on the same grid of frames; where its node was at each is what the caller tells.
 *
 * A shape may be the mesh of a renderer of the scene (`MvParticleShape.rendererRef`): its particles
 * start on that mesh as on the mesh of a shape of a mesh.
 *
 * A texture sheet may be of sprites rather than of a grid (`MvParticleSheet.sprites`,
 * `sheetSpriteObjects`): its frames go by as those of a grid of one row, and each is the part of
 * the texture its sprite covers.
 *
 * Left out, and noted: the lights module (no system of the game's effects has it on), a trigger
 * module that would act (none does), collision with the world, the pivot and the size of a sprite
 * of a full rect in a texture sheet (none of the game's sprites is of one), a sheet of sprites the
 * caller could not read, the shapes of a skinned renderer (none of the game's effects has one) or
 * of a sprite (nor of one), and a shape of a renderer that names no renderer (three systems of
 * 0536), or one of another scene of the file (none), which starts its particles at the middle; a
 * shape of a renderer that stands, or that a clip moves, apart from its system (none:
 * `particles.ts` takes the mesh where the system is); ribbons of a sub emitter split by their
 * parents (no such sub emitter in the game's effects, `MvParticleTrail.splitByParent`); a stretched
 * particle's stretch by the camera's velocity (`m_CameraVelocityScale`, drawn by `particles.ts`
 * without it); and the fields the clips animate of a sub emitter's system, which emits for its
 * parents as it is stored (no clip of the game's effects that plays on an instance animates one, so
 * it is noted and nothing more). A system below a node a clip switches on some time after the clip
 * starts plays from the clip's start all the same, its particles of the time before where the node
 * was then; Unity would, it is taken, start it as the node is switched on (`playOnAwake`), with
 * none of those (as in 0489's `tr_sub_b`, whose `B012`/`B013` are switched on 3 seconds in).
 */
import { mvHypot3 } from "./hypot.ts";
import { documentNumber } from "./curve.ts";
import {
    constantMinMax, evaluateMinMax, evaluateMinMaxGradient, evaluateMinMaxScaled, isZeroMinMax, maxOfMinMax, MV_MIN_MAX_CURVE, MV_MIN_MAX_TWO_CURVES, MvMinMaxIntegral,
    readMinMaxCurve, readMinMaxGradient, type MvMinMaxCurve, type MvMinMaxGradient,
} from "./minMax.ts";
import {
    MV_BURST_COUNT, MV_EMISSION_ENABLED, MV_NOISE_FREQUENCY, MV_SHAPE_RADIUS, MV_SHAPE_SCALE, MV_SIMULATION_SPEED, MV_SIZE_ENABLED, type MvParticleCurves,
} from "./particleCurves.ts";
import { noise1, noise2, noise3Times3 } from "./noise.ts";
import { MV_TRAIL_COLOR, MV_TRAIL_POINT, MV_TRAIL_WIDTH, trailAlong } from "./trail.ts";
import { emitFromShape, MV_SHAPE_RANDOMS, readParticleShape, rendererPath, rotateByQuaternion, unityEuler, type MvParticleShape } from "./particleShape.ts";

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

/**
 * One frame of a texture sheet of sprites: the part of the sprites' texture it covers,
 * `[u0, v0, u1, v1]`, v upwards as Unity's (`spriteTextureRect`).
 */
export type MvSheetSprite = readonly [number, number, number, number];

/**
 * The texture sheet animation module (`UVModule`): a grid of frames (`mode` 0), or a list of
 * sprites (`mode` 1, `sprites`), which go by as the frames of a grid of one row do.
 */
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
    /** Frames a second where the frames go by at a rate; 0 where they go by over the lifetime or by speed. */
    readonly fps: number;
    /**
     * Where the frames go by the particle's speed (`timeMode` 1): the range of speeds that stands
     * for its lifetime, through which the frames go `cycles` times, as the modules by speed read
     * theirs; null otherwise.
     */
    readonly bySpeed: MvParticleBySpeed<null> | null;
    readonly flipU: number;
    readonly flipV: number;
    /**
     * The sprites of a sheet of sprites, a frame each, in the order the module lists them; null
     * for a grid, or for sprites the caller could not read (the whole texture is drawn as one frame then, the grid the module stores not used).
     */
    readonly sprites: readonly MvSheetSprite[] | null;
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
 * - the speed it scrolls at over the system's time, which moves the whole field (`noiseAt`);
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

/**
 * The trails module (`TrailModule`). In its first mode each particle that the ratio picks leaves a
 * trail of the places it has been at over the last part of its lifetime (`lifetime`, a part of the
 * particle's lifetime by its age, times its size where `sizeAffectsLifetime`): a new place each
 * time it has gone `minVertexDistance` on from the last, and dying with it or fading out after
 * (`dieWithParticles`). In the second (`ribbon`) the particles alive are joined one to the next by
 * their age, in `ribbonCount` ribbons. Along its length, from the particle (0) to its end (1), a
 * trail is as wide as `widthOverTrail` times the particle's size where `sizeAffectsWidth`, of the
 * colour of `colorOverTrail` times `colorOverLifetime` at the particle's age, times the particle's
 * own where `inheritParticleColor`; its texture is stretched along it once, tiled by the length,
 * spread over its places evenly or repeated at each (`textureMode`), as many times as the scale
 * says. It is drawn with the second material of the renderer, facing the camera.
 *
 * Ribbons may hang from the system's node (`attachToTransform`, Unity's
 * `attachRibbonsToTransform`): Unity's manual says each gets a place more, at the node. Which end
 * it goes to and how wide and of which colour the ribbon is there it does not say; the player puts
 * it before the youngest particle, where a system that emits from its node has its newest, as wide
 * and of the colour of the youngest. Ribbons of a sub emitter's particles split by their parents
 * (`splitSubEmitterRibbons`) are not: of the game's effects only one system asks for it, and it is
 * no sub emitter, which is where alone it means anything.
 */
export interface MvParticleTrail {
    readonly ribbon: boolean;
    readonly ribbonCount: number;
    readonly attachToTransform: boolean;
    /** Whether the ribbons of a sub emitter's particles would join those of each parent apart (`splitSubEmitterRibbons`): noted where it is one, and not done. */
    readonly splitByParent: boolean;
    readonly ratio: number;
    readonly lifetime: MvMinMaxCurve;
    readonly minVertexDistance: number;
    readonly dieWithParticles: boolean;
    /** Unity's `ParticleSystemTrailTextureMode`: 0 stretched, 1 tiled, 2 spread over the places, 3 repeated at each. */
    readonly textureMode: number;
    readonly textureScale: readonly [number, number];
    readonly sizeAffectsWidth: boolean;
    readonly sizeAffectsLifetime: boolean;
    readonly inheritParticleColor: boolean;
    readonly colorOverLifetime: MvMinMaxGradient;
    readonly widthOverTrail: MvMinMaxCurve;
    readonly colorOverTrail: MvMinMaxGradient;
    /**
     * Whether the places of the trails of a system of its own space stay where they were left in
     * the world (`worldSpace`) rather than going with the system: each is taken to the world by how
     * the system stood as it was left (`MvParticleFrame.emitter`).
     */
    readonly leftInWorld: boolean;
}

/** Unity's events a sub emitter emits on (`ParticleSystemSubEmitterType`): a parent's birth, its collision, its death. */
export const MV_SUB_BIRTH = 0;
export const MV_SUB_COLLISION = 1;
export const MV_SUB_DEATH = 2;
/** What a sub emitter's particles take on of their parent (`ParticleSystemSubEmitterProperties`), as bits. */
export const MV_INHERIT_COLOR = 1;
export const MV_INHERIT_SIZE = 2;
export const MV_INHERIT_ROTATION = 4;
export const MV_INHERIT_LIFETIME = 8;
export const MV_INHERIT_DURATION = 16;

/**
 * One sub emitter of the sub emitters module (`SubModule`): the system it emits the particles of,
 * by its place among the components of the document; the event it emits on; what its particles
 * take on of their parent; and the part of the events it emits on (`emitProbability`), by the
 * parent's random number.
 */
export interface MvSubEmitter {
    readonly component: number;
    readonly type: number;
    readonly inherit: number;
    readonly probability: number;
}

/**
 * The collision module (`CollisionModule`) with planes (`type` 0): each plane, a node whose place
 * and up (its y) are those of the plane, keeps the particles on the side its up is on. A particle
 * that goes into one, of a radius of half its size times `radiusScale` round its middle, is put back onto
 * it; of its velocity, that into the plane is turned back, times `bounce`, and all of it then loses
 * `dampen` of itself; it loses `lifetimeLoss` of its whole lifetime; and it dies where it is slower
 * than `minKillSpeed` or faster than `maxKillSpeed` after, or has no life left. The three are curves
 * over its lifetime. `planes` are the nodes, by their paths in the scene; null for none.
 *
 * A plane may also be a node of another scene of the effects' bundle (`MvCollisionPlane.scene`):
 * the game's prefabs can only refer to another prefab as the asset it is, never to an instance of
 * it, so the plane is that prefab's node where the prefab itself stands, which is where its
 * nodes are put in their own scene, whatever instances of it the clips place. The two scenes of
 * this kind in the game's effects (0127 and 101270, four systems) are the prefab `Plane_z_01`,
 * which no clip places, at the origin and not turned: the floor. That Unity collides with the
 * transform of a prefab asset as it would with one in the scene is an assumption.
 */
export interface MvCollisionPlane {
    /** The path of the node in its scene, `""` for the scene's root. */
    readonly node: string;
    /** The scene of the effects' model file it is of; null for the system's own. */
    readonly scene: number | null;
}

export interface MvParticleCollision {
    readonly planes: readonly (MvCollisionPlane | null)[];
    readonly dampen: MvMinMaxCurve;
    readonly bounce: MvMinMaxCurve;
    readonly lifetimeLoss: MvMinMaxCurve;
    readonly minKillSpeed: number;
    readonly maxKillSpeed: number;
    readonly radiusScale: number;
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
    /**
     * Whether each particle starts turned to the way it is emitted in, the start rotation added
     * (`ShapeModule.alignToDirection`, `alignedTurn`); it is then drawn turned about all three
     * axes, as one of a start rotation by axis is.
     */
    readonly aligned: boolean;
    /** The part of the particles that turn the other way. */
    readonly flipRotation: number;
    readonly startColor: MvMinMaxGradient;
    readonly gravityModifier: MvMinMaxCurve;
    /** The rate of emission over the system's time; null where it emits nothing at a rate. */
    readonly rate: MvMinMaxIntegral | null;
    readonly bursts: readonly Burst[];
    readonly shape: MvParticleShape | null;
    /** Velocity over lifetime, by axis, and whether in the world's space; the speed modifier multiplies it, as it does all the particle moves at (`speedModifier`). */
    readonly velocity: { readonly axes: readonly [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral]; readonly worldSpace: boolean } | null;
    /**
     * The speed modifier where it is fixed, 1 where it is a curve or random (`speedModifierCurve`).
     * Either way it multiplies the whole of the particle's speed as it moves: its own velocity,
     * which is its start speed, the emitter's velocity it took as it was born, and what gravity and
     * force gave it since, and the velocity module, the orbit and its push. The noise and the
     * emitter's velocity it takes as it goes it does not. Unity's manual has it multiply the speed
     * of the particles "along/around their current direction of travel"; that it takes in what
     * gravity and force gave is an assumption, as is that the limit of velocity and its drag act on
     * the speed it moves at, the modifier's with the rest.
     */
    readonly speedModifier: number;
    /** The speed modifier where it is a curve or random: it is read at the particle's age in each step. Null where it is fixed. */
    readonly speedModifierCurve: MvMinMaxCurve | null;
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
    /** The trails its particles leave, or the ribbons that join them (`MvParticleTrail`); null for none. */
    readonly trail: MvParticleTrail | null;
    /**
     * How long a particle stays in its list after it dies (`particlesAlive`): the longest its trail
     * outlasts it, where the trail does not die with it; 0 otherwise.
     */
    readonly linger: number;
    /** The sub emitters of its sub emitters module, those that name a system; none where it is off. */
    readonly subEmitters: readonly MvSubEmitter[];
    /** The collision module with planes; null where it is off, or collides with the world, which the player has nothing of. */
    readonly collision: MvParticleCollision | null;
    /** How many particles it emits for each unit its emitter goes, over the system's time (`EmissionModule.rateOverDistance`); null for none. */
    readonly rateOverDistance: MvMinMaxCurve | null;
    /** How many of the places a stepped particle was at, one a step, it keeps: those of its trail. */
    readonly historyLength: number;
    /** The longest a particle may live. */
    readonly maxLifetime: number;
    /** What the clips of its effect animate of it; null where they animate nothing. */
    readonly animation: MvParticleAnimation | null;
}

/** The scalar and the lower constant a clip gives a value (`MvMinMaxCurve`) at each frame of its grid; null for one it does not animate. */
export interface MvAnimatedScalars {
    readonly scalar: Float32Array | null;
    readonly minScalar: Float32Array | null;
}

/** The parts of the upper and the lower colour a clip gives a colour (`MvMinMaxGradient`) at each frame, red to alpha; null for a part it does not animate. */
export interface MvAnimatedColors {
    readonly max: readonly (Float32Array | null)[];
    readonly min: readonly (Float32Array | null)[];
}

/**
 * What the clips of an effect animate of one of its systems (`core/particleCurves.ts`), as the
 * system's values take it in: each value a clip animates the scalars of, by the value itself, and
 * each colour; how fast the system plays, as its own time at each frame (`clock`, the sum of the
 * speed over the frames before, without its delay); whether its emission and its size over its
 * lifetime are on, how many bursts it has, its noise's frequency and the size of its shape, by
 * frame. `emission` says that what it emits at its rate changes with the clips, `spin` that its
 * rotation over its lifetime does, which is then stepped.
 */
export interface MvParticleAnimation {
    readonly curves: MvParticleCurves;
    readonly scalars: ReadonlyMap<MvMinMaxCurve, MvAnimatedScalars>;
    readonly colors: ReadonlyMap<MvMinMaxGradient, MvAnimatedColors>;
    readonly clock: Float64Array | null;
    readonly speed: Float32Array | null;
    readonly emissionEnabled: Float32Array | null;
    readonly burstCount: Float32Array | null;
    readonly sizeEnabled: Float32Array | null;
    readonly noiseFrequency: Float32Array | null;
    readonly shapeRadius: Float32Array | null;
    readonly shapeScale: readonly (Float32Array | null)[] | null;
    readonly emission: boolean;
    readonly spin: boolean;
    /** What it emits at its rate frame after frame, made once for the delay of its seed (`emissionCells`). */
    cells: MvEmissionCells | null;
    /** Its shape and its colours as the clips make them at a frame, by the frame, made as they are first needed. */
    readonly shapes: Map<number, MvParticleShape>;
    readonly gradients: Map<MvMinMaxGradient, Map<number, MvMinMaxGradient>>;
}

/**
 * What a system whose rate the clips animate emits at its rate (`emissionCells`): over each frame
 * of its grid, a stretch of its own time from `start` to `end`, at the rate of that frame, and the
 * count of what it has emitted by the end of it. The last goes on for ever, at the rate of the last
 * frame; a prewarmed system's loop before it started is in stretches of a frame, at the rate of the
 * first.
 */
export interface MvEmissionCells {
    readonly delay: number;
    readonly start: Float64Array;
    readonly end: Float64Array;
    readonly rate: Float64Array;
    readonly count: Float64Array;
    readonly length: number;
}

/** The modules a component document may store that the player does not work out, by what the notes call them. */
const UNWORKED: ReadonlyArray<readonly [string, string]> = [["LightsModule", "lights"]];

/** Unity's `ParticleSystemOverlapAction`: what the trigger module does with a particle inside, outside, entering or leaving its colliders. */
const OVERLAP_IGNORE = 0;

/**
 * Whether the trigger module (`TriggerModule`) of the stored fields does anything to a particle:
 * it tests its particles against the colliders it lists (`primitives`), each step, and does what
 * its actions say to those inside them, outside all of them, entering one or leaving one. With no
 * collider listed none is ever inside, enters or leaves one; one outside them all is all of them,
 * so it is only an action on those outside that acts. Every trigger module of the game's effects
 * (123 systems, all of 0662) lists no collider and kills only those inside: it does nothing.
 * One that does act, against colliders or on those outside, is not worked out.
 */
export function triggerActs(module: unknown): boolean {
    if (!on(module)) return false;
    const colliders = ((module.primitives ?? []) as unknown[]).filter(collider => collider != null);
    return colliders.length > 0 || ((module.outside as number | undefined) ?? OVERLAP_IGNORE) !== OVERLAP_IGNORE;
}

type Fields = Record<string, unknown>;

const on = (module: unknown): module is Fields => typeof module === "object" && module !== null && (module as { enabled?: boolean }).enabled !== false;
const number = (value: unknown, fallback: number): number => (value === undefined ? fallback : documentNumber(value));

/** The values of a system read so far, by the paths a clip names them by (`MV_PARTICLE_FIELDS`), for the clips that animate them. */
type Named = Map<string, MvMinMaxCurve>;

/** Reads the value `stored` of a module at the path `path` (`EmissionModule.rateOverTime`), noting it in `named`. */
function readNamed(named: Named | null, path: string, stored: unknown, fallback = 0): MvMinMaxCurve {
    const value = readMinMaxCurve(stored, fallback);
    named?.set(path, value);
    return value;
}

function axes(module: Fields, prefix: string, names: readonly [string, string, string], named: Named | null): [MvMinMaxIntegral, MvMinMaxIntegral, MvMinMaxIntegral] {
    const [x, y, z] = names.map(name => new MvMinMaxIntegral(readNamed(named, `${prefix}.${name}`, module[name])));
    return [x, y, z];
}

/**
 * The objects of the effects' document a particle system of the stored fields `fields` names as the
 * sprites of its texture sheet (`UVModule.sprites`, `{"$ref": {"object": k}}` each), in order; -1
 * for one that names none. Null for a system whose sheet is not one of sprites.
 *
 * What the caller makes of them (`MvSheetSprite`, `particles.ts`) follows Unity's manual: the
 * sprites must all share one texture, which the renderer draws its material with in place of the
 * material's own `_MainTex` (0423's material is of a white texture of 2 by 2, and its sprites are of
 * a texture of fire; that it is `_MainTex` is an assumption); and a particle system takes a
 * sprite's pivot and size only from a sprite of a full rect, "the tight mesh type is not
 * supported". Every sprite of the game's sheets (0260, 0423) is of a tight mesh: a particle is
 * drawn as its usual quad round its centre, the part of the texture the sprite's render data
 * covers (`textureRect`, the box round its pixels) stretched over it. That a tight sprite is drawn
 * so is an assumption. A sprite of a full rect, which none of the game's sheets has, is drawn the
 * same, without its pivot and its size, and noted.
 */
export function sheetSpriteObjects(fields: Fields): number[] | null {
    const sheet = on(fields.UVModule) ? fields.UVModule : null;
    if (!sheet || sheet.mode !== 1 || !Array.isArray(sheet.sprites)) return null;
    return (sheet.sprites as Array<{ sprite?: { $ref?: { object?: unknown } } | null } | null>).map(entry => {
        const at = entry?.sprite?.$ref?.object;
        return typeof at === "number" ? at : -1;
    });
}

/**
 * The particle system of the stored fields `fields`. What it does that the player does not work
 * out is told to `note`, once for each thing. `curves` are the fields of it the clips of its effect
 * animate (`MvParticleAnimation`); a value a clip animates is not taken to do nothing for being 0
 * as stored, and a module a clip switches on is read though it is stored off. `sprites` are the
 * frames of a texture sheet of sprites, which the module names as objects of the effects' document
 * (`sheetSpriteObjects`): what the caller found of them, null where it found none.
 */
export function readParticleSystem(
    fields: Fields, note: (what: string) => void, curves: MvParticleCurves | null = null, sprites: readonly MvSheetSprite[] | null = null,
): MvParticleSystem {
    const named: Named | null = curves ? new Map() : null;
    const animated = (path: string): boolean => curves !== null && (curves.has(`${path}.scalar`) || curves.has(`${path}.minScalar`));
    const zero = (path: string, value: MvMinMaxCurve): boolean => !animated(path) && isZeroMinMax(value);
    const initial = (fields.InitialModule ?? {}) as Fields;
    for (const [module, what] of UNWORKED) if (on(fields[module])) note(what);
    if (triggerActs(fields.TriggerModule)) note("triggers");
    const shapeModule = on(fields.ShapeModule) ? fields.ShapeModule : null;
    const shapeType = shapeModule ? (shapeModule.type as number | undefined) ?? 4 : -1;
    if (shapeType === 6 && !shapeModule!.m_Mesh) note("a shape of no mesh");
    // A shape of a mesh renderer is that renderer's mesh, which the player gives it (`MvParticleShape.rendererRef`).
    // One that names no renderer starts its particles at the middle, as one of a shape of no mesh does: what Unity does then is not known.
    if ((shapeType === 13 || shapeType === 14) && !(shapeModule!.type === 13 ? shapeModule!.m_MeshRenderer : shapeModule!.m_SkinnedMeshRenderer)) note("a shape of a renderer that names none");
    else if (shapeType === 14) note("the shape of a skinned renderer");
    // One that names a renderer of another scene of the file (as a collision plane may name one), or names it in a way the
    // player does not read, is not given its mesh, and starts its particles at the middle too. None of the game's effects has one.
    else if (shapeType === 13 && rendererPath(shapeModule!.m_MeshRenderer) === null) note("a shape of a renderer of another scene");
    if (shapeType === 19 || shapeType === 20) note("the shape of a sprite");

    // A module a clip switches on and off is read whatever it stores, and is on at the frames the clip says.
    const emission = on(fields.EmissionModule) || curves?.has(MV_EMISSION_ENABLED) ? (fields.EmissionModule ?? {}) as Fields : null;
    const rateCurve = emission ? readNamed(named, "EmissionModule.rateOverTime", emission.rateOverTime) : constantMinMax(0);
    const rateOverDistance = emission ? readNamed(named, "EmissionModule.rateOverDistance", emission.rateOverDistance) : constantMinMax(0);
    // A clip that changes how many bursts there are chooses among all those stored.
    const burstCount = curves?.has(MV_BURST_COUNT) ? Infinity : (emission?.m_BurstCount as number | undefined) ?? Infinity;
    const bursts = ((emission?.m_Bursts ?? []) as Fields[]).slice(0, burstCount).map((burst, i) => ({
        time: number(burst.time, 0),
        count: readNamed(named, `EmissionModule.m_Bursts.Array.data[${i}].countCurve`, burst.countCurve),
        cycles: (burst.cycleCount as number | undefined) ?? 1,
        interval: number(burst.repeatInterval, 0.01),
        probability: number(burst.probability, 1),
    }));

    const velocityModule = on(fields.VelocityModule) ? fields.VelocityModule : null;
    const orbit = velocityModule ? readOrbit(velocityModule, named, animated) : null;
    const speedModifier = velocityModule ? readNamed(named, "VelocityModule.speedModifier", velocityModule.speedModifier, 1) : constantMinMax(1);
    // One a clip animates is read at each step, as one that changes over the lifetime is.
    const speedModifierCurve = speedModifier.mode !== 0 || animated("VelocityModule.speedModifier") ? speedModifier : null;
    const forceModule = on(fields.ForceModule) ? fields.ForceModule : null;
    if (forceModule?.randomizePerFrame) note("force at random each frame");

    const sizeModule = on(fields.SizeModule) || curves?.has(MV_SIZE_ENABLED) ? (fields.SizeModule ?? {}) as Fields : null;
    const sizeCurve = sizeModule ? readNamed(named, "SizeModule.curve", sizeModule.curve, 1) : null;
    const sizeOverLifetime = sizeModule && sizeCurve
        ? (sizeModule.separateAxes
            ? [sizeCurve, readNamed(named, "SizeModule.y", sizeModule.y, 1), readNamed(named, "SizeModule.z", sizeModule.z, 1)] as const
            : [sizeCurve, sizeCurve, sizeCurve] as const)
        : null;
    const rotationModule = on(fields.RotationModule) ? fields.RotationModule : null;
    const zeroSpin = new MvMinMaxIntegral(constantMinMax(0));
    const rotationOverLifetime = rotationModule
        ? (rotationModule.separateAxes
            ? axes(rotationModule, "RotationModule", ["x", "y", "curve"], named)
            : [zeroSpin, zeroSpin, new MvMinMaxIntegral(readNamed(named, "RotationModule.curve", rotationModule.curve))] as const)
        : null;

    const sheetModule = on(fields.UVModule) ? fields.UVModule : null;
    let sheet: MvParticleSheet | null = null;
    if (sheetModule) {
        // Sprites rather than a grid (`mode` 1) whose sprites the caller could not read are drawn as one frame of the whole texture.
        // Unity's Sprites mode does not use the stored `tilesX`/`tilesY` (the game's keep values of a grid in them, 0423's 5×5,
        // 0260's 2×2), so the grid is one tile then, not the stored one.
        const ofSprites = sheetModule.mode === 1;
        const unread = ofSprites && !sprites?.length;
        if (unread) note("texture sheet of sprites not read");
        sheet = {
            tilesX: unread ? 1 : Math.max((sheetModule.tilesX as number | undefined) ?? 1, 1),
            tilesY: unread ? 1 : Math.max((sheetModule.tilesY as number | undefined) ?? 1, 1),
            wholeSheet: (sheetModule.animationType ?? 0) === 0,
            row: sheetModule.rowMode === 1 ? -1 : sheetModule.rowMode === 0 ? (sheetModule.rowIndex as number | undefined) ?? 0 : 0,
            frameOverTime: readMinMaxCurve(sheetModule.frameOverTime),
            startFrame: readMinMaxCurve(sheetModule.startFrame),
            cycles: number(sheetModule.cycles, 1),
            fps: sheetModule.timeMode === 2 ? number(sheetModule.fps, 30) : 0,
            bySpeed: sheetModule.timeMode === 1 ? bySpeed(sheetModule, "speedRange", null) : null,
            flipU: number(sheetModule.flipU, 0),
            flipV: number(sheetModule.flipV, 0),
            sprites: ofSprites && sprites?.length ? sprites : null,
        };
        if (sheet.tilesX * sheet.tilesY <= 1 && !ofSprites) sheet = null;
    }

    const noise = readNoise(fields.NoiseModule, named, animated);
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
    const collision = readCollision(fields.CollisionModule, note);
    const subEmitters = readSubEmitters(fields.SubModule, note);
    // What the clips change of how a particle moves and turns as it goes is taken at each of its steps.
    const animatedSpin = rotationOverLifetime !== null && ["RotationModule.x", "RotationModule.y", "RotationModule.curve"].some(animated);
    const animatedMoves = ["x", "y", "z"].some(axis => (velocityModule && animated(`VelocityModule.${axis}`)) || (forceModule && animated(`ForceModule.${axis}`)))
        || (noise !== null && (["strength", "strengthY", "strengthZ", "positionAmount", "rotationAmount", "sizeAmount"].some(name => animated(`NoiseModule.${name}`))
            || curves?.has(MV_NOISE_FREQUENCY) === true))
        || animatedSpin;
    const stepped = noise !== null || limit !== null || orbit !== null || inherit?.current === true || rotationBySpeed?.curved === true || collision !== null
        || speedModifierCurve !== null || animatedMoves;

    const looping = fields.looping !== false;
    const startLifetime = readNamed(named, "InitialModule.startLifetime", initial.startLifetime, 5);
    const size3D = initial.size3D === true, rotation3D = initial.rotation3D === true;
    const startSize = readNamed(named, "InitialModule.startSize", initial.startSize, 1);
    const startRotation = readNamed(named, "InitialModule.startRotation", initial.startRotation);
    // The emitter's speed may lengthen a life by as much as its curve goes; a clip, by as much as it ever makes it.
    const longest = (path: string, value: MvMinMaxCurve): number => {
        const most = maxOfMinMax(value);
        const scalars = curves?.range(`${path}.scalar`), mins = curves?.range(`${path}.minScalar`);
        if (!scalars && !mins) return most;
        let high = most;
        for (const scalar of scalars ?? [value.scalar]) for (const minScalar of mins ?? [value.minScalar]) high = Math.max(high, maxOfMinMax({ ...value, scalar, minScalar }));
        return high;
    };
    const maxLifetime = Math.max(longest("InitialModule.startLifetime", startLifetime) * (lifetimeBySpeed ? Math.max(maxOfMinMax(lifetimeBySpeed.value), 0) : 1), 0);
    // A trail is as long as a part of its particle's lifetime, times its size where the size says.
    const trail = readTrail(fields.TrailModule, worldSpace);
    const trailSeconds = trail && !trail.ribbon
        ? Math.max(maxOfMinMax(trail.lifetime), 0) * maxLifetime * (trail.sizeAffectsLifetime ? Math.max(longest("InitialModule.startSize", startSize), 1) : 1)
        : 0;
    const startColor = readMinMaxGradient(initial.startColor);
    const colorOverLifetime = on(fields.ColorModule) ? readMinMaxGradient(fields.ColorModule.gradient) : null;
    const rate = zero("EmissionModule.rateOverTime", rateCurve) ? null : new MvMinMaxIntegral(rateCurve);
    const system: MvParticleSystem = {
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
        startSpeed: readNamed(named, "InitialModule.startSpeed", initial.startSpeed, 5),
        startSize: size3D
            ? [startSize, readNamed(named, "InitialModule.startSizeY", initial.startSizeY, 1), readNamed(named, "InitialModule.startSizeZ", initial.startSizeZ, 1)]
            : [startSize, startSize, startSize],
        size3D,
        startRotation: rotation3D
            ? [readNamed(named, "InitialModule.startRotationX", initial.startRotationX), readNamed(named, "InitialModule.startRotationY", initial.startRotationY), startRotation]
            : [constantMinMax(0), constantMinMax(0), startRotation],
        rotation3D,
        aligned: shapeModule?.alignToDirection === true,
        flipRotation: number(initial.randomizeRotationDirection, 0),
        startColor,
        gravityModifier: readNamed(named, "InitialModule.gravityModifier", initial.gravityModifier),
        rate,
        bursts,
        shape: readParticleShape(fields.ShapeModule),
        velocity: velocityModule ? { axes: axes(velocityModule, "VelocityModule", ["x", "y", "z"], named), worldSpace: velocityModule.inWorldSpace === true } : null,
        speedModifier: speedModifierCurve ? 1 : speedModifier.scalar,
        speedModifierCurve,
        force: forceModule ? { axes: axes(forceModule, "ForceModule", ["x", "y", "z"], named), worldSpace: forceModule.inWorldSpace === true } : null,
        colorOverLifetime,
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
        trail,
        subEmitters,
        collision,
        rateOverDistance: zero("EmissionModule.rateOverDistance", rateOverDistance) ? null : rateOverDistance,
        linger: trail && !trail.ribbon && !trail.dieWithParticles ? trailSeconds : 0,
        historyLength: stepped && trailSeconds > 0 ? Math.min(Math.ceil(trailSeconds / MV_PARTICLE_STEP) + 2, MAX_HISTORY) : 0,
        maxLifetime,
        animation: null,
    };
    if (!curves || !named) return system;
    const colors = new Map<MvMinMaxGradient, MvAnimatedColors>();
    const colorOf = (gradient: MvMinMaxGradient | null, path: string): void => {
        if (!gradient) return;
        const parts = (which: string): (Float32Array | null)[] => ["r", "g", "b", "a"].map(part => curves.column(`${path}.${which}.${part}`));
        const max = parts("maxColor"), min = parts("minColor");
        if ([...max, ...min].some(column => column !== null)) colors.set(gradient, { max, min });
    };
    colorOf(startColor, "InitialModule.startColor");
    colorOf(colorOverLifetime, "ColorModule.gradient");
    const scalars = new Map<MvMinMaxCurve, MvAnimatedScalars>();
    for (const [path, value] of named) {
        const scalar = curves.column(`${path}.scalar`), minScalar = curves.column(`${path}.minScalar`);
        if (scalar || minScalar) scalars.set(value, { scalar, minScalar });
    }
    const speed = curves.column(MV_SIMULATION_SPEED);
    const emissionEnabled = emission ? curves.column(MV_EMISSION_ENABLED) : null;
    const shapeScale = MV_SHAPE_SCALE.map(name => curves.column(name));
    const animation: MvParticleAnimation = {
        curves, scalars, colors,
        clock: speed ? systemClock(speed, curves.step) : null,
        speed,
        emissionEnabled,
        burstCount: emission ? curves.column(MV_BURST_COUNT) : null,
        sizeEnabled: sizeModule ? curves.column(MV_SIZE_ENABLED) : null,
        noiseFrequency: noise ? curves.column(MV_NOISE_FREQUENCY) : null,
        shapeRadius: system.shape ? curves.column(MV_SHAPE_RADIUS) : null,
        shapeScale: system.shape && shapeScale.some(column => column !== null) ? shapeScale : null,
        emission: rate !== null && (scalars.has(rateCurve) || emissionEnabled !== null),
        spin: animatedSpin,
        cells: null,
        shapes: new Map(),
        gradients: new Map(),
    };
    return { ...system, animation };
}

/** The system's own time at each frame of a grid of `step` seconds, without its delay, from how fast it plays at each (`speed`): a frame plays the time since the one before at its own speed. */
function systemClock(speed: Float32Array, step: number): Float64Array {
    const clock = new Float64Array(speed.length);
    for (let k = 1; k < speed.length; k++) clock[k] = clock[k - 1] + Math.max(speed[k], 0) * step;
    return clock;
}

/** The most places a stepped particle keeps for its trail: ten seconds of steps. */
const MAX_HISTORY = 600;

/** The sub emitters of the stored module that name a system; none where it is off. Those on a trigger or by hand (`type` 3, 4) are not worked out. */
function readSubEmitters(module: unknown, note: (what: string) => void): MvSubEmitter[] {
    if (!on(module)) return [];
    const found: MvSubEmitter[] = [];
    for (const entry of (module.subEmitters ?? []) as Fields[]) {
        const ref = (entry.emitter as { $ref?: { component?: unknown } } | null)?.$ref;
        if (typeof ref?.component !== "number") continue;
        const type = (entry.type as number | undefined) ?? MV_SUB_BIRTH;
        if (type !== MV_SUB_BIRTH && type !== MV_SUB_COLLISION && type !== MV_SUB_DEATH) {
            note("sub emitters on a trigger or by hand");
            continue;
        }
        // Unity's "everything" is all the bits.
        const inherit = (entry.properties as number | undefined) ?? 0;
        found.push({ component: ref.component, type, inherit: inherit < 0 ? 31 : inherit, probability: Math.min(Math.max(number(entry.emitProbability, 1), 0), 1) });
    }
    return found;
}

/** The collision module of the stored fields, with planes; null where it is off, has no plane, or collides with the world, which is noted. */
function readCollision(module: unknown, note: (what: string) => void): MvParticleCollision | null {
    if (!on(module)) return null;
    if ((module.type ?? 0) !== 0) {
        // The game's scenes have no colliders for particles to collide with.
        note("collision with the world");
        return null;
    }
    const planes = ((module.m_Planes ?? []) as Array<{ $ref?: { node?: unknown; scene?: unknown } } | null>).map(plane => {
        const ref = plane?.$ref;
        if (!ref || typeof ref.node !== "string") return null;
        // A plane of another scene than the system's is that scene's node where it stands in its own (`MvCollisionPlane`).
        if (ref.scene !== undefined && typeof ref.scene !== "number") return null;
        return { node: ref.node, scene: typeof ref.scene === "number" ? ref.scene : null };
    });
    if (planes.every(plane => plane === null)) return null;
    return {
        planes,
        dampen: readMinMaxCurve(module.m_Dampen),
        bounce: readMinMaxCurve(module.m_Bounce, 1),
        lifetimeLoss: readMinMaxCurve(module.m_EnergyLossOnCollision),
        minKillSpeed: number(module.minKillSpeed, 0),
        maxKillSpeed: number(module.maxKillSpeed, 10000),
        radiusScale: number(module.radiusScale, 1),
    };
}

/** The trails module of the stored fields; null where it is off, or leaves no trail. */
function readTrail(module: unknown, worldSpace: boolean): MvParticleTrail | null {
    if (!on(module)) return null;
    const ribbon = module.mode === 1;
    const ratio = Math.min(Math.max(number(module.ratio, 1), 0), 1);
    if (!ribbon && ratio === 0) return null;
    // In Unity the places of a trail may stay in the world (`worldSpace`) while its system moves
    // its particles with its node: each is placed by how the system stood as it was left
    // (`particleTrail`). A ribbon joins the particles as they are, which this does not change.
    const leftInWorld = !ribbon && module.worldSpace === true && !worldSpace;
    const scale = (module.textureScale ?? {}) as { x?: unknown; y?: unknown };
    return {
        ribbon,
        ribbonCount: Math.max((module.ribbonCount as number | undefined) ?? 1, 1),
        attachToTransform: ribbon && module.attachRibbonsToTransform === true,
        splitByParent: ribbon && module.splitSubEmitterRibbons === true,
        ratio,
        lifetime: readMinMaxCurve(module.lifetime, 1),
        minVertexDistance: Math.max(number(module.minVertexDistance, 0.2), 0),
        dieWithParticles: module.dieWithParticles !== false,
        textureMode: (module.textureMode as number | undefined) ?? 0,
        textureScale: [number(scale.x, 1), number(scale.y, 1)],
        sizeAffectsWidth: module.sizeAffectsWidth !== false,
        sizeAffectsLifetime: module.sizeAffectsLifetime === true,
        inheritParticleColor: module.inheritParticleColor !== false,
        colorOverLifetime: readMinMaxGradient(module.colorOverLifetime),
        widthOverTrail: readMinMaxCurve(module.widthOverTrail, 1),
        colorOverTrail: readMinMaxGradient(module.colorOverTrail),
        leftInWorld,
    };
}

/** Three values by axis, all the first where the module does not give them by axis. */
function byAxis(
    module: Fields, separate: boolean, names: readonly [string, string, string], fallback: number, named: Named | null = null, prefix = "",
): [MvMinMaxCurve, MvMinMaxCurve, MvMinMaxCurve] {
    const read = (name: string): MvMinMaxCurve => readNamed(named, `${prefix}.${name}`, module[name], fallback);
    const first = read(names[0]);
    return separate ? [first, read(names[1]), read(names[2])] : [first, first, first];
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
function readOrbit(module: Fields, named: Named | null, animated: (path: string) => boolean): MvParticleOrbit | null {
    const names = ["orbitalX", "orbitalY", "orbitalZ"] as const, offsets = ["orbitalOffsetX", "orbitalOffsetY", "orbitalOffsetZ"] as const;
    const axes = byAxis(module, true, names, 0, named, "VelocityModule");
    const radial = readNamed(named, "VelocityModule.radial", module.radial);
    const turns = !axes.every(isZeroMinMax) || names.some(name => animated(`VelocityModule.${name}`));
    const pushes = !isZeroMinMax(radial) || animated("VelocityModule.radial");
    if (!turns && !pushes) return null;
    const offset = byAxis(module, true, offsets, 0, named, "VelocityModule");
    const centred = offset.every(isZeroMinMax) && !offsets.some(name => animated(`VelocityModule.${name}`));
    return { axes: turns ? axes : null, offset: centred ? null : offset, radial: pushes ? radial : null };
}

/** The noise module of the stored fields; null where it is off, or does nothing. */
function readNoise(module: unknown, named: Named | null = null, animated: (path: string) => boolean = () => false): MvParticleNoise | null {
    if (!on(module)) return null;
    const separate = module.separateAxes === true;
    const strength = byAxis(module, separate, ["strength", "strengthY", "strengthZ"], 1, named, "NoiseModule");
    const positionAmount = readNamed(named, "NoiseModule.positionAmount", module.positionAmount, 1);
    const rotationAmount = readNamed(named, "NoiseModule.rotationAmount", module.rotationAmount, 0), sizeAmount = readNamed(named, "NoiseModule.sizeAmount", module.sizeAmount, 0);
    const still = (value: MvMinMaxCurve, name: string): boolean => isZeroMinMax(value) && !animated(`NoiseModule.${name}`);
    if ((still(strength[0], "strength") && still(strength[1], separate ? "strengthY" : "strength") && still(strength[2], separate ? "strengthZ" : "strength"))
        || (still(positionAmount, "positionAmount") && still(rotationAmount, "rotationAmount") && still(sizeAmount, "sizeAmount"))) return null;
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
    R_LIFETIME_SPEED = R_SPEED_SPIN + 3, R_TRAIL = R_LIFETIME_SPEED + 1, R_TRAIL_VALUES = R_TRAIL + 1,
    R_COLLISION = R_TRAIL_VALUES + 1, R_SPEED_MODIFIER = R_COLLISION + 3;
/** The random numbers of the system itself, and of a burst, by the key they have. */
const R_DELAY = 0, R_PROBABILITY = 1, R_COUNT = 2, R_FIELD = 3;
/** What a particle is emitted by, in its key. */
const BY_RATE = 0, BY_BURST = 1, BY_DISTANCE = 2;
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
    /**
     * What the caller keeps for the particle (`particles.ts` keeps there what it was given as it was
     * emitted), for it to find again without looking it up; the object of a particle is taken for
     * another as its list goes on, so the caller tells whether it is still the particle's own.
     */
    memo: unknown;
}

/**
 * What bounds the emission of a sub emitter from one event of its parent (`particlesAlive`): it
 * emits nothing after `until`, in seconds of its own system since the event (the parent's death,
 * for one that emits over the parent's life; 0 for one of its death or a collision, which emits its
 * bursts alone). A second of its own is `ratio` seconds of the parent's, and the parent was `age`
 * old at the event, of a lifetime of `lifetime`: a particle that takes on its parent's lifetime
 * lives as long as it would times the part of its parent's lifetime left as it is born. One that
 * takes on its parent's time takes its system's curves at the time through its parent's loop
 * instead, the parent having been `loopAt` through its loop of `loopLength` seconds at the event,
 * or never looping where `loopLength` is 0.
 */
export interface MvSubEmission {
    until: number;
    ratio: number;
    age: number;
    lifetime: number;
    inheritLifetime: boolean;
    inheritDuration: boolean;
    loopAt: number;
    loopLength: number;
}

/** A sub emission bound by nothing but the parent's life, for `particlesAlive`. */
export function subEmission(): MvSubEmission {
    return { until: Infinity, ratio: 1, age: 0, lifetime: 0, inheritLifetime: false, inheritDuration: false, loopAt: 0, loopLength: 0 };
}

/** The time through its loop, from 0 to 1, of a particle born `birth` seconds after the event of `emission`, by its parent's loop. */
function parentLoopTime(emission: MvSubEmission, birth: number): number {
    if (!(emission.loopLength > 0)) return 0;
    const at = (emission.loopAt + birth * emission.ratio) / emission.loopLength;
    return at - Math.floor(at);
}

/**
 * How fast a system's node goes, for a lifetime by its speed (`LifetimeByEmitterSpeedModule`): one
 * speed for all, or the speed at each particle's birth, the system's own time.
 */
export type MvEmitterSpeed = number | ((birth: number) => number);

/** The lifetime the particle of `key`, born `birth` seconds into the system's time at `loopTime` through its loop, is given; `emitterSpeed` is how fast its emitter went. */
function lifetimeOf(system: MvParticleSystem, seed: number, key: number, loopTime: number, birth: number, emitterSpeed: MvEmitterSpeed, emission: MvSubEmission | null): number {
    const bySpeed = system.lifetimeBySpeed;
    const speed = bySpeed ? (typeof emitterSpeed === "number" ? emitterSpeed : emitterSpeed(birth)) : 0;
    let lifetime = valueOf(system.startLifetime, loopTime, particleRandom(seed, key, R_LIFETIME))
        * (bySpeed ? evaluateMinMax(bySpeed.value, speedIn(bySpeed, speed), particleRandom(seed, key, R_LIFETIME_SPEED)) : 1);
    // Unity: the closer the parent is to its death, the shorter the life; the part of its lifetime left, from 1 at its birth to 0 at its death.
    if (emission?.inheritLifetime && emission.lifetime > 0) lifetime *= Math.min(Math.max((emission.lifetime - emission.age - birth * emission.ratio) / emission.lifetime, 0), 1);
    return lifetime;
}

/** The delay of the system of seed `seed` before it starts, in seconds of its own; none for one prewarmed, which starts at once. */
function delayOf(system: MvParticleSystem, seed: number): number {
    return system.prewarm ? 0 : evaluateMinMax(system.startDelay, 0, particleRandom(seed, SYSTEM_KEY, R_DELAY));
}

/**
 * The system's own time `time` seconds after it started playing, without its delay: at its speed,
 * or, where a clip animates its speed, the sum of the speed of each frame over the time up to it.
 */
function clockAt(system: MvParticleSystem, time: number): number {
    const animation = system.animation, clock = animation?.clock;
    if (!clock || !animation.speed) return time * system.simulationSpeed;
    const speed = animation.speed, step = animation.curves.step, last = clock.length - 1;
    if (time <= 0 || last < 0) return time * Math.max(speed[0] ?? 0, 0);
    const k = Math.min(Math.ceil(time / step - 1e-9), last);
    // Past the last frame the speed of the last holds.
    if (time > last * step) return clock[last] + Math.max(speed[last], 0) * (time - last * step);
    return clock[k - 1] + Math.max(speed[k], 0) * (time - (k - 1) * step);
}

/** The time since the system started playing at which its own time, without its delay, is `own` (`clockAt`): the first where it stands still a while. */
function clipTimeAt(system: MvParticleSystem, own: number): number {
    const animation = system.animation, clock = animation?.clock;
    if (!clock || !animation.speed) return system.simulationSpeed > 0 ? own / system.simulationSpeed : 0;
    const speed = animation.speed, step = animation.curves.step, last = clock.length - 1;
    // Before it started playing (a prewarmed birth), at the speed of the first frame, as `clockAt` goes back.
    if (own <= 0 || last < 0) return speed[0] > 0 ? own / speed[0] : 0;
    if (own > clock[last]) return speed[last] > 0 ? last * step + (own - clock[last]) / speed[last] : last * step;
    let low = 0, high = last;
    while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (clock[middle] < own) low = middle;
        else high = middle;
    }
    const rate = Math.max(speed[high], 0);
    return low * step + (rate > 0 ? Math.min((own - clock[low]) / rate, step) : 0);
}

/** The time of the system `time` seconds after it started playing: after its delay, at its speed; below 0 before it starts. */
export function particleSystemTime(system: MvParticleSystem, seed: number, time: number): number {
    return clockAt(system, time) - delayOf(system, seed);
}

/** The time since the system of seed `seed` started playing at which its own time is `systemTime` (`particleSystemTime`). */
export function particleClipTime(system: MvParticleSystem, seed: number, systemTime: number): number {
    return clipTimeAt(system, systemTime + delayOf(system, seed));
}

/** The frame of the grid of the clips (`MvParticleCurves.index`) that holds at the system's own time `own`, without its delay; 0 for a system no clip animates. */
function frameAtOwn(system: MvParticleSystem, own: number): number {
    const animation = system.animation;
    return animation ? animation.curves.index(clipTimeAt(system, own)) : 0;
}

/**
 * The values the clips give the system being worked out, and the frame they are taken at, for the
 * values read next (`valueOf`): set before reading any value a clip may animate. Values are told
 * apart by themselves, so those of another system read in between are never mistaken for them.
 */
let liveScalars: ReadonlyMap<MvMinMaxCurve, MvAnimatedScalars> | null = null;
let liveFrame = 0;

function live(system: MvParticleSystem, frame: number): void {
    liveScalars = system.animation?.scalars ?? null;
    liveFrame = frame;
}

/** Lets go of the values of the clips of the system last worked out (`live`), as the systems are disposed of. */
export function forgetLiveParticleValues(): void {
    liveScalars = null;
    liveFrame = 0;
}

/** `value` at `t` for the random number `random`, with the scalars the clips give it at the live frame (`live`). */
function valueOf(value: MvMinMaxCurve, t: number, random: number): number {
    const animated = liveScalars?.get(value);
    if (!animated) return evaluateMinMax(value, t, random);
    const { scalar, minScalar } = animated;
    return evaluateMinMaxScaled(value, scalar ? scalar[liveFrame] : value.scalar, minScalar ? minScalar[liveFrame] : value.minScalar, t, random);
}

/** Whether a module whose being on a clip animates (`column`) is on at frame `k`; one no clip animates is. */
function onAt(column: Float32Array | null, k: number): boolean {
    return !column || column[k] > 0.5 || column[k] < -0.5;
}

/** The colour `gradient` as the clips make it at frame `k`: the colours they animate the parts of in place of those it stores. */
function gradientAt(system: MvParticleSystem, gradient: MvMinMaxGradient, k: number): MvMinMaxGradient {
    const animation = system.animation, colors = animation?.colors.get(gradient);
    if (!animation || !colors) return gradient;
    let byFrame = animation.gradients.get(gradient);
    if (!byFrame) animation.gradients.set(gradient, byFrame = new Map());
    let made = byFrame.get(k);
    if (!made) {
        const part = (columns: readonly (Float32Array | null)[], stored: readonly number[]): [number, number, number, number] =>
            [0, 1, 2, 3].map(i => (columns[i] ? columns[i]![k] : stored[i])) as [number, number, number, number];
        if (byFrame.size > 256) byFrame.clear();
        byFrame.set(k, made = { ...gradient, maxColor: part(colors.max, gradient.maxColor), minColor: part(colors.min, gradient.minColor) });
    }
    return made;
}

/** The shape of the system as the clips make it at frame `k`: its radius and its scale those they give. */
function shapeAt(system: MvParticleSystem, k: number): MvParticleShape | null {
    const shape = system.shape, animation = system.animation;
    if (!shape || !animation || (!animation.shapeRadius && !animation.shapeScale)) return shape;
    let made = animation.shapes.get(k);
    if (!made) {
        const radius = animation.shapeRadius, scale = animation.shapeScale;
        if (animation.shapes.size > 256) animation.shapes.clear();
        made = {
            ...shape,
            radius: radius ? { ...shape.radius, value: radius[k] } : shape.radius,
            scale: scale ? [0, 1, 2].map(i => (scale[i] ? scale[i]![k] : shape.scale[i])) as [number, number, number] : shape.scale,
        };
        animation.shapes.set(k, made);
    }
    // A mesh to start on is read after the system: the one read is taken.
    if (made.mesh !== shape.mesh) made.mesh = shape.mesh;
    return made;
}

/**
 * What the system of a delay `delay` emits at its rate, where the clips animate it
 * (`MvEmissionCells`): frame after frame of their grid, the stretch of its own time the frame
 * plays, at the rate of the frame at the middle of the stretch's time through its loop, the middle
 * of its random choice, and none where its emission is off; and before it starts, for one
 * prewarmed, a loop at the rate of the first frame.
 */
export function emissionCells(system: MvParticleSystem, delay: number): MvEmissionCells | null {
    const animation = system.animation, rate = system.rate;
    if (!animation?.emission || !rate) return null;
    if (animation.cells?.delay === delay) return animation.cells;
    const { curves } = animation;
    const step = curves.step, frames = curves.length, duration = system.duration;
    const start = system.prewarm ? -duration : 0;
    const starts: number[] = [], ends: number[] = [], rates: number[] = [], counts: number[] = [];
    let count = 0;
    const add = (a: number, b: number, k: number): void => {
        if (!system.looping) b = Math.min(b, duration);
        a = Math.max(a, start);
        if (!(b > a)) return;
        const middle = (a + b) / 2;
        const at = (middle - start) / duration;
        const loopTime = system.looping ? at - Math.floor(at) : Math.min(middle / duration, 1);
        live(system, k);
        const value = onAt(animation.emissionEnabled, k) ? Math.max(valueOf(rate.value, loopTime, 0.5), 0) : 0;
        count += value * (b - a);
        starts.push(a);
        ends.push(b);
        rates.push(value);
        counts.push(count);
    };
    if (system.prewarm) for (let a = -duration; a < 0; a += step) add(a, Math.min(a + step, 0), 0);
    for (let k = 1; k < frames; k++) add(clockAt(system, (k - 1) * step) - delay, clockAt(system, k * step) - delay, k);
    // The last goes on at the last frame's rate.
    if (frames > 0) {
        const last = ends.length > 0 ? ends[ends.length - 1] : start;
        const end = system.looping ? Infinity : duration;
        if (end > last) {
            live(system, frames - 1);
            starts.push(last);
            ends.push(end);
            rates.push(onAt(animation.emissionEnabled, frames - 1) ? Math.max(valueOf(rate.value, 0.5, 0.5), 0) : 0);
            counts.push(Infinity);
        }
    }
    const cells: MvEmissionCells = {
        delay, start: Float64Array.from(starts), end: Float64Array.from(ends), rate: Float64Array.from(rates), count: Float64Array.from(counts), length: starts.length,
    };
    animation.cells = cells;
    return cells;
}

/** How many particles `cells` have emitted by the system's time `t`. */
function emittedBy(cells: MvEmissionCells, t: number): number {
    const { start, end, rate, count, length } = cells;
    if (length === 0 || t <= start[0]) return 0;
    let low = 0, high = length - 1;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (end[middle] < t) low = middle + 1;
        else high = middle;
    }
    const before = low > 0 ? count[low - 1] : 0;
    return before + rate[low] * (Math.min(t, end[low]) - start[low]);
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
    if (!particle) list[index] = particle = { key: 0, birth: 0, loopTime: 0, spread: 0, age: 0, lifetime: 0, memo: null };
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
 * worked out anew. `emitterSpeed` is how fast the system's node goes, for a lifetime by it: one
 * speed, or the speed at a particle's birth (`MvEmitterSpeed`); those added are given the lifetime
 * of that speed, those kept keep theirs. A system whose trails outlast
 * their particles (`MvParticleSystem.linger`) keeps the dead in the list as long as a trail may,
 * and says how many the list holds; of those alive among them the system shows as many as it holds.
 * `emission` bounds the emission of a sub emitter from one event of its parent (`MvSubEmission`).
 */
export function particlesAlive(
    system: MvParticleSystem, seed: number, time: number, list: MvParticleList, emitterSpeed: MvEmitterSpeed = 0, emission: MvSubEmission | null = null,
): number {
    const delay = delayOf(system, seed);
    const now = clockAt(system, time) - delay;
    const all = list.all;
    const animation = system.animation;
    if (now < 0) {
        list.time = now;
        list.count = 0;
        return 0;
    }
    const duration = system.duration;
    const start = system.prewarm ? -duration : 0;
    // Those emitted after `after` (all since `from` where nothing is kept) are added; the earlier ones kept that still live.
    const kept = list.time <= now;
    // A particle whose trail outlasts it stays in the list as long as the trail may.
    const linger = system.linger;
    const from = Math.max(start, now - system.maxLifetime - linger);
    const after = kept ? list.time : -Infinity;
    let count = 0;
    if (kept) {
        for (let i = 0; i < list.count; i++) {
            const particle = all[i];
            particle.age = now - particle.birth;
            if (!(particle.age < particle.lifetime + linger)) continue;
            // Moved down over the dead, swapping so that each object stays in the list once.
            if (i !== count) [all[count], all[i]] = [all[i], all[count]];
            count++;
        }
    }
    const firstNew = count;
    // A particle emitted at the rate is new by its number, however its time is reckoned; one of a burst by its time.
    const until = emission ? emission.until : Infinity;
    const consider = (key: number, birth: number, loopTime: number, spread: number, counted = false): void => {
        if (birth < from || (!counted && birth <= after) || birth > now || birth > until || count >= MAX_WORKED) return;
        if (emission?.inheritDuration) loopTime = parentLoopTime(emission, birth);
        // Its start lifetime is that of the frame it is born in.
        live(system, animation ? frameAtOwn(system, birth + delay) : 0);
        const lifetime = lifetimeOf(system, seed, key, loopTime, birth, emitterSpeed, emission);
        const age = now - birth;
        if (!(age < lifetime + linger)) return;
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
    const cells = emissionCells(system, delay);
    if (cells) {
        // Where the clips animate the rate, the count of what it has emitted is added up frame after frame (`emissionCells`).
        const first = kept && after >= from ? Math.floor(emittedBy(cells, after) + 1e-9) + 1 : Math.floor(emittedBy(cells, from)) + 1;
        const last = Math.floor(emittedBy(cells, Math.min(now, until)) + 1e-9);
        const lowest = Math.max(first, last - MAX_WORKED * 4);
        // The first cell whose count reaches the first number, found by halves; on from there, the cells only go forward.
        let j = 0, high = cells.length - 1;
        while (j < high) {
            const middle = (j + high) >> 1;
            if (cells.count[middle] < lowest) j = middle + 1;
            else high = middle;
        }
        for (let n = lowest; n <= last && count < MAX_WORKED; n++) {
            while (j < cells.length - 1 && cells.count[j] < n) j++;
            const before = j > 0 ? cells.count[j - 1] : 0;
            const birth = Math.min(cells.rate[j] > 0 ? cells.start[j] + (n - before) / cells.rate[j] : cells.start[j], now);
            const at = (birth - start) / duration;
            const loopTime = system.looping ? at - Math.floor(at) : Math.min(birth / duration, 1);
            consider(particleKey(BY_RATE, n), birth, loopTime, 0, true);
        }
    } else if (rate) {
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
            const last = Math.floor(emitted(Math.min(now, until)) + 1e-9);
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
                // The first cycle is at the burst's time, however short the interval: an interval too short to repeat has just that one.
                const at = cycle === 0 ? burst.time : burst.time + cycle * interval;
                if (!(at <= duration) || loopStart + at > now || loopStart + at > until) break;
                const burstKey = particleKey(BY_BURST, b, loop, cycle);
                if (loopStart + at < from - 1e-9 || loopStart + at <= after || particleRandom(seed, burstKey, R_PROBABILITY) >= burst.probability) continue;
                // A burst the clips animate takes its count, and whether it is there at all, at the frame it bursts in.
                let k = 0;
                if (animation) {
                    k = frameAtOwn(system, loopStart + at + delay);
                    if (!onAt(animation.emissionEnabled, k) || (animation.burstCount && !(b < Math.round(animation.burstCount[k])))) continue;
                }
                live(system, k);
                const n = Math.max(Math.floor(valueOf(burst.count, at / duration, particleRandom(seed, burstKey, R_COUNT))), 0);
                for (let i = 0; i < n && count < MAX_WORKED; i++) consider(particleKey(BY_BURST, b, loop, cycle, i), loopStart + at, at / duration, n > 1 ? i / n : 0);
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
    // Where dead particles stay for their trails, the system holds as many alive as it may among them (`MvParticleSystems.write`).
    return linger > 0 ? count : Math.min(count, system.maxParticles);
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
    /**
     * Where the system's node has been (`core/emitterPath.ts`), for what a particle takes of how
     * it stood or went at a time before now: the velocity it inherits as it is emitted, or as it
     * goes, the speed its lifetime goes by, and how the system stood as a place of a trail left in
     * the world was left. Where it is given, `velocity` is not read. Absent for one that keeps none.
     */
    readonly emitter?: MvEmitterMotion;
    /**
     * The planes of the system's collision module as they stand now, in the space its particles
     * are simulated in, four numbers each: the way their up points, of length 1, and how far along
     * it from the space's origin they lie. Absent for none.
     */
    readonly planes?: ArrayLike<number>;
    /** The time since the system started playing, for the values the clips give it now (`MvParticleAnimation`); absent for 0. */
    readonly clipTime?: number;
}

/** How a system's node stood and went at its own times (`MvParticleFrame.emitter`; `MvEmitterPath`). */
export interface MvEmitterMotion {
    /** How fast it went at the system's own time `own`, and which way, in Unity's world, in units a second of the system, into `out`. */
    velocityAt(own: number, out: Float64Array): void;
    /** How fast it went at the system's own time `own`, in units a second of the system. */
    speedAt(own: number): number;
    /** How the system stood at its own time `own` (`MvParticleFrame.matrix`), into `out` (16 numbers). */
    matrixAt(own: number, out: Float64Array): void;
}

const scratch = new Float64Array(4);
const moved = new Float64Array(3);
const emitterScratch = new Float64Array(3);
const trailMatrix = new Float64Array(16);
const birthMatrix = new Float64Array(16), birthRotation = new Float64Array(9);

/** The rotation of the matrix `m` (16 numbers, a column after another), each of its first three columns of length 1, into `out` (9 numbers). */
function rotationOf(m: ArrayLike<number>, out: Float64Array): void {
    for (let column = 0; column < 3; column++) {
        const length = mvHypot3(m[column * 4], m[column * 4 + 1], m[column * 4 + 2]) || 1;
        for (let row = 0; row < 3; row++) out[column * 3 + row] = m[column * 4 + row] / length;
    }
}

/** Whether a step of a particle of `system` (given `birth`) turns with how the system stands (`step`). */
function stepTurns(system: MvParticleSystem, birth: Float64Array): boolean {
    const world = system.worldSpace;
    return system.orbit !== null || (!world && birth[B_GRAVITY] !== 0) || (system.velocity !== null && system.velocity.worldSpace !== world)
        || (system.force !== null && system.force.worldSpace !== world) || (system.limit !== null && system.limit.worldSpace !== world);
}

const standing: { rotation: Float64Array; matrix: Float64Array; velocity?: ArrayLike<number>; planes?: ArrayLike<number>; clipTime?: number; emitter?: MvEmitterMotion } = {
    rotation: new Float64Array(9), matrix: new Float64Array(16),
};

/** `frame` as the system stood at its own time `own` (`MvParticleFrame.emitter`): its matrix and rotation then, the rest as now. */
function standingAt(frame: MvParticleFrame, own: number): MvParticleFrame {
    frame.emitter!.matrixAt(own, standing.matrix);
    rotationOf(standing.matrix, standing.rotation);
    standing.velocity = frame.velocity;
    standing.planes = frame.planes;
    standing.clipTime = frame.clipTime;
    standing.emitter = frame.emitter;
    return standing;
}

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
export const MV_PARTICLE_BIRTH = 61;
const B_POSITION = 0, B_DIRECTION = 3, B_SPEED = 6, B_LIFETIME = 7, B_GRAVITY = 8, B_SIZE = 9, B_ROTATION = 12, B_COLOR = 15, B_R_VELOCITY = 19,
    B_R_FORCE = 22, B_R_COLOR_OVER = 25, B_R_SIZE_OVER = 26, B_R_SHEET = 27, B_R_SPIN = 29, B_SHEET_START = 32, B_SHEET_ROW = 33, B_FLIP_U = 34,
    B_FLIP_V = 35, B_BIRTH = 36, B_FIELD = 37, B_R_NOISE = 38, B_R_NOISE_AMOUNT = 39, B_R_LIMIT = 40, B_R_DRAG = 41, B_R_ORBIT = 42, B_R_RADIAL = 45,
    B_R_OFFSET = 46, B_INHERIT = 47, B_R_INHERIT = 50, B_R_SPEED_SPIN = 51,
    B_TRAIL = 54, B_R_TRAIL = 55, B_R_COLLISION = 56, B_R_SPEED_MODIFIER = 59, B_DELAY = 60;

const emittedAt = new Float64Array(3), emittedTo = new Float64Array(3), emittedColor = new Float64Array(4), turnScratch = new Float64Array(3);

/**
 * The turn that aligns a particle to the way `direction` (3 numbers, times `sign`) it is emitted
 * in (`ShapeModule.alignToDirection`), as the Euler angles of a particle (`MvParticleState.rotation`,
 * radians) into `out`: Unity's `Quaternion.LookRotation` of that way, with the up of the space the
 * particle is simulated in, so that its z points along the way and its x stays level. That is a
 * turn about x, then about y, with none about z. Unity's manual says only that the particle is
 * oriented by its initial direction of travel and that the start rotation is added on top; that
 * the up is that of the space simulated in (and so that it is the look rotation, not the shortest
 * turn from z) is an assumption. A way straight up or down turns it about x alone.
 */
export function alignedTurn(direction: ArrayLike<number>, sign: number, out: Float64Array): void {
    const x = direction[0] * sign, y = direction[1] * sign, z = direction[2] * sign;
    const length = Math.sqrt(x * x + y * y + z * z);
    if (!(length > 1e-12)) {
        out.fill(0);
        return;
    }
    out[0] = Math.asin(Math.min(Math.max(-y / length, -1), 1));
    out[1] = Math.abs(x) + Math.abs(z) > 1e-12 * length ? Math.atan2(x, z) : 0;
    out[2] = 0;
}

/**
 * What the particle `particle` of the system of seed `seed` is given as it is emitted, into `out`
 * (`MV_PARTICLE_BIRTH` numbers). `frame` is how the system stands as it is emitted: a system whose
 * particles stay in the world emits them from there.
 */
export function particleBirth(system: MvParticleSystem, seed: number, particle: MvParticle, frame: MvParticleFrame, out: Float64Array): void {
    const { key, loopTime } = particle;
    // What the clips animate of its start it takes at the frame it is born in.
    const delay = delayOf(system, seed);
    const k = system.animation ? frameAtOwn(system, particle.birth + delay) : 0;
    live(system, k);
    emittedColor.fill(1);
    emitFromShape(shapeAt(system, k), purpose => particleRandom(seed, key, purpose), { time: particle.birth, spread: particle.spread }, emittedAt, emittedTo, emittedColor);
    if (system.worldSpace) {
        // From where the system stood as it was born, where its node's path says (whenever it is worked out); otherwise as it stands now.
        let m: ArrayLike<number> = frame.matrix, r: ArrayLike<number> = frame.rotation;
        if (frame.emitter) {
            frame.emitter.matrixAt(particle.birth, birthMatrix);
            rotationOf(birthMatrix, birthRotation);
            m = birthMatrix;
            r = birthRotation;
        }
        const x = emittedAt[0], y = emittedAt[1], z = emittedAt[2];
        for (let row = 0; row < 3; row++) emittedAt[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
        turn(r, emittedTo, false);
    }
    out.set(emittedAt, B_POSITION);
    out.set(emittedTo, B_DIRECTION);
    out[B_SPEED] = valueOf(system.startSpeed, loopTime, particleRandom(seed, key, R_SPEED));
    out[B_LIFETIME] = particle.lifetime;
    out[B_GRAVITY] = valueOf(system.gravityModifier, loopTime, particleRandom(seed, key, R_GRAVITY)) * MV_GRAVITY;
    for (let i = 0; i < 3; i++) out[B_SIZE + i] = valueOf(system.startSize[i], loopTime, particleRandom(seed, key, R_SIZE + (system.size3D ? i : 0)));
    const flip = particleRandom(seed, key, R_FLIP_ROTATION) < system.flipRotation ? -1 : 1;
    for (let i = 0; i < 3; i++) out[B_ROTATION + i] = valueOf(system.startRotation[i], loopTime, particleRandom(seed, key, R_ROTATION + i)) * flip;
    if (system.aligned) {
        // The way it goes, which a start speed below 0 turns round.
        alignedTurn(emittedTo, out[B_SPEED] < 0 ? -1 : 1, turnScratch);
        for (let i = 0; i < 3; i++) out[B_ROTATION + i] += turnScratch[i];
    }
    evaluateMinMaxGradient(gradientAt(system, system.startColor, k), loopTime, particleRandom(seed, key, R_COLOR), out, B_COLOR);
    // For the frames of its steps, which the clips may animate what moves it of.
    out[B_DELAY] = delay;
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
    // Whether the ratio of the trails module gives it a trail, and the random number of its trail's values.
    const trail = system.trail;
    out[B_TRAIL] = trail && (trail.ribbon || particleRandom(seed, key, R_TRAIL) < trail.ratio) ? 1 : 0;
    out[B_R_TRAIL] = particleRandom(seed, key, R_TRAIL_VALUES);
    // Of its bounce, dampen and lifetime loss, each a random number of its own.
    for (let i = 0; i < 3; i++) out[B_R_COLLISION + i] = particleRandom(seed, key, R_COLLISION + i);
    out[B_R_SPEED_MODIFIER] = particleRandom(seed, key, R_SPEED_MODIFIER);
    // The part of its emitter's velocity it takes on as it is emitted, in the world's space, the only one Unity gives it in:
    // the velocity of the frame it is born in, as the node's path has it, whenever it is worked out.
    const inherit = system.inherit;
    const emitter = frame.emitter ? (frame.emitter.velocityAt(particle.birth, emitterScratch), emitterScratch) : frame.velocity;
    const part = inherit && !inherit.current && emitter ? evaluateMinMax(inherit.curve, 0, out[B_R_INHERIT]) : 0;
    for (let i = 0; i < 3; i++) out[B_INHERIT + i] = part === 0 ? 0 : emitter![i] * part;
}

/** A parent particle as a sub emitter takes it at an event: where it is and how fast it goes in Unity's world, its colour, its size and its turn. */
export interface MvSubParent {
    readonly place: Float64Array;
    readonly velocity: Float64Array;
    readonly color: Float64Array;
    readonly size: Float64Array;
    readonly rotation: Float64Array;
}

export function subParent(): MvSubParent {
    return { place: new Float64Array(3), velocity: new Float64Array(3), color: new Float64Array(4).fill(1), size: new Float64Array(3).fill(1), rotation: new Float64Array(3) };
}

const subFrame: { rotation: ArrayLike<number>; matrix: ArrayLike<number>; velocity: ArrayLike<number> } = { rotation: [], matrix: [], velocity: [] };
const subMatrix = new Float64Array(16), subRotation = new Float64Array(9);

/**
 * What the particle `particle` of the system `system` of a sub emitter is given as it is emitted
 * (`particleBirth`), into `out`: `seed` is that of its parent's event (`subSeed`), `frame` how the
 * sub emitter's system stands now, and `parent` its parent as it was as it emitted it. It starts
 * where its shape has it about where its parent was, the shape turned as the system is; it takes
 * its parent's velocity for its emitter's (`InheritVelocityModule`); and it takes on, as `inherit`
 * says (`MV_INHERIT_COLOR`, …), its parent's colour and size, multiplying its own, and its turn,
 * added to its own. Its lifetime and its time are those `particlesAlive` gave it.
 */
export function subParticleBirth(
    system: MvParticleSystem, seed: number, particle: MvParticle, frame: MvParticleFrame, parent: MvSubParent, inherit: number, out: Float64Array,
): void {
    // As the system stood as the particle was born, where its node's path is kept; otherwise as it stands now.
    let m: ArrayLike<number> = frame.matrix, r: ArrayLike<number> = frame.rotation;
    if (frame.emitter) {
        frame.emitter.matrixAt(particle.birth, subMatrix);
        rotationOf(subMatrix, subRotation);
        m = subMatrix;
        r = subRotation;
    }
    subFrame.rotation = r;
    subFrame.matrix = m;
    subFrame.velocity = parent.velocity;
    particleBirth(system, seed, particle, subFrame, out);
    const dx = parent.place[0] - m[12], dy = parent.place[1] - m[13], dz = parent.place[2] - m[14];
    if (system.worldSpace) {
        out[B_POSITION] += dx;
        out[B_POSITION + 1] += dy;
        out[B_POSITION + 2] += dz;
    } else {
        // Into the system's own space: the inverse of its matrix's turn and scale.
        const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], k = m[10];
        const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
        if (Math.abs(det) > 1e-12) {
            out[B_POSITION] += ((e * k - f * h) * dx - (b * k - c * h) * dy + (b * f - c * e) * dz) / det;
            out[B_POSITION + 1] += (-(d * k - f * g) * dx + (a * k - c * g) * dy - (a * f - c * d) * dz) / det;
            out[B_POSITION + 2] += ((d * h - e * g) * dx - (a * h - b * g) * dy + (a * e - b * d) * dz) / det;
        }
    }
    if (inherit & MV_INHERIT_COLOR) for (let i = 0; i < 4; i++) out[B_COLOR + i] *= parent.color[i];
    if (inherit & MV_INHERIT_SIZE) for (let i = 0; i < 3; i++) out[B_SIZE + i] *= parent.size[i];
    if (inherit & MV_INHERIT_ROTATION) for (let i = 0; i < 3; i++) out[B_ROTATION + i] += parent.rotation[i];
}

/** The seed of the random numbers of the particles a sub emitter `entry` of a system emits at the event `event` of its parent of key `parent`, the sub emitter's system being of seed `seed`. */
export function subSeed(seed: number, parent: number, entry: number, event: number): number {
    return particleKey(seed, parent, entry, event);
}

/** Whether the sub emitter `entry` emits at the event `event` of the parent of key `parent`: as often as its probability says. */
export function subEmits(seed: number, parent: number, entry: number, event: number, probability: number): boolean {
    return probability >= 1 || particleRandom(subSeed(seed, parent, entry, event), SYSTEM_KEY, R_PROBABILITY) < probability;
}

/**
 * The system a sub emitter emits the particles of `system` as, for an event of the type `type`
 * (`MV_SUB_BIRTH`, …): one that starts at the event, with no delay and not prewarmed. One of a death
 * or a collision emits its bursts alone, at their times after the event; Unity emits no particles at
 * the rate of such a one.
 */
export function subSystem(system: MvParticleSystem, type: number): MvParticleSystem {
    // What the clips animate of the system is not followed for the particles it emits for its parents (`MvParticleSystems`).
    const started = { ...system, prewarm: false, startDelay: constantMinMax(0), animation: null };
    return type === MV_SUB_BIRTH ? started : { ...started, rate: null, rateOverDistance: null };
}

/**
 * The particles a sub emitter emits at its rate over distance along the way its parent goes
 * (`particlesByDistance`), kept from one time to the next: the steps it has come along the way,
 * where the parent was at the last, what the distance has emitted so far, a part of a particle
 * carrying over, and the particles alive.
 */
export interface MvDistanceEmission {
    steps: number;
    readonly place: Float64Array;
    emitted: number;
    readonly all: MvParticle[];
    count: number;
}

export function distanceEmission(): MvDistanceEmission {
    return { steps: -1, place: new Float64Array(3), emitted: 0, all: [], count: 0 };
}

const distancePlace = new Float64Array(3);

/**
 * Brings `emission` to the particles that the system `system` of a sub emitter, of the seed
 * `seed` of its parent's event, emits at its rate over distance alive `time` seconds after the
 * event, and says how many it holds, the earliest emitted first. The parent's way is taken on a grid
 * of steps from the event (`MV_PARTICLE_STEP`, longer for a long life, as a stepped particle's), up
 * to the end of its emission (`MvSubEmission.until`); `placeAt` tells where the parent was a time of
 * the sub emitter's system after the event, into its second argument. A particle is emitted where
 * the count of what the distance has emitted reaches a whole one, at the time within the step it
 * does. So played and sought the particles are the same, born on the grid of their parent.
 */
export function particlesByDistance(
    system: MvParticleSystem, seed: number, time: number, emission: MvDistanceEmission, bounds: MvSubEmission, placeAt: (time: number, out: Float64Array) => void,
): number {
    const now = time * system.simulationSpeed;
    const rate = system.rateOverDistance;
    if (!rate) return 0;
    // A sub emitter's system is not animated (`subSystem`): no scalars left by another read apply.
    live(system, 0);
    const until = Math.min(bounds.until, now);
    // The grid is that of the parent's whole life, which stays as it is where a collision ends the life the sooner.
    const span = bounds.lifetime > 0 ? bounds.lifetime / bounds.ratio : bounds.until;
    const step = Number.isFinite(span) ? Math.max(MV_PARTICLE_STEP, span / MV_PARTICLE_LIFE_STEPS) : MV_PARTICLE_STEP;
    // Back in time, worked out anew.
    if (emission.steps >= 0 && emission.steps * step > Math.max(now, 0) + step) emission.steps = -1;
    if (emission.steps < 0) {
        if (now < 0) return 0;
        placeAt(0, emission.place);
        emission.steps = 0;
        emission.emitted = 0;
        emission.count = 0;
    }
    const all = emission.all;
    const duration = system.duration, linger = system.linger;
    // Those still alive.
    let count = 0;
    for (let i = 0; i < emission.count; i++) {
        const particle = all[i];
        particle.age = now - particle.birth;
        if (!(particle.age < particle.lifetime + linger)) continue;
        if (i !== count) [all[count], all[i]] = [all[i], all[count]];
        count++;
    }
    for (let k = emission.steps + 1; k * step <= until + 1e-9 && count < MAX_WORKED; k++) {
        const t = k * step;
        placeAt(t, distancePlace);
        const p = emission.place;
        const travelled = mvHypot3(distancePlace[0] - p[0], distancePlace[1] - p[1], distancePlace[2] - p[2]);
        p.set(distancePlace);
        const middle = (t - step / 2) / duration;
        const loop = system.looping ? middle - Math.floor(middle) : Math.min(middle, 1);
        const added = travelled * Math.max(evaluateMinMax(rate, loop, 0.5), 0);
        const before = emission.emitted;
        emission.emitted += added;
        for (let n = Math.floor(before) + 1; n <= emission.emitted && count < MAX_WORKED; n++) {
            const birth = t - step + (n - before) / added * step;
            const key = particleKey(BY_DISTANCE, n);
            const at = birth / duration;
            const loopTime = bounds.inheritDuration ? parentLoopTime(bounds, birth) : system.looping ? at - Math.floor(at) : Math.min(at, 1);
            const lifetime = lifetimeOf(system, seed, key, loopTime, birth, 0, bounds);
            if (!(now - birth < lifetime + linger)) continue;
            const particle = slot(all, count++);
            particle.key = key;
            particle.birth = birth;
            particle.loopTime = loopTime;
            particle.spread = 0;
            particle.age = now - birth;
            particle.lifetime = lifetime;
        }
        emission.steps = k;
    }
    emission.count = count;
    return count;
}

/**
 * The particles a system emits at its rate over the distance its own node goes in the world
 * (`particlesByOwnDistance`), kept from one time to the next: the frames of the grid of the clips
 * it has come along (`MvParticleCurves`, or one of `MV_PARTICLE_STEP` where no clip animates it),
 * where the node was at the last, what the distance has emitted so far, and the particles alive.
 */
export interface MvOwnDistance {
    frames: number;
    readonly place: Float64Array;
    emitted: number;
    readonly all: MvParticle[];
    count: number;
}

export function ownDistance(): MvOwnDistance {
    return { frames: -1, place: new Float64Array(3), emitted: 0, all: [], count: 0 };
}

/**
 * Brings `emission` to the particles that `system`, of seed `seed`, emits at its rate over
 * distance alive `time` seconds after it started playing, and says how many it holds, the earliest
 * emitted first. Unity emits so many particles for each unit its node goes in the world, whatever
 * space its particles are in. The node's way is taken on the grid of frames from the start, where
 * `placeAt` says it was at a time since the start (into its second argument); a frame emits over
 * the distance from the frame before, at the rate of the frame (the clips may animate it) at the
 * middle of its time through the loop, the middle of its random choice, and none while its emission
 * is off, before its delay, or after the duration of one that does not loop. A particle is born
 * where the count reaches a whole one, at that part of the frame's time. Time gone back is worked
 * out anew from the start. `emitterSpeed` is how fast the node goes, for a lifetime by it.
 */
export function particlesByOwnDistance(
    system: MvParticleSystem, seed: number, time: number, emission: MvOwnDistance, placeAt: (time: number, out: Float64Array) => void, emitterSpeed: MvEmitterSpeed = 0,
): number {
    const rate = system.rateOverDistance;
    if (!rate) return 0;
    const animation = system.animation;
    const step = animation ? animation.curves.step : MV_PARTICLE_STEP;
    const delay = delayOf(system, seed);
    const now = clockAt(system, time) - delay;
    const last = Math.floor(time / step + 1e-6);
    if (emission.frames > last) emission.frames = -1;
    if (emission.frames < 0) {
        placeAt(0, emission.place);
        emission.frames = 0;
        emission.emitted = 0;
        emission.count = 0;
    }
    const all = emission.all;
    const { duration, linger } = system;
    let count = 0;
    for (let i = 0; i < emission.count; i++) {
        const particle = all[i];
        particle.age = now - particle.birth;
        if (!(particle.age < particle.lifetime + linger)) continue;
        if (i !== count) [all[count], all[i]] = [all[i], all[count]];
        count++;
    }
    for (let k = emission.frames + 1; k <= last && count < MAX_WORKED; k++) {
        placeAt(k * step, distancePlace);
        const p = emission.place;
        const travelled = mvHypot3(distancePlace[0] - p[0], distancePlace[1] - p[1], distancePlace[2] - p[2]);
        p.set(distancePlace);
        emission.frames = k;
        const from = clockAt(system, (k - 1) * step) - delay, to = clockAt(system, k * step) - delay;
        const a = Math.max(from, 0), b = system.looping ? to : Math.min(to, duration);
        const frame = animation ? animation.curves.index(k * step) : 0;
        if (!(b > a) || !(to > from) || !onAt(animation?.emissionEnabled ?? null, frame)) continue;
        const middle = (a + b) / 2 / duration;
        live(system, frame);
        const added = travelled * (b - a) / (to - from) * Math.max(valueOf(rate, system.looping ? middle - Math.floor(middle) : Math.min(middle, 1), 0.5), 0);
        const before = emission.emitted;
        emission.emitted += added;
        for (let n = Math.floor(before) + 1; n <= emission.emitted && count < MAX_WORKED; n++) {
            const birth = a + (n - before) / added * (b - a);
            const key = particleKey(BY_DISTANCE, n);
            const at = birth / duration;
            const loopTime = system.looping ? at - Math.floor(at) : Math.min(at, 1);
            live(system, frame);
            const lifetime = lifetimeOf(system, seed, key, loopTime, birth, emitterSpeed, null);
            if (!(now - birth < lifetime + linger)) continue;
            const particle = slot(all, count++);
            particle.key = key;
            particle.birth = birth;
            particle.loopTime = loopTime;
            particle.spread = 0;
            particle.age = now - birth;
            particle.lifetime = lifetime;
        }
    }
    emission.count = count;
    return count;
}

/** The longest a system that emits over the distance its own node goes is sought back over (`ownDistanceSeekTimes`). */
export const MV_OWN_SEEK_SECONDS = 10;

/**
 * The times since a system started playing at which a seek to `time` poses its node, for the
 * emission over the distance it goes (`particlesByOwnDistance`), each worked out in turn as it is
 * played, and for the rest of what its particles take of where it has been (`MvEmitterPath`): on
 * the grid of frames (`MV_PARTICLE_STEP`), before `time`. Those after `after`, where the emission
 * and the path went on to it (a frame that came late); otherwise from the start, or, where that
 * was more than `back` seconds ago (`MV_OWN_SEEK_SECONDS`, or as long as a path is kept for), from
 * then, with what was emitted before counted anew.
 */
export function ownDistanceSeekTimes(time: number, after = NaN, back = MV_OWN_SEEK_SECONDS): number[] {
    const out: number[] = [];
    const kept = after < time && time - after <= back;
    const first = kept ? Math.floor(after / MV_PARTICLE_STEP + 1e-6) + 1 : Math.max(Math.ceil((time - back) / MV_PARTICLE_STEP - 1e-6), 0);
    for (let k = first; k * MV_PARTICLE_STEP < time - 1e-9; k++) out.push(k * MV_PARTICLE_STEP);
    return out;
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
    /**
     * The age it dies at where a collision ends its life before its lifetime does, at the end of
     * the step it did; Infinity until then. It stays where it died after.
     */
    end: number;
    /** How much of its lifetime its collisions have taken. */
    lost: number;
    /**
     * Its collisions, `MV_COLLISION` numbers each, the first `collisions`: the age it collided at,
     * where it was put back onto the plane, and its velocity after, in the space it is simulated in.
     * No more than `MV_MAX_COLLISIONS` are kept, for the sub emitters of a collision.
     */
    readonly collided: Float64Array;
    collisions: number;
}

/** What is kept of a collision of a stepped particle (`MvParticlePath.collided`), and of how many. */
export const MV_COLLISION = 7;
export const MV_MAX_COLLISIONS = 8;

const P_POSITION = 0, P_VELOCITY = 3, P_MOVED = 6, P_SPIN = 9, P_SIZE = 12;
export const MV_PATH = 13;

/**
 * `count` numbers of their own, all 0, for what a particle keeps from frame to frame: parts of a
 * few large arrays, one after another, rather than an array each, which keeps the numbers of the
 * particles worked out one after another near each other in memory, and spares the browser an
 * allocation of its own for each. A part is never given out twice; its large array goes once none
 * of its parts is held.
 */
export function mvParticleNumbers(count: number): Float64Array {
    if (numbersUsed + count > numbers.length) {
        numbers = new Float64Array(Math.max(NUMBERS_CHUNK, count));
        numbersUsed = 0;
    }
    const part = numbers.subarray(numbersUsed, numbersUsed + count);
    numbersUsed += count;
    return part;
}
const NUMBERS_CHUNK = 8192;
let numbers = new Float64Array(0), numbersUsed = 0;

/** A path of no steps yet, for a particle of `system`. */
export function particlePath(system: MvParticleSystem): MvParticlePath {
    return {
        steps: -1, age: 0, beforeAge: 0, step: MV_PARTICLE_STEP, dampen: 0, prewarmSteps: 0, prewarmAge: 0,
        now: mvParticleNumbers(MV_PATH), before: mvParticleNumbers(MV_PATH), history: mvParticleNumbers(system.historyLength * 3), filled: 0, head: 0,
        end: Infinity, lost: 0, collided: new Float64Array(system.collision ? MV_COLLISION * MV_MAX_COLLISIONS : 0), collisions: 0,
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
    path.head = path.head + 1 < length ? path.head + 1 : 0;
    path.filled = Math.min(path.filled + 1, length);
}

/** What the speed modifier of `system` multiplies the whole speed of the particle of `birth` by at `u` of its lifetime (`MvParticleSystem.speedModifier`). */
function speedModifierAt(system: MvParticleSystem, birth: Float64Array, u: number): number {
    const curve = system.speedModifierCurve;
    return curve ? valueOf(curve, u, birth[B_R_SPEED_MODIFIER]) : system.speedModifier;
}

/** The modifier below which a particle moves too little by its own velocity for the limit of velocity to be taken off it. */
const MV_LEAST_MODIFIER = 1e-6;

/** Starts the path of the particle of `birth` where it is emitted, moving at its start velocity. */
function startPath(system: MvParticleSystem, birth: Float64Array, frame: MvParticleFrame, path: MvParticlePath): void {
    const now = path.now;
    now.fill(0);
    for (let i = 0; i < 3; i++) {
        now[P_POSITION + i] = birth[B_POSITION + i];
        now[P_VELOCITY + i] = birth[B_DIRECTION + i] * birth[B_SPEED] + birth[B_INHERIT + i];
    }
    animated.fill(0);
    live(system, system.animation ? frameAtOwn(system, birth[B_BIRTH] + birth[B_DELAY]) : 0);
    const modifier = speedModifierAt(system, birth, 0);
    if (system.velocity) moduleValue(system.velocity, birth, B_R_VELOCITY, 0, system.worldSpace, frame, modifier, animated);
    for (let i = 0; i < 3; i++) now[P_MOVED + i] = now[P_VELOCITY + i] * modifier + animated[i];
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
    path.end = Infinity;
    path.lost = 0;
    path.collisions = 0;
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
    for (let i = 0; i < 3; i++) moved[i] = valueOf(module.axes[i].value, u, birth[randoms + i]) * factor;
    if (module.worldSpace !== world) turn(frame.rotation, moved, !world);
    for (let i = 0; i < 3; i++) out[i] += moved[i];
}

const animated = new Float64Array(3), accelerated = new Float64Array(3), total = new Float64Array(3), strength = new Float64Array(3), noised = new Float64Array(3);

/**
 * The noise of `noise` at `x`, `y`, `z` of its field (already at its frequency), remapped, into
 * `out`: of the three channels from `group` on, 0 for the axes of its velocity, 1 for those of its
 * turn, 2 for its size (the first of them). Each group lies elsewhere in the noise; in two
 * dimensions, each axis's noise is along the other two, and in one along its own. `scroll` is how
 * far the field has scrolled (`scrolled`): Unity's manual has the scroll speed move the whole field
 * over time, so the noise of every channel moves with it, along z in three dimensions; in fewer,
 * a channel whose noise is not along z has the scroll added to one of the axes it is along (an
 * assumption: how Unity lays out the field in fewer dimensions is not known).
 */
function noiseAt(noise: MvParticleNoise, field: number, x: number, y: number, z: number, scroll: number, group: number, random: number, out: Float64Array): void {
    const offset = field + group * 111.37;
    out[0] = out[1] = out[2] = 0;
    let amplitude = 1, scale = 1;
    for (let octave = 0; octave < noise.octaves; octave++) {
        const s = scroll * scale;
        const a = x * scale + offset, b = y * scale + offset * 0.61, c = z * scale + s + offset * 1.37;
        if (noise.quality >= 2) {
            noise3Times3(a, b, c, amplitude, out);
        } else if (noise.quality === 1) {
            out[0] += amplitude * noise2(b, c);
            out[1] += amplitude * noise2(c + 17.1, a);
            out[2] += amplitude * noise2(a, b + s + 31.7);
        } else {
            out[0] += amplitude * noise1(a + s);
            out[1] += amplitude * noise1(b + s + 17.1);
            out[2] += amplitude * noise1(c + 31.7);
        }
        amplitude *= noise.octaveMultiplier;
        scale *= noise.octaveScale;
    }
    const remap = noise.remap;
    if (remap) for (let i = 0; i < 3; i++) out[i] = evaluateMinMax(remap[i], (out[i] + 1) / 2, random);
}

/**
 * The largest of the sizes by axis of the particle of `birth` at the time `u` of its lifetime, of its
 * start and its size over its lifetime (each axis's own curve where they are by axis), without noise.
 */
function largestSize(system: MvParticleSystem, birth: Float64Array, u: number): number {
    const sizeOver = system.sizeOverLifetime;
    let over = 1, largest = 0;
    for (let i = 0; i < 3; i++) {
        if (sizeOver && (i === 0 || sizeOver[i] !== sizeOver[i - 1])) over = valueOf(sizeOver[i], u, birth[B_R_SIZE_OVER]);
        largest = Math.max(largest, Math.abs(birth[B_SIZE + i] * over));
    }
    return largest;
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
    for (let i = 0; i < 3; i++) centre[i] = offset ? valueOf(offset[i], u, birth[B_R_OFFSET]) : 0;
    if (world) {
        const m = frame.matrix;
        const x = centre[0], y = centre[1], z = centre[2];
        for (let row = 0; row < 3; row++) around[row] = now[P_POSITION + row] - (m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]);
        turn(frame.rotation, around, true);
    } else {
        for (let i = 0; i < 3; i++) around[i] = now[P_POSITION + i] - centre[i];
    }
    orbited[0] = orbited[1] = orbited[2] = 0;
    const axes = orbit.axes;
    if (axes) {
        // Unity's Euler angles of the turn in the step, about z, then x, then y, as a quaternion.
        const half = speed * h / 2;
        const hx = valueOf(axes[0], u, birth[B_R_ORBIT]) * half, hy = valueOf(axes[1], u, birth[B_R_ORBIT + 1]) * half;
        const hz = valueOf(axes[2], u, birth[B_R_ORBIT + 2]) * half;
        const sx = Math.sin(hx), cx = Math.cos(hx), sy = Math.sin(hy), cy = Math.cos(hy), sz = Math.sin(hz), cz = Math.cos(hz);
        const qx = cy * sx * cz + sy * cx * sz, qy = sy * cx * cz - cy * sx * sz, qz = cy * cx * sz - sy * sx * cz, qw = cy * cx * cz + sy * sx * sz;
        const x = around[0], y = around[1], z = around[2];
        const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
        orbited[0] = (qw * tx + (qy * tz - qz * ty)) / h;
        orbited[1] = (qw * ty + (qz * tx - qx * tz)) / h;
        orbited[2] = (qw * tz + (qx * ty - qy * tx)) / h;
    }
    if (orbit.radial) {
        const length = Math.sqrt(around[0] * around[0] + around[1] * around[1] + around[2] * around[2]);
        if (length > 0) {
            const push = valueOf(orbit.radial, u, birth[B_R_RADIAL]) * speed / length;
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
 * the middle of the step and where it is at its start, its own velocity times the speed modifier; the limit of velocity and the drag
 * take off what they take, of all it moves at, from its own velocity.
 */
function step(system: MvParticleSystem, birth: Float64Array, current: MvParticleFrame, path: MvParticlePath): void {
    const { now, before } = path;
    // Number by number: a typed array's `set` costs more than the copy for so few.
    for (let i = 0; i < MV_PATH; i++) before[i] = now[i];
    const next = ageAfter(path, path.steps + 1);
    // One that a collision has killed stays where it died.
    if (path.age >= path.end) {
        path.steps++;
        path.beforeAge = path.age;
        path.age = next;
        return;
    }
    const h = next - path.age;
    const lifetime = birth[B_LIFETIME];
    const middle = path.age + h / 2;
    const u = lifetime > 0 ? Math.min(middle / lifetime, 1) : 0;
    const world = system.worldSpace;
    // What turns with the system (a module of the other space, the orbit, gravity in its own space) turns as it stood at the start
    // of the step, where its node's path is kept, as Unity turns it each frame by the system as it stands then; otherwise as now.
    // The start, not the middle: a step is worked out as soon as the particle's age passes its start, before the path goes on to
    // its middle, and must turn alike whenever it is worked out.
    const frame = current.emitter && stepTurns(system, birth) ? standingAt(current, birth[B_BIRTH] + path.age) : current;
    // What the clips animate of the modules is that of the frame of the middle of the step.
    const animation = system.animation;
    const k = animation ? frameAtOwn(system, birth[B_BIRTH] + middle + birth[B_DELAY]) : 0;
    live(system, k);

    // The force and the gravity, which speed its own velocity up.
    accelerated[0] = accelerated[1] = accelerated[2] = 0;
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
    animated[0] = animated[1] = animated[2] = 0;
    const modifier = speedModifierAt(system, birth, u);
    if (system.velocity) moduleValue(system.velocity, birth, B_R_VELOCITY, u, world, frame, modifier, animated);
    if (system.orbit) addOrbit(system.orbit, birth, u, h, modifier, world, frame, now, animated);
    // The emitter's velocity as it goes at the time of the step, of a system in the world's space. Assumed of Unity: the Current
    // mode adds the emitter's velocity of the frame being simulated. Here that of the frame kept that ends at the start of the
    // step exactly (the start, not the middle, nor a hair after it: a step is worked out as soon as the particle's age passes its
    // start, when the path's newest place is the start or just after it, and a velocity asked for after the newest place is none;
    // played and sought alike then). A frame late against Unity's, and none for the first step of a particle born at the first
    // place the path keeps.
    const inherit = system.inherit;
    const emitter = !inherit?.current ? null
        : frame.emitter ? (frame.emitter.velocityAt(birth[B_BIRTH] + path.age, emitterScratch), emitterScratch) : frame.velocity;
    if (inherit?.current && emitter) {
        const part = evaluateMinMax(inherit.curve, u, birth[B_R_INHERIT]);
        for (let i = 0; i < 3; i++) animated[i] += emitter[i] * part;
    }
    const noise = system.noise;
    let size = 1, spinX = 0, spinY = 0, spinZ = 0;
    if (noise) {
        const r = birth[B_R_NOISE], field = birth[B_FIELD];
        const f = animation?.noiseFrequency ? Math.max(animation.noiseFrequency[k], 1e-4) : noise.frequency;
        const x = now[P_POSITION] * f, y = now[P_POSITION + 1] * f, z = now[P_POSITION + 2] * f;
        const scroll = scrolled(noise, birth[B_BIRTH] + middle, system.duration);
        // One curve for all three axes is evaluated once.
        strength[0] = valueOf(noise.strength[0], u, r) / (noise.damping ? f : 1);
        strength[1] = noise.strength[1] === noise.strength[0] ? strength[0] : valueOf(noise.strength[1], u, r) / (noise.damping ? f : 1);
        strength[2] = noise.strength[2] === noise.strength[0] ? strength[0] : valueOf(noise.strength[2], u, r) / (noise.damping ? f : 1);
        const position = valueOf(noise.positionAmount, u, birth[B_R_NOISE_AMOUNT]);
        if (position !== 0) {
            noiseAt(noise, field, x, y, z, scroll, 0, r, noised);
            for (let i = 0; i < 3; i++) animated[i] += noised[i] * strength[i] * position;
        }
        // Degrees a second.
        const turning = valueOf(noise.rotationAmount, u, birth[B_R_NOISE_AMOUNT]) * Math.PI / 180;
        if (turning !== 0) {
            noiseAt(noise, field, x, y, z, scroll, 1, r, noised);
            if (system.rotation3D) {
                spinX = noised[0] * strength[0] * turning;
                spinY = noised[1] * strength[1] * turning;
            }
            spinZ = noised[2] * strength[2] * turning;
        }
        const sizing = valueOf(noise.sizeAmount, u, birth[B_R_NOISE_AMOUNT]);
        if (sizing !== 0) {
            noiseAt(noise, field, x, y, z, scroll, 2, r, noised);
            size = Math.max(1 + noised[0] * strength[0] * sizing, 0);
        }
    }

    // What it moves at: its own velocity times the modifier, and what moves it besides.
    for (let i = 0; i < 3; i++) total[i] = (now[P_VELOCITY + i] + accelerated[i] * h) * modifier + animated[i];
    const limit = system.limit;
    if (limit) {
        const r = birth[B_R_LIMIT];
        // The ages of the steps are reckoned from their count, so a step of the particle's own length may differ from it in its last bits.
        const dampen = Math.abs(h - path.step) < 1e-12 ? path.dampen : dampenOver(limit, h);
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
                const largest = largestSize(system, birth, u) * size;
                drag *= largest * largest;
            }
            if (limit.dragBySpeed) drag *= Math.sqrt(total[0] * total[0] + total[1] * total[1] + total[2] * total[2]);
            // Over the step, as it would slow it bit by bit; a long step takes it no further than to a stop.
            const kept = Math.exp(-drag * h);
            for (let i = 0; i < 3; i++) total[i] *= kept;
        }
    }
    // Its own velocity is what is left once what moves it besides is taken off; one that hardly moves by it keeps it as it was.
    const limited = limit !== null && Math.abs(modifier) > MV_LEAST_MODIFIER;
    for (let i = 0; i < 3; i++) {
        const own = limited ? (total[i] - animated[i]) / modifier : now[P_VELOCITY + i] + accelerated[i] * h;
        now[P_POSITION + i] += ((now[P_VELOCITY + i] + own) / 2 * modifier + animated[i]) * h;
        now[P_VELOCITY + i] = own;
        now[P_MOVED + i] = own * modifier + animated[i];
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
    // A rotation over its lifetime that the clips animate is added up step by step, at the frame of each.
    const spin = system.rotationOverLifetime;
    if (animation?.spin && spin) {
        for (let i = 0; i < 3; i++) {
            const r = birth[B_R_SPIN + i];
            const turning = (r < 0 || Object.is(r, -0) ? -1 : 1) * valueOf(spin[i].value, u, Math.abs(r));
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
    if (system.collision && frame.planes) collide(system, system.collision, birth, frame.planes, u, size, path);
    remember(path);
}

/**
 * Puts a particle that has gone into a plane of the collision module (`MvParticleCollision`) back
 * onto it, at the end of a step to the age `path.age`, at the time `u` of its lifetime, its size
 * that of its start times `size` (what noise makes of it) and its size over its lifetime: Unity's
 * collision sphere, of half the largest of its sizes times the radius scale. Its own velocity, into
 * the plane, is turned back times the bounce, and then loses the dampen of all it is; what the
 * module of velocity and noise add it keeps. Each collision takes the lifetime loss of its lifetime;
 * where it has none left, or goes slower or faster than the speeds it is killed at, it dies there.
 * The bounce, the dampen and the lifetime loss each take a random number of their own, as Unity's.
 */
function collide(system: MvParticleSystem, collision: MvParticleCollision, birth: Float64Array, planes: ArrayLike<number>, u: number, size: number, path: MvParticlePath): void {
    const now = path.now;
    const radius = largestSize(system, birth, u) * size * collision.radiusScale / 2;
    const lifetime = birth[B_LIFETIME];
    let hit = false;
    for (let p = 0; p + 3 < planes.length; p += 4) {
        const nx = planes[p], ny = planes[p + 1], nz = planes[p + 2];
        const into = now[P_POSITION] * nx + now[P_POSITION + 1] * ny + now[P_POSITION + 2] * nz - planes[p + 3] - radius;
        if (!(into < 0)) continue;
        hit = true;
        for (let i = 0; i < 3; i++) now[P_POSITION + i] -= planes[p + i] * into;
        const bounce = evaluateMinMax(collision.bounce, u, birth[B_R_COLLISION]), kept = 1 - evaluateMinMax(collision.dampen, u, birth[B_R_COLLISION + 1]);
        const along = now[P_VELOCITY] * nx + now[P_VELOCITY + 1] * ny + now[P_VELOCITY + 2] * nz;
        const added = (along < 0 ? -along * (1 + bounce) : 0);
        const modifier = speedModifierAt(system, birth, u);
        for (let i = 0; i < 3; i++) {
            const animatedPart = now[P_MOVED + i] - now[P_VELOCITY + i] * modifier;
            now[P_VELOCITY + i] = (now[P_VELOCITY + i] + planes[p + i] * added) * kept;
            now[P_MOVED + i] = now[P_VELOCITY + i] * modifier + animatedPart;
        }
    }
    if (!hit) {
        if (path.lost > 0 && path.age >= lifetime - path.lost) path.end = path.age;
        return;
    }
    path.lost += evaluateMinMax(collision.lifetimeLoss, u, birth[B_R_COLLISION + 2]) * lifetime;
    const speed = mvHypot3(now[P_MOVED], now[P_MOVED + 1], now[P_MOVED + 2]);
    if (path.age >= lifetime - path.lost || speed < collision.minKillSpeed || speed > collision.maxKillSpeed) path.end = path.age;
    if (path.collisions < MV_MAX_COLLISIONS) {
        const at = path.collisions++ * MV_COLLISION;
        path.collided[at] = path.age;
        for (let i = 0; i < 3; i++) {
            path.collided[at + 1 + i] = now[P_POSITION + i];
            path.collided[at + 4 + i] = now[P_MOVED + i];
        }
    }
}

/**
 * Takes the path of the particle of `birth` to the steps on either side of the age `age`: on from
 * where it is, or from its birth again where it has gone past them. Says how far between the two
 * the age lies, from 0 to 1.
 */
export function stepParticlePath(system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, path: MvParticlePath): number {
    age = Math.max(age, 0);
    // One that died of a collision is where it died at any age after.
    if (path.steps < 0 || (path.beforeAge > age && !(age >= path.end))) startPath(system, birth, frame, path);
    while (path.age <= age && path.age < path.end) step(system, birth, frame, path);
    return Math.min((age - path.beforeAge) / (path.age - path.beforeAge), 1);
}

/**
 * Where the particle of `birth` is at the age `age` and how fast it goes, into `out`, as
 * `particleAt` has them, without the rest: along its path `path` for a stepped one.
 */
export function particlePlace(system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, out: MvParticleState, path: MvParticlePath | null): void {
    if (system.stepped && path) {
        const between = stepParticlePath(system, birth, age, frame, path);
        const { now, before } = path;
        for (let i = 0; i < 3; i++) {
            out.position[i] = before[P_POSITION + i] + (now[P_POSITION + i] - before[P_POSITION + i]) * between;
            out.velocity[i] = before[P_MOVED + i] + (now[P_MOVED + i] - before[P_MOVED + i]) * between;
        }
    } else {
        moveAt(system, birth, age, frame, out);
    }
}

/** Where a particle that is not stepped is at the age `age`, and how fast it goes, into `out`: from its start, with what its modules add up to. */
function moveAt(system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, out: MvParticleState): void {
    const { position, velocity } = out;
    const lifetime = birth[B_LIFETIME];
    const u = lifetime > 0 ? age / lifetime : 0;
    const world = system.worldSpace;
    // The fixed speed modifier multiplies all it moves at.
    const speed = birth[B_SPEED], modifier = system.speedModifier;
    for (let i = 0; i < 3; i++) {
        const direction = birth[B_DIRECTION + i];
        const start = (direction * speed + birth[B_INHERIT + i]) * modifier;
        position[i] = birth[B_POSITION + i] + start * age;
        velocity[i] = start;
    }
    if (system.velocity) addModule(system.velocity, birth, B_R_VELOCITY, u, lifetime, world, frame, false, modifier, out);
    if (system.force) addModule(system.force, birth, B_R_FORCE, u, lifetime, world, frame, true, modifier, out);
    const gravity = birth[B_GRAVITY] * modifier;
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
    const { position, velocity, size, rotation, color, uv } = out;
    let sized = 1;
    if (system.stepped && path) {
        const between = stepParticlePath(system, birth, age, frame, path);
        // One a collision killed looks as it did as it died.
        if (age > path.end) age = path.end;
        const { now, before } = path;
        for (let i = 0; i < 3; i++) {
            position[i] = before[P_POSITION + i] + (now[P_POSITION + i] - before[P_POSITION + i]) * between;
            velocity[i] = before[P_MOVED + i] + (now[P_MOVED + i] - before[P_MOVED + i]) * between;
            rotation[i] = before[P_SPIN + i] + (now[P_SPIN + i] - before[P_SPIN + i]) * between;
        }
        sized = before[P_SIZE] + (now[P_SIZE] - before[P_SIZE]) * between;
    } else {
        moveAt(system, birth, age, frame, out);
        rotation[0] = rotation[1] = rotation[2] = 0;
    }
    const u = lifetime > 0 ? age / lifetime : 0;
    // Its size and colour over its lifetime are those the clips give the frame drawn.
    const animation = system.animation;
    const k = animation ? animation.curves.index(frame.clipTime ?? 0) : 0;
    live(system, k);

    const sizeOver = animation?.sizeEnabled && !onAt(animation.sizeEnabled, k) ? null : system.sizeOverLifetime;
    const { colorBySpeed, sizeBySpeed, rotationBySpeed } = system;
    const speed = colorBySpeed || sizeBySpeed || rotationBySpeed || system.sheet?.bySpeed ? Math.sqrt(velocity[0] * velocity[0] + velocity[1] * velocity[1] + velocity[2] * velocity[2]) : 0;
    // One curve for all three axes is evaluated once.
    let over = 1, bySpeed = 1;
    for (let i = 0; i < 3; i++) {
        if (sizeOver && (i === 0 || sizeOver[i] !== sizeOver[i - 1])) over = valueOf(sizeOver[i], u, birth[B_R_SIZE_OVER]);
        if (sizeBySpeed && (i === 0 || sizeBySpeed.value[i] !== sizeBySpeed.value[i - 1])) bySpeed = evaluateMinMax(sizeBySpeed.value[i], speedIn(sizeBySpeed, speed), birth[B_R_SIZE_OVER]);
        size[i] = birth[B_SIZE + i] * over * bySpeed * sized;
    }
    // One the clips animate a stepped particle has added up over its steps already.
    const spin = animation?.spin && system.stepped && path ? null : system.rotationOverLifetime;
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
        evaluateMinMaxGradient(gradientAt(system, system.colorOverLifetime, k), u, birth[B_R_COLOR_OVER], scratch);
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
        // A sheet of sprites goes through them as a grid of one row through its columns.
        const sprites = sheet.sprites;
        const frames = sprites ? sprites.length : sheet.wholeSheet ? sheet.tilesX * sheet.tilesY : sheet.tilesX;
        const startFrame = birth[B_SHEET_START];
        let at: number;
        if (sheet.fps > 0) {
            at = Math.floor(startFrame * frames + age * sheet.fps);
        } else if (sheet.bySpeed) {
            // By speed, where the speed lies in its range stands for the part of its lifetime: the sheet goes through its cycles as the
            // speed rises, so a sheet of 0.0001 cycles stays on its start frame. Unity's inspector shows the cycles in this mode and hides
            // the curve of frames, which is read all the same (the game's sheets by speed store one of about 0 to 1). That the top of the
            // range is the end of the last cycle, not the start of the next, is an assumption.
            const cycled = speedIn(sheet.bySpeed, speed) * sheet.cycles;
            const part = cycled > 0 && cycled === Math.floor(cycled) ? 1 : cycled - Math.floor(cycled);
            at = Math.floor((startFrame + evaluateMinMax(sheet.frameOverTime, part, birth[B_R_SHEET])) * frames);
        } else {
            const cycled = u * sheet.cycles;
            at = Math.floor((startFrame + evaluateMinMax(sheet.frameOverTime, cycled - Math.floor(cycled), birth[B_R_SHEET])) * frames);
        }
        at = ((at % frames) + frames) % frames;
        const flipU = birth[B_FLIP_U] !== 0, flipV = birth[B_FLIP_V] !== 0;
        if (sprites) {
            // The part of the texture the sprite covers, on the particle's whole quad (see `sheetSpriteObjects`).
            const rect = sprites[at];
            uv[flipU ? 2 : 0] = rect[0];
            uv[flipU ? 0 : 2] = rect[2];
            uv[flipV ? 3 : 1] = rect[1];
            uv[flipV ? 1 : 3] = rect[3];
            return;
        }
        const row = sheet.wholeSheet ? Math.floor(at / sheet.tilesX) : birth[B_SHEET_ROW];
        const column = sheet.wholeSheet ? at % sheet.tilesX : at;
        // The frames run from the top left of the sheet, and Unity's v from the bottom.
        uv[flipU ? 2 : 0] = column / sheet.tilesX;
        uv[flipU ? 0 : 2] = (column + 1) / sheet.tilesX;
        uv[flipV ? 3 : 1] = 1 - (row + 1) / sheet.tilesY;
        uv[flipV ? 1 : 3] = 1 - row / sheet.tilesY;
    }
}

/** The largest the lifetime of the trails of `trail` may be (`maxOfMinMax`), by its curve, worked out once: a curve is sampled for it, and no clip animates it. */
const trailPeaks = new WeakMap<MvMinMaxCurve, number>();
function trailLifetimePeak(trail: MvParticleTrail): number {
    let peak = trailPeaks.get(trail.lifetime);
    if (peak === undefined) trailPeaks.set(trail.lifetime, peak = maxOfMinMax(trail.lifetime));
    return peak;
}

/** Whether the particle of `birth` leaves a trail, or is joined into a ribbon: the ratio of the trails module picks it. */
export function particleHasTrail(birth: Float64Array): boolean {
    return birth[B_TRAIL] !== 0;
}

/**
 * The most places the trail of a particle that is not stepped is sought at: one whose trail lasts
 * longer than so many sixtieths of a second takes its places that much further apart.
 */
export const MV_TRAIL_SAMPLES = 48;

const trailState = particleState();
/** The places of a trail as they are sought, the youngest first: where, in the space simulated in, and how old the particle was there. */
let sought = new Float64Array(256 * 4);
/** Which of the places sought a trail keeps. */
let keptScratch = new Int32Array(256);
/** How far along its trail each place lies (`trailAlong`). */
let alongScratch = new Float64Array(1024);

/** How many places `sought` holds for the trail being sought. */
let soughtCount = 0;

/** Adds a place to `sought`, at the age `at`, making room for it. */
function put(x: number, y: number, z: number, at: number): void {
    const p = soughtCount * 4;
    if (sought.length < p + 4) {
        const next = new Float64Array(p * 2 + 4);
        next.set(sought);
        sought = next;
    }
    sought[p] = x;
    sought[p + 1] = y;
    sought[p + 2] = z;
    sought[p + 3] = at;
    soughtCount++;
}

/**
 * Whether where a particle of `system` (given `birth`) has gone depends on how the system stands
 * now, not on its path alone: one in the system's own space that gravity pulls, the world's down
 * turned into it, or one a velocity or force module in the other space moves.
 */
function trailTurns(system: MvParticleSystem, birth: Float64Array): boolean {
    const world = system.worldSpace;
    return (!world && birth[B_GRAVITY] !== 0)
        || (system.velocity !== null && system.velocity.worldSpace !== world)
        || (system.force !== null && system.force.worldSpace !== world);
}

/**
 * Writes the trail the particle of `birth` leaves (`MvParticleTrail`, not a ribbon) at the age
 * `age` into `out` from `start`, `MV_TRAIL_POINT` numbers a place, in Unity's world: from the
 * particle, drawn as `state` (`particleAt`, in the space simulated in, at its age, or as it died
 * where `age` is past its lifetime), back to where it was as long ago as the trail lasts. `size` is
 * how big it is drawn, for the width of its trail. `frame` is how the system stands now; `path`,
 * where the system steps its particles, the way the particle has come. Says how many places it
 * wrote: none where it has no trail at that age, otherwise two or more. `out` must have room for
 * `particleTrailRoom` places. `cache`, for a particle that is not stepped, keeps the places of the
 * grid it has worked out from one frame to the next (`particleTrailCache`), so that a frame played
 * works out the few new ones alone.
 *
 * Where the particle has been is sought again rather than kept: a particle worked out from its
 * start is worked out at its ages on a grid from its birth, a sixtieth of a second apart (further
 * for a long trail, `MV_TRAIL_SAMPLES`), and a stepped one is taken at the steps its path keeps
 * (`MvParticlePath.history`); so a trail is the same played and sought. The places then go, oldest
 * first, as Unity adds them, each where the particle has gone `minVertexDistance` on from the last
 * one, the oldest always and the particle itself. Unity keeps the places of a trail where they
 * were in the space of its system, or in the world (`worldSpace`); both are taken to the world here
 * by how the system stands now, so that a trail in the world of a system that moves follows it.
 */
export function particleTrail(
    system: MvParticleSystem, birth: Float64Array, age: number, frame: MvParticleFrame, path: MvParticlePath | null, state: MvParticleState, size: number,
    out: Float64Array, start: number, cache: MvTrailCache | null = null,
): number {
    const trail = system.trail;
    if (!trail || trail.ribbon || birth[B_TRAIL] === 0) return 0;
    const lifetime = birth[B_LIFETIME];
    // One a collision killed died then.
    const head = Math.min(age, lifetime, path && system.stepped ? path.end : Infinity);
    const u = lifetime > 0 ? head / lifetime : 0;
    const random = birth[B_R_TRAIL];
    const seconds = evaluateMinMax(trail.lifetime, u, random) * lifetime * (trail.sizeAffectsLifetime ? Math.abs(state.size[0]) : 1);
    // The places of a trail last as long as it does, the particle's among them where it is dead.
    const oldest = age - seconds;
    if (!(seconds > 0) || oldest >= head) return 0;
    soughtCount = 0;
    put(state.position[0], state.position[1], state.position[2], head);
    const tail = Math.max(oldest, 0);
    if (path && system.stepped && path.steps >= 0) {
        // The steps the path keeps, the one past the particle's age left out.
        // Round the ring from the newest back: the place `back` steps before the last is at `head - 1 - back`, wrapped round.
        const length = path.history.length / 3;
        for (let back = 0, slot = path.head - 1; back < path.filled; back++, slot--) {
            if (slot < 0) slot += length;
            const at = ageAfter(path, path.steps - back);
            if (at >= head) continue;
            const ring = slot * 3;
            const x = path.history[ring], y = path.history[ring + 1], z = path.history[ring + 2];
            if (at <= tail) {
                const p = (soughtCount - 1) * 4, younger = sought[p + 3];
                const s = younger > at ? (tail - at) / (younger - at) : 0;
                put(x + (sought[p] - x) * s, y + (sought[p + 1] - y) * s, z + (sought[p + 2] - z) * s, tail);
                break;
            }
            put(x, y, z, at);
        }
    } else {
        // A trail its particle's size makes longer is sought on a grid as many times further apart as
        // the size is, rounded up, so that it is never sought at more than about `MV_TRAIL_SAMPLES` places.
        const grown = trail.sizeAffectsLifetime ? Math.max(1, Math.ceil(Math.abs(state.size[0]))) : 1;
        const step = grown * Math.max(MV_PARTICLE_STEP, Math.max(trailLifetimePeak(trail), 0) * lifetime / MV_TRAIL_SAMPLES);
        const top = Math.ceil(head / step) - 1, bottom = Math.max(Math.floor(tail / step) + 1, 0);
        // The places worked out for the frames before are taken again where the cache holds them: those of the grid do not change,
        // but for a particle whose way depends on how the system stands, whose places are worked out anew where it has turned.
        const places = cache?.places, room = places ? places.length / 3 : 0;
        if (cache && (top < cache.high || bottom > cache.high || step !== cache.step)) cache.low = cache.high = -1;
        if (cache && trailTurns(system, birth)) {
            const r = frame.rotation, kept = cache.turn;
            let same = true;
            for (let i = 0; i < 9; i++) if (kept[i] !== r[i]) same = false;
            if (!same) {
                cache.low = cache.high = -1;
                for (let i = 0; i < 9; i++) kept[i] = r[i];
            }
        }
        if (cache) cache.step = step;
        // What the ring holds that the places added now do not take the room of; those above it are added.
        const low = cache ? Math.max(cache.low, top - room + 1) : 0, high = cache ? cache.high : -1;
        let added = top + 1;
        for (let k = top; k >= bottom; k--) {
            // Of whole numbers (`| 0`), which a remainder is worked out faster of than of others.
            const slot = room > 0 ? ((k | 0) % (room | 0)) * 3 : 0;
            if (high >= 0 && k >= low && k <= high) {
                put(places![slot], places![slot + 1], places![slot + 2], k * step);
                continue;
            }
            moveAt(system, birth, k * step, frame, trailState);
            const position = trailState.position;
            put(position[0], position[1], position[2], k * step);
            if (cache && k > high && top - k < room) {
                places![slot] = position[0];
                places![slot + 1] = position[1];
                places![slot + 2] = position[2];
                added = k;
            }
        }
        if (cache && added <= top) {
            cache.low = high >= 0 ? low : added;
            cache.high = top;
        }
        if (tail < head) {
            moveAt(system, birth, tail, frame, trailState);
            put(trailState.position[0], trailState.position[1], trailState.position[2], tail);
        }
    }
    const n = soughtCount;
    if (n < 2) return 0;
    if (!system.worldSpace) {
        // A trail left in the world has each place where the system stood as it was left (the particle's own, where it lives, as
        // it stands now); any other goes with the system as it stands now.
        const past = trail.leftInWorld ? frame.emitter : undefined;
        for (let i = 0; i < n; i++) {
            let m = frame.matrix;
            if (past && sought[i * 4 + 3] < age) {
                past.matrixAt(birth[B_BIRTH] + sought[i * 4 + 3], trailMatrix);
                m = trailMatrix;
            }
            const x = sought[i * 4], y = sought[i * 4 + 1], z = sought[i * 4 + 2];
            for (let row = 0; row < 3; row++) sought[i * 4 + row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
        }
    }
    // The oldest first, each far enough on from the last kept; the particle itself always.
    const least = trail.minVertexDistance;
    if (keptScratch.length < n) keptScratch = new Int32Array(n * 2);
    let kept = 0, lx = 0, ly = 0, lz = 0;
    for (let i = n - 1; i >= 0; i--) {
        const x = sought[i * 4], y = sought[i * 4 + 1], z = sought[i * 4 + 2];
        if (i !== n - 1 && i !== 0 && mvHypot3(x - lx, y - ly, z - lz) < least) continue;
        keptScratch[kept++] = i;
        lx = x;
        ly = y;
        lz = z;
    }
    if (kept < 2) return 0;
    // Its colour over its lifetime, which each place's colour is times.
    evaluateMinMaxGradient(trail.colorOverLifetime, u, random, scratch);
    // Written from the particle back.
    for (let i = 0; i < kept; i++) {
        const from = keptScratch[kept - 1 - i] * 4, at = (start + i) * MV_TRAIL_POINT;
        out[at] = sought[from];
        out[at + 1] = sought[from + 1];
        out[at + 2] = sought[from + 2];
        out[at + MV_TRAIL_WIDTH] = trail.sizeAffectsWidth ? size : 1;
        for (let c = 0; c < 4; c++) out[at + MV_TRAIL_COLOR + c] = (trail.inheritParticleColor ? state.color[c] : 1) * scratch[c];
    }
    finishTrail(trail, out, start, kept, random);
    return kept;
}

/**
 * The places of the grid of a trail (`particleTrail`) worked out so far, round a ring: those from
 * the step `low` to the step `high`, -1 for none, the grid `step` seconds apart. They are those of
 * the particle's own path, the same whenever worked out, but for a particle whose way depends on how
 * the system stands now (gravity in the system's own space, a module in the other space): those
 * hold for the rotation `turn` (9 numbers) alone, and are worked out anew where the system turns.
 */
export interface MvTrailCache {
    readonly places: Float64Array;
    low: number;
    high: number;
    step: number;
    readonly turn: Float64Array;
}

/** A cache of no places, for a trail of a particle of `system` that is not stepped. */
export function particleTrailCache(): MvTrailCache {
    return { places: new Float64Array(MV_TRAIL_SAMPLES * 2 * 3), low: -1, high: -1, step: 0, turn: new Float64Array(9) };
}

/** The most places `particleTrail` writes for a particle of `system`: a grid scaled by the particle's size is scaled as far apart. */
export function particleTrailRoom(system: MvParticleSystem): number {
    return Math.max(system.historyLength, Math.ceil(MV_TRAIL_SAMPLES * 1.5)) + 4;
}

/**
 * Finishes the trail of `count` places in `data` from `start`, each with its own width and colour
 * so far: lays its texture along it, and makes each as wide as the trails module's width over the
 * trail and of its colour over the trail say there, at the random number `random`.
 */
export function finishTrail(trail: MvParticleTrail, data: Float64Array, start: number, count: number, random: number): void {
    if (alongScratch.length < count) alongScratch = new Float64Array(count * 2);
    trailAlong(data, start, count, trail.textureMode, trail.textureScale[0], alongScratch);
    for (let i = 0; i < count; i++) {
        const at = (start + i) * MV_TRAIL_POINT, f = alongScratch[i];
        data[at + MV_TRAIL_WIDTH] *= evaluateMinMax(trail.widthOverTrail, f, random);
        evaluateMinMaxGradient(trail.colorOverTrail, f, random, scratch);
        for (let c = 0; c < 4; c++) data[at + MV_TRAIL_COLOR + c] *= scratch[c];
    }
}

/**
 * The ribbons of the particles of a system whose trails join them (`MvParticleTrail.ribbon`):
 * writes, into `data` from `start`, the places of the particles that `places` holds
 * (`MV_TRAIL_POINT` numbers each, in Unity's world, with each particle's size as the width and its
 * colour, the oldest first), as `ribbonCount` ribbons, each from its youngest particle to its
 * oldest; `lifetimes` gives each particle's part of its lifetime gone, and `randoms` its random
 * number. Where the ribbons hang from the system's node (`MvParticleTrail.attachToTransform`),
 * each starts at `origin`, the node's place in Unity's world, before its youngest particle, and is
 * as wide and of the colour as that is. Says where each ribbon starts and how many places it has,
 * into `ribbons`, two numbers a ribbon; returns how many places it wrote: up to `count` and one
 * more for each ribbon.
 */
export function particleRibbons(
    trail: MvParticleTrail, places: Float64Array, count: number, lifetimes: Float64Array, randoms: Float64Array, data: Float64Array, start: number, ribbons: number[],
    origin: ArrayLike<number> | null = null,
): number {
    ribbons.length = 0;
    let written = 0;
    const attached = trail.attachToTransform && origin !== null;
    for (let r = 0; r < trail.ribbonCount; r++) {
        const first = start + written + (attached ? 1 : 0);
        let n = 0, youngest = 0;
        // The youngest of the ribbon first.
        for (let i = count - 1; i >= 0; i--) {
            if (i % trail.ribbonCount !== r) continue;
            if (n === 0) youngest = i;
            const from = i * MV_TRAIL_POINT, at = (first + n) * MV_TRAIL_POINT;
            for (let k = 0; k < MV_TRAIL_POINT; k++) data[at + k] = places[from + k];
            if (!trail.sizeAffectsWidth) data[at + MV_TRAIL_WIDTH] = 1;
            if (!trail.inheritParticleColor) for (let c = 0; c < 4; c++) data[at + MV_TRAIL_COLOR + c] = 1;
            evaluateMinMaxGradient(trail.colorOverLifetime, lifetimes[i], randoms[i], scratch);
            for (let c = 0; c < 4; c++) data[at + MV_TRAIL_COLOR + c] *= scratch[c];
            n++;
        }
        if (attached && n > 0) {
            // The node's place before the youngest, as wide and of its colour.
            const at = (first - 1) * MV_TRAIL_POINT, young = first * MV_TRAIL_POINT;
            for (let k = 0; k < MV_TRAIL_POINT; k++) data[at + k] = data[young + k];
            for (let k = 0; k < 3; k++) data[at + k] = origin[k];
            finishTrail(trail, data, first - 1, n + 1, randoms[youngest]);
            ribbons.push(first - 1, n + 1);
            written += n + 1;
            continue;
        }
        if (n < 2) continue;
        finishTrail(trail, data, first, n, randoms[youngest]);
        ribbons.push(first, n);
        written += n;
    }
    return written;
}

/** The random number of the trail of the particle of `birth`. */
export function particleTrailRandom(birth: Float64Array): number {
    return birth[B_R_TRAIL];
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
