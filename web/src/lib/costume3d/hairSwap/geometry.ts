import * as THREE from "three";
import type { ExtractedMesh, ExtractedSubMesh, HairMaterialKind } from "./types.ts";

interface UnityMatExtras {
    textures?: Record<string, { texture?: number | null }>;
}

export function classifyMaterialKind(matName: string, meshName: string): HairMaterialKind {
    let lower = (matName || "").toLowerCase();
    if (lower.endsWith(" (instance)")) {
        lower = lower.slice(0, -" (instance)".length);
    }
    const meshLower = (meshName || "").toLowerCase();
    if (lower.includes("ehl") || lower.includes("eyelight")) return "eyelight";
    if (lower.includes("eyelash")) return "eyelash";
    if (lower.includes("eyebrow")) return "eyebrow";
    if (lower.includes("eye")) return "eye";
    if (lower.includes("hair") || meshLower === "hair" || meshLower.startsWith("hair")) return "hair";
    if (lower.includes("acc") || meshLower === "acc") return "accessory";
    return "face";
}

export function isHairPartNodeName(name: string): boolean {
    const lower = name.toLowerCase();
    return lower === "hair" || lower.startsWith("hair");
}

export function isAccPartNodeName(name: string): boolean {
    const lower = name.toLowerCase();
    return lower === "acc" || lower.startsWith("acc");
}

/**
 * Returns the `face` prefab root node under a Three.js GLTF scene (`Scene -> Group("face")`),
 * or `root` itself when no lowercase `face` wrapper group exists.
 */
export function prefabRootOf(root: THREE.Object3D): THREE.Object3D {
    if (root.name === "face" && !(root as THREE.Mesh).isMesh) return root;
    const direct = root.children.find(child => child.name === "face" && !(child as THREE.Mesh).isMesh);
    return direct ?? root;
}

/** Returns the direct child of `prefabRoot` that contains `node` (or `null` if outside `prefabRoot`). */
export function prefabTopChild(node: THREE.Object3D, prefabRoot: THREE.Object3D): THREE.Object3D | null {
    let cur: THREE.Object3D | null = node;
    while (cur && cur.parent && cur.parent !== prefabRoot) {
        cur = cur.parent;
    }
    return cur?.parent === prefabRoot ? cur : null;
}

function hasAnyMesh(node: THREE.Object3D): boolean {
    if (node.userData.isOutline) return false;
    if ((node as THREE.Mesh).isMesh) return true;
    for (const child of node.children) {
        if (hasAnyMesh(child)) return true;
    }
    return false;
}

/**
 * Finds the `Face`, `Hair`, or `Acc` mesh node/group inside a face prefab scene.
 * Searches below the lowercase `face` prefab root so `Group("face")` is never mistaken for `Face`.
 */
export function findRoleNode(root: THREE.Object3D, roleName: "Face" | "Hair" | "Acc"): THREE.Object3D | null {
    const scope = prefabRootOf(root);
    const targetLower = roleName.toLowerCase();

    let exactDirect: THREE.Object3D | null = null;
    let ciDirect: THREE.Object3D | null = null;
    let prefixDirect: THREE.Object3D | null = null;
    for (const child of scope.children) {
        if (child.userData.isOutline || !hasAnyMesh(child)) continue;
        const lower = child.name.toLowerCase();
        if (child.name === roleName) {
            exactDirect = child;
            break;
        }
        if (!ciDirect && lower === targetLower) ciDirect = child;
        else if (!prefixDirect && roleName !== "Face" && lower.startsWith(targetLower)) prefixDirect = child;
    }
    if (exactDirect ?? ciDirect ?? prefixDirect) {
        return exactDirect ?? ciDirect ?? prefixDirect;
    }

    let exact: THREE.Object3D | null = null;
    let ci: THREE.Object3D | null = null;
    let prefix: THREE.Object3D | null = null;
    scope.traverse(obj => {
        if (obj === scope || obj.userData.isOutline || !hasAnyMesh(obj)) return;
        const lower = obj.name.toLowerCase();
        if (!exact && obj.name === roleName) exact = obj;
        else if (!ci && lower === targetLower) ci = obj;
        else if (!prefix && roleName !== "Face" && lower.startsWith(targetLower)) prefix = obj;
    });
    return exact ?? ci ?? prefix;
}

