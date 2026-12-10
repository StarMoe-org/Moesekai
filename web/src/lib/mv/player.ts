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
 * 1. the timelines are evaluated;
 * 2. the game's own tracks act: who stands at each position and is seen, and what of a performer
 *    a video changes for a while (`tracks.ts`);
 * 3. the animation is written to the objects, each track's to whoever has it at the moment, and
 *    what of a performer follows its motion follows: the nodes that are held to others, and the
 *    hair and the clothes that swing (`physics.ts`);
 * 4. the scripts of the objects run: the lights hand their values to the shaders, the characters
 *    set what their materials need of the light and of their own pose;
 * 5. what the game does after all animation: the camera is lifted for the performer it follows
 *    and gets its field of view, and what hangs before it is scaled to that;
 * 6. the stage and the characters are posed and drawn, and what hangs before the camera over them.
 *
 * Where a stage is shown the effects of the video are too (`effect.ts`): the timeline of its
 * effects has a director of its own, and the effects whose clips play are shown and animated with
 * the animation of the frame (3), their scripts run with the others (4), and they are drawn with
 * the stage (6).
 *
 * What the video gives the performers to hold, the guitars, the drums and the microphones
 * (`components/musicItem.ts`), stands beside them where it is published: the tracks of its names
 * animate it as those of a performer do (3), and its own script draws it after all animation.
 *
 * In the game the scripts of a frame run before its tracks and its animation, so they see the
 * animation of the frame before; `scriptsFirst` does the same, for comparisons with the game's
 * own frames.
 *
 * The timelines of a video differ in length. One that has played to its end stops, and what it
 * animated stays as its end left it while the others play on.
 *
 * What swings has a past, and so depends on how the playback came to a moment. The game steps it
 * once a frame, at sixty frames a second; here it is stepped once for every sixtieth of a second
 * the video has gone on since the frame before. A performer whose meshes are hidden is stepped
 * like any other, as in the game: the videos animate a performer before they show it, so that it
 * comes into sight swinging. Where the video is taken elsewhere, what swings starts from rest in
 * the pose it finds, as it does when the game brings a performer on; so it does where a performer
 * comes back into the scene after a track had it away, which the game takes up from where it was
 * when it left.
 */
import * as THREE from "three";
import type { Costume3dAssetDocument } from "@/types/costume3d";
import type { Costume3dPublication } from "../costume3d/publication.ts";
import { isStalled } from "../costume3d/request.ts";
import { MV_NOTE_IGNORED, MvRig, mvModelRig } from "./binding.ts";
import { MV_FACE_SHADOW_LIMIT_KEYWORD, MvCharacter, type MvCharacterParts, type MvCharacterSetup } from "./character.ts";
import { MV_MAIN_CAMERA, MvCameraRig } from "./components/camera.ts";
import { MV_CAMERA_DECORATION_NAME, MvCameraDecoration } from "./components/cameraDecoration.ts";
import { MV_EYE_NODE, MvCharacterEye } from "./components/eye.ts";
import { MvMusicItem, type MvMusicItemShaders } from "./components/musicItem.ts";
import { MV_PENLIGHT_NAME, MV_PENLIGHT_PATTERN_KEYWORD, type MvPenlight } from "./components/penlight.ts";
import { MV_MAIN_CAMERA_NODE, MV_MANY_CHARACTERS_KEYWORD, MvStageScripts, type MvStageScreens } from "./components/stage.ts";
import {
    MvAmbientLightRig, MvCharacterLightRig, MvDirectionalLightRig, MvGlobalSettingsRig, shadowLightRig,
} from "./components/lights.ts";
import { MvBoundOutput, type MvAnimator, type MvBindOptions, type MvBoundClip } from "./core/animator.ts";
import type { MvClip } from "./core/clipBinary.ts";
import { MV_DRIVEN_PARTS, MV_EFFECT_PART, MV_PENLIGHT_PART, MV_STAGE_PART } from "./core/config.ts";
import {
    MV_MUSIC_ITEM_OPAQUE_SHADER, MV_MUSIC_ITEM_TRANSPARENT_SHADER, MV_TRACK_MUSIC_ITEM_OPACITY, MV_TRACK_MUSIC_ITEM_SCALE_OVERRIDE, MV_TRACK_MUSIC_ITEM_UV_SCROLL,
    isMusicItemTrack, musicItemEntries, musicItemRoutes,
} from "./core/musicItem.ts";
import { mvSettle, mvUnlessUnread, mvUnreadReason } from "./core/settle.ts";
import { MvDirector, type MvOutputState } from "./core/director.ts";
import { rendererDrawn, type MvDrawRenderer, type MvDrawable } from "./draw.ts";
import { characterTracks, lightTracks, otherBuildTrack, performerPresence, type MvSlot } from "./core/lineup.ts";
import { MV_TRACK_LUT, MvPostTrack, isPostTrack, readLutImage, type MvLutClip } from "./core/postTracks.ts";
import { MV_TRACK_CHARACTER_SHADOW, readShadowClip, shadowPaths } from "./core/shadow.ts";
import { MV_VIEW_ALL, MV_VIEW_MAIN } from "./core/view.ts";
import { MV_DECORATION_NAME, MV_NOTE_SCENERY, MV_STAGE_NAME, type MvStagePlan } from "./core/stagePlan.ts";
import { parseTimeline, timelineTick, type MvTimelineClip } from "./core/timeline.ts";
import {
    MV_TRACK_ACCESSORY, MV_TRACK_CAMERA_SELECT, MV_TRACK_HEEL_OFF, MV_TRACK_HEIGHT, MV_TRACK_MESH_OFF, MV_TRACK_OVERRIDE, MV_TRACK_PARTS_AMBIENT,
    MV_TRACK_DECORATION_POST, MV_TRACK_REFLECTION_OFF, MV_TRACK_REFLECTION_OFF_ALL, MV_TRACK_SPRING_CONTROL, MV_TRACK_SPRING_SLOW, MV_TRACK_STAGE_CAMERA_SELECT, MV_TRACK_WATER_SURFACE, readOverride,
    type MvOverride,
} from "./core/tracks.ts";
import type { MvLutTexture } from "./gl/texture.ts";
import type { MvMaterial } from "./material.ts";
import { MV_NOTE_POST } from "./post/pipeline.ts";
import type { MvPublication } from "./publication.ts";
import type { MvOtherView, MvOverlay, MvPlanarMirror, MvRenderer } from "./renderer.ts";
import type { MvShader } from "./shaderProgram.ts";
import { MvRenderTarget } from "./gl/target.ts";
import { MV_SUB_CAMERA_BACKGROUND, MV_SUB_CAMERA_NAME, MvSubCameraRig } from "./components/subCamera.ts";
import { MV_NOTE_MUSIC_ITEM, loadCameraDecoration, loadMusicItems, loadPenlight, loadStage, type MvScenery } from "./scenery.ts";
import { MV_NOTE_SHADOW, MvCharacterShadows, loadCrossShadowMaterial, loadTimelineMaterial } from "./shadow.ts";
import { MV_NOTE_EFFECT, MV_TRACK_LIVE_EFFECT, MvEffects, type MvStagePose } from "./effect.ts";
import { mvWithin } from "./hierarchy.ts";
import {
    MvAccessoryHandler, MvActivationHandler, MvCameraSelectHandler, MvDecorationPostHandler, MvHeelOffHandler, MvHeightHandler, MvLutHandler, MvMeshOffHandler,
    MvMusicItemScaleOverrideHandler, MvMusicItemUvScrollHandler, MvOverrideHandler, MvPartsAmbientHandler, MvPositions, MvPostTrackHandler, MvReflectionOffAllHandler, MvReflectionOffHandler, MvShadowHandler, MvSpringControlHandler,
    MvSpringSlowHandler, MvStageCameraSelectHandler, MvWaterSurfaceHandler, mvPostVariants, type MvPostOutput, type MvTrackHandler,
} from "./tracks.ts";

