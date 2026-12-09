/**
 * A `music-video-timeline` document read into the tracks and clips of its Unity Timeline, with
 * what Unity derives from them before it plays one: the capabilities of each clip, the order of
 * the tracks, which tracks get an output and which only feed their parent's, the times each clip
 * is extended over when nothing else plays, and the duration.
 *
 * The rules are those of Unity's Timeline package (1.x). Nothing here depends on time: evaluating
 * a moment is `director.ts`.
 */
import type { MvObject, MvReference, MvStoredClip, MvTimelineDocument } from "@/types/mv";
import { MV_FORMATS, MvFormatError } from "./config.ts";
import { documentNumber, easeInOutCurve, parseCurve } from "./curve.ts";
import type { MvCurve } from "./curve.ts";

/** What a clip supports (Unity's `ClipCaps`), as its asset's class says. */
export const MV_CAPS_LOOPING = 1;
export const MV_CAPS_EXTRAPOLATION = 2;
export const MV_CAPS_CLIP_IN = 4;
export const MV_CAPS_SPEED_MULTIPLIER = 8;
export const MV_CAPS_BLENDING = 16;
/** The capabilities of an asset whose class does not state them. */
const CAPS_DEFAULT = MV_CAPS_BLENDING;

/** How a clip continues before its start and after its end (Unity's `ClipExtrapolation`). */
export const MV_EXTRAPOLATION_NONE = 0;
export const MV_EXTRAPOLATION_HOLD = 1;
export const MV_EXTRAPOLATION_LOOP = 2;
export const MV_EXTRAPOLATION_PING_PONG = 3;
export const MV_EXTRAPOLATION_CONTINUE = 4;

/** Whether an animation clip of a timeline loops (`AnimationPlayableAsset.m_Loop`): as the clip says, always, never. */
export const MV_LOOP_USE_SOURCE = 0;
export const MV_LOOP_ON = 1;
export const MV_LOOP_OFF = 2;

const TIMELINE = "Unity.Timeline/UnityEngine.Timeline.TimelineAsset";
const GROUP_TRACK = "Unity.Timeline/UnityEngine.Timeline.GroupTrack";
const ANIMATION_TRACK = "Unity.Timeline/UnityEngine.Timeline.AnimationTrack";
const ANIMATION_ASSET = "Unity.Timeline/UnityEngine.Timeline.AnimationPlayableAsset";
const AUDIO_ASSET = "Unity.Timeline/UnityEngine.Timeline.AudioPlayableAsset";
const CONTROL_ASSET = "Unity.Timeline/UnityEngine.Timeline.ControlPlayableAsset";
const ACTIVATION_ASSET = "Unity.Timeline/UnityEngine.Timeline.ActivationPlayableAsset";

/** One tick of the discrete time Unity compares clip boundaries in, in seconds. */
const TICK = 1e-12;
/** Unity's `TimeUtility.kTimeEpsilon`, and the shortest gap that counts as one between two clips. */
const TIME_EPSILON = 1e-14;
const MIN_EXTRAPOLATION = TIME_EPSILON * 1000;
/** The longest time a clip is extended over after its end, in seconds. */
const MAX_TIME = 1e6;
const TIME_SCALE_MIN = 0.001;
const TIME_SCALE_MAX = 1000;
/** The smallest positive 32-bit float: a blend shorter than this is none. */
const FLOAT_EPSILON = 1.401298464324817e-45;

/*
 * The capabilities of the game's clip assets, by script. A class that derives from
 * `PlayableAsset` without stating its capabilities has Unity's default, blending only; those are
 * listed too, so that a class missing here is known to be new.
 */
const CLIP_CAPS = new Map<string, number>([[ACTIVATION_ASSET, 0]]);
function declare(caps: number, namespace: string, classes: string): void {
    for (const name of classes.split(" ")) CLIP_CAPS.set(`Assembly-CSharp/${namespace}${name}`, caps);
}
declare(0, "Sekai.Core.Live.", "CharacterHeightOverrideClip CharacterOverrideClip ChromaticAberrationClip DirectionalBlurClip"
    + " EnablePostEffectToCameraDecorationClip FadeOutClip HeightFogClip IncidentLightClip LegacyBloomClip LegacyDofClip LightOverlayClip"
    + " MainCameraUvScrollClip MeshFlareParaClip MusicItemScaleOverrideClip MusicItemUvScrollClip SaturationBlurClip SaturationClip"
    + " ScreenDistortionClip SekaiDofClip SolarizationClip StageObjDrawCameraSelectClip VignetteClip WaterSurfaceClip");
