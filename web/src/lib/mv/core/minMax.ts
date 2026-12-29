/**
 * The values of Unity's particle systems that may vary: a number (`MinMaxCurve`) and a colour
 * (`MinMaxGradient`), each a constant, a curve, or a choice between two of them that a random
 * number of the particle makes, as a component document stores them.
 *
 * A curve of a particle system runs over a time from 0 to 1: the time of the system through its
 * duration, or the age of a particle through its lifetime. Where a value is a speed, what it adds
 * up to over a time is its integral (`MvMinMaxIntegral`).
 */
import type { MvAnimationCurve } from "@/types/mv";
import { documentNumber, evaluateCurve, parseCurve, type MvCurve } from "./curve.ts";

/** How a value is chosen (`minMaxState`): a constant, a curve, between two curves, between two constants. */
export const MV_MIN_MAX_CONSTANT = 0;
export const MV_MIN_MAX_CURVE = 1;
export const MV_MIN_MAX_TWO_CURVES = 2;
export const MV_MIN_MAX_TWO_CONSTANTS = 3;

/** A number of a particle system that may vary. */
export interface MvMinMaxCurve {
    readonly mode: number;
    /** The constant, the upper constant, or what the curves are multiplied by. */
    readonly scalar: number;
    /** The lower constant. */
    readonly minScalar: number;
    /** The curve, or the upper curve; null where the mode has none. */
    readonly max: MvCurve | null;
    /** The lower curve. */
    readonly min: MvCurve | null;
}

interface StoredMinMaxCurve {
    minMaxState?: number;
    scalar?: unknown;
    minScalar?: unknown;
    maxCurve?: MvAnimationCurve | null;
    minCurve?: MvAnimationCurve | null;
}

/** A value that is always `value`. */
export function constantMinMax(value: number): MvMinMaxCurve {
    return { mode: MV_MIN_MAX_CONSTANT, scalar: value, minScalar: value, max: null, min: null };
}

/** The number of a component document; `fallback` where it stores none. */
export function readMinMaxCurve(stored: unknown, fallback = 0): MvMinMaxCurve {
    const value = (stored ?? {}) as StoredMinMaxCurve;
    const mode = value.minMaxState ?? MV_MIN_MAX_CONSTANT;
    const scalar = value.scalar === undefined ? fallback : documentNumber(value.scalar);
    const minScalar = value.minScalar === undefined ? scalar : documentNumber(value.minScalar);
    const curved = mode === MV_MIN_MAX_CURVE || mode === MV_MIN_MAX_TWO_CURVES;
    const max = curved ? parseCurve(value.maxCurve) : null;
    const min = mode === MV_MIN_MAX_TWO_CURVES ? parseCurve(value.minCurve) : null;
    // A curve without keys is 0 along all of it, as Unity evaluates it.
    return { mode, scalar, minScalar, max, min };
}

/** Whether the value is 0 whatever the time and the random number. */
export function isZeroMinMax(value: MvMinMaxCurve): boolean {
    if (value.mode === MV_MIN_MAX_CONSTANT) return value.scalar === 0;
    if (value.mode === MV_MIN_MAX_TWO_CONSTANTS) return value.scalar === 0 && value.minScalar === 0;
    if (value.scalar === 0) return true;
    const zero = (curve: MvCurve | null): boolean => !curve || curve.values.every((v, i) => v === 0 && curve.inSlopes[i] === 0 && curve.outSlopes[i] === 0);
    return zero(value.max) && (value.mode !== MV_MIN_MAX_TWO_CURVES || zero(value.min));
}

/** The value at time `t`, from 0 to 1, for a particle whose random number for it is `random`, from 0 to 1. */
export function evaluateMinMax(value: MvMinMaxCurve, t: number, random: number): number {
    switch (value.mode) {
        case MV_MIN_MAX_CURVE:
            return value.max ? evaluateCurve(value.max, t) * value.scalar : 0;
        case MV_MIN_MAX_TWO_CURVES: {
            const low = value.min ? evaluateCurve(value.min, t) : 0, high = value.max ? evaluateCurve(value.max, t) : 0;
            return (low + (high - low) * random) * value.scalar;
        }
        case MV_MIN_MAX_TWO_CONSTANTS:
            return value.minScalar + (value.scalar - value.minScalar) * random;
        default:
            return value.scalar;
    }
}

/**
 * The value at time `t` as `evaluateMinMax` has it, with `scalar` and `minScalar` in place of
 * those `value` stores: what a clip that animates them makes of it (`core/particleCurves.ts`). The
 * scalar is the constant, the upper constant, or what the curves are multiplied by
 * (`ParticleSystem.MinMaxCurve.curveMultiplier`); the lower constant is read in that mode alone.
 */
