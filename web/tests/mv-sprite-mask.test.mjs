/**
 * Sprite masks (src/lib/mv/core/spriteMask.ts): how a mask marks the stencil and how a renderer
 * the masks act on tests it, and the mesh of a mask's sprite read from its render data.
 * Run with: node --experimental-strip-types --test tests/mv-sprite-mask.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    inlineBytes, maskShownInMirror, maskTest, MV_MASK_BIT, MV_MASK_INSIDE, MV_MASK_NONE, MV_MASK_OUTSIDE, MV_MASK_WRITE, MV_SPRITE_FULL_RECT, MV_SPRITE_TIGHT, readSpriteMesh, spriteMeshType,
    spriteTextureRect,
} from "../src/lib/mv/core/spriteMask.ts";

const bytes = (buffer) => ({ $bytes: { size: buffer.byteLength, base64: Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength).toString("base64") } });

/** A sprite as the effects' document stores one: places in stream 0, texture coordinates (left as zeros) in stream 1, as the game's "Square". */
function sprite({ places, indices, uvTransform, pixels = 100, sub = {} }) {
    const count = places.length / 3;
    const data = new Float32Array(count * 5);
    data.set(places, 0);
    return {
        m_PixelsToUnits: pixels,
        m_RD: {
            m_VertexData: {
                m_VertexCount: count,
                m_Channels: [
                    { stream: 0, offset: 0, format: 0, dimension: 3 },
                    { stream: 0, offset: 0, format: 0, dimension: 0 },
                    { stream: 0, offset: 0, format: 0, dimension: 0 },
                    { stream: 0, offset: 0, format: 0, dimension: 0 },
                    { stream: 1, offset: 0, format: 0, dimension: 2 },
                ],
                m_DataSize: bytes(data),
            },
            m_IndexBuffer: bytes(new Uint16Array(indices)),
            m_SubMeshes: [{ firstByte: 0, indexCount: indices.length, baseVertex: 0, ...sub }],
            uvTransform,
        },
    };
}

test("a mask sets its bit wherever it is drawn; a renderer inside the masks is drawn where it is set, one outside where it is not", () => {
    assert.equal(MV_MASK_BIT, 0x80);
    // Unity's CompareFunction.Always and StencilOp.Replace, the bit alone written.
    assert.deepEqual(MV_MASK_WRITE, { reference: 0x80, readMask: 0x80, writeMask: 0x80, comparison: 8, pass: 2 });
    // Equal, nothing written.
    assert.deepEqual(maskTest(MV_MASK_INSIDE), { reference: 0x80, readMask: 0x80, writeMask: 0, comparison: 3, pass: 0 });
    assert.deepEqual(maskTest(MV_MASK_OUTSIDE), { reference: 0, readMask: 0x80, writeMask: 0, comparison: 3, pass: 0 });
    assert.equal(maskTest(MV_MASK_NONE), null);
});

test("in a stage's mirror no mask marks: a renderer drawn inside the masks is drawn where the mirror is, one drawn outside them nowhere", () => {
    assert.equal(maskShownInMirror(MV_MASK_NONE), true);
    assert.equal(maskShownInMirror(MV_MASK_INSIDE), true);
    assert.equal(maskShownInMirror(MV_MASK_OUTSIDE), false);
});

test("the bytes of a field written inline are read; any other field gives none", () => {
    assert.deepEqual([...inlineBytes(bytes(new Uint8Array([1, 2, 255])))], [1, 2, 255]);
    assert.equal(inlineBytes({ $bytes: { size: 3, sha256: "…" } }), null);
    assert.equal(inlineBytes(null), null);
    assert.equal(inlineBytes(7), null);
});

test("a sprite's mesh is its places, its triangles, and texture coordinates from the places and its uv transform", () => {
    // The game's "Square": a unit square round its pivot, 256 texels at 256 a unit, the pivot in the middle.
    const square = sprite({
        places: [-0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0],
        indices: [3, 0, 1, 2, 1, 0],
        uvTransform: { x: 256, y: 128, z: 256, w: 128 },
        pixels: 256,
    });
    const mesh = readSpriteMesh(square, 256, 256);
    assert.notEqual(typeof mesh, "string");
    assert.deepEqual([...mesh.positions], [-0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0]);
    assert.deepEqual([...mesh.uvs], [0, 1, 1, 0, 1, 1, 0, 0]);
    assert.deepEqual([...mesh.indices], [3, 0, 1, 2, 1, 0]);
    // A texture twice as wide as its pixels a unit cover: a sprite of half of it, its pivot a quarter in.
    const half = readSpriteMesh(sprite({ places: [0, 0, 0, 1, 1, 0, 1, 0, 0], indices: [0, 1, 2], uvTransform: { x: 100, y: 50, z: 100, w: 0 } }), 400, 100);
    assert.deepEqual([...half.uvs], [0.125, 0, 0.375, 1, 0.375, 0]);
});

test("a sprite the player cannot read says why", () => {
    const good = { places: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], uvTransform: { x: 100, y: 0, z: 100, w: 0 } };
    const unread = sprite(good);
    unread.m_RD.m_IndexBuffer = { $bytes: { size: 6 } };
    assert.equal(readSpriteMesh(unread, 1, 1), "bytes not in the document");
    const halves = sprite(good);
    halves.m_RD.m_VertexData.m_Channels[0].format = 1;
    assert.equal(readSpriteMesh(halves, 1, 1), "vertices of no places of floats");
    const short = sprite(good);
    short.m_RD.m_VertexData.m_VertexCount = 40;
    assert.equal(readSpriteMesh(short, 1, 1), "vertex data too short");
    assert.equal(readSpriteMesh(sprite({ ...good, sub: { indexCount: 6 } }), 1, 1), "index buffer too short");
    assert.equal(readSpriteMesh(sprite({ ...good, indices: [0, 1, 3] }), 1, 1), "an index past the vertices");
});

test("a sprite's mesh type is bit 6 of its settings, and the part of its texture it covers its render data's texture rect", () => {
    // 0423's fire_12_00000_10: a tight mesh, its rect a cell of 256 of a texture of 1280, its texture rect the box round its pixels.
    const fire = {
        m_Rect: { x: 768, y: 512, width: 256, height: 256 },
        m_RD: { settingsRaw: 64, textureRect: { x: 820.0761, y: 560.0429, width: 164.84775, height: 137.93034 } },
    };
    assert.equal(spriteMeshType(fire), MV_SPRITE_TIGHT);
    assert.equal(spriteMeshType({ m_RD: { settingsRaw: 1 } }), MV_SPRITE_FULL_RECT);
    const rect = spriteTextureRect(fire, 1280, 1280);
    const expected = [820.0761 / 1280, 560.0429 / 1280, (820.0761 + 164.84775) / 1280, (560.0429 + 137.93034) / 1280];
    rect.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9));
    // Without a texture rect, the sprite's rect.
    assert.deepEqual(spriteTextureRect({ m_Rect: { x: 0, y: 512, width: 512, height: 512 }, m_RD: {} }, 1024, 1024), [0, 0.5, 0.5, 1]);
});
