/**
 * A material of a model file as the player draws with it: the values its file stores, and what
 * the game sets on it while a video plays; and what a renderer has of the properties of its
 * materials for itself.
 */
import { materialType, type MvMaterialType } from "./core/material.ts";
import type { MvUniformSource, MvValue } from "./gl/program.ts";
import { logicalBlend } from "./gl/state.ts";
import type { MvSampler, MvTexture } from "./gl/texture.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvShader } from "./shaderProgram.ts";
import type { MvShaderStateValue } from "@/types/mv";

/** The Unity side of a material of a model file (`extras.unity`). */
export interface MvStoredMaterial {
    shader?: string;
    /**
     * For a shader only the effects carry: the member `shader/<n>` of their asset that holds its
     * document (`MvPublication.ownShader`). Absent for a shader that is found by its name.
     */
    shaderProgram?: number;
    keywords?: { valid?: string[] };
    textures?: Record<string, { texture?: number | null; scale?: [number, number]; offset?: [number, number] }>;
    floats?: Record<string, number>;
    ints?: Record<string, number>;
    colors?: Record<string, number[]>;
    /** The render queue the material stores; below 0 for one that leaves it to its shader. */
    renderQueue?: number;
}

/** The JSON of a model file, as far as its textures go. */
export interface MvTexturedJson {
    textures?: Array<{ source?: number; sampler?: number }>;
    samplers?: MvSampler[];
}

/**
 * A texture, or what gives the texture to read when a draw asks for it: the picture of the frame
 * before is another texture in every frame.
 */
export type MvTextureSource = WebGLTexture | (() => WebGLTexture);

/**
 * What one renderer has of the properties of its materials for itself, whichever of them draws.
 * Several renderers may share a material, and the game changes it for one of them in two ways.
 * An animation writes into the property block of the renderer. A script asks the renderer for
 * its materials, which gives the renderer copies of its own from then on, and writes into those.
 * A program reads what the block holds first, then what the copies hold, then the material.
 */
export class MvMaterialOverrides {
    private readonly animated = new Map<string, MvValue>();
    private readonly own = new Map<string, MvValue>();
    private readonly textures = new Map<string, MvTextureSource>();

    /** The value the renderer has for the property `name`; undefined where it has the material's. */
    value(name: string): MvValue | undefined {
        const animated = this.animated.get(name);
        return animated !== undefined ? animated : this.own.get(name);
    }

    /** Sets a property as a script does: on the renderer's own copies of its materials. */
    set(name: string, value: MvValue): void {
        this.own.set(name, value);
    }

    /** Sets a property as an animation does: in the property block of the renderer. */
    animate(name: string, value: MvValue): void {
        this.animated.set(name, value);
    }

    /**
     * The four numbers of a property an animation writes one by one. The first time they are
     * `initial`, what the renderer has for the property then; numbers that lacks are 0.
     */
    vector(name: string, initial: MvValue | undefined): Float32Array {
        const known = this.animated.get(name);
        if (known instanceof Float32Array && known.length === 4) return known;
        const vector = new Float32Array(4);
        if (typeof initial === "number") vector[0] = initial;
        else if (initial) for (let i = 0; i < 4 && i < initial.length; i++) vector[i] = initial[i];
        this.animated.set(name, vector);
        return vector;
    }

    /** The texture the renderer has for the property `name`, as it is when asked; undefined where it has the material's. */
    texture(name: string): WebGLTexture | undefined {
        const texture = this.textures.get(name);
        return typeof texture === "function" ? texture() : texture;
    }

    /** Gives the renderer's own copies of its materials a texture, as a script does; null gives the material's back. */
    setTexture(name: string, texture: MvTextureSource | null): void {
        if (texture) this.textures.set(name, texture);
        else this.textures.delete(name);
    }
}

const UNIT_TILING: readonly number[] = [1, 1, 0, 0];
const TILING = "_ST";

/**
 * One material and everything a program reads through it: what the game set on it, what its file
 * stores, what its shader declares, and what is set for all shaders, in that order. The matrices
 * of the primitive that is drawn are not the material's (`MvDraw`).
 */
export class MvMaterial implements MvUniformSource {
    readonly name: string;
    /** The kind of the material among those of a character, by its name. */
    readonly type: MvMaterialType;
    readonly shader: MvShader;
    /** Unity's render queue: the lower is drawn first. The material's own where it stores one, or else its shader's. */
    queue: number;
    /** Counts the changes of the keywords, for whoever keeps what follows from them. */
    revision = 0;
    private readonly switched = new Set<string>();
    /** The render queue the material stores; below 0 where it leaves it to its shader. */
    private readonly storedQueue: number;
    private readonly renderer: MvRenderer;
    private readonly values = new Map<string, MvValue>();
    private readonly textures = new Map<string, { texture: MvTexture | null; tiling: number[] }>();

