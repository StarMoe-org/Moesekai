/**
 * Blend shapes and skinning on the CPU.
 *
 * Unity deforms a mesh outside its shaders, and the game's vertex programs read the result as
 * `in_POSITION0` and `in_NORMAL0`. The blend shapes are always applied here; the skinning is done
 * here too (`MvCpuSkin.update`) or, from what `MvCpuSkin.shape` leaves, on the GPU (`gl/skin.ts`),
 * with the same result.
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

/** A blend shape as the vertices it moves: their numbers, and three numbers for each of them. */
interface Shape {
    vertices: Uint32Array;
    positions: Float32Array;
    normals: Float32Array | null;
}

/** The vertices a blend shape moves or turns; most shapes touch a small part of their mesh. */
function sparse(positions: Float32Array, normals: Float32Array | undefined, count: number): Shape {
    const moved: number[] = [];
    for (let i = 0; i < count; i++) {
        const at = i * 3;
        if (positions[at] || positions[at + 1] || positions[at + 2] || (normals && (normals[at] || normals[at + 1] || normals[at + 2]))) moved.push(i);
    }
    const shape: Shape = { vertices: Uint32Array.from(moved), positions: new Float32Array(moved.length * 3), normals: normals ? new Float32Array(moved.length * 3) : null };
    moved.forEach((vertex, i) => {
        for (let c = 0; c < 3; c++) {
            shape.positions[i * 3 + c] = positions[vertex * 3 + c];
            if (shape.normals && normals) shape.normals[i * 3 + c] = normals[vertex * 3 + c];
        }
    });
    return shape;
}

