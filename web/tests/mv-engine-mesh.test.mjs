/**
 * The meshes of the engine the player makes itself (src/lib/mv/engineMesh.ts).
 * Run with: node --experimental-strip-types --test tests/mv-engine-mesh.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { engineMesh } from "../src/lib/mv/engineMesh.ts";

const RESOURCES = "Library/unity default resources";

test("only the meshes that are made here are given", () => {
    assert.equal(engineMesh(RESOURCES, "10210"), null);
    assert.equal(engineMesh("Resources/unity_builtin_extra", "10209"), null);
    assert.ok(engineMesh(RESOURCES, "10209"));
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
