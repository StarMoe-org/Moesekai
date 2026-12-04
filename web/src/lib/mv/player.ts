/**
 * A music video on the stage: its performers, its camera and its lights, bound to the timelines
 * that animate them, and brought to any moment of the video.
 *
 * The game gives each part of a video's timeline (`character`, `camera`, `light`) a director of
 * its own, and binds every track to an object by the track's name: a performer by the names of
 * its position, the camera and each light by their own. Here a rig stands for each such object.
 * A track nothing answers to, and a curve that finds nothing on its object, is noted and not
 * dropped silently.
 *
 * A frame is made in the order of the game's:
 *
 * 1. the timelines are evaluated, and their animation written to the objects;
 * 2. the scripts of the objects run: the lights hand their values to the shaders, the characters
 *    set what their materials need of the light and of their own pose;
 * 3. what the game does after all animation: the camera is lifted for the performer it follows
 *    and gets its field of view;
 * 4. the characters are posed and drawn.
 *
 * In the game the scripts of a frame run before its animation, so they see the animation of the
 * frame before; `scriptsFirst` does the same, for comparisons with the game's own frames.
 *
 * The timelines of a video differ in length. One that has played to its end stops, and what it
 * animated stays as its end left it while the others play on.
 */
import * as THREE from "three";
import type { Costume3dAssetDocument } from "@/types/costume3d";
import type { Costume3dPublication } from "../costume3d/publication.ts";
import { MV_NOTE_IGNORED, MvRig } from "./binding.ts";
import { MvCharacter, type MvCharacterParts, type MvCharacterSetup } from "./character.ts";
import { MvCameraRig } from "./components/camera.ts";
import { MV_EYE_NODE, MvCharacterEye } from "./components/eye.ts";
import {
    MV_AMBIENT_LIGHT_TRACK, MV_SHADOW_LIGHT_TRACK, MvCharacterLightRig, MvDirectionalLightRig, MvGlobalSettingsRig, stageLightRig,
} from "./components/lights.ts";
import { MvBoundOutput, type MvBindOptions, type MvBoundClip } from "./core/animator.ts";
import type { MvClip } from "./core/clipBinary.ts";
import { MV_DRIVEN_PARTS } from "./core/config.ts";
import { MvDirector, activationOf, type MvOutputState } from "./core/director.ts";
import { characterTracks, lightTracks, performerPresence, type MvSlot } from "./core/lineup.ts";
import { parseTimeline } from "./core/timeline.ts";
import type { MvPublication } from "./publication.ts";
import type { MvRenderer } from "./renderer.ts";

/** The kind of note a track leaves that nothing answers to, and a performer the video's timelines do not address. */
export const MV_NOTE_TRACK = "track";
export const MV_NOTE_PERFORMER = "performer";

const ACTIVATION_TRACK = "ActivationTrack";

/**
 * Tracks of objects the player does not put on the stage, by the start of their names: what a
 * performer holds, and the camera of the stage's screens.
 */
const UNSTAGED_OBJECTS = ["MusicItem", "SubCamera"];

/**
 * The classes of track the player knows and does not act on: the post-processing of the camera,
 * and what of a character needs a stage or data that is not published.
 */
const UNSTAGED_TRACKS: ReadonlySet<string> = new Set([
    "ChromaticAberrationTrack", "DirectionalBlurTrack", "FadeOutTrack", "IncidentLightTrack", "LegacyBloomTrack", "LightOverlayTrack", "LutTrack",
    "MeshFlareParaTrack", "SaturationBlurTrack", "SaturationTrack", "ScreenDistortionTrack", "SekaiDofTrack", "SolarizationTrack", "VignetteTrack",
    "CharacterReflectionOffAllTrack", "CharacterReflectionOffTrack", "WaterEyeTrack",
]);

/** One performer of a video, as the caller resolved it from the video's data and the character's role. */
export interface MvPerformer {
    slot: MvSlot;
    parts: MvCharacterParts;
    /** The character's height in metres. */
    height: number;
    /** Whether the character's build is a man's: it chooses among the tracks of a video that names motions by gender. */
    male: boolean;
    skin: MvCharacterSetup["skin"];
}

