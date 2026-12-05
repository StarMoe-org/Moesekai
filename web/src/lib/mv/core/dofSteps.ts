/**
 * The sizes and the steps of the depth of field of the game's post-processing (`post/dof.ts`),
 * worked out as the game works them out, in numbers of 32 bits.
 *
 * Nothing here touches a context.
 */

const fround = Math.fround;

/** How far apart the samples of a blur are, in the game's measure. */
const SPREAD = fround(1.75);

/** Half of a side of the small picture, for the smaller one the blurs go on at: what is left over of an odd side is dropped. */
export function mvDofHalf(side: number): number {
    return Math.max((side & ~1) >> 1, 1);
}

/**
 * `_InvRenderTargetSize` as the passes that make a picture smaller read it, for a small picture
 * of `width` by `height` pixels: the size of a pixel of the picture half that size.
 */
export function mvDofHalfTexel(out: Float32Array, width: number, height: number): Float32Array {
    out[0] = fround(1 / fround(width * 0.5));
    out[1] = fround(1 / fround(height * 0.5));
    return out;
}

/**
 * `_Offsets` of the two draws of a blur, for a small picture of `width` by `height` pixels: how
 * far apart its samples are up and down, and across. The same for the picture half that size,
 * whose blur so reaches as far over the picture with pixels twice as large.
 */
export function mvDofOffsets(up: Float32Array, across: Float32Array, width: number, height: number): void {
    const step = fround(1 / fround(height + height));
    up[0] = 0;
    up[1] = fround(step * SPREAD);
    across[0] = fround(fround(SPREAD / fround(width / height)) * step);
    across[1] = 0;
}
