/**
 * The effects of a video in the scene (sekai-exporter `docs/spec/music-video-effect.md`): the
 * prefabs the clips of its tracks of effects place (`core/effect.ts`), each an instance of a scene
 * of the effects' model file.
 *
 * As the game does when it builds the timeline, each clip of a track that plays gets an instance
 * of its own, whose root is switched on whatever its prefab stores. Before the first frame the
 * instance is placed below the object its track is bound to, keeping the transform its prefab
 * stores for its root; where the node its template names is not there, the game fails to place it,
 * and it stays at the origin of the scene. While its clip plays the instance is shown, with every
 * renderer the game collected switched on, and its animation clip is played at the time since the
 * clip started; otherwise it is not drawn at all.
 *
 * The animation clip of a clip plays on the first animator of the instance the game finds (the
 * root's, or the first below it), as another output over what that animator's controller plays.
 * An animator that is switched off plays nothing. What the controllers play is given as one clip
 * each (`animatorClip`). A controller plays from the moment the game switches the instance on, as
 * it builds the timeline, whether the instance is drawn or not: none of the game's animators stops
 * while it is not seen (`animatorCulling`). Its clip is therefore played at the time of the video,
 * the game building its timelines a moment before the video starts, which is taken as none.
 *
 * The particle systems the game collects play from the start of the clip, restarted each time it
 * starts (`particles.ts`), with the trails their particles leave; the trail renderers of the
 * nodes (`trails.ts`) keep where their nodes have been as the video plays, and after a seek play
 * the instance's clips over the time of the trail before to find it again; so do the particle
 * systems whose particles take something of where their nodes have been. Where the instance hangs
 * below something else than the node of the effects (a performer's bone, a camera, a part of the
 * stage), the player poses that too at those times (`MvStagePose`), so that what follows a
 * performer's hand is found sought as it is played. The scripts of the instances are those of a stage
 * (`components/stage.ts`), and the effects' own: `BrightnessMaterial` gives the renderer of a
 * particle system its strength, `ParticleShaderSettings` changes nothing that is drawn, and
 * `EffectDrawCameraSelectController` chooses the cameras that draw its node and all below it.
 *
 * The cameras: an instance starts on the layer of both the main camera and that of the screens.
 * An `EffectDrawCameraSelectController` notes the value it stores as it starts, which is as the
 * timeline is built, before any clip plays; then, where a clip changes the value to differ from
 * the one it noted, it moves its node and all below it to the layer of the value and notes it
 * (`MvLayerKindWatch`). The value is read from the clips themselves, the clip's own at the time
 * since the clip started over its controller's at that of the video, on a grid of frames from the
 * start of the clip, so that a seek finds what playing finds. Its node is taken to be there while
 * the instance is shown, and the script to stay enabled, as every one the game has is on the root
 * of its prefab and no clip switches it. An instance placed below a part of a stage whose cameras
 * a stage track chooses is drawn by the cameras of that track (`player.ts`); the scripts here run
 * after the tracks, which in the game run after them, but no video has both on one node.
 */
import * as THREE from "three";
import { clone as cloneSkeletal } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Costume3dAssetDocument, Costume3dComponent } from "@/types/costume3d";
import type { MvObject } from "@/types/mv";
import { MvRig, MV_NOTE_IGNORED } from "./binding.ts";
import type { MvBindOptions, MvBoundClip } from "./core/animator.ts";
import type { MvClip } from "./core/clipBinary.ts";
import type { MvDirector, MvOutputState } from "./core/director.ts";
import { MV_VALUE_INTEGER, MvClipSampler } from "./core/clipBinary.ts";
import { MV_CLASS_SCRIPT, type MvComponent } from "./core/components.ts";
import { collectedNodes, findEffectParent, MV_LAYER_KIND_STEP, MvLayerKindWatch, readEffectTemplate, type MvEffectTemplate } from "./core/effect.ts";
import { crc32 } from "./core/hash.ts";
import { mvSettle } from "./core/settle.ts";
import { MV_EFFECT_DRAW_CAMERA_SELECT } from "./core/scripts.ts";
import { MV_SCENE_TREE, mvWithin, nameGameObject } from "./hierarchy.ts";
import { MV_LOOP_USE_SOURCE, type MvTimelineClip } from "./core/timeline.ts";
import { MV_PARTICLE_CURVE_STEP, MV_PARTICLE_FIELDS, MvParticleCurves } from "./core/particleCurves.ts";
import { MV_VIEW_ALL, MV_VIEW_MAIN, mvViewsOf } from "./core/view.ts";
import type { MvDrawable, MvDrawRenderer } from "./draw.ts";
import { MvParticleSystems } from "./particles.ts";
import { MvTrailRenderers } from "./trails.ts";
import { MvSpriteMasks } from "./spriteMasks.ts";
import { MvSpriteRenderers } from "./spriteRenderers.ts";
import { MvStageScripts, type MvStageScreens } from "./components/stage.ts";
import type { MvPublication } from "./publication.ts";
import type { MvRenderer } from "./renderer.ts";
import { MvScenery, readModelFile, type MvModelFile } from "./scenery.ts";
import type { MvStats } from "./stats.ts";

