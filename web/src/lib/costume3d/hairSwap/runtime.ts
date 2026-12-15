/**
 * Three.js 60fps hair-swap runtime:
 * - Applies live tweaks (`fitBlend`, `scaleX/Y/Z`, `offsetY/Z`) directly to the
 *   donor hair `BufferAttribute` without reloading the stage;
 * - Smoothly deforms kept donor `Acc` meshes via K=6 Gaussian weights;
 * - Keeps attached `head_optional` accessories (`a01..a10` / `Head`) anchored
 *   to the fitted hair surface via 24-NN weights;
 * - Supports left/right split submesh rendering for two-tone target characters.
 */
import * as THREE from "three";
import { clamp } from "./raster.ts";
import type { HairSwapTweaks } from "./types.ts";

interface AnchorBinding {
    meshToBoneQuat: THREE.Quaternion;
    sampleIndices: Int32Array;
    sampleWeights: Float32Array;
}

interface OptionalAccEntry {
    target: THREE.Object3D;
    baseLocalPos: THREE.Vector3;
    boneName: string;
}

interface DonorAccEntry {
    positionAttr: THREE.BufferAttribute;
    meshes: THREE.Mesh[];
    baseVertsGltf: Float32Array;
    sampleIndices: Int32Array; // flat [v * K + k]
    sampleWeights: Float32Array; // flat [v * K + k]
    k: number;
}

function collectUniquePositionAttrs(node: THREE.Object3D): {
    attrs: THREE.BufferAttribute[];
    meshes: THREE.Mesh[];
} {
    const attrSet = new Set<THREE.BufferAttribute>();
    const meshes: THREE.Mesh[] = [];
    node.traverse(obj => {
        if (obj.userData.isOutline) return;
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        meshes.push(mesh);
        const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        if (pos) attrSet.add(pos);
    });
    return { attrs: Array.from(attrSet), meshes };
}

function buildNearestSamples(
    vertsGltf: Float32Array,
    vertCount: number,
    query: THREE.Vector3,
    minY: number,
    maxK: number,
    sigma: number,
): { indices: Int32Array; weights: Float32Array } {
    const kCount = Math.min(maxK, vertCount);
    if (kCount <= 0) return { indices: new Int32Array(0), weights: new Float32Array(0) };
    const bestIdx = new Int32Array(kCount).fill(-1);
    const bestD2 = new Float64Array(kCount).fill(Infinity);
    let found = 0;

    for (let i = 0; i < vertCount; i++) {
        const vx = vertsGltf[i * 3];
        const vy = vertsGltf[i * 3 + 1];
        const vz = vertsGltf[i * 3 + 2];
        if (vy < minY) continue;
        const dx = vx - query.x;
        const dy = vy - query.y;
        const dz = vz - query.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= bestD2[kCount - 1]) continue;

        let pos = kCount - 1;
        while (pos > 0 && d2 < bestD2[pos - 1]) {
            bestD2[pos] = bestD2[pos - 1];
            bestIdx[pos] = bestIdx[pos - 1];
            pos--;
        }
        bestD2[pos] = d2;
        bestIdx[pos] = i;
        if (found < kCount) found++;
    }

    if (found === 0) return { indices: new Int32Array(0), weights: new Float32Array(0) };

    const indices = new Int32Array(found);
    const weights = new Float32Array(found);
    const inv2s2 = 1 / (2 * sigma * sigma);
    let wSum = 0;
    for (let k = 0; k < found; k++) {
        indices[k] = bestIdx[k];
        const w = Math.exp(-bestD2[k] * inv2s2);
        weights[k] = w;
        wSum += w;
    }
    if (wSum > 1e-6) {
        const inv = 1 / wSum;
        for (let k = 0; k < found; k++) weights[k] *= inv;
    } else {
        weights[0] = 1;
    }
    return { indices, weights };
}

export class HairSwapRuntime {
    private readonly hairAttrs: THREE.BufferAttribute[];
    private readonly hairMeshes: THREE.Mesh[];
    private readonly rawUnity: Float32Array;
    private readonly rawGltf: Float32Array;
    private readonly workGltf: Float32Array;
    private readonly deltasUnity: Float32Array | null;
    private readonly skullPivotUnity: readonly [number, number, number];
    private readonly vertCount: number;
    private readonly anchorBindings = new Map<string, AnchorBinding>();
    private readonly optionalAccessories: OptionalAccEntry[] = [];
    private readonly donorAccEntries: DonorAccEntry[] = [];

