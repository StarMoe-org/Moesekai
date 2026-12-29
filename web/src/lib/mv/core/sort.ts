/**
 * Which of the renderers of a scene a camera draws, and in which order: Unity's culling by
 * bounding box, and the order its render pipeline sorts what is left into, as far as the game's
 * renderer for live shows asks for them.
 *
 * A renderer is known by the box its mesh stays within. One whose box lies wholly outside what
 * the camera sees is not drawn; a box is tested against each side of the view on its own, so one
 * near a corner of the view may be drawn for nothing, as in Unity.
 *
 * What is drawn is drawn in the order of its sorting layers, within a layer in the order of its
 * places in it, and then in the order of the queues of its materials. Transparent materials,
 * whose queue lies past the opaque ones, are drawn from the farthest to the nearest after that,
 * by the distance from the camera to the middle of the box. Whatever all of this leaves alike
 * keeps the order it is handed over in.
 */

/** Unity's queues of opaque materials end here, and those of transparent ones start after it. */
export const MV_QUEUE_OPAQUE_END = 2500;
/** The last queue Unity's render pipelines draw. */
export const MV_QUEUE_END = 5000;

/** A box along the axes of a space: its middle, and half its size along each axis. */
export interface MvBox {
    center: readonly [number, number, number];
    extent: readonly [number, number, number];
}

/**
 * The box between the corners `low` and `high` in Unity's world, in the scene's: written into
 * `box` where one is given, so that a box worked out at every frame is not made anew each time.
 */
export function mvUnityBox(low: ArrayLike<number>, high: ArrayLike<number>, box: MvBox | null): MvBox {
    const into = (box ?? { center: [0, 0, 0], extent: [0, 0, 0] }) as { center: [number, number, number]; extent: [number, number, number] };
    into.center[0] = -(low[0] + high[0]) / 2;
    into.center[1] = (low[1] + high[1]) / 2;
    into.center[2] = (low[2] + high[2]) / 2;
    into.extent[0] = (high[0] - low[0]) / 2;
    into.extent[1] = (high[1] - low[1]) / 2;
    into.extent[2] = (high[2] - low[2]) / 2;
    return into;
}

/** What the place of a draw in a frame depends on. */
export interface MvPlace {
    /** Unity's sorting layer of the renderer, and the renderer's order within it. */
    layer: number;
    order: number;
    /** The render queue of the material. */
    queue: number;
    /** How far the renderer is from the camera, in any measure that grows with the distance. */
    distance: number;
}

/**
 * The six sides of what a camera sees, four numbers each: a point lies inside of one where
 * `a x + b y + c z + d` is not below 0. `viewProjection` leads from the space of the scene to
 * that of the screen, where what is seen lies between -1 and 1 along each axis: 16 numbers, a
 * column after another.
 */
export function mvFrustum(out: Float64Array, viewProjection: ArrayLike<number>): Float64Array {
    const m = viewProjection;
    for (let axis = 0; axis < 3; axis++) {
        for (let side = 0; side < 2; side++) {
            const at = (axis * 2 + side) * 4, sign = side ? -1 : 1;
            // The last row of the matrix, plus or minus the row of the axis.
            for (let c = 0; c < 4; c++) out[at + c] = m[c * 4 + 3] + sign * m[c * 4 + axis];
        }
    }
    return out;
}

/**
 * The box along the axes of the scene that holds `box` of another space: its middle in the
 * first three numbers of `out`, half its size in the next three. `matrix` leads from that space
 * to the scene: 16 numbers, a column after another.
 */
export function mvWorldBox(out: Float64Array, matrix: ArrayLike<number>, box: MvBox): Float64Array {
    const m = matrix, [x, y, z] = box.center, [ex, ey, ez] = box.extent;
    for (let row = 0; row < 3; row++) {
        out[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row];
        out[3 + row] = Math.abs(m[row]) * ex + Math.abs(m[4 + row]) * ey + Math.abs(m[8 + row]) * ez;
    }
    return out;
}

/** Whether any of a box (`mvWorldBox`) may lie within the sides `planes` (`mvFrustum`). */
export function mvBoxInView(planes: ArrayLike<number>, box: ArrayLike<number>): boolean {
    for (let at = 0; at < 24; at += 4) {
        const a = planes[at], b = planes[at + 1], c = planes[at + 2];
        // The corner of the box that reaches the farthest inwards.
        if (a * box[0] + b * box[1] + c * box[2] + Math.abs(a) * box[3] + Math.abs(b) * box[4] + Math.abs(c) * box[5] + planes[at + 3] < 0) return false;
    }
    return true;
}

/** Whether a material of the queue `queue` is drawn among the transparent ones. */
export function mvTransparent(queue: number): boolean {
    return queue > MV_QUEUE_OPAQUE_END;
}

/** The order of two opaque draws: below 0 where `a` is drawn first, 0 where neither comes first. */
export function mvOpaqueOrder(a: MvPlace, b: MvPlace): number {
    return a.layer - b.layer || a.order - b.order || a.queue - b.queue;
}

/** The order of two transparent draws: as of opaque ones, and then the farther one first. */
export function mvTransparentOrder(a: MvPlace, b: MvPlace): number {
    return a.layer - b.layer || a.order - b.order || a.queue - b.queue || b.distance - a.distance;
}
