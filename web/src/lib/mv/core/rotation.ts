/**
 * Euler angles as Unity's animation clips store them: degrees about the three axes, composed in
 * the order the curve's binding names (`custom_type` of a `Transform` binding with attribute 4).
 */

const HALF_DEGREE = Math.PI / 360;

/** Unity's default order: about Z, then X, then Y. */
export const MV_ROTATION_ORDER_ZXY = 4;

/*
 * The order number names the axes from the rotation applied first to the one applied last:
 * 0 XYZ, 1 XZY, 2 YZX, 3 YXZ, 4 ZXY, 5 ZYX. With q = qa · qb · qc (c applied first), the tables
 * give a, b and c for each order, and SIGN is +1 when (a, b, c) is an even permutation of (x, y, z).
 */
const OUTER = [2, 1, 0, 2, 1, 0];
const MIDDLE = [1, 2, 2, 0, 0, 1];
const INNER = [0, 0, 1, 1, 2, 2];
const SIGN = [-1, 1, -1, 1, -1, 1];

const sines = [0, 0, 0];
const cosines = [0, 0, 0];

/**
 * Writes the rotation of the Euler angles `x`, `y`, `z` (degrees) composed in `order` to
 * `out[offset..offset + 3]` as a quaternion x, y, z, w. An order outside 0 to 5 is read as 4.
 */
export function eulerToQuaternion(
    x: number, y: number, z: number, order: number, out: Float32Array | number[], offset = 0,
): void {
    const o = order >= 0 && order <= 5 && Math.floor(order) === order ? order : MV_ROTATION_ORDER_ZXY;
    sines[0] = Math.sin(x * HALF_DEGREE);
    sines[1] = Math.sin(y * HALF_DEGREE);
    sines[2] = Math.sin(z * HALF_DEGREE);
    cosines[0] = Math.cos(x * HALF_DEGREE);
    cosines[1] = Math.cos(y * HALF_DEGREE);
    cosines[2] = Math.cos(z * HALF_DEGREE);
    const a = OUTER[o], b = MIDDLE[o], c = INNER[o], sign = SIGN[o];
    const sa = sines[a], sb = sines[b], sc = sines[c];
    const ca = cosines[a], cb = cosines[b], cc = cosines[c];
    out[offset + a] = sa * cb * cc + sign * ca * sb * sc;
    out[offset + b] = ca * sb * cc - sign * sa * cb * sc;
    out[offset + c] = ca * cb * sc + sign * sa * sb * cc;
    out[offset + 3] = ca * cb * cc - sign * sa * sb * sc;
}