/** What the loading of a video is busy with. */
export type MvLoadPhase = "timelines" | "models" | "motions" | "shaders";

export interface MvPlayerOptions {
    signal?: AbortSignal;
    bind?: MvBindOptions;
    /**
     * Told how far the loading is: of `total`, `done` are there. The timelines and the models are
     * counted, the motions are measured in bytes, and the shaders are one step.
     */
    onProgress?: (phase: MvLoadPhase, done: number, total: number) => void;
}

/** The bytes of the clips a video plays: how many there are, and how many have arrived. */
interface Motions {
    done: number;
    total: number;
}

/** A performer on the stage. */
interface Staged {
    performer: MvPerformer;
    character: MvCharacter;
    eye: MvCharacterEye | null;
}

/** What a track name is bound to. */
interface Target {
    rig: MvRig;
    character: MvCharacter | null;
}

/** A track that has a performer there while one of its clips plays. */
interface Activation {
    director: MvDirector;
    state: MvOutputState;
    character: MvCharacter;
    /** Whether the performer was in the scene before the timeline played. */
    initial: boolean;
}

interface Part {
    name: string;
    asset: Costume3dAssetDocument;
    director: MvDirector;
}

export class MvPlayer {
    readonly renderer: MvRenderer;
    /** Everything of the video that is in the scene. */
    readonly scene = new THREE.Group();
    readonly camera = new MvCameraRig();
    /** The performers on the stage, in the order of their positions. */
    readonly characters: readonly MvCharacter[];
    /** How long the longest of the timelines plays, in seconds. */
    readonly duration: number;
    /** The time last evaluated; NaN before the first. */
    time = NaN;
    /** Runs the scripts of a frame before its animation, as the game does. */
    scriptsFirst = false;
    private readonly staged: readonly Staged[];
    private readonly directors: readonly MvDirector[];
    private readonly directional = new MvDirectionalLightRig();
    private readonly settings = new MvGlobalSettingsRig();
    private readonly lights: MvCharacterLightRig[] = [];
    private readonly targets = new Map<string, Target>();
    private readonly rigs: MvRig[] = [];
    private readonly outputs: MvBoundOutput[] = [];
    private readonly activations: Activation[] = [];

    private constructor(renderer: MvRenderer, parts: readonly Part[], staged: readonly Staged[], cast: readonly MvPerformer[]) {
        this.renderer = renderer;
        this.staged = staged;
        this.characters = staged.map(entry => entry.character);
        this.directors = parts.map(part => part.director);
        this.duration = Math.max(0, ...parts.map(part => part.director.timeline.duration));

        const bind = (rig: MvRig, root: THREE.Object3D | null, character: MvCharacter | null = null, ...names: string[]): void => {
            if (root) this.scene.add(root);
            this.rigs.push(rig);
            for (const name of [rig.name, ...names]) if (!this.targets.has(name)) this.targets.set(name, { rig, character });
        };
        bind(this.camera.rig, this.camera.root);
        bind(this.directional.rig, this.directional.root);
        bind(this.settings.rig, this.settings.root);
        bind(stageLightRig(MV_AMBIENT_LIGHT_TRACK), null);
        bind(stageLightRig(MV_SHADOW_LIGHT_TRACK), null);
        // Every position that has lights has them, whether a track animates them or not.
        for (const { slot } of cast) {
            const tracks = lightTracks(slot);
            if (!tracks) continue;
            const light = new MvCharacterLightRig(slot.formation, tracks);
            this.lights.push(light);
            bind(light.ambientRig, light.ambientRoot);
            bind(light.rimRig, light.rimRoot);
        }
        for (const { performer, character, eye } of staged) {
            const tracks = characterTracks(performer.slot, performer.male);
            const rig = new MvRig(tracks.motion, character.group);
            const pathOf = new Map<THREE.Object3D, string>();
            for (const [path, node] of character.paths) {
                rig.node(path, node);
                pathOf.set(node, path);
            }
            for (const drawn of character.renderers) {
                const path = pathOf.get(drawn.node);
                if (path !== undefined) rig.shapes(path, drawn.meshes);
            }
            if (eye && character.paths.has(MV_EYE_NODE)) rig.attach(MV_EYE_NODE, eye.component);
            // A performer that waits out of sight is in the scene with its meshes hidden, until a track shows them.
            character.show(!performer.slot.loadInactive);
            bind(rig, character.group, character, tracks.motionMv);
        }
        // The camera is lifted by the heights of the performers, each at its position.
        const positions = Math.max(0, ...cast.map(performer => performer.slot.formation + 1));
        const heights = new Array<number>(positions).fill(NaN), heelOffsets = new Array<number>(positions).fill(0), defaultHeelOffsets = new Array<number>(positions).fill(0);
        for (const performer of cast) {
            const at = performer.slot.formation;
            heights[at] = performer.height;
            defaultHeelOffsets[at] = performer.slot.info.defaultHeelOffset ?? 0;
        }
        for (const { performer, character } of staged) heelOffsets[performer.slot.formation] = character.heelOffset;
        this.camera.performers = { heights, heelOffsets, defaultHeelOffsets };
    }