/**
 * What poses the stage the instances of effects hang from at another time of the video, for what
 * an instance makes anew of the times before (`MvEffects.animate`): the performers, the cameras and
 * the stage as the timelines have them then (the world matrices are not brought up to date); and
 * back as they are in the frame being evaluated. What the physics swings is posed as the
 * animation leaves it.
 */
export interface MvStagePose {
    /** Poses, at `videoTime`, what `below` (the node an instance hangs from) moves with. */
    pose(videoTime: number, below: THREE.Object3D): void;
    restore(): void;
}

/** The kind of note of the effects. */
export const MV_NOTE_EFFECT = "effect";
/** The class of the tracks of effects. */
export const MV_TRACK_LIVE_EFFECT = "LiveEffectTrack";

/**
 * The classes of the components the effects' documents list that the player does not run, noted:
 * none now. The sprite masks are run (`spriteMasks.ts`), and the sprite renderers
 * (`spriteRenderers.ts`). The colliders (`BoxCollider`, `MeshCollider`) draw nothing and
 * are left over in the prefabs: no trigger module of the effects lists one, and the systems that
 * collide with the world, which would need them, are noted as such (`core/particles.ts`).
 */
const NOT_RUN = new Set<string>();

/** What a node of the effects' model file says of its animator (`extras`). */
interface AnimatorExtras {
    name?: string;
    active?: boolean;
    animator?: boolean;
    animatorEnabled?: boolean;
    animatorClip?: number;
}

const extrasOf = (object: THREE.Object3D): AnimatorExtras => object.userData as AnimatorExtras;

/** One animator of an instance: what its controller plays, and over that the clip's own clip on the first. */
interface Animator {
    readonly rig: MvRig;
    /** The path of its node below the root of the instance's model. */
    readonly base: string;
    /** The member that holds the clip of its controller, and that of the clip's own clip. */
    readonly controllerClip: string | null;
    readonly ownClip: string | null;
    controller: MvBoundClip | null;
    own: MvBoundClip | null;
}

/** The effects' asset and the objects of its document, which the sprite masks, the texture sheets of sprites and the sprite renderers take their sprites from. */
interface EffectsDocument {
    readonly asset: Costume3dAssetDocument;
    readonly objects: readonly MvObject[];
}

/** The instance of one clip of a track of effects. */
export class MvEffectInstance {
    /** The track and the clip, for the notes. */
    readonly label: string;
    /** The clip of the timeline that shows it. */
    readonly clip: MvTimelineClip;
    readonly template: MvEffectTemplate;
    readonly model: MvScenery;
    /** Every component of the scene the effects' document lists, the scripts and the particle systems. */
    readonly components: readonly Costume3dComponent[];
    /** The nodes whose components the game collects as it builds the instance (`collectedNodes`), in depth-first order. */
    readonly collected: ReadonlySet<THREE.Object3D>;
    readonly animators: Animator[] = [];
    /** The particle systems the game collects, which play from the start of the clip. */
    readonly particles: MvParticleSystems;
    /** The trails of its nodes (`TrailRenderer`). */
    readonly trails: MvTrailRenderers;
    /** Its sprite masks (`SpriteMask`), which the particles of some of its renderers, or of others, are drawn inside or outside of. */
    readonly masks: MvSpriteMasks;
    /** Its sprites (`SpriteRenderer`). */
    readonly sprites: MvSpriteRenderers;
    scripts: MvStageScripts | null = null;
    /** Its scripts that choose the cameras of their nodes, a node before what hangs from it; made as its clips are bound. */
    cameras: CameraSelect[] = [];
    /** The time since the clip started, as the timeline was last evaluated. */
    time = 0;

