/**
 * Where a frame is drawn before it is shown: the colours the game's programs write, and a depth
 * and stencil buffer of 24 and 8 bits.
 *
 * A program of the game writes up to three colours: the picture, how far each pixel is out of
 * focus, and the brightness that glows. The last two feed the game's post-processing; a target
 * keeps as many of them as its user reads, and what a program writes beyond that is dropped.
 *
 * A frame may show the picture of the frame before: a screen of a stage that shows what the
 * camera sees. The target then has two textures for the picture and draws to them in turns, so
 * that the one a frame reads is never the one it writes. So does a target another camera draws
 * to for the picture to show, which ends its frames without showing them (`finish`).
 */
import { mvShow, mvTexelSize } from "./surface.ts";

/**
 * What each colour is cleared to, as the game clears them: nothing, and opaque. The picture is
 * then cleared to its background. Nothing for focus is "as far before what is in focus as counts".
 */
const CLEAR: ReadonlyArray<readonly [number, number, number, number]> = [[0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]];

/** Every colour a target may keep, as `select` takes them. */
const ALL_COLORS = CLEAR.map((_, i) => i);

/** How a target differs from one that keeps the picture alone. */
export interface MvRenderTargetOptions {
    /** How many of the three colours are kept, from the first. */
    colors?: number;
    /**
     * Whether the colours are read the way the game's post-processing reads its own: at the
     * nearest pixel, and over again past the edges. Otherwise as a picture is: between its
     * pixels, and not past its edges.
     */
    point?: boolean;
}

/** A framebuffer of one context, the size of the picture. */
export class MvRenderTarget {
    /** The size of the picture as a program is told it (`mvTexelSize`). */
    readonly texel = new Float32Array(4);
    private readonly gl: WebGL2RenderingContext;
    private readonly framebuffer: WebGLFramebuffer;
    private readonly colors: WebGLTexture[] = [];
    private readonly depthStencil: WebGLRenderbuffer;
    /** The attachment of the depth and stencil, as `invalidateDepth` names it. */
    private readonly depthAttachment: number[];
    /** What the picture is cleared to, opaque; kept from frame to frame. */
    private readonly background = new Float32Array([0, 0, 0, 1]);
    /** How many colours it keeps; none before it is first set up. */
    private count = 0;
    private point = false;
    private currentWidth = 0;
    private currentHeight = 0;
    /** The colours the next draw writes, one bit each; -1 when unknown. */
    private selected = -1;
    /** The picture of the frame last shown, once it is kept (`last`). */
    private kept: WebGLTexture | null = null;
    /** Whether the picture is drawn to another texture than the framebuffer has. */
    private turned = false;
    /** A framebuffer over the picture alone, once something is drawn over it (`bindPicture`), and the texture it has. */
    private over: WebGLFramebuffer | null = null;
    private overTexture: WebGLTexture | null = null;

    constructor(gl: WebGL2RenderingContext, width: number, height: number, options: MvRenderTargetOptions = {}) {
        this.gl = gl;
        this.framebuffer = gl.createFramebuffer() as WebGLFramebuffer;
        this.depthStencil = gl.createRenderbuffer() as WebGLRenderbuffer;
        this.depthAttachment = [gl.DEPTH_STENCIL_ATTACHMENT];
        this.currentWidth = width;
        this.currentHeight = height;
        this.configure(options.colors ?? 1, options.point ?? false);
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
        this.currentWidth = width;
        this.currentHeight = height;
        this.allocate();
    }

    /** Has the target keep `colors` of the three colours, read as `point` says (`MvRenderTargetOptions`). What it held is lost where that is a change. */
    configure(colors: number, point: boolean): void {
        const count = Math.min(Math.max(colors, 1), CLEAR.length);
        if (count === this.count && point === this.point) return;
        this.count = count;
        this.point = point;
        this.allocate();
    }

