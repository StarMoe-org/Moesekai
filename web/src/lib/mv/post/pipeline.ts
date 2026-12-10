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
 * The row, as the game has it, each part only while the settings of the moment have its effect
 * show (`core/postEffect.ts`):
 *
 * 1. the depth of field (`dof.ts`), which draws the picture of the frame over itself;
 * 2. the glow (`bloom.ts`), made from the brightness the draws wrote beside the picture;
 * 3. the composite (`uber.ts`): the frame with the glow and the lights over it, its colours
 *    looked up, the vignette, and whatever else the settings say;
 * 4. what hangs before the camera, drawn over the picture where the renderer has it so
 *    (`MvOverlay` in `renderer.ts`), and the fade of the whole picture to black or to white. The
 *    game copies the picture back over the frame for both, and fades from there.
 *
 * Between the depth of field and the composite the blur that glows over the picture is made
 * (`blur.ts`), and the composite is followed by the smear where the settings have one: the
 * composite then goes to a picture of its own, from which a second pass draws the picture that is
 * shown.
 */
import { MV_POST_HEIGHT, mvPostWidth } from "../core/bloomSheet.ts";
import { MvPostEffect } from "../core/postEffect.ts";
import { MvSurface } from "../gl/surface.ts";
import type { MvRenderTarget } from "../gl/target.ts";
import type { MvPass } from "../shaderProgram.ts";
import { MvBloom, type MvBloomPasses } from "./bloom.ts";
import { MvBlur, type MvBlurPasses } from "./blur.ts";
import { MvDof, type MvDofPasses } from "./dof.ts";
import { MV_BLIT_TEXTURE, MV_COLOR_BRIGHTNESS, MV_COLOR_PICTURE, MvPostPainter, type MvPostHost, type MvPostSource } from "./painter.ts";
import { MV_BLOOM_KEYWORD, MvUber } from "./uber.ts";

/** The kind of the notes of what post-processing could not do. */
export const MV_NOTE_POST = "post";

/** The shader whose one pass copies a picture. */
const COPY_SHADER = "Hidden/Sekai/PostEffect/Copy";
/** The shader of the composite, and where its passes stand in it: the first is the copy again. */
const UBER_SHADER = "Hidden/Sekai/V2/UberPost";
const UBER_PASSES = 5;
const UBER_FINAL = 1;
const UBER_SATURATION_BLUR = 2;
const UBER_PRE_SMEAR = 3;
const UBER_SMEAR = 4;
/** The shader of the box blur: its two passes, made twice over; the first two are the ones the game draws with. */
const BOX_BLUR_SHADER = "Hidden/CP/PostEffect/BoxBlur";
const BOX_BLUR_PASSES = 4;
/** The shader of the glow, and where its passes stand in it: the last is the copy again, and the fourth an older way of the fifth. */
const BLOOM_SHADER = "Hidden/SekaiRP/PostEffect/Bloom";
const BLOOM_PASSES = 6;
const BLOOM_TO_SHEET = 0;
const BLOOM_BLUR_ACROSS = 1;
const BLOOM_BLUR_UP = 2;
const BLOOM_FROM_SHEET = 4;
/** The shader of the depth of field; its passes are those of `MvDofPasses`, in their order. */
const DOF_SHADER = "Hidden/Sekai/V2/SekaiDepthOfField";
const DOF_PASSES = 9;
/** The shader whose one pass fades a picture. */
const FADE_SHADER = "Hidden/AfterPostProcess/FadeOutBlend";

/** The noise that moves the ripple over the picture, as the composite names it. */
const DISTORTION_NOISE = "_ScreenDistortionNoiseTexture";

/** The passes post-processing draws with. */
interface Passes {
    copy: MvPass;
    final: MvPass;
    /** The composite as it is before a smear, and the smear: they draw what the composite draws when there is one. */
    preSmear: MvPass;
    smear: MvPass;
    fadeOut: MvPass;
    blur: MvBlurPasses;
    bloom: MvBloomPasses;
    dof: MvDofPasses;
}

