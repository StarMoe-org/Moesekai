/**
 * Skinning on the GPU.
 *
 * A vertex program blends the matrices of the joints each vertex follows and writes where the
 * pose puts the vertex and the way its surface faces; transform feedback keeps what it writes in
 * buffers the game's programs then read as `in_POSITION0` and `in_NORMAL0`. Nothing is drawn.
 *
 * All the meshes of a context that follow a skeleton lie one after another in one set of
 * buffers, those of a character together, and the matrices of all their skeletons in one
 * texture. A frame then needs one run of the program for each stretch of characters that are
 * shown, however many meshes they have: a run costs far more than the vertices in it on some
 * devices. A character that is not shown costs nothing.
 *
 * The program reads the vertices as the blend shapes left them (`MvCpuSkin.shape`). Its result
 * is that of `MvCpuSkin.update` up to rounding.
 */
import type * as THREE from "three";
import type { MvCpuSkin } from "../skinCpu.ts";
import type { MvMeshBuffers } from "./mesh.ts";

/** The joints of one row of the texture; a joint takes four texels, the columns of its matrix. */
const JOINTS_A_ROW = 256;

const VERTEX = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 a_position;
in vec3 a_normal;
in vec4 a_joints;
in vec4 a_weights;
uniform sampler2D u_joints;
out vec3 v_position;
out vec3 v_normal;

mat4 joint(float number) {
    int at = int(number + 0.5);
    ivec2 texel = ivec2((at % ${JOINTS_A_ROW}) * 4, at / ${JOINTS_A_ROW});
    return mat4(texelFetch(u_joints, texel, 0), texelFetch(u_joints, texel + ivec2(1, 0), 0),
        texelFetch(u_joints, texel + ivec2(2, 0), 0), texelFetch(u_joints, texel + ivec2(3, 0), 0));
}

