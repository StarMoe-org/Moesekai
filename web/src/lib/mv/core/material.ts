/**
 * The rules by which the game dresses the materials of a character: what kind a material is, when
 * it is drawn and how it uses the stencil buffer, and how the master data writes a colour.
 */

/** A colour as the game holds it: red, green, blue and alpha, used as stored. */
export type MvColor = readonly [number, number, number, number];

/** A colour code of the master data, `#rrggbb` or `#rrggbbaa`, as a colour; null for anything else. */
export function colorOfCode(code: string): MvColor | null {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(code.trim());
    if (!match) return null;
    return [parseInt(match[1], 16) / 255, parseInt(match[2], 16) / 255, parseInt(match[3], 16) / 255, match[4] === undefined ? 1 : parseInt(match[4], 16) / 255];
}

/** The kinds of materials the game tells apart, by the name of the material, in the order of the game's numbers for them. */
export const MV_MATERIAL_TYPES = ["Face", "Eye", "Eyebrow", "Eyelash", "EyeHighlight", "Hair", "Body", "Acc", "Other"] as const;

export type MvMaterialType = (typeof MV_MATERIAL_TYPES)[number];

const MATERIAL_TYPES: Readonly<Record<string, MvMaterialType>> = {
    mtl_chr_00: "Face",
    mtl_chr_eye_00: "Eye",
    mtl_chr_eyebrow_00: "Eyebrow",
    mtl_chr_eyelash_00: "Eyelash",
    mtl_chr_ehl_00: "EyeHighlight",
    mtl_chr_hair_00: "Hair",
};

/** The kind of the material named `name`. */
export function materialType(name: string): MvMaterialType {
    const lower = name.toLowerCase();
    return MATERIAL_TYPES[lower] ?? (/mtl_bdy_[0-9]+/.test(lower) ? "Body" : /mtl_chr_acc_[0-9]+/.test(lower) ? "Acc" : "Other");
}

/** One use of the stencil buffer: the reference, the two masks, the comparison and what a pixel that is drawn does (Unity's numbers). */
export interface MvStencilUse {
    reference: number;
    readMask: number;
    writeMask: number;
    comparison: number;
    pass: number;
}

/** Unity's numbers of the comparisons and operations the game uses here. */
const COMPARE_DISABLED = 0, COMPARE_EQUAL = 3, COMPARE_ALWAYS = 8;
const OPERATION_ZERO = 1, OPERATION_REPLACE = 2;
/** The operation that leaves the stencil buffer as it is: what the game sets for a pixel that fails a test. */
export const MV_STENCIL_KEEP = 0;

/**
 * When a material of `type` is drawn (Unity's render queue, lower first) and how it uses the
 * stencil buffer, in the opaque stage (`base`) and in the stage that draws through the hair
 * (`overlay`), for the character at `place` on the stage.
 *
 * Eyes, brows and lashes mark the character's bit where they are seen; the hair, drawn last,
 * clears every bit but that one; the overlay then draws where the bit still stands and clears
 * it. Everything else clears all bits.
 *
 * The buffer has eight bits, and the game takes none back for a place from 8 on: such a
 * character marks nothing, so its hair clears every bit, and its overlay is drawn wherever its
 * eyes, brows and lashes are, over whatever stands before them. The game keeps a large cast
 * within the eight by numbering the performers a track puts on the stage anew
 * (`core/tracks.ts`).
 */
export function stencilSetup(type: MvMaterialType, place: number): { queue: number; base: MvStencilUse; overlay: MvStencilUse } {
    const bit = (1 << place) & 255;
    if (type === "Eye" || type === "Eyebrow" || type === "Eyelash") {
        return {
            queue: type === "Eye" ? 2002 : 2001,
            base: { reference: 255, readMask: 255, writeMask: bit, comparison: COMPARE_ALWAYS, pass: OPERATION_REPLACE },
            overlay: { reference: bit, readMask: bit, writeMask: bit, comparison: COMPARE_EQUAL, pass: OPERATION_ZERO },
        };
    }
    return {
        queue: type === "Hair" ? 2451 : 2000,
        base: { reference: 0, readMask: 255, writeMask: type === "Hair" ? ~bit & 255 : 255, comparison: COMPARE_ALWAYS, pass: OPERATION_REPLACE },
        overlay: { reference: 0, readMask: 255, writeMask: 255, comparison: COMPARE_DISABLED, pass: MV_STENCIL_KEEP },
    };
}

/** A material an object of a timeline's document stores: its shader and textures as objects of that document, and its values. */
export interface MvTimelineMaterial {
    /** The object that is the shader; -1 for none. */
    shader: number;
    keywords: string[];
    renderQueue: number;
    floats: Record<string, number>;
    ints: Record<string, number>;
    colors: Record<string, number[]>;
    /** The textures by property: the object that is the texture (-1 for none) and its tiling. */
    textures: Record<string, { object: number; scale: [number, number]; offset: [number, number] }>;
}

const referenceOf = (value: unknown): number => {
    const reference = (value as { $ref?: unknown } | null | undefined)?.$ref;
    return typeof reference === "number" ? reference : -1;
};

/** The pairs of a saved property list (`[name, value]`), as Unity's serialized maps are written. */
function pairs(value: unknown): Array<[string, unknown]> {
    return Array.isArray(value) ? value.filter((pair): pair is [string, unknown] => Array.isArray(pair) && typeof pair[0] === "string") : [];
}

/** Reads the fields of a `Material` object of a timeline's document. */
export function readTimelineMaterial(fields: Readonly<Record<string, unknown>>): MvTimelineMaterial {
    const saved = (fields.m_SavedProperties ?? {}) as Record<string, unknown>;
    const material: MvTimelineMaterial = {
        shader: referenceOf(fields.m_Shader),
        keywords: Array.isArray(fields.m_ValidKeywords) ? fields.m_ValidKeywords.filter((keyword): keyword is string => typeof keyword === "string") : [],
        renderQueue: typeof fields.m_CustomRenderQueue === "number" ? fields.m_CustomRenderQueue : -1,
        floats: {}, ints: {}, colors: {}, textures: {},
    };
    for (const [name, value] of pairs(saved.m_Floats)) if (typeof value === "number") material.floats[name] = value;
    for (const [name, value] of pairs(saved.m_Ints)) if (typeof value === "number") material.ints[name] = value;
    for (const [name, value] of pairs(saved.m_Colors)) {
        const color = (value ?? {}) as Record<string, unknown>;
        material.colors[name] = ["r", "g", "b", "a"].map(channel => (typeof color[channel] === "number" ? color[channel] as number : 0));
    }
    for (const [name, value] of pairs(saved.m_TexEnvs)) {
        const slot = (value ?? {}) as { m_Texture?: unknown; m_Scale?: { x?: unknown; y?: unknown }; m_Offset?: { x?: unknown; y?: unknown } };
        const at = (vector: { x?: unknown; y?: unknown } | undefined, fallback: number): [number, number] => [
            typeof vector?.x === "number" ? vector.x : fallback, typeof vector?.y === "number" ? vector.y : fallback,
        ];
        material.textures[name] = { object: referenceOf(slot.m_Texture), scale: at(slot.m_Scale, 1), offset: at(slot.m_Offset, 0) };
    }
    return material;
}
