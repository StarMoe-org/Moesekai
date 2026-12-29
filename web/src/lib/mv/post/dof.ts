/**
 * The depth of field of the game's post-processing: what is away from where the camera is
 * focused is blurred, the more the farther away. The draws of a frame wrote how far out of focus
 * each pixel is beside its picture (`_CoCParams`, `core/postEffect.ts`): above a half for what is
 * behind the focus, below it for what is before.
 *
 * 1. the picture and that measure go into one picture, the measure as its alpha;
 * 2. from it come two small pictures at once, one for what is behind the focus and one for
 *    what is before it, each with how far out of focus as its alpha;
 * 3. each of the two is blurred, halved, and blurred again;
 * 4. the picture is drawn over itself: towards the blur of what is behind by how far behind a
 *    pixel is, then towards the blur of what is before by how far before the pixels around
 *    it are. The settings may leave what is before the focus sharp.
 *
 * The game blurs what is before the focus in place, and has the second draw of a blur read the
 * picture it draws to for how far out of focus a pixel was before. A context of the web cannot
 * read what it draws to; here the blurred picture is another one than the one read, which comes
 * to the same.
 */
import { mvDofHalf, mvDofHalfTexel, mvDofOffsets } from "../core/dofSteps.ts";
import type { MvPostEffect } from "../core/postEffect.ts";
import { MvSurface } from "../gl/surface.ts";
import type { MvRenderTarget } from "../gl/target.ts";
import type { MvPass } from "../shaderProgram.ts";
import { MV_BLIT_TEXTURE, MV_COLOR_FOCUS, MV_COLOR_PICTURE, type MvPostPainter } from "./painter.ts";

/** The passes of the depth of field, in the order the game's shader has them. */
export interface MvDofPasses {
    /** The picture with how far out of focus each pixel is as its alpha. */
    gather: MvPass;
    /** The small pictures of what is behind the focus and of what is before it, at once. */
    split: MvPass;
    /** The blurs of what is behind the focus: at the size of the small picture, and at half of it. */
    blurBehind: MvPass;
    blurBehindHalf: MvPass;
    /** A picture at half its size, each pixel as far out of focus as the farthest of those it is made of. */
    halve: MvPass;
    /** The blurs of what is before the focus, which never make a pixel less out of focus than it was. */
    blurBefore: MvPass;
    blurBeforeHalf: MvPass;
    /** The picture with both blurs, and with that of what is behind the focus alone. */
    apply: MvPass;
    applyBehind: MvPass;
}

/** The blur of what is behind the focus, as the depth of field leaves it. */
export interface MvDofBlur {
    picture: WebGLTexture;
    /** Its size as a program is told it (`mvTexelSize`). */
    texel: Float32Array;
}

/** The names the game's programs read the pictures of the depth of field by. */
const FOCUS_TEXTURE = "_DepthTexture";
const BEHIND_TEXTURE = "_BlurBgLowTex";
const BEFORE_TEXTURE = "_BlurFgMidTex";
const BEFORE_HALF_TEXTURE = "_BlurFgLowTex";

/** What the depth of field is made on, for a frame and a small picture of one size each. */
interface Made {
    frameWidth: number;
    frameHeight: number;
    width: number;
    height: number;
    /** The picture of the frame with how far out of focus as its alpha, at the size of the frame. */
    gathered: MvSurface;
    /** The two small pictures as they are made: what is behind the focus, and what is before it. */
    split: MvSurface;
    /** Those two blurred, and where a blur is between its two draws. */
    behind: MvSurface;
    before: MvSurface;
    between: MvSurface;
    /** At half the size: what is behind, what is before as it is made and blurred, and where a blur is between its draws. */
    behindHalf: MvSurface;
    beforeHalfSharp: MvSurface;
    beforeHalf: MvSurface;
    betweenHalf: MvSurface;
}

