/**
 * A picture the passes of post-processing draw to and read from: a framebuffer with one or two
 * colours of eight bits a channel and no depth, made the way the game makes the render textures
 * between its passes. It is read between its pixels and not past its edges.
 *
 * Making a surface, giving it a size and making its smaller copies bind a texture or a
 * framebuffer past what the draws of a frame know of (`bindings.ts`).
 */

/** How a surface differs from one colour without smaller copies. */
export interface MvSurfaceOptions {
    /** How many colours a pass writes to it at once. */
    colors?: number;
    /** Whether smaller copies of the picture are kept, each half the size of the one before (`mipmaps`). */
    mips?: boolean;
}

/**
 * The size of a picture as the game's programs are told it (`<texture>_TexelSize`): how wide and
 * high one pixel is, then how many there are.
 */
export function mvTexelSize(out: Float32Array, width: number, height: number): Float32Array {
    out[0] = 1 / width;
    out[1] = 1 / height;
    out[2] = width;
    out[3] = height;
    return out;
}

/**
 * Copies one colour of `framebuffer`, `width` by `height` pixels, to the canvas, whatever size
 * that has. Nothing is bound to draw to after.
 */
export function mvShow(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer, color: number, width: number, height: number): void {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + color);
    gl.disable(gl.SCISSOR_TEST);
    gl.colorMask(true, true, true, true);
    const canvasWidth = gl.drawingBufferWidth, canvasHeight = gl.drawingBufferHeight;
    const same = canvasWidth === width && canvasHeight === height;
    gl.blitFramebuffer(0, 0, width, height, 0, 0, canvasWidth, canvasHeight, gl.COLOR_BUFFER_BIT, same ? gl.NEAREST : gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

/** A framebuffer of one context and the textures it draws to. */
export class MvSurface {
    /** The size of the picture as a program is told it (`mvTexelSize`). */
    readonly texel = new Float32Array(4);
    private readonly gl: WebGL2RenderingContext;
    private readonly framebuffer: WebGLFramebuffer;
    private readonly textures: WebGLTexture[] = [];
    private readonly count: number;
    private readonly mips: boolean;
    private currentWidth = 0;
    private currentHeight = 0;

    constructor(gl: WebGL2RenderingContext, width: number, height: number, options: MvSurfaceOptions = {}) {
        this.gl = gl;
        this.count = Math.max(options.colors ?? 1, 1);
        this.mips = options.mips ?? false;
        this.framebuffer = gl.createFramebuffer() as WebGLFramebuffer;
        this.resize(width, height);
    }

    get width(): number {
        return this.currentWidth;
    }

    get height(): number {
        return this.currentHeight;
    }

    /** Gives the surface a new size, a pixel at the least each way; what it held is lost. */
    resize(width: number, height: number): void {
        width = Math.max(Math.floor(width), 1);
        height = Math.max(Math.floor(height), 1);
        if (width === this.currentWidth && height === this.currentHeight) return;
        const gl = this.gl;
        this.currentWidth = width;
        this.currentHeight = height;
        mvTexelSize(this.texel, width, height);
        const levels = this.mips ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        const attachments: number[] = [];
        for (let i = 0; i < this.count; i++) {
            if (this.textures[i]) gl.deleteTexture(this.textures[i]);
            const texture = gl.createTexture() as WebGLTexture;
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height);
            // Between the pixels of the copy nearest in size: what Unity calls bilinear.
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this.mips ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
            this.textures[i] = texture;
            attachments.push(gl.COLOR_ATTACHMENT0 + i);
        }
        // Which colours are written is kept with the framebuffer.
        gl.drawBuffers(attachments);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("mv_surface:incomplete");
    }

    /** One of the colours, for a pass to read. */
    texture(index = 0): WebGLTexture {
        return this.textures[Math.min(index, this.count - 1)];
    }

    /** Has the draws that follow go to this surface, to all of it. */
    bind(): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.viewport(0, 0, this.currentWidth, this.currentHeight);
    }

    /** Makes the smaller copies anew from the picture as it stands, for a surface that keeps them. */
    mipmaps(): void {
        if (!this.mips) return;
        const gl = this.gl;
        for (const texture of this.textures) {
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.generateMipmap(gl.TEXTURE_2D);
        }
    }

    /** Copies the picture to the canvas. */
    show(): void {
        mvShow(this.gl, this.framebuffer, 0, this.currentWidth, this.currentHeight);
    }

    /** Releases the framebuffer and its textures. */
    dispose(): void {
        for (const texture of this.textures) this.gl.deleteTexture(texture);
        this.gl.deleteFramebuffer(this.framebuffer);
    }
}
