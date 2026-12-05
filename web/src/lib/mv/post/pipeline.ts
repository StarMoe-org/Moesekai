/**
 * The game's post-processing: what is done to a frame between drawing it and showing it, with
 * the game's own programs.
 *
 * A frame comes as the colours its draws wrote (`gl/target.ts`). Post-processing is a row of
 * passes, each one triangle drawn over all of a picture (`gl/fullscreen.ts`) with a program that
 * reads the pictures before it; the last of them leaves the picture that is shown. The pictures
 * between are surfaces (`gl/surface.ts`).
 *
 * The shaders of the passes are read like any other (`shaderProgram.ts`). Until they are, and
 * where they are not published, a frame is shown as it was drawn.
 *
 * The row, as the game has it:
 *
 * 1. the composite (`uber.ts`): the frame with the lights over it, its colours looked up, the
 *    vignette, and whatever else the settings of the moment say (`core/postEffect.ts`);
 * 2. the fade of the whole picture to black or to white, where there is one. The game copies the
 *    picture back over the frame for it and fades from there.
 *
 * The passes that blur and that glow are not here yet: their effects do not show.
 */
import type { MvShaderStateValue } from "@/types/mv";
import { MvPostEffect } from "../core/postEffect.ts";
import type { MvBindings } from "../gl/bindings.ts";
import { MvFullscreen } from "../gl/fullscreen.ts";
import type { MvProgram, MvUniformSource, MvValue } from "../gl/program.ts";
import type { MvPassState } from "../gl/state.ts";
import { MvSurface } from "../gl/surface.ts";
import type { MvRenderTarget } from "../gl/target.ts";
import type { MvTextures } from "../gl/texture.ts";
import type { MvGlobals } from "../globals.ts";
import { pickVariant, type MvPass, type MvShaderLibrary, type MvVariant } from "../shaderProgram.ts";
import type { MvStats } from "../stats.ts";
import { MvUber } from "./uber.ts";

/** The kind of the notes of what post-processing could not do. */
export const MV_NOTE_POST = "post";

/** The shader whose one pass copies a picture. */
const COPY_SHADER = "Hidden/Sekai/PostEffect/Copy";
/** The shader of the composite, and where its passes stand in it: the first is the copy again. */
const UBER_SHADER = "Hidden/Sekai/V2/UberPost";
const UBER_PASSES = 5;
const UBER_FINAL = 1;
/** The shader whose one pass fades a picture. */
const FADE_SHADER = "Hidden/AfterPostProcess/FadeOutBlend";

/** WebGL's `TEXTURE_2D`. */
const TEXTURE_2D = 0x0de1;

/** The noise that moves the ripple over the picture, as the composite names it. */
const DISTORTION_NOISE = "_ScreenDistortionNoiseTexture";

/** The picture a pass works on, as the game's programs name it; they read all of it (`_BlitScaleBias`). */
const BLIT_TEXTURE = "_BlitTexture";
const WHOLE = new Float32Array([1, 1, 0, 0]);

/** The size of a picture is the uniform of this name after the sampler's (`mvTexelSize`). */
const TEXEL_SIZE = "_TexelSize";

const NO_KEYWORDS: ReadonlySet<string> = new Set();

/** The state of a pass that names a property is the property's default: no material stands behind these passes. */
const stateNumber = (value: MvShaderStateValue): number => (typeof value === "object" ? value.value : value);

/** What post-processing uses of the renderer it works for. */
export interface MvPostHost {
    readonly gl: WebGL2RenderingContext;
    readonly stats: MvStats;
    readonly globals: MvGlobals;
    readonly shaders: MvShaderLibrary;
    readonly state: MvPassState;
    readonly bindings: MvBindings;
    readonly textures: MvTextures;
    /** The program of a variant, built the first time it is asked for; null for one that does not build. */
    program(pass: MvPass, variant: MvVariant): MvProgram | null;
}

/** A picture a pass reads: its texture, and its size as a program is told it. */
interface Sampled {
    texture: WebGLTexture;
    target: number;
    texel: Float32Array | null;
}

