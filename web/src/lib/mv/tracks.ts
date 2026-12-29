/**
 * The game's own tracks for the performers of a video, on the stage: each handler here brings
 * what its track says at the time of its timeline (`core/tracks.ts`) to the performers.
 *
 * The game runs these tracks after the scripts of a frame and before its animation, in the order
 * of the timelines and of their tracks. Who is seen is put together anew for every moment:
 *
 * 1. every performer is as it was put on the stage, there or waiting out of sight;
 * 2. the tracks that hide a performer or a part of it;
 * 3. the tracks that fill a position hide whom they keep out of sight;
 * 4. in the order of the tracks, the tracks that fill a position show whom they have put there,
 *    and the tracks of what is worn on the head show or hide it;
 * 5. the animation that follows may switch single meshes and nodes (`binding.ts`).
 *
 * The other tracks do not touch one another's work, and come after. So do the tracks of the
 * camera's timeline that set the game's post-processing, whose handlers are here as well.
 */
import type * as THREE from "three";
import type { MvCharacter } from "./character.ts";
import { MvDirector, activationOf, type MvMixer, type MvOutputState } from "./core/director.ts";
import { MV_MATERIAL_TYPES } from "./core/material.ts";
import { readMusicItemScaleOverride, readMusicItemUvScroll, type MvMusicItemUvScroll } from "./core/musicItem.ts";
import { readShadowClip, shadowMix, type MvShadowClip } from "./core/shadow.ts";
import { MvPostEffect } from "./core/postEffect.ts";
import { applyLutTrack, readLutClip, type MvLutClip, type MvPostTrack } from "./core/postTracks.ts";
import type { MvTimelineClip } from "./core/timeline.ts";
import {
    MV_MESH_OFF_ALL, MV_MESH_OFF_BODY, MV_MESH_OFF_FACE, MV_MESH_OFF_HAIR, accessoryShown, clipAt, clipPlaying, drawCameras,
    floatBlendAt, heaviestInput, heightOverrideAt, heightOverrideRatio, meshOffState, overrideStandIn, partsAmbientColor, readPartsAmbient, readSpringControl,
    readWaterSurface, springSlowScale, vectorBlendAt, type MvFloatBlend, type MvOverride, type MvPartsAmbient, type MvSpringControl, type MvWaterSurface,
} from "./core/tracks.ts";
import { mvViewsOf } from "./core/view.ts";
import type { MvDrawRenderer } from "./draw.ts";
import { MvMaterialOverrides } from "./material.ts";
import type { MvMaterial } from "./material.ts";
import { MvUber } from "./post/uber.ts";
import type { MvCharacterShadows } from "./shadow.ts";

/** What a track does on the stage at the time its timeline was last evaluated at. */
export interface MvTrackHandler {
    apply(): void;
}

/** The positions of a video on the stage. */
export class MvPositions {
    /** The performer of each position; null for a position nobody stands on the stage for. */
    readonly performers: ReadonlyArray<MvCharacter | null>;
    /** Whom the tracks of each position animate at the moment: its own performer, unless a track has put another there. */
    readonly holders: Array<MvCharacter | null>;
    /** Whom the camera takes for the performer of each position, as a position; -1 for its own. */
    readonly standIns: Int32Array;

    constructor(performers: ReadonlyArray<MvCharacter | null>) {
        this.performers = performers;
        this.holders = [...performers];
        this.standIns = new Int32Array(performers.length).fill(-1);
    }

    /** Starts a moment: every position has its own performer, until a track says otherwise. */
    reset(): void {
        for (let i = 0; i < this.holders.length; i++) this.holders[i] = this.performers[i];
    }
}

/**
 * A track that fills a position (`CharacterOverrideTrack`). While a clip of it plays, the
 * performer the clip names stands where the clip says, takes the lights of the position and is
 * animated by the position's tracks; otherwise nobody is seen there. A performer it has had
 * there stays out of sight afterwards, in the pose it was left in.
 */
