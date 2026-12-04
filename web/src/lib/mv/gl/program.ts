/**
 * A program of a game shader in WebGL2.
 *
 * The text is the game's own: the GLSL ES 3.00 Unity wrote from the shader's HLSL. One line of it
 * changes, the switch for explicit uniform locations, which WebGL2 does not have. What the program
 * declares is read back once it is linked: its uniforms, loose or in the blocks `UnityPerDraw` and
 * `UnityPerMaterial` (std140), its vertex inputs by name (`in_POSITION0`, `in_NORMAL0`, ...) and
 * the colour outputs its fragment stage writes. Matrices are arrays of four vectors in this text
 * (`hlslcc_mtx4x4...`), so no uniform is of a matrix type.
 */
import type { MvStats } from "../stats.ts";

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
        const compile = (type: number, stage: "vertex" | "fragment", source: string): WebGLShader => {
            const shader = gl.createShader(type);
            if (!shader) throw new MvProgramError(stage, label, "context lost");
            gl.shaderSource(shader, source.replace(LOCATION_SWITCH, LOCATION_SWITCH.replace(/1$/, "0")));
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                const log = gl.getShaderInfoLog(shader) ?? "";
                gl.deleteShader(shader);
                throw new MvProgramError(stage, label, log);
            }
            return shader;
        };
        const vertexShader = compile(gl.VERTEX_SHADER, "vertex", vertex);
        let fragmentShader: WebGLShader;
        try {
            fragmentShader = compile(gl.FRAGMENT_SHADER, "fragment", fragment);
        } catch (error) {
            gl.deleteShader(vertexShader);
            throw error;
        }
        const program = gl.createProgram();
        if (!program) throw new MvProgramError("link", label, "context lost");
        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program) ?? "";
            gl.deleteProgram(program);
            throw new MvProgramError("link", label, log);
        }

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
            blocks.push({ index, data, floats: new Float32Array(data), ints: new Int32Array(data), uints: new Uint32Array(data), buffer, members: [] });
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
            const uniform: Uniform = { name, ...type, size: info.size, offset: offsets[i] >> 2, stride: strides[i] >> 2, location: null, values: null, unit: 0 };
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
    use(): void {
        this.gl.useProgram(this.program);
    }

    /**
     * Sets every uniform from `source` and binds the blocks and textures the next draw reads; the
     * program must be in use. A uniform nothing sets is 0 and is noted in `stats`.
     */
    apply(source: MvUniformSource, stats: MvStats): void {
        const gl = this.gl;
        const valueOf = (uniform: Uniform): MvValue | undefined => {
            const value = source.value(uniform.name);
            if (value === undefined && !uniform.name.startsWith(PADDING)) stats.note("uniform", uniform.name);
            return value;
        };
        for (const block of this.blocks) {
            for (const uniform of block.members) {
                const target = uniform.kind === "float" ? block.floats : uniform.kind === "int" ? block.ints : block.uints;
                write(target, uniform.offset, uniform.stride, uniform, valueOf(uniform));
            }
            gl.bindBuffer(gl.UNIFORM_BUFFER, block.buffer);
            gl.bufferData(gl.UNIFORM_BUFFER, block.data, gl.DYNAMIC_DRAW);
            gl.bindBufferBase(gl.UNIFORM_BUFFER, block.index, block.buffer);
        }
        for (const uniform of this.loose) {
            if (uniform.kind === "sampler") {
                const texture = source.texture(uniform.name, uniform.target);
                if (!texture) stats.note("sampler", uniform.name);
                gl.activeTexture(gl.TEXTURE0 + uniform.unit);
                gl.bindTexture(uniform.target, texture);
                continue;
            }
            const values = uniform.values as Float32Array | Int32Array | Uint32Array;
            write(values, 0, uniform.components, uniform, valueOf(uniform));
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