    constructor(
        hairNode: THREE.Object3D,
        rawPositionsUnity: Float32Array,
        deltasUnity: Float32Array | null,
        skullPivotUnity: readonly [number, number, number],
    ) {
        const { attrs, meshes } = collectUniquePositionAttrs(hairNode);
        this.hairAttrs = attrs;
        this.hairMeshes = meshes;
        this.vertCount = Math.floor(rawPositionsUnity.length / 3);
        this.rawUnity = new Float32Array(rawPositionsUnity);
        this.rawGltf = new Float32Array(this.vertCount * 3);
        for (let i = 0; i < this.vertCount; i++) {
            this.rawGltf[i * 3] = -rawPositionsUnity[i * 3];
            this.rawGltf[i * 3 + 1] = rawPositionsUnity[i * 3 + 1];
            this.rawGltf[i * 3 + 2] = rawPositionsUnity[i * 3 + 2];
        }
        this.workGltf = new Float32Array(this.rawGltf);
        this.deltasUnity = deltasUnity && deltasUnity.length === rawPositionsUnity.length
            ? new Float32Array(deltasUnity)
            : null;
        this.skullPivotUnity = skullPivotUnity;
    }

    /**
     * Captures 24-NN surface weights around `donorHead` and its `a01..a10`
     * attach-point children in bind pose before skeleton attachment.
     */
    captureBoneAnchors(hairNode: THREE.Object3D, donorHead: THREE.Object3D | null): void {
        this.anchorBindings.clear();
        if (!donorHead || this.vertCount === 0) return;

        hairNode.updateWorldMatrix(true, false);
        donorHead.updateWorldMatrix(true, true);

        const candidates: THREE.Object3D[] = [donorHead];
        donorHead.traverse(obj => {
            if (obj === donorHead) return;
            if (/^a\d/.test(obj.name)) candidates.push(obj);
        });

        const hairWorldQuat = hairNode.getWorldQuaternion(new THREE.Quaternion());
        const boneWorldPos = new THREE.Vector3();
        const boneWorldQuat = new THREE.Quaternion();

        for (const bone of candidates) {
            if (this.anchorBindings.has(bone.name)) continue;
            bone.getWorldPosition(boneWorldPos);
            bone.getWorldQuaternion(boneWorldQuat);

            const boneMeshPos = hairNode.worldToLocal(boneWorldPos.clone());
            const meshToBoneQuat = boneWorldQuat.clone().invert().multiply(hairWorldQuat);

            const isCenterAnchor = boneMeshPos.y < 0.075;
            const query = isCenterAnchor ? new THREE.Vector3(0, 0.145, 0.005) : boneMeshPos;
            const minY = isCenterAnchor ? 0.095 : 0.065;
            const sigma = isCenterAnchor ? 0.045 : 0.032;

            const { indices, weights } = buildNearestSamples(this.rawGltf, this.vertCount, query, minY, 24, sigma);
            if (indices.length > 0) {
                this.anchorBindings.set(bone.name, {
                    meshToBoneQuat,
                    sampleIndices: indices,
                    sampleWeights: weights,
                });
            }
        }
    }

