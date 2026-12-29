/**
 * What the passes of the game's post-processing are drawn with: what their programs read, and
 * the drawing of one pass, over all of a picture or as a mesh.
 */
import type { MvShaderStateValue } from "@/types/mv";
import type { MvBindings } from "../gl/bindings.ts";
import { MvFullscreen } from "../gl/fullscreen.ts";
import type { MvMeshBuffers } from "../gl/mesh.ts";
import type { MvProgram, MvUniformSource, MvValue } from "../gl/program.ts";
import type { MvPassState } from "../gl/state.ts";
import type { MvTextures } from "../gl/texture.ts";
import type { MvGlobals } from "../globals.ts";
import { pickVariant, type MvPass, type MvShaderLibrary, type MvVariant } from "../shaderProgram.ts";
import type { MvStats } from "../stats.ts";

/** WebGL's `TEXTURE_2D`. */
const TEXTURE_2D = 0x0de1;

/** The colours the draws of a frame write, as the game has them: the picture, how far out of focus each pixel is, and the brightness that glows. */
export const MV_COLOR_PICTURE = 0;
export const MV_COLOR_FOCUS = 1;
export const MV_COLOR_BRIGHTNESS = 2;

/** The picture a pass works on, as the game's programs name it; they read all of it (`_BlitScaleBias`). */
export const MV_BLIT_TEXTURE = "_BlitTexture";
const WHOLE = new Float32Array([1, 1, 0, 0]);

/** The size of a picture is the uniform of this name after the sampler's (`mvTexelSize`), and how much of it is read the one of this name. */
const TEXEL_SIZE = "_TexelSize";
const SCALE_OFFSET = "_ST";

/** The projection the meshes of the passes are drawn with: none, their vertices are where they show. */
const PROJECTION = "hlslcc_mtx4x4glstate_matrix_projection";
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

const NO_KEYWORDS: ReadonlySet<string> = new Set();

/** The state of a pass that names a property is the property's default: no material stands behind these passes. */
const stateNumber = (value: MvShaderStateValue): number => (typeof value === "object" ? value.value : value);

/** What post-processing uses of the renderer it works for. */
export interface MvPostHost {
    readonly gl: WebGL2RenderingContext;
    readonly stats: MvStats;
    readonly globals: MvGlobals;
    readonly shaders: MvShaderLibrary;
    readonly state: MvPassState;
    readonly bindings: MvBindings;
    readonly textures: MvTextures;
    /** The program of a variant, built the first time it is asked for; null for one that does not build. */
    program(pass: MvPass, variant: MvVariant): MvProgram | null;
    /** Has the program of a variant built ahead of its first draw. */
    warm(pass: MvPass, variant: MvVariant): void;
}

/** A picture a pass reads: its texture, and its size as a program is told it. */
interface Sampled {
    texture: WebGLTexture;
    target: number;
    texel: Float32Array | null;
}

/**
 * What the programs of the passes read. The game sets these for all programs at once and they
 * stay until set again, so here: what was last set by name, and for the rest what every program
 * of the game reads (`globals.ts`).
 */
export class MvPostSource implements MvUniformSource {
    private readonly globals: MvGlobals;
    private readonly values = new Map<string, MvValue>();
    private readonly samplers = new Map<string, Sampled>();

    constructor(globals: MvGlobals) {
        this.globals = globals;
        this.values.set("_BlitScaleBias", WHOLE);
        this.values.set(PROJECTION, IDENTITY);
    }

    /** Gives the uniform `name` a value. */
    set(name: string, value: MvValue): void {
        this.values.set(name, value);
    }

    /** Has the sampler `name` read `texture`, a 2D one unless `target` says otherwise; `texel` is its size (`mvTexelSize`), for a program that asks. */
    sample(name: string, texture: WebGLTexture, texel: Float32Array | null = null, target = TEXTURE_2D): void {
        const sampled = this.samplers.get(name);
        if (sampled) {
            sampled.texture = texture;
            sampled.target = target;
            sampled.texel = texel;
        } else {
            this.samplers.set(name, { texture, target, texel });
        }
    }

    /** Leaves the sampler `name` without a texture. */
    drop(name: string): void {
        this.samplers.delete(name);
    }

    value(name: string): MvValue | undefined {
        const own = this.values.get(name);
        if (own !== undefined) return own;
        if (name.endsWith(TEXEL_SIZE)) {
            const texel = this.samplers.get(name.slice(0, -TEXEL_SIZE.length))?.texel;
            if (texel) return texel;
        }
        // A picture that is set for all programs is read whole, as Unity has it.
        if (name.endsWith(SCALE_OFFSET) && this.samplers.has(name.slice(0, -SCALE_OFFSET.length))) return WHOLE;
        return this.globals.value(name);
    }

    texture(name: string, target: number): WebGLTexture | null {
        const sampled = this.samplers.get(name);
        return sampled && sampled.target === target ? sampled.texture : null;
    }
}

/** Draws the passes of post-processing, to whatever draws go to when it is asked. */
export class MvPostPainter {
    /** What the programs of the passes read; a value set here stays. */
    readonly source: MvPostSource;
    private readonly host: MvPostHost;
    private readonly fullscreen: MvFullscreen;

    constructor(host: MvPostHost) {
        this.host = host;
        this.source = new MvPostSource(host.globals);
        this.fullscreen = new MvFullscreen(host.gl);
    }

    /** The program of `pass` its `keywords` choose, built the first time; null where it does not build. */
    program(pass: MvPass, keywords: ReadonlySet<string> = NO_KEYWORDS): MvProgram | null {
        const variant = pickVariant(pass, keywords);
        return variant && this.host.program(pass, variant);
    }

    /** Has the program of `pass` its `keywords` choose built ahead of its first draw. */
    warm(pass: MvPass, keywords: ReadonlySet<string> = NO_KEYWORDS): void {
        const variant = pickVariant(pass, keywords);
        if (variant) this.host.warm(pass, variant);
    }

    private ready(pass: MvPass, keywords: ReadonlySet<string>): MvProgram | null {
        const { state, bindings, stats } = this.host;
        const program = this.program(pass, keywords);
        if (!program) return null;
        program.use(bindings);
        state.apply(pass.state, stateNumber);
        state.winding(false);
        program.apply(this.source, stats, bindings);
        return program;
    }

    /** Draws `pass` over all of what draws go to, with the program its `keywords` choose; nothing where that does not build. */
    draw(pass: MvPass, keywords: ReadonlySet<string> = NO_KEYWORDS): void {
        if (this.ready(pass, keywords)) this.fullscreen.draw();
    }

    /** Draws `mesh` with `pass`: its vertices are where they show. */
    drawMesh(pass: MvPass, mesh: MvMeshBuffers): void {
        const program = this.ready(pass, NO_KEYWORDS);
        if (program) mesh.draw(program);
    }

    /** To be called after anything was bound past what the draws know of: a texture or a buffer that was made, or changed. */
    forget(): void {
        this.host.bindings.forget();
    }

    dispose(): void {
        this.fullscreen.dispose();
    }
}
