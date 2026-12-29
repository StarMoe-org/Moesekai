/**
 * The first draw of every program, made ahead. A context may leave part of the work of a program
 * until it is first drawn with, after it is linked: Chrome on Windows (ANGLE over Direct3D 11)
 * takes some tens of milliseconds more for the first draw with one of the game's programs. Where
 * a performer is first seen mid-video, that frame waits for all of its programs at once: half a
 * second in 0001 at 10.67 s on a laptop's GeForce RTX 3070. So each program is drawn with once
 * while the video loads: one triangle of nothing, into a target of one pixel thrown away after.
 */
import { MvStats } from "../stats.ts";
import type { MvBindings } from "./bindings.ts";
import type { MvProgram, MvUniformSource } from "./program.ts";

/** As many colours as a program of the game writes. */
const COLORS = 3;

/** Every uniform at 0 and no texture: what is drawn is not looked at. */
const NOTHING: MvUniformSource = { value: () => undefined, texture: () => null };

/**
 * Draws once with each of `programs`, leaving the context as the draws of a frame expect it:
 * the framebuffer and the vertex array unbound, the viewport as it was, and `bindings` knowing
 * nothing. Returns a fence that is signalled once the context has done the draws, and what
 * releases the target and the fence, to be called after; null where there was nothing to draw
 * or the context is lost.
 */
export function mvDrawOnce(gl: WebGL2RenderingContext, programs: Iterable<MvProgram>, bindings: MvBindings): { fence: WebGLSync; release(): void } | null {
    const list = [...programs];
    if (list.length === 0) return null;
    const framebuffer = gl.createFramebuffer();
    const array = gl.createVertexArray();
    if (!framebuffer || !array) return null;
    const viewport = gl.getParameter(gl.VIEWPORT) as Int32Array | null;
    const textures: WebGLTexture[] = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    for (let i = 0; i < COLORS; i++) {
        const texture = gl.createTexture();
        if (!texture) break;
        textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
    }
    // Unbound again, or a program that reads the unit it was on would read what it draws to, which the context refuses.
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.viewport(0, 0, 1, 1);
    gl.bindVertexArray(array);
    bindings.forget();
    // What nothing sets is noted by `apply`; here that is everything, and none of it is the video's.
    const quiet = new MvStats();
    for (const program of list) {
        // The colours it writes, and no others: the context refuses a draw to a colour the program does not write.
        gl.drawBuffers(textures.map((_, i) => (program.outputs.includes(i) ? gl.COLOR_ATTACHMENT0 + i : gl.NONE)));
        program.use(bindings);
        program.apply(NOTHING, quiet, bindings);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    bindings.forget();
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (viewport) gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    // The target is kept until the draws are done: one that is gone before may have them left undone.
    const release = (): void => {
        if (fence) gl.deleteSync(fence);
        gl.deleteVertexArray(array);
        gl.deleteFramebuffer(framebuffer);
        for (const texture of textures) gl.deleteTexture(texture);
    };
    if (!fence) {
        release();
        return null;
    }
    return { fence, release };
}
