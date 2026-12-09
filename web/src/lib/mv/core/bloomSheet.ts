/**
 * The pictures the game's post-processing works on, and the sheet its glow is put together on.
 *
 * The passes that blur do not work on the frame at its own size but on a small picture of it,
 * 256 pixels high and as wide as the frame's proportions make it.
 *
 * The glow is the brightness of the frame at seven sizes, each half the one before, blurred and
 * laid over one another. So that one pass blurs them all, the seven are put side by side on one
 * sheet, with room between them for the blur not to run from one into the next: the largest at
 * the bottom left, the second above it, and the others to the right of the second.
 *
 * Two meshes go with the sheet, each a quad over everything and then a quad for every size: one
 * that draws the brightness onto the sheet, each size in its place, and one that draws the places
 * of the sheet over one another again. The game names the triangles of a size by the vertices of
 * the size before it, and those of the largest by the quad over everything; so the smallest of
 * the seven never comes to be drawn, and the meshes here are as the game's are.
 *
 * Nothing here touches a context. Numbers are 32-bit floats where the game's are.
 */

/** The height of the small picture, in pixels. */
export const MV_POST_HEIGHT = 256;

/** How many sizes the glow has. */
export const MV_BLOOM_LEVELS = 7;

/** The room around a size on the sheet, in pixels of the largest. */
const MARGIN = 7;

const fround = Math.fround;

/** The width of the small picture of a frame of `width` by `height` pixels: to the nearest pixel, and to the even one of two as near. */
export function mvPostWidth(width: number, height: number): number {
    const exact = fround(fround(width / height) * MV_POST_HEIGHT);
    const below = Math.floor(exact), past = exact - below;
    return past < 0.5 || (past === 0.5 && below % 2 === 0) ? below : below + 1;
}

/** One size of the glow: its pixels, and where on the sheet it is, in clip space from -1 to 1 with y upwards. */
export interface MvBloomLevel {
    width: number;
    height: number;
    x: number;
    y: number;
    w: number;
    h: number;
}

/** A mesh of quads: for every vertex where it is, where it reads, and a pair of numbers that tell the program what the quad is. */
export interface MvBloomMesh {
    positions: Float32Array;
    uvs: Float32Array;
    marks: Float32Array;
    indices: Uint16Array;
}

/** The sheet for a small picture of one size. */
export interface MvBloomSheet {
    /** The pixels of the sheet. */
    width: number;
    height: number;
    levels: MvBloomLevel[];
    /** Draws the brightness onto the sheet: the quad over everything empties it, the others read a size each (the first mark) at full strength (the second). */
    toSheet: MvBloomMesh;
    /** Draws the sheet back over itself: the quad over everything empties what it draws to (the second mark), the others add a size each (the first). */
    fromSheet: MvBloomMesh;
}

/** The corners of a quad over everything, clockwise from the top left, and what they read of a whole picture. */
const CORNERS: ReadonlyArray<readonly [number, number]> = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
const WHOLE: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 1], [1, 0], [0, 0]];
const QUAD = [0, 1, 2, 0, 2, 3];

/** The mesh of the quad over everything, marked `first`, and of one quad for every level, with the corners, the readings and the mark `of` gives. */
function mesh(levels: readonly MvBloomLevel[], first: readonly [number, number], of: (level: MvBloomLevel, index: number) => { corners: ReadonlyArray<readonly [number, number]>; reads: ReadonlyArray<readonly [number, number]>; mark: readonly [number, number] }): MvBloomMesh {
    const positions: number[] = [], uvs: number[] = [], marks: number[] = [], indices: number[] = [];
    const quad = (corners: ReadonlyArray<readonly [number, number]>, reads: ReadonlyArray<readonly [number, number]>, mark: readonly [number, number]): void => {
        for (let i = 0; i < 4; i++) {
            positions.push(corners[i][0], corners[i][1], 0);
            uvs.push(reads[i][0], reads[i][1]);
            marks.push(mark[0], mark[1]);
        }
    };
    quad(CORNERS, WHOLE, first);
    indices.push(...QUAD);
    levels.forEach((level, index) => {
        const { corners, reads, mark } = of(level, index);
        quad(corners, reads, mark);
        // As the game counts: from the vertices of the quad before.
        indices.push(...QUAD.map(corner => corner + index * 4));
    });
    return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), marks: new Float32Array(marks), indices: new Uint16Array(indices) };
}

/** The sheet of the glow for a small picture of `postWidth` by `postHeight` pixels. */
export function mvBloomSheet(postWidth: number, postHeight: number): MvBloomSheet {
    const sizes = Array.from({ length: MV_BLOOM_LEVELS }, (_, level) => ({
        width: Math.trunc(fround(postWidth / 2 ** level)), height: Math.trunc(fround(postHeight / 2 ** level)),
    }));
    const width = sizes[0].width + MARGIN * 2, height = sizes[0].height + sizes[1].height + MARGIN * 4;
    const gapX = fround(fround(fround(1 / sizes[0].width) * MARGIN) * 2), gapY = fround(fround(fround(1 / sizes[0].height) * MARGIN) * 2);
    const levels: MvBloomLevel[] = [];
    const place = (x: number, y: number): MvBloomLevel => {
        const size = sizes[levels.length];
        const level = { ...size, x, y, w: fround(fround(size.width / width) * 2), h: fround(fround(size.height / height) * 2) };
        levels.push(level);
        return level;
    };
    const rightOf = (level: MvBloomLevel): number => fround(gapX + fround(level.x + level.w));
    const above = (level: MvBloomLevel): number => fround(gapY + fround(level.y + level.h));
    const largest = place(-1, -1);
    const second = place(-1, above(largest));
    const third = place(rightOf(second), above(largest));
    place(rightOf(second), above(third));
    const fifth = place(rightOf(third), above(largest));
    const sixth = place(rightOf(fifth), above(largest));
    place(rightOf(fifth), above(sixth));

    const cornersOf = (level: MvBloomLevel): Array<[number, number]> => {
        const right = fround(level.x + level.w), top = fround(level.y + level.h);
        return [[level.x, top], [right, top], [right, level.y], [level.x, level.y]];
    };
    return {
        width, height, levels,
        toSheet: mesh(levels, [0, 0], (level, index) => ({ corners: cornersOf(level), reads: WHOLE, mark: [index, 1] })),
        fromSheet: mesh(levels, [0, 1], (level, index) => ({
            corners: CORNERS, reads: cornersOf(level).map(([x, y]) => [fround(fround(x * 0.5) + 0.5), fround(fround(y * 0.5) + 0.5)] as const), mark: [index, 0],
        })),
    };
}

/**
 * `_BloomScatterWeight`: what the sizes of the glow are weighed by so that together they are as
 * strong whatever `scatter` says, the factor by which each size is stronger than the one before.
 */
export function mvBloomScatterWeight(scatter: number): number {
    let sum = 0;
    for (let level = 0; level < MV_BLOOM_LEVELS; level++) sum = fround(sum + fround(fround(Math.pow(scatter, level)) * fround(0.01)));
    return fround(1 / sum);
}