export class MvOverrideHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly override: MvOverride;
    private readonly positions: MvPositions;

    constructor(director: MvDirector, override: MvOverride, positions: MvPositions) {
        this.director = director;
        this.override = override;
        this.positions = positions;
    }

    /** Hides whom the track keeps out of sight: the performer of its position, and every other it has had there. */
    clear(): void {
        const { override, positions } = this;
        const time = this.director.time;
        positions.performers[override.formation]?.show(false);
        for (const guest of override.guests) if (guest.since <= time) positions.performers[guest.performer]?.show(false);
    }

    apply(): void {
        const { override, positions } = this;
        const time = this.director.time;
        if (override.formation < positions.standIns.length) positions.standIns[override.formation] = overrideStandIn(override, time);
        const clip = clipAt(override.clips, time);
        const performer = clip && clip.performer >= 0 ? positions.performers[clip.performer] ?? null : null;
        if (!clip || !performer) return;
        positions.holders[override.formation] = performer;
        performer.place(override.formation, override.index);
        performer.stand(clip.position[0], clip.position[1], clip.position[2]);
        performer.show(!clip.hidden);
    }
}

/** The part of a performer each state of a mesh-off track hides, by the name of its node. */
const HIDDEN_PART: Readonly<Record<number, string>> = { [MV_MESH_OFF_BODY]: "Body", [MV_MESH_OFF_FACE]: "Face", [MV_MESH_OFF_HAIR]: "Hair" };

/**
 * A track that hides a performer or a part of it (`CharacterMeshOffTrack`). The game leaves a
 * part hidden that a clip before hid, where two clips follow one another without a gap; the
 * videos only ever hide the whole performer, where that makes no difference.
 */
export class MvMeshOffHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly mixer: MvMixer;
    private readonly character: MvCharacter;

    constructor(director: MvDirector, mixer: MvMixer, character: MvCharacter) {
        this.director = director;
        this.mixer = mixer;
        this.character = character;
    }

    apply(): void {
        const state = meshOffState(this.mixer, this.director.time);
        if (state === null) return;
        this.character.show(state !== MV_MESH_OFF_ALL);
        const part = HIDDEN_PART[state];
        const hidden = part ? this.character.part(part) : null;
        if (hidden) hidden.enabled = false;
    }
}

/** A track that shows what a performer wears on its head while one of its clips plays (`AccessoryActiveTrack`). */
export class MvAccessoryHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly clips: readonly MvTimelineClip[];
    private readonly character: MvCharacter;

    constructor(director: MvDirector, clips: readonly MvTimelineClip[], character: MvCharacter) {
        this.director = director;
        this.clips = clips;
        this.character = character;
    }

    apply(): void {
        const shown = accessoryShown(this.clips, this.director.time);
        for (const renderer of this.character.headWear) renderer.enabled = shown;
    }
}

/** A track that takes the lift of the shoes from a performer while one of its clips plays (`CharacterHeelOffsetOffTrack`). */
export class MvHeelOffHandler implements MvTrackHandler {
    private readonly mixer: MvMixer;
    private readonly character: MvCharacter;

    constructor(mixer: MvMixer, character: MvCharacter) {
        this.mixer = mixer;
        this.character = character;
    }

    apply(): void {
        this.character.lift(clipPlaying(this.mixer) === null);
    }
}

/**
 * A track that gives a height to whoever has the tracks of a position (`CharacterHeightOverrideTrack`).
 * What holds the clothes to the body and the lengths of what swings are scaled by the same
 * measure (`MvCharacter.stretch`).
 */
export class MvHeightHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly clips: readonly MvTimelineClip[];
    private readonly positions: MvPositions;
    private readonly formation: number;
    /** The performer the track scaled last. */
    private scaled: MvCharacter | null = null;

    /** `formation` is the position whose tracks the track is one of. */
    constructor(director: MvDirector, clips: readonly MvTimelineClip[], positions: MvPositions, formation: number) {
        this.director = director;
        this.clips = clips;
        this.positions = positions;
        this.formation = formation;
    }

    apply(): void {
        const performer = this.positions.holders[this.formation] ?? null;
        if (this.scaled && this.scaled !== performer) this.scaled.stretch(1);
        this.scaled = performer;
        if (!performer) return;
        const height = heightOverrideAt(this.clips, this.director.time);
        performer.stretch(height === null ? 1 : heightOverrideRatio(height, performer.setup.height));
    }
}