declare(MV_CAPS_SPEED_MULTIPLIER, "Sekai.Core.Live.", "AccessoryActiveClip SpringManagerActiveClip TextUpdateClip TypeWriterClip");
declare(MV_CAPS_BLENDING, "Sekai.Core.Live.", "CharacterDrawCameraSelectClip CharacterHeelOffsetOffClip CharacterMeshOffClip"
    + " CharacterPartsAmbientLightClip CharacterReflectionColorBlendClip CharacterReflectionOffAllClip CharacterWindVolumeClip CutInClip"
    + " EyeFlipbookClip LutClip SpringBoneControlClip SpringBoneSlowClip StageSpecularActiveClip WaterEyeClip");
declare(-1, "Sekai.Core.Live.", "CharacterReflectionOffClip");
declare(0, "Sekai.LivePerformance.", "ActionTimeClip AmbientLightClip AvatarClip BPMClip CinemachineDollyCartClip EffectClip"
    + " FarAvatarPenlightClip FogClip GlobalSpotLightClip JumpTimeClip PenlightClip PenlightTimeClip ScreenChangeEffectClip SoundEffectClip"
    + " StageSwitchClip UberObjectClip");
declare(MV_CAPS_LOOPING, "Sekai.LivePerformance.", "ImageSequenceClip SekaiManaClip");
declare(MV_CAPS_BLENDING, "Sekai.LivePerformance.", "CharacterConstraintClip CharacterMonitorClip FlareLightClip MeshClip"
    + " RenderAmbientLightClip RenderCharacterAmbientLightClip RenderCharacterRimLightClip RenderColorLUTClip RenderFlareLightClip"
    + " RenderGlobalSettingsClip RenderStagePointLightClip SekaiManaBlackoutClip WindVolumeOneSelfClip");
declare(MV_CAPS_LOOPING | MV_CAPS_SPEED_MULTIPLIER | MV_CAPS_BLENDING, "Sekai.LivePerformance.", "SekaiAtomClip");
declare(-1, "Sekai.LivePerformance.", "CharacterReflectionOffAllClip CharacterReflectionOffClip CharacterShadowClip MovieFadeClip MusicItemOpacityClip");
declare(0, "Sekai.Timeline.Common.ShaderProperty.", "ColorSequenceClip IntensitySequenceClip");
declare(MV_CAPS_BLENDING, "Sekai.Timeline.Common.ShaderProperty.", "ColorClip IntensityClip");
declare(-1, "Sekai.Timeline.Common.", "TransformClip");
declare(0, "Sekai.Timeline.", "SectionJumpTargetClip SectionPauseClip SectionStopClip");
declare(MV_CAPS_EXTRAPOLATION | MV_CAPS_BLENDING, "Sekai.Live.", "VolumeClip");
declare(MV_CAPS_SPEED_MULTIPLIER | MV_CAPS_BLENDING, "CPE.Live.", "ExpressionClip");
declare(0, "CP.Timeline.", "LoopClip");
declare(0, "", "LiveEffectClip");

/** The animation a clip of an animation track plays. */
export interface MvAnimationAsset {
    /** The role of the member that holds the clip binary (`clip/<n>`); null when the asset names no clip that can play. */
    readonly member: string | null;
    readonly clipName: string;
    /** Whether the clip drives the transform of the animated object itself. */
    readonly rootTransform: boolean;
    /** `MV_LOOP_USE_SOURCE`, `MV_LOOP_ON` or `MV_LOOP_OFF`. */
    readonly loop: number;
    /** `m_RemoveStartOffset`: whether a root transform is taken relative to its value at the start of the clip. */
    readonly removeStartOffset: boolean;
    /** The offset of the clip, in Unity's coordinates: a position and Euler angles in degrees. */
    readonly position: readonly [number, number, number];
    readonly eulerAngles: readonly [number, number, number];
}