/** The keyword with which the game's floors show what the stage's own mirror shows (`PlanarReflectionPass.SetShaderEnableKeyword`). */
const MV_PLANAR_KEYWORD = "_USE_PLANAR_REFLECTION";
/**
 * The keywords of materials that scripts and tracks switch on and off as a video plays: of the
 * faces (the light track), the penlights (their pattern) and the screens (the sub camera).
 */
const MV_TOGGLED_KEYWORDS: readonly string[] = [MV_FACE_SHADOW_LIMIT_KEYWORD, MV_PENLIGHT_PATTERN_KEYWORD, MV_MANY_CHARACTERS_KEYWORD];
/** The shader that marks where the stage's mirror is (`PlanarReflectionFeature._drawStencilShader`). */
const MV_MIRROR_STENCIL_SHADER = "Sekai/Live/DrawStencil";

/** The kind of note a track leaves that nothing answers to, and a performer the video's timelines do not address. */
export const MV_NOTE_TRACK = "track";
export const MV_NOTE_PERFORMER = "performer";

const ACTIVATION_TRACK = "ActivationTrack";

/**
 * Tracks of objects the player does not put on the stage, by the start of their names: the camera
 * of the stage's screens and what is hung before the main camera where the video has none or no
 * stage is shown.
 */
const UNSTAGED_OBJECTS = ["SubCamera", "CameraDecoration"];
/** The tracks of what a performer holds (`core/musicItem.ts`): of one that is not put up, for it is not published or its performer is not there, they are known and left out. */
/** The names the tracks of the models of a stage have. */
const STAGE_MODEL = new RegExp(`^(?:${MV_STAGE_NAME}|${MV_DECORATION_NAME}\\d+)$`);

/**
 * The classes of track the player knows and does not act on: the flares over the picture, what
 * of a character needs a stage, the wind, or data that is not published,
 * and of a stage its fog, its writing, its mirror and the lights that are driven in groups. A
 * renderer without the game's post-processing leaves out the tracks that set it as well.
 */
const UNSTAGED_TRACKS: ReadonlySet<string> = new Set([
    "MeshFlareParaTrack",
    "WaterEyeTrack",
    "CharacterWindVolumeTrack",
    "HeightFogTrack", "TypeWriterTrack", "TextUpdateTrack", "StageSpecularActiveTrack", "ColorTrack", "IntensityTrack", "MetaColorTrack", "MetaIntensityTrack",
]);


/** The frames a second the game steps what swings at. */
const SPRING_RATE = 60;
/** How far the video may go on from one frame to the next, in seconds, and still be played on from there; further, or back, and it has been taken elsewhere. */
const SPRING_REACH = 0.5;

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
    /** The stage the video is played on (`mvStagePlan`); without one, the performers stand before the background alone. */
    stage?: MvStagePlan | null;
    /** Whether the effects of the video are shown with its stage, where they are published; they are by default. */
    effects?: boolean;
    /** Whether the performers hold what the video gives them (`components/musicItem.ts`), where it is published; they do by default. */
    musicItems?: boolean;
    /**
     * Told how far the loading is: of `total`, `done` are there. The timelines and the models are
     * counted, the stage as one model and what the performers hold as another, the motions are
     * measured in bytes, and the shaders are one step.
     */
    onProgress?: (phase: MvLoadPhase, done: number, total: number) => void;
}

/** The bytes of the clips a video plays: how many there are, and how many have arrived. */
interface Motions {
    done: number;
    total: number;
}

/** A performer with its models read. */
interface Loaded {
    performer: MvPerformer;
    character: MvCharacter;
    eye: MvCharacterEye | null;
}

/** A performer on the stage. */
interface Staged extends Loaded {
    rig: MvRig;
    /** The shadows of the performer on the floor; null where no stage is shown. */
    shadows: MvCharacterShadows | null;
}

/** What a track name is bound to. */
interface Target {
    rig: MvRig;
    staged: Staged | null;
    /** What a performer holds, for the tracks of its names. */
    item?: MvMusicItem;
}

/** An animation output of a timeline, and whom it animates. */
interface Motion {
    /** The output bound to what its track names; null for a track of a position without a performer of its own. */
    own: MvBoundOutput | null;
    /** For a track of a position that a track of the video fills: the position, and the output bound to each other performer that is put there. */
    formation: number;
    guests: Map<MvCharacter, MvBoundOutput> | null;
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
    /** The camera of the stage's screens and what it draws to, where the video has one and a stage is shown. */
    readonly subCamera: { readonly rig: MvSubCameraRig; readonly view: MvOtherView } | null;
    /** The performers on the stage, in the order of their positions. */
    readonly characters: readonly MvCharacter[];
    /** The models of the stage: the stage itself and its decorations, in the order the game puts them up. */
    readonly scenery: readonly MvScenery[];
    /** The penlights of the audience, which the game puts up with the stage; null without a stage, and where they are not published. */
    readonly penlight: MvPenlight | null;
    /** What the video hangs before the main camera, put up with the stage; null without either, and where it is not published. */
    readonly cameraDecoration: MvCameraDecoration | null;
    /** The effects of the video, shown with the stage; null without a stage, and where they are not published. */
    readonly effects: MvEffects | null;
    /** What the performers hold, where it is published, in the order of their positions. */
    readonly musicItems: readonly MvMusicItem[];
    /** Everything that is drawn: the stage before the performers, and their shadows last. */
    private readonly drawables: readonly MvDrawable[];
    /** How long the longest of the timelines plays, in seconds; that of the effects does not count. */
    readonly duration: number;
    /** The time last evaluated; NaN before the first. */
    time = NaN;
    /** Runs the scripts of a frame before its animation, as the game does. */
    scriptsFirst = false;
    /**
     * Whether what follows the motion of the performers does: the nodes that are held to others,
     * and the hair and the clothes that swing. Without, all keep the pose the models and the
     * motion give them.
     */
    physics = true;
    /**
     * Leaves a performer that is not seen alone until it is seen again, when what swings of it
     * starts from rest: the steps of the performers that wait out of sight are saved, and a
     * performer no longer comes into sight swinging as it does in the game.
     */
    skipHidden = false;
    /** Whether the performers have their mirror image on the floor where the game draws it; without, never (for comparing pictures). */
    reflections = true;
    /** Whether the performers have their shadows on the floor; without, never (for comparing pictures). */
    shadows = true;
    /**
     * Whether the camera of the stage's screens draws: as the game has it, while a screen that
     * shows it is in the scene, and here only while the picture sees one of those. Without, those
     * screens show what it drew last.
     */
    drawsSubCamera = true;
    /** Whether the camera of the stage's screens drew in the last frame drawn. */
    subCameraDrew = false;
    /** Whether the video has had the camera of the screens draw the performers side by side, which the player does not. */
    private sideBySide = false;
    /** The time what swings has been stepped to; NaN before the first frame. */
    private stepped = NaN;
    private readonly staged: readonly Staged[];
    private readonly directors: readonly MvDirector[];
    private readonly directional = new MvDirectionalLightRig();
    private readonly settings = new MvGlobalSettingsRig();
    private readonly ambient = new MvAmbientLightRig();
    private readonly lights: MvCharacterLightRig[] = [];
    /** The scripts of the models of the stage, a model after another. */
    private readonly stageScripts: MvStageScripts[] = [];
    /**
     * The parts of the stage a track says the cameras of, by the name of that track: the node of
     * each, and the renderers of it and of all below it, with those of the effects placed there.
     */
    private readonly cameraSelected = new Map<string, { node: THREE.Object3D; renderers: MvDrawRenderer[] }>();
    /** The models of the stage that nothing animates: a track of their name moves nothing, in the game as here. */
    private readonly still = new Set<string>();
    /** What the animation tracks are bound to, and the tracks that are bound like them, by their names. */
    private readonly targets = new Map<string, Target>();
    /** The performers by the names of the game's own tracks for them. */
    private readonly named = new Map<string, Staged>();
    /** What the performers hold by the names of the tracks of its script. */
    private readonly scriptedItems = new Map<string, MvMusicItem>();
    private readonly positions: MvPositions;
    private readonly motions: Motion[] = [];
    /** The game's own tracks: those that hide, those that fill a position, those whose order among them counts, and the rest. */
    private readonly hiding: MvTrackHandler[] = [];
    private readonly filling: MvOverrideHandler[] = [];
    private readonly ordered: MvTrackHandler[] = [];
    private readonly others: MvTrackHandler[] = [];
    /** The tracks that leave out the mirror image of the performers altogether; also among `others`. */
    private readonly reflectionOff: MvReflectionOffAllHandler[] = [];
    /** Whether the stage has a mirror of its own, in place of the mirror image the performers otherwise have on the floor. */
    private readonly planarReflection: boolean;
    private readonly planarSorting: boolean;
    /** The mirror the game draws with, of those of the stage (`MvRenderer.mirror`), and the shader that marks where it is. */
    private readonly mirror: MvPlanarMirror | null;
    private mirrorStencil: MvShader | null = null;
    /** The materials the clips of the timelines give, once read. */
    private readonly clipMaterials: MvMaterial[] = [];
    /** What is drawn over the picture, and the tracks that have it drawn before the picture's post-processing. */
    private readonly overlay: MvOverlay | null;
    private readonly overlayBeforePost: MvDecorationPostHandler[] = [];
    /** The tracks that set the game's post-processing, in the order of the tracks, and the tracks of its colour look-ups. */
    private readonly post: MvPostTrackHandler[] = [];
    private readonly luts: MvLutHandler[] = [];
    /** The same tracks, by the timeline and the output they are of, for `postVariants`. */
    private readonly postOutputs: MvPostOutput[] = [];
    private readonly coc = new Float32Array(4);
    /** The outputs that play in the frame that is made, and the animators they play on. */
    private readonly playing: MvBoundOutput[] = [];
    private readonly driven = new Set<MvAnimator>();
    /** The node each animator an output plays on animates from, for what poses what an effect hangs from (`poseAt`). */
    private readonly rigRoots = new Map<MvAnimator, THREE.Object3D>();
    /** The animators that move each node an effect hangs from: those whose node is it or above it. */
    private readonly movers = new WeakMap<THREE.Object3D, Set<MvAnimator>>();