    /**
     * Puts video `mvId` on the stage with the performers `cast`: reads its timelines and their
     * clips from `publication` and the models of the performers from `models`. A performer the
     * timelines never show is left out. A video without any of the timelines is an error.
     */
    static async load(
        renderer: MvRenderer, publication: MvPublication, models: Costume3dPublication, mvId: number, cast: readonly MvPerformer[], options: MvPlayerOptions = {},
    ): Promise<MvPlayer> {
        const { signal } = options;
        const stats = renderer.stats;
        const progress = options.onProgress ?? (() => {});
        let timelines = 0;
        progress("timelines", 0, MV_DRIVEN_PARTS.length);
        const read = await Promise.all(MV_DRIVEN_PARTS.map(async (name): Promise<Part | null> => {
            const asset = await publication.timelineAsset(mvId, name);
            const part = asset && { name, asset, director: new MvDirector(parseTimeline(await publication.timeline(asset, { signal }))) };
            progress("timelines", ++timelines, MV_DRIVEN_PARTS.length);
            return part;
        }));
        const parts = read.filter((part): part is Part => part !== null);
        if (parts.length === 0) throw new Error(`mv_player:video ${mvId} has no timeline`);

        // Who the timelines address: a performer without a track is hidden for good, or stands as it was loaded.
        const trackNames = new Set(parts.flatMap(part => part.director.outputs.map(output => output.name)));
        const onStage = cast.filter(performer => {
            const presence = performerPresence(performer.slot, characterTracks(performer.slot, performer.male), trackNames);
            if (presence !== "bound") stats.note(MV_NOTE_PERFORMER, `position ${performer.slot.formation}: ${presence}`);
            return presence !== "absent";
        }).sort((a, b) => a.slot.formation - b.slot.formation);

        let modelled = 0;
        progress("models", 0, onStage.length);
        const loaded = await Promise.allSettled(onStage.map(async performer => {
            const character = await MvCharacter.load(renderer, models, performer.parts, {
                place: performer.slot.formation,
                height: performer.height,
                heelOffset: !!performer.slot.info.isHeelOffset,
                skin: performer.skin,
                hairShadow: !!performer.slot.info.useHairShadow,
            }, signal);
            progress("models", ++modelled, onStage.length);
            return character;
        }));
        const characters = loaded.flatMap(result => (result.status === "fulfilled" ? [result.value] : []));
        const failed = loaded.find(result => result.status === "rejected");
        try {
            if (failed) throw (failed as PromiseRejectedResult).reason;
            const staged = onStage.map((performer, i): Staged => {
                const face = characters[i].rendererOf(MV_EYE_NODE);
                return { performer, character: characters[i], eye: face ? new MvCharacterEye(face) : null };
            });
            const player = new MvPlayer(renderer, parts, staged, cast);
            // Every clip is asked for before the first arrives, so the total is known from the start.
            const motions: Motions = { done: 0, total: 0 };
            const bound = parts.map(part => player.bind(publication, part, options, motions));
            progress("motions", 0, motions.total);
            await Promise.all(bound);
            signal?.throwIfAborted();
            // Building the programs holds the page up for a moment: it is given the time to say so first.
            progress("shaders", 0, 1);
            await new Promise(resolve => setTimeout(resolve, 0));
            signal?.throwIfAborted();
            renderer.prepare(player.characters);
            progress("shaders", 1, 1);
            return player;
        } catch (error) {
            for (const character of characters) character.dispose();
            throw error;
        }
    }

