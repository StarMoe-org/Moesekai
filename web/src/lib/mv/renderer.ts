/**
 * Draws what is in the scene of a video with the game's own programs: the primitives of whatever
 * the player hands it (`draw.ts`).
 *
 * A frame is drawn in the stages of the game's renderer for live shows. Each stage goes over the
 * materials in the order of their queues and draws the pass they have for it:
 *
 * 1. the opaque picture;
 * 2. the outlines: the same vertices pushed outwards, with the faces towards the camera left out;
 * 3. the mirror image of the performers on the floor, upside down below it, where the stage has
 *    a floor that shows it (`reflections`);
 * 4. eyes, brows and lashes again where the character's bit of the stencil still stands after
 *    its hair was drawn, so that they show through the hair. Only the materials whose queue lies
 *    between the face's and the hair's take part;
 * 5. the transparent picture: the materials whose queue lies past the opaque ones, from the
 *    farthest to the nearest. The floor that shows the mirror image is among them, and covers
 *    it partly. Before it the sprite masks mark their bit of the stencil (`spriteMasks.ts`), and
 *    the renderers they act on, of this stage and those after, test it in place of what their
 *    passes say (`core/spriteMask.ts`);
 * 6. what the performers hold while it is partly seen through, its picture and then its outline,
 *    in the order of 5;
 * 7. the mirror image of what the performers hold, as for 3.
 *
 * All but the fifth and the sixth go over the opaque materials. What a stage goes over is in the order of
 * `core/sort.ts`, and a mesh whose box the camera does not see is left out of all of them.
 *
 * Where a stage has a mirror of its own (`planar`), what the mirror shows is drawn first, into a
 * target of its own (`drawMirror`), and the floor reads it as `_ReflectionTex`.
 *
 * The frame is drawn into a target of its own and copied to the canvas; where the game's
 * post-processing is asked for and can run, it works on the frame in between (`post/pipeline.ts`).
 * Before it, the camera of the stage's screens may draw what it sees, in the same stages, into a
 * target of its own (`MvOtherView`). What hangs before the camera is drawn over the picture last,
 * in stages of its own (`MvOverlay`).
 */
import * as THREE from "three";
import type { MvShaderStateValue } from "@/types/mv";
import { MV_MIRROR_CUT, mvObliqueProjection, mvReflectionMatrix, mvViewPlane } from "./core/planar.ts";
import { MV_QUEUE_END, MV_QUEUE_OPAQUE_END, mvBoxInView, mvOpaqueOrder, mvTransparent, mvTransparentOrder, mvWorldBox } from "./core/sort.ts";
import { MV_VIEW_MAIN, MV_VIEW_SUB } from "./core/view.ts";
import { drawn, type MvDraw, type MvDrawRenderer, type MvDrawable, type MvRendererView } from "./draw.ts";
import { MvBindings } from "./gl/bindings.ts";
import { MvFade } from "./gl/fade.ts";
import { mvDrawOnce } from "./gl/firstDraw.ts";
import { MvProgram, type MvPendingProgram, type MvUniformSource, type MvValue } from "./gl/program.ts";
import { MvGpuSkinning } from "./gl/skin.ts";
import { MvPassState } from "./gl/state.ts";
import { MvRenderTarget } from "./gl/target.ts";
import { MvTextures } from "./gl/texture.ts";
import { MvGlobals } from "./globals.ts";
import type { MvMaterial } from "./material.ts";
import { MvPostPipeline } from "./post/pipeline.ts";
import type { MvPublication } from "./publication.ts";
import {
    MV_STAGE_BASE, MV_STAGE_EYELASH, MV_STAGE_OUTLINE, MV_STAGE_REFLECTION, MV_STAGE_REFLECTION_CASTER, MV_STAGE_TRANSPARENT_BASE, MV_STAGE_TRANSPARENT_OUTLINE,
    MV_STAGE_TRANSPARENT_REFLECTION, MvShaderLibrary,
    passOf, pickVariant, type MvPass, type MvShader, type MvVariant,
} from "./shaderProgram.ts";
import { MvStats } from "./stats.ts";
import { maskShownInMirror, MV_MASK_BIT, MV_MASK_INSIDE, MV_MASK_NONE, maskTest } from "./core/spriteMask.ts";
import { MV_SPRITE_MASK_PASS } from "./spriteMasks.ts";

/**
 * A stage of the frame: the passes it draws, the queues of the materials that take part, whether
 * those are the transparent ones, and whether it draws a mirror image (`MvRenderer.reflections`).
 */
interface Stage {
    tag: string;
    from: number;
    to: number;
    transparent: boolean;
    reflection: boolean;
}

const STAGES: readonly Stage[] = [
    { tag: MV_STAGE_BASE, from: 0, to: MV_QUEUE_OPAQUE_END, transparent: false, reflection: false },
    { tag: MV_STAGE_OUTLINE, from: 0, to: MV_QUEUE_OPAQUE_END, transparent: false, reflection: false },
    { tag: MV_STAGE_REFLECTION, from: 0, to: MV_QUEUE_OPAQUE_END, transparent: false, reflection: true },
    { tag: MV_STAGE_EYELASH, from: 2001, to: 2450, transparent: false, reflection: false },
    { tag: MV_STAGE_BASE, from: MV_QUEUE_OPAQUE_END + 1, to: MV_QUEUE_END, transparent: true, reflection: false },
    // What a performer holds while it is partly seen through: only its shader has passes for these.
    { tag: MV_STAGE_TRANSPARENT_BASE, from: MV_QUEUE_OPAQUE_END + 1, to: MV_QUEUE_END, transparent: true, reflection: false },
    { tag: MV_STAGE_TRANSPARENT_OUTLINE, from: MV_QUEUE_OPAQUE_END + 1, to: MV_QUEUE_END, transparent: true, reflection: false },
    // The game draws this one after the transparent picture, but of the opaque materials.
    { tag: MV_STAGE_TRANSPARENT_REFLECTION, from: 0, to: MV_QUEUE_OPAQUE_END, transparent: false, reflection: true },
];

