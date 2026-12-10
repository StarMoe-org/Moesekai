/**
 * The game's shaders as the player draws with them, from their `shader-program` documents
 * (sekai-exporter `docs/spec/shader-program.md`).
 *
 * A material names its shader. That shader may hold no program of its own: its passes stand for
 * those of another shader (`UsePass`), which are looked up by name. The properties a material has
 * values for are those of the shader it names, whichever shader a pass comes from.
 *
 * The game draws a character in stages, and a pass says by its `LIGHTMODE` tag which stage it
 * belongs to. A pass holds one program for each combination of keywords it was built for; the
 * keywords a material and the player have switched on choose among them.
 *
 * Most shaders are assets of their own, found by their names. The shaders that only the effects
 * carry, those of the engine and of Unity's pipeline that the effects' bundles hold compiled
 * (`Universal Render Pipeline/Particles/Unlit`, `Mobile/Particles/Multiply`, ...), are members
 * of the effects' asset instead, which their materials name (`MvShaderLibrary.loadOwn`).
 */
import type { MvShaderDocument, MvShaderPass, MvShaderProperty, MvShaderState } from "@/types/mv";
import { unsupportedState } from "./gl/state.ts";
import type { MvStats } from "./stats.ts";

/**
 * The asset of a shader whose name does not give it (`mvShaderAssets`): of the shaders the
 * materials of the published models name and of those their passes stand for, the ones the game
 * keeps apart from the rest, and those outside its live shows that some effects use (`Sekai/Particles/…`,
 * `Sekai/Unlit/TextureColor`); and the shaders of post-processing, which no material names. Those
 * come with the game itself and not in a bundle it downloads, and their assets are named after
 * the paths the game loads them by.
 *
 * The particle shaders also have a pass of the stage `SekaiBlend`, which the player does not draw,
 * nor does the game in its videos: that stage is one of the game's other renderer
 * (`Sekai.Core.Rendering.SekaiRenderLoop.DrawBlend`, of its `SekaiRenderPipeline`, which draws
 * its tutorial and the shows outside the live videos), and the renderer of the live videos
 * (`Sekai.Rendering.SekaiRenderer`, with the features `OpaqueForward`, `Outline`,
 * `TransparentForward`, `MusicItem`, `Eyelash`, `SekaiCharacterOutlineFeature` and
 * `AfterPostProcess`, and the sub camera's with the reflections besides) draws only the stages
 * `SekaiShaderTag` names, `SekaiBlend` not among them. The shaders of the engine and of Unity's pipeline that
 * the effects' bundle carries compiled (`Universal Render Pipeline/Particles/Unlit`,
 * `Particles/Standard Unlit`, …) have no asset: where the effects' asset holds their documents,
 * they are read from there (`MvShaderLibrary.loadOwn`), and where it does not, as in its first
 * version, what they draw is left out.
 */
export const MV_SHADER_ASSETS: Readonly<Record<string, string>> = {
    "Hidden/Sekai/V2/UberPost": "player/shaders/sekaiuberpostv2",
    "Hidden/Sekai/PostEffect/Copy": "player/shaders/posteffect/hidden/copy",
    "Hidden/Sekai/V2/SekaiDepthOfField": "player/shaders/sekaidepthoffield",
    "Hidden/SekaiRP/PostEffect/Bloom": "player/shaders/rendering/bloom",
    "Hidden/CP/PostEffect/BoxBlur": "player/shaders/posteffect/boxblur",
    "Hidden/AfterPostProcess/FadeOutBlend": "player/shaders/fadeoutblend",
    "Sekai/Live/DrawStencil": "player/shaders/planarreflection/drawstencil",
    "Hidden/Sekai/SubpixelMorphologicalAntialiasing": "player/shaders/subpixelmorphologicalantialiasing",
    "Sekai/Live/Character/Eye-Base": "shader/live/characterbrushup/character-eye-base",
    "Sekai/Live/Character/Eye-Highlight": "shader/live/characterbrushup/character-eye-highlight",
    "Sekai/Live/Character/Toon-v3": "shader/live/characterbrushup/character-toon-v3",
    "Hidden/Sekai/Live/Character/Toon-v3": "shader/live/characterbrushup/hidden-character-toon-v3",
    "Sekai/Live/Character/Shadow-Directional": "shader/live/character-directionalshadow",
    "Sekai/Live/Brightness/SphereMap": "shader/extend_live/brightness-spheremap",
    "Sekai/Live/Default/ColorMap-Smoke": "shader/extend_live/default-colormap-smoke",
    "Sekai/Live/Default/Soft-Transparent": "shader/extend_live/default-soft-transparent",
    "Sekai/Live/Particle/ColorMap-Transparent": "shader/extend_live/particle-colormap-transparent",
    "Sekai/Live/Stage/LightMap-Cutout": "shader/extend_live/stage-lightmap-cutout",
    "Sekai/Live/Stage/LightMap-Emission": "shader/extend_live/stage-lightmap-emission",
    "Sekai/Live/Stage/LightMap-Transparent": "shader/extend_live/stage-lightmap-transparent",
    "Sandbox/Standard": "shader/sandbox/standard",
    "Sekai/Particles/Additive": "shader/particles/particle add",
    "Sekai/Particles/AlphaBlended": "shader/particles/particle alpha blend",
    "Sekai/Particles/Additive+AlphaBlend": "shader/particles/particle add + alpha blend",
    "Sekai/Unlit/TextureColor": "shader/unlit/texturecolorshader",
};