    constructor(
        label: string, clip: MvTimelineClip, template: MvEffectTemplate, model: MvScenery, components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>,
        particles: MvParticleSystems, trails: MvTrailRenderers, masks: MvSpriteMasks, sprites: MvSpriteRenderers,
    ) {
        this.label = label;
        this.clip = clip;
        this.template = template;
        this.model = model;
        this.components = components;
        this.collected = collected;
        this.particles = particles;
        this.trails = trails;
        this.masks = masks;
        this.sprites = sprites;
    }

    /** Whether the instance is shown: its clip plays. */
    get shown(): boolean {
        return this.model.group.visible;
    }
}

/** The instances of the clips of one track of effects, in the order of the inputs of its mixer; null for a clip that places nothing. */
interface Track {
    readonly state: MvOutputState;
    readonly instances: ReadonlyArray<MvEffectInstance | null>;
}

/** The effects of a video. */
export class MvEffects {
    /** The node `Effect` below the root of the video, where the tracks that name nothing else place their effects. */
    readonly root = new THREE.Group();
    /** The instances shown in the frame being animated (`animate`). */
    private readonly shown: MvEffectInstance[] = [];
    readonly instances: readonly MvEffectInstance[];
    /** What the renderer draws of the effects: the models of the instances, and their particles. */
    readonly drawables: readonly MvDrawable[];
    private readonly tracks: readonly Track[];
    private readonly director: MvDirector;

    private constructor(tracks: Track[], director: MvDirector) {
        this.tracks = tracks;
        this.director = director;
        this.instances = tracks.flatMap(track => track.instances.filter((instance): instance is MvEffectInstance => instance !== null));
        this.drawables = this.instances.flatMap(instance => [instance.model, instance.particles, instance.trails, instance.masks, instance.sprites]);
        nameGameObject(this.root, "Effect");
    }

    /**
     * Reads the prefabs the tracks of effects of `director`, the timeline of the effects' asset
     * `asset`, place, and makes an instance for each clip. A clip whose prefab the player cannot
     * read places nothing, with a note.
     */
    static async load(renderer: MvRenderer, publication: MvPublication, asset: Costume3dAssetDocument, director: MvDirector, signal?: AbortSignal): Promise<MvEffects> {
        const stats = renderer.stats;
        const document = director.timeline.document;
        const states = director.outputs.filter(state => state.track.type === MV_TRACK_LIVE_EFFECT);
        const templates = states.map(state => state.layers[0].clips.map(clip => {
            const template = readEffectTemplate(clip, document);
            if (typeof template === "string") {
                stats.note(MV_NOTE_EFFECT, `${state.name} #${clip.index}: ${template}`);
                return null;
            }
            return template;
        }));
        const scenes = [...new Set(templates.flat().flatMap(template => (template ? [template.scene] : [])))];
        if (scenes.length === 0) return new MvEffects(states.map(state => ({ state, instances: state.layers[0].clips.map(() => null) })), director);
        const [file, components] = await Promise.all([
            readModelFile(publication, asset),
            Promise.all(scenes.map(scene => publication.sceneComponents(asset, scene, { signal }))),
        ]);
        signal?.throwIfAborted();
        const componentsOf = new Map(scenes.map((scene, i) => [scene, components[i]]));
        // Every instance is waited for, so that where one fails those made beside it are released, and none is made after.
        const { values, failure } = await mvSettle(templates.flatMap((track, t) => track.map(async (template, input): Promise<MvEffectInstance | null> => {
            const state = states[t];
            if (!template) return null;
            const clip = state.layers[0].clips[input];
            const label = `${state.name} #${clip.index}`;
            const source = file.gltf.scenes[template.scene];
            if (!source) {
                stats.note(MV_NOTE_EFFECT, `${label}: no scene ${template.scene}`);
                return null;
            }
            return instantiate(renderer, publication, { asset, objects: document.objects }, file, source, label, clip, componentsOf.get(template.scene) ?? [], template, signal);
        })));
        if (failure) {
            for (const instance of values) {
                if (!instance) continue;
                instance.particles.dispose();
                instance.trails.dispose();
                instance.masks.dispose();
                instance.sprites.dispose();
                instance.model.dispose();
            }
            throw failure.error;
        }
        let next = 0;
        const tracks = states.map((state, t): Track => ({ state, instances: templates[t].map(() => values[next++] ?? null) }));
        return new MvEffects(tracks, director);
    }

