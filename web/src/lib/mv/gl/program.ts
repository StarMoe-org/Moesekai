/**
 * A program of a game shader in WebGL2.
 *
 * The text is the game's own: the GLSL ES 3.00 Unity wrote from the shader's HLSL. One line of it
 * changes, the switch for explicit uniform locations, which WebGL2 does not have. What the program
 * declares is read back once it is linked: its uniforms, loose or in the blocks `UnityPerDraw` and
 * `UnityPerMaterial` (std140), its vertex inputs by name (`in_POSITION0`, `in_NORMAL0`, ...) and
 * the colour outputs its fragment stage writes. Matrices are arrays of four vectors in this text
 * (`hlslcc_mtx4x4...`), so no uniform is of a matrix type.
 *
 * A program keeps the values of its uniforms, and the buffers of its blocks keep what they were
 * filled with. `apply` works out the values for every draw, but hands the context only those
 * that are other than the last time: of the draws of a frame, most repeat most of them.
 */
import type { MvStats } from "../stats.ts";
import type { MvBindings } from "./bindings.ts";

/** A value of a uniform: a number, or the numbers of a vector or of an array of them, in order. */
export type MvValue = number | ArrayLike<number>;

/** Where the uniforms of a program get their values for one draw. */
export interface MvUniformSource {
    /** The value of the uniform `name`; undefined when nothing sets it. */
    value(name: string): MvValue | undefined;
    /** The texture the sampler `name` reads, for a sampler of `target`; null when there is none of that target. */
    texture(name: string, target: number): WebGLTexture | null;
}

/** A program that does not compile or link on this device. */
export class MvProgramError extends Error {
    readonly stage: "vertex" | "fragment" | "link";

    constructor(stage: "vertex" | "fragment" | "link", label: string, log: string) {
        super(`mv_program:${stage}:${label}:${log.slice(0, 600)}`);
        this.stage = stage;
    }
}

const LOCATION_SWITCH = "#define UNITY_SUPPORTS_UNIFORM_LOCATION 1";

/** Members HLSLcc adds to keep the layout of a block; nothing sets them. */
const PADDING = "Xhlslcc_Unused";

type Kind = "float" | "int" | "uint" | "sampler";

interface Uniform {
    name: string;
    kind: Kind;
    /** Numbers per element. */
    components: number;
    /** 1, or the length of an array. */
    size: number;
    /** For a member of a block: where its first number is and how far apart its elements are, in 32-bit words. */
    offset: number;
    stride: number;
    /** For a loose uniform: where it is set and the numbers it is set from. */
    location: WebGLUniformLocation | null;
    values: Float32Array | Int32Array | Uint32Array | null;
    /** The same numbers as the words they are stored in, the words the program was last given, and whether it was given any. */
    words: Uint32Array | null;
    given: Uint32Array | null;
    set: boolean;
    /** For a sampler: its texture unit and the target of the textures it reads. */
    unit: number;
    target: number;
}

interface Block {
    index: number;
    data: ArrayBuffer;
    floats: Float32Array;
    ints: Int32Array;
    uints: Uint32Array;
    buffer: WebGLBuffer;
    /** The words the buffer was last filled with, and whether it was filled at all. */
    given: Uint32Array;
    filled: boolean;
    members: Uniform[];
}

/** How the values of a uniform of GL type `type` are written; null for a type this file does not write. */
function typeOf(gl: WebGL2RenderingContext, type: number): { kind: Kind; components: number; target: number } | null {
    switch (type) {
        case gl.FLOAT: return { kind: "float", components: 1, target: 0 };
        case gl.FLOAT_VEC2: return { kind: "float", components: 2, target: 0 };
        case gl.FLOAT_VEC3: return { kind: "float", components: 3, target: 0 };
        case gl.FLOAT_VEC4: return { kind: "float", components: 4, target: 0 };
        case gl.INT: case gl.BOOL: return { kind: "int", components: 1, target: 0 };
        case gl.INT_VEC2: case gl.BOOL_VEC2: return { kind: "int", components: 2, target: 0 };
        case gl.INT_VEC3: case gl.BOOL_VEC3: return { kind: "int", components: 3, target: 0 };
        case gl.INT_VEC4: case gl.BOOL_VEC4: return { kind: "int", components: 4, target: 0 };
        case gl.UNSIGNED_INT: return { kind: "uint", components: 1, target: 0 };
        case gl.UNSIGNED_INT_VEC2: return { kind: "uint", components: 2, target: 0 };
        case gl.UNSIGNED_INT_VEC3: return { kind: "uint", components: 3, target: 0 };
        case gl.UNSIGNED_INT_VEC4: return { kind: "uint", components: 4, target: 0 };
        case gl.SAMPLER_2D: case gl.SAMPLER_2D_SHADOW: return { kind: "sampler", components: 1, target: gl.TEXTURE_2D };
        case gl.SAMPLER_3D: return { kind: "sampler", components: 1, target: gl.TEXTURE_3D };
        case gl.SAMPLER_CUBE: case gl.SAMPLER_CUBE_SHADOW: return { kind: "sampler", components: 1, target: gl.TEXTURE_CUBE_MAP };
        case gl.SAMPLER_2D_ARRAY: case gl.SAMPLER_2D_ARRAY_SHADOW: return { kind: "sampler", components: 1, target: gl.TEXTURE_2D_ARRAY };
        default: return null;
    }
}

