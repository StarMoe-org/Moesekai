/**
 * The glow of the game's post-processing: the brightness the draws of a frame wrote beside its
 * picture, blurred at several sizes and laid over one another (`core/bloomSheet.ts`). The
 * composite then adds it to the picture.
 *
 * 1. the brightness is copied to the small picture, and that is halved over and over;
 * 2. each of those sizes is drawn to its place on a sheet;
 * 3. the sheet is blurred across and then up and down;
 * 4. the places of the sheet are drawn over one another, each as strong as the settings say.
 */
import { mvBloomScatterWeight, mvBloomSheet, type MvBloomMesh } from "../core/bloomSheet.ts";
import type { MvPostEffect } from "../core/postEffect.ts";
import { MvMeshBuffers } from "../gl/mesh.ts";
import { MvSurface } from "../gl/surface.ts";
import type { MvPass } from "../shaderProgram.ts";
import { MV_BLIT_TEXTURE, type MvPostPainter } from "./painter.ts";

/** The picture the passes of the glow read that is not the one a pass works on: the brightness, then the sheet; and the glow itself for the composite. */
export const MV_BLOOM_TEXTURE = "_BloomTex";

/** The passes of the glow. */
export interface MvBloomPasses {
    copy: MvPass;
    /** Draws the sizes of the brightness onto the sheet. */
    toSheet: MvPass;
    blurAcross: MvPass;
    blurUp: MvPass;
    /** Draws the places of the sheet over one another. */
    fromSheet: MvPass;
}

function buffers(gl: WebGL2RenderingContext, mesh: MvBloomMesh): MvMeshBuffers {
    return new MvMeshBuffers(gl, [
        { name: "in_POSITION0", data: mesh.positions, size: 3 },
        { name: "in_TEXCOORD0", data: mesh.uvs, size: 2 },
        { name: "in_TEXCOORD1", data: mesh.marks, size: 2 },
    ], mesh.indices);
}

/** What the glow is made on, for a small picture of one size. */
interface Made {
    width: number;
    height: number;
    /** The brightness at the size of the small picture, with its smaller copies. */
    sizes: MvSurface;
    /** The sheet, and a second one for the blur to go to and come back from. */
    sheet: MvSurface;
    other: MvSurface;
    glow: MvSurface;
    toSheet: MvMeshBuffers;
    fromSheet: MvMeshBuffers;
}

/** The glow of one renderer. */
export class MvBloom {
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
            const sheet = mvBloomSheet(width, height);
            made = this.made = {
                width, height,
                sizes: new MvSurface(gl, width, height, { mips: true }),
                sheet: new MvSurface(gl, sheet.width, sheet.height),
                other: new MvSurface(gl, sheet.width, sheet.height),
                glow: new MvSurface(gl, width, height),
                toSheet: buffers(gl, sheet.toSheet),
                fromSheet: buffers(gl, sheet.fromSheet),
            };
        }
        return made;
    }

    /**
     * Makes the glow of a frame from its `brightness`, a picture of the size `texel` says, as
     * the settings `effect` have it, on a small picture of `width` by `height` pixels. Has the
     * composite's program read it afterwards (`MV_BLOOM_TEXTURE`).
     */
    render(painter: MvPostPainter, passes: MvBloomPasses, brightness: WebGLTexture, texel: Float32Array, effect: MvPostEffect, width: number, height: number): void {
        const { sizes, sheet, other, glow, toSheet, fromSheet } = this.surfaces(width, height);
        const { source } = painter;
        // What was made just now was bound past what the draws know of.
        painter.forget();

        source.sample(MV_BLIT_TEXTURE, brightness, texel);
        sizes.bind();
        painter.draw(passes.copy);
        sizes.mipmaps();
        painter.forget();

        source.sample(MV_BLOOM_TEXTURE, sizes.texture(), sizes.texel);
        sheet.bind();
        painter.drawMesh(passes.toSheet, toSheet);

        source.sample(MV_BLIT_TEXTURE, sheet.texture(), sheet.texel);
        other.bind();
        painter.draw(passes.blurAcross);
        source.sample(MV_BLIT_TEXTURE, other.texture(), other.texel);
        sheet.bind();
        painter.draw(passes.blurUp);

        source.sample(MV_BLOOM_TEXTURE, sheet.texture(), sheet.texel);
        source.set("_BloomIntensity", effect.bloomIntensity);
        source.set("_BloomScatter", effect.bloomScatter);
        source.set("_BloomScatterWeight", mvBloomScatterWeight(effect.bloomScatter));
        glow.bind();
        painter.drawMesh(passes.fromSheet, fromSheet);

        source.sample(MV_BLOOM_TEXTURE, glow.texture(), glow.texel);
    }

    private release(): void {
        const made = this.made;
        if (!made) return;
        for (const surface of [made.sizes, made.sheet, made.other, made.glow]) surface.dispose();
        made.toSheet.dispose();
        made.fromSheet.dispose();
        this.made = null;
    }

    /** Releases what the glow made on the context. */
    dispose(): void {
        this.release();
    }
}