type Channel = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Whether two channels hold the same numbers: they are one channel, or two that a file wrote out alike. */
function sameChannel(a: Channel | undefined, b: Channel | undefined): boolean {
    if (a === b) return true;
    if (!a || !b || a.count !== b.count || a.itemSize !== b.itemSize || a.normalized !== b.normalized) return false;
    if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || (b as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
    const x = a.array, y = b.array;
    if (x.constructor !== y.constructor || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
}

/** Whether two skeletons move their meshes alike: the same joints in the same order, bound the same way. Each primitive may have one of its own. */
function sameSkeleton(a: THREE.Skeleton | null, b: THREE.Skeleton | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.bones.length !== b.bones.length) return false;
    return a.bones.every((bone, i) => bone === b.bones[i]) && a.boneInverses.every((inverse, i) => inverse.equals(b.boneInverses[i]));
}

/**
 * Whether two primitives have the same vertices and are deformed alike, so that one pose serves
 * both: the primitives of a mesh with several materials, which differ in their triangles alone.
 * Their blend shape weights must be kept the same, as those of one mesh are.
 */
export function sharesVertices(a: THREE.Mesh, b: THREE.Mesh): boolean {
    const g = a.geometry, h = b.geometry;
    const same = (x: readonly Channel[] | undefined, y: readonly Channel[] | undefined): boolean =>
        (x?.length ?? 0) === (y?.length ?? 0) && (x ?? []).every((entry, i) => sameChannel(entry, y?.[i]));
    const skeleton = (mesh: THREE.Mesh): THREE.Skeleton | null => ((mesh as THREE.SkinnedMesh).isSkinnedMesh === true ? (mesh as THREE.SkinnedMesh).skeleton : null);
    return sameSkeleton(skeleton(a), skeleton(b))
        && sameChannel(g.attributes.position, h.attributes.position) && sameChannel(g.attributes.normal, h.attributes.normal)
        && sameChannel(g.attributes.skinIndex, h.attributes.skinIndex) && sameChannel(g.attributes.skinWeight, h.attributes.skinWeight)
        && same(g.morphAttributes.position, h.morphAttributes.position) && same(g.morphAttributes.normal, h.morphAttributes.normal);
}

/**
 * The vertices of one mesh as its file has them, and as its pose puts them. Primitives that
 * share their vertices (`sharesVertices`) share one of these.
 */
export class MvCpuSkin {
    /** The number of vertices. */
    readonly count: number;
    /** Four joints a vertex and their weights; null for a mesh that hangs from one node. */
    readonly joints: Float32Array | null;
    readonly weights: Float32Array | null;
    /** The vertices with the blend shapes applied and before the skeleton moves them, as `shape` left them. */
    readonly shapedPosition: Float32Array;
    readonly shapedNormal: Float32Array;
    /** The mesh the vertices are read from, and whose blend shape weights and skeleton pose them. */
    readonly mesh: THREE.Mesh;
    private readonly restPosition: Float32Array;
    private readonly restNormal: Float32Array;
    private readonly shapes: Shape[];
    /** The weights `shape` last applied; NaN before the first time. */
    private readonly applied: Float64Array;
    private readonly blend = new Float32Array(16);
    /** What `update` writes; made when first asked for, since a mesh posed on the GPU never is. */
    private posedPosition: Float32Array | null = null;
    private posedNormal: Float32Array | null = null;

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
        const shapeNormals = geometry.morphAttributes.normal ?? [];
        this.shapes = (geometry.morphAttributes.position ?? []).map((attribute, shape) => sparse(
            readChannel(attribute, count, 3, [0, 0, 0]), shapeNormals[shape] && readChannel(shapeNormals[shape], count, 3, [0, 0, 0]), count,
        ));
        this.applied = new Float64Array(this.shapes.length).fill(NaN);
        // Without blend shapes the vertices before the skeleton are those of the file.
        this.shapedPosition = this.shapes.length > 0 ? new Float32Array(this.restPosition) : this.restPosition;
        this.shapedNormal = this.shapes.length > 0 ? new Float32Array(this.restNormal) : this.restNormal;
    }

    /** Where `update` puts the vertices: three numbers a vertex, in the space the module comment gives. Those of the file before the first `update`. */
    get position(): Float32Array {
        return this.posedPosition ??= new Float32Array(this.restPosition);
    }

    /** The way the surface faces at each vertex after `update`: three numbers a vertex. */
    get normal(): Float32Array {
        return this.posedNormal ??= new Float32Array(this.restNormal);
    }

    /** Whether the mesh follows a skeleton, or hangs from its node. */
    get skinned(): boolean {
        return this.joints !== null;
    }

    /** Whether a pose changes the vertices at all: the mesh follows a skeleton or has blend shapes. */
    get moves(): boolean {
        return this.joints !== null || this.shapes.length > 0;
    }

    /** Whether the mesh has blend shapes. */
    get shaped(): boolean {
        return this.shapes.length > 0;
    }

    /** The skeleton the mesh follows; null for a mesh that hangs from one node. */
    get skeleton(): THREE.Skeleton | null {
        return this.joints ? (this.mesh as THREE.SkinnedMesh).skeleton : null;
    }

    /**
     * Applies the blend shapes by their weights, into `shapedPosition` and `shapedNormal`. Answers
     * whether these changed: the weights are other than the last time, or it is the first time.
     */
    shape(): boolean {
        const { shapes, applied, shapedPosition: p, shapedNormal: n } = this;
        if (shapes.length === 0) return false;
        const influences = this.mesh.morphTargetInfluences ?? [];
        let same = true;
        for (let shape = 0; shape < shapes.length; shape++) {
            const weight = influences[shape] ?? 0;
            if (applied[shape] !== weight) same = false;
            applied[shape] = weight;
        }
        if (same) return false;
        p.set(this.restPosition);
        n.set(this.restNormal);
        for (let shape = 0; shape < shapes.length; shape++) {
            const weight = applied[shape];
            if (!weight) continue;
            const { vertices, positions, normals } = shapes[shape];
            for (let i = 0; i < vertices.length; i++) {
                const to = vertices[i] * 3, from = i * 3;
                p[to] += positions[from] * weight;
                p[to + 1] += positions[from + 1] * weight;
                p[to + 2] += positions[from + 2] * weight;
                if (normals) {
                    n[to] += normals[from] * weight;
                    n[to + 1] += normals[from + 1] * weight;
                    n[to + 2] += normals[from + 2] * weight;
                }
            }
        }
        return true;
    }

    /**
     * Poses the vertices: the blend shapes by their weights, then each vertex by the joints it
     * follows. The world matrices of the scene must be current. Answers whether `position` and
     * `normal` may have changed.
     */
    update(): boolean {
        if (!this.moves) return false;
        const shaped = this.shape();
        const { count, mesh, shapedPosition: p, shapedNormal: n, position: outPosition, normal: outNormal } = this;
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
            return true;
        }
        if (!shaped) return false;
        outPosition.set(p);
        outNormal.set(n);
        return true;
    }
}