/** Where the game keeps the shaders of its live shows, the older and the newer. */
const SHADER_DIRECTORIES = ["shader/live", "shader/extend_live"];
const LIVE_SHADERS = "Sekai/Live/";
const HIDDEN_SHADERS = "Hidden/";

/**
 * The assets the shader `name` may be, the likelier first. A material names its shader by the
 * shader's own name, and an asset is named after where the game keeps it. The game names the
 * files of its live shaders after the shaders, `Sekai/Live/Stage/LightMap` as `stage-lightmap`
 * and one under `Hidden/` with `hidden-` before it, so the name gives the file though not its
 * directory; the shaders this does not hold for are listed (`MV_SHADER_ASSETS`). None for a
 * shader that is neither listed nor one of the live shows.
 */
export function mvShaderAssets(name: string): string[] {
    const listed = MV_SHADER_ASSETS[name];
    if (listed) return [listed];
    const hidden = name.startsWith(HIDDEN_SHADERS);
    const rest = hidden ? name.slice(HIDDEN_SHADERS.length) : name;
    if (!rest.startsWith(LIVE_SHADERS) || rest.length === LIVE_SHADERS.length) return [];
    const file = `${hidden ? "hidden-" : ""}${rest.slice(LIVE_SHADERS.length).toLowerCase().replaceAll("/", "-")}`;
    return SHADER_DIRECTORIES.map(directory => `${directory}/${file}`);
}

/** Unity's render queues by the names a shader may give them. */
const QUEUES: Readonly<Record<string, number>> = { BACKGROUND: 1000, GEOMETRY: 2000, ALPHATEST: 2450, GEOMETRYLAST: 2500, TRANSPARENT: 3000, OVERLAY: 4000 };

/** The queue of a material that stores none: Unity's `Geometry`. */
export const MV_QUEUE_DEFAULT = 2000;

/**
 * The render queue a shader's tags give its materials: the `Queue` tag, a name of Unity's with
 * or without a number added or taken away (`Transparent-1`). `Geometry` for a shader without the
 * tag, and for a tag that is neither.
 */
export function mvQueueOf(tags: Readonly<Record<string, string>>): number {
    for (const [name, value] of Object.entries(tags)) {
        if (name.toUpperCase() !== "QUEUE") continue;
        const match = /^([a-z]+)\s*(?:([+-])\s*(\d+))?$/i.exec(value.trim());
        const base = match ? QUEUES[match[1].toUpperCase()] : undefined;
        if (base === undefined) return MV_QUEUE_DEFAULT;
        return base + (match?.[2] ? Number(match[3]) * (match[2] === "-" ? -1 : 1) : 0);
    }
    return MV_QUEUE_DEFAULT;
}

/**
 * The stages a character is drawn in, as the `LIGHTMODE` tag of their passes in upper case: the
 * opaque picture, the outline around it, its mirror image on the floor, and what shows through
 * the hair (eyes, brows, lashes); and, after the transparent picture, the mirror image of what a
 * performer holds. A pass without the tag belongs to the first.
 */
