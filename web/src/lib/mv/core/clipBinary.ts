/**
 * Clip binaries (sekai-exporter `docs/spec/clip-binaries.md`): the curve data of one Unity
 * `AnimationClip` as the engine stores it, after a JSON header with its bindings. `MvClip` is one
 * parsed binary; it can be shared. `MvClipSampler` evaluates every curve of a clip at a time and
 * keeps the position it read up to, so each use of a clip on a timeline has its own.
 *
 * Values are computed as the specification states, in 32-bit arithmetic in the order written, and
 * a curve of integers is never read as a float: its word is copied.
 */
import type { MvClipHeader } from "@/types/mv";
import { MV_CLIP_BINARY_VERSION, MvFormatError } from "./config.ts";

/** The bytes `SKCL`, read as a little-endian integer. */
const MAGIC = 0x4c434b53;
const FILE_HEADER_BYTES = 16;
const CLASS_TRANSFORM = 4;
/** The words of a streamed key: the curve it belongs to and four coefficients. */
const KEY_WORDS = 5;

/** What a curve holds (`value_type`): a float, an integer, or a position in the clip's `objects`. */
export const MV_VALUE_FLOAT = 0;
export const MV_VALUE_INTEGER = 1;
export const MV_VALUE_OBJECT = 2;

/** The property a `Transform` binding drives (`attribute`), and the number of curves of each. */
export const MV_TRANSFORM_POSITION = 1;
export const MV_TRANSFORM_ROTATION = 2;
export const MV_TRANSFORM_SCALE = 3;
export const MV_TRANSFORM_EULER = 4;
const TRANSFORM_CURVES = [0, 3, 4, 3, 3];
/** The most curves one binding takes. */
const MOST_CURVES = Math.max(...TRANSFORM_CURVES);

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** One binding of a clip: what a run of its curves drives. */
export interface MvClipBinding {
    /** The CRC-32 of the path of the target below the animated object; 0 for the animated object itself. */
    readonly path: number;
    /** For a `Transform`, the number of the property; otherwise the CRC-32 of the property's name. */
    readonly attribute: number;
    /** The class of the component the curves drive: 4 `Transform`, 114 `MonoBehaviour`, 137 `SkinnedMeshRenderer`, … */
    readonly classId: number;
    /** For Euler angles, the order of the rotations; 20 for a blend shape. */
    readonly customType: number;
    /** For a binding to a script component, the script as `<assembly>/<namespace>.<class>`. */
    readonly script: string | null;
    /** `MV_VALUE_FLOAT`, `MV_VALUE_INTEGER` or `MV_VALUE_OBJECT`. */
    readonly valueType: number;
    /** The number of the binding's first curve. */
    readonly curve: number;
    /** How many consecutive curves it takes: the components of a `Transform` property, otherwise 1. */
    readonly width: number;
}

function fail(name: string, detail: string): never {
    throw new MvFormatError("clip", name ? `${name}: ${detail}` : detail);
}

function count(value: unknown, name: string, what: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) fail(name, `${what} is not a count`);
    return value as number;
}

function finite(value: unknown, name: string, what: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) fail(name, `${what} is not a finite number`);
    return value as number;
}

function column(value: unknown, length: number, name: string, what: string): number[] {
    if (!Array.isArray(value) || value.length !== length || value.some(entry => typeof entry !== "number" || !Number.isInteger(entry))) {
        fail(name, `bindings.${what} is not a column of ${length} integers`);
    }
    return value as number[];
}