    private constructor(
        renderer: MvRenderer, parts: readonly Part[], loaded: readonly Loaded[], cast: readonly MvPerformer[], scenery: readonly MvScenery[], stage: MvStagePlan | null,
        crossShadow: MvMaterial | null, penlight: MvPenlight | null, decoration: MvScenery | null, effects: MvEffects | null, items: readonly MvMusicItem[],
        made: Array<{ dispose(): void }> = [],
    ) {
        this.renderer = renderer;
        this.characters = loaded.map(entry => entry.character);
        this.scenery = scenery;
        this.penlight = penlight;
        this.planarReflection = stage?.planarReflection ?? false;
        this.planarSorting = stage?.planarSorting ?? false;
        for (const model of scenery) this.scene.add(model.group);
        if (penlight) this.scene.add(penlight.model.group);
        this.directors = parts.map(part => part.director);
        this.duration = Math.max(0, ...parts.filter(part => part.name !== MV_EFFECT_PART).map(part => part.director.timeline.duration));

        const bind = (rig: MvRig, root: THREE.Object3D | null, staged: Staged | null = null, ...names: string[]): void => {
            if (root) this.scene.add(root);
            for (const name of [rig.name, ...names]) if (!this.targets.has(name)) this.targets.set(name, { rig, staged });
        };
        bind(this.camera.rig, this.camera.root);
        bind(this.directional.rig, this.directional.root);
        bind(this.settings.rig, this.settings.root);
        bind(this.ambient.rig, this.ambient.root);
        // The camera of the screens is the game's where the video asks for one; the screens it draws for are on the stage.
        const sub = stage?.subCamera && scenery.length > 0 ? stage.subCamera : null;
        const subRig = sub && new MvSubCameraRig();
        this.subCamera = sub && subRig && {
            rig: subRig,
            view: { camera: subRig.camera, target: new MvRenderTarget(renderer.gl, sub.width, sub.height), background: MV_SUB_CAMERA_BACKGROUND },
        };
        // What the player makes of the context goes into `made` as it is made, for whoever has to release it where the player is not made in the end.
        if (this.subCamera) made.push(this.subCamera.view.target);
        if (subRig) bind(subRig.rig, subRig.root);
        const shadowLight = shadowLightRig();
        bind(shadowLight, null);
        if (penlight) {
            for (const rig of penlight.rigs) bind(rig, null);
            if (!penlight.model.animated) this.still.add(MV_PENLIGHT_NAME);
        }
        // Every position that has lights has them, whether a track animates them or not.
        for (const { slot } of cast) {
            const tracks = lightTracks(slot);
            if (!tracks) continue;
            const light = new MvCharacterLightRig(slot.formation, tracks);
            this.lights.push(light);
            bind(light.ambientRig, light.ambientRoot);
            bind(light.rimRig, light.rimRoot);
        }
        const positions = Math.max(0, ...cast.map(performer => performer.slot.formation + 1));
        const performers = new Array<MvCharacter | null>(positions).fill(null);
        this.staged = loaded.map(({ performer, character, eye }): Staged => {
            const tracks = characterTracks(performer.slot, performer.male);
            const rig = new MvRig(tracks.motion, character.group);
            const pathOf = new Map<THREE.Object3D, string>();
            for (const [path, node] of character.paths) {
                rig.node(path, node);
                pathOf.set(node, path);
            }
            for (const drawn of character.renderers) {
                const path = pathOf.get(drawn.node);
                if (path === undefined) continue;
                rig.shapes(path, drawn.meshes);
                rig.renderer(path, drawn);
            }
            if (eye && character.paths.has(MV_EYE_NODE)) rig.attach(MV_EYE_NODE, eye.component);
            // A clip switches what steps the hair and the clothes on and off, each on its node.
            for (const manager of character.physics.managers) {
                const path = pathOf.get(manager.node);
                if (path !== undefined) rig.attach(path, manager.component);
            }
            // A performer that waits out of sight is in the scene with its meshes hidden, until a track shows them.
            character.show(!performer.slot.loadInactive);
            // The shadows are on the floor of a stage, and have nothing to fall on without one.
            const shadows = scenery.length === 0 ? null
                : new MvCharacterShadows(renderer, character, performer.slot.formation, shadowLight.root, performer.height + character.heelOffset);
            if (shadows) {
                made.push(shadows);
                for (const [path, node] of shadows.paths) rig.node(path, node);
                if (crossShadow) shadows.setCrossMaterial(crossShadow);
            }
            const staged: Staged = { performer, character, eye, rig, shadows };
            if (shadows) this.named.set(shadowPaths(performer.slot.formation).root, staged);
            bind(rig, character.group, staged, tracks.motionMv);
            for (const name of [
                tracks.meshOff, tracks.reflectionOff, tracks.heelOffsetOff, tracks.heightOverride, tracks.drawCameraSelect, tracks.partsAmbientLight,
                tracks.springBoneControl, tracks.springBoneSlow,
            ]) {
                if (!this.named.has(name)) this.named.set(name, staged);
            }
            performers[performer.slot.formation] = character;
            return staged;
        });
        this.positions = new MvPositions(performers);
        // What a performer holds stands beside the performers, and its tracks find it by its names; those of its script, by theirs
        // where a track has its own name.
        this.musicItems = items;
        for (const item of items) this.scene.add(item.model.group);
        const routes = musicItemRoutes(items);
        for (const [name, item] of routes.objects) if (!this.targets.has(name)) this.targets.set(name, { rig: item.rig, staged: null, item });
        for (const [name, item] of routes.scripts) this.scriptedItems.set(name, item);
        this.drawables = [
            ...scenery, ...(penlight ? [penlight.model] : []), ...(effects?.drawables ?? []), ...this.characters, ...items,
            ...this.staged.flatMap(({ shadows }) => (shadows ? [shadows] : [])),
        ];
        // The camera is lifted by the heights of the performers, each at its position.
        const heights = new Array<number>(positions).fill(NaN), heelOffsets = new Array<number>(positions).fill(0), defaultHeelOffsets = new Array<number>(positions).fill(0);
        for (const performer of cast) {
            const at = performer.slot.formation;
            heights[at] = performer.height;
            defaultHeelOffsets[at] = performer.slot.info.defaultHeelOffset ?? 0;
        }
        for (const { performer, character } of this.staged) heelOffsets[performer.slot.formation] = character.heelOffset;
        const standIns = this.positions.standIns;
        this.camera.performers = { heights, heelOffsets, defaultHeelOffsets, standIn: position => standIns[position] ?? -1 };
        if (this.subCamera) this.subCamera.rig.performers = this.camera.performers;

        // The screens of the stage show the picture of the frame before; it is only kept once one asks for it.
        const subCamera = this.subCamera;
        const screens: MvStageScreens | null = scenery.length === 0 ? null : {
            subCamera: subCamera && {
                get manyCharacters() {
                    return subCamera.rig.manyCharacters;
                },
                picture: () => subCamera.view.target.last,
                aspect: subCamera.view.target.width / subCamera.view.target.height,
            },
            picture: () => renderer.picture,
            white: renderer.textures.named("white"),
            clear: renderer.textures.named("clear"),
        };
        for (const model of scenery) {
            const scripts = new MvStageScripts(model, renderer.stats, screens);
            this.stageScripts.push(scripts);
            scripts.adjust(formation => heights[formation] ?? NaN);
            // The game counts these scripts anew in each decoration, so of two decorations with one the later has the track; the stage itself has none.
            if (model.name.startsWith(MV_DECORATION_NAME)) {
                scripts.cameraSelected.forEach((node, i) => {
                    this.cameraSelected.set(`${MV_TRACK_STAGE_CAMERA_SELECT}${i}`, { node, renderers: model.renderers.filter(drawn => mvWithin(drawn.node, node)) });
                });
            }
            if (!model.animated) {
                this.still.add(model.name);
                continue;
            }
            const rig = mvModelRig(model.name, model);
            for (const { path, component } of scripts.attached) rig.attach(path, component);
            bind(rig, null);
        }
        // What hangs before the camera has the scripts of a stage, and the tracks of its name in the stage's timeline.
        let cameraDecoration: MvCameraDecoration | null = null;
        if (decoration) {
            const scripts = new MvStageScripts(decoration, renderer.stats, screens);
            this.stageScripts.push(scripts);
            scripts.adjust(formation => heights[formation] ?? NaN);
            cameraDecoration = new MvCameraDecoration(decoration, scripts, this.camera.node);
            if (cameraDecoration.rig) bind(cameraDecoration.rig, null);
            else this.still.add(MV_CAMERA_DECORATION_NAME);
        }
        this.cameraDecoration = cameraDecoration;
        this.overlay = cameraDecoration && { drawables: [cameraDecoration.model], beforePost: false };
        // The game draws with the mirror whose script ran last; of the stage's, the last in the order they are put up.
        const mirrors = this.stageScripts.flatMap(scripts => scripts.mirrors);
        this.mirror = this.planarReflection ? mirrors[mirrors.length - 1] ?? null : null;

        // The effects go below what their tracks are bound to, as the game binds those: the cameras, the performers by the
        // names of their motions, and the models of the stage by theirs.
        this.effects = effects;
        if (effects) {
            const bound = new Map<string, THREE.Object3D>([[MV_MAIN_CAMERA, this.camera.root]]);
            if (subRig) bound.set(MV_SUB_CAMERA_NAME, subRig.root);
            for (const staged of this.staged) {
                for (const [name, target] of this.targets) if (target.staged === staged && !bound.has(name)) bound.set(name, staged.character.group);
            }
            for (const [name, target] of this.targets) if (target.item && !bound.has(name)) bound.set(name, target.item.root);
            for (const model of scenery) if (!bound.has(model.name)) bound.set(model.name, model.root);
            effects.place(this.scene, name => bound.get(name) ?? null, renderer.stats, screens);
            for (const instance of effects.instances) instance.scripts?.adjust(formation => heights[formation] ?? NaN);
            // The track of a part of the stage sets the layer of all below it at every frame, so the effects placed there follow it (0680).
            for (const { node, renderers } of this.cameraSelected.values()) {
                for (const instance of effects.instances) {
                    if (!mvWithin(instance.model.group, node)) continue;
                    renderers.push(...instance.model.renderers, ...instance.particles.renderers, ...instance.trails.renderers);
                }
            }
        }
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
        // The shaders of post-processing are read beside everything else; a video is shown without it where they cannot be.
        const post = renderer.post?.load().catch(error => {
            // A request that stalled fails the load, which may be tried again.
            if (isStalled(error)) throw error;
            stats.note(MV_NOTE_POST, "shaders not read");
            return false;
        });
        post?.catch(() => {});
        // The timelines of the stage and of the penlights are played where the stage is put up; that of penlights that
        // are not published is not read, which is asked beside the timelines (where it cannot be told, it is read).
        const penlightAsset = options.stage?.penlight ?? null;
        const penlightKnown = penlightAsset ? publication.penlightModel(penlightAsset).then(found => found !== null, () => true) : Promise.resolve(false);
        const driven = !options.stage ? MV_DRIVEN_PARTS : [...MV_DRIVEN_PARTS, MV_STAGE_PART, ...(penlightAsset ? [MV_PENLIGHT_PART] : [])];
        progress("timelines", 0, driven.length);
        // The effects are read with the stage; a video is shown without them where they cannot be.
        const effectReading = options.stage && options.effects !== false ? readEffects(publication, mvId, stats, signal) : Promise.resolve(null);
        effectReading.catch(() => {});
        const read = await Promise.all(driven.map(async (name): Promise<Part | null> => {
            let part: Part | null = null;
            try {
                const asset = name === MV_PENLIGHT_PART && !(await penlightKnown) ? null : await publication.timelineAsset(mvId, name);
                part = asset && { name, asset, director: new MvDirector(parseTimeline(await publication.timeline(asset, { signal }))) };
            } catch (error) {
                // A stage or penlights whose timeline cannot be read, for whatever reason, stand as their models were made, with a note; any other timeline is needed.
                if (name !== MV_STAGE_PART && name !== MV_PENLIGHT_PART) throw error;
                stats.note(MV_NOTE_SCENERY, `${name} timeline ${mvUnreadReason(error, signal)}`);
            }
            progress("timelines", ++timelines, driven.length);
            return part;
        }));
        const parts = read.filter((part): part is Part => part !== null);
        if (parts.length === 0) throw new Error(`mv_player:video ${mvId} has no timeline`);
        const effectPart = await effectReading;

        // Who the timelines address. A performer without a track of its own stands as it was loaded, or waits out of sight:
        // that one is on the stage only for a track of another position that puts it there.
        const outputs = parts.flatMap(part => part.director.outputs);
        const trackNames = new Set(outputs.map(output => output.name));
        const guests = new Set(outputs.filter(output => output.track.type === MV_TRACK_OVERRIDE)
            .flatMap(output => readOverride(output.track).guests.map(guest => guest.performer)));
        const onStage = cast.filter(performer => {
            const presence = performerPresence(performer.slot, characterTracks(performer.slot, performer.male), trackNames);
            if (presence === "absent" && guests.has(performer.slot.formation)) return true;
            if (presence !== "bound") stats.note(MV_NOTE_PERFORMER, `position ${performer.slot.formation}: ${presence}`);
            return presence !== "absent";
        }).sort((a, b) => a.slot.formation - b.slot.formation);

        // What the performers hold: the game puts up an item where a timeline has a track of its names.
        const itemEntries = options.musicItems === false ? [] : musicItemEntries(cast.map(performer => performer.slot), trackNames);

        let modelled = 0;
        const decorationAsset = options.stage?.cameraDecoration ?? null;
        const modelCount = onStage.length + (options.stage ? 1 : 0) + (penlightAsset ? 1 : 0) + (decorationAsset ? 1 : 0) + (effectPart ? 1 : 0)
            + (itemEntries.length > 0 ? 1 : 0);
        progress("models", 0, modelCount);
        // The stage is read beside the performers.
        const staging = (options.stage ? loadStage(renderer, publication, options.stage, signal) : Promise.resolve([])).then(scenery => {
            if (options.stage) progress("models", ++modelled, modelCount);
            return scenery;
        });
        staging.catch(() => {});
        // And the penlights with it.
        const lighting = (penlightAsset ? loadPenlight(renderer, publication, penlightAsset, signal) : Promise.resolve(null)).then(penlight => {
            if (penlightAsset) progress("models", ++modelled, modelCount);
            return penlight;
        });
        lighting.catch(() => {});
        // And what hangs before the camera.
        const hanging = (decorationAsset ? loadCameraDecoration(renderer, publication, decorationAsset, signal) : Promise.resolve(null)).then(decoration => {
            if (decorationAsset) progress("models", ++modelled, modelCount);
            return decoration;
        });
        hanging.catch(() => {});
        // And the effects.
        const placing = (effectPart ? MvEffects.load(renderer, publication, effectPart.asset, effectPart.director, signal).catch(error => {
            stats.note(MV_NOTE_EFFECT, `models ${mvUnreadReason(error, signal)}`);
            return null;
        }) : Promise.resolve(null)).then(effects => {
            if (effectPart) progress("models", ++modelled, modelCount);
            return effects;
        });
        placing.catch(() => {});
        // And what the performers hold, with the shaders its script draws it with where one is published.
        const holding = (itemEntries.length > 0 ? loadMusicItems(renderer, publication, itemEntries, signal) : Promise.resolve([])).then(async models => {
            const swapped = models.some((model, i) => model !== null && !itemEntries[i].ownShaders);
            const read = (name: string): Promise<MvShader | null> => mvUnlessUnread(renderer.shaders.load(name), signal);
            const [opaque, transparent] = swapped ? await Promise.all([read(MV_MUSIC_ITEM_OPAQUE_SHADER), read(MV_MUSIC_ITEM_TRANSPARENT_SHADER)]) : [null, null];
            if (itemEntries.length > 0) progress("models", ++modelled, modelCount);
            return { models, shaders: { opaque, transparent } satisfies MvMusicItemShaders };
        });
        holding.catch(() => {});
        // The shader that marks where a stage's mirror is, which the game keeps in its client package; without it the mirror shows nothing.
        // A request for it that stalled fails the load, where the mirror is drawn.
        const mirrorStencil = options.stage?.planarReflection ? mvUnlessUnread(renderer.shaders.load(MV_MIRROR_STENCIL_SHADER), signal) : Promise.resolve(null);
        mirrorStencil.catch(() => {});
        // The material of the shadows below the toes, which the game keeps in its client package.
        const crossShadow = options.stage ? loadCrossShadowMaterial(renderer, publication, signal) : Promise.resolve(null);
        crossShadow.catch(() => {});
        const loaded = await Promise.allSettled(onStage.map(async performer => {
            const character = await MvCharacter.load(renderer, models, performer.parts, {
                place: performer.slot.formation,
                height: performer.height,
                heelOffset: !!performer.slot.info.isHeelOffset,
                skin: performer.skin,
                hairShadow: !!performer.slot.info.useHairShadow,
            }, signal);
            progress("models", ++modelled, modelCount);
            return character;
        }));
        const characters = loaded.flatMap(result => (result.status === "fulfilled" ? [result.value] : []));
        const failed = loaded.find(result => result.status === "rejected");
        let scenery: MvScenery[] = [];
        let penlight: MvPenlight | null = null;
        let decoration: MvScenery | null = null;
        let effects: MvEffects | null = null;
        let itemModels: Array<MvScenery | null> = [];
        let player: MvPlayer | null = null;
        /** What the player's constructor made of the context, should it fail half-way. */
        const partial: Array<{ dispose(): void }> = [];
        try {
            // Each is waited for, so that what was read is released where another was not.
            const { values, failure } = await mvSettle([staging, lighting, hanging, placing, holding]);
            [scenery, penlight, decoration, effects] = [values[0] ?? [], values[1] ?? null, values[2] ?? null, values[3] ?? null];
            itemModels = values[4]?.models ?? [];
            if (failure) throw failure.error;
            if (failed) throw (failed as PromiseRejectedResult).reason;
            const staged = onStage.map((performer, i): Loaded => {
                const face = characters[i].rendererOf(MV_EYE_NODE);
                return { performer, character: characters[i], eye: face ? new MvCharacterEye(face) : null };
            });
            // Each item is set up for its performer: the height, and the lift of the shoes its model has where it is on the stage.
            const itemShaders = values[4]?.shaders ?? { opaque: null, transparent: null };
            const items = itemEntries.flatMap((entry, i): MvMusicItem[] => {
                const model = itemModels[i];
                const performer = cast.find(candidate => candidate.slot.formation === entry.formation);
                if (!model || !performer) return [];
                // The lift is read from the performer's model; one not on the stage is not loaded, and its item stands unlifted. The
                // game lifts it all the same, which shows only where such an item is drawn while its performer is not (none is, so far).
                const character = staged.find(loaded => loaded.performer === performer)?.character;
                const setup = { height: performer.height, heelOffset: character?.heelOffset ?? 0 };
                return [new MvMusicItem(entry, model, setup, itemShaders, detail => stats.note(MV_NOTE_MUSIC_ITEM, detail))];
            });
            // Without their model, the timeline of the penlights moves nothing; without their prefabs, that of the effects is played all the same.
            const played = [...(penlight ? parts : parts.filter(part => part.name !== MV_PENLIGHT_PART)), ...(effectPart ? [effectPart] : [])];
            const made = new MvPlayer(renderer, played, staged, cast, scenery, options.stage ?? null, await crossShadow, penlight, decoration, effects, items, partial);
            player = made;
            // What the stage's mirror shows is drawn with passes of the materials' shaders that are only read for it.
            if (made.mirror) {
                const shaders = new Set(made.drawables.flatMap(drawable => drawable.draws.flatMap(draw => (draw.material ? [draw.material.shader] : []))));
                for (const item of made.musicItems) for (const material of item.materials) shaders.add(material.shader);
                await Promise.all([...shaders].map(shader => renderer.shaders.complete(shader)));
                made.mirrorStencil = await mirrorStencil;
            }
            // Every clip is asked for before the first arrives, so the total is known from the start.
            const motions: Motions = { done: 0, total: 0 };
            const bound = played.map(part => made.bind(publication, part, options, motions));
            progress("motions", 0, motions.total);
            await Promise.all(bound);
            await post;
            signal?.throwIfAborted();
            // Building the programs may hold the page up for a moment (where the context cannot build them on threads of its own): it is given the time to say so first.
            progress("shaders", 0, 1);
            await new Promise(resolve => setTimeout(resolve, 0));
            signal?.throwIfAborted();
            await renderer.prepare(made.overlay ? [...made.drawables, ...made.overlay.drawables] : made.drawables, made.mirror !== null, {
                global: new Map([[MV_PLANAR_KEYWORD, made.planarReflection]]),
                toggled: MV_TOGGLED_KEYWORDS,
                stencil: made.mirrorStencil,
                materials: [...made.clipMaterials, ...made.musicItems.flatMap(item => item.materials)],
                post: await made.postVariants(60, signal),
                signal,
            });
            progress("shaders", 1, 1);
            return made;
        } catch (error) {
            // Once there is a player it holds all of these, and the target of its sub camera and the shadows besides.
            if (player) {
                player.dispose();
            } else {
                for (const object of partial) object.dispose();
                for (const character of characters) character.dispose();
                for (const model of scenery) model.dispose();
                penlight?.dispose();
                decoration?.dispose();
                effects?.dispose();
                for (const model of itemModels) model?.dispose();
            }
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
        /** Reads the colour look-up of a clip, a texture of the timeline; one the player cannot read is noted and left out. */
        const readLut = (clip: MvLutClip): void => {
            if (clip.texture < 0) return;
            const object = part.director.timeline.document.objects[clip.texture];
            const label = `${part.name}: look-up ${object?.name ?? clip.texture}`;
            const image = readLutImage(object);
            if (typeof image === "string") {
                stats.note(MV_NOTE_POST, `${label}: ${image}`);
                return;
            }
            const texels = (): Promise<ArrayBuffer> => publication.bytes(part.asset, image.member, { signal: options.signal });
            pending.push(this.renderer.textures.cube(image.key, image.size, image.half, image.nearest, texels).then(texture => {
                clip.lut = { size: image.size, handle: texture.handle } as MvLutTexture;
            }, () => stats.note(MV_NOTE_POST, `${label}: not read`)));
        };
        /** Reads the materials of the timeline that are the objects `references`, each once; the map has those read so far, and null for one that cannot be. */
        const materials = new Map<number, MvMaterial | null>();
        const readMaterials = (references: readonly number[]): ReadonlyMap<number, MvMaterial | null> => {
            for (const reference of references) {
                if (reference < 0 || materials.has(reference)) continue;
                materials.set(reference, null);
                pending.push(loadTimelineMaterial(this.renderer, publication, part.asset, part.director.timeline, reference, options.signal).then(
                    material => {
                        materials.set(reference, material);
                        if (material) this.clipMaterials.push(material);
                    },
                    () => stats.note(MV_NOTE_SHADOW, `${part.name}: material ${reference} not read`),
                ));
            }
            return materials;
        };
        /** One output on one object: the clips `plays` says the object ever plays, bound to it. */
        const bound = (state: MvOutputState, rig: MvRig, plays: (clip: MvTimelineClip) => boolean): MvBoundOutput => {
            const layers: Array<Array<MvBoundClip | null>> = state.layers.map(mixer => mixer.clips.map(() => null));
            state.layers.forEach((mixer, layer) => mixer.clips.forEach((clip, input) => {
                const animation = clip.animation;
                if (!animation?.member || !plays(clip)) return;
                pending.push(clipOf(animation.member).then(data => {
                    layers[layer][input] = rig.bind(data, animation.loop, stats, options.bind);
                }));
            }));
            this.rigRoots.set(rig.animator, rig.root);
            return new MvBoundOutput(state, rig.animator, layers);
        };
        // The tracks that fill a position hand its motion tracks to whom they put there: those are bound to each such performer as well.
        const overrides = new Map<string, MvOverride>();
        for (const state of part.director.outputs) {
            if (state.track.type !== MV_TRACK_OVERRIDE) continue;
            const override = readOverride(state.track);
            if (!overrides.has(override.motion)) overrides.set(override.motion, override);
        }
        if (part.name === MV_EFFECT_PART && this.effects) pending.push(this.effects.bind(clipOf, stats, options.bind));
        for (const state of part.director.outputs) {
            const target = this.targets.get(state.name);
            const label = `${part.name}: ${state.name} · ${state.track.type}`;
            // A track of an object that is not on the stage is known and left out; any other that finds nothing is not handled.
            const unbound = UNSTAGED_OBJECTS.some(prefix => state.name.startsWith(prefix)) || isMusicItemTrack(state.name) ? MV_NOTE_IGNORED : MV_NOTE_TRACK;
            // The activation track of an item switches its game object.
            if (!state.animation && target?.item && state.track.type === ACTIVATION_TRACK) {
                this.others.push(new MvActivationHandler(part.director, state, { group: target.item.root }));
                continue;
            }
            if (!state.animation) {
                this.track(part.director, state, target?.staged ?? null, label, unbound, readLut, readMaterials);
                continue;
            }
            const override = overrides.get(state.name);
            const guests = new Map<MvCharacter, MvBoundOutput>();
            for (const guest of override?.guests ?? []) {
                const staged = this.staged.find(entry => entry.performer.slot.formation === guest.performer);
                if (!staged) continue;
                // A guest plays the clips that play while it has the place, to within a tick.
                const spans = override!.clips.filter(clip => clip.performer === guest.performer).map(clip => [timelineTick(clip.start), timelineTick(clip.end)]);
                guests.set(staged.character, bound(state, staged.rig, clip => spans.some(([from, to]) => clip.intervalStart <= to && from <= clip.intervalEnd)));
            }
            if (!target && guests.size === 0) {
                // A track of a model of the stage that is not there, or that nothing animates, moves nothing in the game either;
                // nor does the motion track of the build the performer of a position is not of. Nor does one of the penlights'
                // that names none of their objects: the game binds it to the object of the timelines, which has no animator.
                // Nor does one of the effects' that names nothing else: the game binds it to the node of the effects, which has no animator.
                const settled = this.still.has(state.name) || (part.name === MV_STAGE_PART && STAGE_MODEL.test(state.name))
                    || part.name === MV_PENLIGHT_PART || part.name === MV_EFFECT_PART || this.targets.has(otherBuildTrack(state.name) ?? "");
                if (!settled) stats.note(unbound, label);
                continue;
            }
            this.motions.push({
                own: target ? bound(state, target.rig, () => true) : null,
                formation: override ? override.formation : -1,
                guests: guests.size > 0 ? guests : null,
            });
        }
        await Promise.all(pending);
    }

    /**
     * Gives one of the game's own tracks its handler. `performer` is whom the track is bound to
     * when it is bound like an animation track, by the names of a performer's motion; `readLut`
     * reads the colour look-up of a clip.
     */
    private track(
        director: MvDirector, state: MvOutputState, performer: Staged | null, label: string, unbound: string, readLut: (clip: MvLutClip) => void,
        readMaterials: (references: readonly number[]) => ReadonlyMap<number, MvMaterial | null>,
    ): void {
        const stats = this.renderer.stats;
        const mixer = state.layers[0];
        /** The performer the game binds to a track of its own for performers, by the track's name. */
        const own = this.named.get(state.name) ?? null;
        const named = own?.character ?? null;
        const type = state.track.type;
        if (type === MV_TRACK_OVERRIDE) {
            // The track itself says which position it fills.
            const handler = new MvOverrideHandler(director, readOverride(state.track), this.positions);
            this.filling.push(handler);
            this.ordered.push(handler);
        } else if (type === ACTIVATION_TRACK || type === MV_TRACK_ACCESSORY) {
            if (!performer) stats.note(unbound, label);
            else if (type === ACTIVATION_TRACK) this.others.push(new MvActivationHandler(director, state, performer.character));
            else this.ordered.push(new MvAccessoryHandler(director, mixer.clips, performer.character));
        } else if (type === MV_TRACK_CHARACTER_SHADOW) {
            if (!own?.shadows) {
                stats.note(this.scenery.length === 0 ? MV_NOTE_IGNORED : unbound, label);
            } else {
                const materials = readMaterials(mixer.clips.map(clip => readShadowClip(clip).material));
                this.others.push(new MvShadowHandler(director, mixer, own.shadows, !!state.track.object.fields?.isAdjustShadowAlpha, materials));
            }
        } else if (type === MV_TRACK_REFLECTION_OFF_ALL) {
            const handler = new MvReflectionOffAllHandler(mixer);
            this.others.push(handler);
            this.reflectionOff.push(handler);
        } else if (
            type === MV_TRACK_MESH_OFF || type === MV_TRACK_HEEL_OFF || type === MV_TRACK_HEIGHT || type === MV_TRACK_CAMERA_SELECT || type === MV_TRACK_PARTS_AMBIENT
            || type === MV_TRACK_REFLECTION_OFF
        ) {
            if (!named) stats.note(unbound, label);
            else if (type === MV_TRACK_MESH_OFF) this.hiding.push(new MvMeshOffHandler(director, mixer, named));
            else if (type === MV_TRACK_REFLECTION_OFF) this.others.push(new MvReflectionOffHandler(mixer, named));
            else if (type === MV_TRACK_HEEL_OFF) this.others.push(new MvHeelOffHandler(mixer, named));
            else if (type === MV_TRACK_CAMERA_SELECT) this.others.push(new MvCameraSelectHandler(mixer, named));
            else if (type === MV_TRACK_PARTS_AMBIENT) this.others.push(new MvPartsAmbientHandler(director, mixer, named));
            // The track of a position's height follows whoever has the position's tracks.
            else this.others.push(new MvHeightHandler(director, mixer.clips, this.positions, this.positions.performers.indexOf(named)));
        } else if (type === MV_TRACK_SPRING_CONTROL || type === MV_TRACK_SPRING_SLOW) {
            if (!own) stats.note(unbound, label);
            else if (type === MV_TRACK_SPRING_SLOW) this.others.push(new MvSpringSlowHandler(mixer, own.character));
            // The game keeps what to give back after a clip only for a performer the video's data marks; the track changes nothing of any other.
            else if (own.performer.slot.info.isUseSpringBoneController) this.others.push(new MvSpringControlHandler(director, mixer.clips, own.character));
        } else if (type === MV_TRACK_DECORATION_POST) {
            // It has nothing to act on where nothing hangs before the camera.
            if (!this.overlay) {
                stats.note(MV_NOTE_IGNORED, label);
            } else {
                const handler = new MvDecorationPostHandler(director, mixer.clips);
                this.others.push(handler);
                this.overlayBeforePost.push(handler);
            }
        } else if (type === MV_TRACK_MUSIC_ITEM_UV_SCROLL || type === MV_TRACK_MUSIC_ITEM_SCALE_OVERRIDE) {
            // The script of an item that is not put up takes nothing.
            const item = this.scriptedItems.get(state.name);
            if (!item) stats.note(MV_NOTE_IGNORED, label);
            else if (type === MV_TRACK_MUSIC_ITEM_UV_SCROLL) this.others.push(new MvMusicItemUvScrollHandler(director, mixer.clips, item));
            else this.others.push(new MvMusicItemScaleOverrideHandler(director, mixer.clips, item));
        } else if (type === MV_TRACK_MUSIC_ITEM_OPACITY) {
            // The game binds the item's game object to it, where the track's mixer takes only the item's script: it changes nothing.
            stats.note(MV_NOTE_IGNORED, label);
        } else if (type === MV_TRACK_LIVE_EFFECT) {
            // The effects play their own tracks; without their prefabs, nothing is placed.
            if (!this.effects) stats.note(MV_NOTE_IGNORED, label);
        } else if (type === MV_TRACK_WATER_SURFACE) {
            // The game binds the water where the video switches its mirrors on: the first of the stage's, then of its decorations'.
            const water = this.planarReflection ? this.stageScripts.flatMap(scripts => scripts.waters)[0] : undefined;
            if (!water) stats.note(unbound, label);
            else this.others.push(new MvWaterSurfaceHandler(director, mixer.clips, water));
        } else if (type === MV_TRACK_STAGE_CAMERA_SELECT) {
            const selected = this.cameraSelected.get(state.name);
            if (!selected) stats.note(unbound, label);
            else this.others.push(new MvStageCameraSelectHandler(mixer, selected.renderers));
        } else if (isPostTrack(type) || type === MV_TRACK_LUT) {
            const effect = this.renderer.post?.effect;
            if (!effect) {
                stats.note(MV_NOTE_IGNORED, label);
            } else if (type === MV_TRACK_LUT) {
                const handler = new MvLutHandler(director, mixer, effect);
                handler.clips.forEach(readLut);
                this.luts.push(handler);
                this.postOutputs.push({ director, state, track: null, lut: handler.clips });
            } else {
                const track = new MvPostTrack(state.track, mixer.clips);
                this.post.push(new MvPostTrackHandler(director, mixer, track, effect));
                this.postOutputs.push({ director, state, track, lut: null });
            }
        } else {
            stats.note(UNSTAGED_TRACKS.has(type) ? MV_NOTE_IGNORED : MV_NOTE_TRACK, label);
        }
    }

    /** What the game's own tracks say of the performers at the time the timelines were evaluated at. */
    private tracks(): void {
        for (const { performer, character } of this.staged) character.show(!performer.slot.loadInactive);
        for (const track of this.hiding) track.apply();
        this.positions.reset();
        for (const track of this.filling) track.clear();
        for (const track of this.ordered) track.apply();
        for (const track of this.others) track.apply();
        if (this.overlay) this.overlay.beforePost = this.overlayBeforePost.some(track => track.playing);
        // The stage's own mirror, where the video switches the game's mirrors on: the floors that have one then show it.
        this.renderer.keyword(MV_PLANAR_KEYWORD, this.planarReflection);
        this.renderer.mirror(this.mirror, this.mirrorStencil, this.planarSorting);
        // The game leaves the mirror image of the performers out where no performer has one.
        this.renderer.reflections = this.reflections && this.scenery.length > 0 && !this.planarReflection && !this.reflectionOff.some(track => track.hiding)
            && !this.characters.every(character => character.reflectionHidden);
        // Post-processing is as the game makes it but for what the tracks say of this moment: first those without a clip, then those with one.
        const effect = this.renderer.post?.effect;
        if (effect) {
            effect.reset();
            for (const track of this.post) track.prepare();
            for (const track of this.post) track.apply();
            for (const track of this.luts) track.apply();
        }
    }

    /**
     * Writes the animation of the timelines to the objects, each output's to whoever has its
     * track at the moment. An object no output plays on is left as it is: a performer that has
     * given a position back keeps the pose it had there.
     */
    private animate(): void {
        this.applyMotions();
        this.effects?.animate(this.stagePose);
    }

    /** Writes the animation of the timelines to the objects (`animate`), but for the effects' own; to those `only` has, where it is given. */
    private applyMotions(only: ReadonlySet<MvAnimator> | null = null): void {
        const { playing, driven } = this;
        const holders = this.positions.holders;
        playing.length = 0;
        driven.clear();
        for (const motion of this.motions) {
            const holder = motion.guests ? holders[motion.formation] : null;
            const output = (holder && motion.guests?.get(holder)) ?? motion.own;
            if (!output || (only && !only.has(output.animator))) continue;
            playing.push(output);
            driven.add(output.animator);
        }
        for (const animator of driven) animator.begin();
        for (const output of playing) output.apply();
        for (const animator of driven) animator.write();
    }

    /**
     * Poses what the effects hang from at an earlier time of the video, for what an instance makes
     * anew of the times before a seek (`MvEffects.animate`), and back at the time being evaluated
     * (`restore`): the timelines evaluated then, the game's tracks (which place the performers and
     * scale them), the animation of the animators that move the node the instance hangs from
     * written, and the cameras placed as their scripts place them. The world matrices are left to
     * those who read them. What the physics swings is left as the animation poses it, and the
     * scripts of the performers and of the stage do not run: nothing the effects hang from in the
     * game's videos is moved by them (an assumption). An object no output plays on then keeps the
     * pose it has, as in playing.
     */
    private readonly stagePose: MvStagePose = {
        pose: (time: number, below: THREE.Object3D): void => this.poseAt(time, this.moversOf(below)),
        restore: (): void => this.poseAt(this.evaluating, null),
    };

    /** The time `evaluate` brings the stage to. */
    private evaluating = 0;

    /** Poses the stage at `time` (`stagePose`), the animation of those of `only` alone where it is given. */
    private poseAt(time: number, only: ReadonlySet<MvAnimator> | null): void {
        for (const director of this.directors) director.evaluate(time);
        this.tracks();
        this.applyMotions(only);
        const renderer = this.renderer;
        this.camera.lateUpdate(renderer.width / renderer.height);
        const sub = this.subCamera;
        if (sub) sub.rig.lateUpdate(sub.view.target.width / sub.view.target.height);
    }

    /** The animators that move `node`: those of an output whose node is it or above it. */
    private moversOf(node: THREE.Object3D): Set<MvAnimator> {
        let found = this.movers.get(node);
        if (found) return found;
        found = new Set();
        const above = new Set<THREE.Object3D>();
        for (let at: THREE.Object3D | null = node; at; at = at.parent) above.add(at);
        for (const [animator, root] of this.rigRoots) if (above.has(root)) found.add(animator);
        this.movers.set(node, found);
        return found;
    }

    /**
     * What of the performers follows their motion at `time`. The world matrices of the scene must
     * be current, and are again after. A performer that is not in the scene is left as it is.
     */
    private follow(time: number): void {
        if (!this.physics) return;
        const ahead = time - this.stepped;
        let frames = 0;
        if (!(Math.abs(ahead) <= SPRING_REACH)) {
            // The first frame, or the video has been taken elsewhere: what swings starts from rest.
            for (const character of this.characters) character.physics.asleep = true;
            this.stepped = time;
        } else if (ahead < 0) {
            this.stepped = time;
        } else {
            frames = Math.floor(ahead * SPRING_RATE + 1e-6);
            this.stepped += frames / SPRING_RATE;
        }
        for (const character of this.characters) {
            const physics = character.physics;
            // A performer whose meshes are hidden goes on swinging, as in the game; one that is not in the scene does not.
            if (!character.group.visible || (this.skipHidden && !character.visible)) {
                physics.asleep = true;
                continue;
            }
            physics.constrain();
            if (physics.asleep) physics.settle();
            else physics.step(frames);
        }
    }

    /** What the scripts of the objects do in the frame of `time`. The world matrices of the scene must be current. */
    private scripts(time: number): void {
        const globals = this.renderer.globals;
        this.settings.update(globals);
        this.ambient.update(globals);
        this.directional.update(globals);
        for (const light of this.lights) light.update(globals, this.camera.node);
        for (const { character, eye } of this.staged) {
            eye?.update();
            character.update(this.directional.forward, this.directional.shading);
        }
        for (const scripts of this.stageScripts) scripts.update(time);
        this.effects?.update(time);
        this.penlight?.update();
    }

    /** The object of the scene a script of the stage names: the node the main camera stands on, or a node of the stage. */
    private readonly find = (name: string): THREE.Object3D | null => {
        if (name === MV_MAIN_CAMERA_NODE) return this.camera.stand;
        for (const scripts of this.stageScripts) {
            const found = scripts.find(name);
            if (found) return found;
        }
        return null;
    };

    /**
     * The sets of keywords the composite of post-processing is drawn with over the whole video
     * (`MvUber.keywordsOf`), each once, as its tracks make them at every frame of `fps`
     * (`mvSweepPostSliced`), the page going on meanwhile. None where post-processing cannot run;
     * without any tracks, the one the effect has as it stands (the glow it starts with).
     */
    async postVariants(fps = 60, signal?: AbortSignal): Promise<Array<Set<string>>> {
        if (!this.renderer.post?.available) return [];
        return mvPostVariants(this.postOutputs, fps, signal);
    }

    /** Brings the stage to `time`, in seconds from the start of the video. */
    evaluate(time: number): void {
        const renderer = this.renderer;
        this.evaluating = time;
        if (this.scriptsFirst && this.time === this.time) this.scripts(time);
        for (const director of this.directors) director.evaluate(time);
        this.tracks();
        this.animate();
        this.scene.updateMatrixWorld(true);
        this.follow(time);
        if (!this.scriptsFirst || this.time !== this.time) this.scripts(time);
        // The script of what a performer holds runs after all animation, by the mirror image of the performer at its position.
        const performers = this.positions.performers;
        for (const item of this.musicItems) item.lateUpdate(performers[item.entry.formation]?.reflectionHidden ?? false);

        this.camera.lateUpdate(renderer.width / renderer.height);
        // What hangs before the camera is scaled to its field of view after it.
        this.cameraDecoration?.lateUpdate(this.camera.camera.fov, renderer.width / renderer.height);
        const sub = this.subCamera;
        if (sub) sub.rig.lateUpdate(sub.view.target.width / sub.view.target.height);
        // The effects that hang from the cameras move with them.
        this.effects?.lateUpdate();
        renderer.globals.setCamera(this.camera.camera, renderer.width, renderer.height);
        // What of the stage follows the camera, now that it stands.
        for (const scripts of this.stageScripts) scripts.follow(renderer.globals.eye, this.find);
        this.effects?.follow(renderer.globals.eye, this.find);
        const effect = renderer.post?.effect;
        if (effect) {
            // The depth of field is focused where the camera says, and blurs as its tracks say.
            effect.focusDistance = this.camera.focusDistance;
            effect.cocParams(this.coc);
            renderer.globals.setFocus(this.coc[0], this.coc[1]);
        } else {
            renderer.globals.setFocus(this.camera.focusDistance);
        }
        renderer.globals.setTime(time);
        this.time = time;
    }

    /** Draws the stage as it was last evaluated. */
    render(): void {
        const other = this.otherView();
        this.subCameraDrew = other !== null;
        const views = other ? MV_VIEW_ALL : MV_VIEW_MAIN;
        for (const model of this.scenery) if (model.shownIn(views)) model.pose(views);
        if (this.penlight?.model.shownIn(views)) this.penlight.pose(views);
        this.effects?.pose(this.camera.camera, views, other?.camera ?? null);
        for (const character of this.characters) if (character.shownIn(views)) character.pose(views);
        for (const item of this.musicItems) if (item.shownIn(views)) item.pose(views);
        for (const { shadows } of this.staged) shadows?.pose(views, this.shadows);
        const overlay = this.overlay && this.cameraDecoration?.model.shownIn(MV_VIEW_MAIN) ? this.overlay : null;
        if (overlay) this.cameraDecoration?.pose();
        this.renderer.render(this.drawables, other, overlay);
    }

    /**
     * What the camera of the screens draws in the frame last evaluated; null where it does not.
     * The game has it draw while a screen that shows it is in the scene; here such a screen must
     * also be drawn in the picture, and in sight. The camera may draw the performers side by
     * side, which the player does not: the screens then show their own background.
     */
    private otherView(): MvOtherView | null {
        const sub = this.subCamera;
        if (!sub || !this.drawsSubCamera) return null;
        if (sub.rig.manyCharacters) {
            if (!this.sideBySide) this.renderer.stats.note(MV_NOTE_IGNORED, `${MV_SUB_CAMERA_NAME}: the performers side by side`);
            this.sideBySide = true;
            return null;
        }
        const seen = this.stageScripts.some(scripts => scripts.watching.some(screen => rendererDrawn(screen, MV_VIEW_MAIN) && this.renderer.sees(screen)));
        return seen ? sub.view : null;
    }

    /** Releases the performers, what they hold and the stage. The renderer stays with its owner, its post-processing set as the game makes it. */
    dispose(): void {
        this.renderer.post?.effect.reset();
        // The stage's mirror is drawn from the draws of the stage, which go with it.
        this.renderer.mirror(null, null);
        for (const { shadows } of this.staged) shadows?.dispose();
        this.subCamera?.view.target.dispose();
        for (const character of this.characters) character.dispose();
        for (const item of this.musicItems) item.dispose();
        for (const model of this.scenery) model.dispose();
        this.penlight?.dispose();
        this.cameraDecoration?.dispose();
        this.effects?.dispose();
        this.scene.clear();
    }
}

/**
 * The timeline of the effects of video `mvId`, as a part of the video; null where the video has
 * none, or where it is not published. One that cannot be read, for whatever reason, is noted,
 * and the video is played without its effects.
 */
async function readEffects(publication: MvPublication, mvId: number, stats: MvRenderer["stats"], signal?: AbortSignal): Promise<Part | null> {
    try {
        const asset = await publication.effectAsset(mvId);
        if (!asset) {
            stats.note(MV_NOTE_EFFECT, "missing");
            return null;
        }
        return { name: MV_EFFECT_PART, asset, director: new MvDirector(parseTimeline(await publication.effectTimeline(asset, { signal }))) };
    } catch (error) {
        stats.note(MV_NOTE_EFFECT, `timeline ${mvUnreadReason(error, signal)}`);
        return null;
    }
}