    /**
     * Places each instance below the object its track is bound to: the one `bound` gives for the
     * name of the track, or the node `Effect`. `scene` is the root of the video, which holds that
     * node and the instances the game fails to place. `screens` is what the screens among the
     * effects show (`MvStageScripts`).
     */
    place(scene: THREE.Object3D, bound: (name: string) => THREE.Object3D | null, stats: MvStats, screens: MvStageScreens | null): void {
        scene.add(this.root);
        for (const { state, instances } of this.tracks) {
            const object = bound(state.name) ?? this.root;
            for (const instance of instances) {
                if (!instance) continue;
                const parent = findEffectParent(object, instance.template.parentNodeName, MV_SCENE_TREE);
                if (!parent) stats.note(MV_NOTE_EFFECT, `${state.name}: no node ${instance.template.parentNodeName}`);
                (parent ?? scene).add(instance.model.group);
                instance.scripts = new MvStageScripts(instance.model, stats, screens, instance.particles.renderers);
                rigsOf(instance, stats);
            }
        }
    }

    /**
     * Binds the clips of the instances, which `clipOf` reads by their members. Call after `place`,
     * before the first frame.
     */
    async bind(clipOf: (member: string) => Promise<MvClip>, stats: MvStats, options: MvBindOptions = {}): Promise<void> {
        const pending: Array<Promise<void>> = [];
        for (const instance of this.instances) {
            for (const animator of instance.animators) {
                if (animator.controllerClip) {
                    pending.push(clipOf(animator.controllerClip).then(clip => void (animator.controller = animator.rig.bind(clip, MV_LOOP_USE_SOURCE, stats, options))));
                }
                if (animator.ownClip) {
                    pending.push(clipOf(animator.ownClip).then(clip => void (animator.own = animator.rig.bind(clip, MV_LOOP_USE_SOURCE, stats, options))));
                }
            }
        }
        await Promise.all(pending);
        for (const instance of this.instances) {
            instance.cameras = camerasOf(instance);
            animateParticles(instance);
        }
    }

    /**
     * Shows the instances whose clips play as the timeline was last evaluated, and writes their
     * animation; hides the others. Before the world matrices are brought up to date. Where the
     * trails of an instance, or what its particle systems keep of where their nodes have been, do
     * not go on from the last frame, they are made anew from the clips at the times before
     * (`MvTrailRenderers.seek`, `MvParticleSystems.seek`); `stage` poses what an instance that hangs
     * below something else than the node of the effects hangs from (a performer's hand, a camera,
     * a part of the stage) at those times, and poses it back after.
     */
    animate(stage: MvStagePose | null = null): void {
        const { ended, time: videoTime } = this.director;
        // The instances shown, each at its time, gathered before any is sought: posing the stage evaluates the timelines again.
        const shown = this.shown;
        shown.length = 0;
        for (const { state, instances } of this.tracks) {
            for (const instance of instances) if (instance) instance.model.group.visible = false;
            if (ended) continue;
            const mixer = state.layers[0];
            for (let n = 0; n < mixer.activeCount; n++) {
                const input = mixer.active[n];
                const instance = instances[input];
                if (!instance) continue;
                instance.model.group.visible = true;
                // The clip's own clip at the time since the clip started, the controllers' at that of the video.
                instance.time = mixer.times[input];
                shown.push(instance);
            }
        }
        let posed = false;
        for (const instance of shown) {
            const time = instance.time;
            const trails = instance.trails.stale(time), particles = instance.particles.stale(time);
            if (trails || particles) {
                const parent = instance.model.group.parent;
                const outside = stage !== null && parent !== null && parent !== this.root;
                const poseAt = (at: number): void => {
                    const then = videoTime - (time - at);
                    if (outside) {
                        stage.pose(then, parent);
                        posed = true;
                    }
                    animateInstance(instance, at, then);
                };
                if (trails) instance.trails.seek(time, poseAt);
                if (particles) instance.particles.seek(time, poseAt);
            }
            animateInstance(instance, time, videoTime);
            for (const select of instance.cameras) select.apply(time, videoTime);
        }
        if (posed) stage!.restore();
        shown.length = 0;
    }

