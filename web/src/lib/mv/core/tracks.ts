/**
 * The game's own tracks for the performers of a video, as far as one moment of the video goes:
 * what each of them says at a time.
 *
 * - `CharacterOverrideTrack` gives a position another performer for a while: it hands the tracks
 *   of the position to the performer of another, puts that performer somewhere on the stage and
 *   shows it. A position with such a track shows nobody while none of its clips plays.
 * - `CharacterMeshOffTrack` hides a performer, or one part of it.
 * - `AccessoryActiveTrack` shows what a performer wears on its head.
 * - `CharacterHeightOverrideTrack` gives a performer another height.
 * - `CharacterDrawCameraSelectTrack` says which of the cameras draw a performer.
 * - `CharacterReflectionOffTrack` leaves a performer out of the mirror image on the floor, and
 *   `CharacterReflectionOffAllTrack` leaves the mirror image out altogether.
 * - `CharacterPartsAmbientLightTrack` tints the materials of a performer, kind by kind.
 * - `SpringBoneControlTrack` makes what swings of a performer stiffer or looser, and
 *   `SpringBoneSlowTrack` has it swing at another pace.
 *
 * The game's mixers of these tracks act frame after frame, and some only when what they say
 * changes. Here each track is a function of the time alone, the state the game is in once a
 * moment has been played into, so that a moment looks the same however the playback came to it.
 *
 * Nothing here touches a scene: that is the player's (`tracks.ts`).
 */
import type { MvAnimationCurve } from "@/types/mv";
import { evaluateCurve, parseCurve, type MvCurve } from "./curve.ts";
import type { MvMixer } from "./director.ts";
import { MV_MATERIAL_TYPES } from "./material.ts";
import type { MvTimelineClip, MvTrack } from "./timeline.ts";

/** The classes of the tracks, as `MvTrack.type` has them. */
export const MV_TRACK_OVERRIDE = "CharacterOverrideTrack";
export const MV_TRACK_MESH_OFF = "CharacterMeshOffTrack";
export const MV_TRACK_ACCESSORY = "AccessoryActiveTrack";
export const MV_TRACK_HEEL_OFF = "CharacterHeelOffsetOffTrack";
export const MV_TRACK_HEIGHT = "CharacterHeightOverrideTrack";
export const MV_TRACK_CAMERA_SELECT = "CharacterDrawCameraSelectTrack";
export const MV_TRACK_STAGE_CAMERA_SELECT = "StageObjDrawCameraSelectTrack";
export const MV_TRACK_REFLECTION_OFF = "CharacterReflectionOffTrack";
export const MV_TRACK_REFLECTION_OFF_ALL = "CharacterReflectionOffAllTrack";
export const MV_TRACK_PARTS_AMBIENT = "CharacterPartsAmbientLightTrack";
export const MV_TRACK_SPRING_CONTROL = "SpringBoneControlTrack";
export const MV_TRACK_SPRING_SLOW = "SpringBoneSlowTrack";
export const MV_TRACK_DECORATION_POST = "EnablePostEffectToCameraDecorationTrack";
export const MV_TRACK_WATER_SURFACE = "WaterSurfaceTrack";

/** The smallest positive 32-bit float: Unity's `Mathf.Epsilon`. */
const FLOAT_EPSILON = 1.401298464324817e-45;
const fround = Math.fround;

const numberOf = (value: unknown, fallback = 0): number => (typeof value === "number" ? value : fallback);

/**
 * The first of `clips` that `time` lies in, from its start up to but not including its end: how
 * the mixers that look their clip up by the time find it, whatever the clip's weight.
 */
export function clipAt<T extends { start: number; end: number }>(clips: readonly T[], time: number): T | null {
    for (const clip of clips) if (clip.start <= time && clip.end > time) return clip;
    return null;
}

/**
 * The clip a mixer goes by that is told its clip by the clips that play: the last of its inputs
 * that plays at the time the mixer was evaluated at, or null.
 */
export function clipPlaying(mixer: MvMixer): MvTimelineClip | null {
    return mixer.activeCount > 0 ? mixer.clips[mixer.active[mixer.activeCount - 1]] : null;
}

/**
 * The input of a mixer that goes by the clip that weighs most: the first of those with the
 * greatest weight above none, or -1 when none plays.
 */