/**
 * The stages of what hangs before the camera (`MvOverlay`): the passes its shaders have for no
 * stage in particular, of the opaque materials and then of the transparent ones, as the game's
 * `SekaiAfterPostProcessRenderPass` draws them.
 */
const OVERLAY_STAGES: readonly Stage[] = [
    { tag: MV_STAGE_BASE, from: 0, to: MV_QUEUE_OPAQUE_END, transparent: false, reflection: false },
    { tag: MV_STAGE_BASE, from: MV_QUEUE_OPAQUE_END + 1, to: MV_QUEUE_END, transparent: true, reflection: false },
];

/**
 * The stage of what a stage's mirror shows (`MvRenderer.drawMirror`): the game's
 * `PlanarReflectionPass` draws the passes for it of all queues at once, in the order it is given.
 */
const MIRROR_STAGES: readonly Stage[] = [{ tag: MV_STAGE_REFLECTION_CASTER, from: 0, to: MV_QUEUE_END, transparent: false, reflection: false }];

/** The size of the picture of what a mirror shows (`PlanarReflectionFeature_5bbf8be6`), whatever the size of the frame. */
const MIRROR_SIZE = 1024;

/** What a mirror shows is under this name for all shaders. */
const MIRROR_TEXTURE = "_ReflectionTex";

/**
 * Turns a picture upside down. The floor reads what its mirror shows at the point of the picture
 * that is as far from the top as it is from the bottom (`Sekai/Live/Stage/LightMap-Reflection`
 * takes 1.5 minus half of its height on the screen, which wraps to that), so the mirror's picture
 * is drawn upside down, which brings everything back where it is seen.
 */
const UPSIDE_DOWN = new THREE.Matrix4().makeScale(1, -1, 1);

/** The colours what hangs before the camera writes: the picture alone, the game's pass having no other target. */
const PICTURE_ONLY: readonly number[] = [0];

/** The keywords of a material that has none: those the mirror's stencil is drawn with. */
const NO_KEYWORDS: ReadonlySet<string> = new Set();

/** WebGL's `TEXTURE_2D`: the kind of texture a renderer may have of its own. */
const TEXTURE_2D = 0x0de1;

/** Unity's `unity_WorldTransformParams`: its last number is -1 for a primitive its matrix mirrors, which turns what a program works out from the winding around. */
const UPRIGHT = new Float32Array([0, 0, 0, 1]);
const MIRRORED = new Float32Array([0, 0, 0, -1]);

/**
 * What a program reads for one draw: the matrices of the primitive, what the renderer of the
 * primitive has for itself of the properties of its materials, and everything else through the
 * material.
 */
class DrawSource implements MvUniformSource {
    draw: MvDraw | null = null;
    private readonly globals: MvGlobals;

    constructor(globals: MvGlobals) {
        this.globals = globals;
    }

    value(name: string): MvValue | undefined {
        const draw = this.draw;
        if (!draw) return undefined;
        if (name === "hlslcc_mtx4x4unity_ObjectToWorld") return draw.objectToWorld;
        if (name === "hlslcc_mtx4x4unity_WorldToObject") return draw.worldToObject;
        if (name === "unity_WorldTransformParams") return draw.mirrored ? MIRRORED : UPRIGHT;
        // A primitive drawn in Unity's space is seen from there; nothing else of the scene's space is given it otherwise.
        if (draw.unitySpace) {
            if (name === "hlslcc_mtx4x4unity_MatrixVP") return this.globals.unityViewProjection;
            if (name === "hlslcc_mtx4x4unity_MatrixV") return this.globals.unityView;
        }
        const own = draw.renderer.overrides?.value(name);
        return own !== undefined ? own : draw.material.value(name);
    }

    texture(name: string, target: number): WebGLTexture | null {
        const draw = this.draw;
        if (!draw) return null;
        const own = target === TEXTURE_2D ? draw.renderer.overrides?.texture(name) : undefined;
        return own ?? draw.material.texture(name, target);
    }
}

/**
 * A camera drawn before the picture of a frame, for the picture to show what it draws: the
 * camera of the stage's screens (`components/subCamera.ts`). It draws what is drawn for it
 * (`core/view.ts`) into a target of its own, cleared to `background`, without post-processing;
 * from then on that is its target's last picture (`MvRenderTarget.last`).
 */
export interface MvOtherView {
    camera: THREE.PerspectiveCamera;
    target: MvRenderTarget;
    background: readonly [number, number, number];
}

/**
 * What hangs before the camera of the picture (`components/cameraDecoration.ts`), which the game
 * keeps on a layer of its own that the stages of the scene leave out. It is drawn after them, on
 * a depth of its own, into the picture alone: over the picture post-processing made, before the
 * fade of the picture to black or to white, and where a track has it so (`beforePost`), before
 * post-processing, which then works on it with the rest of the frame. Its primitives must be
 * posed for the picture.
 */
