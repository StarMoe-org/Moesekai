/**
 * Evaluating a timeline at a time, as Unity's Timeline does for each frame: which clips of each
 * output play, with what weight, and at what time of their own.
 *
 * A clip plays between its start and its end, and where it is extended before and after them.
 * Its weight follows its blend curves. For an animation track the weights of each layer are
 * brought to a sum of 1 when they are less, the layer takes the sum as its own weight, and the
 * same is done with the layers to give the weight of the output; what the output's weight leaves
 * to 1 is the animated object's default value. The weights of any other track are left as they
 * are, for the track's own mixer to read.
 *
 * Nothing here touches a scene: binding the results to objects is the player's.
 */
import { evaluateCurve } from "./curve.ts";
import {
    MV_CAPS_BLENDING, MV_CAPS_EXTRAPOLATION, MV_EXTRAPOLATION_HOLD, MV_EXTRAPOLATION_LOOP, MV_EXTRAPOLATION_NONE,
    MV_EXTRAPOLATION_PING_PONG, timelineTick,
} from "./timeline.ts";
import type { MvOutput, MvTimeline, MvTimelineClip, MvTrack } from "./timeline.ts";

const HALF_TICK = 5e-13;
/** The smallest positive 32-bit float: Unity's `Mathf.Epsilon`. */
const FLOAT_EPSILON = 1.401298464324817e-45;
const fround = Math.fround;

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/** Whether `time` is before the clip, where the clip is extended to. */
export function isPreExtrapolated(clip: MvTimelineClip, time: number): boolean {
    if (!(clip.caps & MV_CAPS_EXTRAPOLATION) || clip.preExtrapolationMode === MV_EXTRAPOLATION_NONE) return false;
    return clip.start > time && clip.start - clip.preExtrapolationTime <= time;
}

/** Whether `time` is after the clip, where the clip is extended to. */
export function isPostExtrapolated(clip: MvTimelineClip, time: number): boolean {
    if (!(clip.caps & MV_CAPS_EXTRAPOLATION) || clip.postExtrapolationMode === MV_EXTRAPOLATION_NONE) return false;
    return clip.end < time && time - clip.end < clip.postExtrapolationTime;
}

/** The time within a clip of `duration` that a time outside it stands for. */
function extrapolatedTime(time: number, mode: number, duration: number): number {
    if (duration === 0) return 0;
    switch (mode) {
        case MV_EXTRAPOLATION_LOOP:
            if (time < 0) return duration - (-time % duration);
            return time > duration ? time % duration : time;
        case MV_EXTRAPOLATION_PING_PONG: {
            const folded = time < 0 ? duration * 2 - (-time % (duration * 2)) : time % (duration * 2);
            return duration - Math.abs(folded - duration);
        }
        case MV_EXTRAPOLATION_HOLD:
            return time < 0 ? 0 : time > duration ? duration : time;
        default:
            return time;
    }
}

/** The time of the clip's asset at timeline time `time`: the clip's speed and offset applied, and outside the clip its extension. */
export function clipLocalTime(clip: MvTimelineClip, time: number): number {
    if (time < 0) return time;
    let local = time - clip.start;
    if (isPreExtrapolated(clip, time)) local = extrapolatedTime(local, clip.preExtrapolationMode, clip.duration);
    else if (isPostExtrapolated(clip, time)) local = extrapolatedTime(local, clip.postExtrapolationMode, clip.duration);
    return local * clip.timeScale + clip.clipIn;
}

function mixIn(clip: MvTimelineClip, time: number): number {
    if (!(clip.caps & MV_CAPS_BLENDING) || !(clip.mixInDuration > 0)) return 1;
    return clamp01(fround(evaluateCurve(clip.mixInCurve, fround(fround(time - clip.start) / fround(clip.mixInDuration)))));
}

function mixOut(clip: MvTimelineClip, time: number): number {
    if (!(clip.caps & MV_CAPS_BLENDING) || !(clip.mixOutDuration > 0)) return 1;
    return clamp01(fround(evaluateCurve(clip.mixOutCurve, fround(fround(time - clip.mixOutTime) / fround(clip.mixOutDuration)))));
}

/** The weight of a clip that plays at `time`: its blend in times its blend out; where it is extended, the weight of the end it is extended from. */
export function clipWeight(clip: MvTimelineClip, time: number): number {
    if (isPreExtrapolated(clip, time)) return mixIn(clip, fround(clip.start));
    if (isPostExtrapolated(clip, time)) return mixOut(clip, fround(clip.end));
    return fround(mixIn(clip, time) * mixOut(clip, time));
}

/** Whether the clip plays at `time`. */
export function clipPlays(clip: MvTimelineClip, time: number): boolean {
    const tick = timelineTick(time);
    return clip.playable && clip.intervalStart <= tick && tick < clip.intervalEnd;
}

/** One mixer: the clips that play into it, and their state at the evaluated time. */
export class MvMixer {
    readonly track: MvTrack;
    /** The inputs of the mixer, in order. */
    readonly clips: readonly MvTimelineClip[];
    /** The weight of each input; 0 for a clip that does not play. */
    readonly weights: Float32Array;
    /** The time of each input's asset. Kept from when it last played for one that does not. */
    readonly times: Float64Array;
    /** The inputs that play, in input order: the first `activeCount` entries. */
    readonly active: Int32Array;
    activeCount = 0;
    /** The sum of the weights as the clips give them. */
    total = 0;

