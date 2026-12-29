/**
 * What the draws of a frame leave bound on a context: the program in use, the texture of each
 * unit and the buffer of each uniform block. A draw asks for what it reads through here, and only
 * what is not there already is bound: most draws of a frame follow one with the same program or
 * the same textures, and every call that is not made is time a phone has for something else.
 *
 * Nothing that is bound past this is known here. `forget` is called before the draws of a frame,
 * and from then to the last of them nothing else may bind a program, a texture or a uniform
 * buffer on the context, or `forget` is called again.
 */

/** The kinds of texture a unit holds one of each of: 2D, 3D, cube and 2D array. */
const KINDS = 4;

export class MvBindings {
    private readonly gl: WebGL2RenderingContext;
    private program: WebGLProgram | null = null;
    private unit = -1;
    /** By unit and kind; undefined where nothing is known. */
    private textures: Array<WebGLTexture | null | undefined> = [];
    /** By the index of the block; undefined where nothing is known. */
    private blocks: Array<WebGLBuffer | undefined> = [];

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
    }

    /** Forgets what is bound: the next of everything is bound whatever it is. */
    forget(): void {
        this.program = null;
        this.unit = -1;
        this.textures = [];
        this.blocks = [];
    }

    /** Makes `program` the one the next draws run. */
    use(program: WebGLProgram): void {
        if (program === this.program) return;
        this.program = program;
        this.gl.useProgram(program);
    }

    /** Has the samplers of `target` on `unit` read `texture`; null for none. */
    texture(unit: number, target: number, texture: WebGLTexture | null): void {
        const gl = this.gl;
        const kind = target === gl.TEXTURE_2D ? 0 : target === gl.TEXTURE_3D ? 1 : target === gl.TEXTURE_CUBE_MAP ? 2 : 3;
        const at = unit * KINDS + kind;
        if (this.textures[at] === texture) return;
        this.textures[at] = texture;
        if (unit !== this.unit) {
            this.unit = unit;
            gl.activeTexture(gl.TEXTURE0 + unit);
        }
        gl.bindTexture(target, texture);
    }

    /** Has the uniform block bound at `index` read `buffer`. */
    block(index: number, buffer: WebGLBuffer): void {
        if (this.blocks[index] === buffer) return;
        this.blocks[index] = buffer;
        this.gl.bindBufferBase(this.gl.UNIFORM_BUFFER, index, buffer);
    }
}