export function heaviestInput(mixer: MvMixer): number {
    let found = -1, most = 0;
    for (let i = 0; i < mixer.activeCount; i++) {
        const input = mixer.active[i];
        if (mixer.weights[input] > most) {
            most = mixer.weights[input];
            found = input;
        }
    }
    return found;
}

/** One clip of an override track. */
export interface MvOverrideClip {
    readonly start: number;
    readonly end: number;
    /** The position whose performer takes the place; negative for a clip that names nobody. */
    readonly performer: number;
    /** Where on the stage the performer stands meanwhile, in Unity's coordinates. */
    readonly position: readonly [number, number, number];
    /** Whether the performer is kept out of sight while it has the place. */
    readonly hidden: boolean;
}

/** An override track. */
export interface MvOverride {
    /** The position the track fills. */
    readonly formation: number;
    /**
     * The number of the position in the names of its tracks. The performer on the place takes it
     * for its bit of the stencil buffer, which keeps the bits of a large cast within the eight
     * there are.
     */
    readonly index: number;
    /** The tracks that go to the performer on the place: the motion tracks of the position, and the track of its height. */
    readonly motion: string;
    readonly heightOverride: string;
    /** The clips, in the order the track stores them. */
    readonly clips: readonly MvOverrideClip[];
    /** The other positions the clips name, each with the time the first clip that names it starts. */
    readonly guests: ReadonlyArray<{ readonly performer: number; readonly since: number }>;
}

/** Reads an override track. A clip whose asset is of another class names nobody. */
export function readOverride(track: MvTrack): MvOverride {
    const fields = track.fields;
    const formation = numberOf(fields._formationId), index = numberOf(fields._characterIndex);
    const insert = fields._isInsertCharacter ? "_insert" : "";
    const clips = [...track.clips].sort((a, b) => a.index - b.index).map((clip): MvOverrideClip => {
        const asset = clip.assetClass === "CharacterOverrideClip" ? clip.asset?.fields ?? null : null;
        const position = (asset?.characterPosition ?? {}) as { x?: unknown; y?: unknown; z?: unknown };
        return {
            start: clip.start,
            end: clip.end,
            performer: asset ? numberOf(asset.characterIndex, -1) : -1,
            position: [numberOf(position.x), numberOf(position.y), numberOf(position.z)],
            hidden: !!asset?.hideCharacter,
        };
    });
    const since = new Map<number, number>();
    for (const clip of clips) {
        if (clip.performer < 0 || clip.performer === formation) continue;
        since.set(clip.performer, Math.min(since.get(clip.performer) ?? Infinity, clip.start));
    }
    return {
        formation,
        index,
        motion: `Character${index}${insert}`,
        heightOverride: `Character${index}_HeightOverride${insert}`,
        clips,
        guests: [...since].map(([performer, start]) => ({ performer, since: start })),
    };
}

/**
 * Whom the camera takes for the performer of the track's position at `time`: the position named
 * by the clip that plays, or by the one that played last, and -1 before the first. The game
 * keeps the name after the clip has ended.
 */
export function overrideStandIn(override: MvOverride, time: number): number {
    const now = clipAt(override.clips, time);
    if (now && now.performer >= 0) return now.performer;
    let last = -Infinity, standIn = -1;
    for (const clip of override.clips) {
        if (clip.performer < 0 || clip.start > time || !(clip.end > clip.start)) continue;
        const until = Math.min(clip.end, time);
        if (until < last) continue;
        last = until;
        standIn = clip.performer;
    }
    return standIn;
}

/** What a mesh-off track hides (`CharacterMeshOffClip.MeshOffState`). */
export const MV_MESH_OFF_ALL = 0;
export const MV_MESH_OFF_BODY = 1;
export const MV_MESH_OFF_FACE = 2;
export const MV_MESH_OFF_HAIR = 3;
export const MV_MESH_OFF_NONE = 4;

/**
 * What a mesh-off track hides at `time`, the time its mixer was evaluated at: the state of the
 * clip that plays, and nothing once a clip has played and none does. Null before the first clip:
 * until then the track leaves its performer as it finds it.
 */
export function meshOffState(mixer: MvMixer, time: number): number | null {
    const clip = clipPlaying(mixer);
    if (clip) {
        const state = clip.asset?.fields?.state;
        return typeof state === "number" && state >= MV_MESH_OFF_ALL && state <= MV_MESH_OFF_NONE ? state : null;
    }
    return mixer.clips.some(earlier => earlier.start <= time) ? MV_MESH_OFF_NONE : null;
}

