/**
 * The fields of a particle system that the clips of its effect animate: Unity's `AnimationClip`
 * curves on the properties of a `ParticleSystem` (class 198), such as
 * `EmissionModule.rateOverTime.scalar` or `simulationSpeed`, named by the CRC-32 of the property's
 * path (sekai-exporter `docs/spec/clip-binaries.md`).
 *
 * In the game the timeline's animator writes these values each frame, before the particle systems
 * update (Unity's player loop runs the director's animation before it updates the particle systems),
 * and a system then plays the frame with them: it emits over the frame at the rate the clip gives
 * it, a particle born in the frame starts with the start values of the frame, and every particle
 * moves over the frame by the modules as the frame has them. The player works out its particles as
 * functions of the time since the clip started (`core/particles.ts`), so it takes the values on a
 * grid of frames from the start of the clip, `MV_PARTICLE_CURVE_STEP` apart: the values of each
 * frame hold from the frame before up to it (`MvParticleCurves.index`). Played and sought to, a
 * system then finds the same values, whatever frames the player draws.
 *
 * `MV_PARTICLE_FIELDS` are the properties the player works out a clip animating; a curve of any
 * other is noted where it is bound (`binding.ts`).
 */

/** How far apart the frames are that the values of the clips are taken at, in seconds of the clip. */
export const MV_PARTICLE_CURVE_STEP = 1 / 60;

/** The numbers of the modules a clip may animate the scalar (`.scalar`) and lower constant (`.minScalar`) of, by their paths. */
const MIN_MAX_CURVES = [
    "InitialModule.startLifetime", "InitialModule.startSpeed", "InitialModule.startSize", "InitialModule.startSizeY", "InitialModule.startSizeZ",
    "InitialModule.startRotation", "InitialModule.startRotationX", "InitialModule.startRotationY", "InitialModule.gravityModifier",
    "EmissionModule.rateOverTime", "EmissionModule.rateOverDistance",
    ...Array.from({ length: 8 }, (_, i) => `EmissionModule.m_Bursts.Array.data[${i}].countCurve`),
    "SizeModule.curve", "SizeModule.y", "SizeModule.z",
    "RotationModule.x", "RotationModule.y", "RotationModule.curve",
    "VelocityModule.x", "VelocityModule.y", "VelocityModule.z", "VelocityModule.speedModifier",
    "VelocityModule.orbitalX", "VelocityModule.orbitalY", "VelocityModule.orbitalZ",
    "VelocityModule.orbitalOffsetX", "VelocityModule.orbitalOffsetY", "VelocityModule.orbitalOffsetZ", "VelocityModule.radial",
    "ForceModule.x", "ForceModule.y", "ForceModule.z",
    "NoiseModule.strength", "NoiseModule.strengthY", "NoiseModule.strengthZ",
    "NoiseModule.positionAmount", "NoiseModule.rotationAmount", "NoiseModule.sizeAmount",
];

/** The colours a clip may animate the parts of: one colour of a `MinMaxGradient` each, the upper or the lower. */
export const MV_PARTICLE_COLORS = ["InitialModule.startColor.maxColor", "InitialModule.startColor.minColor", "ColorModule.gradient.maxColor", "ColorModule.gradient.minColor"];
const COLOR_PARTS = ["r", "g", "b", "a"];

/** The other properties: how fast the system plays, whether two modules are on, how many bursts there are, the noise's frequency, and the size of the shape. */
export const MV_SIMULATION_SPEED = "simulationSpeed";
export const MV_EMISSION_ENABLED = "EmissionModule.enabled";
export const MV_SIZE_ENABLED = "SizeModule.enabled";
export const MV_BURST_COUNT = "EmissionModule.m_BurstCount";
export const MV_NOISE_FREQUENCY = "NoiseModule.frequency";
export const MV_SHAPE_RADIUS = "ShapeModule.radius.value";
export const MV_SHAPE_SCALE = ["ShapeModule.m_Scale.x", "ShapeModule.m_Scale.y", "ShapeModule.m_Scale.z"];

/** Every property of a particle system the player works out a clip animating. */
export const MV_PARTICLE_FIELDS: readonly string[] = [
    ...MIN_MAX_CURVES.flatMap(path => [`${path}.scalar`, `${path}.minScalar`]),
    ...MV_PARTICLE_COLORS.flatMap(path => COLOR_PARTS.map(part => `${path}.${part}`)),
    MV_SIMULATION_SPEED, MV_EMISSION_ENABLED, MV_SIZE_ENABLED, MV_BURST_COUNT, MV_NOISE_FREQUENCY, MV_SHAPE_RADIUS, ...MV_SHAPE_SCALE,
];

const pathParts = new Map<string, string[]>();

/** The value at `path` of the stored fields of a particle system (`EmissionModule.m_Bursts.Array.data[0].countCurve.scalar`); undefined where there is no number. */
export function storedParticleField(fields: unknown, path: string): number | undefined {
    let parts = pathParts.get(path);
    if (!parts) pathParts.set(path, parts = path.replace(/\.Array\.data\[(\d+)\]/g, ".$1").split("."));
    let value: unknown = fields;
    for (const part of parts) {
        if (value === null || typeof value !== "object") return undefined;
        value = (value as Record<string, unknown>)[part];
    }
    if (typeof value === "boolean") return value ? 1 : 0;
    return typeof value === "number" ? value : undefined;
}

/**
 * The values the clips give the animated fields of one particle system, frame after frame of the
 * grid from the start of the clip: frame `k` is at `k * step` seconds. A time past the last frame
 * takes the last.
 */
export class MvParticleCurves {
    readonly step: number;
    /** How many frames each field has. */
    readonly length: number;
    private readonly columns: ReadonlyMap<string, Float32Array>;

    /** `columns` holds the values of each field at the frames, all of one length. */
    constructor(columns: ReadonlyMap<string, Float32Array>, step = MV_PARTICLE_CURVE_STEP) {
        this.columns = columns;
        this.step = step;
        let length = Infinity;
        for (const column of columns.values()) length = Math.min(length, column.length);
        this.length = Number.isFinite(length) ? length : 0;
    }

    /** The names of the fields animated. */
    names(): IterableIterator<string> {
        return this.columns.keys();
    }

    has(name: string): boolean {
        return this.columns.has(name);
    }

    /** The values of field `name` at the frames; null for one no clip animates. */
    column(name: string): Float32Array | null {
        return this.columns.get(name) ?? null;
    }

    /**
     * The frame whose values hold at `time` seconds since the clip started: the first at or after
     * it, as the game plays the time up to a frame with the values of that frame.
     */
    index(time: number): number {
        const k = Math.ceil(time / this.step - 1e-6);
        return k <= 0 ? 0 : k >= this.length ? this.length - 1 : k;
    }

    /** The lowest and the highest value of field `name` at any frame; null for one no clip animates. */
    range(name: string): [number, number] | null {
        const column = this.columns.get(name);
        if (!column || column.length === 0) return null;
        let low = Infinity, high = -Infinity;
        for (const value of column) {
            low = Math.min(low, value);
            high = Math.max(high, value);
        }
        return [low, high];
    }
}
