/**
 * Builders of made-up documents for the music video tests: a timeline document as the exporter
 * writes one (docs/spec/music-video.md), put together track by track, and a clip binary.
 */

export const TIMELINE = "Unity.Timeline/UnityEngine.Timeline.TimelineAsset";
export const ANIMATION_TRACK = "Unity.Timeline/UnityEngine.Timeline.AnimationTrack";
export const GROUP_TRACK = "Unity.Timeline/UnityEngine.Timeline.GroupTrack";
export const ACTIVATION_TRACK = "Unity.Timeline/UnityEngine.Timeline.ActivationTrack";
export const MARKER_TRACK = "Unity.Timeline/UnityEngine.Timeline.MarkerTrack";
export const ANIMATION_ASSET = "Unity.Timeline/UnityEngine.Timeline.AnimationPlayableAsset";
export const ACTIVATION_ASSET = "Unity.Timeline/UnityEngine.Timeline.ActivationPlayableAsset";
/** Game classes: a track whose clips support nothing, and one whose clips only blend. */
export const DOF_TRACK = "Assembly-CSharp/Sekai.Core.Live.SekaiDofTrack";
export const DOF_CLIP = "Assembly-CSharp/Sekai.Core.Live.SekaiDofClip";
export const MESH_OFF_TRACK = "Assembly-CSharp/Sekai.Core.Live.CharacterMeshOffTrack";
export const MESH_OFF_CLIP = "Assembly-CSharp/Sekai.Core.Live.CharacterMeshOffClip";

const easeCurve = (from, to) => ({
    m_Curve: [
        { serializedVersion: 3, time: 0, value: from, inSlope: 0, outSlope: 0, tangentMode: 0, weightedMode: 0, inWeight: 0, outWeight: 0 },
        { serializedVersion: 3, time: 1, value: to, inSlope: 0, outSlope: 0, tangentMode: 0, weightedMode: 0, inWeight: 0, outWeight: 0 },
    ],
    m_PreInfinity: 2, m_PostInfinity: 2, m_RotationOrder: 4,
});

/** A timeline document under construction. Every method that adds an object returns a reference to it. */
export class TimelineBuilder {
    constructor() {
        this.objects = [{ file: "made-up", id: "1", class: "MonoBehaviour", class_id: 114, script: TIMELINE, name: "timeline", fields: {} }];
    }

    add(object) {
        this.objects.push({ file: "made-up", id: String(this.objects.length + 1), ...object });
        return { $ref: this.objects.length - 1 };
    }

    /** An `AnimationClip`, with its binary as member `clip/<position>`. */
    animationClip(name, { rootTransform = false, legacy = false } = {}) {
        const position = this.objects.length;
        return this.add({
            class: "AnimationClip", class_id: 74, name, member: `clip/${position}`,
            fields: { m_Name: name, m_Legacy: legacy, m_Compressed: false, m_SampleRate: 60, m_HasGenericRootTransform: rootTransform },
        });
    }

    /** A playable asset of a game class. */
    asset(script, fields = {}) {
        const name = script ? script.slice(script.lastIndexOf(".") + 1) : "missing";
        return this.add({ class: "MonoBehaviour", class_id: 114, ...(script ? { script } : {}), name, fields: { m_Name: name, ...fields } });
    }

    animationAsset(clip, { loop = 0, removeStartOffset = 1, position = [0, 0, 0], eulerAngles = [0, 0, 0] } = {}) {
        const xyz = ([x, y, z]) => ({ x, y, z });
        return this.asset(ANIMATION_ASSET, {
            m_Clip: clip, m_Position: xyz(position), m_EulerAngles: xyz(eulerAngles), m_UseTrackMatchFields: 1, m_MatchTargetFields: 63,
            m_RemoveStartOffset: removeStartOffset, m_ApplyFootIK: 1, m_Loop: loop,
        });
    }

    /** A clip of a track, as stored. `pre` and `post` are the extrapolation modes. */
    clip({
        start, duration, asset = null, clipIn = 0, timeScale = 1, easeIn = 0, easeOut = 0, blendIn = -1, blendOut = -1,
        pre = 0, post = 0, preTime = 0, postTime = 0, name = "", mixIn = easeCurve(0, 1), mixOut = easeCurve(1, 0), curves = null,
    }) {
        return {
            m_Version: 1, m_Start: start, m_ClipIn: clipIn, m_Asset: asset, m_Duration: duration, m_TimeScale: timeScale, m_ParentTrack: null,
            m_EaseInDuration: easeIn, m_EaseOutDuration: easeOut, m_BlendInDuration: blendIn, m_BlendOutDuration: blendOut,
            m_MixInCurve: mixIn, m_MixOutCurve: mixOut, m_BlendInCurveMode: 0, m_BlendOutCurveMode: 0, m_ExposedParameterNames: [],
            m_AnimationCurves: curves, m_Recordable: 0, m_PostExtrapolationMode: post, m_PreExtrapolationMode: pre,
            m_PostExtrapolationTime: postTime, m_PreExtrapolationTime: preTime, m_DisplayName: name,
        };
    }

    /** An animation clip on a track: the `AnimationClip`, its asset and the stored clip in one. */
    animation(name, options) {
        const { loop, removeStartOffset, rootTransform, position, eulerAngles, ...clip } = options;
        const asset = this.animationAsset(this.animationClip(name, { rootTransform }), { loop, removeStartOffset, position, eulerAngles });
        return this.clip({ name, asset, ...clip });
    }