function collectPrimitiveMeshes(node: THREE.Object3D): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    const visit = (obj: THREE.Object3D) => {
        if (obj.userData.isOutline) return;
        if ((obj as THREE.Mesh).isMesh) {
            meshes.push(obj as THREE.Mesh);
        }
        for (const child of obj.children) visit(child);
    };
    visit(node);
    return meshes;
}

function computeHeadWeightsThree(mesh: THREE.Mesh, vertexCount: number): Float32Array {
    const weights = new Float32Array(vertexCount);
    const skinned = mesh as THREE.SkinnedMesh;
    const skinIndex = mesh.geometry.getAttribute("skinIndex") as THREE.BufferAttribute | undefined;
    const skinWeight = mesh.geometry.getAttribute("skinWeight") as THREE.BufferAttribute | undefined;
    if (!skinned.isSkinnedMesh || !skinned.skeleton || !skinIndex || !skinWeight) {
        weights.fill(1);
        return weights;
    }
    const headBoneIndices = new Set<number>();
    skinned.skeleton.bones.forEach((bone, bi) => {
        if (bone.name === "Head" || bone.name === "Neck") {
            headBoneIndices.add(bi);
        }
    });
    if (headBoneIndices.size === 0) {
        weights.fill(1);
        return weights;
    }
    for (let i = 0; i < vertexCount; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
            const bi = skinIndex.getComponent(i, k);
            if (headBoneIndices.has(bi)) {
                sum += skinWeight.getComponent(i, k);
            }
        }
        weights[i] = Math.max(0, Math.min(1, sum));
    }
    return weights;
}

function indicesOfGeometry(geometry: THREE.BufferGeometry, vertexOffset: number): Uint32Array {
    const index = geometry.getIndex();
    if (index) {
        const out = new Uint32Array(index.count);
        for (let i = 0; i < index.count; i++) {
            out[i] = index.getX(i) + vertexOffset;
        }
        return out;
    }
    const pos = geometry.getAttribute("position");
    const count = pos ? pos.count : 0;
    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) out[i] = i + vertexOffset;
    return out;
}

/**
 * Extracts `Face`, `Hair`, or `Acc` mesh data from a loaded Three.js GLTF scene,
 * converting coordinates back to Unity left-handed space (`unity.x = -gltf.x`)
 * and Unity UV convention (`v_unity = 1 - v_gltf`).
 */