export function evaluateMinMaxScaled(value: MvMinMaxCurve, scalar: number, minScalar: number, t: number, random: number): number {
    switch (value.mode) {
        case MV_MIN_MAX_CURVE:
            return value.max ? evaluateCurve(value.max, t) * scalar : 0;
        case MV_MIN_MAX_TWO_CURVES: {
            const low = value.min ? evaluateCurve(value.min, t) : 0, high = value.max ? evaluateCurve(value.max, t) : 0;
            return (low + (high - low) * random) * scalar;
        }
        case MV_MIN_MAX_TWO_CONSTANTS:
            return minScalar + (scalar - minScalar) * random;
        default:
            return scalar;
    }
}

/** The largest the value may be, at any time, for any particle; that of a curve as far as samples of it show. */
export function maxOfMinMax(value: MvMinMaxCurve): number {
    const peak = (curve: MvCurve | null): number => {
        if (!curve || curve.length === 0) return 0;
        let high = -Infinity;
        for (let i = 0; i <= SAMPLES; i++) high = Math.max(high, evaluateCurve(curve, i / SAMPLES));
        return high;
    };
    switch (value.mode) {
        case MV_MIN_MAX_CURVE:
            return value.scalar >= 0 ? peak(value.max) * value.scalar : -peak(negated(value.max)) * value.scalar;
        case MV_MIN_MAX_TWO_CURVES:
            return Math.max(maxOfMinMax({ ...value, mode: MV_MIN_MAX_CURVE }), maxOfMinMax({ ...value, mode: MV_MIN_MAX_CURVE, max: value.min }));
        case MV_MIN_MAX_TWO_CONSTANTS:
            return Math.max(value.scalar, value.minScalar);
        default:
            return value.scalar;
    }
}

/** A curve of the opposite values, for the lowest of one. */
function negated(curve: MvCurve | null): MvCurve | null {
    if (!curve) return null;
    return { ...curve, values: curve.values.map(v => -v), inSlopes: curve.inSlopes.map(v => -v), outSlopes: curve.outSlopes.map(v => -v) };
}

/** How finely the integral of a curve is tabulated over its time from 0 to 1. */
const SAMPLES = 64;
/** The steps each sample of a table is worked out in. */
const SUBSTEPS = 4;

/** The integrals of a curve over its time from 0 to 1, at `SAMPLES` points: of the curve, and of the time times the curve. */
interface Table {
    first: Float64Array;
    moment: Float64Array;
}

function tabulate(curve: MvCurve | null): Table {
    const first = new Float64Array(SAMPLES + 1), moment = new Float64Array(SAMPLES + 1);
    if (!curve) return { first, moment };
    const h = 1 / (SAMPLES * SUBSTEPS);
    let sum = 0, sumMoment = 0;
    let previous = evaluateCurve(curve, 0);
    for (let i = 1; i <= SAMPLES * SUBSTEPS; i++) {
        const t = i * h, value = evaluateCurve(curve, t);
        // The trapezoid of each step.
        sum += (previous + value) * h / 2;
        sumMoment += ((t - h) * previous + t * value) * h / 2;
        previous = value;
        if (i % SUBSTEPS === 0) {
            first[i / SUBSTEPS] = sum;
            moment[i / SUBSTEPS] = sumMoment;
        }
    }
    return { first, moment };
}

/** A table at `u`, from 0 to 1, between its samples along a straight line. */
function read(table: Float64Array, u: number): number {
    const at = Math.min(Math.max(u, 0), 1) * SAMPLES;
    const low = Math.min(Math.floor(at), SAMPLES - 1);
    return table[low] + (table[low + 1] - table[low]) * (at - low);
}

/**
 * What a value of a particle system adds up to from time 0 to a time `u` of its curve, from 0 to
 * 1: once, for a speed that moves a particle (`first`), and twice, for a force that speeds it up
 * (`second`). Both are over the curve's own time: a curve over a lifetime of `L` seconds adds up
 * to `L` times `first`, and `L²` times `second`, in that many seconds.
 */
export class MvMinMaxIntegral {
    readonly value: MvMinMaxCurve;
    private readonly max: Table | null;
    private readonly min: Table | null;

