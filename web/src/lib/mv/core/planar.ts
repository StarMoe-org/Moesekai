/**
 * The views of a stage's own mirror (`Sekai.Rendering.PlanarReflectionPass`): the scene turned
 * over about the plane of the mirror and seen by the same camera, with whatever is below the
 * plane cut off by the projection itself.
 *
 * The game takes the plane through the mirror's node, facing the way the node points up, and
 * cuts off what lies more than a tenth of a unit below it (along the world's up) with the near
 * plane of the projection (`Camera.CalculateObliqueMatrix`, after Eric Lengyel's oblique view
 * frustum). The renderer's settings (`PlanarReflectionFeature_5bbf8be6`) move neither plane.
 *
 * Matrices are column-major, as three.js and WebGL keep them; projections are OpenGL's, which
 * is what Unity's cameras give as well.
 */

/** How far below the mirror the game still lets things be seen in it (`PlanarReflectionPass.Execute`). */
export const MV_MIRROR_CUT = 0.1;

/**
 * Sets `out` to the matrix that turns space over about the plane through `point` facing
 * `normal` (of length 1): Unity's `CalculateReflectionMatrix`.
 */
export function mvReflectionMatrix(out: Float64Array | number[], normal: ArrayLike<number>, point: ArrayLike<number>): void {
    const [x, y, z] = [normal[0], normal[1], normal[2]];
    const d = -(x * point[0] + y * point[1] + z * point[2]);
    out[0] = 1 - 2 * x * x; out[4] = -2 * x * y; out[8] = -2 * x * z; out[12] = -2 * d * x;
    out[1] = -2 * y * x; out[5] = 1 - 2 * y * y; out[9] = -2 * y * z; out[13] = -2 * d * y;
    out[2] = -2 * z * x; out[6] = -2 * z * y; out[10] = 1 - 2 * z * z; out[14] = -2 * d * z;
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
}

/**
 * The plane through `point` facing `normal`, in the space `view` takes the world to, as the four
 * numbers of `a x + b y + c z + d = 0` with (a, b, c) of length 1: Unity's `CameraSpacePlane`.
 * What lies on the side the normal faces gives a positive value.
 */
export function mvViewPlane(view: ArrayLike<number>, point: ArrayLike<number>, normal: ArrayLike<number>): [number, number, number, number] {
    const px = view[0] * point[0] + view[4] * point[1] + view[8] * point[2] + view[12];
    const py = view[1] * point[0] + view[5] * point[1] + view[9] * point[2] + view[13];
    const pz = view[2] * point[0] + view[6] * point[1] + view[10] * point[2] + view[14];
    let nx = view[0] * normal[0] + view[4] * normal[1] + view[8] * normal[2];
    let ny = view[1] * normal[0] + view[5] * normal[1] + view[9] * normal[2];
    let nz = view[2] * normal[0] + view[6] * normal[1] + view[10] * normal[2];
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (length > 1e-5) {
        nx /= length;
        ny /= length;
        nz /= length;
    } else {
        nx = ny = nz = 0;
    }
    return [nx, ny, nz, -(px * nx + py * ny + pz * nz)];
}

const sign = (value: number): number => (value > 0 ? 1 : value < 0 ? -1 : 0);

/**
 * Changes the projection `projection` so that its near plane is `plane`, in its view space
 * (`mvViewPlane`): what lies on the side the plane faces is seen. Unity's
 * `Camera.CalculateObliqueMatrix`; the projection must be a perspective one of OpenGL's.
 */
export function mvObliqueProjection(projection: Float64Array | number[], plane: readonly number[]): void {
    const m = projection;
    // The corner of the view the plane is farthest from, taken back into the view's space: a perspective projection inverts so.
    const qx = (sign(plane[0]) + m[8]) / m[0];
    const qy = (sign(plane[1]) + m[9]) / m[5];
    const qz = -1;
    const qw = (1 + m[10]) / m[14];
    const scale = 2 / (plane[0] * qx + plane[1] * qy + plane[2] * qz + plane[3] * qw);
    m[2] = plane[0] * scale - m[3];
    m[6] = plane[1] * scale - m[7];
    m[10] = plane[2] * scale - m[11];
    m[14] = plane[3] * scale - m[15];
}