/** One parsed clip binary. */
export class MvClip {
    readonly header: MvClipHeader;
    readonly name: string;
    /** The clip times of its first and last moment, in seconds. */
    readonly startTime: number;
    readonly stopTime: number;
    readonly bindings: readonly MvClipBinding[];
    /** The number of curves: the streamed ones that are not discrete, the discrete ones, the dense ones, the constants. */
    readonly curveCount: number;
    /** The value type of each curve. */
    readonly valueTypes: Uint8Array;
    /** The number of streamed curves that are not discrete; they are curves 0 and up. */
    readonly continuousCurves: number;
    /** The number of streamed curves, discrete ones included. The dense curves follow them. */
    readonly streamedCurves: number;
    readonly denseCurves: number;
    readonly denseFrames: number;
    /** The words of the streamed clip, and the same memory read as floats. */
    readonly streamedWords: Uint32Array;
    readonly streamedFloats: Float32Array;
    /** The samples of the dense clip, frame after frame. */
    readonly dense: Float32Array;
    /** The words of the constant clip. */
    readonly constants: Uint32Array;
    /** For each streamed curve, where the coefficients of its first key start in the streamed words; -1 for a curve without keys. */
    readonly firstKey: Int32Array;
    /** For each streamed curve, the time of the frame of its first key. */
    readonly firstKeyTime: Float32Array;
    /** Where the frames of the streamed clip end: before a last frame at +Infinity, if there is one. */
    readonly streamedEnd: number;

    private constructor(fields: {
        header: MvClipHeader; bindings: MvClipBinding[]; valueTypes: Uint8Array; words: Uint32Array;
        firstKey: Int32Array; firstKeyTime: Float32Array; streamedEnd: number;
    }) {
        const { header, words } = fields;
        this.header = header;
        this.name = header.name;
        this.startTime = Math.fround(header.start_time);
        this.stopTime = Math.fround(header.stop_time);
        this.bindings = fields.bindings;
        this.valueTypes = fields.valueTypes;
        this.curveCount = fields.valueTypes.length;
        this.continuousCurves = header.streamed.curves;
        this.streamedCurves = header.streamed.curves + header.streamed.discrete_curves;
        this.denseCurves = header.dense.curves;
        this.denseFrames = header.dense.frames;
        const streamed = header.streamed.words, dense = header.dense.words;
        this.streamedWords = words.subarray(0, streamed);
        this.streamedFloats = new Float32Array(words.buffer, words.byteOffset, streamed);
        this.dense = new Float32Array(words.buffer, words.byteOffset + streamed * 4, dense);
        this.constants = words.subarray(streamed + dense);
        this.firstKey = fields.firstKey;
        this.firstKeyTime = fields.firstKeyTime;
        this.streamedEnd = fields.streamedEnd;
    }

    /** The length of the clip in seconds; 0 for a clip of one moment. */
    get length(): number {
        return Math.max(this.stopTime - this.startTime, 0);
    }

    /** Whether the clip itself says it starts again at its end. */
    get loop(): boolean {
        return this.header.loop;
    }

    /** Whether the clip drives the transform of the animated object itself. */
    get rootTransform(): boolean {
        return this.header.root_transform;
    }

    /**
     * The clip time of a playback position, in seconds from the clip's first moment: a clip that
     * loops starts again at its end, and one that does not holds its first and last moment.
     */
    timeAt(position: number, loop: boolean): number {
        const length = this.length;
        if (!(length > 0) || !(position === position)) return this.startTime;
        if (loop) return this.startTime + (position - Math.floor(position / length) * length);
        return this.startTime + Math.min(Math.max(position, 0), length);
    }

    /** A sampler of this clip, at no time yet. */
    sampler(): MvClipSampler {
        return new MvClipSampler(this);
    }

