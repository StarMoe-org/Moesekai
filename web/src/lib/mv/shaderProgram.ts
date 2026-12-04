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
 */
import type { MvShaderDocument, MvShaderPass, MvShaderProperty, MvShaderState } from "@/types/mv";
import { unsupportedState } from "./gl/state.ts";
import type { MvStats } from "./stats.ts";

/**
 * The asset of each shader a character model's materials name, and of the shaders their passes
 * stand for. A material names its shader by the shader's own name, and an asset is named after
 * where the game keeps it, so the one does not give the other; these are all the shaders the
 * materials of the published character models use.
 */
export const MV_SHADER_ASSETS: Readonly<Record<string, string>> = {
    "Sekai/Live/Accessory/Toon": "shader/live/accessory-toon",
    "Sekai/Live/Character/Toon": "shader/live/character-toon",
    "Sekai/Live/Character/Eye-Base": "shader/live/characterbrushup/character-eye-base",
    "Sekai/Live/Character/Eye-Highlight": "shader/live/characterbrushup/character-eye-highlight",
    "Sekai/Live/Character/Toon-v3": "shader/live/characterbrushup/character-toon-v3",
    "Hidden/Sekai/Live/Character/Toon-v3": "shader/live/characterbrushup/hidden-character-toon-v3",
    "Hidden/Sekai/Live/Accessory/Toon": "shader/live/hidden-accessory-toon",
    "Hidden/Sekai/Live/Character/Toon": "shader/live/hidden-character-toon",
};

/**
 * The stages a character is drawn in, as the `LIGHTMODE` tag of their passes in upper case: the
 * opaque picture, the outline around it, and what shows through the hair (eyes, brows, lashes).
 * A pass without the tag belongs to the first.
 */
export const MV_STAGE_BASE = "SRPDEFAULTUNLIT";
export const MV_STAGE_OUTLINE = "SEKAIOUTLINE";
export const MV_STAGE_EYELASH = "SEKAIEYELASH";

/**
 * Passes the game's OpenGL ES build holds no program for, and the pass that is drawn in their
 * place. The outline of the newer character shader was built for the other graphics interfaces
 * only; the outline of the older one reads the same properties.
 */
const STAND_INS: Readonly<Record<string, string>> = {
    "Hidden/Sekai/Live/Character/Toon-v3/Outline": "Hidden/Sekai/Live/Character/Toon/OUTLINE",
};

/**
 * Shaders whose passes the player has no stage for: those that draw a character's mirror image on
 * the floor of a stage. A pass that stands for one of theirs is left out, and their documents are
 * not read.
 */
const UNDRAWN: ReadonlySet<string> = new Set(["Hidden/Sekai/Live/Reflection"]);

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
    /** The properties of the shader, by name: their defaults stand in for what a material does not store. */
    properties: ReadonlyMap<string, MvShaderProperty>;
    /** The passes of the sub-shader the player uses, the first, in their order. */
    passes: MvPass[];
}

/** The stage of a pass from its tags. Unity stores the names of some tags in upper case. */
function stageOf(tags: Record<string, string>): string {
    for (const [name, value] of Object.entries(tags)) {
        if (name.toUpperCase() === "LIGHTMODE") return value.toUpperCase();
    }
    return MV_STAGE_BASE;
}

/** The passes of `document` that are its own, each sub-shader's in a list. What of their state is not applied is noted. */
function ownPasses(document: MvShaderDocument, stats: MvStats): MvPass[][] {
    return document.sub_shaders.map(subShader => {
        const passes: MvPass[] = [];
        for (const pass of subShader.passes) {
            if (pass.kind !== "pass") continue;
            const variants: MvVariant[] = [];
            for (const program of pass.programs) {
                if (program.type !== PROGRAM_GLES3) continue;
                variants.push({
                    id: `${document.name}#${program.vertex}#${program.fragment}`,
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

    /** `read` gives the document of a `shader-program` asset, or null when it is not published. */
    constructor(read: (asset: string) => Promise<MvShaderDocument | null>, stats: MvStats) {
        this.read = read;
        this.stats = stats;
    }

    /** The document of the shader `name`; null, and a note, when the player knows no asset for it or it is not published. */
    private document(name: string): Promise<MvShaderDocument | null> {
        let pending = this.documents.get(name);
        if (!pending) {
            const asset = MV_SHADER_ASSETS[name];
            pending = asset ? this.read(asset) : Promise.resolve(null);
            pending = pending.then(document => {
                if (!document) this.stats.note("shader", name);
                return document;
            });
            pending.catch(() => this.documents.delete(name));
            this.documents.set(name, pending);
        }
        return pending;
    }

    /** The own passes of a document, made once. */
    private passes(document: MvShaderDocument): MvPass[][] {
        let passes = this.own.get(document);
        if (!passes) this.own.set(document, passes = ownPasses(document, this.stats));
        return passes;
    }

    /**
     * The pass named `<shader>/<pass>`, the name of the pass in any case: what a `UsePass` stands
     * for. Null, and a note, when the shader has no document or no such pass; null without a note
     * for a pass of a shader the player does not draw with.
     */
    private async named(use: string): Promise<MvPass | null> {
        const cut = use.lastIndexOf("/");
        if (UNDRAWN.has(use.slice(0, cut))) return null;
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
        if (!document) return null;
        const first: MvShaderPass[] = document.sub_shaders[0]?.passes ?? [];
        const own = this.passes(document)[0] ?? [];
        const passes: MvPass[] = [];
        let next = 0;
        for (const pass of first) {
            if (pass.kind === "pass") passes.push(await this.drawable(own[next++]));
            else if (pass.kind === "use") {
                const found = await this.named(pass.use);
                if (found) passes.push(found);
            }
        }
        return { name: document.name, properties: new Map(document.properties.map(property => [property.name, property])), passes };
    }

    /**
     * The shader `name`. Null when it cannot be drawn with: the player knows no asset for it, or
     * the asset is not published. A pass that stands for one of a shader without a document is
     * left out; both are noted.
     */
    load(name: string): Promise<MvShader | null> {
        let pending = this.shaders.get(name);
        if (!pending) {
            pending = this.resolve(name);
            pending.catch(() => this.shaders.delete(name));
            this.shaders.set(name, pending);
        }
        return pending;
    }
}

/** The first pass of `shader` that is drawn in `stage`; null when it has none. */
export function passOf(shader: MvShader, stage: string): MvPass | null {
    return shader.passes.find(pass => pass.stage === stage) ?? null;
}