    constructor(track: MvTrack, clips: readonly MvTimelineClip[]) {
        this.track = track;
        this.clips = clips;
        this.weights = new Float32Array(clips.length);
        this.times = Float64Array.from(clips, clip => clip.clipIn);
        this.active = new Int32Array(clips.length);
    }

    evaluate(time: number, tick: number): void {
        const { clips, weights, times, active } = this;
        let count = 0, total = 0;
        for (let i = 0; i < clips.length; i++) {
            const clip = clips[i];
            if (!clip.playable || clip.intervalStart > tick || tick >= clip.intervalEnd) {
                weights[i] = 0;
                continue;
            }
            const weight = clipWeight(clip, time);
            weights[i] = weight;
            total = fround(total + weight);
            const local = clipLocalTime(clip, time);
            if (local >= -HALF_TICK) times[i] = local;
            active[count++] = i;
        }
        this.activeCount = count;
        this.total = total;
    }

    /** Brings the weights to a sum of 1 when they are less, and returns the sum, at most 1. */
    normalize(): number {
        const total = this.total;
        if (total > FLOAT_EPSILON && total < 1) {
            const { weights, active } = this;
            for (let n = 0; n < this.activeCount; n++) weights[active[n]] = weights[active[n]] / total;
        }
        return clamp01(total);
    }
}

/** The state of one output of a timeline at the evaluated time. */
export class MvOutputState {
    readonly output: MvOutput;
    readonly track: MvTrack;
    /** The name the output is bound by: the name of its track. */
    readonly name: string;
    readonly animation: boolean;
    /** One mixer per layer; a track that is not an animation track has one. */
    readonly layers: readonly MvMixer[];
    /** For an animation track, the weight of each layer. */
    readonly layerWeights: Float32Array;
    /** For an animation track, how much of the result is the animation; the rest is the default value. 1 for any other track. */
    weight = 1;

    constructor(output: MvOutput) {
        this.output = output;
        this.track = output.track;
        this.name = output.track.name;
        this.animation = output.animation;
        this.layers = output.layers.map(layer => new MvMixer(layer.track, layer.clips));
        this.layerWeights = new Float32Array(this.layers.length).fill(output.animation ? 0 : 1);
    }

    evaluate(time: number, tick: number): void {
        const { layers, layerWeights } = this;
        if (!this.animation) {
            for (const mixer of layers) mixer.evaluate(time, tick);
            return;
        }
        let total = 0;
        for (let i = 0; i < layers.length; i++) {
            layers[i].evaluate(time, tick);
            layerWeights[i] = layers[i].normalize();
            total = fround(total + layerWeights[i]);
        }
        if (total > FLOAT_EPSILON && total < 1) {
            for (let i = 0; i < layers.length; i++) layerWeights[i] = layerWeights[i] / total;
        }
        this.weight = clamp01(total);
    }

    /** Whether a clip of the output plays with a weight above 0: what Unity's activation track turns its object on by. */
    get playing(): boolean {
        return this.layers.some(mixer => mixer.total > 0);
    }
}

/** Unity's `ActivationTrack.PostPlaybackState`; any other value leaves the object as the end of the timeline left it. */
const AFTER_ACTIVE = 0, AFTER_INACTIVE = 1, AFTER_REVERT = 2;

/**
 * Whether the object of an activation track is there. While its timeline plays, it is while a
 * clip of the track plays. A timeline that has played to its end stops, and the track then
 * leaves its object as its `m_PostPlaybackState` says: there, gone, as it was before the timeline
 * (`initial`), or as the end left it.
 */
export function activationOf(state: MvOutputState, ended: boolean, initial: boolean): boolean {
    if (ended) {
        const after = state.track.fields.m_PostPlaybackState;
        if (after === AFTER_ACTIVE) return true;
        if (after === AFTER_INACTIVE) return false;
        if (after === AFTER_REVERT) return initial;
    }
    return state.playing;
}

/** Evaluates one timeline. */
export class MvDirector {
    readonly timeline: MvTimeline;
    readonly outputs: readonly MvOutputState[];
    /** The time last evaluated, within the timeline; NaN before the first. */
    time = NaN;
    /** Whether the time last asked for was at or past the end: the timeline has played, and Unity's director has stopped. */
    ended = false;

    constructor(timeline: MvTimeline) {
        this.timeline = timeline;
        this.outputs = timeline.outputs.map(output => new MvOutputState(output));
    }

    /**
     * Evaluates every output at `time`, in seconds from the start of the video. A time past the
     * end of the timeline is evaluated at the end: the timeline has stopped there, and what it
     * drove stays as it left it.
     */
    evaluate(time: number): void {
        const duration = this.timeline.duration;
        const t = !(time > 0) ? 0 : time > duration ? duration : time;
        const tick = timelineTick(t);
        for (const output of this.outputs) output.evaluate(t, tick);
        this.time = t;
        this.ended = time >= duration;
    }

    /** The outputs bound by `name`. Tracks may share a name, and then they share what they are bound to. */
    named(name: string): MvOutputState[] {
        return this.outputs.filter(output => output.name === name);
    }
}