    /**
     * Reads a clip binary. The words are used in place when the machine is little-endian and they
     * start at a multiple of four bytes, so `data` must not change afterwards.
     */
    static parse(data: ArrayBuffer | Uint8Array): MvClip {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        if (bytes.byteLength < FILE_HEADER_BYTES) fail("", "shorter than its file header");
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (view.getUint32(0, true) !== MAGIC) fail("", "not a clip binary");
        const version = view.getUint32(4, true);
        if (version !== MV_CLIP_BINARY_VERSION) fail("", `version ${version}`);
        const headerBytes = view.getUint32(8, true);
        const wordCount = view.getUint32(12, true);
        if (headerBytes % 4 !== 0 || FILE_HEADER_BYTES + headerBytes + wordCount * 4 !== bytes.byteLength) {
            fail("", "its length differs from the one its file header gives");
        }
        let header: MvClipHeader;
        try {
            header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(FILE_HEADER_BYTES, FILE_HEADER_BYTES + headerBytes)));
        } catch {
            return fail("", "its header is not JSON");
        }
        if (typeof header !== "object" || header === null || typeof header.name !== "string") fail("", "its header has no name");
        const name = header.name;

        finite(header.sample_rate, name, "sample_rate");
        finite(header.start_time, name, "start_time");
        finite(header.stop_time, name, "stop_time");
        if (typeof header.loop !== "boolean" || typeof header.root_transform !== "boolean") fail(name, "loop or root_transform is not a boolean");
        if (!header.streamed || !header.dense || !header.constant || !header.bindings) fail(name, "its header lacks a section");
        const streamedWords = count(header.streamed.words, name, "streamed.words");
        const continuous = count(header.streamed.curves, name, "streamed.curves");
        const discrete = count(header.streamed.discrete_curves, name, "streamed.discrete_curves");
        const denseWords = count(header.dense.words, name, "dense.words");
        const denseCurves = count(header.dense.curves, name, "dense.curves");
        const denseFrames = count(header.dense.frames, name, "dense.frames");
        finite(header.dense.sample_rate, name, "dense.sample_rate");
        finite(header.dense.begin_time, name, "dense.begin_time");
        const constantWords = count(header.constant.words, name, "constant.words");
        const constantCurves = count(header.constant.curves, name, "constant.curves");
        if (streamedWords + denseWords + constantWords !== wordCount) fail(name, "the sections do not hold the words of the file");
        if (denseWords !== denseFrames * denseCurves) fail(name, "the dense clip does not hold frames times curves samples");
        if (constantWords !== constantCurves) fail(name, "the constant clip does not hold one word per curve");
        if (!Array.isArray(header.scripts) || header.scripts.some(script => typeof script !== "string")) fail(name, "scripts is not a list of names");
        if (!Array.isArray(header.objects) || !Array.isArray(header.events)) fail(name, "objects or events is not a list");

        // The bindings, and the value type of each curve they take.
        const columns = header.bindings;
        const bindingCount = Array.isArray(columns.path) ? columns.path.length : fail(name, "bindings.path is not a column");
        const paths = column(columns.path, bindingCount, name, "path");
        const attributes = column(columns.attribute, bindingCount, name, "attribute");
        const classIds = column(columns.class_id, bindingCount, name, "class_id");
        const customTypes = column(columns.custom_type, bindingCount, name, "custom_type");
        const scripts = column(columns.script, bindingCount, name, "script");
        const types = column(columns.value_type, bindingCount, name, "value_type");
        const streamedCurves = continuous + discrete;
        const curveCount = streamedCurves + denseCurves + constantCurves;
        // The bindings take the curves, none more than a transform's: a count beyond what they can take is not allocated for.
        if (curveCount > bindingCount * MOST_CURVES) fail(name, `${curveCount} curves for ${bindingCount} bindings`);
        const valueTypes = new Uint8Array(curveCount);
        const bindings: MvClipBinding[] = [];
        let curve = 0;
        for (let i = 0; i < bindingCount; i++) {
            const type = types[i];
            if (type !== MV_VALUE_FLOAT && type !== MV_VALUE_INTEGER && type !== MV_VALUE_OBJECT) fail(name, `binding ${i} has value type ${type}`);
            let width = 1;
            if (classIds[i] === CLASS_TRANSFORM) {
                width = TRANSFORM_CURVES[attributes[i]] ?? 0;
                if (width === 0) fail(name, `binding ${i} drives transform property ${attributes[i]}`);
                if (type !== MV_VALUE_FLOAT) fail(name, `binding ${i} drives a transform with values that are not floats`);
            }
            if (scripts[i] < -1 || scripts[i] >= header.scripts.length) fail(name, `binding ${i} names a script that is not listed`);
            if (curve + width > curveCount) fail(name, "the bindings take more curves than the clip has");
            valueTypes.fill(type, curve, curve + width);
            bindings.push({
                path: paths[i] >>> 0,
                attribute: attributes[i] >>> 0,
                classId: classIds[i],
                customType: customTypes[i],
                script: scripts[i] < 0 ? null : header.scripts[scripts[i]],
                valueType: type,
                curve,
                width,
            });
            curve += width;
        }
        if (curve !== curveCount) fail(name, `${curveCount} curves for bindings that take ${curve}`);
        // Integers and object references are stepped: only a discrete streamed curve or a constant holds them, and a discrete curve holds nothing else.
        for (let i = 0; i < curveCount; i++) {
            const isDiscrete = i >= continuous && i < streamedCurves;
            const isConstant = i >= streamedCurves + denseCurves;
            if (valueTypes[i] === MV_VALUE_FLOAT ? isDiscrete : !(isDiscrete || isConstant)) {
                fail(name, `curve ${i} of value type ${valueTypes[i]} is in the wrong clip`);
            }
        }

        // The words: in place when they can be read where they are.
        const start = bytes.byteOffset + FILE_HEADER_BYTES + headerBytes;
        let words: Uint32Array;
        if (LITTLE_ENDIAN && start % 4 === 0) {
            words = new Uint32Array(bytes.buffer, start, wordCount);
        } else {
            words = new Uint32Array(wordCount);
            for (let i = 0; i < wordCount; i++) words[i] = view.getUint32(FILE_HEADER_BYTES + headerBytes + i * 4, true);
        }

        // The frames of the streamed clip: a time, a key count and the keys. The last may be an empty frame at +Infinity.
        const floats = new Float32Array(words.buffer, words.byteOffset, streamedWords);
        const firstKey = new Int32Array(streamedCurves).fill(-1);
        const firstKeyTime = new Float32Array(streamedCurves);
        let streamedEnd = streamedWords;
        let previous = -Infinity;
        for (let at = 0; at < streamedWords;) {
            if (at + 2 > streamedWords) fail(name, "a streamed frame is cut short");
            const time = floats[at];
            const keys = words[at + 1];
            const end = at + 2 + keys * KEY_WORDS;
            if (end > streamedWords) fail(name, "a streamed frame is cut short");
            if (time === Infinity && keys === 0 && end === streamedWords) {
                streamedEnd = at;
                break;
            }
            if (!Number.isFinite(time) || !(time > previous)) fail(name, "the times of the streamed frames do not increase");
            previous = time;
            for (let key = at + 2; key < end; key += KEY_WORDS) {
                const index = words[key];
                if (index >= streamedCurves) fail(name, "a streamed key names a curve that does not exist");
                if (firstKey[index] < 0) {
                    firstKey[index] = key + 1;
                    firstKeyTime[index] = time;
                }
            }
            at = end;
        }
        return new MvClip({ header, bindings, valueTypes, words, firstKey, firstKeyTime, streamedEnd });
    }
}

