/**
 * What Unity's animation system makes of the clips a timeline plays on one object.
 *
 * The object has properties: the position, rotation and scale of its nodes, the weights of its
 * blend shapes, the fields of its components. A property is animated once a clip of any timeline
 * output bound to the object has curves for it, and from then on the system writes it every
 * frame. Its value starts each frame at its default, the value it had when the timelines were
 * bound, and each output of the object changes it in turn:
 *
 * - within a layer of the output the clips that play are summed by their weights; what their
 *   weights leave to 1 is the default;
 * - the layers go one over the other, each by its weight, the first over the default;
 * - the result goes over what the outputs before left, by the weight of the output.
 *
 * So an output that plays nothing leaves a property alone, and a property no output plays is back
 * at its default. Rotations are blended as quaternions on one side of the sphere; Euler angles
 * become quaternions when their clip is sampled. A stepped value (an integer, a member of an
 * enumeration) is not blended: the heaviest clip gives it, and a layer or an output replaces it
 * from half its weight on.
 *
 * The weights and the times of the clips come from `director.ts`. What a property is in a scene
 * is the caller's: it registers each with a function that writes its numbers there.
 */
import { MV_TRANSFORM_EULER, MV_TRANSFORM_POSITION, MV_TRANSFORM_ROTATION, MV_VALUE_FLOAT } from "./clipBinary.ts";
import type { MvClip, MvClipBinding, MvClipSampler } from "./clipBinary.ts";
import type { MvOutputState } from "./director.ts";
import { eulerToQuaternion } from "./rotation.ts";
import { MV_LOOP_ON, MV_LOOP_USE_SOURCE } from "./timeline.ts";

/** How the values of a property are blended: each number by itself, as a rotation (four numbers, a quaternion x, y, z, w), or not at all (one number). */
export const MV_BLEND_LINEAR = 0;
export const MV_BLEND_ROTATION = 1;
export const MV_BLEND_STEP = 2;

/** Writes the numbers of a property, `values[offset]` and on, to what the property is. */
export type MvPropertyWriter = (values: Float64Array, offset: number) => void;

const CLASS_TRANSFORM = 4;

/** How the curves of a binding become the numbers of its property. */
const READ_FLOATS = 0;
const READ_EULER = 1;
const READ_INTEGER = 2;

/** A root binding that is taken relative to the start of its clip: its position, or its rotation. */
const RELATIVE_POSITION = 1;
const RELATIVE_ROTATION = 2;

const quaternion = [0, 0, 0, 1];

function normalize4(values: Float64Array, offset: number): void {
    const x = values[offset], y = values[offset + 1], z = values[offset + 2], w = values[offset + 3];
    const length = Math.sqrt(x * x + y * y + z * z + w * w);
    if (length === 0) {
        values[offset + 3] = 1;
        return;
    }
    const scale = 1 / length;
    values[offset] = x * scale;
    values[offset + 1] = y * scale;
    values[offset + 2] = z * scale;
    values[offset + 3] = w * scale;
}

export interface MvBindOptions {
    /**
     * Takes the position and rotation a clip gives the animated object itself relative to those
     * at the clip's start. Whether Unity does so for a clip that asks for it
     * (`m_RemoveStartOffset`) is not settled; what the game's clips hold reads as the values
     * meant, so this is off.
     */
    relativeRoot?: boolean;
}

/** One use of a clip on a timeline, with the property each of its bindings drives on an animator. */
export class MvBoundClip {
    readonly clip: MvClip;
    /** Whether the clip starts again at its end. */
    readonly loop: boolean;
    readonly sampler: MvClipSampler;
    /** How many bindings drive a property; the columns below have one entry for each. */
    readonly count: number;
    readonly curves: Int32Array;
    readonly properties: Int32Array;
    readonly reads: Uint8Array;
    /** For Euler angles, the order of the rotations. */
    readonly orders: Uint8Array;
    /** For a root binding that is relative, which of the two it is. */
    readonly relative: Uint8Array;
    /** The position at the start of the clip, and the inverse of the rotation there. */
    readonly origin: Float64Array | null;