    /** What the scripts of the instances shown do after the animation of the frame of `time` (`MvStageScripts.update`). */
    update(time: number): void {
        for (const instance of this.instances) if (instance.shown) instance.scripts?.update(time);
    }

    /** What the scripts of the instances shown do once the camera stands (`MvStageScripts.follow`). */
    follow(eye: THREE.Vector3, find: (name: string) => THREE.Object3D | null): void {
        for (const instance of this.instances) if (instance.shown) instance.scripts?.follow(eye, find);
    }

    /** Brings the world matrices of the instances shown up to date, after whatever they hang from has moved: the cameras stand last. */
    lateUpdate(): void {
        for (const instance of this.instances) if (instance.shown) instance.model.group.updateMatrixWorld(true);
    }

    /**
     * Poses the instances that the cameras `views` draw, and works out their particles and their
     * trails, facing `camera`, and `sub`, the camera of the screens, where it draws (`MvParticleSystems.draw`).
     */
    pose(camera: THREE.PerspectiveCamera, views = MV_VIEW_MAIN, sub: THREE.PerspectiveCamera | null = null): void {
        for (const instance of this.instances) {
            if (!instance.model.shownIn(views)) continue;
            instance.model.pose(views);
            instance.particles.draw(instance.time, camera, views, sub);
            instance.trails.draw(instance.time, camera, views, sub);
            instance.masks.pose(views);
            instance.sprites.pose(views);
        }
    }

    dispose(): void {
        for (const instance of this.instances) {
            instance.particles.dispose();
            instance.trails.dispose();
            instance.masks.dispose();
            instance.sprites.dispose();
            instance.model.dispose();
        }
        this.root.removeFromParent();
    }
}

/** Writes the animation of `instance`: its clip's own clip at `time` since the clip started, its controllers' at `videoTime`. */
function animateInstance(instance: MvEffectInstance, time: number, videoTime: number): void {
    for (const { rig, controller, own } of instance.animators) {
        if (!controller && !own) continue;
        const animator = rig.animator;
        animator.begin();
        for (const [clip, at] of [[controller, videoTime], [own, time]] as const) {
            if (!clip) continue;
            clip.sample(at);
            animator.add(clip, 1);
            animator.closeLayer(1);
            animator.closeOutput(1);
        }
        animator.write();
    }
}

/**
 * The instance of `source`, a scene of the effects' model file, that clip `label` places, with
 * the components `components` of that scene: a copy of the scene put together as the game builds
 * it. Its root is switched on, and every renderer the game collects is switched on as well, for the
 * instance is only drawn while its clip plays.
 */