export interface MvOverlay {
    drawables: Iterable<MvDrawable>;
    beforePost: boolean;
}

/**
 * A stage's own mirror (`Sekai.Rendering.PlanarReflection`): the floor shows what is above it as
 * the game draws it (`MvRenderer.drawMirror`).
 */
export interface MvPlanarMirror {
    /** The node of the mirror: where it is and the way it points up give the plane. */
    node: THREE.Object3D;
    /**
     * The primitives of the meshes that are the mirror: where they are, the mirror shows
     * something. The game marks them whether their renderers draw or not.
     */
    draws: readonly MvDraw[];
}

/** The primitives one camera draws in a frame, in the order they are drawn in. */
interface Listed {
    opaque: MvDraw[];
    transparent: MvDraw[];
    /** The sprite masks that mark the stencil before the transparent picture (`spriteMasks.ts`). */
    masks: MvDraw[];
    /** Whether any primitive listed is of a renderer the masks act on, or any mask is: the masks' bit is then cleared and marked. */
    masked: boolean;
}

/** One draw as it was made, for a debugging view. */
export interface MvDrawRecord {
    stage: string;
    material: MvMaterial;
    pass: MvPass;
    variant: MvVariant;
    triangles: number;
}

export interface MvRendererOptions {
    /** How many of the colours the game's programs write are kept (`gl/target.ts`) while the frame is not post-processed; the picture alone unless said. */
    colors?: number;
    /** Whether the renderer has the game's post-processing (`MvRenderer.post`). */
    post?: boolean;
}

/** The colours post-processing reads: the picture, how far each pixel is out of focus, and the brightness that glows. */
const POST_COLORS = 3;

/** What else a video is prepared for (`MvRenderer.prepare`). */
export interface MvPrepareOptions {
    /** The keywords for all shaders as the video sets them, on or off. */
    global?: ReadonlyMap<string, boolean>;
    /** The keywords of materials the video switches on and off as it plays. */
    toggled?: Iterable<string>;
    /** The shader that marks where the stage's mirror is (`mirror`). */
    stencil?: MvShader | null;
    /** Materials no primitive has yet, which clips give some as the video plays (the shadows'). */
    materials?: Iterable<MvMaterial>;
    /** The keywords of the composite of post-processing at every moment of the video (`MvPlayer.postVariants`); without them, those of no effect. */
    post?: Iterable<ReadonlySet<string>>;
    /** Stops the waiting for the programs; those not built by then are built when first drawn with. */
    signal?: AbortSignal;
}

/** How long building programs on the page's own thread goes on before the page is given a moment, in milliseconds. */
const BUILD_SLICE = 50;

/** How long the context is waited for to have drawn once with the programs `prepare` built, at most, in milliseconds; after that the video plays all the same. */
const FIRST_DRAW_WAIT = 10_000;

/** The renderer of one canvas. */
export class MvRenderer {
    readonly gl: WebGL2RenderingContext;
    readonly stats = new MvStats();
    readonly globals = new MvGlobals();
    readonly textures: MvTextures;
    readonly shaders: MvShaderLibrary;
    /** Poses the meshes that follow a skeleton, where the context can. */
    readonly skinning: MvGpuSkinning;
    /** The colour behind everything that is drawn. */
    background: [number, number, number] = [0, 0, 0];
    /** Which of the target's colours is shown: 0, the picture. Another is shown as it was drawn. */
    shownColor = 0;
    /**
     * How bright the frame is shown on the canvas: 1 as it is drawn, 0 black. The game's fade to
     * black at the end of a video (`mvFade`) darkens the finished picture, post-processing and all.
     */
    fade = 1;
    /**
     * How opaque a white cover over the frame is: 0 none, 1 white. It goes over the darkened
     * frame, as the game's screen transition goes over its picture at the start of a video
     * (`mvStartCover`).
     */
    cover = 0;
    /**
     * The game's post-processing, for a renderer that was asked to have it. Frames go through it
     * once its shaders are read (`MvPostPipeline.load`) and while it is switched on.
     */
    readonly post: MvPostPipeline | null;
    /** Called for every draw of a frame while set. */
    record: ((draw: MvDrawRecord) => void) | null = null;
    /** Whether a mesh the camera does not see is left out. The picture is the same without; it only takes longer. */
    culling = true;
    /**
     * Whether the frame has the mirror image of the performers on the floor: the game draws it
     * where a stage is shown, as long as the stage has no mirror of its own and a track does not
     * leave it out. Set for each frame.
     */
    reflections = false;
    /**
     * The stage's own mirror, where the stage has one and the video switches it on; the floor
     * then shows what is above it. `planarSorting` draws what it shows from the farthest to the
     * nearest, as the game does where the video asks for it (`enablePlanarReflectionSorting`).
     * Set with `mirror`.
     */
    private planar: MvPlanarMirror | null = null;
    private planarSorting = false;
    /** The program that marks where the mirror is (`Sekai/Live/DrawStencil`), and what the mirror shows. */
    private mirrorShader: MvShader | null = null;
    private mirrorStencil: MvPass | null = null;
    private mirrorTarget: MvRenderTarget | null = null;
    /** How many primitives the last frame left out for being out of sight. */
    culled = 0;
    private readonly state: MvPassState;
    /** What the draws of the frame have bound; nothing is known of it between frames. */
    private readonly bindings: MvBindings;
    private readonly target: MvRenderTarget;
    private readonly fader: MvFade;
    private readonly colors: number;
    /** The programs built so far, by the variant they were built from; null for one that does not build on this device. */
    private readonly programs = new Map<string, MvProgram | null>();
    /**
     * The programs `prepare` has built ahead and not yet asked for, by their variant: handed to
     * the context where it builds them on threads of its own, and otherwise only waiting their
     * turn (null), since asking how the first of many came out would wait for all of them at once.
     */
    private readonly pending = new Map<string, { pass: MvPass; variant: MvVariant; started: MvPendingProgram | null }>();
    /** The variants handed to `warm` whose programs have not been drawn with once yet (`drawOnce`). */
    private readonly warmed: string[] = [];
    /** `KHR_parallel_shader_compile`, where the context builds programs on threads of its own. */
    private readonly parallel: object | null;
    /** For each material and pass, the variant its keywords choose, with those switched on for all shaders. */
    private readonly chosen = new WeakMap<MvMaterial, Map<MvPass, { revision: number; global: number; variant: MvVariant | null }>>();
    /** The keywords switched on for all shaders (Unity's `Shader.EnableKeyword`), and how often they changed. */
    private readonly globalKeywords = new Set<string>();
    private globalRevision = 0;
    /** The primitives of the frame being drawn, in the order they are drawn in: of the picture, and of another camera's. */
    private readonly listed: Listed = { opaque: [], transparent: [], masks: [], masked: false };
    private readonly otherListed: Listed = { opaque: [], transparent: [], masks: [], masked: false };
    private readonly mirrorListed: Listed = { opaque: [], transparent: [], masks: [], masked: false };
    private readonly mirrorView = new THREE.Matrix4();
    private readonly mirrorProjection = new THREE.Matrix4();
    private readonly mirrorPlane = new THREE.Vector3();
    private readonly mirrorPoint = new THREE.Vector3();
    private readonly overlayListed: Listed = { opaque: [], transparent: [], masks: [], masked: false };
    /** Counts the pictures drawn, one for each camera of a frame, so that a mesh is looked at once for each. */
    private frame = 0;
    private readonly box = new Float64Array(6);
    private readonly source: DrawSource;
    /** The material whose pass `stateNumber` reads the state of: the one being drawn. */
    private stateMaterial: MvMaterial | null = null;
    /** A value of the state of a pass: as given, or the material's property it names. */
    private readonly stateNumber = (value: MvShaderStateValue): number => (typeof value === "object" ? (this.stateMaterial as MvMaterial).number(value.property) : value);