/**
 * What the programs of the passes read. The game sets these for all programs at once and they
 * stay until set again, so here: what was last set by name, and for the rest what every program
 * of the game reads (`globals.ts`).
 */
export class MvPostSource implements MvUniformSource {
    private readonly globals: MvGlobals;
    private readonly values = new Map<string, MvValue>();
    private readonly samplers = new Map<string, Sampled>();

    constructor(globals: MvGlobals) {
        this.globals = globals;
        this.values.set("_BlitScaleBias", WHOLE);
    }

    /** Gives the uniform `name` a value. */
    set(name: string, value: MvValue): void {
        this.values.set(name, value);
    }

    /** Has the sampler `name` read `texture`, a 2D one unless `target` says otherwise; `texel` is its size (`mvTexelSize`), for a program that asks. */
    sample(name: string, texture: WebGLTexture, texel: Float32Array | null = null, target = TEXTURE_2D): void {
        const sampled = this.samplers.get(name);
        if (sampled) {
            sampled.texture = texture;
            sampled.target = target;
            sampled.texel = texel;
        } else {
            this.samplers.set(name, { texture, target, texel });
        }
    }

    /** Leaves the sampler `name` without a texture. */
    drop(name: string): void {
        this.samplers.delete(name);
    }

    value(name: string): MvValue | undefined {
        const own = this.values.get(name);
        if (own !== undefined) return own;
        if (name.endsWith(TEXEL_SIZE)) {
            const texel = this.samplers.get(name.slice(0, -TEXEL_SIZE.length))?.texel;
            if (texel) return texel;
        }
        return this.globals.value(name);
    }

    texture(name: string, target: number): WebGLTexture | null {
        const sampled = this.samplers.get(name);
        return sampled && sampled.target === target ? sampled.texture : null;
    }
}

/** The passes post-processing draws with. */
interface Passes {
    copy: MvPass;
    final: MvPass;
    fadeOut: MvPass;
}

/** Post-processing for one renderer. */
export class MvPostPipeline {
    /** Whether frames are post-processed at all; while not, they are shown as they were drawn. */
    enabled = true;
    /** What post-processing is set to; whoever plays a video writes it for every frame (`core/postEffect.ts`). */
    readonly effect = new MvPostEffect();
    /** What the programs of the passes read; a value set here stays. */
    readonly source: MvPostSource;
    private readonly host: MvPostHost;
    private readonly fullscreen: MvFullscreen;
    private readonly uber = new MvUber();
    private readonly fade = new Float32Array(4);
    /** A colour look-up of one texel, for where the composite has none to read; made when first needed. */
    private noLut: WebGLTexture | null = null;
    private passes: Passes | null = null;
    private reading: Promise<boolean> | null = null;
    /** The picture that is shown, made when it is first drawn to or asked for. */
    private output: MvSurface | null = null;
    private width: number;
    private height: number;

    /** The picture is `width` by `height` pixels. */
    constructor(host: MvPostHost, width: number, height: number) {
        this.host = host;
        this.width = width;
        this.height = height;
        this.source = new MvPostSource(host.globals);
        // Until a video brings a noise of its own the ripple has one that moves nothing.
        this.source.sample(DISTORTION_NOISE, host.textures.named("gray"));
        this.fullscreen = new MvFullscreen(host.gl);
    }

    /** Whether the frames are post-processed as things stand: it is switched on, and its shaders are read. */
    get active(): boolean {
        return this.enabled && this.passes !== null;
    }

    /**
     * Reads the shaders of the passes, once. Resolves to whether post-processing can run: it
     * cannot where one of them is not published or is not made as the game's is, which is noted.
     * A read that fails is tried again the next time.
     */
    load(): Promise<boolean> {
        if (!this.reading) {
            const reading = this.read().then(passes => {
                this.passes = passes;
                return passes !== null;
            });
            reading.catch(() => {
                if (this.reading === reading) this.reading = null;
            });
            this.reading = reading;
        }
        return this.reading;
    }