async function instantiate(
    renderer: MvRenderer, publication: MvPublication, effects: EffectsDocument, file: MvModelFile, source: THREE.Object3D, label: string, clip: MvTimelineClip,
    components: readonly Costume3dComponent[], template: MvEffectTemplate, signal?: AbortSignal,
): Promise<MvEffectInstance> {
    const copy = cloneSkeletal(source);
    const original = new Map<THREE.Object3D, THREE.Object3D>();
    const pair = (from: THREE.Object3D, to: THREE.Object3D): void => {
        original.set(to, from);
        from.children.forEach((child, i) => pair(child, to.children[i]));
    };
    pair(source, copy);
    // The scripts of a stage go to the scripts of the instance; the rest are the effects' own.
    const scripts = components.filter(component => component.class === "MonoBehaviour");
    for (const component of components) if (NOT_RUN.has(component.class)) renderer.stats.note(MV_NOTE_IGNORED, `effect: ${component.class}`);
    // Named after the prefab, so that the notes of its instances are counted together.
    const prefab = (source.children[0] ? extrasOf(source.children[0]).name : undefined) ?? source.name;
    const model = await MvScenery.build(renderer, publication, file, copy, `effect ${prefab}`, scripts, { original, signal });
    const root = model.root;
    const stored = extrasOf(root);
    // Unity names an instance after its prefab.
    stored.name = `${stored.name ?? ""}(Clone)`;
    root.visible = true;
    const collected = new Set(collectedNodes(root, MV_SCENE_TREE, node => extrasOf(node).active !== false));
    for (const drawn of model.renderers) if (collected.has(drawn.node)) drawn.enabled = true;
    let particles: MvParticleSystems | null = null, masks: MvSpriteMasks | null = null, sprites: MvSpriteRenderers | null = null;
    const objects = { publication, asset: effects.asset, objects: effects.objects, signal };
    try {
        particles = await MvParticleSystems.build(renderer, file, model, components, collected, label, objects);
        masks = await MvSpriteMasks.build(renderer, publication, effects.asset, effects.objects, model, components, collected, signal);
        sprites = await MvSpriteRenderers.build(renderer, objects, file, model, components, collected);
        const trails = await MvTrailRenderers.build(renderer, model, components);
        return new MvEffectInstance(label, clip, template, model, components, collected, particles, trails, masks, sprites);
    } catch (error) {
        particles?.dispose();
        masks?.dispose();
        sprites?.dispose();
        model.dispose();
        throw error;
    }
}

/**
 * Gives an instance its animators, each the rig of its node: the first the game finds plays the
 * clip's own clip, over what its controller plays, and has one where the prefab gives it none;
 * every other one plays what its controller plays. One that is switched off plays nothing.
 */
function rigsOf(instance: MvEffectInstance, stats: MvStats): void {
    const { model, template } = instance;
    const root = model.root;
    const first = [...instance.collected].find(node => extrasOf(node).animator === true) ?? root;
    const nodes: THREE.Object3D[] = [];
    root.traverse(node => { if (node === first || extrasOf(node).animator === true) nodes.push(node); });
    const pathOf = new Map<THREE.Object3D, string>([[root, ""]]);
    for (const [path, node] of model.paths) if (!pathOf.has(node)) pathOf.set(node, path);
    for (const node of nodes) {
        const extras = extrasOf(node);
        const controllerClip = extras.animatorClip === undefined ? null : `clip/${extras.animatorClip}`;
        const ownClip = node === first ? template.clip : null;
        if (!controllerClip && !ownClip) continue;
        if (extras.animatorEnabled === false) {
            stats.note(MV_NOTE_EFFECT, `${model.name}: an animator that is switched off`);
            continue;
        }
        const base = pathOf.get(node);
        if (base === undefined) continue;
        const rig = new MvRig(model.name, node);
        const relative = (path: string): string | null => (base === "" ? path : path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null);
        for (const [path, object] of model.paths) {
            const below = relative(path);
            if (below !== null) rig.node(below, object);
        }
        for (const drawn of model.renderers) {
            const path = pathOf.get(drawn.node);
            const below = path === undefined ? null : path === base ? "" : relative(path);
            if (below === null) continue;
            rig.shapes(below, drawn.meshes);
            rig.renderer(below, drawn);
        }
        for (const drawn of [...instance.particles.renderers, ...instance.trails.renderers, ...instance.masks.renderers, ...instance.sprites.renderers]) {
            const path = pathOf.get(drawn.node);
            const below = path === undefined ? null : path === base ? "" : relative(path);
            if (below !== null) rig.renderer(below, drawn);
        }
        for (const { path, component } of [...(instance.scripts?.attached ?? []), ...instance.trails.attached, ...instance.particles.attached]) {
            const below = path === base ? "" : relative(path);
            if (below !== null) rig.attach(below, component);
        }
        instance.animators.push({ rig, base, controllerClip, ownClip, controller: null, own: null });
    }
}

/** The fields of a particle system the player works out the clips animating, by the hashes the clips name them by. */
let particleFields: Map<number, string> | null = null;

/** A curve of a bound clip that gives one field of a particle system. */
interface ParticleCurve {
    readonly name: string;
    readonly curve: number;
    readonly integer: boolean;
    /** The values at the frames of the grid, written as the clip is sampled. */
    readonly column: Float32Array;
}