    constructor(value: MvMinMaxCurve) {
        this.value = value;
        const curved = value.mode === MV_MIN_MAX_CURVE || value.mode === MV_MIN_MAX_TWO_CURVES;
        this.max = curved ? tabulate(value.max) : null;
        this.min = value.mode === MV_MIN_MAX_TWO_CURVES ? tabulate(value.min) : null;
    }

    /** Whether the value is a constant for each particle: its integrals are then the constant times the time, and half its square. */
    get constant(): boolean {
        return this.max === null;
    }

    /** The integral of the value from 0 to `u`. */
    first(u: number, random: number): number {
        const value = this.value;
        if (!this.max) return evaluateMinMax(value, 0, random) * u;
        const high = read(this.max.first, u);
        const low = this.min ? read(this.min.first, u) : 0;
        return (this.min ? low + (high - low) * random : high) * value.scalar;
    }

    /** The integral from 0 to `u` of the integral of the value from 0: that of the value times `u - s` at each time `s`. */
    second(u: number, random: number): number {
        const value = this.value;
        if (!this.max) return evaluateMinMax(value, 0, random) * u * u / 2;
        const twice = (table: Table): number => u * read(table.first, u) - read(table.moment, u);
        const high = twice(this.max);
        const low = this.min ? twice(this.min) : 0;
        return (this.min ? low + (high - low) * random : high) * value.scalar;
    }

    /**
     * The time from 0 to 1 at which the integral reaches `target`, for a value that is never
     * below 0, at the middle of its random choice; 1 where it never does.
     */
    reach(target: number): number {
        if (target <= 0) return 0;
        if (!this.max) {
            const rate = evaluateMinMax(this.value, 0, 0.5);
            return rate > 0 ? Math.min(target / rate, 1) : 1;
        }
        const scalar = this.value.scalar;
        const at = (i: number): number => {
            const high = this.max!.first[i], low = this.min ? this.min.first[i] : high;
            return (low + high) / 2 * scalar;
        };
        if (at(SAMPLES) < target) return 1;
        let low = 0, high = SAMPLES;
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (at(middle) < target) low = middle;
            else high = middle;
        }
        const a = at(low), b = at(high);
        return (low + (b > a ? (target - a) / (b - a) : 1)) / SAMPLES;
    }

    /** The integral from 0 to 1 at the middle of the random choice: what a rate adds up to over its whole curve. */
    get total(): number {
        if (!this.max) return evaluateMinMax(this.value, 0, 0.5);
        const high = this.max.first[SAMPLES], low = this.min ? this.min.first[SAMPLES] : high;
        return (low + high) / 2 * this.value.scalar;
    }
}

/** Unity's `Gradient`: up to eight colours and eight alphas, each at a time from 0 to 1. */
export interface MvGradient {
    readonly colors: Float64Array;
    readonly colorTimes: Float64Array;
    readonly alphas: Float64Array;
    readonly alphaTimes: Float64Array;
    /** Whether a colour holds until the next key rather than blending into it (`m_Mode` 1). */
    readonly fixed: boolean;
}

interface StoredColor {
    r?: unknown;
    g?: unknown;
    b?: unknown;
    a?: unknown;
}

type StoredGradient = Record<string, unknown> & { m_Mode?: number; m_NumColorKeys?: number; m_NumAlphaKeys?: number };

/** The full range of the time of a key of a gradient, which Unity stores as a whole number. */
const GRADIENT_TIME = 65535;
const KEYS = 8;

/** The gradient of a component document; white throughout where it stores none. */
export function readGradient(stored: unknown): MvGradient {
    const value = (stored ?? {}) as StoredGradient;
    const colorCount = Math.min(Math.max(value.m_NumColorKeys ?? 0, 0), KEYS), alphaCount = Math.min(Math.max(value.m_NumAlphaKeys ?? 0, 0), KEYS);
    const colors = new Float64Array(Math.max(colorCount, 1) * 3).fill(1), colorTimes = new Float64Array(Math.max(colorCount, 1));
    const alphas = new Float64Array(Math.max(alphaCount, 1)).fill(1), alphaTimes = new Float64Array(Math.max(alphaCount, 1));
    for (let i = 0; i < colorCount; i++) {
        const key = (value[`key${i}`] ?? {}) as StoredColor;
        colors[i * 3] = documentNumber(key.r ?? 1);
        colors[i * 3 + 1] = documentNumber(key.g ?? 1);
        colors[i * 3 + 2] = documentNumber(key.b ?? 1);
        colorTimes[i] = documentNumber(value[`ctime${i}`] ?? 0) / GRADIENT_TIME;
    }
    for (let i = 0; i < alphaCount; i++) {
        alphas[i] = documentNumber(((value[`key${i}`] ?? {}) as StoredColor).a ?? 1);
        alphaTimes[i] = documentNumber(value[`atime${i}`] ?? 0) / GRADIENT_TIME;
    }
    return { colors, colorTimes, alphas, alphaTimes, fixed: value.m_Mode === 1 };
}

