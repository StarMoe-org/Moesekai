/**
 * Darkens what is on the canvas, as the game's fade to black does (`mvFade`): the colour of the
 * picture is multiplied by a brightness. Then a white cover may go over it, as the game's screen
 * transition does at the start of a video (`mvStartCover`). One triangle covers the canvas in the
 * white of the cover, as opaque as it is; the blending adds what is left of the darkened picture,
 * with that share as its constant colour.
 */
const VERTEX = `#version 300 es
void main() {
    vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
uniform float cover;
out vec4 color;
void main() {
    color = vec4(cover);
}`;

export class MvFade {
    private readonly gl: WebGL2RenderingContext;
    /** The program, made when first needed; null where it does not link, which leaves the picture as it is. */
    private program: WebGLProgram | null | undefined;
    private array: WebGLVertexArrayObject | null = null;
    private coverAt: WebGLUniformLocation | null = null;

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
    }

    /**
     * Multiplies the colour of the canvas by `brightness`, 1 leaving it as it is and 0 making it
     * black, then mixes white over it by `cover`, 0 leaving it and 1 making it white. It leaves
     * blending, the depth, stencil and scissor tests and face culling off, and no program or
     * vertex array bound.
     */
    apply(brightness: number, cover = 0): void {
        const gl = this.gl;
        const program = this.program === undefined ? (this.program = this.make()) : this.program;
        if (!program) return;
        const level = Math.min(Math.max(brightness, 0), 1);
        const white = Math.min(Math.max(cover, 0), 1);
        const kept = level * (1 - white);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.CULL_FACE);
        gl.colorMask(true, true, true, true);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.FUNC_ADD);
        // white × cover + canvas × brightness × (1 - cover). WebGL takes no constant alpha beside a constant colour, so the cover comes from the shader.
        gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
        gl.blendColor(kept, kept, kept, 1);
        gl.useProgram(program);
        gl.uniform1f(this.coverAt, white);
        gl.bindVertexArray(this.array ??= gl.createVertexArray());
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
        gl.useProgram(null);
        gl.disable(gl.BLEND);
    }

    private make(): WebGLProgram | null {
        const gl = this.gl;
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
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
            this.coverAt = gl.getUniformLocation(program, "cover");
            return program;
        }
        gl.deleteProgram(program);
        return null;
    }

    dispose(): void {
        if (this.program) this.gl.deleteProgram(this.program);
        if (this.array) this.gl.deleteVertexArray(this.array);
        this.program = null;
        this.array = null;
    }
}
