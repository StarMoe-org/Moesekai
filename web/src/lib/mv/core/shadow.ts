/**
 * The shadows of the performers on the floor, as far as their numbers go: the game's
 * `CharacterShadowController`, `CharacterCrossShadow`, `CharacterDirectionalShadow` and its
 * `CharacterShadowTrack`.
 *
 * Each toe of a performer has two shadows, squares of the floor drawn a little above it. The
 * cross is a blurred X right below the toe, and every video has it. The other is cast away from
 * the shadow's light, and replaces the cross while a clip of the performer's shadow track plays.
 * Both fade as the toe rises.
 *
 * Positions are Unity's. Nothing here touches a scene: that is `shadow.ts`'s.
 */
import type { MvColor } from "./material.ts";
import { heaviestInput } from "./tracks.ts";
import type { MvMixer } from "./director.ts";
import type { MvTimelineClip } from "./timeline.ts";

/** The bones the game finds the toes by, below the root of a performer, in the order of its shadows. */
export const MV_SHADOW_TOES = ["Left_Toe", "Right_Toe"] as const;
/** How far above the floor each shadow is drawn. */
export const MV_CROSS_SHADOW_FLOOR = 0.015;
export const MV_DIRECTIONAL_SHADOW_FLOOR = 0.01;
/** The class of the track. */
export const MV_TRACK_CHARACTER_SHADOW = "CharacterShadowTrack";

/** From how high above where it fades from a toe casts no shadow, in metres. */
const INVISIBLE_HEIGHT = 0.2;

/** The names the game gives the nodes of the shadows of the performer at `formation`, below the performer's root. */
export function shadowPaths(formation: number): { root: string; toes: Array<{ toe: string; cross: string; directional: string }> } {
    const root = `CharacterShadow${formation}`;
    return {
        root,
        toes: MV_SHADOW_TOES.map(name => ({ toe: `${root}/${name}`, cross: `${root}/${name}/CharacterCrossShadow`, directional: `${root}/${name}/CharacterDirectionalShadow` })),
    };
}

/**
 * How much of a shadow shows with the toe `height` above where it starts to fade: all of it
 * there and below, none from 0.2 metres up.
 */
export function shadowFade(height: number): number {
    const lifted = height / INVISIBLE_HEIGHT;
    // Unity's `Mathf.Min`, which gives the second where the first is not a number.
    return lifted < 0 ? 1 : 1 - (lifted < 1 ? lifted : 1);
}

/** Where a shadow cast away from a light lies: its middle on the floor, and the way it points along the floor. */
export interface MvShadowPlace {
    x: number;
    z: number;
    forwardX: number;
    forwardZ: number;
}

/**
 * Where the shadow cast from a toe at `toe` lies, away from a light at `light` (its x and z; null
 * without one). Unless `adjust`, the shadow is pushed further along the light the higher the toe
 * is: by `length`, the length of the shadow, times the toe's height above the floor over
 * `figure`, the height of the performer with its shoes.
 */
export function directionalShadowPlace(
    toe: readonly [number, number, number], light: readonly [number, number] | null, length: number, adjust: boolean, figure: number,
): MvShadowPlace {
    let forwardX = 0, forwardZ = 1;
    if (light) {
        const dx = toe[0] - light[0], dz = toe[2] - light[1];
        const distance = Math.sqrt(dz * dz + dx * dx);
        // A toe right at the light: the game turns the shadow to nowhere, which leaves it as it was turned.
        if (distance > 1e-5) {
            forwardX = dx / distance;
            forwardZ = dz / distance;
        }
    }
    if (adjust) return { x: toe[0], z: toe[2], forwardX, forwardZ };
    const reach = length * ((toe[1] - MV_DIRECTIONAL_SHADOW_FLOOR) / figure);
    return { x: toe[0] + forwardX * reach, z: toe[2] + forwardZ * reach, forwardX, forwardZ };
}

/** One clip of a shadow track: the size and the colour of the shadow, and its material. */
export interface MvShadowClip {
    readonly start: number;
    readonly end: number;
    readonly width: number;
    readonly height: number;
    readonly color: MvColor;
    /** The object of the timeline's document that is the material of the shadow; -1 for none. */
    readonly material: number;
    readonly adjust: boolean;
}

const numberOf = (value: unknown, fallback: number): number => (typeof value === "number" ? value : fallback);

/** Reads a clip of a shadow track (`CharacterShadowClip`); what it lacks is the game's default. */
export function readShadowClip(clip: MvTimelineClip): MvShadowClip {
    const data = ((clip.asset?.fields?.template as { data?: Record<string, unknown> } | undefined)?.data ?? {}) as Record<string, unknown>;
    const color = (data.color ?? {}) as Record<string, unknown>;
    const material = (data.material as { $ref?: unknown } | null | undefined)?.$ref;
    return {
        start: clip.start, end: clip.end,
        width: numberOf(data.width, 1), height: numberOf(data.height, 1),
        color: [numberOf(color.r, 0), numberOf(color.g, 0), numberOf(color.b, 0), numberOf(color.a, 1)],
        material: typeof material === "number" ? material : -1,
        adjust: !!data.isAdjustShadow,
    };
}

/** What a shadow track says at one time (`CharacterShadowMixerBehaviour`). */
export interface MvShadowMix {
    /** Whether a clip plays: the shadows are cast from the light, not crosses. */
    directional: boolean;
    width: number;
    height: number;
    color: [number, number, number, number];
    /** As the clip that weighs most says. */
    adjust: boolean;
    /** The clip that started last at or before `time`, whose material the shadows keep from its start on; -1 before the first. */
    started: number;
}

/**
 * What the shadow track of `clips`, mixed by `mixer`, says at `time`: the sizes and the colours
 * of the clips added by their weights, which outside a clip are none. A clip plays from its start
 * to its end, both included.
 */
export function shadowMix(clips: readonly MvShadowClip[], mixer: MvMixer, time: number): MvShadowMix {
    const mix: MvShadowMix = { directional: false, width: 0, height: 0, color: [0, 0, 0, 0], adjust: false, started: -1 };
    const current = heaviestInput(mixer);
    clips.forEach((clip, input) => {
        if (clip.start <= time && clip.end >= time) mix.directional = true;
        if (clip.start <= time && (mix.started < 0 || clip.start >= clips[mix.started].start)) mix.started = input;
        const weight = mixer.weights[input] ?? 0;
        mix.width += clip.width * weight;
        mix.height += clip.height * weight;
        for (let i = 0; i < 4; i++) mix.color[i] += clip.color[i] * weight;
        if (input === current) mix.adjust = clip.adjust;
    });
    return mix;
}

/**
 * The alpha of a cast shadow: that of its colour, faded as the toe rises above where it stood
 * when the performer was set up (`initial`) where the track says so.
 */
export function directionalShadowAlpha(alpha: number, fade: boolean, toe: number, initial: number): number {
    return fade ? alpha * shadowFade(toe - initial) : alpha;
}
