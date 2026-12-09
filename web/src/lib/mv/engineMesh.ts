/**
 * The meshes of the engine's own resources that the models of the game draw: its cube, plane and
 * quad. No bundle holds them, so a model file only names them (`extras.engineMesh`), and a
 * particle system only refers to them; they are made here as the engine has them, in the
 * coordinates of model files: Unity's with x negated, triangles counter-clockwise, and texture
 * coordinates whose v grows downwards.
 */
import * as THREE from "three";

/** The file of the engine's meshes, and its cube, plane and quad among them. */
const DEFAULT_RESOURCES = "Library/unity default resources";
const CUBE = "10202";
const PLANE = "10209";
const QUAD = "10210";

/** The engine's plane: ten units a side in eleven rows of eleven vertices, facing up. */
const PLANE_HALF = 5;
const PLANE_CELLS = 10;

/**
 * Unity's plane. Its texture coordinates start at the corner of the greatest x and z, in
 * Unity's coordinates, and grow towards the smallest.
 */
function plane(): THREE.BufferGeometry {
    const side = PLANE_CELLS + 1;
    const positions = new Float32Array(side * side * 3), normals = new Float32Array(side * side * 3);
    const tangents = new Float32Array(side * side * 4), uvs = new Float32Array(side * side * 2);
    for (let row = 0; row < side; row++) {
        for (let column = 0; column < side; column++) {
            const at = row * side + column;
            const x = -PLANE_HALF + column * (2 * PLANE_HALF / PLANE_CELLS), z = -PLANE_HALF + row * (2 * PLANE_HALF / PLANE_CELLS);
            positions.set([x, 0, z], at * 3);
            normals.set([0, 1, 0], at * 3);
            tangents.set([1, 0, 0, 1], at * 4);
            uvs.set([column / PLANE_CELLS, row / PLANE_CELLS], at * 2);
        }
    }
    const indices = new Uint16Array(PLANE_CELLS * PLANE_CELLS * 6);
    let next = 0;
    for (let row = 0; row < PLANE_CELLS; row++) {
        for (let column = 0; column < PLANE_CELLS; column++) {
            const a = row * side + column, b = a + 1, c = a + side, d = c + 1;
            indices.set([a, c, b, b, c, d], next);
            next += 6;
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute("tangent", new THREE.BufferAttribute(tangents, 4));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
}

/**
 * A mesh given as Unity has it, its triangles clockwise as Unity's front faces are, in the
 * coordinates of model files.
 */
function fromUnity(positions: number[], normals: number[], uvs: number[], triangles: number[]): THREE.BufferGeometry {
    const count = positions.length / 3;
    const position = new Float32Array(positions), normal = new Float32Array(normals), uv = new Float32Array(uvs);
    for (let i = 0; i < count; i++) {
        position[i * 3] = -position[i * 3];
        normal[i * 3] = -normal[i * 3];
        uv[i * 2 + 1] = 1 - uv[i * 2 + 1];
    }
    // Mirrored, each triangle winds the other way round.
    const index = new Uint16Array(triangles.length);
    for (let i = 0; i < triangles.length; i += 3) index.set([triangles[i], triangles[i + 2], triangles[i + 1]], i);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    return geometry;
}

/**
 * Unity's cube: of side 1 about its middle, four vertices a face, each face with the texture
 * whole on it; that of the back, -z, upside down.
 */
function cube(): THREE.BufferGeometry {
    const h = 0.5;
    const positions = [
        h, -h, h, -h, -h, h, h, h, h, -h, h, h, // the front, +z
        h, h, -h, -h, h, -h, h, -h, -h, -h, -h, -h, // two of the top, two of the back
        h, h, h, -h, h, h, h, h, -h, -h, h, -h, // two of the top, two of the back
        h, -h, -h, h, -h, h, -h, -h, h, -h, -h, -h, // the bottom
        -h, -h, h, -h, h, h, -h, h, -h, -h, -h, -h, // the left, -x
        h, -h, -h, h, h, -h, h, h, h, h, -h, h, // the right
    ];
    const TOP = [0, 1, 0], BACK = [0, 0, -1];
    const normals = [
        ...[0, 0, 1], ...[0, 0, 1], ...[0, 0, 1], ...[0, 0, 1],
        ...TOP, ...TOP, ...BACK, ...BACK,
        ...TOP, ...TOP, ...BACK, ...BACK,
        ...[0, -1, 0], ...[0, -1, 0], ...[0, -1, 0], ...[0, -1, 0],
        ...[-1, 0, 0], ...[-1, 0, 0], ...[-1, 0, 0], ...[-1, 0, 0],
        ...[1, 0, 0], ...[1, 0, 0], ...[1, 0, 0], ...[1, 0, 0],
    ];
    const uvs = [
        0, 0, 1, 0, 0, 1, 1, 1,
        0, 1, 1, 1, 0, 1, 1, 1,
        0, 0, 1, 0, 0, 0, 1, 0,
        0, 0, 0, 1, 1, 1, 1, 0,
        0, 0, 0, 1, 1, 1, 1, 0,
        0, 0, 0, 1, 1, 1, 1, 0,
    ];
    const triangles = [0, 2, 3, 0, 3, 1, 8, 4, 5, 8, 5, 9, 10, 6, 7, 10, 7, 11, 12, 13, 14, 12, 14, 15, 16, 17, 18, 16, 18, 19, 20, 21, 22, 20, 22, 23];
    return fromUnity(positions, normals, uvs, triangles);
}

/** Unity's quad: of side 1 about its middle in the plane of x and y, facing -z. */
function quad(): THREE.BufferGeometry {
    const h = 0.5;
    return fromUnity(
        [-h, -h, 0, h, -h, 0, -h, h, 0, h, h, 0],
        [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1],
        [0, 0, 1, 0, 0, 1, 1, 1],
        [0, 3, 1, 3, 0, 2],
    );
}

/** The mesh `pathId` of the engine's file `file`; null for one that is not made here. */
export function engineMesh(file: string, pathId: string): THREE.BufferGeometry | null {
    if (file !== DEFAULT_RESOURCES) return null;
    switch (pathId) {
        case CUBE:
            return cube();
        case PLANE:
            return plane();
        case QUAD:
            return quad();
        default:
            return null;
    }
}