    /**
     * Binds `clip`. `resolve` gives the property of the animator a binding drives, or -1 for one
     * that drives nothing there; `loop` is the looping of the timeline clip (`MV_LOOP_*`).
     */
    constructor(clip: MvClip, loop: number, resolve: (binding: MvClipBinding) => number, options: MvBindOptions = {}) {
        this.clip = clip;
        this.loop = loop === MV_LOOP_ON || (loop === MV_LOOP_USE_SOURCE && clip.loop);
        this.sampler = clip.sampler();
        const curves: number[] = [], properties: number[] = [], reads: number[] = [], orders: number[] = [], relative: number[] = [];
        let origin: Float64Array | null = null;
        for (const binding of clip.bindings) {
            const property = resolve(binding);
            if (property < 0) continue;
            const isTransform = binding.classId === CLASS_TRANSFORM;
            const read = isTransform && binding.attribute === MV_TRANSFORM_EULER ? READ_EULER : binding.valueType === MV_VALUE_FLOAT ? READ_FLOATS : READ_INTEGER;
            let kind = 0;
            if (options.relativeRoot && isTransform && binding.path === 0) {
                // The sampler stands at the start of the clip.
                const floats = this.sampler.floats, at = binding.curve;
                origin ??= Float64Array.of(0, 0, 0, 0, 0, 0, 1);
                if (binding.attribute === MV_TRANSFORM_POSITION) {
                    kind = RELATIVE_POSITION;
                    origin.set([floats[at], floats[at + 1], floats[at + 2]], 0);
                } else if (binding.attribute === MV_TRANSFORM_ROTATION || read === READ_EULER) {
                    kind = RELATIVE_ROTATION;
                    if (read === READ_EULER) eulerToQuaternion(floats[at], floats[at + 1], floats[at + 2], binding.customType, quaternion);
                    else for (let k = 0; k < 4; k++) quaternion[k] = floats[at + k];
                    origin.set([-quaternion[0], -quaternion[1], -quaternion[2], quaternion[3]], 3);
                    normalize4(origin, 3);
                }
            }
            curves.push(binding.curve);
            properties.push(property);
            reads.push(read);
            orders.push(read === READ_EULER ? binding.customType : 0);
            relative.push(kind);
        }
        this.count = curves.length;
        this.curves = Int32Array.from(curves);
        this.properties = Int32Array.from(properties);
        this.reads = Uint8Array.from(reads);
        this.orders = Uint8Array.from(orders);
        this.relative = Uint8Array.from(relative);
        this.origin = origin;
    }

    /** Evaluates the clip at `time`, the time of its asset on the timeline (`MvMixer.times`). */
    sample(time: number): void {
        this.sampler.sample(this.clip.timeAt(time, this.loop));
    }
}

/** The animated properties of one object. */
export class MvAnimator {
    readonly name: string;
    /** The numbers of every property, each from its offset; current after the outputs of a frame were applied. */
    values = new Float64Array(0);
    private defaults = new Float64Array(0);
    private readonly initial: number[] = [];
    private readonly offsets: number[] = [];
    private readonly widths: number[] = [];
    private readonly blends: number[] = [];
    private readonly writers: MvPropertyWriter[] = [];
    private readonly keys = new Map<string, number>();
    /** How many properties the arrays below are made for. */
    private sized = 0;
    /** The layer that is being summed: its numbers, and for each property the sum of the weights, the number of clips and, for a stepped one, the heaviest weight. */
    private layer = new Float64Array(0);
    private layerWeight = new Float64Array(0);
    private layerCount = new Int32Array(0);
    private layerHeaviest = new Float64Array(0);
    private layerTouched = new Int32Array(0);
    private layerTouchedCount = 0;
    /** The output that is being put together, and the properties it has a value for. */
    private output = new Float64Array(0);
    private outputSet = new Uint8Array(0);
    private outputTouched = new Int32Array(0);
    private outputTouchedCount = 0;

    constructor(name: string) {
        this.name = name;
    }

    get propertyCount(): number {
        return this.offsets.length;
    }

    /**
     * The property registered under `key`, registering it when it is new: `initial` holds its
     * default, as many numbers as it has, and `write` puts its numbers where they belong. A
     * rotation has four numbers and a stepped property one.
     */
    property(key: string, blend: number, initial: ArrayLike<number>, write: MvPropertyWriter): number {
        const found = this.keys.get(key);
        if (found !== undefined) return found;
        const width = initial.length;
        if ((blend === MV_BLEND_ROTATION && width !== 4) || (blend === MV_BLEND_STEP && width !== 1) || width < 1) {
            throw new Error(`mv_animator:${this.name}: property ${key} of blend ${blend} has ${width} numbers`);
        }
        const index = this.offsets.length;
        this.keys.set(key, index);
        this.offsets.push(this.initial.length);
        this.widths.push(width);
        this.blends.push(blend);
        this.writers.push(write);
        for (let k = 0; k < width; k++) this.initial.push(initial[k]);
        return index;
    }

    private resize(): void {
        const count = this.offsets.length;
        this.defaults = Float64Array.from(this.initial);
        this.values = Float64Array.from(this.initial);
        this.layer = new Float64Array(this.initial.length);
        this.output = new Float64Array(this.initial.length);
        this.layerWeight = new Float64Array(count);
        this.layerCount = new Int32Array(count);
        this.layerHeaviest = new Float64Array(count);
        this.layerTouched = new Int32Array(count);
        this.outputSet = new Uint8Array(count);
        this.outputTouched = new Int32Array(count);
        this.layerTouchedCount = 0;
        this.outputTouchedCount = 0;
        this.sized = count;
    }