export function extractMeshFromThree(
    root: THREE.Object3D,
    roleName: "Face" | "Hair" | "Acc",
): ExtractedMesh | null {
    const node = findRoleNode(root, roleName);
    if (!node) return null;
    const primitives = collectPrimitiveMeshes(node);
    if (primitives.length === 0) return null;

    const firstPos = primitives[0].geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!firstPos || firstPos.count === 0) return null;

    const sharedBuffer = primitives.every(m => {
        const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        return pos != null && pos.array === firstPos.array && pos.count === firstPos.count;
    });

    if (sharedBuffer) {
        const n = firstPos.count;
        const positionsUnity = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            positionsUnity[i * 3] = -firstPos.getX(i);
            positionsUnity[i * 3 + 1] = firstPos.getY(i);
            positionsUnity[i * 3 + 2] = firstPos.getZ(i);
        }
        const uvAttr = primitives[0].geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
        const uv0 = new Float32Array(n * 2);
        if (uvAttr && uvAttr.count >= n) {
            for (let i = 0; i < n; i++) {
                uv0[i * 2] = uvAttr.getX(i);
                uv0[i * 2 + 1] = 1 - uvAttr.getY(i);
            }
        }
        const headWeights = computeHeadWeightsThree(primitives[0], n);
        const submeshes: ExtractedSubMesh[] = primitives.map((mesh, si) => {
            const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material | undefined;
            const matName = mat?.name || `mat_${si}`;
            const unity = (mat?.userData?.unity ?? {}) as UnityMatExtras;
            return {
                materialName: matName,
                materialKind: classifyMaterialKind(matName, roleName),
                indices: indicesOfGeometry(mesh.geometry, 0),
                texMainIndex: unity.textures?._MainTex?.texture ?? null,
                texShadowIndex: unity.textures?._ShadowTex?.texture ?? null,
            };
        });
        return { name: roleName, positionsUnity, uv0, headWeights, submeshes };
    }

    // Fallback when primitives do not share the same underlying vertex buffer.
    let totalVerts = 0;
    for (const m of primitives) {
        const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        totalVerts += pos ? pos.count : 0;
    }
    const positionsUnity = new Float32Array(totalVerts * 3);
    const uv0 = new Float32Array(totalVerts * 2);
    const headWeights = new Float32Array(totalVerts);
    const submeshes: ExtractedSubMesh[] = [];
    let offset = 0;
    for (let si = 0; si < primitives.length; si++) {
        const mesh = primitives[si];
        const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        if (!pos) continue;
        const count = pos.count;
        for (let i = 0; i < count; i++) {
            const dst = (offset + i) * 3;
            positionsUnity[dst] = -pos.getX(i);
            positionsUnity[dst + 1] = pos.getY(i);
            positionsUnity[dst + 2] = pos.getZ(i);
        }
        const uvAttr = mesh.geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
        if (uvAttr && uvAttr.count >= count) {
            for (let i = 0; i < count; i++) {
                const dst = (offset + i) * 2;
                uv0[dst] = uvAttr.getX(i);
                uv0[dst + 1] = 1 - uvAttr.getY(i);
            }
        }
        const hw = computeHeadWeightsThree(mesh, count);
        headWeights.set(hw, offset);
        const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material | undefined;
        const matName = mat?.name || `mat_${si}`;
        const unity = (mat?.userData?.unity ?? {}) as UnityMatExtras;
        submeshes.push({
            materialName: matName,
            materialKind: classifyMaterialKind(matName, roleName),
            indices: indicesOfGeometry(mesh.geometry, offset),
            texMainIndex: unity.textures?._MainTex?.texture ?? null,
            texShadowIndex: unity.textures?._ShadowTex?.texture ?? null,
        });
        offset += count;
    }
    return { name: roleName, positionsUnity, uv0, headWeights, submeshes };
}

// ---------------------------------------------------------------------------
// Standalone GLB 2.0 Face Model Parser (for headless / gacha-simulator / tests)
// ---------------------------------------------------------------------------

interface GltfBufferView {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
}

interface GltfAccessor {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
}

interface GltfPrimitive {
    attributes: Record<string, number>;
    indices?: number;
    material?: number;
}

interface GltfMesh {
    name?: string;
    primitives: GltfPrimitive[];
}

interface GltfNode {
    name?: string;
    mesh?: number;
    skin?: number;
    children?: number[];
}

interface GltfSkin {
    joints: number[];
}

interface GltfMaterial {
    name?: string;
    extras?: { unity?: UnityMatExtras };
}

interface GltfJson {
    nodes?: GltfNode[];
    meshes?: GltfMesh[];
    skins?: GltfSkin[];
    materials?: GltfMaterial[];
    textures?: Array<{ source?: number }>;
    images?: Array<{ uri?: string }>;
    accessors?: GltfAccessor[];
    bufferViews?: GltfBufferView[];
}

export interface ParsedGlbFaceModel {
    meshes: Partial<Record<"Face" | "Hair" | "Acc", ExtractedMesh>>;
    images: Array<{ uri?: string }>;
}

const COMP_COMPONENTS: Record<string, number> = {
    SCALAR: 1,
    VEC2: 2,
    VEC3: 3,
    VEC4: 4,
    MAT4: 16,
};

function compByteSize(componentType: number): number {
    switch (componentType) {
        case 5120:
        case 5121:
            return 1;
        case 5122:
        case 5123:
            return 2;
        case 5125:
        case 5126:
            return 4;
        default:
            return 4;
    }
}