/** The keywords of the composite where no effect shows. */
const NO_EFFECT: ReadonlySet<string> = new Set();

/** Post-processing for one renderer. */
export class MvPostPipeline {
    /** Whether frames are post-processed at all; while not, they are shown as they were drawn. */
    enabled = true;
    /** What post-processing is set to; whoever plays a video writes it for every frame (`core/postEffect.ts`). */
    readonly effect = new MvPostEffect();
    /** What the programs of the passes read; a value set here stays. */
    readonly source: MvPostSource;
    private readonly host: MvPostHost;
    private readonly painter: MvPostPainter;
    private readonly uber = new MvUber();
    private readonly bloom: MvBloom;
    private readonly dof: MvDof;
    private readonly blur: MvBlur;
    private readonly fade = new Float32Array(4);
    /** A colour look-up of one texel, for where the composite has none to read; made when first needed. */
    private noLut: WebGLTexture | null = null;
    private passes: Passes | null = null;
    private reading: Promise<boolean> | null = null;
    /** The picture that is shown, made when it is first drawn to or asked for. */
    private output: MvSurface | null = null;
    /** What the composite draws where there is a smear, for the smear to read; made when first needed. */
    private smeared: MvSurface | null = null;
    private width: number;
    private height: number;

    /** The picture is `width` by `height` pixels. */
    constructor(host: MvPostHost, width: number, height: number) {
        this.host = host;
        this.width = width;
        this.height = height;
        this.painter = new MvPostPainter(host);
        this.source = this.painter.source;
        // Until a video brings a noise of its own the ripple has one that moves nothing.
        this.source.sample(DISTORTION_NOISE, host.textures.named("gray"));
        this.bloom = new MvBloom(host.gl);
        this.dof = new MvDof(host.gl);
        this.blur = new MvBlur(host.gl);
    }

    /** Whether the frames are post-processed as things stand: it is switched on, and its shaders are read. */
    get active(): boolean {
        return this.enabled && this.passes !== null;
    }

