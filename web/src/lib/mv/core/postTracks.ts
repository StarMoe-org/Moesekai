/**
 * The tracks of the camera's timeline that set the game's post-processing (`postEffect.ts`), as
 * far as one moment of the video goes.
 *
 * All but the track of the colour look-ups work alike. A track sets one thing, which the track
 * itself names (`m_ParamType`): the strength of the glow, say, while another track of the same
 * class sets how far it reaches. Its clips do not mix: the one that weighs most is the clip of
 * the moment, and gives the value. In a moment none of its clips plays, the track writes what
 * switches its effect off, where the game has it do so, and otherwise leaves what its last clip
 * wrote. The game has every track without a clip write first and then every track with one, in
 * the order of the tracks; the player keeps to that (`off`, then `on`).
 *
 * A value of a clip is a number, a point or a colour that stays, or goes from one to another over
 * the clip.
 *
 * The clips of the look-up track do mix: the clip that plays is the look-up the picture comes
 * from, and one that plays with it the look-up it goes to, each as strong as its clip weighs.
 */
import type { MvAnimationCurve, MvObject } from "@/types/mv";
import { parseCurve, type MvCurve } from "./curve.ts";
import {
    MV_BLUR_DIRECTIONAL, MV_BLUR_RADIAL, MV_CHROMATIC_FULL_SCREEN, MV_CHROMATIC_LATERAL, type MvLut, type MvLutSetting, type MvPostEffect,
} from "./postEffect.ts";
import type { MvTimelineClip, MvTrack } from "./timeline.ts";
import { blendShare } from "./tracks.ts";

/** The class of the track of the colour look-ups, as `MvTrack.type` has it. */
export const MV_TRACK_LUT = "LutTrack";

const fround = Math.fround;

/** The members a value of a clip is stored under, by its kind; none for a number. */
const NUMBER: readonly string[] = [];
const POINT: readonly string[] = ["x", "y"];
const COLOR: readonly string[] = ["r", "g", "b", "a"];
const RGB: readonly string[] = ["r", "g", "b"];

/** A value of a clip: where it starts and where it ends, its numbers in order. */
interface Blend {
    readonly constant: boolean;
    readonly curve: MvCurve | null;
    readonly begin: readonly number[];
    readonly finish: readonly number[];
}

/** One clip of a track: when it plays, and its asset. */
interface Clip {
    readonly start: number;
    readonly end: number;
    readonly fields: Record<string, unknown>;
    /** The values read so far, by field. */
    readonly blends: Map<string, Blend>;
}

const numberOf = (value: unknown): number => (typeof value === "number" ? value : typeof value === "boolean" ? Number(value) : 0);

function numbersOf(value: unknown, members: readonly string[]): number[] {
    if (members.length === 0) return [numberOf(value)];
    const stored = (value ?? {}) as Record<string, unknown>;
    return members.map(member => numberOf(stored[member]));
}

function blendOf(clip: Clip, field: string, members: readonly string[]): Blend {
    let blend = clip.blends.get(field);
    if (!blend) {
        const stored = (clip.fields[field] ?? {}) as { blendType?: unknown; blendCurve?: MvAnimationCurve | null; beginValue?: unknown; endValue?: unknown };
        blend = { constant: !stored.blendType, curve: parseCurve(stored.blendCurve), begin: numbersOf(stored.beginValue, members), finish: numbersOf(stored.endValue, members) };
        clip.blends.set(field, blend);
    }
    return blend;
}

/** The numbers of the value `field` of `clip` at `time`, into `out`. */
function valueAt(clip: Clip, field: string, members: readonly string[], time: number, out: number[]): void {
    const blend = blendOf(clip, field, members);
    const share = blendShare(blend, clip.start, clip.end, time);
    for (let i = 0; i < blend.begin.length; i++) {
        out[i] = share === 0 ? blend.begin[i] : fround(blend.begin[i] + fround(fround(blend.finish[i] - blend.begin[i]) * share));
    }
}

/** Writes `values` over the numbers of `target`. */
function put(target: number[], ...values: number[]): void {
    for (let i = 0; i < values.length; i++) target[i] = values[i];
}