/** The depth of field of one renderer. */
export class MvDof {
    private readonly gl: WebGL2RenderingContext;
    private made: Made | null = null;
    private readonly halfTexel = new Float32Array(2);
    private readonly up = new Float32Array(2);
    private readonly across = new Float32Array(2);

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
    }

    private surfaces(frameWidth: number, frameHeight: number, width: number, height: number): Made {
        let made = this.made;
        if (!made || made.frameWidth !== frameWidth || made.frameHeight !== frameHeight || made.width !== width || made.height !== height) {
            this.release();
            const gl = this.gl;
            const halfWidth = mvDofHalf(width), halfHeight = mvDofHalf(height);
            made = this.made = {
                frameWidth, frameHeight, width, height,
                gathered: new MvSurface(gl, frameWidth, frameHeight),
                split: new MvSurface(gl, width, height, { colors: 2 }),
                behind: new MvSurface(gl, width, height),
                before: new MvSurface(gl, width, height),
                between: new MvSurface(gl, width, height),
                behindHalf: new MvSurface(gl, halfWidth, halfHeight),
                beforeHalfSharp: new MvSurface(gl, halfWidth, halfHeight),
                beforeHalf: new MvSurface(gl, halfWidth, halfHeight),
                betweenHalf: new MvSurface(gl, halfWidth, halfHeight),
            };
            mvDofHalfTexel(this.halfTexel, width, height);
            mvDofOffsets(this.up, this.across, width, height);
        }
        return made;
    }

    /** Blurs the picture `from`, of the size `texel` says, with `pass`: up and down into `between`, and across from there into `to`. */
    private blur(painter: MvPostPainter, pass: MvPass, from: WebGLTexture, texel: Float32Array, between: MvSurface, to: MvSurface): void {
        const { source } = painter;
        source.set("_Offsets", this.up);
        source.sample(MV_BLIT_TEXTURE, from, texel);
        between.bind();
        painter.draw(pass);
        source.set("_Offsets", this.across);
        source.sample(MV_BLIT_TEXTURE, between.texture(), between.texel);
        to.bind();
        painter.draw(pass);
    }

    /**
     * Draws the picture of the frame in `target` over itself with what is out of focus blurred,
     * as the settings `effect` have it, on small pictures of `width` by `height` pixels. The
     * alpha of the picture is not what it was after. Gives the blur of what is behind the focus
     * at the size of the small picture, which the picture and its size are of: it stays until
     * the next frame.
     */
    render(painter: MvPostPainter, passes: MvDofPasses, target: MvRenderTarget, effect: MvPostEffect, width: number, height: number): MvDofBlur {
        const made = this.surfaces(target.width, target.height, width, height);
        const { gathered, split, behind, before, between, behindHalf, beforeHalfSharp, beforeHalf, betweenHalf } = made;
        const { source } = painter;
        // What was made just now was bound past what the draws know of.
        painter.forget();

        source.sample(MV_BLIT_TEXTURE, target.texture(MV_COLOR_PICTURE), target.texel);
        source.sample(FOCUS_TEXTURE, target.texture(MV_COLOR_FOCUS), target.texel);
        gathered.bind();
        painter.draw(passes.gather);

        // The game leaves the size of the half picture set from the frame before, for the pass that makes the small pictures as for those that halve them.
        source.set("_InvRenderTargetSize", this.halfTexel);
        source.sample(MV_BLIT_TEXTURE, gathered.texture(), gathered.texel);
        split.bind();
        painter.draw(passes.split);

        this.blur(painter, passes.blurBehind, split.texture(0), split.texel, between, behind);
        source.sample(MV_BLIT_TEXTURE, behind.texture(), behind.texel);
        behindHalf.bind();
        painter.draw(passes.halve);
        this.blur(painter, passes.blurBehindHalf, behindHalf.texture(), behindHalf.texel, betweenHalf, behindHalf);
        source.sample(BEHIND_TEXTURE, behindHalf.texture(), behindHalf.texel);

        let apply = passes.applyBehind;
        if (!effect.disableForeBokeh) {
            // Both draws of these blurs read how far out of focus the picture was before them.
            source.sample(BEFORE_TEXTURE, split.texture(1), split.texel);
            this.blur(painter, passes.blurBefore, split.texture(1), split.texel, between, before);
            source.sample(MV_BLIT_TEXTURE, before.texture(), before.texel);
            beforeHalfSharp.bind();
            painter.draw(passes.halve);
            source.sample(BEFORE_HALF_TEXTURE, beforeHalfSharp.texture(), beforeHalfSharp.texel);
            this.blur(painter, passes.blurBeforeHalf, beforeHalfSharp.texture(), beforeHalfSharp.texel, betweenHalf, beforeHalf);
            source.sample(BEFORE_HALF_TEXTURE, beforeHalf.texture(), beforeHalf.texel);
            apply = passes.apply;
        }

        source.sample(MV_BLIT_TEXTURE, gathered.texture(), gathered.texel);
        target.bindPicture();
        painter.draw(apply);
        return { picture: behind.texture(), texel: behind.texel };
    }

    private release(): void {
        const made = this.made;
        if (!made) return;
        for (const surface of [made.gathered, made.split, made.behind, made.before, made.between, made.behindHalf, made.beforeHalfSharp, made.beforeHalf, made.betweenHalf]) surface.dispose();
        this.made = null;
    }

    /** Releases what the depth of field made on the context. */
    dispose(): void {
        this.release();
    }
}