    /** Whether post-processing can run, switched on or not: its shaders are read. */
    get available(): boolean {
        return this.passes !== null;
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
        const [copy, uber, fade, bloom, dof, box] = await Promise.all([
            this.shader(COPY_SHADER, 1), this.shader(UBER_SHADER, UBER_PASSES), this.shader(FADE_SHADER, 1), this.shader(BLOOM_SHADER, BLOOM_PASSES), this.shader(DOF_SHADER, DOF_PASSES),
            this.shader(BOX_BLUR_SHADER, BOX_BLUR_PASSES),
        ]);
        return copy && uber && fade && bloom && dof && box && {
            copy: copy[0], final: uber[UBER_FINAL], preSmear: uber[UBER_PRE_SMEAR], smear: uber[UBER_SMEAR], fadeOut: fade[0],
            blur: { copy: copy[0], boxDown: box[0], boxUp: box[1], saturation: uber[UBER_SATURATION_BLUR] },
            bloom: { copy: copy[0], toSheet: bloom[BLOOM_TO_SHEET], blurAcross: bloom[BLOOM_BLUR_ACROSS], blurUp: bloom[BLOOM_BLUR_UP], fromSheet: bloom[BLOOM_FROM_SHEET] },
            dof: {
                gather: dof[0], split: dof[1], blurBehind: dof[2], blurBehindHalf: dof[3], halve: dof[4],
                blurBefore: dof[5], blurBeforeHalf: dof[6], apply: dof[7], applyBehind: dof[8],
            },
        };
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

    /**
     * Has the programs of the passes built ahead of the first frame (`MvPostHost.warm`): the
     * composite with each of the sets of keywords of `composites` (`MvUber.keywordsOf`), and
     * with none where none are given; the passes of the smear where a set has one.
     */
    prepare(composites: Iterable<ReadonlySet<string>> = [NO_EFFECT]): void {
        const passes = this.passes;
        if (!passes) return;
        for (const pass of [passes.copy, passes.fadeOut, ...Object.values(passes.bloom), ...Object.values(passes.dof), ...Object.values(passes.blur)]) this.painter.warm(pass);
        for (const keywords of composites) {
            const smears = keywords.has("_DIRECTIONAL_BLUR") || keywords.has("_RADIAL_BLUR");
            for (const pass of smears ? [passes.preSmear, passes.smear] : [passes.final]) this.painter.warm(pass, keywords);
        }
    }

    /** Gives the picture a new size. */
    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.output?.resize(width, height);
        this.smeared?.resize(width, height);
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

    /**
     * Works on the frame in `target`, whose draws are done, and leaves the picture to show
     * (`show`). Only while `active`. `front` draws what hangs before the camera over the picture
     * in `target`, when there is any. The vertex array of the last pass stays bound.
     */
    render(target: MvRenderTarget, front: (() => void) | null = null): void {
        const passes = this.passes;
        if (!passes) return;
        const { effect, source, uber, painter } = this;
        const output = this.shown();
        const noLut = this.emptyLut();
        // What was made just now was bound past what the draws know of.
        painter.forget();
        uber.update(effect, source, noLut);

        const smallWidth = mvPostWidth(this.width, this.height);
        const glows = effect.saturationBlurActive;
        // The blur that glows is made from the picture as it is before the depth of field draws over it, or from what that made.
        if (glows && !effect.dofActive) this.blur.box(painter, passes.blur, target.texture(MV_COLOR_PICTURE), target.texel, smallWidth, MV_POST_HEIGHT);
        if (effect.dofActive) {
            const behind = this.dof.render(painter, passes.dof, target, effect, smallWidth, MV_POST_HEIGHT);
            if (glows) this.blur.copy(painter, passes.blur, behind.picture, behind.texel, smallWidth, MV_POST_HEIGHT);
        }

        if (effect.bloomActive) {
            this.bloom.render(painter, passes.bloom, target.texture(MV_COLOR_BRIGHTNESS), target.texel, effect, smallWidth, MV_POST_HEIGHT);
            source.set("_BloomBlendMode", effect.bloomNewBlend ? 1 : 0);
            uber.keywords.add(MV_BLOOM_KEYWORD);
        }

        if (glows) this.blur.saturation(painter, passes.blur, effect, smallWidth, MV_POST_HEIGHT);
        // The ripple has the noise of the video's data where the game has one; it has none that is read yet.
        if (effect.distortionActive && effect.distortionNoise) this.host.stats.note(MV_NOTE_POST, "screen distortion: noise texture not read");

        source.sample(MV_BLIT_TEXTURE, target.texture(MV_COLOR_PICTURE), target.texel);
        if (effect.blurActive) {
            const smeared = this.smeared ??= new MvSurface(this.host.gl, this.width, this.height);
            painter.forget();
            smeared.bind();
            painter.draw(passes.preSmear, uber.keywords);
            source.sample(MV_BLIT_TEXTURE, smeared.texture(), smeared.texel);
            output.bind();
            painter.draw(passes.smear, uber.keywords);
        } else {
            output.bind();
            painter.draw(passes.final, uber.keywords);
        }

        const fades = effect.fadeOutActive;
        if (front || fades) {
            source.sample(MV_BLIT_TEXTURE, output.texture(), output.texel);
            target.bindPicture();
            painter.draw(passes.copy);
            if (front) {
                // With a depth of its own, which the frame's target has.
                front();
                painter.forget();
            }
            source.sample(MV_BLIT_TEXTURE, target.texture(MV_COLOR_PICTURE), target.texel);
            if (fades) source.set("_FadeOutParams", effect.fadeOutParams(this.fade));
            output.bind();
            painter.draw(fades ? passes.fadeOut : passes.copy);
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
        this.smeared?.dispose();
        this.smeared = null;
        if (this.noLut) this.host.gl.deleteTexture(this.noLut);
        this.noLut = null;
        this.bloom.dispose();
        this.dof.dispose();
        this.blur.dispose();
        this.painter.dispose();
    }
}