/** Where `t` falls among the times of keys, into `found`: the key before and the one after, and how far between them. */
const found = new Float64Array(3);
function between(times: Float64Array, t: number, fixed: boolean): void {
    const count = times.length;
    found[0] = found[1] = count - 1;
    found[2] = 0;
    if (t <= times[0]) {
        found[0] = found[1] = 0;
        return;
    }
    for (let i = 1; i < count; i++) {
        if (t > times[i]) continue;
        const span = times[i] - times[i - 1];
        found[0] = fixed ? i : i - 1;
        found[1] = i;
        found[2] = fixed ? 0 : span > 0 ? (t - times[i - 1]) / span : 1;
        return;
    }
}

/** The colour of `gradient` at `t`, from 0 to 1, into `out` from `offset` on: red, green, blue, alpha. */
export function evaluateGradient(gradient: MvGradient, t: number, out: Float64Array | number[], offset = 0): void {
    between(gradient.colorTimes, t, gradient.fixed);
    const c0 = found[0], c1 = found[1], s = found[2];
    const colors = gradient.colors;
    for (let channel = 0; channel < 3; channel++) {
        const a = colors[c0 * 3 + channel], b = colors[c1 * 3 + channel];
        out[offset + channel] = a + (b - a) * s;
    }
    between(gradient.alphaTimes, t, gradient.fixed);
    const alphas = gradient.alphas;
    out[offset + 3] = alphas[found[0]] + (alphas[found[1]] - alphas[found[0]]) * found[2];
}

/** How a colour is chosen (`minMaxState`): a colour, a gradient, between two colours, between two gradients, anywhere along a gradient. */
export const MV_GRADIENT_COLOR = 0;
export const MV_GRADIENT_GRADIENT = 1;
export const MV_GRADIENT_TWO_COLORS = 2;
export const MV_GRADIENT_TWO_GRADIENTS = 3;
export const MV_GRADIENT_RANDOM_COLOR = 4;

/** A colour of a particle system that may vary. */
export interface MvMinMaxGradient {
    readonly mode: number;
    readonly maxColor: readonly [number, number, number, number];
    readonly minColor: readonly [number, number, number, number];
    readonly max: MvGradient;
    readonly min: MvGradient;
}

function readColor(stored: unknown): [number, number, number, number] {
    const value = (stored ?? {}) as StoredColor;
    return [documentNumber(value.r ?? 1), documentNumber(value.g ?? 1), documentNumber(value.b ?? 1), documentNumber(value.a ?? 1)];
}

/** The colour of a component document; white where it stores none. */
export function readMinMaxGradient(stored: unknown): MvMinMaxGradient {
    const value = (stored ?? {}) as { minMaxState?: number; maxColor?: unknown; minColor?: unknown; maxGradient?: unknown; minGradient?: unknown };
    return {
        mode: value.minMaxState ?? MV_GRADIENT_COLOR,
        maxColor: readColor(value.maxColor),
        minColor: readColor(value.minColor),
        max: readGradient(value.maxGradient),
        min: readGradient(value.minGradient),
    };
}

const scratch = new Float64Array(4);

/** The colour at time `t`, from 0 to 1, for a particle whose random number for it is `random`, into `out` from `offset` on. */
export function evaluateMinMaxGradient(value: MvMinMaxGradient, t: number, random: number, out: Float64Array | number[], offset = 0): void {
    switch (value.mode) {
        case MV_GRADIENT_GRADIENT:
            evaluateGradient(value.max, t, out, offset);
            return;
        case MV_GRADIENT_TWO_COLORS:
            for (let i = 0; i < 4; i++) out[offset + i] = value.minColor[i] + (value.maxColor[i] - value.minColor[i]) * random;
            return;
        case MV_GRADIENT_TWO_GRADIENTS:
            evaluateGradient(value.min, t, scratch);
            evaluateGradient(value.max, t, out, offset);
            for (let i = 0; i < 4; i++) out[offset + i] = scratch[i] + (out[offset + i] - scratch[i]) * random;
            return;
        case MV_GRADIENT_RANDOM_COLOR:
            evaluateGradient(value.max, random, out, offset);
            return;
        default:
            for (let i = 0; i < 4; i++) out[offset + i] = value.maxColor[i];
    }
}
