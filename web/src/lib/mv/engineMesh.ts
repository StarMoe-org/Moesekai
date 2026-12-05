/**
 * The meshes of the engine's own resources that the models of the game draw. No bundle holds
 * them, so a model file only names them (`extras.engineMesh`), and they are made here as the
 * engine has them, in the coordinates of model files: Unity's with x negated, triangles
 * counter-clockwise, and texture coordinates whose v grows downwards.
 */
import * as THREE from "three";

/** The file of the engine's meshes, and its plane among them. */
const DEFAULT_RESOURCES = "Library/unity default resources";
const PLANE = "10209";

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

/** The mesh `pathId` of the engine's file `file`; null for one that is not made here. */
export function engineMesh(file: string, pathId: string): THREE.BufferGeometry | null {
    return file === DEFAULT_RESOURCES && pathId === PLANE ? plane() : null;
}