function readScalar(view: DataView, byteOffset: number, componentType: number, normalized: boolean): number {
    switch (componentType) {
        case 5126:
            return view.getFloat32(byteOffset, true);
        case 5125:
            return view.getUint32(byteOffset, true);
        case 5123: {
            const v = view.getUint16(byteOffset, true);
            return normalized ? v / 65535 : v;
        }
        case 5121: {
            const v = view.getUint8(byteOffset);
            return normalized ? v / 255 : v;
        }
        case 5122: {
            const v = view.getInt16(byteOffset, true);
            return normalized ? Math.max(v / 32767, -1) : v;
        }
        case 5120: {
            const v = view.getInt8(byteOffset);
            return normalized ? Math.max(v / 127, -1) : v;
        }
        default:
            return 0;
    }
}

function readAccessorFloats(gltf: GltfJson, bin: DataView, accessorIndex: number): Float32Array {
    const acc = gltf.accessors?.[accessorIndex];
    if (!acc || acc.bufferView == null) return new Float32Array(0);
    const bv = gltf.bufferViews?.[acc.bufferView];
    if (!bv) return new Float32Array(0);
    const numComp = COMP_COMPONENTS[acc.type] ?? 1;
    const compBytes = compByteSize(acc.componentType);
    const stride = bv.byteStride ?? numComp * compBytes;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Float32Array(acc.count * numComp);
    const norm = Boolean(acc.normalized);
    for (let i = 0; i < acc.count; i++) {
        const row = base + i * stride;
        for (let c = 0; c < numComp; c++) {
            out[i * numComp + c] = readScalar(bin, row + c * compBytes, acc.componentType, norm);
        }
    }
    return out;
}

function readAccessorIndices(gltf: GltfJson, bin: DataView, accessorIndex: number): Uint32Array {
    const acc = gltf.accessors?.[accessorIndex];
    if (!acc || acc.bufferView == null) return new Uint32Array(0);
    const bv = gltf.bufferViews?.[acc.bufferView];
    if (!bv) return new Uint32Array(0);
    const compBytes = compByteSize(acc.componentType);
    const stride = bv.byteStride ?? compBytes;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Uint32Array(acc.count);
    for (let i = 0; i < acc.count; i++) {
        out[i] = Math.round(readScalar(bin, base + i * stride, acc.componentType, false));
    }
    return out;
}

/**
 * Parses a canonical `sekai-exporter` GLB file directly into `Face`, `Hair`, and `Acc`
 * `ExtractedMesh` structures (Unity LH positions, Unity UV0, Head/Neck weights) without Three.js.
 */