const one = [0];
const numberAt = (clip: Clip, field: string, time: number): number => {
    valueAt(clip, field, NUMBER, time, one);
    return one[0];
};

/** A switch or a choice of a clip (`ReferenceBoolParam`, `ReferenceEnumParam`), as a number. */
const paramOf = (clip: Clip, field: string): number => numberOf((clip.fields[field] as { param?: unknown } | undefined)?.param);

/** What a class of track does with the settings. */
interface Kind {
    /** What a track that sets `param` writes in a moment none of its clips plays. */
    off(effect: MvPostEffect, param: number): void;
    /** What it writes while `clip` is the clip of the moment. */
    on(effect: MvPostEffect, param: number, clip: Clip, time: number): void;
    /** Whether, in a moment without a clip, the settings keep what the last clip of such a track wrote: `off` writes nothing of it, or not all. */
    kept?(param: number): boolean;
}

const point = [0, 0];

const KINDS: Readonly<Record<string, Kind>> = {
    SekaiDofTrack: {
        off(effect, param) {
            if (param === 0) effect.aperture = 32;
            else if (param === 1) effect.focalLength = 0;
            else if (param === 2) effect.disableForeBokeh = false;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.aperture = numberAt(clip, "aperture", time);
            else if (param === 1) effect.focalLength = numberAt(clip, "focalLength", time);
            // Whatever the clip says: a clip on such a track is what keeps the foreground sharp.
            else if (param === 2) effect.disableForeBokeh = true;
        },
    },
    // The game reads this track and does nothing with it.
    LegacyDofTrack: { off() {}, on() {} },
    LightOverlayTrack: {
        off(effect, param) {
            if (param === 0) put(effect.brightColor, 0.5, 0.5, 0.5, 1);
            else if (param === 1) put(effect.darkColor, 0.5, 0.5, 0.5, 1);
        },
        on(effect, param, clip, time) {
            if (param === 0) valueAt(clip, "brightColor", COLOR, time, effect.brightColor);
            else if (param === 1) valueAt(clip, "darkColor", COLOR, time, effect.darkColor);
            else if (param === 2) valueAt(clip, "brightPosition", POINT, time, effect.brightPosition);
            else if (param === 3) valueAt(clip, "darkPosition", POINT, time, effect.darkPosition);
        },
        kept: param => param === 2 || param === 3,
    },
    // Up to three tracks, all of which write the one light.
    IncidentLightTrack: {
        off(effect) {
            effect.incidentType = 0;
            put(effect.incidentColor, 0, 0, 0, 1);
            put(effect.incidentPosition, 0, 0);
            effect.incidentLength = 0;
        },
        on(effect, _param, clip, time) {
            effect.incidentType = paramOf(clip, "incidentLightType");
            valueAt(clip, "incidentLightColor", COLOR, time, effect.incidentColor);
            valueAt(clip, "incidentLightPosition", POINT, time, effect.incidentPosition);
            effect.incidentLength = numberAt(clip, "incidentLightLength", time);
        },
    },
    LegacyBloomTrack: {
        off(effect, param) {
            if (param === 0) effect.bloomNewBlend = false;
            // Not none: the game has a glow of half its full strength where the track has no clip.
            else if (param === 1) effect.bloomIntensity = 0.5;
            else if (param === 2) effect.bloomScatter = 2;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.bloomNewBlend = paramOf(clip, "newBloomBlend") !== 0;
            else if (param === 1) effect.bloomIntensity = numberAt(clip, "intensity", time);
            else if (param === 2) effect.bloomScatter = numberAt(clip, "scatter", time);
        },
    },
    DirectionalBlurTrack: {
        off(effect, param) {
            if (param === 0) {
                effect.blurType = MV_BLUR_DIRECTIONAL;
                effect.blurStrength = 0;
                effect.blurDirection = 0;
            } else if (param === 1) {
                effect.blurType = MV_BLUR_RADIAL;
                effect.blurStrength = 0;
                put(effect.blurCenter, 0, 0);
            }
        },
        on(effect, param, clip, time) {
            if (param === 0) {
                effect.blurType = MV_BLUR_DIRECTIONAL;
                effect.blurStrength = numberAt(clip, "directionalBlurStrength", time);
                effect.blurDirection = numberAt(clip, "directionalBlurDirection", time);
            } else if (param === 1) {
                effect.blurType = MV_BLUR_RADIAL;
                effect.blurStrength = numberAt(clip, "radialBlurStrength", time);
                valueAt(clip, "radialBlurCenterPosition", POINT, time, effect.blurCenter);
            }
        },
    },
    VignetteTrack: {
        off(effect) {
            effect.vignetteIntensity = 0;
        },
        on(effect, param, clip, time) {
            if (param !== 0) return;
            valueAt(clip, "color", RGB, time, effect.vignetteColor);
            effect.vignetteCenter[0] = numberAt(clip, "centerX", time);
            effect.vignetteCenter[1] = numberAt(clip, "centerY", time);
            effect.vignetteIntensity = numberAt(clip, "intensity", time);
            effect.vignetteSmoothness = numberAt(clip, "smoothness", time);
            effect.vignetteRoundness = numberAt(clip, "roundness", time);
        },
    },
    FadeOutTrack: {
        off(effect, param) {
            if (param === 0) effect.fadeOut = 0.5;
            else if (param === 1) effect.fadeOutLerp = 0.5;
            else if (param === 2) effect.fadeOutBeforeProp = 0.5;
            else if (param === 3) effect.fadeOutBeforePropLerp = 0.5;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.fadeOut = numberAt(clip, "fadeOut", time);
            else if (param === 1) effect.fadeOutLerp = numberAt(clip, "fadeOutLerp", time);
            else if (param === 2) effect.fadeOutBeforeProp = numberAt(clip, "fadeOutBeforeProp", time);
            else if (param === 3) effect.fadeOutBeforePropLerp = numberAt(clip, "fadeOutBeforePropLerp", time);
        },
    },
    SaturationBlurTrack: {
        off(effect, param) {
            if (param === 1) effect.satAlpha = 0;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.sat = numberAt(clip, "sat", time);
            else if (param === 1) effect.satAlpha = numberAt(clip, "satAlpha", time);
        },
        kept: param => param === 0,
    },
    ScreenDistortionTrack: {
        // Whatever the track sets: none of them leaves the ripple on.
        off(effect) {
            effect.distortionIntensity = 0;
            effect.distortionNoise = false;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.distortionIntensity = numberAt(clip, "intensity", time);
            else if (param === 1) effect.distortionScale = numberAt(clip, "scale", time);
            else if (param === 2) effect.distortionOffset = numberAt(clip, "offset", time);
            else if (param === 3) {
                effect.distortionNoise = paramOf(clip, "useNoiseTexture") !== 0;
                valueAt(clip, "noiseTextureScale", POINT, time, effect.distortionNoiseScale);
                valueAt(clip, "noiseUVScrollSpeed", POINT, time, effect.distortionNoiseSpeed);
                effect.distortionTime = fround(time);
            }
        },
        kept: param => param === 1 || param === 2,
    },
    SaturationTrack: {
        off(effect, param) {
            if (param === 0) effect.saturation = 1;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.saturation = numberAt(clip, "saturation", time);
        },
    },
    ChromaticAberrationTrack: {
        off(effect, param) {
            if (param === 0) {
                effect.chromaticType = MV_CHROMATIC_FULL_SCREEN;
                for (const offset of [effect.chromaticOffsetR, effect.chromaticOffsetG, effect.chromaticOffsetB]) put(offset, 0, 0);
            } else if (param === 1) {
                effect.chromaticType = MV_CHROMATIC_LATERAL;
                put(effect.chromaticScale, 0, 0, 0);
            }
        },
        on(effect, param, clip, time) {
            const offsets = [effect.chromaticOffsetR, effect.chromaticOffsetG, effect.chromaticOffsetB];
            if (param === 0) {
                effect.chromaticType = MV_CHROMATIC_FULL_SCREEN;
                // A tenth of what the clip says.
                ["_offsetR", "_offsetG", "_offsetB"].forEach((field, i) => {
                    valueAt(clip, field, POINT, time, point);
                    put(offsets[i], fround(point[0] * fround(0.1)), fround(point[1] * fround(0.1)));
                });
                put(effect.chromaticScale, 0, 0, 0);
            } else if (param === 1) {
                effect.chromaticType = MV_CHROMATIC_LATERAL;
                for (const offset of offsets) put(offset, 0, 0);
                put(effect.chromaticScale, numberAt(clip, "_scaleR", time), numberAt(clip, "_scaleG", time), numberAt(clip, "_scaleB", time));
            }
        },
    },
    SolarizationTrack: {
        off(effect, param) {
            if (param === 0) effect.solarization = 0;
        },
        on(effect, param, clip, time) {
            if (param === 0) effect.solarization = numberAt(clip, "solarization", time);
        },
    },
    MainCameraUvScrollTrack: {
        off(effect, param) {
            if (param !== 0) return;
            put(effect.uvScrollOffset, 0, 0);
            effect.uvScrollWrap = 0;
            effect.uvScrollScreen = false;
        },
        on(effect, param, clip, time) {
            if (param !== 0) return;
            valueAt(clip, "scrollOffset", POINT, time, effect.uvScrollOffset);
            effect.uvScrollWrap = paramOf(clip, "wrapMode");
            effect.uvScrollScreen = paramOf(clip, "applyToScreenPos") !== 0;
        },
    },
};