/**
 * Writes `value` as the numbers of `uniform` into `target`, its first number at `at` and its
 * elements `stride` apart. Numbers the value does not have are 0, as is a value nothing set.
 */
function write(target: Float32Array | Int32Array | Uint32Array, at: number, stride: number, uniform: Uniform, value: MvValue | undefined): void {
    const { components, size } = uniform;
    if (value === undefined || typeof value === "number") {
        for (let element = 0; element < size; element++) {
            for (let c = 0; c < components; c++) target[at + element * stride + c] = 0;
        }
        if (value !== undefined) target[at] = value;
        return;
    }
    for (let element = 0; element < size; element++) {
        for (let c = 0; c < components; c++) {
            const i = element * components + c;
            target[at + element * stride + c] = i < value.length ? value[i] : 0;
        }
    }
}

/** Whether two runs of words of one length differ. Words and not numbers: 0 and -0 differ, and a NaN is itself. */
function differ(a: Uint32Array, b: Uint32Array): boolean {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
    return false;
}

/** The value `source` has for a uniform; one nothing sets is noted, the padding of a block aside. */
function valueOf(source: MvUniformSource, stats: MvStats, uniform: Uniform): MvValue | undefined {
    const value = source.value(uniform.name);
    if (value === undefined && !uniform.name.startsWith(PADDING)) stats.note("uniform", uniform.name);
    return value;
}

/** One linked program and what it declares. */
export class MvProgram {
    /** The location of each vertex input the program reads, by its name in the text. */
    readonly attributes: ReadonlyMap<string, number>;
    /** The colour outputs the fragment stage writes. */
    readonly outputs: readonly number[];
    private readonly gl: WebGL2RenderingContext;
    private readonly program: WebGLProgram;
    private readonly blocks: Block[];
    private readonly loose: Uniform[];

    private constructor(gl: WebGL2RenderingContext, program: WebGLProgram, attributes: Map<string, number>, outputs: number[], blocks: Block[], loose: Uniform[]) {
        this.gl = gl;
        this.program = program;
        this.attributes = attributes;
        this.outputs = outputs;
        this.blocks = blocks;
        this.loose = loose;
    }

    /**
     * Compiles and links the two stages of a program. `label` names it in an error. A uniform of
     * a type this file does not write is noted in `stats` and left at its initial value.
     */
    static build(gl: WebGL2RenderingContext, label: string, vertex: string, fragment: string, stats: MvStats): MvProgram {
        return MvProgram.start(gl, label, vertex, fragment).finish(stats);
    }

    /**
     * Hands the two stages of a program to the context to compile and link, and asks nothing of
     * them yet: a context that compiles on threads of its own (`KHR_parallel_shader_compile`)
     * then does so while the page goes on, and `MvPendingProgram.done` says when it has.
     */
    static start(gl: WebGL2RenderingContext, label: string, vertex: string, fragment: string): MvPendingProgram {
        return new MvPendingProgram(gl, label, vertex, fragment);
    }

