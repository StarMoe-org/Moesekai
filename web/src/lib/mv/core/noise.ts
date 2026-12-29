/**
 * Smooth noise in one, two and three dimensions, for the noise module of Unity's particle systems
 * (`NoiseModule`, `core/particles.ts`): Perlin's gradient noise, a value from about -1 to 1 that
 * changes smoothly with the place it is taken at and is 0 at every whole-numbered place.
 *
 * Unity does not publish its noise; what it documents of it is that it is smooth, that its
 * frequency sets how far apart its turns are, and that its quality takes it in one, two or three
 * dimensions. These functions stand for it: they are of the same kind, not Unity's own values.
 */

/** A whole number from a whole-numbered place and a channel, alike in none of its bits for any two that differ. */
function hash(x: number, y: number, z: number): number {
    let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return h >>> 0;
}

/** Perlin's fade, 6t⁵ − 15t⁴ + 10t³: smooth to its second derivative at the whole-numbered places. */
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** The twelve gradients of Perlin's improved noise, the edges of a cube, along x, y and z one after another. */
const GRADIENTS = new Float64Array([1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]);

function corner3(ix: number, iy: number, iz: number, fx: number, fy: number, fz: number): number {
    const g = (hash(ix, iy, iz) % 12) * 3;
    return GRADIENTS[g] * fx + GRADIENTS[g + 1] * fy + GRADIENTS[g + 2] * fz;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The noise at (x, y, z), from about -1 to 1. */
export function noise3(x: number, y: number, z: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fade(fx), v = fade(fy), w = fade(fz);
    const x00 = lerp(corner3(ix, iy, iz, fx, fy, fz), corner3(ix + 1, iy, iz, fx - 1, fy, fz), u);
    const x10 = lerp(corner3(ix, iy + 1, iz, fx, fy - 1, fz), corner3(ix + 1, iy + 1, iz, fx - 1, fy - 1, fz), u);
    const x01 = lerp(corner3(ix, iy, iz + 1, fx, fy, fz - 1), corner3(ix + 1, iy, iz + 1, fx - 1, fy, fz - 1), u);
    const x11 = lerp(corner3(ix, iy + 1, iz + 1, fx, fy - 1, fz - 1), corner3(ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

/**
 * Three noises at (x, y, z) at once, each as unlike the others as noises taken far apart, added
 * to `out` times `amplitude`: their gradients are taken from other bits of the same whole numbers,
 * which costs a third of taking them apart.
 */
export function noise3Times3(x: number, y: number, z: number, amplitude: number, out: Float64Array): void {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fade(fx), v = fade(fy), w = fade(fz);
    let a0 = 0, a1 = 0, a2 = 0;
    for (let corner = 0; corner < 8; corner++) {
        const dx = corner & 1, dy = (corner >> 1) & 1, dz = corner >> 2;
        const h = hash(ix + dx, iy + dy, iz + dz);
        const gx = fx - dx, gy = fy - dy, gz = fz - dz;
        const weight = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
        let g = ((h & 0xff) % 12) * 3;
        a0 += weight * (GRADIENTS[g] * gx + GRADIENTS[g + 1] * gy + GRADIENTS[g + 2] * gz);
        g = (((h >>> 8) & 0xff) % 12) * 3;
        a1 += weight * (GRADIENTS[g] * gx + GRADIENTS[g + 1] * gy + GRADIENTS[g + 2] * gz);
        g = (((h >>> 16) & 0xff) % 12) * 3;
        a2 += weight * (GRADIENTS[g] * gx + GRADIENTS[g + 1] * gy + GRADIENTS[g + 2] * gz);
    }
    out[0] += a0 * amplitude;
    out[1] += a1 * amplitude;
    out[2] += a2 * amplitude;
}

/** Eight directions round a circle, for the gradients of the noise in two dimensions, x and y one after another. */
const GRADIENTS_2 = new Float64Array([1, 0, -1, 0, 0, 1, 0, -1, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2]);

function corner2(ix: number, iy: number, fx: number, fy: number): number {
    const g = (hash(ix, iy, 0x51ed) & 7) * 2;
    return GRADIENTS_2[g] * fx + GRADIENTS_2[g + 1] * fy;
}

/** The noise at (x, y), from about -1 to 1. */
export function noise2(x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fade(fx), v = fade(fy);
    const a = corner2(ix, iy, fx, fy), b = corner2(ix + 1, iy, fx - 1, fy);
    const c = corner2(ix, iy + 1, fx, fy - 1), d = corner2(ix + 1, iy + 1, fx - 1, fy - 1);
    const low = a + (b - a) * u, high = c + (d - c) * u;
    // The largest the noise of unit gradients reaches in two dimensions is √½: scaled to about 1.
    return (low + (high - low) * v) * Math.SQRT2;
}

/** The noise at x, from about -1 to 1. */
export function noise1(x: number): number {
    const ix = Math.floor(x), fx = x - ix;
    // A slope from -1 to 1 at each whole-numbered place.
    const slope = (i: number): number => (hash(i, 0x2b7, 0x9e1) / 4294967296) * 2 - 1;
    const a = slope(ix) * fx, b = slope(ix + 1) * (fx - 1);
    // Its largest is a half: scaled to about 1.
    return (a + (b - a) * fade(fx)) * 2;
}