/** One clip of a track. Times are in seconds on the timeline. */
export interface MvTimelineClip {
    /** The track that holds the clip, and its position among the clips the track stores. */
    readonly track: MvTrack;
    readonly index: number;
    readonly name: string;
    readonly start: number;
    readonly duration: number;
    readonly end: number;
    readonly caps: number;
    /** What the time of the asset is at the clip's start, and how fast it runs; 0 and 1 for an asset that supports neither. */
    readonly clipIn: number;
    readonly timeScale: number;
    /** How long the clip takes to reach its full weight and to leave it; 0 for none. */
    readonly mixInDuration: number;
    readonly mixOutDuration: number;
    /** When the clip starts to leave its full weight. */
    readonly mixOutTime: number;
    readonly mixInCurve: MvCurve;
    readonly mixOutCurve: MvCurve;
    /** How the clip continues outside its range, as stored. They apply only with `MV_CAPS_EXTRAPOLATION`. */
    readonly preExtrapolationMode: number;
    readonly postExtrapolationMode: number;
    /** For how long before its start and after its end, given the other clips of the track. */
    readonly preExtrapolationTime: number;
    readonly postExtrapolationTime: number;
    /** The range the clip is evaluated in, as discrete ticks: from `intervalStart` up to but not including `intervalEnd`. */
    readonly intervalStart: number;
    readonly intervalEnd: number;
    /** The playable asset of the clip, its script and the name of its class. */
    readonly asset: MvObject | null;
    readonly assetScript: string;
    readonly assetClass: string;
    /** Whether Unity makes a playable for the clip. A clip without one never plays. */
    readonly playable: boolean;
    /** For a clip whose asset is an `AnimationPlayableAsset`. */
    readonly animation: MvAnimationAsset | null;
    readonly stored: MvStoredClip;
}

/** One track of a timeline. */
export interface MvTrack {
    readonly object: MvObject;
    readonly name: string;
    /** The script of the track, and the name of its class (`AnimationTrack`). */
    readonly script: string;
    readonly type: string;
    readonly fields: Record<string, unknown>;
    readonly muted: boolean;
    /** Whether the track or a group above it is muted. */
    readonly mutedInHierarchy: boolean;
    readonly parent: MvTrack | null;
    readonly children: MvTrack[];
    /** The clips by start time; clips that start together keep their stored order. */
    readonly clips: MvTimelineClip[];
    readonly isGroup: boolean;
    readonly isAnimation: boolean;
    /** Whether the parent is a track of the same class: such a track has no output of its own. */
    readonly isSubTrack: boolean;
    /** The end of its last clip; 0 without clips. */
    readonly end: number;
}

/** The clips one mixer of an output plays, in the order of its inputs. */
export interface MvLayer {
    /** The track the mixer belongs to. For an output that gathers the clips of several tracks, the output track. */
    readonly track: MvTrack;
    readonly clips: readonly MvTimelineClip[];
}

/**
 * What Unity builds for one output track. An animation track has one layer per track that plays
 * into it, the track itself first and then the tracks that override it; any other track has one
 * layer.
 */
export interface MvOutput {
    readonly track: MvTrack;
    readonly animation: boolean;
    readonly layers: readonly MvLayer[];
}

/** What a document holds that this reader does not evaluate, for the statistics. */
export interface MvTimelineNotes {
    /** Tracks whose script is not in the game's build. The game does not load them either. */
    missingTracks: number;
    /** Clips whose asset is of a class this reader does not know, by script. They get Unity's default capabilities. */
    unknownAssets: Record<string, number>;
    /** Animation tracks that play one clip without an end, and tracks and clips whose parameters are animated by curves. */
    infiniteClips: number;
    trackCurves: number;
    clipCurves: number;
    /** Tracks with markers. */
    markers: number;
    /** Blend curves with weighted tangents, evaluated without the weights. */
    weightedCurves: number;
    /** Animation tracks with a mask or an offset that is not zero. */
    avatarMasks: number;
    trackOffsets: number;
}

