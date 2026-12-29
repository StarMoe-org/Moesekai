/**
 * The state a pass of a game shader draws in, set on a WebGL2 context: culling, the depth test,
 * the depth offset, blending, the colour mask and the stencil test, as a shader document stores
 * them (sekai-exporter `docs/spec/shader-program.md`). The numbers are those of Unity's enums.
 *
 * The scene is the mirror image of Unity's (`space.ts`), which turns the winding of every
 * triangle around: the front faces are the counter-clockwise ones here, and the clockwise ones
 * of a primitive that its own matrix mirrors once more (`winding`).
 *
 * Within a frame a pass sets only what the passes before it left otherwise: the draws of a stage
 * mostly share their state, and what is set already costs a call for nothing.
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
    // Operations past the fifth are logical ones, which OpenGL ES does not have. One a property gives is known only with
    // the material (`logicalBlend`).
    if (state.blend.some(blend => typeof blend.op === "number" && blend.op > 4)) found.push("blend operation");
    if (stencilWritten(state.stencil.front) || stencilWritten(state.stencil.back)) found.push("stencil by face");
    return found;
}

/**
 * Whether the blend operation of a pass is a logical one, which OpenGL ES does not have, once
 * `number` gives the values of the properties that state names: where none is, it is added.
 */
export function logicalBlend(state: MvShaderState, number: (value: MvShaderStateValue) => number): boolean {
    return state.blend.some(blend => typeof blend.op === "object" && number(blend.op) > 4);
}

/** Whether `values` are other than what `kept` holds, which then holds them. A NaN is other than anything. */
function changes(kept: number[], ...values: number[]): boolean {
    let changed = false;
    for (let i = 0; i < values.length; i++) {
        if (kept[i] !== values[i]) changed = true;
        kept[i] = values[i];
    }
    return changed;
}

/** Sets the state of passes on one context. */
export class MvPassState {
    private readonly gl: WebGL2RenderingContext;
    private readonly compare: number[];
    private readonly factor: number[];
    private readonly equation: number[];
    private readonly operation: number[];
    /**
     * What `apply` has set since the last `reset`, the tests by their constant and the rest in the
     * order `apply` sets it; a test that is missing, a NaN and a null are "not known".
     */
    private readonly tests = new Map<number, boolean>();
    private mirrored = false;
    private cullFace = NaN;
    private depthFunc = NaN;
    private depthMask: boolean | null = null;
    private offset = [NaN, NaN];
    private blendFunc = [NaN, NaN, NaN, NaN];
    private blendEquation = [NaN, NaN];
    private colorMask = NaN;
    private stencilFunc = [NaN, NaN, NaN];
    private stencilMask = NaN;
    private stencilOp = [NaN, NaN, NaN];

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

    /**
     * The state every frame starts from: what a clear needs, and the winding of front faces.
     * Whatever else was set, here or by anyone, counts as unknown from now on.
     */
    reset(): void {
        const gl = this.gl;
        gl.frontFace(gl.CCW);
        this.mirrored = false;
        gl.colorMask(true, true, true, true);
        gl.depthMask(true);
        gl.stencilMask(255);
        gl.disable(gl.SCISSOR_TEST);
        this.tests.clear();
        this.cullFace = this.depthFunc = this.colorMask = this.stencilMask = NaN;
        this.depthMask = null;
        this.offset.fill(NaN);
        this.blendFunc.fill(NaN);
        this.blendEquation.fill(NaN);
        this.stencilFunc.fill(NaN);
        this.stencilOp.fill(NaN);
    }

    /** Says which way the triangles of the next draws wind: the other way round for a primitive its matrix mirrors. */
    winding(mirrored: boolean): void {
        if (mirrored === this.mirrored) return;
        this.mirrored = mirrored;
        this.gl.frontFace(mirrored ? this.gl.CW : this.gl.CCW);
    }

    /** Switches a test on or off, unless it is so already. */
    private test(capability: number, on: boolean): void {
        if (this.tests.get(capability) === on) return;
        this.tests.set(capability, on);
        if (on) this.gl.enable(capability);
        else this.gl.disable(capability);
    }

    /**
     * Sets the stencil bits `bits` to 0 all over the target, leaving the others as they are: for
     * the sprite masks (`core/spriteMask.ts`), before they mark theirs.
     */
    clearStencil(bits: number): void {
        const gl = this.gl;
        this.test(gl.SCISSOR_TEST, false);
        if (bits !== this.stencilMask) gl.stencilMask(this.stencilMask = bits);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
    }