    /** Makes the buffers anew, for the size and the colours the target has now. */
    private allocate(): void {
        const gl = this.gl;
        mvTexelSize(this.texel, this.currentWidth, this.currentHeight);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        for (let i = 0; i < Math.max(this.count, this.colors.length); i++) {
            if (this.colors[i]) gl.deleteTexture(this.colors[i]);
            const texture = i < this.count ? this.color() : null;
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
            if (texture) this.colors[i] = texture;
        }
        this.colors.length = this.count;
        this.turned = false;
        this.overTexture = null;
        if (this.kept) {
            gl.deleteTexture(this.kept);
            this.kept = this.color();
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthStencil);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, this.currentWidth, this.currentHeight);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.depthStencil);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("mv_target:incomplete");
        this.selected = -1;
    }

    /** A texture of the size of the target with nothing on it. */
    private color(): WebGLTexture {
        const gl = this.gl;
        const texture = gl.createTexture() as WebGLTexture;
        const filter = this.point ? gl.NEAREST : gl.LINEAR, wrap = this.point ? gl.REPEAT : gl.CLAMP_TO_EDGE;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.currentWidth, this.currentHeight);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        return texture;
    }

    /**
     * One of the colours of the frame that was drawn, for post-processing to read: the last one
     * the target keeps for a colour past those. It is another texture after a frame is shown
     * where the picture of the frame before is kept (`last`).
     */
    texture(index: number): WebGLTexture {
        return this.colors[Math.min(index, this.count - 1)];
    }

    /**
     * The picture of the frame last shown, for the next frame to read; nothing before a frame is
     * shown, and after the target is given a new size. It is kept from the first time it is asked
     * for, and is another texture after every frame: it is asked for anew for each. Asking binds
     * a texture the first time.
     */
    get last(): WebGLTexture {
        return this.kept ??= this.color();
    }

    /**
     * Starts a frame: draws go to this target from here on, and it is cleared, the picture to
     * `background`. The masks of colour, depth and stencil must allow writing.
     */
    begin(background: readonly [number, number, number]): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        if (this.turned) {
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colors[0], 0);
            this.turned = false;
        }
        gl.viewport(0, 0, this.currentWidth, this.currentHeight);
        this.select(ALL_COLORS);
        const picture = this.background;
        picture[0] = background[0];
        picture[1] = background[1];
        picture[2] = background[2];
        for (let i = 0; i < this.count; i++) gl.clearBufferfv(gl.COLOR, i, i === 0 ? picture : CLEAR[i]);
        gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1, 0);
    }

    /**
     * Has what is drawn from here on go to the frame again, over what its draws left and with its
     * depth cleared, its stencil as it is: what is drawn before the camera has a depth of its own.
     * The mask of depth must allow writing.
     */
    clearDepth(): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.viewport(0, 0, this.currentWidth, this.currentHeight);
        gl.clearBufferfv(gl.DEPTH, 0, [1]);
    }

    /**
     * Says that what the depth and stencil hold is not needed any more, until the next frame
     * clears them: a GPU that draws in tiles then need not write them out to memory.
     */
    invalidateDepth(): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
        gl.invalidateFramebuffer(gl.FRAMEBUFFER, this.depthAttachment);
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

    /**
     * Has what is drawn from here on go to the picture of the frame alone, over what its draws
     * left there and without their depth: post-processing writes the picture back so, as the
     * game's does.
     */
    bindPicture(): void {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.over ??= gl.createFramebuffer() as WebGLFramebuffer);
        if (this.overTexture !== this.colors[0]) {
            this.overTexture = this.colors[0];
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.overTexture, 0);
        }
        gl.viewport(0, 0, this.currentWidth, this.currentHeight);
    }

    /** Copies one of the colours to the canvas, and ends the frame: its picture is the last one from here on. */
    present(color = 0): void {
        mvShow(this.gl, this.framebuffer, Math.min(color, this.count - 1), this.currentWidth, this.currentHeight);
        this.finish();
    }

    /** Ends the frame without showing it: its picture is the last one from here on. */
    finish(): void {
        if (this.kept) {
            // The next frame is drawn to what held the picture before this one.
            [this.colors[0], this.kept] = [this.kept, this.colors[0]];
            this.turned = true;
        }
    }

    /** Copies the picture of the frame last ended (`last`) to the canvas, for a debugging view. */
    showLast(): void {
        const gl = this.gl;
        const over = this.over ??= gl.createFramebuffer() as WebGLFramebuffer;
        gl.bindFramebuffer(gl.FRAMEBUFFER, over);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.overTexture = this.last, 0);
        mvShow(gl, over, 0, this.currentWidth, this.currentHeight);
    }

    /** Releases the buffers. */
    dispose(): void {
        const gl = this.gl;
        for (const texture of this.colors) gl.deleteTexture(texture);
        if (this.kept) gl.deleteTexture(this.kept);
        gl.deleteRenderbuffer(this.depthStencil);
        gl.deleteFramebuffer(this.framebuffer);
        if (this.over) gl.deleteFramebuffer(this.over);
    }
}