export interface MvTimeline {
    readonly document: MvTimelineDocument;
    readonly name: string;
    /** How long the timeline plays, in seconds. */
    readonly duration: number;
    /** The tracks of the timeline's top level, the marker track first. */
    readonly rootTracks: readonly MvTrack[];
    /** Every track, in Unity's order: the top level, then below each track its children before theirs. */
    readonly tracks: readonly MvTrack[];
    /** The tracks that name a binding: every track that is neither a group nor a sub-track. */
    readonly outputTracks: readonly MvTrack[];
    /** The outputs Unity builds, in the order of their tracks. */
    readonly outputs: readonly MvOutput[];
    readonly notes: MvTimelineNotes;
}

/** The discrete tick nearest to a time, as Unity rounds it. */
export function timelineTick(time: number): number {
    return Math.trunc(time / TICK + 0.5);
}

/** The name of the class of a script written as `<assembly>/<namespace>.<class>`. */
export function scriptClass(script: string): string {
    return script.slice(Math.max(script.lastIndexOf("."), script.lastIndexOf("/")) + 1);
}

function fail(detail: string): never {
    throw new MvFormatError("timeline", detail);
}

function vector(value: unknown): [number, number, number] {
    const v = (value ?? {}) as { x?: unknown; y?: unknown; z?: unknown };
    return [documentNumber(v.x ?? 0), documentNumber(v.y ?? 0), documentNumber(v.z ?? 0)];
}

const isZero = (v: readonly number[]) => v.every(component => Math.abs(component) < 1e-9);

/** A mutable clip while the reader fills in what depends on the other clips of its track. */
type Draft<T> = { -readonly [K in keyof T]: T[K] };

const DEFAULT_MIX_IN = easeInOutCurve(0, 0, 1, 1);
const DEFAULT_MIX_OUT = easeInOutCurve(0, 1, 1, 0);

/**
 * Reads a timeline document: one of a part of a video, or that of its effects, which is written
 * the same way (`music-video-effect`).
 */