/**
 * A track that sets how stiff what swings of a performer is, and how much it is held back as it
 * moves, while one of its clips plays (`SpringBoneControlTrack`). The game has it act only on a
 * performer the video's data marks for it.
 */
export class MvSpringControlHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly controls: readonly MvSpringControl[];
    private readonly character: MvCharacter;

    constructor(director: MvDirector, clips: readonly MvTimelineClip[], character: MvCharacter) {
        this.director = director;
        this.controls = clips.map(readSpringControl);
        this.character = character;
    }

    apply(): void {
        const physics = this.character.physics;
        if (!physics) return;
        const time = this.director.time;
        const control = clipAt(this.controls, time);
        if (!control) {
            physics.control(null, null, null, null);
            return;
        }
        const at = (blend: MvFloatBlend | null): number | null => (blend ? floatBlendAt(blend, control.start, control.end, time) : null);
        physics.control(at(control.hip.stiffness), at(control.hip.drag), at(control.neck.stiffness), at(control.neck.drag));
    }
}

/** A track that has what swings of a performer swing at another pace while one of its clips plays (`SpringBoneSlowTrack`). */
export class MvSpringSlowHandler implements MvTrackHandler {
    private readonly mixer: MvMixer;
    private readonly character: MvCharacter;

    constructor(mixer: MvMixer, character: MvCharacter) {
        this.mixer = mixer;
        this.character = character;
    }

    apply(): void {
        this.character.physics?.slow(springSlowScale(this.mixer));
    }
}

/** A track that leaves a performer out of the mirror image on the floor while a clip of it plays (`CharacterReflectionOffTrack`). */
export class MvReflectionOffHandler implements MvTrackHandler {
    private readonly mixer: MvMixer;
    private readonly character: MvCharacter;

    constructor(mixer: MvMixer, character: MvCharacter) {
        this.mixer = mixer;
        this.character = character;
    }

    apply(): void {
        this.character.reflectionHidden = clipPlaying(this.mixer) !== null;
    }
}

/** A track that leaves the mirror image on the floor out altogether while a clip of it plays (`CharacterReflectionOffAllTrack`). */
export class MvReflectionOffAllHandler implements MvTrackHandler {
    /** Whether the track hides the mirror image at the time it was last applied at. */
    hiding = false;
    private readonly mixer: MvMixer;

    constructor(mixer: MvMixer) {
        this.mixer = mixer;
    }

    apply(): void {
        this.hiding = clipPlaying(this.mixer) !== null;
    }
}

/**
 * A performer's shadow track (`CharacterShadowTrack`): whether its shadows are cast from the
 * light rather than crosses, how large, in which colour and with which material. The material of
 * a clip stays from its start on; `materials` has those that were read, by their objects.
 */
export class MvShadowHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly mixer: MvMixer;
    private readonly shadows: MvCharacterShadows;
    private readonly clips: readonly MvShadowClip[];
    private readonly fade: boolean;
    private readonly materials: ReadonlyMap<number, MvMaterial | null>;

    constructor(director: MvDirector, mixer: MvMixer, shadows: MvCharacterShadows, fade: boolean, materials: ReadonlyMap<number, MvMaterial | null>) {
        this.director = director;
        this.mixer = mixer;
        this.shadows = shadows;
        this.clips = mixer.clips.map(readShadowClip);
        this.fade = fade;
        this.materials = materials;
    }

    apply(): void {
        const mix = shadowMix(this.clips, this.mixer, this.director.time);
        this.shadows.mix = mix;
        this.shadows.fadeCast = this.fade;
        this.shadows.castMaterial = mix.started < 0 ? null : this.materials.get(this.clips[mix.started].material) ?? null;
    }
}