/**
 * Whether an accessory track shows the accessories at `time`: while the time is within one of
 * its clips, both ends included. The game works the place within the clip out as a 32-bit float,
 * which takes in a time that is past the end by less than that can tell.
 */
export function accessoryShown(clips: readonly MvTimelineClip[], time: number): boolean {
    for (const clip of clips) {
        if (clip.track.muted) return false;
        if (!(clip.duration > 0)) continue;
        const place = fround((time - clip.start) / clip.duration);
        if (place >= 0 && place <= 1) return true;
    }
    return false;
}

/** The height in metres a height-override track gives its performer at `time`; null outside its clips. */
export function heightOverrideAt(clips: readonly MvTimelineClip[], time: number): number | null {
    const height = clipAt(clips, time)?.asset?.fields?.height;
    return typeof height === "number" ? height : null;
}

/** The shortest performer the heights of that track are meant for, in metres. */
const HEIGHT_FLOOR = 1.5;

/**
 * By how much the skeleton of a performer `height` metres tall is scaled to stand `override`
 * tall. A performer shorter than 1.5 metres is scaled as if it were that tall, and so stays
 * shorter than the others.
 */
export function heightOverrideRatio(override: number, height: number): number {
    return fround(fround(override) / Math.max(fround(height), HEIGHT_FLOOR));
}

/** The cameras a performer is drawn for (`DisplayCameraLayerKinds`). */
export const MV_CAMERAS_MAIN = 0;
export const MV_CAMERAS_SUB = 1;
export const MV_CAMERAS_BOTH = 2;

/** Which cameras a draw-camera-select track has its performer, or its part of a stage, drawn for: what the clip that plays says, and both without one. */
export function drawCameras(mixer: MvMixer): number {
    const kind = clipPlaying(mixer)?.asset?.fields?._displayCameraLayerKind;
    return kind === MV_CAMERAS_MAIN || kind === MV_CAMERAS_SUB ? kind : MV_CAMERAS_BOTH;
}

/** How the colour of a parts-ambient clip goes over a material's own (`CharacterPartsAmbientLightClip.BlendMode`). */
export const MV_AMBIENT_SCREEN = 0;
export const MV_AMBIENT_MULTIPLY = 1;

/** One clip of a parts-ambient track. */
export interface MvPartsAmbient {
    readonly start: number;
    readonly end: number;
    /** Whether the colour stays at `begin`; otherwise it goes to `finish` over the clip. */
    readonly constant: boolean;
    /** How far the colour has gone, 0 to 1, by how far the clip has played, 0 to 1; null for as far as the clip. */
    readonly curve: MvCurve | null;
    /** Red, green and blue at the start of the clip and at its end. */
    readonly begin: readonly [number, number, number];
    readonly finish: readonly [number, number, number];
    /** `MV_AMBIENT_SCREEN` or `MV_AMBIENT_MULTIPLY`. */
    readonly mode: number;
    /** For each kind of material, in the order of `MV_MATERIAL_TYPES`, whether the clip tints it. */
    readonly kinds: readonly boolean[];
}

/** The fields of the clip that switch the kinds of material, in the order of `MV_MATERIAL_TYPES`. */
const AMBIENT_SWITCHES = ["face", "eye", "eyebrow", "eyelash", "eyehighlight", "hair", "body", "acc", "other"];

/** Reads a clip of a parts-ambient track. */
export function readPartsAmbient(clip: MvTimelineClip): MvPartsAmbient {
    const fields = clip.asset?.fields ?? {};
    const color = (fields.color ?? {}) as { blendType?: unknown; blendCurve?: MvAnimationCurve | null; beginValue?: unknown; endValue?: unknown };
    const rgb = (value: unknown): [number, number, number] => {
        const stored = (value ?? {}) as { r?: unknown; g?: unknown; b?: unknown };
        return [numberOf(stored.r), numberOf(stored.g), numberOf(stored.b)];
    };
    return {
        start: clip.start,
        end: clip.end,
        constant: !color.blendType,
        curve: parseCurve(color.blendCurve),
        begin: rgb(color.beginValue),
        finish: rgb(color.endValue),
        mode: fields.blendMode === MV_AMBIENT_MULTIPLY ? MV_AMBIENT_MULTIPLY : MV_AMBIENT_SCREEN,
        kinds: MV_MATERIAL_TYPES.map((_, kind) => !!fields[AMBIENT_SWITCHES[kind]]),
    };
}