export function parseTimeline(document: MvTimelineDocument): MvTimeline {
    const format = document?.format;
    if ((format !== "music-video-timeline" && format !== "music-video-effect") || document.version !== MV_FORMATS[format]) {
        fail(`format ${document?.format} ${document?.version}`);
    }
    const objects = document.objects;
    if (!Array.isArray(objects) || objects.length === 0) fail("no objects");
    const root = objects[0];
    if (root.script !== TIMELINE || !root.fields) fail("the first object is not a timeline");
    const at = (reference: unknown): MvObject | null => {
        const index = (reference as MvReference)?.$ref;
        return typeof index === "number" ? objects[index] ?? null : null;
    };
    const notes: MvTimelineNotes = {
        missingTracks: 0, unknownAssets: {}, infiniteClips: 0, trackCurves: 0, clipCurves: 0, markers: 0, weightedCurves: 0,
        avatarMasks: 0, trackOffsets: 0,
    };

    const seen = new Set<MvObject>();
    const readTrack = (object: MvObject | null, parent: MvTrack | null): MvTrack | null => {
        if (!object) return null;
        const fields = object.fields;
        // A track whose class is not in the build has no script; Unity loads nothing for it.
        if (!object.script || !fields || !Array.isArray(fields.m_Clips)) {
            notes.missingTracks++;
            return null;
        }
        if (seen.has(object)) fail(`track ${object.name} is listed twice`);
        seen.add(object);
        const script = object.script;
        const isGroup = script === GROUP_TRACK;
        const muted = !!fields.m_Muted;
        // A track is muted with the groups above it; a parent that is not a group does not mute it.
        let mutedInHierarchy = muted;
        for (let above = parent; above && !mutedInHierarchy; above = above.parent) {
            if (above.isGroup) mutedInHierarchy = above.mutedInHierarchy;
        }
        const track: Draft<MvTrack> = {
            object,
            name: String(fields.m_Name ?? object.name ?? ""),
            script,
            type: scriptClass(script),
            fields,
            muted,
            mutedInHierarchy,
            parent,
            children: [],
            clips: [],
            isGroup,
            isAnimation: script === ANIMATION_TRACK,
            isSubTrack: parent !== null && parent.script === script,
            end: 0,
        };
        if (fields.m_Curves) notes.trackCurves++;
        if (((fields.m_Markers as { m_Objects?: unknown[] } | null)?.m_Objects ?? []).length > 0) notes.markers++;
        if (track.isAnimation) {
            if (fields.m_InfiniteClip) notes.infiniteClips++;
            if (fields.m_AvatarMask) notes.avatarMasks++;
            if (!isZero(vector(fields.m_Position)) || !isZero(vector(fields.m_EulerAngles))) notes.trackOffsets++;
        }
        const stored = fields.m_Clips as MvStoredClip[];
        const clips = stored.map((clip, index) => readClip(track, clip, index));
        extrapolate(clips);
        for (const clip of clips) {
            const extended = clip.preExtrapolationMode !== MV_EXTRAPOLATION_NONE;
            const extendedAfter = clip.postExtrapolationMode !== MV_EXTRAPOLATION_NONE;
            const start = extended ? clip.start - clip.preExtrapolationTime : clip.start;
            const length = clip.duration + (extendedAfter ? Math.min(clip.postExtrapolationTime, MAX_TIME) : 0)
                + (extended ? clip.preExtrapolationTime : 0);
            clip.intervalStart = timelineTick(start);
            clip.intervalEnd = timelineTick(start + length);
        }
        if (clips.length > 0) {
            const first = Math.min(...clips.map(clip => clip.start)), last = Math.max(...clips.map(clip => clip.end));
            track.end = timelineTick(first + (last - first)) * TICK;
        }
        // By start time; `sort` is stable, so clips that start together keep their stored order.
        track.clips = [...clips].sort((a, b) => a.start - b.start);
        for (const reference of (fields.m_Children as unknown[] | undefined) ?? []) {
            const child = readTrack(at(reference), track);
            if (child) track.children.push(child);
        }
        return track;
    };

    const readClip = (track: MvTrack, stored: MvStoredClip, index: number): Draft<MvTimelineClip> => {
        const where = `clip ${index} of track ${track.name}`;
        const start = documentNumber(stored.m_Start), duration = documentNumber(stored.m_Duration);
        if (!Number.isFinite(start) || !Number.isFinite(duration)) fail(`${where} has no finite range`);
        const asset = at(stored.m_Asset);
        const assetScript = asset?.script ?? "";
        const assetFields = asset?.fields ?? {};
        let animation: MvAnimationAsset | null = null;
        let caps = CAPS_DEFAULT;
        // An asset whose class is not in the build is no playable asset to Unity.
        let playable = asset !== null && assetScript !== "";
        if (assetScript === ANIMATION_ASSET) {
            const clip = at(assetFields.m_Clip);
            const usable = clip !== null && clip.class === "AnimationClip" && !clip.fields?.m_Legacy;
            const member = usable ? clip.member ?? null : null;
            if (usable && member === null) fail(`${where} plays an animation clip without a member`);
            animation = {
                member,
                clipName: clip?.name ?? "",
                rootTransform: !!clip?.fields?.m_HasGenericRootTransform,
                loop: Number(assetFields.m_Loop ?? MV_LOOP_USE_SOURCE),
                removeStartOffset: !!assetFields.m_RemoveStartOffset,
                position: vector(assetFields.m_Position),
                eulerAngles: vector(assetFields.m_EulerAngles),
            };
            // An asset without a clip gives no playable. Whether it loops does not change how it is evaluated here.
            playable = usable;
            caps = MV_CAPS_EXTRAPOLATION | MV_CAPS_SPEED_MULTIPLIER | MV_CAPS_BLENDING | (clip !== null ? MV_CAPS_CLIP_IN : 0);
        } else if (assetScript === AUDIO_ASSET) {
            caps = MV_CAPS_CLIP_IN | MV_CAPS_SPEED_MULTIPLIER | MV_CAPS_BLENDING | (assetFields.m_Loop ? MV_CAPS_LOOPING : 0);
        } else if (assetScript === CONTROL_ASSET) {
            caps = MV_CAPS_CLIP_IN | MV_CAPS_SPEED_MULTIPLIER;
        } else if (assetScript !== "") {
            const known = CLIP_CAPS.get(assetScript);
            if (known === undefined) notes.unknownAssets[assetScript] = (notes.unknownAssets[assetScript] ?? 0) + 1;
            else caps = known;
        }
        if (stored.m_AnimationCurves) notes.clipCurves++;

        const blends = (caps & MV_CAPS_BLENDING) !== 0;
        const blendIn = blends ? documentNumber(stored.m_BlendInDuration) : 0;
        const blendOut = blends ? documentNumber(stored.m_BlendOutDuration) : 0;
        // An ease is cut to what a blend at the other end leaves of the clip.
        const easeIn = blends ? Math.min(Math.max(documentNumber(stored.m_EaseInDuration), 0), blendOut > 0 ? duration - blendOut : duration) : 0;
        const easeOut = blends ? Math.min(Math.max(documentNumber(stored.m_EaseOutDuration), 0), blendIn > 0 ? duration - blendIn : duration) : 0;
        const mixInDuration = blendIn > 0 ? blendIn : easeIn;
        const mixOutDuration = blendOut > 0 ? blendOut : easeOut;
        const mixCurve = (curve: MvCurve | null, fallback: MvCurve): MvCurve => {
            if (!curve || curve.length < 2) return fallback;
            if (curve.weighted) notes.weightedCurves++;
            return curve;
        };
        return {
            track,
            index,
            name: String(stored.m_DisplayName ?? ""),
            start,
            duration,
            end: start + duration,
            caps,
            clipIn: caps & MV_CAPS_CLIP_IN ? documentNumber(stored.m_ClipIn) : 0,
            timeScale: caps & MV_CAPS_SPEED_MULTIPLIER
                ? Math.max(TIME_SCALE_MIN, Math.min(documentNumber(stored.m_TimeScale), TIME_SCALE_MAX)) : 1,
            mixInDuration: blends && mixInDuration > FLOAT_EPSILON ? mixInDuration : 0,
            mixOutDuration: blends && mixOutDuration > FLOAT_EPSILON ? mixOutDuration : 0,
            mixOutTime: duration - mixOutDuration + start,
            mixInCurve: mixCurve(parseCurve(stored.m_MixInCurve), DEFAULT_MIX_IN),
            mixOutCurve: mixCurve(parseCurve(stored.m_MixOutCurve), DEFAULT_MIX_OUT),
            preExtrapolationMode: Number(stored.m_PreExtrapolationMode ?? 0),
            postExtrapolationMode: Number(stored.m_PostExtrapolationMode ?? 0),
            preExtrapolationTime: documentNumber(stored.m_PreExtrapolationTime ?? 0),
            postExtrapolationTime: documentNumber(stored.m_PostExtrapolationTime ?? 0),
            intervalStart: 0,
            intervalEnd: 0,
            asset,
            assetScript,
            assetClass: scriptClass(assetScript),
            playable,
            animation,
            stored,
        };
    };

    const rootFields = root.fields as Record<string, unknown>;
    const rootTracks: MvTrack[] = [];
    const marker = at(rootFields.m_MarkerTrack);
    if (marker) {
        const track = readTrack(marker, null);
        if (track) rootTracks.push(track);
    }
    for (const reference of (rootFields.m_Tracks as unknown[] | undefined) ?? []) {
        const object = at(reference);
        if (object !== null && object === marker) continue;     // the marker track, where the list names it too
        const track = readTrack(object, null);
        if (track) rootTracks.push(track);
    }
    const tracks = [...rootTracks];
    const addBelow = (track: MvTrack) => {
        tracks.push(...track.children);
        track.children.forEach(addBelow);
    };
    rootTracks.forEach(addBelow);

    const outputTracks = tracks.filter(track => !track.isGroup && !track.isSubTrack);
    const outputs: MvOutput[] = [];
    for (const track of outputTracks) {
        // Unity builds nothing for a track named "root".
        if (!isCompilable(track) || track.name === "root") continue;
        // Unity sorts the clips of an output track by start time and takes those of the tracks below it as stored.
        const inputs = (source: MvTrack) => (source === track ? source.clips : storedOrder(source));
        let layers: MvLayer[];
        if (track.isAnimation) {
            layers = [track, ...track.children.filter(child => child.isAnimation)]
                .filter(canCreateMixer)
                .map(layer => ({ track: layer, clips: inputs(layer) }));
        } else {
            const gathered: MvTrack[] = [];
            gather(track, gathered);
            if (gathered.length === 0) continue;
            // One track plays into its own mixer; several play into one mixer of the output track.
            layers = [gathered.length === 1 ? { track: gathered[0], clips: inputs(gathered[0]) } : { track, clips: gathered.flatMap(inputs) }];
        }
        if (layers.length > 0) outputs.push({ track, animation: track.isAnimation, layers });
    }

    let duration: number;
    if (Number(rootFields.m_DurationMode ?? 0) === 0) {
        // From the clips: the end of the last track that is not muted, less one tick so that its last clip still plays there.
        let end = 0;
        for (const track of tracks) if (!track.muted) end = Math.max(end, timelineTick(track.end));
        duration = end <= 0 ? 0 : (end - 1) * TICK;
    } else {
        duration = documentNumber(rootFields.m_FixedDuration ?? 0);
    }
    return { document, name: String(rootFields.m_Name ?? root.name ?? ""), duration, rootTracks, tracks, outputTracks, outputs, notes };
}