    /** What `MvPendingProgram.finish` reads of a program that linked. */
    static linked(gl: WebGL2RenderingContext, label: string, program: WebGLProgram, fragment: string, stats: MvStats): MvProgram {
        const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
        const indices = Array.from({ length: count }, (_, i) => i);
        const blockOf = gl.getActiveUniforms(program, indices, gl.UNIFORM_BLOCK_INDEX) as number[];
        const offsets = gl.getActiveUniforms(program, indices, gl.UNIFORM_OFFSET) as number[];
        const strides = gl.getActiveUniforms(program, indices, gl.UNIFORM_ARRAY_STRIDE) as number[];
        const blocks: Block[] = [];
        for (let index = 0; index < (gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS) as number); index++) {
            const data = new ArrayBuffer(gl.getActiveUniformBlockParameter(program, index, gl.UNIFORM_BLOCK_DATA_SIZE) as number);
            const buffer = gl.createBuffer();
            if (!buffer) throw new MvProgramError("link", label, "context lost");
            // Each block of a program is bound where its index says.
            gl.uniformBlockBinding(program, index, index);
            const uints = new Uint32Array(data);
            blocks.push({ index, data, floats: new Float32Array(data), ints: new Int32Array(data), uints, buffer, given: new Uint32Array(uints.length), filled: false, members: [] });
        }
        const loose: Uniform[] = [];
        let units = 0;
        gl.useProgram(program);
        for (const i of indices) {
            const info = gl.getActiveUniform(program, i);
            if (!info) continue;
            const name = info.name.replace(/\[0\]$/, "");
            const type = typeOf(gl, info.type);
            if (!type || (type.kind === "sampler" && info.size > 1)) {
                stats.note("uniform type", `${name} 0x${info.type.toString(16)}`);
                continue;
            }
            const uniform: Uniform = { name, ...type, size: info.size, offset: offsets[i] >> 2, stride: strides[i] >> 2, location: null, values: null, words: null, given: null, set: false, unit: 0 };
            if (blockOf[i] >= 0) {
                blocks[blockOf[i]].members.push(uniform);
                continue;
            }
            uniform.location = gl.getUniformLocation(program, info.name);
            if (type.kind === "sampler") {
                // A sampler keeps the unit it is given here.
                uniform.unit = units++;
                gl.uniform1i(uniform.location, uniform.unit);
            } else {
                const length = type.components * info.size;
                uniform.values = type.kind === "float" ? new Float32Array(length) : type.kind === "int" ? new Int32Array(length) : new Uint32Array(length);
                uniform.words = new Uint32Array(uniform.values.buffer);
                uniform.given = new Uint32Array(length);
            }
            loose.push(uniform);
        }

        const attributes = new Map<string, number>();
        for (let i = 0; i < (gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number); i++) {
            const info = gl.getActiveAttrib(program, i);
            if (info) attributes.set(info.name, gl.getAttribLocation(program, info.name));
        }
        const outputs = [...fragment.matchAll(/layout\(location = (\d+)\) out /g)].map(match => Number(match[1]));
        return new MvProgram(gl, program, attributes, outputs.length > 0 ? outputs : [0], blocks, loose);
    }

    /** Makes this the program the next draws run. */
    use(bindings: MvBindings): void {
        bindings.use(this.program);
    }

    /**
     * Sets every uniform from `source` and binds the blocks and textures the next draw reads; the
     * program must be in use. A uniform nothing sets is 0 and is noted in `stats`.
     */
    apply(source: MvUniformSource, stats: MvStats, bindings: MvBindings): void {
        const gl = this.gl;
        for (const block of this.blocks) {
            for (const uniform of block.members) {
                const target = uniform.kind === "float" ? block.floats : uniform.kind === "int" ? block.ints : block.uints;
                write(target, uniform.offset, uniform.stride, uniform, valueOf(source, stats, uniform));
            }
            if (!block.filled || differ(block.uints, block.given)) {
                block.given.set(block.uints);
                block.filled = true;
                gl.bindBuffer(gl.UNIFORM_BUFFER, block.buffer);
                gl.bufferData(gl.UNIFORM_BUFFER, block.data, gl.DYNAMIC_DRAW);
            }
            bindings.block(block.index, block.buffer);
        }
        for (const uniform of this.loose) {
            if (uniform.kind === "sampler") {
                const texture = source.texture(uniform.name, uniform.target);
                if (!texture) stats.note("sampler", uniform.name);
                bindings.texture(uniform.unit, uniform.target, texture);
                continue;
            }
            const values = uniform.values as Float32Array | Int32Array | Uint32Array;
            write(values, 0, uniform.components, uniform, valueOf(source, stats, uniform));
            const words = uniform.words as Uint32Array, given = uniform.given as Uint32Array;
            if (uniform.set && !differ(words, given)) continue;
            given.set(words);
            uniform.set = true;
            if (uniform.kind === "float") {
                const floats = values as Float32Array;
                if (uniform.components === 1) gl.uniform1fv(uniform.location, floats);
                else if (uniform.components === 2) gl.uniform2fv(uniform.location, floats);
                else if (uniform.components === 3) gl.uniform3fv(uniform.location, floats);
                else gl.uniform4fv(uniform.location, floats);
            } else if (uniform.kind === "int") {
                const ints = values as Int32Array;
                if (uniform.components === 1) gl.uniform1iv(uniform.location, ints);
                else if (uniform.components === 2) gl.uniform2iv(uniform.location, ints);
                else if (uniform.components === 3) gl.uniform3iv(uniform.location, ints);
                else gl.uniform4iv(uniform.location, ints);
            } else {
                const uints = values as Uint32Array;
                if (uniform.components === 1) gl.uniform1uiv(uniform.location, uints);
                else if (uniform.components === 2) gl.uniform2uiv(uniform.location, uints);
                else if (uniform.components === 3) gl.uniform3uiv(uniform.location, uints);
                else gl.uniform4uiv(uniform.location, uints);
            }
        }
    }

    /** Releases the program and the buffers of its blocks. */
    dispose(): void {
        for (const block of this.blocks) this.gl.deleteBuffer(block.buffer);
        this.gl.deleteProgram(this.program);
    }
}