void main() {
    mat4 blend = mat4(0.0);
    if (a_weights.x != 0.0) blend += joint(a_joints.x) * a_weights.x;
    if (a_weights.y != 0.0) blend += joint(a_joints.y) * a_weights.y;
    if (a_weights.z != 0.0) blend += joint(a_joints.z) * a_weights.z;
    if (a_weights.w != 0.0) blend += joint(a_joints.w) * a_weights.w;
    v_position = (blend * vec4(a_position, 1.0)).xyz;
    vec3 normal = mat3(blend) * a_normal;
    float size = length(normal);
    v_normal = size > 0.0 ? normal / size : normal;
    gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

const FRAGMENT = `#version 300 es
precision mediump float;
out vec4 color;
void main() {
    color = vec4(0.0);
}
`;

/** The inputs of the program, at fixed places. */
const POSITION = 0, NORMAL = 1, JOINTS = 2, WEIGHTS = 3;
const JOINT_TEXTURE_UNIT = 0;
/** The bytes of three floats: one vertex of a channel. */
const VERTEX_BYTES = 12;

/** One mesh that follows a skeleton, among the others. */
export interface MvGpuSkin {
    readonly skin: MvCpuSkin;
    /** The number of the mesh's first vertex in the buffers; it changes when meshes come and go. */
    readonly first: number;
}

interface Mesh extends MvGpuSkin {
    first: number;
    skeleton: THREE.Skeleton;
    /** The primitives that read the posed vertices: one for each material of the mesh. */
    buffers: MvMeshBuffers[];
    /** What the mesh belongs to: the meshes of one owner are posed together. */
    owner: object;
}

/** The meshes of one owner as they lie in the buffers, and its skeletons in the texture. */
interface Group {
    owner: object;
    meshes: Mesh[];
    first: number;
    count: number;
    skeletons: Array<{ skeleton: THREE.Skeleton; first: number }>;
}

/** The skinning of one context. */
export class MvGpuSkinning {
    /** Whether meshes added from now on are posed here; off, or without the program, they are posed on the CPU. */
    enabled = true;
    /** How many times the program ran for the last frame that had something to pose. */
    runs = 0;
    private readonly gl: WebGL2RenderingContext;
    private readonly program: WebGLProgram | null;
    private readonly jointsUniform: WebGLUniformLocation | null = null;
    private readonly meshes: Mesh[] = [];
    private groups: Group[] = [];
    private readonly posed = new Set<object>();
    /** Whether meshes came or went since the buffers were laid out. */
    private changed = false;
    private array: WebGLVertexArrayObject | null = null;
    private feedback: WebGLTransformFeedback | null = null;
    private buffers: WebGLBuffer[] = [];
    private shapedPosition: WebGLBuffer | null = null;
    private shapedNormal: WebGLBuffer | null = null;
    private posedPosition: WebGLBuffer | null = null;
    private posedNormal: WebGLBuffer | null = null;
    private texture: WebGLTexture | null = null;
    private matrices = new Float32Array(0);
    private rows = 0;

    /** `problem` is told why the program could not be built, if it could not. */
    constructor(gl: WebGL2RenderingContext, problem: (detail: string) => void = () => {}) {
        this.gl = gl;
        this.program = build(gl, problem);
        if (this.program) this.jointsUniform = gl.getUniformLocation(this.program, "u_joints");
    }

    /** How much is posed here: the meshes, their vertices, and the joints of their skeletons. */
    get size(): { meshes: number; vertices: number; joints: number } {
        const skeletons = new Set(this.meshes.map(mesh => mesh.skeleton));
        return {
            meshes: this.meshes.length,
            vertices: this.meshes.reduce((sum, mesh) => sum + mesh.skin.count, 0),
            joints: [...skeletons].reduce((sum, skeleton) => sum + skeleton.bones.length, 0),
        };
    }

    /** Whether a mesh added now would be posed on the GPU. */
    get active(): boolean {
        return this.enabled && this.program !== null;
    }

    /**
     * Takes a mesh that follows a skeleton; `buffers` will read its posed vertices from here.
     * The primitives of a mesh that share their vertices are added with the same `skin`, and are
     * posed once. The meshes of one `owner` are posed together, when `pose` names the owner.
     * Null when the mesh cannot be posed here.
     */
    add(skin: MvCpuSkin, buffers: MvMeshBuffers, owner: object): MvGpuSkin | null {
        const skeleton = skin.skeleton;
        if (!this.active || !skeleton) return null;
        let mesh = this.meshes.find(known => known.skin === skin);
        if (mesh) mesh.buffers.push(buffers);
        else this.meshes.push(mesh = { skin, skeleton, buffers: [buffers], owner, first: 0 });
        this.changed = true;
        return mesh;
    }

    /** Lets go of the meshes of `owner`. */
    remove(owner: object): void {
        const kept = this.meshes.filter(mesh => mesh.owner !== owner);
        if (kept.length === this.meshes.length) return;
        this.meshes.length = 0;
        this.meshes.push(...kept);
        this.posed.delete(owner);
        this.changed = true;
    }

    /** Asks for the meshes of `owner` to be posed with the next `flush`. */
    pose(owner: object): void {
        this.posed.add(owner);
    }

    /** Lays the meshes out one after another, those of an owner together, and makes the buffers anew. */
    private layout(): void {
        const gl = this.gl;
        this.release();
        this.changed = false;
        const groups = new Map<object, Group>();
        for (const mesh of this.meshes) {
            let group = groups.get(mesh.owner);
            if (!group) groups.set(mesh.owner, group = { owner: mesh.owner, meshes: [], first: 0, count: 0, skeletons: [] });
            group.meshes.push(mesh);
        }
        this.groups = [...groups.values()];
        let vertices = 0, joints = 0;
        const firstJoint = new Map<THREE.Skeleton, number>();
        for (const group of this.groups) {
            group.first = vertices;
            for (const mesh of group.meshes) {
                mesh.first = vertices;
                vertices += mesh.skin.count;
                if (!firstJoint.has(mesh.skeleton)) {
                    firstJoint.set(mesh.skeleton, joints);
                    group.skeletons.push({ skeleton: mesh.skeleton, first: joints });
                    joints += mesh.skeleton.bones.length;
                }
            }
            group.count = vertices - group.first;
        }
        if (vertices === 0) return;

        const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
        // The numbers of the joints are small whole numbers: two bytes each where that is enough, read as floats.
        const jointOf = joints <= 0x10000 ? new Uint16Array(vertices * 4) : new Float32Array(vertices * 4);
        const weights = new Float32Array(vertices * 4);
        for (const mesh of this.meshes) {
            const { skin, first } = mesh;
            position.set(skin.shapedPosition, first * 3);
            normal.set(skin.shapedNormal, first * 3);
            weights.set(skin.weights as Float32Array, first * 4);
            // The joints are numbered through all the skeletons, as their matrices lie in the texture.
            const own = skin.joints as Float32Array, base = firstJoint.get(mesh.skeleton) as number;
            for (let i = 0; i < own.length; i++) jointOf[first * 4 + i] = base + own[i];
        }
        const buffer = (data: ArrayBufferView | number, usage: number): WebGLBuffer => {
            const made = gl.createBuffer() as WebGLBuffer;
            gl.bindBuffer(gl.ARRAY_BUFFER, made);
            if (typeof data === "number") gl.bufferData(gl.ARRAY_BUFFER, data, usage);
            else gl.bufferData(gl.ARRAY_BUFFER, data, usage);
            this.buffers.push(made);
            return made;
        };
        this.array = gl.createVertexArray() as WebGLVertexArrayObject;
        gl.bindVertexArray(this.array);
        const input = (place: number, made: WebGLBuffer, size: number, type: number): void => {
            gl.bindBuffer(gl.ARRAY_BUFFER, made);
            gl.enableVertexAttribArray(place);
            gl.vertexAttribPointer(place, size, type, false, 0, 0);
        };
        input(POSITION, this.shapedPosition = buffer(position, gl.DYNAMIC_DRAW), 3, gl.FLOAT);
        input(NORMAL, this.shapedNormal = buffer(normal, gl.DYNAMIC_DRAW), 3, gl.FLOAT);
        input(JOINTS, buffer(jointOf, gl.STATIC_DRAW), 4, jointOf instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.FLOAT);
        input(WEIGHTS, buffer(weights, gl.STATIC_DRAW), 4, gl.FLOAT);
        gl.bindVertexArray(null);
        // Until its first frame a mesh is seen as its file has it.
        this.posedPosition = buffer(position, gl.DYNAMIC_COPY);
        this.posedNormal = buffer(normal, gl.DYNAMIC_COPY);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        this.feedback = gl.createTransformFeedback() as WebGLTransformFeedback;
        for (const mesh of this.meshes) {
            for (const buffers of mesh.buffers) {
                buffers.read("in_POSITION0", this.posedPosition, mesh.first * VERTEX_BYTES);
                buffers.read("in_NORMAL0", this.posedNormal, mesh.first * VERTEX_BYTES);
            }
        }

        this.rows = Math.max(1, Math.ceil(joints / JOINTS_A_ROW));
        this.matrices = new Float32Array(this.rows * JOINTS_A_ROW * 16);
        this.texture = gl.createTexture() as WebGLTexture;
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, JOINTS_A_ROW * 4, this.rows);
        // A texture of floats is read texel by texel.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
    }

    /**
     * Poses the meshes of the owners `pose` named since the last time. The world matrices of the
     * scene must be current. Leaves the context as a draw expects it: no program in use, no
     * vertex array, no transform feedback, nothing held back from the rasterizer.
     */
    flush(): void {
        const gl = this.gl;
        if (this.changed) this.layout();
        if (this.posed.size === 0) return;
        const posed = this.posed;
        if (!this.program || !this.array || !this.feedback || !this.texture) {
            posed.clear();
            return;
        }
        // What the blend shapes changed, and the matrices of the skeletons.
        for (const group of this.groups) {
            if (!posed.has(group.owner)) continue;
            for (const mesh of group.meshes) {
                if (!mesh.skin.shape()) continue;
                gl.bindBuffer(gl.ARRAY_BUFFER, this.shapedPosition);
                gl.bufferSubData(gl.ARRAY_BUFFER, mesh.first * VERTEX_BYTES, mesh.skin.shapedPosition);
                gl.bindBuffer(gl.ARRAY_BUFFER, this.shapedNormal);
                gl.bufferSubData(gl.ARRAY_BUFFER, mesh.first * VERTEX_BYTES, mesh.skin.shapedNormal);
            }
            for (const { skeleton, first } of group.skeletons) {
                skeleton.update();
                this.matrices.set(skeleton.boneMatrices as Float32Array, first * 16);
            }
        }
        // A buffer that is written to must be bound nowhere else.
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.useProgram(this.program);
        gl.uniform1i(this.jointsUniform, JOINT_TEXTURE_UNIT);
        gl.activeTexture(gl.TEXTURE0 + JOINT_TEXTURE_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.texture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, JOINTS_A_ROW * 4, this.rows, gl.RGBA, gl.FLOAT, this.matrices, 0);
        gl.bindVertexArray(this.array);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
        gl.enable(gl.RASTERIZER_DISCARD);
        // One run for each stretch of owners that lie next to each other.
        this.runs = 0;
        for (let at = 0; at < this.groups.length; at++) {
            if (!posed.has(this.groups[at].owner)) continue;
            const first = this.groups[at].first;
            let count = 0;
            for (; at < this.groups.length && posed.has(this.groups[at].owner); at++) count += this.groups[at].count;
            if (count === 0) continue;
            gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.posedPosition, first * VERTEX_BYTES, count * VERTEX_BYTES);
            gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER, 1, this.posedNormal, first * VERTEX_BYTES, count * VERTEX_BYTES);
            gl.beginTransformFeedback(gl.POINTS);
            gl.drawArrays(gl.POINTS, first, count);
            gl.endTransformFeedback();
            this.runs++;
        }
        gl.disable(gl.RASTERIZER_DISCARD);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, null);
        gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
        gl.bindVertexArray(null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.useProgram(null);
        posed.clear();
    }

    /** Releases the buffers and the texture; the meshes stay. */
    private release(): void {
        const gl = this.gl;
        for (const made of this.buffers) gl.deleteBuffer(made);
        this.buffers = [];
        if (this.array) gl.deleteVertexArray(this.array);
        if (this.feedback) gl.deleteTransformFeedback(this.feedback);
        if (this.texture) gl.deleteTexture(this.texture);
        this.array = this.feedback = this.texture = null;
        this.shapedPosition = this.shapedNormal = this.posedPosition = this.posedNormal = null;
        this.groups = [];
    }

    /** Releases everything made on the context. */
    dispose(): void {
        this.release();
        this.meshes.length = 0;
        this.posed.clear();
        if (this.program) this.gl.deleteProgram(this.program);
    }
}

