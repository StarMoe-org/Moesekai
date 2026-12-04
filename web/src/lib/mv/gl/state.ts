/**
 * The state a pass of a game shader draws in, set on a WebGL2 context: culling, the depth test,
 * the depth offset, blending, the colour mask and the stencil test, as a shader document stores
 * them (sekai-exporter `docs/spec/shader-program.md`). The numbers are those of Unity's enums.
 *
 * The scene is the mirror image of Unity's (`space.ts`), which turns the winding of every
 * triangle around: the front faces are the counter-clockwise ones here.
 */
import type { MvShaderState, MvShaderStateValue, MvShaderStencilOp } from "@/types/mv";

const written = (value: MvShaderStateValue, initial: number): boolean => typeof value === "object" || value !== initial;

/** Whether a stencil operation is written at all: one that is not compares "always" and keeps the value. */
function stencilWritten(op: MvShaderStencilOp): boolean {
    return written(op.comp, 8) || written(op.pass, 0) || written(op.fail, 0) || written(op.z_fail, 0);
}

/**
 * What of a pass state is not applied here, for the notes of the player: state WebGL2 does not
 * have, and state none of the game's shaders that the player draws with uses.
 */
export function unsupportedState(state: MvShaderState): string[] {
    const found: string[] = [];
    if (written(state.z_clip, 1)) found.push("depth clamp");
    if (written(state.conservative, 0)) found.push("conservative rasterization");
    if (state.blend.length > 1) found.push("blending by target");
    // Operations past the fifth are logical ones, which OpenGL ES does not have.
    if (state.blend.some(blend => written(blend.op, 0) && !(typeof blend.op === "number" && blend.op <= 4))) found.push("blend operation");
    if (stencilWritten(state.stencil.front) || stencilWritten(state.stencil.back)) found.push("stencil by face");
    return found;
}

/** Sets the state of passes on one context. */
export class MvPassState {
    private readonly gl: WebGL2RenderingContext;
    private readonly compare: number[];
    private readonly factor: number[];
    private readonly equation: number[];
    private readonly operation: number[];

    constructor(gl: WebGL2RenderingContext) {
        this.gl = gl;
        // Unity's CompareFunction, BlendMode, BlendOp and StencilOp, by value. Comparison 0 is "disabled": the test always passes.
        this.compare = [gl.ALWAYS, gl.NEVER, gl.LESS, gl.EQUAL, gl.LEQUAL, gl.GREATER, gl.NOTEQUAL, gl.GEQUAL, gl.ALWAYS];
        this.factor = [
            gl.ZERO, gl.ONE, gl.DST_COLOR, gl.SRC_COLOR, gl.ONE_MINUS_DST_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_COLOR,
            gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA, gl.SRC_ALPHA_SATURATE, gl.ONE_MINUS_SRC_ALPHA,
        ];
        this.equation = [gl.FUNC_ADD, gl.FUNC_SUBTRACT, gl.FUNC_REVERSE_SUBTRACT, gl.MIN, gl.MAX];
        this.operation = [gl.KEEP, gl.ZERO, gl.REPLACE, gl.INCR, gl.DECR, gl.INVERT, gl.INCR_WRAP, gl.DECR_WRAP];
    }

    /** The state every frame starts from: what a clear needs, and the winding of front faces. */
    reset(): void {
        const gl = this.gl;
        gl.frontFace(gl.CCW);
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.stencilMask(255);
        gl.disable(gl.SCISSOR_TEST);
    }

    /** Sets the state of a pass; `number` gives the value of a state that names a property. */
    apply(state: MvShaderState, number: (value: MvShaderStateValue) => number): void {
        const gl = this.gl;
        const cull = number(state.cull);
        if (cull === 0) {
            gl.disable(gl.CULL_FACE);
        } else {
            gl.enable(gl.CULL_FACE);
            gl.cullFace(cull === 1 ? gl.FRONT : gl.BACK);
        }

        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(this.compare[number(state.z_test)] ?? gl.ALWAYS);
        gl.depthMask(number(state.z_write) !== 0);
        const offsetFactor = number(state.offset_factor), offsetUnits = number(state.offset_units);
        if (offsetFactor === 0 && offsetUnits === 0) {
            gl.disable(gl.POLYGON_OFFSET_FILL);
        } else {
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(offsetFactor, offsetUnits);
        }
        if (number(state.alpha_to_mask) !== 0) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

        const blend = state.blend[0];
        const source = number(blend.src), destination = number(blend.dst);
        const sourceAlpha = number(blend.src_alpha), destinationAlpha = number(blend.dst_alpha);
        const op = number(blend.op), opAlpha = number(blend.op_alpha);
        if (source === 1 && destination === 0 && sourceAlpha === 1 && destinationAlpha === 0 && op === 0 && opAlpha === 0) {
            gl.disable(gl.BLEND);
        } else {
            gl.enable(gl.BLEND);
            gl.blendFuncSeparate(this.factor[source], this.factor[destination], this.factor[sourceAlpha], this.factor[destinationAlpha]);
            gl.blendEquationSeparate(this.equation[op] ?? gl.FUNC_ADD, this.equation[opAlpha] ?? gl.FUNC_ADD);
        }
        // Unity's ColorWriteMask: alpha 1, blue 2, green 4, red 8.
        const mask = number(blend.color_mask);
        gl.colorMask((mask & 8) !== 0, (mask & 4) !== 0, (mask & 2) !== 0, (mask & 1) !== 0);

        const stencil = state.stencil.both;
        const comparison = number(stencil.comp);
        const pass = number(stencil.pass), fail = number(stencil.fail), depthFail = number(stencil.z_fail);
        if ((comparison === 0 || comparison === 8) && pass === 0 && fail === 0 && depthFail === 0) {
            gl.disable(gl.STENCIL_TEST);
        } else {
            gl.enable(gl.STENCIL_TEST);
            gl.stencilFunc(this.compare[comparison] ?? gl.ALWAYS, number(state.stencil.ref), number(state.stencil.read_mask));
            gl.stencilMask(number(state.stencil.write_mask));
            gl.stencilOp(this.operation[fail] ?? gl.KEEP, this.operation[depthFail] ?? gl.KEEP, this.operation[pass] ?? gl.KEEP);
        }
    }
}