/** `KHR_parallel_shader_compile`'s `COMPLETION_STATUS_KHR`. */
const COMPLETION_STATUS = 0x91b1;

/** A program handed to the context to compile and link (`MvProgram.start`), not yet asked whether it did. */
export class MvPendingProgram {
    private readonly gl: WebGL2RenderingContext;
    private readonly label: string;
    private readonly fragment: string;
    private readonly program: WebGLProgram | null;
    private readonly shaders: Array<{ shader: WebGLShader; stage: "vertex" | "fragment" }>;

    constructor(gl: WebGL2RenderingContext, label: string, vertex: string, fragment: string) {
        this.gl = gl;
        this.label = label;
        this.fragment = fragment;
        this.shaders = [];
        for (const [type, stage, source] of [[gl.VERTEX_SHADER, "vertex", vertex], [gl.FRAGMENT_SHADER, "fragment", fragment]] as const) {
            const shader = gl.createShader(type);
            if (!shader) break;
            gl.shaderSource(shader, source.replace(LOCATION_SWITCH, LOCATION_SWITCH.replace(/1$/, "0")));
            gl.compileShader(shader);
            this.shaders.push({ shader, stage });
        }
        const program = this.shaders.length === 2 ? gl.createProgram() : null;
        if (program) {
            for (const { shader } of this.shaders) gl.attachShader(program, shader);
            gl.linkProgram(program);
        }
        this.program = program;
    }

    /**
     * Whether asking how the program came out no longer waits for the context: always where it
     * compiles on the page's own thread, and so `parallel` is null (the extension is not there).
     */
    done(parallel: object | null): boolean {
        return !parallel || !this.program || this.gl.getProgramParameter(this.program, COMPLETION_STATUS) !== false;
    }

    /** The program, linked; waits for the context where it has not finished. Throws `MvProgramError` where it does not compile or link. */
    finish(stats: MvStats): MvProgram {
        const { gl, label, program } = this;
        try {
            if (!program) throw new MvProgramError(this.shaders.length === 0 ? "vertex" : this.shaders.length === 1 ? "fragment" : "link", label, "context lost");
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
                // A stage that did not compile says why; the link's log says less.
                for (const { shader, stage } of this.shaders) {
                    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new MvProgramError(stage, label, gl.getShaderInfoLog(shader) ?? "");
                }
                throw new MvProgramError("link", label, gl.getProgramInfoLog(program) ?? "");
            }
        } catch (error) {
            if (program) gl.deleteProgram(program);
            throw error;
        } finally {
            for (const { shader } of this.shaders) gl.deleteShader(shader);
        }
        return MvProgram.linked(gl, label, program, this.fragment, stats);
    }

    /** Gives the program up unasked. */
    dispose(): void {
        for (const { shader } of this.shaders) this.gl.deleteShader(shader);
        if (this.program) this.gl.deleteProgram(this.program);
    }
}
