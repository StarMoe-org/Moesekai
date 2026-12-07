/**
 * The meshes of the engine the player makes itself (src/lib/mv/engineMesh.ts).
 * Run with: node --experimental-strip-types --test tests/mv-engine-mesh.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { engineMesh } from "../src/lib/mv/engineMesh.ts";

const RESOURCES = "Library/unity default resources";

test("only the meshes that are made here are given", () => {
    assert.equal(engineMesh(RESOURCES, "10207"), null);
    assert.equal(engineMesh("Resources/unity_builtin_extra", "10209"), null);
    for (const id of ["10202", "10209", "10210"]) assert.ok(engineMesh(RESOURCES, id));
});

/** Whether every triangle of `geometry` winds counter-clockwise seen from the side its vertices' normals point to. */
function facesItsNormals(geometry) {
    const position = geometry.attributes.position, normal = geometry.attributes.normal, index = geometry.index;
    const at = (attribute, i) => [attribute.getX(i), attribute.getY(i), attribute.getZ(i)];
    for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map(corner => index.getX(i + corner));
        const [pa, pb, pc] = [a, b, c].map(v => at(position, v));
        const u = pb.map((v, k) => v - pa[k]), w = pc.map((v, k) => v - pa[k]);
        const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        for (const v of [a, b, c]) {
            const n = at(normal, v);
            if (face[0] * n[0] + face[1] * n[1] + face[2] * n[2] <= 0) return false;
        }
    }
    return true;
}

test("the cube is of side 1 about its middle, four vertices a face, each facing out", () => {
    const cube = engineMesh(RESOURCES, "10202");
    assert.equal(cube.attributes.position.count, 24);
    assert.equal(cube.index.count, 36);
    cube.computeBoundingBox();
    assert.deepEqual([cube.boundingBox.min.toArray(), cube.boundingBox.max.toArray()], [[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]]);
    assert.ok(facesItsNormals(cube));
    // Each normal points out of the face its vertex is on.
    for (let i = 0; i < 24; i++) {
        const n = [cube.attributes.normal.getX(i), cube.attributes.normal.getY(i), cube.attributes.normal.getZ(i)];
        const p = [cube.attributes.position.getX(i), cube.attributes.position.getY(i), cube.attributes.position.getZ(i)];
        assert.equal(n[0] * p[0] + n[1] * p[1] + n[2] * p[2], 0.5);
    }
});

test("the quad is of side 1 in the plane of x and y, facing Unity's -z", () => {
    const quad = engineMesh(RESOURCES, "10210");
    assert.equal(quad.attributes.position.count, 4);
    assert.ok(facesItsNormals(quad));
    for (let i = 0; i < 4; i++) {
        assert.equal(quad.attributes.normal.getZ(i), -1);
        // The texture's u grows with Unity's x, which the file negates; its v, upwards in Unity, downwards in the file.
        assert.equal(quad.attributes.uv.getX(i), 0.5 - quad.attributes.position.getX(i));
        assert.equal(quad.attributes.uv.getY(i), 0.5 - quad.attributes.position.getY(i));
    }
});

test("the plane is ten units a side, faces up, and is seen from above", () => {
    const plane = engineMesh(RESOURCES, "10209");
    const position = plane.attributes.position, uv = plane.attributes.uv, index = plane.index;
    assert.equal(position.count, 121);
    assert.equal(index.count, 200 * 3);
    plane.computeBoundingBox();
    assert.deepEqual([plane.boundingBox.min.toArray(), plane.boundingBox.max.toArray()], [[-5, 0, -5], [5, 0, 5]]);
    for (let i = 0; i < position.count; i++) {
        assert.deepEqual([plane.attributes.normal.getX(i), plane.attributes.normal.getY(i), plane.attributes.normal.getZ(i)], [0, 1, 0]);
        // The texture coordinates of a model file: they grow with x and z of the file, where Unity's x is negated.
        assert.ok(Math.abs(uv.getX(i) - (position.getX(i) + 5) / 10) < 1e-6);
        assert.ok(Math.abs(uv.getY(i) - (position.getZ(i) + 5) / 10) < 1e-6);
    }
    // Every triangle is counter-clockwise from above, as those of a model file are from their front.
    for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map(corner => index.getX(i + corner));
        const abX = position.getX(b) - position.getX(a), abZ = position.getZ(b) - position.getZ(a);
        const acX = position.getX(c) - position.getX(a), acZ = position.getZ(c) - position.getZ(a);
        assert.ok(abZ * acX - abX * acZ > 0);
    }
});
