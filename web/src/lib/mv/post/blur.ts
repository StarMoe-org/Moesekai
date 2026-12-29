/**
 * The blur that glows over the picture (the saturation blur) of the game's post-processing: a
 * blurred copy of the picture, with its colours made more or less vivid, that the composite
 * lays over the picture as much as the settings say.
 *
 * 1. the blur of the picture is made one of two ways. Where nothing is out of focus it is the
 *    picture on the small picture, halved and halved again and brought back up. Where the depth
 *    of field blurred the picture already, it is the blur that has made of what is behind the
 *    focus;
 * 2. its colours are made as vivid as the settings say;
 * 3. the composite reads the result (`_SatTex`).
 */
import { mvDofHalf } from "../core/dofSteps.ts";
import type { MvPostEffect } from "../core/postEffect.ts";
import { MvSurface } from "../gl/surface.ts";
import type { MvPass } from "../shaderProgram.ts";
import { MV_BLIT_TEXTURE, type MvPostPainter } from "./painter.ts";

/** The passes of the saturation blur. */
export interface MvBlurPasses {
    copy: MvPass;
    /** The box blur's two passes: one that makes a picture half the size, and one that brings it back up. */
    boxDown: MvPass;
    boxUp: MvPass;
    /** The one that makes the colours of the blur as vivid as the settings say. */
    saturation: MvPass;
}

/** What the composite reads the vivid blur by. */
export const MV_SAT_TEXTURE = "_SatTex";

/** What the blur is made on, for a small picture of one size. */
interface Made {
    width: number;
    height: number;
    /** The blur, and the two pictures the box blur goes down and up through. */
    blur: MvSurface;
    down: MvSurface;
    half: MvSurface;
    /** The blur with its colours made vivid. */
    sat: MvSurface;
}

/** The saturation blur of one renderer. */
export class MvBlur {
    private readonly gl: WebGL2RenderingContext;
    private made: Made | null = null;

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
    }

    private surfaces(width: number, height: number): Made {
        let made = this.made;
        if (!made || made.width !== width || made.height !== height) {
            this.release();
            const gl = this.gl;
            made = this.made = {
                width, height,
                blur: new MvSurface(gl, width, height),
                down: new MvSurface(gl, width, height),
                half: new MvSurface(gl, mvDofHalf(width), mvDofHalf(height)),
                sat: new MvSurface(gl, width, height),
            };
        }
        return made;
    }

    /** Draws `from` over all of `to` with `pass`. */
    private draw(painter: MvPostPainter, pass: MvPass, from: WebGLTexture, texel: Float32Array, to: MvSurface): void {
        painter.source.sample(MV_BLIT_TEXTURE, from, texel);
        to.bind();
        painter.draw(pass);
    }

    /**
     * Makes the blur of the picture `picture`, of the size `texel` says, on a small picture of
     * `width` by `height` pixels, with the box blur.
     */
    box(painter: MvPostPainter, passes: MvBlurPasses, picture: WebGLTexture, texel: Float32Array, width: number, height: number): void {
        const { blur, down, half } = this.surfaces(width, height);
        // What was made just now was bound past what the draws know of.
        painter.forget();
        this.draw(painter, passes.copy, picture, texel, blur);
        this.draw(painter, passes.boxDown, blur.texture(), blur.texel, down);
        this.draw(painter, passes.boxDown, down.texture(), down.texel, half);
        this.draw(painter, passes.boxUp, half.texture(), half.texel, down);
        this.draw(painter, passes.boxUp, down.texture(), down.texel, blur);
    }

    /** Takes the picture `picture`, a blur that was made already, of the size `texel` says, for the blur. */
    copy(painter: MvPostPainter, passes: MvBlurPasses, picture: WebGLTexture, texel: Float32Array, width: number, height: number): void {
        const { blur } = this.surfaces(width, height);
        painter.forget();
        this.draw(painter, passes.copy, picture, texel, blur);
    }

    /**
     * Makes the colours of the blur as vivid as the settings `effect` say, and has the composite's
     * program read the result. Not before a blur is made (`box` or `copy`).
     */
    saturation(painter: MvPostPainter, passes: MvBlurPasses, effect: MvPostEffect, width: number, height: number): void {
        const { blur, sat } = this.surfaces(width, height);
        const { source } = painter;
        source.set("_Sat", effect.sat);
        source.set("_SatAlpha", effect.satAlpha);
        this.draw(painter, passes.saturation, blur.texture(), blur.texel, sat);
        source.sample(MV_SAT_TEXTURE, sat.texture(), sat.texel);
    }

    private release(): void {
        const made = this.made;
        if (!made) return;
        for (const surface of [made.blur, made.down, made.half, made.sat]) surface.dispose();
        this.made = null;
    }

    /** Releases what the blur made on the context. */
    dispose(): void {
        this.release();
    }
}