/**
 * A track that has what hangs before the camera drawn with the scene, before the picture's
 * post-processing, while one of its clips plays (`EnablePostEffectToCameraDecorationTrack`): the
 * game looks the clip up by the time.
 */
export class MvDecorationPostHandler implements MvTrackHandler {
    /** Whether a clip of the track plays at the time it was last applied at. */
    playing = false;
    private readonly director: MvDirector;
    private readonly clips: readonly MvTimelineClip[];

    constructor(director: MvDirector, clips: readonly MvTimelineClip[]) {
        this.director = director;
        this.clips = clips;
    }

    apply(): void {
        this.playing = clipAt(this.clips, this.director.time) !== null;
    }
}

/** A track that says which cameras draw a performer (`CharacterDrawCameraSelectTrack`). */
export class MvCameraSelectHandler implements MvTrackHandler {
    private readonly mixer: MvMixer;
    private readonly character: MvCharacter;

    constructor(mixer: MvMixer, character: MvCharacter) {
        this.mixer = mixer;
        this.character = character;
    }

    apply(): void {
        this.character.cameras = mvViewsOf(drawCameras(this.mixer));
    }
}

/**
 * A track that says which cameras draw a part of a stage (`StageObjDrawCameraSelectTrack`): a
 * node, and all that hangs from it.
 */
export class MvStageCameraSelectHandler implements MvTrackHandler {
    private readonly mixer: MvMixer;
    private readonly renderers: readonly MvDrawRenderer[];

    /** `renderers`: those of the node and of what hangs from it. */
    constructor(mixer: MvMixer, renderers: readonly MvDrawRenderer[]) {
        this.mixer = mixer;
        this.renderers = renderers;
    }

    apply(): void {
        const cameras = mvViewsOf(drawCameras(this.mixer));
        for (const renderer of this.renderers) renderer.cameras = cameras;
    }
}

/** The nodes whose materials a parts-ambient track tints: those the game keeps as the parts of a character. */
const TINTED_PARTS = ["Face", "Body", "Hair", "Acc"];
/** What a material that is not tinted has: the colour that changes nothing. */
const UNTINTED: readonly number[] = [1, 1, 1, 1];

/**
 * A track that tints the materials of a performer by their kind (`CharacterPartsAmbientLightTrack`):
 * the shaders read the colour, and with it how it goes over the material's own.
 */
export class MvPartsAmbientHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly mixer: MvMixer;
    private readonly ambients = new Map<MvTimelineClip, MvPartsAmbient>();
    /** The materials of the parts, each with the number of its kind. */
    private readonly materials: Array<{ material: MvMaterial; kind: number }>;
    /** The colour of the clip that plays, and how it goes over a material's own. */
    private readonly tint = [1, 1, 1, 1];

    constructor(director: MvDirector, mixer: MvMixer, character: MvCharacter) {
        this.director = director;
        this.mixer = mixer;
        for (const clip of mixer.clips) this.ambients.set(clip, readPartsAmbient(clip));
        this.materials = TINTED_PARTS.flatMap(name => character.part(name)?.materials ?? [])
            .map(material => ({ material, kind: MV_MATERIAL_TYPES.indexOf(material.type) }));
    }

    apply(): void {
        const clip = clipPlaying(this.mixer);
        const ambient = (clip && this.ambients.get(clip)) ?? null;
        if (ambient) {
            partsAmbientColor(ambient, this.director.time, this.tint);
            this.tint[3] = ambient.mode;
        }
        for (const { material, kind } of this.materials) material.set("_PartsAmbientColor", ambient?.kinds[kind] ? this.tint : UNTINTED);
    }
}

/** A track that has a performer, or what a performer holds, there while one of its clips plays (Unity's `ActivationTrack`). */
export class MvActivationHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly state: MvOutputState;
    private readonly target: { readonly group: THREE.Object3D };
    /** Whether the object was in the scene before the timeline played. */
    private readonly initial: boolean;

    constructor(director: MvDirector, state: MvOutputState, target: { readonly group: THREE.Object3D }) {
        this.director = director;
        this.state = state;
        this.target = target;
        this.initial = target.group.visible;
    }

    apply(): void {
        this.target.group.visible = activationOf(this.state, this.director.ended, this.initial);
    }
}