/** Builds the program; null, with the reason told, when the context will not have it. */
function build(gl: WebGL2RenderingContext, problem: (detail: string) => void): WebGLProgram | null {
    const shader = (type: number, source: string): WebGLShader => {
        const made = gl.createShader(type) as WebGLShader;
        gl.shaderSource(made, source);
        gl.compileShader(made);
        return made;
    };
    const vertex = shader(gl.VERTEX_SHADER, VERTEX), fragment = shader(gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram() as WebGLProgram;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, POSITION, "a_position");
    gl.bindAttribLocation(program, NORMAL, "a_normal");
    gl.bindAttribLocation(program, JOINTS, "a_joints");
    gl.bindAttribLocation(program, WEIGHTS, "a_weights");
    gl.transformFeedbackVaryings(program, ["v_position", "v_normal"], gl.SEPARATE_ATTRIBS);
    gl.linkProgram(program);
    const linked = gl.getProgramParameter(program, gl.LINK_STATUS) as boolean;
    const log = linked ? "" : `${gl.getProgramInfoLog(program) ?? ""} ${gl.getShaderInfoLog(vertex) ?? ""} ${gl.getShaderInfoLog(fragment) ?? ""}`.trim();
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (linked) return program;
    gl.deleteProgram(program);
    // A lost context links nothing and says nothing; that is not a fault of the program.
    if (!gl.isContextLost()) problem(`skinning program: ${log || "did not link"}`);
    return null;
}