    /**
     * Tests the stencil as `stencil` says, whatever the pass set, as Unity does for a renderer the
     * sprite masks act on (`maskInteraction`): the masks' test takes the place of the pass's own.
     */
    overrideStencil(stencil: { readonly reference: number; readonly readMask: number; readonly writeMask: number; readonly comparison: number; readonly pass: number }): void {
        const gl = this.gl;
        this.test(gl.STENCIL_TEST, true);
        if (changes(this.stencilFunc, stencil.comparison, stencil.reference, stencil.readMask)) {
            gl.stencilFunc(this.compare[stencil.comparison] ?? gl.ALWAYS, stencil.reference, stencil.readMask);
        }
        if (stencil.writeMask !== this.stencilMask) gl.stencilMask(this.stencilMask = stencil.writeMask);
        if (changes(this.stencilOp, 0, 0, stencil.pass)) gl.stencilOp(gl.KEEP, gl.KEEP, this.operation[stencil.pass] ?? gl.KEEP);
    }

    /** Sets the state of a pass; `number` gives the value of a state that names a property. */
    apply(state: MvShaderState, number: (value: MvShaderStateValue) => number): void {
        const gl = this.gl;
        const cull = number(state.cull);
        if (cull === 0) {
            this.test(gl.CULL_FACE, false);
        } else {
            this.test(gl.CULL_FACE, true);
            const face = cull === 1 ? gl.FRONT : gl.BACK;
            if (face !== this.cullFace) gl.cullFace(this.cullFace = face);
        }

        this.test(gl.DEPTH_TEST, true);
        const depthFunc = this.compare[number(state.z_test)] ?? gl.ALWAYS;
        if (depthFunc !== this.depthFunc) gl.depthFunc(this.depthFunc = depthFunc);
        const depthMask = number(state.z_write) !== 0;
        if (depthMask !== this.depthMask) gl.depthMask(this.depthMask = depthMask);
        const offsetFactor = number(state.offset_factor), offsetUnits = number(state.offset_units);
        if (offsetFactor === 0 && offsetUnits === 0) {
            this.test(gl.POLYGON_OFFSET_FILL, false);
        } else {
            this.test(gl.POLYGON_OFFSET_FILL, true);
            if (changes(this.offset, offsetFactor, offsetUnits)) gl.polygonOffset(offsetFactor, offsetUnits);
        }
        this.test(gl.SAMPLE_ALPHA_TO_COVERAGE, number(state.alpha_to_mask) !== 0);

        const blend = state.blend[0];
        const source = number(blend.src), destination = number(blend.dst);
        const sourceAlpha = number(blend.src_alpha), destinationAlpha = number(blend.dst_alpha);
        const op = number(blend.op), opAlpha = number(blend.op_alpha);
        if (source === 1 && destination === 0 && sourceAlpha === 1 && destinationAlpha === 0 && op === 0 && opAlpha === 0) {
            this.test(gl.BLEND, false);
        } else {
            this.test(gl.BLEND, true);
            if (changes(this.blendFunc, source, destination, sourceAlpha, destinationAlpha)) {
                gl.blendFuncSeparate(this.factor[source], this.factor[destination], this.factor[sourceAlpha], this.factor[destinationAlpha]);
            }
            if (changes(this.blendEquation, op, opAlpha)) gl.blendEquationSeparate(this.equation[op] ?? gl.FUNC_ADD, this.equation[opAlpha] ?? gl.FUNC_ADD);
        }
        // Unity's ColorWriteMask: alpha 1, blue 2, green 4, red 8.
        const mask = number(blend.color_mask);
        if (mask !== this.colorMask) {
            this.colorMask = mask;
            gl.colorMask((mask & 8) !== 0, (mask & 4) !== 0, (mask & 2) !== 0, (mask & 1) !== 0);
        }

        const stencil = state.stencil.both;
        const comparison = number(stencil.comp);
        const pass = number(stencil.pass), fail = number(stencil.fail), depthFail = number(stencil.z_fail);
        if ((comparison === 0 || comparison === 8) && pass === 0 && fail === 0 && depthFail === 0) {
            this.test(gl.STENCIL_TEST, false);
        } else {
            this.test(gl.STENCIL_TEST, true);
            const reference = number(state.stencil.ref), readMask = number(state.stencil.read_mask), writeMask = number(state.stencil.write_mask);
            if (changes(this.stencilFunc, comparison, reference, readMask)) gl.stencilFunc(this.compare[comparison] ?? gl.ALWAYS, reference, readMask);
            if (writeMask !== this.stencilMask) gl.stencilMask(this.stencilMask = writeMask);
            if (changes(this.stencilOp, fail, depthFail, pass)) gl.stencilOp(this.operation[fail] ?? gl.KEEP, this.operation[depthFail] ?? gl.KEEP, this.operation[pass] ?? gl.KEEP);
        }
    }
}