    /** Registers kept donor `Acc` meshes so they deform smoothly with K=6 hair weights. */
    registerDonorAccNode(accNode: THREE.Object3D | null): void {
        if (!accNode || this.vertCount === 0) return;
        const { attrs, meshes } = collectUniquePositionAttrs(accNode);
        const K = 6;
        const inv2s2 = 1 / (2 * 0.045 * 0.045);

        for (const posAttr of attrs) {
            const nAcc = posAttr.count;
            const baseVertsGltf = new Float32Array(nAcc * 3);
            for (let i = 0; i < nAcc; i++) {
                baseVertsGltf[i * 3] = posAttr.getX(i);
                baseVertsGltf[i * 3 + 1] = posAttr.getY(i);
                baseVertsGltf[i * 3 + 2] = posAttr.getZ(i);
            }
            const flatIdx = new Int32Array(nAcc * K);
            const flatW = new Float32Array(nAcc * K);
            const bestIdx = new Int32Array(K);
            const bestD2 = new Float64Array(K);

            for (let vi = 0; vi < nAcc; vi++) {
                const ax = baseVertsGltf[vi * 3];
                const ay = baseVertsGltf[vi * 3 + 1];
                const az = baseVertsGltf[vi * 3 + 2];
                bestIdx.fill(0);
                bestD2.fill(Infinity);

                for (let hi = 0; hi < this.vertCount; hi++) {
                    const dx = this.rawGltf[hi * 3] - ax;
                    const dy = this.rawGltf[hi * 3 + 1] - ay;
                    const dz = this.rawGltf[hi * 3 + 2] - az;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 >= bestD2[K - 1]) continue;
                    let pos = K - 1;
                    while (pos > 0 && d2 < bestD2[pos - 1]) {
                        bestD2[pos] = bestD2[pos - 1];
                        bestIdx[pos] = bestIdx[pos - 1];
                        pos--;
                    }
                    bestD2[pos] = d2;
                    bestIdx[pos] = hi;
                }

                let wSum = 0;
                const rowOff = vi * K;
                for (let k = 0; k < K; k++) {
                    const w = Math.exp(-bestD2[k] * inv2s2);
                    flatIdx[rowOff + k] = bestIdx[k];
                    flatW[rowOff + k] = w;
                    wSum += w;
                }
                if (wSum > 1e-6) {
                    const inv = 1 / wSum;
                    for (let k = 0; k < K; k++) flatW[rowOff + k] *= inv;
                } else {
                    flatW[rowOff] = 1;
                }
            }

            this.donorAccEntries.push({
                positionAttr: posAttr,
                meshes: meshes.filter(m => m.geometry.getAttribute("position") === posAttr),
                baseVertsGltf,
                sampleIndices: flatIdx,
                sampleWeights: flatW,
                k: K,
            });
        }
    }

    /** Registers an attached `head_optional` accessory root so it tracks hair surface motion. */
    registerOptionalAccessory(accRoot: THREE.Object3D, attachBoneName: string | null): void {
        if (!attachBoneName) return;
        this.optionalAccessories.push({
            target: accRoot,
            baseLocalPos: accRoot.position.clone(),
            boneName: attachBoneName,
        });
        this.updateOptionalAccessories();
    }

    applyTweaks(tweaks: HairSwapTweaks): void {
        if (this.vertCount === 0 || this.hairAttrs.length === 0) return;

        const fitBlend = clamp(tweaks.fitBlend, 0, 1.5);
        const sx = clamp(tweaks.scaleX <= 0 ? 1 : tweaks.scaleX, 0.72, 1.38);
        const sy = clamp(tweaks.scaleY <= 0 ? 1 : tweaks.scaleY, 0.72, 1.38);
        const sz = clamp(tweaks.scaleZ <= 0 ? 1 : tweaks.scaleZ, 0.72, 1.38);
        const oy = clamp(tweaks.offsetYMm, -60, 60) * 0.001;
        const oz = clamp(tweaks.offsetZMm, -60, 60) * 0.001;

        const [px, py, pz] = this.skullPivotUnity;
        const deltas = this.deltasUnity;

        for (let i = 0; i < this.vertCount; i++) {
            let ux = this.rawUnity[i * 3];
            let uy = this.rawUnity[i * 3 + 1];
            let uz = this.rawUnity[i * 3 + 2];
            if (deltas) {
                ux += deltas[i * 3] * fitBlend;
                uy += deltas[i * 3 + 1] * fitBlend;
                uz += deltas[i * 3 + 2] * fitBlend;
            }
            const nx = px + (ux - px) * sx;
            const ny = py + (uy - py) * sy + oy;
            const nz = pz + (uz - pz) * sz + oz;
            this.workGltf[i * 3] = -nx;
            this.workGltf[i * 3 + 1] = ny;
            this.workGltf[i * 3 + 2] = nz;
        }

        // Write into the hair vertex buffers (handle shared single-buffer or fallback multi-buffer).
        let offset = 0;
        for (const attr of this.hairAttrs) {
            const count = attr.count;
            if (count === this.vertCount) {
                for (let i = 0; i < count; i++) {
                    attr.setXYZ(i, this.workGltf[i * 3], this.workGltf[i * 3 + 1], this.workGltf[i * 3 + 2]);
                }
            } else {
                for (let i = 0; i < count && offset + i < this.vertCount; i++) {
                    const src = (offset + i) * 3;
                    attr.setXYZ(i, this.workGltf[src], this.workGltf[src + 1], this.workGltf[src + 2]);
                }
                offset += count;
            }
            attr.needsUpdate = true;
        }
        for (const mesh of this.hairMeshes) {
            mesh.geometry.computeBoundingSphere();
        }

        this.updateDonorAccMeshes();
        this.updateOptionalAccessories();
    }

    private updateDonorAccMeshes(): void {
        for (const entry of this.donorAccEntries) {
            const { positionAttr, baseVertsGltf, sampleIndices, sampleWeights, k } = entry;
            const n = positionAttr.count;
            for (let vi = 0; vi < n; vi++) {
                let dx = 0;
                let dy = 0;
                let dz = 0;
                const rowOff = vi * k;
                for (let j = 0; j < k; j++) {
                    const hi = sampleIndices[rowOff + j];
                    const w = sampleWeights[rowOff + j];
                    dx += (this.workGltf[hi * 3] - this.rawGltf[hi * 3]) * w;
                    dy += (this.workGltf[hi * 3 + 1] - this.rawGltf[hi * 3 + 1]) * w;
                    dz += (this.workGltf[hi * 3 + 2] - this.rawGltf[hi * 3 + 2]) * w;
                }
                positionAttr.setXYZ(
                    vi,
                    baseVertsGltf[vi * 3] + dx,
                    baseVertsGltf[vi * 3 + 1] + dy,
                    baseVertsGltf[vi * 3 + 2] + dz,
                );
            }
            positionAttr.needsUpdate = true;
            for (const mesh of entry.meshes) {
                mesh.geometry.computeBoundingSphere();
            }
        }
    }

    private updateOptionalAccessories(): void {
        if (this.optionalAccessories.length === 0) return;
        const deltaVec = new THREE.Vector3();
        for (const entry of this.optionalAccessories) {
            const binding = this.anchorBindings.get(entry.boneName) ?? this.anchorBindings.get("Head");
            if (!binding) continue;
            let dx = 0;
            let dy = 0;
            let dz = 0;
            const { sampleIndices, sampleWeights } = binding;
            for (let s = 0; s < sampleIndices.length; s++) {
                const hi = sampleIndices[s];
                const w = sampleWeights[s];
                dx += (this.workGltf[hi * 3] - this.rawGltf[hi * 3]) * w;
                dy += (this.workGltf[hi * 3 + 1] - this.rawGltf[hi * 3 + 1]) * w;
                dz += (this.workGltf[hi * 3 + 2] - this.rawGltf[hi * 3 + 2]) * w;
            }
            deltaVec.set(dx, dy, dz).applyQuaternion(binding.meshToBoneQuat);
            entry.target.position.copy(entry.baseLocalPos).add(deltaVec);
        }
    }
}

