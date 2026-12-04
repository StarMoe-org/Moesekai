/**
 * Where a frame is drawn before it is shown: the colours the game's programs write, and a depth
 * and stencil buffer of 24 and 8 bits.
 *
 * A program of the game writes up to three colours: the picture, how far each pixel is out of
 * focus, and the brightness that glows. The last two feed the game's post-processing; a target is
 * made with as many of them as its user reads, and what a program writes beyond that is dropped.
 */

/** What each colour is cleared to: the picture to the background, focus to "in focus", brightness to none. */
const CLEAR: ReadonlyArray<readonly [number, number, number, number]> = [[0, 0, 0, 1], [0.5, 0, 0, 1], [0, 0, 0, 1]];

/** A framebuffer of one context, the size of the picture. */
export class MvRenderTarget {
    private readonly gl: WebGL2RenderingContext;
    private readonly framebuffer: WebGLFramebuffer;
    private readonly colors: WebGLTexture[] = [];
    private readonly depthStencil: WebGLRenderbuffer;
    private readonly count: number;
    private currentWidth = 0;
    private currentHeight = 0;
    /** The colours the next draw writes, one bit each; -1 when unknown. */
    private selected = -1;

    /** `colors`: how many of the three colours are kept, from the first. */
    constructor(gl: WebGL2RenderingContext, width: number, height: number, colors = 1) {
        this.gl = gl;
        this.count = Math.min(Math.max(colors, 1), CLEAR.length);
        this.framebuffer = gl.createFramebuffer() as WebGLFramebuffer;
        this.depthStencil = gl.createRenderbuffer() as WebGLRenderbuffer;
        this.resize(width, height);
    }

    get width(): number {
        return this.currentWidth;
    }

    get height(): number {
        return this.currentHeight;
    }

    /** Gives the target a new size; what it held is lost. */
    resize(width: number, height: number): void {
        if (width === this.currentWidth && height === this.currentHeight) return;
        const gl = this.gl;
        this.currentWidth = width;
        this.currentHeight = height;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        for (let i = 0; i < this.count; i++) {
            if (this.colors[i]) gl.deleteTexture(this.colors[i]);
            const texture = gl.createTexture() as WebGLTexture;
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
            this.colors[i] = texture;
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthStencil);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.depthStencil);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("mv_target:incomplete");
        this.selected = -1;
    }

    /**
     * Starts a frame: draws go to this target from here on, and it is cleared, the picture to
     * `background`. The masks of colour, depth and stencil must allow writing.
     */
    begin(background: readonly [number, number, number]): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.viewport(0, 0, this.currentWidth, this.currentHeight);
        this.select(CLEAR.map((_, i) => i));
        for (let i = 0; i < this.count; i++) {
            gl.clearBufferfv(gl.COLOR, i, i === 0 ? [background[0], background[1], background[2], 1] : CLEAR[i]);
        }
        gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1, 0);
    }

    /** Lets the next draws write the colours a program has outputs for: WebGL refuses a draw to a colour the program does not write. */
    select(outputs: readonly number[]): void {
        let mask = 0;
        for (const output of outputs) if (output < this.count) mask |= 1 << output;
        if (mask === this.selected) return;
        this.selected = mask;
        const gl = this.gl;
        gl.drawBuffers(this.colors.map((_, i) => ((mask & (1 << i)) !== 0 ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
    }

    /** Copies one of the colours to the canvas. */
    present(color = 0): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffer);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + Math.min(color, this.count - 1));
        gl.disable(gl.SCISSOR_TEST);
        gl.colorMask(true, true, true, true);
        const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
        const same = width === this.currentWidth && height === this.currentHeight;
        gl.blitFramebuffer(0, 0, this.currentWidth, this.currentHeight, 0, 0, width, height, gl.COLOR_BUFFER_BIT, same ? gl.NEAREST : gl.LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /** Releases the buffers. */
    dispose(): void {
        const gl = this.gl;
        for (const texture of this.colors) gl.deleteTexture(texture);
        gl.deleteRenderbuffer(this.depthStencil);
        gl.deleteFramebuffer(this.framebuffer);
    }
}