export const MV_STAGE_BASE = "SRPDEFAULTUNLIT";
export const MV_STAGE_OUTLINE = "SEKAIOUTLINE";
export const MV_STAGE_REFLECTION = "SEKAIREFLECTION";
export const MV_STAGE_EYELASH = "SEKAIEYELASH";
export const MV_STAGE_TRANSPARENT_REFLECTION = "SEKAITRANSPARENTREFLECTION";
/**
 * The stages of what a performer holds while it is partly seen through (`components/musicItem.ts`):
 * the game draws them after the transparent picture, of the transparent materials, the picture
 * of each and then its outline (`SekaiMusicItemRendererFeature`).
 */
export const MV_STAGE_TRANSPARENT_BASE = "SEKAITRANSPARENTBASE";
export const MV_STAGE_TRANSPARENT_OUTLINE = "SEKAITRANSPARENTOUTLINE";
/** The stage of what a stage's own mirror shows (`MvRenderer.planar`): the passes the game's `PlanarReflectionPass` draws. */
export const MV_STAGE_REFLECTION_CASTER = "REFLECTIONCASTER";

/**
 * Passes the game's OpenGL ES build holds no program for, and the pass that is drawn in their
 * place. The outline of the newer character shader was built for the other graphics interfaces
 * only; the outline of the older one reads the same properties.
 */
const STAND_INS: Readonly<Record<string, string>> = {
    "Hidden/Sekai/Live/Character/Toon-v3/Outline": "Hidden/Sekai/Live/Character/Toon/OUTLINE",
};

/**
 * Shaders whose passes are drawn only where a stage has a mirror of its own: those that draw what
 * the mirror shows (`MV_STAGE_REFLECTION_CASTER`). Their document is large and of no use
 * elsewhere, so a pass that stands for one of theirs is left out until it is asked for
 * (`MvShaderLibrary.complete`).
 */
const DEFERRED: ReadonlySet<string> = new Set(["Hidden/Sekai/Live/Reflection"]);

/**
 * Shaders of materials the game's renderer for live shows draws nothing of: it draws the passes
 * that are tagged for one of its stages, or not at all. The passes of Unity's own lit shader are
 * tagged for the stages of Unity's renderer, and of them the effects' bundles hold only the one
 * that draws no colour (`DepthOnly`); those of the engine's `Standard` are tagged for the stages
 * of the engine's older renderer (`FORWARDBASE`, `FORWARDADD`, `DEFERRED`), which the game's
 * renderer draws in no build it ships. A few models carry such materials on meshes that were
 * never given a shader of the game. They are not read, whether a name or the effects' asset
 * gives them, and nothing is noted for them.
 */
export const MV_SHADERS_NOT_DRAWN: ReadonlySet<string> = new Set(["Universal Render Pipeline/Lit", "Standard"]);

/** The program type of OpenGL ES 3.0, the only one WebGL2 runs. */
const PROGRAM_GLES3 = 4;

/** One program of a pass and the keywords that choose it. */
export interface MvVariant {
    /** Names the program among all the programs of all shaders. */
    id: string;
    keywords: readonly string[];
    vertex: string;
    fragment: string;
}

/** A pass that has programs, whichever shader holds them. */
export interface MvPass {
    /** The shader that holds the pass, and the name of the pass in it. */
    shader: string;
    name: string;
    /** The stage the pass is drawn in: its `LIGHTMODE` tag in upper case. */
    stage: string;
    state: MvShaderState;
    variants: MvVariant[];
    /** Every keyword one of the variants names. */
    known: ReadonlySet<string>;
}

/** A shader ready to draw with. */
export interface MvShader {
    name: string;
    /** The render queue of a material of the shader that stores none (`mvQueueOf`). */
    queue: number;
    /** The properties of the shader, by name: their defaults stand in for what a material does not store. */
    properties: ReadonlyMap<string, MvShaderProperty>;
    /** The passes of the sub-shader the player uses, the first, in their order. */
    passes: MvPass[];
    /** The passes it stands for that are left out until asked for (`DEFERRED`), by the names a `UsePass` gives them. */
    deferred: string[];
}

/** The stage of a pass from its tags. Unity stores the names of some tags in upper case. */
function stageOf(tags: Record<string, string>): string {
    for (const [name, value] of Object.entries(tags)) {
        if (name.toUpperCase() === "LIGHTMODE") return value.toUpperCase();
    }
    return MV_STAGE_BASE;
}

/**
 * The passes of `document` that are its own, each sub-shader's in a list; its programs are named
 * after `origin`, which tells the document apart from others of the same name. A pass that is not
 * drawn but grabs the picture (`grab`, Unity's `GrabPass`) is not one of them. What of their state
 * is not applied is noted.
 */