/** The main texture of an item as it is stored: what a UV-scroll track gives it outside its clips. */
const UNSCROLLED: MvMusicItemUvScroll = { scale: [1, 1], offset: [0, 0] };

/**
 * A track that moves the main texture of what a performer holds (`MusicItemUvScrollTrack`):
 * while one of its clips plays the item's script takes the scale and the offset of that clip, and
 * otherwise those the texture is stored with. The clips do not blend.
 */
export class MvMusicItemUvScrollHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly clips: ReadonlyArray<{ start: number; end: number; scroll: MvMusicItemUvScroll }>;
    private readonly item: MvMusicItemScripted;

    constructor(director: MvDirector, clips: readonly MvTimelineClip[], item: MvMusicItemScripted) {
        this.director = director;
        this.clips = clips.map(clip => ({ start: clip.start, end: clip.end, scroll: readMusicItemUvScroll(clip) }));
        this.item = item;
    }

    apply(): void {
        const clip = clipAt(this.clips, this.director.time);
        if (clip) this.item.scroll(clip.scroll.scale, clip.scroll.offset);
        else this.item.scroll(UNSCROLLED.scale, UNSCROLLED.offset);
    }
}

/**
 * A track that makes what a performer holds larger while one of its clips plays
 * (`MusicItemScaleOverrideTrack`), and gives it its own size back after (`musicItemOverrideScale`).
 */
export class MvMusicItemScaleOverrideHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly clips: ReadonlyArray<{ start: number; end: number; scale: number | null }>;
    private readonly item: MvMusicItemScripted;

    constructor(director: MvDirector, clips: readonly MvTimelineClip[], item: MvMusicItemScripted) {
        this.director = director;
        this.clips = clips.map(clip => ({ start: clip.start, end: clip.end, scale: readMusicItemScaleOverride(clip) }));
        this.item = item;
    }

    apply(): void {
        const clip = clipAt(this.clips, this.director.time);
        // A clip of another class leaves the item as the clip before left it, as the game's mixer does.
        if (!clip) this.item.overrideScale(null);
        else if (clip.scale !== null) this.item.overrideScale(clip.scale);
    }
}

/** What the tracks of an item's own script act on (`components/musicItem.ts`). */
export interface MvMusicItemScripted {
    /** Gives the main texture of the item's materials a scale and an offset. */
    scroll(scale: readonly [number, number], offset: readonly [number, number]): void;
    /** Scales the item as a scale-override clip of `scale` does; null gives it its own size back. */
    overrideScale(scale: number | null): void;
}

/**
 * A track that sets something of the game's post-processing (`core/postTracks.ts`). The game goes
 * over these tracks twice for a moment: first those none of whose clips plays write what switches
 * their effect off (`prepare`), then those with a clip write what it says (`apply`).
 */
export class MvPostTrackHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly mixer: MvMixer;
    private readonly track: MvPostTrack;
    private readonly effect: MvPostEffect;
    /** The input whose clip is the clip of the moment; -1 for none. */
    private input = -1;

    constructor(director: MvDirector, mixer: MvMixer, track: MvPostTrack, effect: MvPostEffect) {
        this.director = director;
        this.mixer = mixer;
        this.track = track;
        this.effect = effect;
    }

    prepare(): void {
        this.input = heaviestInput(this.mixer);
        if (this.input < 0) this.track.off(this.effect, this.director.time);
    }

    apply(): void {
        if (this.input >= 0) this.track.on(this.effect, this.input, this.director.time);
    }
}

/** The track of the colour look-ups. */
export class MvLutHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly mixer: MvMixer;
    private readonly effect: MvPostEffect;
    /** The clips, in the order of the mixer's inputs; the player gives each its look-up once that is read. */
    readonly clips: MvLutClip[];

    constructor(director: MvDirector, mixer: MvMixer, effect: MvPostEffect) {
        this.director = director;
        this.mixer = mixer;
        this.effect = effect;
        this.clips = mixer.clips.map(readLutClip);
    }

    apply(): void {
        applyLutTrack(this.effect, this.clips, this.mixer.weights, this.director.time);
    }
}