    /** The shaders are read from `publication`; the picture is `width` by `height` pixels. */
    constructor(gl: WebGL2RenderingContext, publication: MvPublication, width: number, height: number, options: MvRendererOptions = {}) {
        this.gl = gl;
        this.parallel = gl.getExtension("KHR_parallel_shader_compile");
        this.source = new DrawSource(this.globals);
        this.textures = new MvTextures(gl);
        this.shaders = new MvShaderLibrary(asset => publication.shader(asset), this.stats);
        this.skinning = new MvGpuSkinning(gl, detail => this.stats.note("program", detail));
        this.state = new MvPassState(gl);
        this.bindings = new MvBindings(gl);
        this.colors = options.colors ?? 1;
        this.target = new MvRenderTarget(gl, width, height, { colors: this.colors });
        this.fader = new MvFade(gl);
        this.post = options.post
            ? new MvPostPipeline({
                gl, stats: this.stats, globals: this.globals, shaders: this.shaders, state: this.state, bindings: this.bindings, textures: this.textures,
                program: (pass, variant) => this.program(pass, variant),
                warm: (pass, variant) => this.warm(pass, variant),
            }, width, height)
            : null;
    }

    get width(): number {
        return this.target.width;
    }

    get height(): number {
        return this.target.height;
    }

    /** Gives the picture a new size. */
    resize(width: number, height: number): void {
        this.target.resize(width, height);
        this.post?.resize(width, height);
    }

    /**
     * The picture of the frame last shown, for what shows it in the next: a screen of a stage.
     * It may be another texture after every frame (`MvRenderTarget.last`); not to be asked for
     * while a frame is drawn.
     */
    get picture(): WebGLTexture {
        return this.post?.active ? this.post.picture : this.target.last;
    }

    /** Switches a keyword on or off for all shaders, as Unity's `Shader.EnableKeyword` does: a material has it as if it were its own. */
    keyword(name: string, on: boolean): void {
        if (this.globalKeywords.has(name) === on) return;
        if (on) this.globalKeywords.add(name);
        else this.globalKeywords.delete(name);
        this.globalRevision++;
    }

    /** The variant of `pass` the keywords of `material` choose, and those of all shaders; found again only when the keywords change. */
    private variant(material: MvMaterial, pass: MvPass): MvVariant | null {
        let passes = this.chosen.get(material);
        if (!passes) this.chosen.set(material, passes = new Map());
        let choice = passes.get(pass);
        if (!choice || choice.revision !== material.revision || choice.global !== this.globalRevision) {
            const keywords = this.globalKeywords.size === 0 ? material.keywords : new Set([...material.keywords, ...this.globalKeywords]);
            passes.set(pass, choice = { revision: material.revision, global: this.globalRevision, variant: pickVariant(pass, keywords) });
        }
        return choice.variant;
    }

    /**
     * The program of a variant, built the first time it is asked for, or finished then where
     * `prepare` started it. One that does not build is noted and skipped from then on.
     */
    private program(pass: MvPass, variant: MvVariant): MvProgram | null {
        const program = this.programs.get(variant.id);
        if (program !== undefined) return program;
        const pending = this.pending.get(variant.id);
        this.pending.delete(variant.id);
        return this.finish(variant.id, pending?.started ?? this.start(pass, variant));
    }