    constructor(renderer: MvRenderer, name: string, shader: MvShader, stored: MvStoredMaterial, textures: Array<MvTexture | null>) {
        this.renderer = renderer;
        this.name = name;
        this.type = materialType(name);
        this.shader = shader;
        this.storedQueue = stored.renderQueue ?? -1;
        this.queue = this.storedQueue >= 0 ? this.storedQueue : shader.queue;
        for (const keyword of stored.keywords?.valid ?? []) this.switched.add(keyword);
        for (const [property, color] of Object.entries(stored.colors ?? {})) this.values.set(property, color);
        for (const [property, value] of Object.entries(stored.ints ?? {})) this.values.set(property, value);
        for (const [property, value] of Object.entries(stored.floats ?? {})) this.values.set(property, value);
        for (const [property, slot] of Object.entries(stored.textures ?? {})) {
            this.textures.set(property, {
                texture: slot.texture == null ? null : textures[slot.texture] ?? null,
                tiling: [...(slot.scale ?? [1, 1]), ...(slot.offset ?? [0, 0])],
            });
        }
        // A blend operation a property gives is known here; one OpenGL ES does not have is drawn as an addition.
        const number = (value: MvShaderStateValue): number => (typeof value === "object" ? this.number(value.property) : value);
        for (const pass of shader.passes) {
            if (logicalBlend(pass.state, number)) renderer.stats.note("pass state", `${shader.name}/${pass.name}: blend operation`);
        }
    }

    /**
     * A material of `shader` with all of this one: what was set on it and what its file stores, its
     * textures with their scale and offset, its keywords, and the queue it stores, which leaves a
     * material that stores none the queue of its new shader. Unity's `CopyPropertiesFromMaterial`
     * into a material made for another shader, as the game's scripts swap the materials of a mesh.
     */
    copy(shader: MvShader): MvMaterial {
        const copy = new MvMaterial(this.renderer, this.name, shader, { renderQueue: this.storedQueue }, []);
        for (const [property, value] of this.values) copy.values.set(property, typeof value === "number" ? value : Array.from(value));
        for (const [property, slot] of this.textures) copy.textures.set(property, { texture: slot.texture, tiling: [...slot.tiling] });
        for (const keyword of this.switched) copy.switched.add(keyword);
        return copy;
    }

    /** Sets a property, as a script of the game does. */
    set(property: string, value: MvValue): void {
        this.values.set(property, value);
    }

    /** The keywords that are switched on for the material. */
    get keywords(): ReadonlySet<string> {
        return this.switched;
    }

    /** Switches a keyword on or off. */
    keyword(name: string, on: boolean): void {
        if (this.switched.has(name) === on) return;
        if (on) this.switched.add(name);
        else this.switched.delete(name);
        this.revision++;
    }

    value(name: string): MvValue | undefined {
        const set = this.values.get(name);
        if (set !== undefined) return set;
        if (name.endsWith(TILING)) {
            // The scale and offset of a texture property.
            const property = name.slice(0, -TILING.length);
            const slot = this.textures.get(property);
            if (slot) return slot.tiling;
            if (this.shader.properties.get(property)?.texture) return UNIT_TILING;
        }
        return this.shader.properties.get(name)?.default ?? this.renderer.globals.value(name);
    }

    /** The value of a property a pass state names: a number. */
    number(name: string): number {
        const value = this.value(name);
        return typeof value === "number" ? value : value?.[0] ?? 0;
    }

    /** Moves a texture across its surface: Unity's `SetTextureOffset`. */
    offset(property: string, x: number, y: number): void {
        let slot = this.textures.get(property);
        if (!slot) this.textures.set(property, slot = { texture: null, tiling: [1, 1, 0, 0] });
        slot.tiling[2] = x;
        slot.tiling[3] = y;
    }

    /** Gives a texture property another texture, or none: Unity's `SetTexture`. Its scale and offset stay. */
    setTexture(property: string, texture: MvTexture | null): void {
        const slot = this.textures.get(property);
        if (slot) slot.texture = texture;
        else this.textures.set(property, { texture, tiling: [1, 1, 0, 0] });
    }

    texture(name: string, target: number): WebGLTexture | null {
        if (target !== this.renderer.gl.TEXTURE_2D) return null;
        const texture = this.textures.get(name)?.texture;
        if (texture) return texture.handle;
        // A material without the texture reads the one its shader names for the property; where the shader has no such
        // property, the one set for all shaders, and grey where none is.
        const property = this.shader.properties.get(name);
        if (!property) {
            const global = this.renderer.globals.texture(name);
            if (global) return global;
            this.renderer.stats.note("sampler", name);
        }
        return this.renderer.textures.named(property?.texture?.name ?? "");
    }
}