/**
 * Gives the particle systems of `instance` the values its clips give their fields
 * (`MvParticleSystems.animate`): for each field of each system, the curve of the clip's own clip
 * that drives it, or that of a controller, the first animator that has one deciding, as the clip's
 * own clip plays over its controllers (`animateInstance`). Each is taken on the grid of frames from
 * the start of the clip (`MV_PARTICLE_CURVE_STEP`) up to its end: the clip's own clip at the time
 * since the clip started, a controller's at the time of the video then. Each clip is sampled once
 * for all the fields it gives.
 */
function animateParticles(instance: MvEffectInstance): void {
    const paths = instance.particles.paths;
    if (paths.length === 0) return;
    particleFields ??= new Map(MV_PARTICLE_FIELDS.map(name => [crc32(name), name]));
    const fields = particleFields;
    const { clip } = instance;
    const step = MV_PARTICLE_CURVE_STEP;
    const frames = Math.max(Math.ceil((clip.clipIn + clip.duration * clip.timeScale) / step - 1e-6), 0) + 2;
    const scale = clip.timeScale > 0 ? clip.timeScale : 1;
    // The curves each bound clip gives, and those each system takes.
    const sampled = new Map<MvBoundClip, { own: boolean; curves: ParticleCurve[] }>();
    const bySystem = new Map<string, Map<string, Float32Array>>();
    for (const path of paths) {
        const taken = new Map<string, Float32Array>();
        for (const animator of instance.animators) {
            const below = animator.base === "" ? path : path === animator.base ? "" : path.startsWith(`${animator.base}/`) ? path.slice(animator.base.length + 1) : null;
            if (below === null) continue;
            const hash = below === "" ? 0 : crc32(below);
            for (const [bound, own] of [[animator.own, true], [animator.controller, false]] as const) {
                if (!bound) continue;
                for (const binding of bound.clip.bindings) {
                    if (binding.classId !== 198 || binding.path !== hash || binding.script !== null) continue;
                    const name = fields.get(binding.attribute >>> 0);
                    if (name === undefined || taken.has(name)) continue;
                    let entry = sampled.get(bound);
                    if (!entry) sampled.set(bound, entry = { own, curves: [] });
                    const column = new Float32Array(frames);
                    entry.curves.push({ name, curve: binding.curve, integer: binding.valueType === MV_VALUE_INTEGER, column });
                    taken.set(name, column);
                }
            }
        }
        if (taken.size > 0) bySystem.set(path, taken);
    }
    if (bySystem.size === 0) return;
    for (const [bound, { own, curves }] of sampled) {
        const sampler = new MvClipSampler(bound.clip);
        for (let k = 0; k < frames; k++) {
            const at = k * step;
            sampler.sample(bound.clip.timeAt(own ? at : clip.start + (at - clip.clipIn) / scale, bound.loop));
            for (const curve of curves) curve.column[k] = curve.integer ? sampler.ints[curve.curve] : sampler.floats[curve.curve];
        }
    }
    instance.particles.animate(path => {
        const columns = bySystem.get(path);
        return columns ? new MvParticleCurves(columns, step) : null;
    });
}

/** The name of the field of `EffectDrawCameraSelectController` the clips change, as they name it. */
const LAYER_KIND = crc32("_displayCameraLayerKind");

/** A curve of a clip bound on an animator of an instance that gives the value of one script's field. */
interface FieldCurve {
    readonly clip: MvBoundClip;
    /** A sampler of its own, apart from the one that animates the instance. */
    readonly sampler: MvClipSampler;
    readonly curve: number;
    readonly integer: boolean;
}

/** One `EffectDrawCameraSelectController` of an instance, and the renderers of its node and of all below it. */
class CameraSelect {
    private readonly watch: MvLayerKindWatch;
    private readonly renderers: readonly MvDrawRenderer[];
    /** The curves of the clip's own clip and of the controllers that give its value, the first that does winning. */
    private readonly own: FieldCurve | null;
    private readonly controller: FieldCurve | null;
    /** Whether it has put its renderers on a layer of their own. */
    private moved = false;
    /** Where in the video the clip started, as the points looked at were read: the controllers are read at that and the time in the clip. */
    private start = NaN;