    /** Binds the outputs of one timeline to what their tracks name, reading the clips they play; `motions` counts their bytes. */
    private async bind(publication: MvPublication, part: Part, options: MvPlayerOptions, motions: Motions): Promise<void> {
        const stats = this.renderer.stats;
        const clips = new Map<string, Promise<MvClip>>();
        const clipOf = (member: string): Promise<MvClip> => {
            let clip = clips.get(member);
            if (!clip) {
                const size = publication.size(part.asset, member);
                motions.total += size;
                clip = publication.clip(part.asset, member, { signal: options.signal }).then(data => {
                    motions.done += size;
                    options.onProgress?.("motions", motions.done, motions.total);
                    return data;
                });
                clips.set(member, clip);
            }
            return clip;
        };
        const pending: Array<Promise<void>> = [];
        for (const state of part.director.outputs) {
            const target = this.targets.get(state.name);
            const label = `${part.name}: ${state.name} · ${state.track.type}`;
            // A track of an object that is not on the stage is known and left out; any other that finds nothing is not handled.
            const unbound = UNSTAGED_OBJECTS.some(prefix => state.name.startsWith(prefix)) ? MV_NOTE_IGNORED : MV_NOTE_TRACK;
            if (state.animation) {
                if (!target) {
                    stats.note(unbound, label);
                    continue;
                }
                const layers: Array<Array<MvBoundClip | null>> = state.layers.map(mixer => mixer.clips.map(() => null));
                state.layers.forEach((mixer, layer) => mixer.clips.forEach((clip, input) => {
                    const animation = clip.animation;
                    if (!animation?.member) return;
                    pending.push(clipOf(animation.member).then(data => {
                        layers[layer][input] = target.rig.bind(data, animation.loop, stats, options.bind);
                    }));
                }));
                this.outputs.push(new MvBoundOutput(state, target.rig.animator, layers));
            } else if (state.track.type === ACTIVATION_TRACK) {
                if (target?.character) this.activations.push({ director: part.director, state, character: target.character, initial: target.character.group.visible });
                else stats.note(unbound, label);
            } else {
                stats.note(UNSTAGED_TRACKS.has(state.track.type) ? MV_NOTE_IGNORED : MV_NOTE_TRACK, label);
            }
        }
        await Promise.all(pending);
    }

    /** What the scripts of the objects do each frame. The world matrices of the scene must be current. */
    private scripts(): void {
        const globals = this.renderer.globals;
        this.settings.update(globals);
        this.directional.update(globals);
        for (const light of this.lights) light.update(globals, this.camera.node);
        for (const { character, eye } of this.staged) {
            eye?.update();
            character.update(this.directional.forward, this.directional.shading);
        }
    }

    /** Brings the stage to `time`, in seconds from the start of the video. */
    evaluate(time: number): void {
        const renderer = this.renderer;
        if (this.scriptsFirst && this.time === this.time) this.scripts();
        for (const director of this.directors) director.evaluate(time);
        for (const rig of this.rigs) rig.animator.begin();
        for (const output of this.outputs) output.apply();
        for (const rig of this.rigs) rig.animator.write();
        for (const { director, state, character, initial } of this.activations) character.group.visible = activationOf(state, director.ended, initial);
        this.scene.updateMatrixWorld(true);
        if (!this.scriptsFirst || this.time !== this.time) this.scripts();

        this.camera.lateUpdate(renderer.width / renderer.height);
        renderer.globals.setCamera(this.camera.camera, renderer.width, renderer.height);
        renderer.globals.setFocus(this.camera.focusDistance);
        renderer.globals.setTime(time);
        this.time = time;
    }

    /** Draws the stage as it was last evaluated. */
    render(): void {
        for (const character of this.characters) if (character.visible) character.pose();
        this.renderer.render(this.characters);
    }

    /** Releases the performers. The renderer stays with its owner. */
    dispose(): void {
        for (const character of this.characters) character.dispose();
        this.scene.clear();
    }
}