    /** Hands the program of a variant to the context to build. */
    private start(pass: MvPass, variant: MvVariant): MvPendingProgram {
        return MvProgram.start(this.gl, `${pass.shader}/${pass.name}`, variant.vertex, variant.fragment);
    }

    /** The program of the variant `id` as the context built it; null, and noted, where it did not. */
    private finish(id: string, started: MvPendingProgram): MvProgram | null {
        let program: MvProgram | null;
        try {
            program = started.finish(this.stats);
        } catch (error) {
            this.stats.note("program", error instanceof Error ? error.message : String(error));
            program = null;
        }
        // Building a program puts it in use, and may be asked for between two draws.
        this.bindings.forget();
        this.programs.set(id, program);
        return program;
    }

    /** Hands the program of a variant to the context to build, unless it is built or being built already. */
    private warm(pass: MvPass, variant: MvVariant): void {
        if (this.programs.has(variant.id) || this.pending.has(variant.id)) return;
        this.pending.set(variant.id, { pass, variant, started: this.parallel ? this.start(pass, variant) : null });
        this.warmed.push(variant.id);
    }

    /**
     * Draws once with each program `warm` has been given since the last time (`mvDrawOnce`), and
     * resolves once the context has done so, or has taken `FIRST_DRAW_WAIT` milliseconds. The
     * page goes on meanwhile.
     */
    private async drawOnce(signal?: AbortSignal): Promise<void> {
        const programs = this.warmed.flatMap(id => this.programs.get(id) ?? []);
        this.warmed.length = 0;
        const gl = this.gl;
        const drawn = mvDrawOnce(gl, programs, this.bindings);
        if (!drawn) return;
        const { fence } = drawn;
        try {
            const from = performance.now();
            while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost() && performance.now() - from < FIRST_DRAW_WAIT) {
                signal?.throwIfAborted();
                await new Promise(resolve => setTimeout(resolve, 4));
            }
        } finally {
            drawn.release();
        }
    }

    /**
     * Finishes the programs `prepare` built ahead. Where the context builds them on threads of
     * its own, each is finished once it is built, and the page goes on in between; elsewhere they
     * are built one after another, with a moment for the page every `BUILD_SLICE` milliseconds.
     * What is left when `signal` stops it is finished when first asked for.
     */
    private async settle(signal?: AbortSignal): Promise<void> {
        while (this.pending.size > 0) {
            signal?.throwIfAborted();
            const from = performance.now();
            for (const [id, { pass, variant, started }] of this.pending) {
                if (started && !started.done(this.parallel)) continue;
                this.pending.delete(id);
                this.finish(id, started ?? this.start(pass, variant));
                if (performance.now() - from > BUILD_SLICE) break;
            }
            if (this.pending.size > 0) await new Promise(resolve => setTimeout(resolve, this.parallel ? 4 : 0));
        }
    }

    /**
     * Builds the programs `drawables` are drawn with as they stand, so that their first frame
     * does not wait for them; with those of what a mirror shows, and the program that marks
     * where it is (`options.stencil`), where `mirrored` says so. `options.global` are the
     * keywords for all shaders as the video is to set them, and `options.toggled` those its
     * scripts and tracks switch on and off on materials as it plays: the variants each of them,
     * on or off, chooses are built too, so that a keyword that changes mid-video does not hold
     * up the frame it changes in. So are those of `options.materials`, which clips give to
     * primitives later, and the composites of post-processing of `options.post`.
     *
     * All are handed to the context at once, and resolves once they are built (`settle`) and
     * have each been drawn with once (`drawOnce`): where the context builds them on threads of
     * its own, the page goes on meanwhile.
     */
    async prepare(drawables: Iterable<MvDrawable>, mirrored = false, options: MvPrepareOptions = {}): Promise<void> {
        const stages = mirrored ? [...STAGES, ...MIRROR_STAGES] : STAGES;
        const global = new Set(this.globalKeywords);
        for (const [name, on] of options.global ?? []) {
            if (on) global.add(name);
            else global.delete(name);
        }
        const toggled = [...(options.toggled ?? [])];
        const stencil = mirrored && options.stencil ? passOf(options.stencil, MV_STAGE_BASE) : null;
        const stencilVariant = stencil && pickVariant(stencil, NO_KEYWORDS);
        if (stencil && stencilVariant) this.warm(stencil, stencilVariant);
        const built = new Set<MvMaterial>();
        const build = (material: MvMaterial): void => {
            if (built.has(material)) return;
            built.add(material);
            const own = new Set([...material.keywords, ...global]);
            for (const stage of stages) {
                const pass = passOf(material.shader, stage.tag);
                if (!pass) continue;
                // Every way the keywords the pass tells apart may be switched; there are seldom more than one.
                const switched = toggled.filter(name => pass.known.has(name));
                for (let ways = 0; ways < 1 << switched.length; ways++) {
                    const set = new Set(own);
                    switched.forEach((name, i) => {
                        if (ways & (1 << i)) set.add(name);
                        else set.delete(name);
                    });
                    const variant = pickVariant(pass, set);
                    if (variant) this.warm(pass, variant);
                }
            }
        };
        for (const drawable of drawables) {
            // A primitive may wait for its material, as a shadow does for a clip to give it one.
            for (const draw of drawable.draws) {
                if (draw.renderer.writesMask) this.program(MV_SPRITE_MASK_PASS, MV_SPRITE_MASK_PASS.variants[0]);
                else if (draw.material) build(draw.material);
            }
        }
        for (const material of options.materials ?? []) build(material);
        this.post?.prepare(options.post);
        await this.settle(options.signal);
        await this.drawOnce(options.signal);
    }

    /**
     * Gives the stage a mirror of its own (`MvPlanarMirror`), drawn with the game's `stencil`
     * shader, or takes it away. A video that switches the game's mirrors on (`keyword`
     * `_USE_PLANAR_REFLECTION`) without a mirror leaves the floor what a mirror that shows
     * nothing shows.
     */
    mirror(mirror: MvPlanarMirror | null, stencil: MvShader | null, sorting = false): void {
        if (mirror === this.planar && sorting === this.planarSorting && stencil === this.mirrorShader) return;
        this.planar = mirror;
        this.planarSorting = sorting;
        this.mirrorShader = stencil;
        this.mirrorStencil = (stencil && passOf(stencil, MV_STAGE_BASE)) ?? null;
        if (mirror && !this.mirrorTarget) this.mirrorTarget = new MvRenderTarget(this.gl, MIRROR_SIZE, MIRROR_SIZE, { point: true });
        this.globals.setTexture(MIRROR_TEXTURE, this.mirrorTarget?.texture(0) ?? null);
    }

    /** How the camera of the picture `stamp` sees the mesh of `renderer`: worked out once for each. The world matrices of the scene must be current. */
    private see(renderer: MvDrawRenderer, stamp: number): MvRendererView {
        const view = renderer.view;
        if (view.stamp === stamp) return view;
        view.stamp = stamp;
        const matrix = renderer.frame.matrixWorld.elements, eye = this.globals.eye;
        let x = matrix[12], y = matrix[13], z = matrix[14];
        view.inView = true;
        if (renderer.bounds) {
            const box = mvWorldBox(this.box, matrix, renderer.bounds);
            [x, y, z] = box;
            if (this.culling) view.inView = mvBoxInView(this.globals.frustum, box);
        }
        view.distance = Math.sqrt((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2) + renderer.fudge;
        return view;
    }

    /**
     * Whether the camera set on `globals` may see any of the mesh of `renderer`. The world
     * matrices of the scene must be current.
     */
    sees(renderer: MvDrawRenderer): boolean {
        if (!renderer.bounds || !this.culling) return true;
        return mvBoxInView(this.globals.frustum, mvWorldBox(this.box, renderer.frame.matrixWorld.elements, renderer.bounds));
    }

    /**
     * Draws a frame of `drawables` and shows it, after what `other` draws of them where it is
     * given, and with `overlay` over it. Their primitives must be posed for every camera that
     * draws, and the camera of the picture and the lights set on `globals`.
     */
    render(drawables: Iterable<MvDrawable>, other: MvOtherView | null = null, overlay: MvOverlay | null = null): void {
        const gl = this.gl;
        // The meshes the GPU poses, for whatever was posed.
        this.skinning.flush();
        this.culled = this.collect(drawables, MV_VIEW_MAIN, this.listed);
        // The primitives of the picture are in order before the other camera puts its own: the places it gives them are not read again.
        if (other) this.drawOther(drawables, other);
        // The game draws what the mirror shows for each camera, before the camera's own picture; for this one, after the other's.
        if (this.planar) this.drawMirror(drawables, MV_VIEW_MAIN);
        // What hangs before the camera is seen by it as well.
        let drawFront: (() => void) | null = null;
        if (overlay) {
            const front = this.overlayListed;
            this.culled += this.collect(overlay.drawables, MV_VIEW_MAIN, front);
            if (front.opaque.length > 0 || front.transparent.length > 0) drawFront = () => this.drawOverlay(front);
        }

        // A frame that is post-processed is drawn with the colours that reads, kept the way the game keeps them.
        const post = this.post?.active ? this.post : null;
        const processed = post !== null && this.shownColor === 0;
        this.target.configure(post ? POST_COLORS : this.colors, post !== null);
        this.state.reset();
        this.target.begin(this.background);
        this.drawStages(STAGES, this.target, this.listed);
        if (drawFront && (!processed || overlay?.beforePost)) drawFront();
        // The depth and stencil of the frame are done with; where what hangs before the camera is drawn, once it is (`drawOverlay`).
        if (!drawFront) this.target.invalidateDepth();
        if (post && processed) {
            post.render(this.target, overlay?.beforePost ? null : drawFront);
            gl.bindVertexArray(null);
            post.show();
        } else {
            gl.bindVertexArray(null);
            this.target.present(this.shownColor);
        }
        if (this.fade < 1 || this.cover > 0) {
            this.fader.apply(this.fade, this.cover);
            // It changed what the draws of the next frame take to be bound and set.
            this.bindings.forget();
            this.state.reset();
        }
    }

    /** Draws what `other` sees of `drawables` into its target; the camera of the picture is set on `globals` again after. */
    private drawOther(drawables: Iterable<MvDrawable>, other: MvOtherView): void {
        const globals = this.globals;
        const { camera, width, height } = globals.view;
        const target = other.target;
        globals.setCamera(other.camera, target.width, target.height);
        this.collect(drawables, MV_VIEW_SUB, this.otherListed);
        if (this.planar) this.drawMirror(drawables, MV_VIEW_SUB);
        this.state.reset();
        target.begin(other.background);
        this.drawStages(STAGES, target, this.otherListed);
        this.gl.bindVertexArray(null);
        target.invalidateDepth();
        target.finish();
        if (camera) globals.setCamera(camera, width, height);
    }

    /**
     * Draws what the stage's mirror shows to the camera set on `globals`, as the game's
     * `PlanarReflectionPass` does, into a target of its own that the floor reads: marks where
     * the mirror is in the stencil, then draws the passes for it (`MV_STAGE_REFLECTION_CASTER`)
     * of what `views` draws there, the scene turned over about the mirror. The camera is set on
     * `globals` again after.
     *
     * The game does not turn the winding around for the turned-over scene, which the passes
     * make up for by culling the faces in front; the picture is drawn upside down here
     * (`UPSIDE_DOWN`), which turns it once more, so the winding is turned around for all its draws.
     */
    private drawMirror(drawables: Iterable<MvDrawable>, views: number): void {
        const planar = this.planar, target = this.mirrorTarget, globals = this.globals;
        const { camera, width, height } = globals.view;
        if (!planar || !target || !camera) return;
        const node = planar.node.matrixWorld.elements;
        const up = this.mirrorPlane.set(node[4], node[5], node[6]).normalize();
        const point = this.mirrorPoint.set(node[12], node[13], node[14]);
        // The scene turned over about the mirror, seen from the camera.
        const view = this.mirrorView;
        mvReflectionMatrix(view.elements, up.toArray(), point.toArray());
        view.premultiply(camera.matrixWorldInverse);
        // What lies more than a little below the mirror, along the world's up, is cut off by the near plane.
        const cut = mvViewPlane(view.elements, [point.x, point.y - MV_MIRROR_CUT, point.z], up.toArray());
        const projection = this.mirrorProjection.copy(camera.projectionMatrix);
        mvObliqueProjection(projection.elements, cut);
        projection.premultiply(UPSIDE_DOWN);

        this.state.reset();
        target.begin([0, 0, 0]);
        this.bindings.forget();
        // Where the mirror is: marked as the camera sees it, upside down as the rest.
        const stencil = this.mirrorStencil;
        const variant = stencil && pickVariant(stencil, NO_KEYWORDS);
        const program = stencil && variant ? this.program(stencil, variant) : null;
        if (stencil && program) {
            globals.setMatrices(camera.matrixWorldInverse, this.mirrorProjection.copy(camera.projectionMatrix).premultiply(UPSIDE_DOWN));
            program.use(this.bindings);
            target.select(program.outputs);
            this.state.apply(stencil.state, value => (typeof value === "object" ? value.value : value));
            for (const draw of planar.draws) {
                if (draw.buffers.triangles === 0) continue;
                this.state.winding(!draw.mirrored);
                this.source.draw = draw;
                program.apply(this.source, this.stats, this.bindings);
                draw.buffers.draw(program);
            }
            this.source.draw = null;
            // The projection of what the mirror shows, which `copy` above replaced.
            projection.copy(camera.projectionMatrix);
            mvObliqueProjection(projection.elements, cut);
            projection.premultiply(UPSIDE_DOWN);
        }
        globals.setMatrices(view, projection);
        this.collectCasters(drawables, views, this.mirrorListed);
        this.drawStages(MIRROR_STAGES, target, this.mirrorListed, false, true);
        this.gl.bindVertexArray(null);
        target.invalidateDepth();
        globals.setCamera(camera, width, height);
    }

    /**
     * Puts in order into `listed` the primitives of `drawables` that one of the cameras `views`
     * draws, that the view set on `globals` sees, and that have a pass for what a mirror shows:
     * all in one list, by their queues and then, where the video asks for it, from the farthest
     * to the nearest (`planarSorting`). No sprite mask marks the mirror's picture, so the list is
     * never masked: a renderer drawn inside the masks is drawn as one they do not act on, and one
     * drawn outside them is left out (`maskShownInMirror`).
     */
    private collectCasters(drawables: Iterable<MvDrawable>, views: number, listed: Listed): void {
        const { opaque } = listed;
        opaque.length = listed.transparent.length = listed.masks.length = 0;
        listed.masked = false;
        const stamp = ++this.frame;
        for (const drawable of drawables) {
            if (!drawable.shownIn(views)) continue;
            for (const draw of drawable.draws) {
                if (draw.buffers.triangles === 0 || !drawn(draw, views) || !passOf(draw.material.shader, MV_STAGE_REFLECTION_CASTER)) continue;
                if (!maskShownInMirror(draw.renderer.mask)) continue;
                const view = this.see(draw.renderer, stamp);
                if (!view.inView) continue;
                const place = draw.place;
                place.layer = draw.renderer.layer;
                place.order = draw.renderer.order;
                place.queue = draw.material.queue;
                place.distance = view.distance;
                opaque.push(draw);
            }
        }
        opaque.sort(this.planarSorting ? (a, b) => mvTransparentOrder(a.place, b.place) : (a, b) => mvOpaqueOrder(a.place, b.place));
    }

    /** Draws what hangs before the camera, put in order into `listed`, over the picture of the frame, on a depth of its own (`MvOverlay`). */
    private drawOverlay(listed: Listed): void {
        this.state.reset();
        this.target.clearDepth();
        this.drawStages(OVERLAY_STAGES, this.target, listed, true);
        // It is the last to use the depth and stencil of the frame, before post-processing or after it.
        this.target.invalidateDepth();
    }

    /**
     * Puts in order into `listed` the primitives of `drawables` that one of the cameras `views`
     * draws and the camera set on `globals` sees, for the stages to go over. Says how many it
     * left out for being out of sight.
     */
    private collect(drawables: Iterable<MvDrawable>, views: number, listed: Listed): number {
        const { opaque, transparent, masks } = listed;
        opaque.length = transparent.length = masks.length = 0;
        listed.masked = false;
        const stamp = ++this.frame;
        let culled = 0;
        for (const drawable of drawables) {
            // One none of whose meshes is shown has nothing to draw; a character another camera draws alone is left out here.
            if (!drawable.shownIn(views)) continue;
            for (const draw of drawable.draws) {
                // A primitive whose buffers hold nothing now, as a particle system without a particle, has nothing to draw.
                if (draw.buffers.triangles === 0 || !drawn(draw, views)) continue;
                // A mask marks the stencil wherever it is, before the transparent picture; nothing else of it is drawn.
                if (draw.renderer.writesMask) {
                    masks.push(draw);
                    listed.masked = true;
                    continue;
                }
                const view = this.see(draw.renderer, stamp);
                if (!view.inView) {
                    culled++;
                    continue;
                }
                const place = draw.place;
                place.layer = draw.renderer.layer;
                place.order = draw.renderer.order;
                place.queue = draw.material.queue;
                place.distance = view.distance;
                if (draw.renderer.mask !== MV_MASK_NONE) listed.masked = true;
                (mvTransparent(place.queue) ? transparent : opaque).push(draw);
            }
        }
        // Sorting keeps the order of what is drawn and of its primitives where nothing tells two of them apart.
        opaque.sort((a, b) => mvOpaqueOrder(a.place, b.place));
        transparent.sort((a, b) => mvTransparentOrder(a.place, b.place));
        return culled;
    }

    /**
     * Draws what `collect` put in order into `listed` to `target`, begun, stage after stage; into
     * its picture alone where `picture` says so, and with the winding turned around where
     * `turned` does (`drawMirror`).
     */
    private drawStages(stages: readonly Stage[], target: MvRenderTarget, listed: Listed, picture = false, turned = false): void {
        const { opaque, transparent, masked } = listed;
        // From here to the last draw nothing but the draws binds a program, a texture or a uniform buffer.
        this.bindings.forget();
        let marked = false;
        for (const stage of stages) {
            if (stage.reflection && !this.reflections) continue;
            // The sprite masks mark their bit before the transparent picture, which the characters' bits are done with by then.
            if (masked && !marked && stage.transparent) {
                this.drawMasks(target, listed.masks, picture, turned);
                marked = true;
            }
            for (const draw of stage.transparent ? transparent : opaque) {
                const material = draw.material;
                if (material.queue < stage.from || material.queue > stage.to) continue;
                // Before the masks mark (an opaque queue, or the performers' mirror image on the floor,
                // drawn before the transparent picture) the bit holds what the characters left in it:
                // a renderer drawn inside the masks is drawn nowhere then, one drawn outside them
                // everywhere. A list nothing in which the masks act on is drawn as it is; so is what
                // a stage's mirror shows, which `collectCasters` has already chosen for the masks.
                const mask = masked ? draw.renderer.mask : MV_MASK_NONE;
                if (mask === MV_MASK_INSIDE && !marked) continue;
                const pass = passOf(material.shader, stage.tag);
                const variant = pass && this.variant(material, pass);
                const program = pass && variant ? this.program(pass, variant) : null;
                if (!pass || !variant || !program) continue;
                program.use(this.bindings);
                target.select(picture ? PICTURE_ONLY : program.outputs);
                this.stateMaterial = material;
                this.state.apply(pass.state, this.stateNumber);
                const test = marked ? maskTest(mask) : null;
                if (test) this.state.overrideStencil(test);
                this.state.winding(draw.mirrored !== turned);
                this.source.draw = draw;
                program.apply(this.source, this.stats, this.bindings);
                draw.buffers.draw(program);
                this.record?.({ stage: stage.tag, material, pass, variant, triangles: draw.buffers.triangles });
            }
        }
        this.source.draw = null;
    }

    /** Clears the sprite masks' bit of the stencil of `target`, and has each of `masks` mark it where it is (`core/spriteMask.ts`). */
    private drawMasks(target: MvRenderTarget, masks: readonly MvDraw[], picture: boolean, turned: boolean): void {
        this.state.clearStencil(MV_MASK_BIT);
        const pass = MV_SPRITE_MASK_PASS, variant = pass.variants[0];
        const program = this.program(pass, variant);
        if (!program) return;
        for (const draw of masks) {
            program.use(this.bindings);
            target.select(picture ? PICTURE_ONLY : program.outputs);
            this.stateMaterial = draw.material;
            this.state.apply(pass.state, this.stateNumber);
            this.state.winding(draw.mirrored !== turned);
            this.source.draw = draw;
            program.apply(this.source, this.stats, this.bindings);
            draw.buffers.draw(program);
            this.record?.({ stage: "SPRITEMASK", material: draw.material, pass, variant, triangles: draw.buffers.triangles });
        }
    }

    /** Releases everything the renderer made on the context. */
    dispose(): void {
        for (const program of this.programs.values()) program?.dispose();
        this.programs.clear();
        for (const { started } of this.pending.values()) started?.dispose();
        this.pending.clear();
        this.textures.dispose();
        this.skinning.dispose();
        this.post?.dispose();
        this.target.dispose();
        this.fader.dispose();
        this.mirrorTarget?.dispose();
    }
}