export function parseGlbFaceModel(glbBuffer: ArrayBuffer): ParsedGlbFaceModel {
    const dv = new DataView(glbBuffer);
    if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) {
        throw new Error("Invalid GLB magic header");
    }
    let offset = 12;
    let gltf: GltfJson | null = null;
    let binView: DataView | null = null;
    while (offset + 8 <= dv.byteLength) {
        const chunkLength = dv.getUint32(offset, true);
        const chunkType = dv.getUint32(offset + 4, true);
        const chunkStart = offset + 8;
        if (chunkType === 0x4e4f534a) {
            const text = new TextDecoder("utf-8").decode(new Uint8Array(glbBuffer, chunkStart, chunkLength));
            gltf = JSON.parse(text) as GltfJson;
        } else if (chunkType === 0x004e4942) {
            binView = new DataView(glbBuffer, chunkStart, chunkLength);
        }
        offset = chunkStart + chunkLength;
    }
    if (!gltf || !binView) {
        throw new Error("GLB missing JSON or BIN chunk");
    }

    const nodes = gltf.nodes ?? [];
    const meshes = gltf.meshes ?? [];
    const skins = gltf.skins ?? [];
    const materials = gltf.materials ?? [];
    const textures = gltf.textures ?? [];
    const extracted: Partial<Record<"Face" | "Hair" | "Acc", ExtractedMesh>> = {};

    const resolveRole = (name: string | undefined): "Face" | "Hair" | "Acc" | null => {
        const lower = (name ?? "").toLowerCase();
        if (lower === "face") return "Face";
        if (lower === "hair" || lower.startsWith("hair")) return "Hair";
        if (lower === "acc") return "Acc";
        return null;
    };

    for (const node of nodes) {
        if (node.mesh == null) continue;
        const role = resolveRole(node.name);
        if (!role || extracted[role]) continue;
        const gMesh = meshes[node.mesh];
        if (!gMesh || !gMesh.primitives.length) continue;

        const firstPrim = gMesh.primitives[0];
        const posAcc = firstPrim.attributes.POSITION;
        if (posAcc == null) continue;

        const rawPos = readAccessorFloats(gltf, binView, posAcc);
        const vertexCount = Math.floor(rawPos.length / 3);
        const positionsUnity = new Float32Array(vertexCount * 3);
        for (let i = 0; i < vertexCount; i++) {
            positionsUnity[i * 3] = -rawPos[i * 3];
            positionsUnity[i * 3 + 1] = rawPos[i * 3 + 1];
            positionsUnity[i * 3 + 2] = rawPos[i * 3 + 2];
        }

        const uv0 = new Float32Array(vertexCount * 2);
        const uvAcc = firstPrim.attributes.TEXCOORD_0;
        if (uvAcc != null) {
            const rawUv = readAccessorFloats(gltf, binView, uvAcc);
            for (let i = 0; i < vertexCount && i * 2 + 1 < rawUv.length; i++) {
                uv0[i * 2] = rawUv[i * 2];
                uv0[i * 2 + 1] = 1 - rawUv[i * 2 + 1];
            }
        }

        const headWeights = new Float32Array(vertexCount);
        const jointsAcc = firstPrim.attributes.JOINTS_0;
        const weightsAcc = firstPrim.attributes.WEIGHTS_0;
        const skin = node.skin != null ? skins[node.skin] : undefined;
        const headJointSet = new Set<number>();
        if (skin) {
            skin.joints.forEach((jointNodeIdx, ji) => {
                const jName = nodes[jointNodeIdx]?.name;
                if (jName === "Head" || jName === "Neck") headJointSet.add(ji);
            });
        }
        if (jointsAcc != null && weightsAcc != null && headJointSet.size > 0) {
            const joints = readAccessorFloats(gltf, binView, jointsAcc);
            const weights = readAccessorFloats(gltf, binView, weightsAcc);
            for (let i = 0; i < vertexCount; i++) {
                let sum = 0;
                for (let k = 0; k < 4; k++) {
                    if (headJointSet.has(Math.round(joints[i * 4 + k]))) {
                        sum += weights[i * 4 + k];
                    }
                }
                headWeights[i] = Math.max(0, Math.min(1, sum));
            }
        } else {
            headWeights.fill(1);
        }

        const submeshes: ExtractedSubMesh[] = gMesh.primitives.map((prim, si) => {
            const mat = prim.material != null ? materials[prim.material] : undefined;
            const matName = mat?.name || `mat_${si}`;
            const unityTex = mat?.extras?.unity?.textures;
            const texSource = (slot: string): number | null => {
                const texIdx = unityTex?.[slot]?.texture;
                if (texIdx == null) return null;
                return textures[texIdx]?.source ?? texIdx;
            };
            const indices = prim.indices != null
                ? readAccessorIndices(gltf, binView, prim.indices)
                : Uint32Array.from({ length: vertexCount }, (_, idx) => idx);
            return {
                materialName: matName,
                materialKind: classifyMaterialKind(matName, role),
                indices,
                texMainIndex: texSource("_MainTex"),
                texShadowIndex: texSource("_ShadowTex"),
            };
        });

        extracted[role] = {
            name: role,
            positionsUnity,
            uv0,
            headWeights,
            submeshes,
        };
    }

    return {
        meshes: extracted,
        images: gltf.images ?? [],
    };
}