    constructor(stored: number, renderers: readonly MvDrawRenderer[], own: FieldCurve | null, controller: FieldCurve | null) {
        this.watch = new MvLayerKindWatch(stored);
        this.renderers = renderers;
        this.own = own;
        this.controller = controller;
    }

    /** Chooses the cameras of its renderers at `time` since the clip started, `videoTime` into the video. */
    apply(time: number, videoTime: number): void {
        // With no curve to change it, the value stays the one stored, and the instance on the layer of both.
        if (!this.own && !this.controller) return;
        // The clip placed elsewhere in the video gives the controllers' values at other times: what was looked at is looked at again.
        // A clip that plays faster or slower than the video drifts by less than half a step before that.
        const start = videoTime - time;
        if (this.controller && !this.own && !(Math.abs(start - this.start) < MV_LAYER_KIND_STEP / 2)) {
            this.watch.reset();
            this.start = start;
        }
        const kind = this.watch.advance(time, this.value);
        if (this.watch.chosen) {
            const cameras = mvViewsOf(kind);
            for (const renderer of this.renderers) renderer.cameras = cameras;
            this.moved = true;
        } else if (this.moved) {
            // Gone back to before the value changed: the instance is on the layer of both again.
            for (const renderer of this.renderers) renderer.cameras = MV_VIEW_ALL;
            this.moved = false;
        }
    }

    /** The value the clips give at `at` since the clip started. */
    private readonly value = (at: number): number => {
        if (this.own) return read(this.own, at);
        return this.controller ? read(this.controller, this.start + at) : this.watch.stored;
    };
}

function read(curve: FieldCurve, at: number): number {
    curve.sampler.sample(curve.clip.clip.timeAt(at, curve.clip.loop));
    return curve.integer ? curve.sampler.ints[curve.curve] : Math.trunc(curve.sampler.floats[curve.curve]);
}

/** The scripts of `instance` that choose the cameras of their nodes, with the curves of its bound clips that change their values. */
function camerasOf(instance: MvEffectInstance): CameraSelect[] {
    // One switched off does nothing; the game has none.
    const scripts = (instance.scripts?.effectCameras ?? []).filter(script => script.component.enabled);
    if (scripts.length === 0) return [];
    const { model } = instance;
    const all = [...model.renderers, ...instance.particles.renderers, ...instance.trails.renderers, ...instance.masks.renderers, ...instance.sprites.renderers];
    const made = scripts.map(({ path, node, component }) => {
        let own: FieldCurve | null = null, controller: FieldCurve | null = null;
        for (const animator of instance.animators) {
            const below = animator.base === "" ? path : path === animator.base ? "" : path.startsWith(`${animator.base}/`) ? path.slice(animator.base.length + 1) : null;
            if (below === null) continue;
            own ??= fieldCurve(animator.own, below);
            controller ??= fieldCurve(animator.controller, below);
        }
        return { depth: path === "" ? 0 : path.split("/").length, select: new CameraSelect(storedKind(component), all.filter(drawn => mvWithin(drawn.node, node)), own, controller) };
    });
    // A node's script before those below it, so that the deeper ones have the last word on their own nodes.
    return made.sort((a, b) => a.depth - b.depth).map(entry => entry.select);
}

function storedKind(component: MvComponent): number {
    return component.values[component.type.fields.indexOf("_displayCameraLayerKind")];
}

/** The curve of `clip` that gives `_displayCameraLayerKind` of the script at `path` below its animator's node; null where it has none. */
function fieldCurve(clip: MvBoundClip | null, path: string): FieldCurve | null {
    if (!clip) return null;
    const hash = path === "" ? 0 : crc32(path);
    const binding = clip.clip.bindings.find(binding => binding.classId === MV_CLASS_SCRIPT && binding.attribute === LAYER_KIND && binding.path === hash
        && binding.script === MV_EFFECT_DRAW_CAMERA_SELECT.script);
    if (!binding) return null;
    return { clip, sampler: new MvClipSampler(clip.clip), curve: binding.curve, integer: binding.valueType === MV_VALUE_INTEGER };
}
