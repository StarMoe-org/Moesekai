/**
 * Blend shapes and skinning on the CPU.
 *
 * Unity deforms a mesh outside its shaders, and the game's vertex programs read the result as
 * `in_POSITION0` and `in_NORMAL0`.
 *
 * - A mesh that follows a skeleton is posed in the space of the scene here, and drawn with the
 *   identity as its object-to-world matrix. Unity hands such a mesh to its programs in the space
 *   of the skeleton's root without that root's scale, which no program can tell from this.
 * - A mesh that hangs from a node keeps the space of that node, as it does in Unity, and is
 *   drawn with the node's matrix. What a program does before it applies the matrix, like pushing
 *   the vertices outwards for the outline, is scaled and turned with the node.
 */
import type * as THREE from "three";

/** One channel of a geometry as numbers, `size` a vertex; a component the channel lacks is `fallback`'s. */
export function readChannel(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, count: number, size: number, fallback: readonly number[]): Float32Array {
    const out = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
        for (let c = 0; c < size; c++) out[i * size + c] = attribute && c < attribute.itemSize ? attribute.getComponent(i, c) : fallback[c];
    }
    return out;
}

/** The vertices of one mesh as its file has them, and as its pose puts them. */
export class MvCpuSkin {
    /** Where the pose puts the vertices, and the way their surface faces: three numbers a vertex, in the space the module comment gives. */
    readonly position: Float32Array;
    readonly normal: Float32Array;
    private readonly mesh: THREE.Mesh;
    private readonly count: number;
    private readonly restPosition: Float32Array;
    private readonly restNormal: Float32Array;
    /** Four joints a vertex and their weights; null for a mesh that hangs from one node. */
    private readonly joints: Float32Array | null;
    private readonly weights: Float32Array | null;
    private readonly shapePositions: Float32Array[];
    private readonly shapeNormals: Array<Float32Array | undefined>;
    private readonly shapedPosition: Float32Array;
    private readonly shapedNormal: Float32Array;
    private readonly blend = new Float32Array(16);

    constructor(mesh: THREE.Mesh) {
        const geometry = mesh.geometry;
        const count = geometry.attributes.position.count;
        this.mesh = mesh;
        this.count = count;
        this.restPosition = readChannel(geometry.attributes.position, count, 3, [0, 0, 0]);
        this.restNormal = readChannel(geometry.attributes.normal, count, 3, [0, 0, 1]);
        const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh === true;
        this.joints = skinned ? readChannel(geometry.attributes.skinIndex, count, 4, [0, 0, 0, 0]) : null;
        this.weights = skinned ? readChannel(geometry.attributes.skinWeight, count, 4, [1, 0, 0, 0]) : null;
        this.shapePositions = (geometry.morphAttributes.position ?? []).map(attribute => readChannel(attribute, count, 3, [0, 0, 0]));
        this.shapeNormals = (geometry.morphAttributes.normal ?? []).map(attribute => readChannel(attribute, count, 3, [0, 0, 0]));
        this.shapedPosition = new Float32Array(count * 3);
        this.shapedNormal = new Float32Array(count * 3);
        this.position = new Float32Array(count * 3);
        this.normal = new Float32Array(count * 3);
        if (!this.moves) {
            this.position.set(this.restPosition);
            this.normal.set(this.restNormal);
        }
    }

    /** Whether the mesh follows a skeleton, or hangs from its node. */
    get skinned(): boolean {
        return this.joints !== null;
    }

    /** Whether a pose changes the vertices at all: the mesh follows a skeleton or has blend shapes. */
    get moves(): boolean {
        return this.joints !== null || this.shapePositions.length > 0;
    }

    /**
     * Poses the vertices: the blend shapes by their weights, then each vertex by the joints it
     * follows. The world matrices of the scene must be current.
     */
    update(): void {
        if (!this.moves) return;
        const { count, mesh, shapedPosition: p, shapedNormal: n, position: outPosition, normal: outNormal } = this;
        p.set(this.restPosition);
        n.set(this.restNormal);
        const influences = mesh.morphTargetInfluences ?? [];
        for (let shape = 0; shape < this.shapePositions.length; shape++) {
            const weight = influences[shape] ?? 0;
            if (!weight) continue;
            const positions = this.shapePositions[shape], normals = this.shapeNormals[shape];
            for (let i = 0; i < count * 3; i++) {
                p[i] += positions[i] * weight;
                if (normals) n[i] += normals[i] * weight;
            }
        }
        const { joints, weights } = this;
        if (joints && weights) {
            const skeleton = (mesh as THREE.SkinnedMesh).skeleton;
            skeleton.update();
            const bones = skeleton.boneMatrices as Float32Array;
            const m = this.blend;
            for (let i = 0; i < count; i++) {
                m.fill(0);
                for (let j = 0; j < 4; j++) {
                    const weight = weights[i * 4 + j];
                    if (!weight) continue;
                    const bone = joints[i * 4 + j] * 16;
                    for (let e = 0; e < 16; e++) m[e] += bones[bone + e] * weight;
                }
                const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
                outPosition[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
                outPosition[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
                outPosition[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
                const a = n[i * 3], b = n[i * 3 + 1], c = n[i * 3 + 2];
                const nx = m[0] * a + m[4] * b + m[8] * c, ny = m[1] * a + m[5] * b + m[9] * c, nz = m[2] * a + m[6] * b + m[10] * c;
                const length = Math.hypot(nx, ny, nz) || 1;
                outNormal[i * 3] = nx / length;
                outNormal[i * 3 + 1] = ny / length;
                outNormal[i * 3 + 2] = nz / length;
            }
            return;
        }
        outPosition.set(p);
        outNormal.set(n);
    }
}