/**
 * A track that sets post-processing, as `mvSweepPost` has it: the output of a timeline it is,
 * and either the track of one setting it is (`track`) or the clips of the track of the colour
 * look-ups (`lut`), with the look-ups read so far.
 */
export interface MvPostOutput {
    readonly director: MvDirector;
    readonly state: MvOutputState;
    readonly track: MvPostTrack | null;
    readonly lut: readonly MvLutClip[] | null;
}

/**
 * Evaluates the tracks `outputs` over the whole of their timelines and hands `seen` the
 * settings `effect` they make, at every frame of `fps` and just inside both ends of each of
 * their clips: what the tracks have post-processing do at any moment the video is played at,
 * but for a clip shorter than a frame. They write `effect` as `MvPostTrackHandler` and
 * `MvLutHandler` do, on directors of their own: the timelines as they are played are left as
 * they were.
 */
export function mvSweepPost(outputs: readonly MvPostOutput[], effect: MvPostEffect, fps: number, seen: (effect: MvPostEffect) => void): void {
    for (const moment of sweepPost(outputs, effect, fps)) seen(moment);
}

/**
 * `mvSweepPost`, with a moment for the page every `slice` milliseconds: a long video with many
 * tracks takes a good part of a second to sweep. Stops where `signal` says so.
 */
export async function mvSweepPostSliced(
    outputs: readonly MvPostOutput[],
    effect: MvPostEffect,
    fps: number,
    seen: (effect: MvPostEffect) => void,
    slice = SWEEP_SLICE,
    signal?: AbortSignal,
): Promise<void> {
    let from = performance.now();
    for (const moment of sweepPost(outputs, effect, fps)) {
        seen(moment);
        if (performance.now() - from < slice) continue;
        await new Promise(resolve => setTimeout(resolve, 0));
        signal?.throwIfAborted();
        from = performance.now();
    }
}

/** The moments of `mvSweepPost`, one at a time: `effect` as the tracks set it at each. */
function* sweepPost(outputs: readonly MvPostOutput[], effect: MvPostEffect, fps: number): Generator<MvPostEffect, void, undefined> {
    const copies = new Map<MvDirector, MvDirector>();
    for (const { director } of outputs) {
        if (copies.has(director)) continue;
        const own = outputs.filter(entry => entry.director === director).map(entry => entry.state.output);
        copies.set(director, new MvDirector({ ...director.timeline, outputs: own }));
    }
    const handlers: MvPostTrackHandler[] = [];
    const luts: Array<{ director: MvDirector; mixer: MvMixer; clips: readonly MvLutClip[] }> = [];
    const taken = new Map<MvDirector, number>();
    for (const entry of outputs) {
        const director = copies.get(entry.director) as MvDirector;
        const index = taken.get(director) ?? 0;
        taken.set(director, index + 1);
        const mixer = director.outputs[index].layers[0];
        if (entry.track) handlers.push(new MvPostTrackHandler(director, mixer, entry.track, effect));
        else if (entry.lut) luts.push({ director, mixer, clips: entry.lut });
    }
    const times: number[] = [];
    let end = 0;
    for (const director of copies.values()) {
        end = Math.max(end, director.timeline.duration);
        for (const output of director.outputs) {
            for (const layer of output.layers) for (const clip of layer.clips) times.push(clip.start + SWEEP_INSIDE, clip.end - SWEEP_INSIDE);
        }
    }
    for (let frame = 0; frame / fps <= end; frame++) times.push(frame / fps);
    for (const time of times) {
        for (const director of copies.values()) director.evaluate(time);
        effect.reset();
        for (const handler of handlers) handler.prepare();
        for (const handler of handlers) handler.apply();
        for (const lut of luts) applyLutTrack(effect, lut.clips, lut.mixer.weights, lut.director.time);
        yield effect;
    }
}