/** Whether the tracks of class `type` set the game's post-processing, the track of the colour look-ups aside. */
export function isPostTrack(type: string): boolean {
    return Object.hasOwn(KINDS, type);
}

/** One track that sets something of the game's post-processing. */
export class MvPostTrack {
    private readonly kind: Kind;
    /** What of its class's settings the track sets (`m_ParamType`). */
    private readonly param: number;
    /** The clips, in the order of the inputs of the track's mixer. */
    private readonly clips: Clip[];

    /** For a track whose class `isPostTrack`; `clips` are the inputs of its mixer, in order. */
    constructor(track: MvTrack, clips: readonly MvTimelineClip[]) {
        this.kind = KINDS[track.type];
        this.param = numberOf(track.fields.m_ParamType);
        this.clips = clips.map(clip => ({ start: clip.start, end: clip.end, fields: clip.asset?.fields ?? {}, blends: new Map() }));
    }

    /**
     * What the track writes at `time` when none of its clips plays. Where the game then leaves
     * what the last clip wrote, that is what the clip that ended last says at its end, so that a
     * moment is the same however the playback came to it.
     */
    off(effect: MvPostEffect, time: number): void {
        this.kind.off(effect, this.param);
        if (!this.kind.kept?.(this.param)) return;
        let last: Clip | null = null;
        for (const clip of this.clips) if (clip.end <= time && (!last || clip.end > last.end)) last = clip;
        if (last) this.kind.on(effect, this.param, last, last.end);
    }