    /** Starts a frame: every property is at its default. */
    begin(): void {
        if (this.sized !== this.offsets.length) this.resize();
        else this.values.set(this.defaults);
    }

    /** Adds what `clip` holds at the time it was sampled at to the layer that is being summed, by `weight`. */
    add(clip: MvBoundClip, weight: number): void {
        const { layer, layerWeight, layerCount, layerHeaviest, layerTouched, offsets, widths, blends } = this;
        const floats = clip.sampler.floats, ints = clip.sampler.ints;
        const origin = clip.origin;
        for (let i = 0; i < clip.count; i++) {
            const property = clip.properties[i];
            const curve = clip.curves[i];
            const offset = offsets[property];
            const first = layerCount[property] === 0;
            if (first) {
                layerTouched[this.layerTouchedCount++] = property;
                layerWeight[property] = 0;
            }
            switch (blends[property]) {
                case MV_BLEND_STEP:
                    if (first || weight > layerHeaviest[property]) {
                        layer[offset] = clip.reads[i] === READ_INTEGER ? ints[curve] : floats[curve];
                        layerHeaviest[property] = weight;
                    }
                    break;
                case MV_BLEND_ROTATION: {
                    if (clip.reads[i] === READ_EULER) eulerToQuaternion(floats[curve], floats[curve + 1], floats[curve + 2], clip.orders[i], quaternion);
                    else for (let k = 0; k < 4; k++) quaternion[k] = floats[curve + k];
                    let x = quaternion[0], y = quaternion[1], z = quaternion[2], w = quaternion[3];
                    if (origin && clip.relative[i] === RELATIVE_ROTATION) {
                        // The inverse of the rotation at the start, times the rotation.
                        const ax = origin[3], ay = origin[4], az = origin[5], aw = origin[6];
                        const bx = x, by = y, bz = z, bw = w;
                        x = aw * bx + ax * bw + ay * bz - az * by;
                        y = aw * by - ax * bz + ay * bw + az * bx;
                        z = aw * bz + ax * by - ay * bx + az * bw;
                        w = aw * bw - ax * bx - ay * by - az * bz;
                    }
                    if (first) {
                        layer[offset] = weight * x;
                        layer[offset + 1] = weight * y;
                        layer[offset + 2] = weight * z;
                        layer[offset + 3] = weight * w;
                    } else {
                        const side = layer[offset] * x + layer[offset + 1] * y + layer[offset + 2] * z + layer[offset + 3] * w < 0 ? -weight : weight;
                        layer[offset] += side * x;
                        layer[offset + 1] += side * y;
                        layer[offset + 2] += side * z;
                        layer[offset + 3] += side * w;
                    }
                    break;
                }
                default: {
                    const width = widths[property];
                    if (origin && clip.relative[i] === RELATIVE_POSITION) {
                        // The way from the position at the start, turned by the inverse of the rotation there.
                        const px = floats[curve] - origin[0], py = floats[curve + 1] - origin[1], pz = floats[curve + 2] - origin[2];
                        const qx = origin[3], qy = origin[4], qz = origin[5], qw = origin[6];
                        const tx = 2 * (qy * pz - qz * py), ty = 2 * (qz * px - qx * pz), tz = 2 * (qx * py - qy * px);
                        quaternion[0] = px + qw * tx + (qy * tz - qz * ty);
                        quaternion[1] = py + qw * ty + (qz * tx - qx * tz);
                        quaternion[2] = pz + qw * tz + (qx * ty - qy * tx);
                        for (let k = 0; k < 3; k++) layer[offset + k] = (first ? 0 : layer[offset + k]) + weight * quaternion[k];
                    } else if (clip.reads[i] === READ_INTEGER) {
                        // An integer the property blends all the same: it is a number like any other.
                        layer[offset] = (first ? 0 : layer[offset]) + weight * ints[curve];
                    } else if (first) {
                        for (let k = 0; k < width; k++) layer[offset + k] = weight * floats[curve + k];
                    } else {
                        for (let k = 0; k < width; k++) layer[offset + k] += weight * floats[curve + k];
                    }
                }
            }
            layerWeight[property] += weight;
            layerCount[property]++;
        }
    }