    private async read(): Promise<Passes | null> {
        const [copy, uber, fade] = await Promise.all([this.shader(COPY_SHADER, 1), this.shader(UBER_SHADER, UBER_PASSES), this.shader(FADE_SHADER, 1)]);
        return copy && uber && fade && { copy: copy[0], final: uber[UBER_FINAL], fadeOut: fade[0] };
    }

    /**
     * The passes of the shader `name`, which is to have `count` of them, each with a program: the
     * passes are told apart by where they stand. Null when it has not, with a note, and when the
     * shader is not published, which the library notes.
     */
    private async shader(name: string, count: number): Promise<MvPass[] | null> {
        const shader = await this.host.shaders.load(name);
        if (!shader) return null;
        if (shader.passes.length !== count || shader.passes.some(pass => pass.variants.length === 0)) {
            this.host.stats.note(MV_NOTE_POST, `${name}: ${shader.passes.length} passes for ${count}`);
            return null;
        }
        return shader.passes;
    }

    /** Builds the programs of the passes, so that the first frame does not wait for them. */
    prepare(): void {
        const passes = this.passes;
        if (!passes) return;
        // The composite as it is with no effect showing; its other variants are built when a video first has their effects show.
        for (const pass of [passes.copy, passes.final, passes.fadeOut]) this.program(pass, NO_KEYWORDS);
    }

    /** Gives the picture a new size. */
    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.output?.resize(width, height);
    }

    private shown(): MvSurface {
        return this.output ??= new MvSurface(this.host.gl, this.width, this.height);
    }

    /**
     * The picture last shown, for the frame after to read: a screen of a stage. Nothing before a
     * frame is shown. Not to be asked for while a frame is drawn: asking may bind a texture.
     */
    get picture(): WebGLTexture {
        return this.shown().texture();
    }

    private program(pass: MvPass, keywords: ReadonlySet<string>): MvProgram | null {
        const variant = pickVariant(pass, keywords);
        return variant && this.host.program(pass, variant);
    }

    /** A look-up for where there is none: the composite reads it and shows nothing of it. */
    private emptyLut(): WebGLTexture {
        if (!this.noLut) {
            const gl = this.host.gl;
            this.noLut = gl.createTexture() as WebGLTexture;
            gl.bindTexture(gl.TEXTURE_3D, this.noLut);
            gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        return this.noLut;
    }

    /** Draws `pass` over all of what draws go to, with the program its `keywords` choose; nothing where that does not build. */
    private draw(pass: MvPass, keywords: ReadonlySet<string> = NO_KEYWORDS): void {
        const { state, bindings, stats } = this.host;
        const program = this.program(pass, keywords);
        if (!program) return;
        program.use(bindings);
        state.apply(pass.state, stateNumber);
        state.winding(false);
        program.apply(this.source, stats, bindings);
        this.fullscreen.draw();
    }

    /**
     * Works on the frame in `target`, whose draws are done, and leaves the picture to show
     * (`show`). Only while `active`. The vertex array of the last pass stays bound.
     */
    render(target: MvRenderTarget): void {
        const passes = this.passes;
        if (!passes) return;
        const { effect, source, uber } = this;
        const output = this.shown();
        const noLut = this.emptyLut();
        // What was made just now was bound past what the draws know of.
        this.host.bindings.forget();

        uber.update(effect, source, noLut);
        source.sample(BLIT_TEXTURE, target.texture(0), target.texel);
        output.bind();
        this.draw(passes.final, uber.keywords);

        if (effect.fadeOutActive) {
            source.sample(BLIT_TEXTURE, output.texture(), output.texel);
            target.bindPicture();
            this.draw(passes.copy);
            source.sample(BLIT_TEXTURE, target.texture(0), target.texel);
            source.set("_FadeOutParams", effect.fadeOutParams(this.fade));
            output.bind();
            this.draw(passes.fadeOut);
        }
    }

    /** Copies the picture `render` left to the canvas. */
    show(): void {
        this.shown().show();
    }

    /** Releases what post-processing made on the context; the programs are the renderer's. */
    dispose(): void {
        this.output?.dispose();
        this.output = null;
        if (this.noLut) this.host.gl.deleteTexture(this.noLut);
        this.noLut = null;
        this.fullscreen.dispose();
    }
}