    /** What the track writes at `time` while the clip of the moment is input `input` of its mixer. */
    on(effect: MvPostEffect, input: number, time: number): void {
        this.kind.on(effect, this.param, this.clips[input], time);
    }
}

/** A colour look-up as a timeline stores it: a `Texture3D` whose texels are a member of the timeline's asset. */
export interface MvLutImage {
    /** The member that holds the texels, and what names the texture among all of them. */
    member: string;
    key: string;
    /** The texels along each side. */
    size: number;
    /** Whether a channel is a half float; a byte otherwise. */
    half: boolean;
    /** Whether a texel is read as it is, not as a mix of those around it. */
    nearest: boolean;
}

/** Unity's `GraphicsFormat` for four bytes and for four half floats a texel. */
const FORMAT_RGBA8 = 8;
const FORMAT_RGBA16F = 48;

/**
 * Reads a `Texture3D` of a timeline as a colour look-up; a string that says why not for one that
 * is not a cube of a format the player reads, or has no texels.
 */
export function readLutImage(object: MvObject | null | undefined): MvLutImage | string {
    const fields = object?.class === "Texture3D" ? object.fields : undefined;
    if (!fields) return "not a Texture3D";
    const size = numberOf(fields.m_Width), format = numberOf(fields.m_Format);
    if (size < 1 || numberOf(fields.m_Height) !== size || numberOf(fields.m_Depth) !== size) return `not a cube: ${fields.m_Width}x${fields.m_Height}x${fields.m_Depth}`;
    if (format !== FORMAT_RGBA8 && format !== FORMAT_RGBA16F) return `format ${format}`;
    const bytes = (fields["image data"] as { $bytes?: { member?: unknown; sha256?: unknown; size?: unknown } } | undefined)?.$bytes;
    if (typeof bytes?.member !== "string" || typeof bytes.sha256 !== "string") return "no texels";
    const half = format === FORMAT_RGBA16F;
    if (bytes.size !== size ** 3 * (half ? 8 : 4)) return `${bytes.size} bytes of texels`;
    return { member: bytes.member, key: bytes.sha256, size, half, nearest: numberOf((fields.m_TextureSettings as { m_FilterMode?: unknown } | undefined)?.m_FilterMode) === 0 };
}