/**
 * The sets of keywords the composite of post-processing is drawn with (`MvUber.keywordsOf`) as
 * the tracks `outputs` set it over the whole video (`mvSweepPostSliced`), each once.
 */
export async function mvPostVariants(outputs: readonly MvPostOutput[], fps = 60, signal?: AbortSignal): Promise<Array<Set<string>>> {
    const found = new Map<string, Set<string>>();
    await mvSweepPostSliced(outputs, new MvPostEffect(), fps, effect => {
        const keywords = MvUber.keywordsOf(effect);
        const key = [...keywords].sort().join(" ");
        if (!found.has(key)) found.set(key, keywords);
    }, undefined, signal);
    return [...found.values()];
}

/** How far inside the ends of a clip `mvSweepPost` looks, in seconds: past a tick of the timeline, which a clip's ends are rounded to. */
const SWEEP_INSIDE = 1e-4;

/** How long `mvSweepPostSliced` sweeps before the page is given a moment, in milliseconds. */
const SWEEP_SLICE = 16;

/**
 * The track of the water of a stage (`WaterSurfaceTrack`, `WaterSurfaceController`): while one
 * of its clips plays, the water's material has the time of the video, which moves the waves,
 * and what the clip gives it; outside them it keeps what it last had. The game hands the
 * renderer a copy of its material for this, so it is the renderer's alone. Directions and
 * points are turned into the scene's space (`space.ts`).
 */
export class MvWaterSurfaceHandler implements MvTrackHandler {
    private readonly director: MvDirector;
    private readonly clips: readonly MvWaterSurface[];
    private readonly overrides: MvMaterialOverrides;
    private readonly two = new Float32Array(2);
    private readonly three = new Float32Array(3);

    constructor(director: MvDirector, clips: readonly MvTimelineClip[], renderer: MvDrawRenderer) {
        this.director = director;
        this.clips = clips.map(readWaterSurface);
        this.overrides = renderer.overrides ??= new MvMaterialOverrides();
    }

    apply(): void {
        const time = this.director.time;
        const clip = clipAt(this.clips, time);
        if (!clip) return;
        const { start, end } = clip, own = this.overrides;
        const float = (name: string, blend: MvFloatBlend): void => own.set(name, floatBlendAt(blend, start, end, time));
        own.set("_WaterSurfaceTime", time);
        float("_Smoothness", clip.smoothness);
        float("_DistortionPower", clip.distortionPower);
        float("_DistortionDistance", clip.distortionDistance);
        const speed = vectorBlendAt(this.two, clip.waveMoveSpeed, start, end, time);
        own.set("_MoveSpeedX", speed[0]);
        own.set("_MoveSpeedY", speed[1]);
        const noise = vectorBlendAt(this.two, clip.waveNoiseSize, start, end, time);
        own.set("_NoiseTex_ST", [noise[0], noise[1], 0, 0]);
        const normal = vectorBlendAt(this.two, clip.normalNoiseSize, start, end, time);
        own.set("_NormalNoiseSize", [normal[0], normal[1], 0, 0]);
        float("_NormalPower", clip.normalPower);
        float("_Brightness", clip.brightness);
        const light = vectorBlendAt(this.three, clip.lightDir, start, end, time);
        own.set("_LightDir", [-light[0], light[1], light[2], 0]);
        own.set("_UseSecondaryNormal", clip.useSecondaryNormal ? 1 : 0);
        own.set("_UsePolarUV", clip.usePolarUV ? 1 : 0);
        const center = vectorBlendAt(this.two, clip.polarCenterPos, start, end, time);
        own.set("_CenterPos", [-center[0], center[1], 0, 0]);
        float("_RadialScale", clip.radialScale);
        float("_RadialSpreadSpeed", clip.radialSpreadSpeed);
        float("_RotationSpeed", clip.rotationSpeed);
        float("_PolarCenterMaskSize", clip.polarCenterMaskSize);
        float("_PolarCenterMaskFade", clip.polarCenterMaskFade);
    }
}