    track(script, name, { clips = [], children = [], muted = false, fields = {} } = {}) {
        return this.add({
            class: "MonoBehaviour", class_id: 114, ...(script ? { script } : {}), name,
            fields: {
                m_Name: name, m_Version: 3, m_AnimClip: null, m_Locked: 0, m_Muted: muted ? 1 : 0, m_Curves: null, m_Parent: null,
                m_Children: children, m_Clips: clips, m_Markers: { m_Objects: [] }, ...fields,
            },
        });
    }

    /** Finishes the document: the tracks of the top level, and optionally a marker track. */
    document(tracks, { marker = null, durationMode = 0, fixedDuration = 0 } = {}) {
        this.objects[0].fields = {
            m_Name: "timeline", m_Version: 0, m_Tracks: tracks, m_FixedDuration: fixedDuration,
            m_EditorSettings: { m_Framerate: 60, m_ScenePreview: 1 }, m_DurationMode: durationMode, m_MarkerTrack: marker,
        };
        return { format: "music-video-timeline", version: 1, objects: this.objects };
    }
}

export { easeCurve };

const scratch = new DataView(new ArrayBuffer(4));
export const bitsOf = value => { scratch.setFloat32(0, value, true); return scratch.getUint32(0, true); };
export const floatOf = bits => { scratch.setUint32(0, bits, true); return scratch.getFloat32(0, true); };
/** A word: a number is a float, `{ bits }` is the word itself. */
export const word = value => (typeof value === "number" ? bitsOf(value) : value.bits >>> 0);

/**
 * Builds a clip binary (docs/spec/clip-binaries.md). `frames`: `[time, [curve, a, b, c, d], …]` per
 * frame; `dense.samples`: one row per frame; `constants`: one word per curve; `bindings`:
 * `[path, attribute, classId, customType, script, valueType]`.
 */
export function encodeClip({
    name = "made_up", start = 0, stop = 1, loop = false, rootTransform = false, continuous = 0, discrete = 0, frames = [],
    endFrame = true, dense = { curves: 0, sampleRate: 60, beginTime: 0, samples: [] }, constants = [], scripts = [], bindings = [],
    objects = [], events = [], version = 1, mutateHeader = header => header, extraWords = [],
} = {}) {
    const streamed = [];
    for (const [time, ...keys] of frames) {
        streamed.push(word(time), keys.length);
        for (const [curve, ...coefficients] of keys) streamed.push(curve, ...coefficients.map(word));
    }
    if (endFrame) streamed.push(word(Infinity), 0);
    const samples = dense.samples.flat().map(word);
    const words = [...streamed, ...samples, ...constants.map(word), ...extraWords];
    const header = mutateHeader({
        name, sample_rate: 60, start_time: start, stop_time: stop, loop, root_transform: rootTransform,
        streamed: { words: streamed.length, curves: continuous, discrete_curves: discrete },
        dense: { words: samples.length, curves: dense.curves, frames: dense.samples.length, sample_rate: dense.sampleRate, begin_time: dense.beginTime },
        constant: { words: constants.length, curves: constants.length },
        scripts,
        bindings: {
            path: bindings.map(b => b[0]), attribute: bindings.map(b => b[1]), class_id: bindings.map(b => b[2]),
            custom_type: bindings.map(b => b[3]), script: bindings.map(b => b[4]), value_type: bindings.map(b => b[5]),
        },
        objects, events,
    });
    let json = JSON.stringify(header);
    json += " ".repeat((4 - Buffer.byteLength(json, "utf8") % 4) % 4);
    const text = Buffer.from(json, "utf8");
    const bytes = new Uint8Array(16 + text.length + words.length * 4);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x4c434b53, true);
    view.setUint32(4, version, true);
    view.setUint32(8, text.length, true);
    view.setUint32(12, words.length, true);
    bytes.set(text, 16);
    words.forEach((value, i) => view.setUint32(16 + text.length + i * 4, value, true));
    return bytes;
}

/**
 * The state of a pass as a shader document stores it (docs/spec/shader-program.md): back faces
 * culled, depth tested and written, nothing blended, no stencil test. `changes` replaces members.
 */
export function passState(changes = {}) {
    const untouched = { comp: 8, pass: 0, fail: 0, z_fail: 0 };
    return {
        cull: 2, z_test: 4, z_write: 1, z_clip: 1, conservative: 0, offset_factor: 0, offset_units: 0, alpha_to_mask: 0,
        blend: [{ src: 1, dst: 0, src_alpha: 1, dst_alpha: 0, op: 0, op_alpha: 0, color_mask: 15 }],
        stencil: { ref: 0, read_mask: 255, write_mask: 255, both: { ...untouched }, front: { ...untouched }, back: { ...untouched } },
        ...changes,
    };
}

/**
 * A stand-in for a WebGL2 context that keeps the calls made on it: a constant reads as its own
 * name, and any other member is a function that records `[name, ...arguments]` in `calls`.
 */
export function recordingContext() {
    const calls = [];
    return new Proxy({ calls }, {
        get(target, key) {
            if (key in target) return target[key];
            if (typeof key !== "string") return undefined;
            if (/^[A-Z][A-Z0-9_]*$/.test(key)) return key;
            return (...args) => { calls.push([key, ...args]); };
        },
    });
}