/**
 * Splits dressed hair meshes by Unity X centroid (`unity.x < 0` vs `unity.x >= 0`)
 * so two-tone target characters (e.g., Toya) render each side with its own dyed
 * texture without UV mirroring collisions. Call before `addOutlines()`.
 */
export function applySplitPosXSubmeshThree(
    hairNode: THREE.Object3D,
    posXMainTex: THREE.Texture,
    posXShadowTex: THREE.Texture | null,
): void {
    const meshes: THREE.Mesh[] = [];
    hairNode.traverse(obj => {
        if (!obj.userData.isOutline && (obj as THREE.Mesh).isMesh) {
            meshes.push(obj as THREE.Mesh);
        }
    });

    for (const mesh of meshes) {
        const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
        const index = mesh.geometry.getIndex();
        if (!pos || !index) continue;

        const negTris: number[] = [];
        const posTris: number[] = [];
        for (let t = 0; t + 2 < index.count; t += 3) {
            const i0 = index.getX(t);
            const i1 = index.getX(t + 1);
            const i2 = index.getX(t + 2);
            // Convert glTF X to Unity X via negation: unity.x = -gltf.x
            const cxUnity = -(pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
            if (cxUnity >= 0) {
                posTris.push(i0, i1, i2);
            } else {
                negTris.push(i0, i1, i2);
            }
        }
        if (negTris.length === 0 || posTris.length === 0) continue;

        const origGeom = mesh.geometry;
        origGeom.setIndex(negTris);

        // Shallow-clone geometry so both halves share the exact same mutable `position` attribute.
        const posGeom = new THREE.BufferGeometry();
        for (const [key, attr] of Object.entries(origGeom.attributes)) {
            posGeom.setAttribute(key, attr);
        }
        posGeom.setIndex(posTris);
        posGeom.computeBoundingSphere();

        const origMat = mesh.material as THREE.ShaderMaterial;
        const posMat = origMat.clone();
        if (posMat.uniforms?.mainTex) posMat.uniforms.mainTex.value = posXMainTex;
        if (posXShadowTex && posMat.uniforms?.shadowTex) {
            posMat.uniforms.shadowTex.value = posXShadowTex;
            if (posMat.uniforms.hasShadowTex) posMat.uniforms.hasShadowTex.value = 1;
        }

        const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh;
        const posMesh: THREE.Mesh = isSkinned
            ? new THREE.SkinnedMesh(posGeom, posMat)
            : new THREE.Mesh(posGeom, posMat);
        posMesh.name = `${mesh.name}#posX`;
        posMesh.frustumCulled = false;
        posMesh.position.copy(mesh.position);
        posMesh.quaternion.copy(mesh.quaternion);
        posMesh.scale.copy(mesh.scale);
        posMesh.userData.outline = mesh.userData.outline;
        posMesh.userData.isSplitPosX = true;

        if (isSkinned) {
            const srcSkinned = mesh as THREE.SkinnedMesh;
            (posMesh as THREE.SkinnedMesh).bind(srcSkinned.skeleton, srcSkinned.bindMatrix);
        }
        mesh.parent?.add(posMesh);
    }
}