/**
 * Evaluates the curves of a clip at one time after another. Moving forward reads only the frames
 * between the two times; moving back starts again from the first frame.
 */
export class MvClipSampler {
    readonly clip: MvClip;
    /** The value of each curve at the sampled time. Read `floats` or `ints` as the curve's value type says; both show the same memory. */
    readonly floats: Float32Array;
    readonly ints: Int32Array;
    private readonly words: Uint32Array;
    /** For each streamed curve, where the coefficients of the key in effect start, and the time of its frame. */
    private readonly key: Int32Array;
    private readonly keyTime: Float32Array;
    /** Where the first frame after the sampled time starts. */
    private cursor = 0;
    private time = -Infinity;
    private readonly denseRate: number;
    private readonly denseBegin: number;

    constructor(clip: MvClip) {
        this.clip = clip;
        const buffer = new ArrayBuffer(clip.curveCount * 4);
        this.floats = new Float32Array(buffer);
        this.ints = new Int32Array(buffer);
        this.words = new Uint32Array(buffer);
        this.key = new Int32Array(clip.streamedCurves);
        this.keyTime = new Float32Array(clip.streamedCurves);
        this.denseRate = Math.fround(clip.header.dense.sample_rate);
        this.denseBegin = Math.fround(clip.header.dense.begin_time);
        // The constants never change.
        this.words.set(clip.constants, clip.streamedCurves + clip.denseCurves);
        this.rewind();
        this.sample(clip.startTime);
    }

