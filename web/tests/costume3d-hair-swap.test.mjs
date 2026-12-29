/**
 * Unit tests for the pure-browser 3D hair swap engine:
 * - OKLab sRGB round-trip & spatial hair dyeing (including split left/right detection)
 * - 3D skull spherical fit + pushout + SHFD v1 binary packing/parsing
 * - Forehead shadow cleanup & rebaking
 * - Standalone GLB face model extraction (glTF RH -> Unity LH X-negation + V-flip)
 *
 * Run with: node --experimental-strip-types --test web/tests/costume3d-hair-swap.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import {
    computeHairFitDelta,
    packShfdDelta,
    parseShfdDelta,
    SHFD_MAGIC,
    SHFD_HEADER_BYTES,
} from "../src/lib/costume3d/hairSwap/fit.ts";
import { srgbToOklab, oklabToSrgb, dyeHairTextureOklab } from "../src/lib/costume3d/hairSwap/dye.ts";
import { processFaceForeheadTexture } from "../src/lib/costume3d/hairSwap/forehead.ts";
import {
    extractMeshFromThree,
    findRoleNode,
    isAccPartNodeName,
    isHairPartNodeName,
    parseGlbFaceModel,
    prefabRootOf,
    prefabTopChild,
} from "../src/lib/costume3d/hairSwap/geometry.ts";

function makeSphereMesh(name, radiusX, radiusY, radiusZ, centerY = 0.084, centerZ = 0.002, kind = "face") {
    const rings = 12;
    const segs = 16;
    const verts = [];
    const uvs = [];
    const indices = [];

    for (let r = 0; r <= rings; r++) {
        const theta = (r / rings) * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        for (let s = 0; s <= segs; s++) {
            const phi = (s / segs) * Math.PI * 2;
            const x = radiusX * sinT * Math.sin(phi);
            const y = centerY + radiusY * cosT;
            const z = centerZ + radiusZ * sinT * Math.cos(phi);
            verts.push(x, y, z);
            uvs.push(s / segs, 1 - r / rings);
        }
    }

    for (let r = 0; r < rings; r++) {
        for (let s = 0; s < segs; s++) {
            const a = r * (segs + 1) + s;
            const b = a + segs + 1;
            indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }

    const n = verts.length / 3;
    const hw = new Float32Array(n).fill(1);
    return {
        name,
        positionsUnity: Float32Array.from(verts),
        uv0: Float32Array.from(uvs),
        headWeights: hw,
        submeshes: [
            {
                materialName: kind,
                materialKind: kind,
                indices: Uint32Array.from(indices),
                texMainIndex: 0,
                texShadowIndex: 1,
            },
        ],
    };
}

function makeSolidImage(width, height, r, g, b, variation = 0) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const delta = variation ? Math.round(((x + y) % 5 - 2) * variation) : 0;
            data[i] = Math.max(0, Math.min(255, r + delta));
            data[i + 1] = Math.max(0, Math.min(255, g + delta));
            data[i + 2] = Math.max(0, Math.min(255, b + delta));
            data[i + 3] = 255;
        }
    }
    return { width, height, data };
}

test("OKLab sRGB round-trip preserves primary and pastel colors accurately", () => {
    const samples = [
        [0.15, 0.72, 0.88],
        [0.95, 0.52, 0.68],
        [0.12, 0.14, 0.19],
        [0.92, 0.89, 0.82],
    ];
    for (const [r, g, b] of samples) {
        const [L, a, bLab] = srgbToOklab(r, g, b);
        const [rr, gg, bb] = oklabToSrgb(L, a, bLab);
        assert.ok(Math.abs(rr - r) < 1e-4);
        assert.ok(Math.abs(gg - g) < 1e-4);
        assert.ok(Math.abs(bb - b) < 1e-4);
    }
});

test("computeHairFitDelta eliminates skull clipping and packs valid SHFD v1 bytes", () => {
    // Donor A has a narrower skull (0.056m), Target B has a wider skull (0.064m).
    // Donor Hair starts 2mm outside Skull A (0.058m) -> clips ~6mm into Skull B before fit.
    const faceA = makeSphereMesh("Face", 0.056, 0.060, 0.056, 0.084, 0.002, "face");
    const faceB = makeSphereMesh("Face", 0.064, 0.062, 0.063, 0.084, 0.002, "face");
    const hairA = makeSphereMesh("Hair", 0.058, 0.062, 0.058, 0.084, 0.002, "hair");

    const fit = computeHairFitDelta(hairA, faceA, faceB);
    assert.ok(fit.metrics.widthRatio > 1.05, `expected widthRatio > 1.05, got ${fit.metrics.widthRatio}`);
    assert.ok(fit.metrics.clipBeforeMaxMm > 2.0, `expected clipping before fit, got ${fit.metrics.clipBeforeMaxMm}`);
    assert.ok(
        fit.metrics.clipAfterMaxMm < fit.metrics.clipBeforeMaxMm * 0.25,
        `expected clipping reduced strongly: ${fit.metrics.clipBeforeMaxMm} -> ${fit.metrics.clipAfterMaxMm}`,
    );

    // Verify SHFD v1 binary header and round-trip parsing.
    assert.equal(fit.deltaBytes.byteLength, SHFD_HEADER_BYTES + fit.metrics.vertexCount * 12);
    const dv = new DataView(fit.deltaBytes.buffer, fit.deltaBytes.byteOffset, fit.deltaBytes.byteLength);
    assert.equal(dv.getUint32(0, true), SHFD_MAGIC);
    assert.equal(dv.getUint32(4, true), 1);
    assert.equal(dv.getUint32(8, true), fit.metrics.vertexCount);

    const parsed = parseShfdDelta(fit.deltaBytes);
    assert.ok(parsed);
    assert.equal(parsed.deltasUnity.length, fit.deltasUnity.length);
    for (let i = 0; i < 12; i++) {
        assert.ok(Math.abs(parsed.deltasUnity[i] - fit.deltasUnity[i]) < 1e-6);
    }

    const repacked = packShfdDelta(parsed.skullPivotUnity, parsed.deltasUnity);
    assert.deepEqual(repacked, fit.deltaBytes);
});

test("dyeHairTextureOklab transfers hair color from cyan donor to warm pink target", () => {
    const srcImg = makeSolidImage(64, 64, 55, 195, 200, 6);
    const tgtImg = makeSolidImage(64, 64, 235, 120, 165, 6);

    const { image, swatches } = dyeHairTextureOklab(srcImg, tgtImg);
    assert.equal(image.width, 64);
    assert.equal(image.height, 64);
    assert.equal(swatches.modeTag, "oklab");

    // Right half is the default hair UV region; verify R > G and R > B after dyeing to pink.
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let cnt = 0;
    for (let y = 16; y < 48; y++) {
        for (let x = 40; x < 56; x++) {
            const p = (y * 64 + x) * 4;
            rSum += image.data[p];
            gSum += image.data[p + 1];
            bSum += image.data[p + 2];
            cnt++;
        }
    }
    const rAvg = rSum / cnt;
    const gAvg = gSum / cnt;
    const bAvg = bSum / cnt;
    assert.ok(rAvg > 190 && rAvg > gAvg + 60 && bAvg > gAvg + 15, `unexpected dyed RGB (${rAvg}, ${gAvg}, ${bAvg})`);
});

test("processFaceForeheadTexture cleans dark forehead bangs and leaves raw mode untouched", () => {
    const face = makeSphereMesh("Face", 0.058, 0.060, 0.058, 0.084, 0.002, "face");
    const hair = makeSphereMesh("Hair", 0.061, 0.063, 0.061, 0.084, 0.002, "hair");
    const img = makeSolidImage(64, 64, 246, 224, 214, 0);
    // Paint a dark forehead bang shadow strip on the upper UV rows (r=0..4 -> y=0..20).
    for (let y = 4; y < 16; y++) {
        for (let x = 0; x < 64; x++) {
            const p = (y * 64 + x) * 4;
            img.data[p] = 150;
            img.data[p + 1] = 120;
            img.data[p + 2] = 130;
        }
    }

    const rawOut = processFaceForeheadTexture(img, face, hair.positionsUnity, hair, "#E4C5CC", "raw");
    assert.deepEqual(rawOut.data, img.data);

    const cleanOut = processFaceForeheadTexture(img, face, hair.positionsUnity, hair, "#E4C5CC", "clean");
    // In makeSphereMesh, u~0 (x=4) corresponds to phi~0 (+Z front forehead), whereas u=0.5 (x=32) is -Z back of head.
    const frontP = (10 * 64 + 4) * 4;
    const backP = (10 * 64 + 32) * 4;
    assert.ok(cleanOut.data[frontP] > 200, `expected cleaned front forehead R > 200, got ${cleanOut.data[frontP]}`);
    assert.ok(cleanOut.data[backP] < 170, `expected back of head untouched, got ${cleanOut.data[backP]}`);

    const rebakeOut = processFaceForeheadTexture(img, face, hair.positionsUnity, hair, "#C895A2", "rebake");
    assert.ok(
        rebakeOut.data[frontP] < cleanOut.data[frontP],
        `expected rebake to project soft bang shadow (${rebakeOut.data[frontP]} < ${cleanOut.data[frontP]})`,
    );
});

test("parseGlbFaceModel decodes glTF RH positions to Unity LH and flips UV V", () => {
    // Build a minimal valid GLB with one skinned Hair node, 3 vertices, 1 triangle.
    const pos = new Float32Array([0.05, 0.1, 0.02, -0.05, 0.1, 0.02, 0.0, 0.15, 0.02]);
    const uv = new Float32Array([0.25, 0.2, 0.75, 0.2, 0.5, 0.8]);
    const joints = new Uint16Array([1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 0]);
    const weights = new Float32Array([0.8, 0.2, 0, 0, 0.5, 0.5, 0, 0, 1.0, 0, 0, 0]);
    const idx = new Uint16Array([0, 1, 2]);

    const chunks = [
        new Uint8Array(pos.buffer),
        new Uint8Array(uv.buffer),
        new Uint8Array(joints.buffer),
        new Uint8Array(weights.buffer),
        new Uint8Array(idx.buffer),
    ];
    let binLen = 0;
    const offsets = chunks.map(c => {
        const o = binLen;
        binLen += Math.ceil(c.byteLength / 4) * 4;
        return o;
    });
    const bin = new Uint8Array(binLen);
    chunks.forEach((c, i) => bin.set(c, offsets[i]));

    const gltf = {
        asset: { version: "2.0" },
        nodes: [
            { name: "Neck" },
            { name: "Head" },
            { name: "EX_hair_01" },
            { name: "Hair", mesh: 0, skin: 0 },
        ],
        skins: [{ joints: [0, 1, 2] }],
        materials: [
            {
                name: "hair_mat",
                extras: { unity: { textures: { _MainTex: { texture: 0 }, _ShadowTex: { texture: 1 } } } },
            },
        ],
        textures: [{ source: 0 }, { source: 1 }],
        images: [{ uri: "texture/0.png" }, { uri: "texture/1.png" }],
        meshes: [
            {
                name: "Hair",
                primitives: [
                    {
                        attributes: { POSITION: 0, TEXCOORD_0: 1, JOINTS_0: 2, WEIGHTS_0: 3 },
                        indices: 4,
                        material: 0,
                    },
                ],
            },
        ],
        bufferViews: [
            { buffer: 0, byteOffset: offsets[0], byteLength: chunks[0].byteLength },
            { buffer: 0, byteOffset: offsets[1], byteLength: chunks[1].byteLength },
            { buffer: 0, byteOffset: offsets[2], byteLength: chunks[2].byteLength },
            { buffer: 0, byteOffset: offsets[3], byteLength: chunks[3].byteLength },
            { buffer: 0, byteOffset: offsets[4], byteLength: chunks[4].byteLength },
        ],
        accessors: [
            { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
            { bufferView: 1, componentType: 5126, count: 3, type: "VEC2" },
            { bufferView: 2, componentType: 5123, count: 3, type: "VEC4" },
            { bufferView: 3, componentType: 5126, count: 3, type: "VEC4" },
            { bufferView: 4, componentType: 5123, count: 3, type: "SCALAR" },
        ],
        buffers: [{ byteLength: binLen }],
    };

    const jsonRaw = new TextEncoder().encode(JSON.stringify(gltf));
    const jsonPaddedLen = Math.ceil(jsonRaw.byteLength / 4) * 4;
    const jsonChunk = new Uint8Array(jsonPaddedLen).fill(0x20);
    jsonChunk.set(jsonRaw);

    const totalLen = 12 + 8 + jsonPaddedLen + 8 + binLen;
    const glb = new ArrayBuffer(totalLen);
    const dv = new DataView(glb);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, totalLen, true);
    dv.setUint32(12, jsonPaddedLen, true);
    dv.setUint32(16, 0x4e4f534a, true);
    new Uint8Array(glb, 20, jsonPaddedLen).set(jsonChunk);
    const binOff = 20 + jsonPaddedLen;
    dv.setUint32(binOff, binLen, true);
    dv.setUint32(binOff + 4, 0x004e4942, true);
    new Uint8Array(glb, binOff + 8, binLen).set(bin);

    const parsed = parseGlbFaceModel(glb);
    const hair = parsed.meshes.Hair;
    assert.ok(hair);
    // Vertex 0: glTF x=+0.05 -> Unity x=-0.05
    assert.ok(Math.abs(hair.positionsUnity[0] - -0.05) < 1e-6);
    assert.ok(Math.abs(hair.positionsUnity[1] - 0.1) < 1e-6);
    // Vertex 0: glTF v=0.2 -> Unity v=0.8
    assert.ok(Math.abs(hair.uv0[1] - 0.8) < 1e-6);
    // Head+Neck weights: v0=1.0, v1=1.0, v2=0.0 (weighted only to EX_hair_01)
    assert.ok(Math.abs(hair.headWeights[0] - 1.0) < 1e-6);
    assert.ok(Math.abs(hair.headWeights[1] - 1.0) < 1e-6);
    assert.ok(Math.abs(hair.headWeights[2] - 0.0) < 1e-6);
    assert.equal(hair.submeshes[0].texMainIndex, 0);
    assert.equal(hair.submeshes[0].texShadowIndex, 1);
});

test("Three.js face prefab extraction and pruning distinguish lowercase 'face' root from 'Face', 'Hair', and 'Acc'", () => {
    const makeGeom = (verts) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((verts.length / 3) * 2), 2));
        g.setIndex([0, 1, 2]);
        return g;
    };

    // Mirrors real storage.pjsk.moe GLTF scene tree:
    // Scene -> Group("face") -> [BS, Group("Face")->(Face_1, Face_2), Mesh("Hair"), Mesh("Acc"), Position]
    const scene = new THREE.Group();
    scene.name = "Scene";
    const prefabRoot = new THREE.Group();
    prefabRoot.name = "face";
    scene.add(prefabRoot);

    const bs = new THREE.Group();
    bs.name = "BS";
    prefabRoot.add(bs);

    const faceGroup = new THREE.Group();
    faceGroup.name = "Face";
    const sharedFacePos = new THREE.Float32BufferAttribute([0.04, 0.08, 0.05, -0.04, 0.08, 0.05, 0, 0.12, 0.05], 3);
    const faceGeom1 = new THREE.BufferGeometry();
    faceGeom1.setAttribute("position", sharedFacePos);
    faceGeom1.setIndex([0, 1, 2]);
    const faceMat1 = new THREE.MeshBasicMaterial({ name: "mtl_chr_00" });
    const facePrim1 = new THREE.Mesh(faceGeom1, faceMat1);
    facePrim1.name = "Face_1";

    const faceGeom2 = new THREE.BufferGeometry();
    faceGeom2.setAttribute("position", sharedFacePos);
    faceGeom2.setIndex([0, 1, 2]);
    const faceMat2 = new THREE.MeshBasicMaterial({ name: "mtl_chr_eye_00" });
    const facePrim2 = new THREE.Mesh(faceGeom2, faceMat2);
    facePrim2.name = "Face_2";
    faceGroup.add(facePrim1, facePrim2);
    prefabRoot.add(faceGroup);

    const hairMesh = new THREE.Mesh(
        makeGeom([0.06, 0.11, 0.01, -0.06, 0.11, 0.01, 0, 0.17, 0.01]),
        new THREE.MeshBasicMaterial({ name: "mtl_chr_hair_00" }),
    );
    hairMesh.name = "Hair";
    prefabRoot.add(hairMesh);

    const accMesh = new THREE.Mesh(
        makeGeom([0.05, 0.15, 0.02, 0.03, 0.15, 0.02, 0.04, 0.17, 0.02]),
        new THREE.MeshBasicMaterial({ name: "mtl_acc_00" }),
    );
    accMesh.name = "Acc";
    prefabRoot.add(accMesh);

    assert.equal(prefabRootOf(scene), prefabRoot);
    assert.equal(findRoleNode(scene, "Face"), faceGroup, "must match uppercase Face group, never lowercase face prefab root");
    assert.equal(findRoleNode(scene, "Hair"), hairMesh);
    assert.equal(findRoleNode(scene, "Acc"), accMesh);

    const extractedFace = extractMeshFromThree(scene, "Face");
    const extractedHair = extractMeshFromThree(scene, "Hair");
    const extractedAcc = extractMeshFromThree(scene, "Acc");
    assert.ok(extractedFace && extractedHair && extractedAcc);
    assert.equal(extractedFace.positionsUnity.length / 3, 3, "Face extraction must not include Hair/Acc vertices");
    assert.equal(extractedFace.submeshes.length, 2);
    assert.equal(extractedHair.positionsUnity.length / 3, 3);
    assert.equal(extractedAcc.positionsUnity.length / 3, 3);

    // Verify top-level part classification for donor mesh pruning (regression test for bald-head bug).
    const root = prefabRootOf(scene);
    const keepInDonor = (mesh, stripDonorAcc) => {
        const top = prefabTopChild(mesh, root)?.name ?? mesh.name;
        if (isHairPartNodeName(top)) return true;
        if (!stripDonorAcc && isAccPartNodeName(top)) return true;
        return false;
    };
    assert.equal(keepInDonor(hairMesh, true), true, "Hair directly under lowercase 'face' root must be kept");
    assert.equal(keepInDonor(hairMesh, false), true);
    assert.equal(keepInDonor(accMesh, true), false, "Acc must be dropped when stripDonorAcc is true");
    assert.equal(keepInDonor(accMesh, false), true, "Acc must be kept when stripDonorAcc is false");
    assert.equal(keepInDonor(facePrim1, false), false, "Face primitives must be dropped from donor");
    assert.equal(keepInDonor(facePrim2, false), false);

    // Also verify nested `face -> Parts -> Hair` resolves consistently for both extraction and subtree pruning.
    const nestedScene = new THREE.Group();
    const nestedRoot = new THREE.Group();
    nestedRoot.name = "face";
    const partsWrapper = new THREE.Group();
    partsWrapper.name = "Parts";
    const nestedHair = new THREE.Mesh(
        makeGeom([0.05, 0.12, 0.01, -0.05, 0.12, 0.01, 0, 0.16, 0.01]),
        new THREE.MeshBasicMaterial({ name: "mtl_chr_hair_00" }),
    );
    nestedHair.name = "Hair";
    partsWrapper.add(nestedHair);
    nestedRoot.add(partsWrapper);
    nestedScene.add(nestedRoot);
    assert.equal(findRoleNode(nestedScene, "Hair"), nestedHair);
    assert.equal(extractMeshFromThree(nestedScene, "Hair")?.positionsUnity.length, 9);
});