function ownPasses(document: MvShaderDocument, origin: string, stats: MvStats): MvPass[][] {
    return document.sub_shaders.map(subShader => {
        const passes: MvPass[] = [];
        for (const pass of subShader.passes) {
            if (pass.kind !== "pass") continue;
            const variants: MvVariant[] = [];
            for (const program of pass.programs) {
                if (program.type !== PROGRAM_GLES3) continue;
                variants.push({
                    id: `${origin}#${program.vertex}#${program.fragment}`,
                    keywords: program.keywords.map(index => document.keywords[index]),
                    vertex: document.sources[program.vertex],
                    fragment: document.sources[program.fragment],
                });
            }
            for (const what of unsupportedState(pass.state)) stats.note("pass state", `${document.name}/${pass.name}: ${what}`);
            passes.push({
                shader: document.name, name: pass.name, stage: stageOf(pass.tags), state: pass.state, variants,
                known: new Set(variants.flatMap(variant => variant.keywords)),
            });
        }
        return passes;
    });
}

/**
 * The program of `pass` for the keywords that are switched on: the one built for exactly those of
 * them the pass knows, or else the one built for the most of them. Null for a pass without programs.
 */
export function pickVariant(pass: MvPass, keywords: ReadonlySet<string>): MvVariant | null {
    let wanted = 0;
    for (const keyword of keywords) if (pass.known.has(keyword)) wanted++;
    let best: MvVariant | null = null;
    for (const variant of pass.variants) {
        if (!variant.keywords.every(keyword => keywords.has(keyword))) continue;
        if (variant.keywords.length === wanted) return variant;
        if (!best || variant.keywords.length > best.keywords.length) best = variant;
    }
    return best;
}

/** The shaders of a player, read once each. */
export class MvShaderLibrary {
    private readonly read: (asset: string) => Promise<MvShaderDocument | null>;
    private readonly stats: MvStats;
    private readonly documents = new Map<string, Promise<MvShaderDocument | null>>();
    private readonly own = new Map<MvShaderDocument, MvPass[][]>();
    private readonly shaders = new Map<string, Promise<MvShader | null>>();
    /** The shaders whose documents are their own (`loadOwn`), by where those are. */
    private readonly ownShaders = new Map<string, Promise<MvShader | null>>();

    /** `read` gives the document of a `shader-program` asset, or null when it is not published. */
    constructor(read: (asset: string) => Promise<MvShaderDocument | null>, stats: MvStats) {
        this.read = read;
        this.stats = stats;
    }

    /** The document of the shader `name`; null, and a note, when the player knows no asset for it or none of them is published. */
    private document(name: string): Promise<MvShaderDocument | null> {
        let pending = this.documents.get(name);
        if (!pending) {
            pending = this.find(name).then(document => {
                if (!document) this.stats.note("shader", name);
                return document;
            });
            pending.catch(() => this.documents.delete(name));
            this.documents.set(name, pending);
        }
        return pending;
    }

    /** The first of the assets the shader `name` may be that is published and holds that shader. */
    private async find(name: string): Promise<MvShaderDocument | null> {
        for (const asset of mvShaderAssets(name)) {
            const document = await this.read(asset);
            if (document?.name === name) return document;
        }
        return null;
    }

    /** The own passes of a document, made once; `origin` names its programs (`ownPasses`). */
    private passes(document: MvShaderDocument, origin = document.name): MvPass[][] {
        let passes = this.own.get(document);
        if (!passes) this.own.set(document, passes = ownPasses(document, origin, this.stats));
        return passes;
    }

    /**
     * The pass named `<shader>/<pass>`, the name of the pass in any case: what a `UsePass` stands
     * for. Null, and a note, when the shader has no document or no such pass; null without a note
     * for a pass of a shader the player does not draw with.
     */
    private async named(use: string): Promise<MvPass | null> {
        const cut = use.lastIndexOf("/");
        const document = await this.document(use.slice(0, cut));
        if (!document) return null;
        const wanted = use.slice(cut + 1).toUpperCase();
        for (const passes of this.passes(document)) {
            const found = passes.find(pass => pass.name.toUpperCase() === wanted);
            if (found) return this.drawable(found);
        }
        this.stats.note("shader pass", use);
        return null;
    }

    /** `pass`, or the pass drawn in its place when the build holds no program for it. */
    private async drawable(pass: MvPass): Promise<MvPass> {
        const standIn = pass.variants.length === 0 ? STAND_INS[`${pass.shader}/${pass.name}`] : undefined;
        return (standIn ? await this.named(standIn) : null) ?? pass;
    }