/**
 * The colour of a parts-ambient clip at `time`, the time of its timeline, into `out` as red,
 * green and blue. A clip without length, and a curve without keys, stay at the first colour.
 */
export function partsAmbientColor(ambient: MvPartsAmbient, time: number, out: number[]): void {
    const { begin, finish } = ambient;
    const span = ambient.end - ambient.start;
    let share = 0;
    if (!ambient.constant && !(span <= FLOAT_EPSILON)) {
        const played = fround((time - ambient.start) / span);
        share = ambient.curve ? fround(evaluateCurve(ambient.curve, played)) : played;
        share = share < 0 ? 0 : share > 1 ? 1 : share;
    }
    for (let i = 0; i < 3; i++) out[i] = fround(begin[i] + fround(fround(finish[i] - begin[i]) * share));
}

/** A number a clip of the game's goes from one value to another by (`FloatBlend`). */
export interface MvFloatBlend {
    /** Whether the number stays at `begin`; otherwise it goes to `finish` over the clip. */
    readonly constant: boolean;
    /** How far the number has gone, 0 to 1, by how far the clip has played, 0 to 1; null for as far as the clip. */
    readonly curve: MvCurve | null;
    readonly begin: number;
    readonly finish: number;
}

function readFloatBlend(value: unknown): MvFloatBlend {
    const stored = (value ?? {}) as { blendType?: unknown; blendCurve?: MvAnimationCurve | null; beginValue?: unknown; endValue?: unknown };
    return { constant: !stored.blendType, curve: parseCurve(stored.blendCurve), begin: numberOf(stored.beginValue), finish: numberOf(stored.endValue) };
}

/**
 * How far a value of the game's that goes from one to another over a clip (`BlendBase`) has gone
 * at `time`, 0 to 1, for a clip that plays from `start` to `end`. A value that stays, a clip
 * without length and a curve without keys are at 0.
 */
export function blendShare(blend: { readonly constant: boolean; readonly curve: MvCurve | null }, start: number, end: number, time: number): number {
    const span = end - start;
    if (blend.constant || span <= FLOAT_EPSILON) return 0;
    const played = fround((time - start) / span);
    const share = blend.curve ? fround(evaluateCurve(blend.curve, played)) : played;
    return share < 0 ? 0 : share > 1 ? 1 : share;
}

/** The number at `time` of a clip that plays from `start` to `end`. A clip without length, and a curve without keys, stay at the first value. */
export function floatBlendAt(blend: MvFloatBlend, start: number, end: number, time: number): number {
    const span = end - start;
    if (blend.constant || span <= FLOAT_EPSILON) return blend.begin;
    return fround(blend.begin + fround(fround(blend.finish - blend.begin) * blendShare(blend, start, end, time)));
}

/** How a spring-control clip names what it sets (`SpringBoneControlClip.ControlMode`): everything that swings at once, or the clothes and the hair apart. */
export const MV_SPRINGS_ALL = 0;
export const MV_SPRINGS_PARTS = 1;

/** What a spring-control clip sets of the springs of one part; null for what it leaves as the model has it. */
export interface MvSpringSetting {
    readonly stiffness: MvFloatBlend | null;
    readonly drag: MvFloatBlend | null;
}

/** One clip of a spring-control track. How much of the wind the springs take is the clip's to say as well; there is no wind here. */
export interface MvSpringControl {
    readonly start: number;
    readonly end: number;
    /** For what swings from the body, and for the hair. */
    readonly hip: MvSpringSetting;
    readonly neck: MvSpringSetting;
}

/** Reads a clip of a spring-control track. */
export function readSpringControl(clip: MvTimelineClip): MvSpringControl {
    const fields = clip.asset?.fields ?? {};
    const blend = (override: string, value: string): MvFloatBlend | null => (fields[override] ? readFloatBlend(fields[value]) : null);
    if (fields.controlMode !== MV_SPRINGS_PARTS) {
        const all = { stiffness: blend("overrideStiffnessForce", "_stiffnessForce"), drag: blend("overrideDragForce", "_dragForce") };
        return { start: clip.start, end: clip.end, hip: all, neck: all };
    }
    return {
        start: clip.start,
        end: clip.end,
        hip: { stiffness: blend("overrideHipStiffnessForce", "_hipStiffnessForce"), drag: blend("overrideHipDragForce", "_hipDragForce") },
        neck: { stiffness: blend("overrideNeckStiffnessForce", "_neckStiffnessForce"), drag: blend("overrideNeckDragForce", "_neckDragForce") },
    };
}