/** One clip of the look-up track. */
export interface MvLutClip {
    readonly start: number;
    readonly duration: number;
    /** The object of the timeline's document that is its texture; -1 for a clip without one. */
    readonly texture: number;
    /** Its look-up, once it is read; null until then, and for one the player cannot read. */
    lut: MvLut | null;
    /** Whether the look-up is in full everywhere; otherwise from none at `nonPoint` to full at `point`. */
    readonly whole: boolean;
    readonly point: readonly [number, number];
    readonly nonPoint: readonly [number, number];
}

/** Reads a clip of the look-up track. */
export function readLutClip(clip: MvTimelineClip): MvLutClip {
    const template = (clip.asset?.fields?.template ?? {}) as { texture3D?: { $ref?: unknown } | null; isWholeLut?: unknown; lutPosition?: unknown; nonLutPosition?: unknown };
    const reference = template.texture3D?.$ref;
    const at = (value: unknown): [number, number] => numbersOf(value, POINT) as [number, number];
    return {
        start: clip.start, duration: clip.duration, texture: typeof reference === "number" ? reference : -1, lut: null,
        whole: !!template.isWholeLut, point: at(template.lutPosition), nonPoint: at(template.nonLutPosition),
    };
}

/** Where the game puts the two ends of a look-up that is in full everywhere: off the picture. */
const WHOLE_POINT = 2;
const WHOLE_NON_POINT = 3;

function lutOf(setting: MvLutSetting, clip: MvLutClip, weight: number): void {
    setting.lut = clip.lut;
    setting.blend = weight;
    setting.point[0] = setting.point[1] = WHOLE_POINT;
    setting.nonPoint[0] = setting.nonPoint[1] = WHOLE_NON_POINT;
    if (!clip.whole) {
        [setting.point[0], setting.point[1]] = clip.point;
        [setting.nonPoint[0], setting.nonPoint[1]] = clip.nonPoint;
    }
}

/**
 * What the look-up track says at `time`: of its clips, the inputs of its mixer with the weights
 * `weights`, the first that `time` lies in, its ends included, is the look-up the picture comes
 * from, and the second the one it goes to. Neither while `time` lies in none.
 */
export function applyLutTrack(effect: MvPostEffect, clips: readonly MvLutClip[], weights: ArrayLike<number>, time: number): void {
    let found = 0;
    for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        const played = fround((time - clip.start) / clip.duration);
        if (!(played >= 0 && played <= 1)) continue;
        if (found === 0) {
            lutOf(effect.frontLut, clip, weights[i]);
            effect.backLut.reset();
        } else if (found === 1) {
            lutOf(effect.backLut, clip, weights[i]);
        }
        found++;
    }
    if (found === 0) {
        effect.frontLut.lut = effect.backLut.lut = null;
        effect.frontLut.blend = effect.backLut.blend = 0;
    }
}
