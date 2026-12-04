/**
 * The vertices of one primitive on the GPU, each channel under the name the game's programs give
 * their vertex inputs: `in_POSITION0`, `in_NORMAL0`, `in_COLOR0`, `in_TEXCOORD0`, ...
 */
import type { MvProgram } from "./program.ts";

/** One channel of a primitive: `size` numbers a vertex. A channel that `changes` is written again as the mesh moves. */
export interface MvVertexChannel {
    name: string;
    data: Float32Array;
    size: number;
    changes?: boolean;
}

/** The name of the colour input: a mesh without colours reads as white there, and as 0 everywhere else. */
const COLOR = "in_COLOR0";

interface Binding {
    array: WebGLVertexArrayObject;
    /** The inputs of the program the mesh has no channel for. */
    absent: Array<{ location: number; value: number }>;
}

/** The buffers of one primitive. */
export class MvMeshBuffers {
    private readonly gl: WebGL2RenderingContext;
    private readonly channels = new Map<string, { buffer: WebGLBuffer; size: number }>();
    private readonly index: WebGLBuffer;
    private readonly indexType: number;
    private readonly indexCount: number;
    private readonly bindings = new Map<MvProgram, Binding>();

    constructor(gl: WebGL2RenderingContext, channels: MvVertexChannel[], index: Uint16Array | Uint32Array) {
        this.gl = gl;
        // No vertex array may be bound while the buffers are made: the index buffer would become its own.
        gl.bindVertexArray(null);
        for (const channel of channels) {
            const buffer = gl.createBuffer() as WebGLBuffer;
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, channel.data, channel.changes ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
            this.channels.set(channel.name, { buffer, size: channel.size });
        }
        this.index = gl.createBuffer() as WebGLBuffer;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
        this.indexType = index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        this.indexCount = index.length;
    }

    /** The number of triangles. */
    get triangles(): number {
        return this.indexCount / 3;
    }

    /** Writes a channel again. */
    update(name: string, data: Float32Array): void {
        const channel = this.channels.get(name);
        if (!channel) return;
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, channel.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    }

    /** Draws the primitive with `program`, which must be in use with its uniforms set. */
    draw(program: MvProgram): void {
        const gl = this.gl;
        let binding = this.bindings.get(program);
        if (!binding) {
            binding = { array: gl.createVertexArray() as WebGLVertexArrayObject, absent: [] };
            gl.bindVertexArray(binding.array);
            for (const [name, location] of program.attributes) {
                const channel = this.channels.get(name);
                if (!channel) {
                    binding.absent.push({ location, value: name === COLOR ? 1 : 0 });
                    continue;
                }
                gl.bindBuffer(gl.ARRAY_BUFFER, channel.buffer);
                gl.enableVertexAttribArray(location);
                gl.vertexAttribPointer(location, channel.size, gl.FLOAT, false, 0, 0);
            }
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
            this.bindings.set(program, binding);
        } else {
            gl.bindVertexArray(binding.array);
        }
        // The value of an input without an array belongs to the context, not to the vertex array.
        for (const { location, value } of binding.absent) gl.vertexAttrib4f(location, value, value, value, value);
        gl.drawElements(gl.TRIANGLES, this.indexCount, this.indexType, 0);
    }

    /** Releases the buffers. */
    dispose(): void {
        const gl = this.gl;
        for (const { buffer } of this.channels.values()) gl.deleteBuffer(buffer);
        gl.deleteBuffer(this.index);
        for (const { array } of this.bindings.values()) gl.deleteVertexArray(array);
        this.channels.clear();
        this.bindings.clear();
    }
}