    /** Ends the layer that was summed, and lays it over the layers of the output before it by `weight`. */
    closeLayer(weight: number): void {
        const { layer, layerWeight, layerCount, layerTouched, output, outputSet, outputTouched, defaults, offsets, widths, blends } = this;
        for (let n = 0; n < this.layerTouchedCount; n++) {
            const property = layerTouched[n];
            const offset = offsets[property], blend = blends[property];
            const sum = layerWeight[property];
            const count = layerCount[property];
            layerCount[property] = 0;
            const below = outputSet[property] === 1 ? output : defaults;
            if (outputSet[property] === 0) {
                outputSet[property] = 1;
                outputTouched[this.outputTouchedCount++] = property;
            }
            if (blend === MV_BLEND_STEP) {
                output[offset] = weight >= 0.5 ? layer[offset] : below[offset];
            } else if (blend === MV_BLEND_ROTATION) {
                if (sum < 1) {
                    const rest = defaults[offset] * layer[offset] + defaults[offset + 1] * layer[offset + 1] + defaults[offset + 2] * layer[offset + 2]
                        + defaults[offset + 3] * layer[offset + 3] < 0 ? sum - 1 : 1 - sum;
                    for (let k = 0; k < 4; k++) layer[offset + k] += rest * defaults[offset + k];
                }
                if (count > 1 || sum !== 1) normalize4(layer, offset);
                if (weight >= 1) {
                    for (let k = 0; k < 4; k++) output[offset + k] = layer[offset + k];
                } else {
                    const side = below[offset] * layer[offset] + below[offset + 1] * layer[offset + 1] + below[offset + 2] * layer[offset + 2]
                        + below[offset + 3] * layer[offset + 3] < 0 ? -weight : weight;
                    for (let k = 0; k < 4; k++) output[offset + k] = (1 - weight) * below[offset + k] + side * layer[offset + k];
                    normalize4(output, offset);
                }
            } else {
                const width = widths[property];
                if (sum < 1) for (let k = 0; k < width; k++) layer[offset + k] += (1 - sum) * defaults[offset + k];
                if (weight >= 1) {
                    for (let k = 0; k < width; k++) output[offset + k] = layer[offset + k];
                } else {
                    for (let k = 0; k < width; k++) output[offset + k] = below[offset + k] + (layer[offset + k] - below[offset + k]) * weight;
                }
            }
        }
        this.layerTouchedCount = 0;
    }

    /** Ends the output that was put together, and lays it over what the outputs before left by `weight`. */
    closeOutput(weight: number): void {
        const { output, outputSet, outputTouched, values, offsets, widths, blends } = this;
        for (let n = 0; n < this.outputTouchedCount; n++) {
            const property = outputTouched[n];
            const offset = offsets[property], blend = blends[property];
            outputSet[property] = 0;
            if (blend === MV_BLEND_STEP) {
                if (weight >= 0.5) values[offset] = output[offset];
            } else if (weight >= 1) {
                const width = widths[property];
                for (let k = 0; k < width; k++) values[offset + k] = output[offset + k];
            } else if (blend === MV_BLEND_ROTATION) {
                const side = values[offset] * output[offset] + values[offset + 1] * output[offset + 1] + values[offset + 2] * output[offset + 2]
                    + values[offset + 3] * output[offset + 3] < 0 ? -weight : weight;
                for (let k = 0; k < 4; k++) values[offset + k] = (1 - weight) * values[offset + k] + side * output[offset + k];
                normalize4(values, offset);
            } else {
                const width = widths[property];
                for (let k = 0; k < width; k++) values[offset + k] += (output[offset + k] - values[offset + k]) * weight;
            }
        }
        this.outputTouchedCount = 0;
    }

    /** Writes every property where it belongs. */
    write(): void {
        const { values, offsets, writers } = this;
        for (let property = 0; property < writers.length; property++) writers[property](values, offsets[property]);
    }
}

/** One output of a timeline bound to the object it animates. */
export class MvBoundOutput {
    readonly state: MvOutputState;
    readonly animator: MvAnimator;
    /** For each layer of the output, the bound clip of each input of its mixer; null for a clip that drives nothing. */
    readonly clips: ReadonlyArray<ReadonlyArray<MvBoundClip | null>>;

    constructor(state: MvOutputState, animator: MvAnimator, clips: ReadonlyArray<ReadonlyArray<MvBoundClip | null>>) {
        this.state = state;
        this.animator = animator;
        this.clips = clips;
    }

    /** Applies the output as the director last evaluated it. The animator's frame must have begun. */
    apply(): void {
        const { state, animator } = this;
        if (!(state.weight > 0)) return;
        for (let l = 0; l < state.layers.length; l++) {
            const layerWeight = state.layerWeights[l];
            if (!(layerWeight > 0)) continue;
            const mixer = state.layers[l];
            const clips = this.clips[l];
            for (let n = 0; n < mixer.activeCount; n++) {
                const input = mixer.active[n];
                const weight = mixer.weights[input];
                const clip = clips[input];
                if (!clip || !(weight > 0)) continue;
                clip.sample(mixer.times[input]);
                animator.add(clip, weight);
            }
            animator.closeLayer(layerWeight);
        }
        animator.closeOutput(state.weight);
    }
}