    private async resolve(name: string): Promise<MvShader | null> {
        const document = await this.document(name);
        return document && this.shaderOf(document, document.name);
    }

    /** The shader of `document`, whose programs are named after `origin`. */
    private async shaderOf(document: MvShaderDocument, origin: string): Promise<MvShader> {
        const first: MvShaderPass[] = document.sub_shaders[0]?.passes ?? [];
        const own = this.passes(document, origin)[0] ?? [];
        const passes: MvPass[] = [], deferred: string[] = [];
        let next = 0;
        for (const pass of first) {
            if (pass.kind === "pass") passes.push(await this.drawable(own[next++]));
            else if (pass.kind === "use") {
                if (DEFERRED.has(pass.use.slice(0, pass.use.lastIndexOf("/")))) {
                    deferred.push(pass.use);
                    continue;
                }
                const found = await this.named(pass.use);
                if (found) passes.push(found);
            }
        }
        return {
            name: document.name, queue: mvQueueOf(document.sub_shaders[0]?.tags ?? {}),
            properties: new Map(document.properties.map(property => [property.name, property])), passes, deferred,
        };
    }

    /**
     * Gives `shader` the passes it stands for that were left out (`MvShader.deferred`), after
     * the others. One that cannot be read is noted, as any pass a shader stands for.
     */
    async complete(shader: MvShader): Promise<void> {
        while (shader.deferred.length > 0) {
            const use = shader.deferred.shift() as string;
            const found = await this.named(use);
            if (found) shader.passes.push(found);
        }
    }

    /**
     * The shader `name`. Null when it cannot be drawn with: the player knows no asset for it, or
     * none that is published. A pass that stands for one of a shader without a document is
     * left out; both are noted. Null as well, without a note, for a shader the game does not
     * draw with either (`MV_SHADERS_NOT_DRAWN`).
     */
    load(name: string): Promise<MvShader | null> {
        let pending = this.shaders.get(name);
        if (!pending) {
            pending = MV_SHADERS_NOT_DRAWN.has(name) ? Promise.resolve(null) : this.resolve(name);
            pending.catch(() => this.shaders.delete(name));
            this.shaders.set(name, pending);
        }
        return pending;
    }

    /**
     * The shader `name` whose document is its own rather than found by its name: one that only
     * the effects carry, whose document is a member of their asset. `origin` says where the
     * document is, the asset and the member: documents of one name in two places are two shaders,
     * whose programs are built apart. `read` gives the document; where it gives none, or one of
     * another shader, the shader is null and noted. Null without reading it for a shader the game
     * does not draw with (`MV_SHADERS_NOT_DRAWN`). A pass it stands for of another shader is
     * found by that shader's name, as for any shader.
     */
    loadOwn(name: string, origin: string, read: () => Promise<MvShaderDocument | null>): Promise<MvShader | null> {
        let pending = this.ownShaders.get(origin);
        if (!pending) {
            pending = MV_SHADERS_NOT_DRAWN.has(name) ? Promise.resolve(null) : read().then(document => {
                if (document?.name === name) return this.shaderOf(document, origin);
                this.stats.note("shader", `${name} (${origin})`);
                return null;
            });
            pending.catch(() => this.ownShaders.delete(origin));
            this.ownShaders.set(origin, pending);
        }
        return pending;
    }
}

/** Where the shaders a model file's asset holds are: the asset, and the document of its member `shader/<n>`. */
export interface MvOwnShaders {
    asset: string;
    ownShader(n: number): Promise<MvShaderDocument | null>;
}

/**
 * The shader of a material of a model file: one only the effects carry is read from the member of
 * their asset the material names (`shaderProgram`), any other by its name (`shader`).
 */
export function mvMaterialShader(shaders: MvShaderLibrary, material: { shader?: string; shaderProgram?: number }, file: MvOwnShaders): Promise<MvShader | null> {
    const own = material.shaderProgram;
    const name = material.shader ?? "";
    return typeof own === "number" ? shaders.loadOwn(name, `${file.asset}#shader/${own}`, () => file.ownShader(own)) : shaders.load(name);
}

/** The first pass of `shader` that is drawn in `stage`; null when it has none. */
export function passOf(shader: MvShader, stage: string): MvPass | null {
    return shader.passes.find(pass => pass.stage === stage) ?? null;
}
