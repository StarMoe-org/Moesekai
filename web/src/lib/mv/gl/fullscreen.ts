/**
 * What most passes of post-processing draw: one triangle that covers all of what is drawn to.
 * It has no vertices of its own: the game's programs place its three corners, and say where
 * each reads the picture, from the number of the corner alone.
 */
export class MvFullscreen {
    private readonly gl: WebGL2RenderingContext;
    private readonly array: WebGLVertexArrayObject;

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
        this.array = gl.createVertexArray() as WebGLVertexArrayObject;
    }

    /** Draws the triangle with the program in use. Its vertex array stays bound. */
    draw(): void {
        const gl = this.gl;
        gl.bindVertexArray(this.array);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    dispose(): void {
        this.gl.deleteVertexArray(this.array);
    }
}