    private rewind(): void {
        // Before a curve's first key its first key is in effect, as in the specification's rule for a time before every segment.
        this.key.set(this.clip.firstKey);
        this.keyTime.set(this.clip.firstKeyTime);
        this.cursor = 0;
        this.time = -Infinity;
    }

    /** Evaluates every curve at clip time `time` (seconds; a finite number) into `floats` and `ints`. */
    sample(time: number): void {
        const t = Math.fround(time);
        if (!Number.isFinite(t)) throw new RangeError(`mv_clip_time:${this.clip.name}:${time}`);
        if (t === this.time) return;
        if (t < this.time) this.rewind();
        this.time = t;

        const clip = this.clip;
        const words = clip.streamedWords, floats = clip.streamedFloats, end = clip.streamedEnd;
        const key = this.key, keyTime = this.keyTime;
        let cursor = this.cursor;
        while (cursor < end && floats[cursor] <= t) {
            const frameTime = floats[cursor];
            const frameEnd = cursor + 2 + words[cursor + 1] * KEY_WORDS;
            for (let at = cursor + 2; at < frameEnd; at += KEY_WORDS) {
                const curve = words[at];
                key[curve] = at + 1;
                keyTime[curve] = frameTime;
            }
            cursor = frameEnd;
        }
        this.cursor = cursor;

        const out = this.floats, outWords = this.words;
        const fround = Math.fround;
        const continuous = clip.continuousCurves, streamed = clip.streamedCurves;
        for (let curve = 0; curve < continuous; curve++) {
            const at = key[curve];
            if (at < 0) {
                out[curve] = 0;
                continue;
            }
            const delta = fround(t - keyTime[curve]);
            out[curve] = fround(fround(fround(fround(fround(floats[at] * delta) + floats[at + 1]) * delta) + floats[at + 2]) * delta) + floats[at + 3];
        }
        // A discrete curve is not interpolated: its value is the last word of the key, whatever it is as a float.
        for (let curve = continuous; curve < streamed; curve++) {
            const at = key[curve];
            outWords[curve] = at < 0 ? 0 : words[at + 3];
        }

        const denseCurves = clip.denseCurves;
        if (denseCurves > 0) {
            const last = clip.denseFrames - 1;
            if (last < 0) {
                out.fill(0, streamed, streamed + denseCurves);
            } else {
                const dense = clip.dense;
                let position = fround(fround(t - this.denseBegin) * this.denseRate);
                if (!(position > 0)) position = 0;
                const lower = Math.min(Math.floor(position), last);
                const upper = Math.min(lower + 1, last);
                const fraction = Math.min(Math.max(fround(position - fround(lower)), 0), 1);
                const from = lower * denseCurves, to = upper * denseCurves;
                for (let i = 0; i < denseCurves; i++) {
                    const value = dense[from + i];
                    out[streamed + i] = value + fround(fround(dense[to + i] - value) * fraction);
                }
            }
        }
    }
}