function storedOrder(track: MvTrack): MvTimelineClip[] {
    return [...track.clips].sort((a, b) => a.index - b.index);
}

/** Whether Unity makes a mixer for the track itself: it has clips, and an animation track is not muted. */
function canCreateMixer(track: MvTrack): boolean {
    return track.clips.length > 0 && !(track.isAnimation && track.muted);
}

/** Whether Unity builds the track: it or a track below it plays, and neither it nor a group above it is muted. */
function isCompilable(track: MvTrack): boolean {
    if (track.isGroup) return false;
    if (!track.mutedInHierarchy && canCreateMixer(track)) return true;
    return track.children.some(isCompilable);
}

/** The tracks whose clips play into the output of `track`: itself and every track below it that plays and is not muted. */
function gather(track: MvTrack, into: MvTrack[]): void {
    if (!track.muted && canCreateMixer(track)) into.push(track);
    for (const child of track.children) gather(child, into);
}

/**
 * How long each clip of a track is extended over before its start and after its end: up to the
 * next clip, and from the previous one unless that one continues itself. Unity computes this for
 * a track whose first clip supports it.
 */
function extrapolate(stored: Array<Draft<MvTimelineClip>>): void {
    if (stored.length === 0 || !(stored[0].caps & MV_CAPS_EXTRAPOLATION)) return;
    const clips = [...stored].sort((a, b) => a.start - b.start);
    for (const clip of clips) {
        let time = Infinity;
        for (const other of clips) {
            if (other === clip) continue;
            const gap = other.start - clip.end;
            if (gap >= -TIME_EPSILON && gap < time) time = gap;
            // A clip that overlaps the end leaves no room.
            if (other.start <= clip.end && other.end > clip.end) time = 0;
        }
        clip.postExtrapolationTime = time <= MIN_EXTRAPOLATION ? 0 : time;
    }
    clips[0].preExtrapolationTime = Math.max(0, clips[0].start);
    for (let i = 1; i < clips.length; i++) {
        const clip = clips[i];
        let time = 0;
        let previous = -1;
        for (let j = 0; j < i; j++) {
            if (clips[j].end > clip.start) {
                previous = -1;
                time = 0;
                break;
            }
            const gap = clip.start - clips[j].end;
            if (previous === -1 || gap < time) {
                time = gap;
                previous = j;
            }
        }
        // The gap belongs to the earlier clip when that one continues after its end.
        if (previous >= 0 && clips[previous].caps & MV_CAPS_EXTRAPOLATION
            && clips[previous].postExtrapolationMode !== MV_EXTRAPOLATION_NONE) time = 0;
        clip.preExtrapolationTime = time <= MIN_EXTRAPOLATION ? 0 : time;
    }
}