/** By how much a spring-slow track has the steps of the springs longer: what the clip that plays says, and 1 without one. */
export function springSlowScale(mixer: MvMixer): number {
    const scale = clipPlaying(mixer)?.asset?.fields?.slowMotionScale;
    return typeof scale === "number" ? scale : 1;
}

/** Numbers a clip of the game's goes from some values to others by, each by the same share (`Vector2Blend`, `Vector3Blend`). */
export interface MvVectorBlend {
    readonly constant: boolean;
    readonly curve: MvCurve | null;
    readonly begin: readonly number[];
    readonly finish: readonly number[];
}

function readVectorBlend(value: unknown, axes: readonly string[]): MvVectorBlend {
    const stored = (value ?? {}) as { blendType?: unknown; blendCurve?: MvAnimationCurve | null; beginValue?: Record<string, unknown>; endValue?: Record<string, unknown> };
    return {
        constant: !stored.blendType, curve: parseCurve(stored.blendCurve),
        begin: axes.map(axis => numberOf(stored.beginValue?.[axis])), finish: axes.map(axis => numberOf(stored.endValue?.[axis])),
    };
}

/** Sets `out` to the numbers of `blend` at `time`, for a clip that plays from `start` to `end`: each as `floatBlendAt` has a number. */
export function vectorBlendAt(out: Float32Array, blend: MvVectorBlend, start: number, end: number, time: number): Float32Array {
    const share = blendShare(blend, start, end, time);
    for (let i = 0; i < blend.begin.length; i++) out[i] = fround(blend.begin[i] + fround(fround(blend.finish[i] - blend.begin[i]) * share));
    return out;
}

/** A clip of a water surface track (`WaterSurfaceClip`): what it gives the water of the stage while it plays. */
export interface MvWaterSurface {
    readonly start: number;
    readonly end: number;
    readonly smoothness: MvFloatBlend;
    readonly distortionPower: MvFloatBlend;
    readonly distortionDistance: MvFloatBlend;
    /** How fast the waves move, along the two axes of the texture. */
    readonly waveMoveSpeed: MvVectorBlend;
    readonly waveNoiseSize: MvVectorBlend;
    readonly normalNoiseSize: MvVectorBlend;
    readonly normalPower: MvFloatBlend;
    readonly brightness: MvFloatBlend;
    /** The way the light that brightens the waves comes from, in Unity's world. */
    readonly lightDir: MvVectorBlend;
    readonly useSecondaryNormal: boolean;
    /** Whether the waves spread in rings around `polarCenterPos`, a point of the plane in Unity's x and z. */
    readonly usePolarUV: boolean;
    readonly polarCenterPos: MvVectorBlend;
    readonly radialScale: MvFloatBlend;
    readonly radialSpreadSpeed: MvFloatBlend;
    readonly rotationSpeed: MvFloatBlend;
    readonly polarCenterMaskSize: MvFloatBlend;
    readonly polarCenterMaskFade: MvFloatBlend;
}

export function readWaterSurface(clip: MvTimelineClip): MvWaterSurface {
    const fields = clip.asset?.fields ?? {};
    const float = (name: string): MvFloatBlend => readFloatBlend(fields[name]);
    const flag = (name: string): boolean => !!(fields[name] as { param?: unknown } | undefined)?.param;
    const xy = (name: string): MvVectorBlend => readVectorBlend(fields[name], ["x", "y"]);
    return {
        start: clip.start, end: clip.end,
        smoothness: float("_smoothness"), distortionPower: float("_distortionPower"), distortionDistance: float("_distortionDistance"),
        waveMoveSpeed: xy("_waveMoveSpeed"), waveNoiseSize: xy("_waveNoiseSize"), normalNoiseSize: xy("_normalNoiseSize"),
        normalPower: float("_normalPower"), brightness: float("_brightness"), lightDir: readVectorBlend(fields._lightDir, ["x", "y", "z"]),
        useSecondaryNormal: flag("_useSecondaryNormal"), usePolarUV: flag("_usePolarUV"), polarCenterPos: xy("_polarCenterPos"),
        radialScale: float("_radialScale"), radialSpreadSpeed: float("_radialSpreadSpeed"), rotationSpeed: float("_rotationSpeed"),
        polarCenterMaskSize: float("_polarCenterMaskSize"), polarCenterMaskFade: float("_polarCenterMaskFade"),
    };
}
