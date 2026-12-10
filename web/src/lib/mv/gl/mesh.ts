/**
 * The vertices of one primitive on the GPU, each channel under the name the game's programs give
 * their vertex inputs: `in_POSITION0`, `in_NORMAL0`, `in_COLOR0`, `in_TEXCOORD0`, ...
 */
import type { MvProgram } from "./program.ts";

/**
 * One channel of a primitive: `size` numbers a vertex. A channel that `changes` is written again
 * as the mesh moves. One without `data` has no buffer of its own: it reads the buffer
 * `MvMeshBuffers.read` names, which something else writes.
 */
export interface MvVertexChannel {
    name: string;
    data?: Float32Array;
    size: number;
    changes?: boolean;
}

/** Where a channel is read from: a buffer, from this byte on, a vertex every `stride` bytes (0: one after another). */
interface Channel {
    buffer: WebGLBuffer | null;
    size: number;
    offset: number;
    stride: number;
    /** Whether the buffer was made here, and is released here. */
    own: boolean;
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
    private readonly channels = new Map<string, Channel>();
    private readonly index: WebGLBuffer;
    private readonly indexType: number;
    private indexCount: number;
    /** How many of the indices are drawn: all of them unless fewer are asked for. */
    private drawnCount: number;
    private readonly bindings = new Map<MvProgram, Binding>();
    /** The one buffer of the channels where they are interleaved; null otherwise. */
    private readonly shared: WebGLBuffer | null = null;

    /**
     * `changesIndex` says that the indices are written again (`updateIndex`). Where `interleaved`
     * is given, the channels (which then hold no data of their own) are of one buffer that it fills,
     * each vertex's numbers of each channel one after another, in the order of the channels; it is
     * written again as a whole (`updateInterleaved`), with one call rather than one for each.
     */
    constructor(gl: WebGL2RenderingContext, channels: MvVertexChannel[], index: Uint16Array | Uint32Array, changesIndex = false, interleaved: Float32Array | null = null) {
        this.gl = gl;
        // No vertex array may be bound while the buffers are made: the index buffer would become its own.
        gl.bindVertexArray(null);
        if (interleaved) {
            const buffer = gl.createBuffer() as WebGLBuffer;
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.DYNAMIC_DRAW);
            const stride = channels.reduce((sum, channel) => sum + channel.size, 0) * 4;
            let offset = 0;
            channels.forEach((channel, i) => {
                this.channels.set(channel.name, { buffer, size: channel.size, offset, stride, own: i === 0 });
                offset += channel.size * 4;
            });
            this.shared = buffer;
        } else {
            for (const channel of channels) {
                if (!channel.data) {
                    this.channels.set(channel.name, { buffer: null, size: channel.size, offset: 0, stride: 0, own: false });
                    continue;
                }
                const buffer = gl.createBuffer() as WebGLBuffer;
                gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
                gl.bufferData(gl.ARRAY_BUFFER, channel.data, channel.changes ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
                this.channels.set(channel.name, { buffer, size: channel.size, offset: 0, stride: 0, own: true });
            }
        }
        this.index = gl.createBuffer() as WebGLBuffer;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, changesIndex ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
        this.indexType = index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        this.indexCount = this.drawnCount = index.length;
    }

    /** The number of triangles drawn. */
    get triangles(): number {
        return this.drawnCount / 3;
    }

    /** Has the first `count` triangles drawn alone, for a primitive whose vertices fill only part of its buffers; all of them for none. */
    set drawnTriangles(count: number | null) {
        this.drawnCount = count === null ? this.indexCount : Math.min(Math.max(count, 0) * 3, this.indexCount);
    }

    /** Where a channel is read from: the buffer and the byte it starts at; null without the channel or before it has a buffer. */
    source(name: string): { buffer: WebGLBuffer; offset: number } | null {
        const channel = this.channels.get(name);
        return channel?.buffer ? { buffer: channel.buffer, offset: channel.offset } : null;
    }

    /** Has a channel without a buffer of its own read `buffer` from the byte `offset` on. */
    read(name: string, buffer: WebGLBuffer, offset: number): void {
        const channel = this.channels.get(name);
        if (!channel || channel.own || channel.stride !== 0) return;
        channel.buffer = buffer;
        channel.offset = offset;
        // The vertex arrays made so far read the channel from where it was.
        for (const { array } of this.bindings.values()) this.gl.deleteVertexArray(array);
        this.bindings.clear();
    }

    /** Writes a channel of the primitive's own again: the first `length` numbers of `data`, or all of them. */
    update(name: string, data: Float32Array, length = data.length): void {
        const channel = this.channels.get(name);
        if (!channel || !channel.own || channel.stride !== 0) return;
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, channel.buffer);
        if (length === data.length) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length);
    }

    /** Writes the buffer of interleaved channels again: the first `length` numbers of `data`, or all of them. */
    updateInterleaved(data: Float32Array, length = data.length): void {
        if (!this.shared) return;
        const gl = this.gl;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.shared);
        if (length === data.length) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length);
    }

    /**
     * Writes the indices again, the first `length` of `data`, and has them all drawn: for a
     * primitive whose triangles change, made with indices of 32 bits.
     */
    updateIndex(data: Uint32Array, length: number): void {
        if (this.indexType !== this.gl.UNSIGNED_INT) throw new Error("mv_mesh:indices of 16 bits are written once");
        const gl = this.gl;
        // The element array buffer belongs to the vertex array bound: none may be bound while it is written.
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, data, 0, Math.min(length, this.indexCount));
        this.drawnCount = Math.min(length - (length % 3), this.indexCount);
    }

    /** Draws the primitive with `program`, which must be in use with its uniforms set. */
    draw(program: MvProgram): void {
        // Nothing to draw, or released: no vertex array is made for it.
        if (this.drawnCount === 0) return;
        const gl = this.gl;
        let binding = this.bindings.get(program);
        if (!binding) {
            binding = { array: gl.createVertexArray() as WebGLVertexArrayObject, absent: [] };
            gl.bindVertexArray(binding.array);
            for (const [name, location] of program.attributes) {
                const channel = this.channels.get(name);
                if (!channel?.buffer) {
                    binding.absent.push({ location, value: name === COLOR ? 1 : 0 });
                    continue;
                }
                gl.bindBuffer(gl.ARRAY_BUFFER, channel.buffer);
                gl.enableVertexAttribArray(location);
                gl.vertexAttribPointer(location, channel.size, gl.FLOAT, false, channel.stride, channel.offset);
            }
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.index);
            this.bindings.set(program, binding);
        } else {
            gl.bindVertexArray(binding.array);
        }
        // The value of an input without an array belongs to the context, not to the vertex array.
        for (const { location, value } of binding.absent) gl.vertexAttrib4f(location, value, value, value, value);
        gl.drawElements(gl.TRIANGLES, this.drawnCount, this.indexType, 0);
    }

    /** Releases the buffers. */
    dispose(): void {
        const gl = this.gl;
        for (const { buffer, own } of this.channels.values()) if (own) gl.deleteBuffer(buffer);
        gl.deleteBuffer(this.index);
        for (const { array } of this.bindings.values()) gl.deleteVertexArray(array);
        this.channels.clear();
        this.bindings.clear();
        // A draw that is still kept somewhere draws nothing from here on.
        this.indexCount = this.drawnCount = 0;
    }
}
