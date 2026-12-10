/**
 * Unity's sprite masks (`SpriteMask`) and how a renderer is drawn by them (`maskInteraction`), as
 * far as that does not depend on the scene.
 *
 * A mask draws its sprite into the stencil buffer alone: where the sprite's mesh covers the
 * screen and the alpha of its texture there is not below the mask's cutoff (`m_MaskAlphaCutoff`,
 * the `_Cutoff` of the engine's `Sprites-Mask`, which discards what is below it). A renderer
 * visible inside the masks (`m_MaskInteraction` 1) is then drawn only where a mask was, one
 * visible outside them (2) only where none was. A mask whose custom range is off, as every mask of
 * the game's effects is, acts on every renderer of the scene that the masks act on, whatever its
 * sorting; so every mask the camera draws marks the stencil before the transparent picture, and
 * the renderers it acts on test it there.
 *
 * Unity counts the masks a pixel is inside of in the stencil buffer; one bit stands for "inside
 * any" here, the eighth (`MV_MASK_BIT`), which the characters' eyes use in the opaque picture
 * (`core/material.ts`) and nothing reads after it: it is cleared before the masks mark it.
 *
 * A mask's sprite is an object of the effects' document (sekai-exporter
 * `docs/spec/music-video-effect.md`: a `Sprite` has all its stored fields): its mesh is that of its
 * render data (`m_RD`), the places of its vertices in the units of the scene round its pivot, and
 * its texture an image of the document. Unity works the texture's coordinates out from the places
 * and the sprite's `uvTransform` (the pixels a unit, and where its pivot lies in the texture, along
 * each axis), whatever the vertex data stores of them.
 *
 * The same sprites are the frames of a particle system's texture sheet in its mode of sprites
 * (`spriteTextureRect`, `core/particles.ts`) and what a `SpriteRenderer` draws (`spriteRenderers.ts`).
 */

/** Unity's `SpriteMaskInteraction`. */
export const MV_MASK_NONE = 0;
export const MV_MASK_INSIDE = 1;
export const MV_MASK_OUTSIDE = 2;

/** The bit of the stencil buffer the masks mark. */
export const MV_MASK_BIT = 0x80;

/** Unity's numbers of the comparisons and operations the masks use. */
const COMPARE_EQUAL = 3, COMPARE_ALWAYS = 8;
const OPERATION_KEEP = 0, OPERATION_REPLACE = 2;

/** How a draw uses the stencil buffer: as a pass state stores it (`MvShaderState.stencil`), all faces alike. */
export interface MvMaskStencil {
    readonly reference: number;
    readonly readMask: number;
    readonly writeMask: number;
    readonly comparison: number;
    readonly pass: number;
}

/** How a mask marks the stencil buffer. */
export const MV_MASK_WRITE: MvMaskStencil = { reference: MV_MASK_BIT, readMask: MV_MASK_BIT, writeMask: MV_MASK_BIT, comparison: COMPARE_ALWAYS, pass: OPERATION_REPLACE };

/** How a renderer of the mask interaction `interaction` tests the stencil buffer; null for one the masks do not act on. */
export function maskTest(interaction: number): MvMaskStencil | null {
    if (interaction === MV_MASK_INSIDE) return { reference: MV_MASK_BIT, readMask: MV_MASK_BIT, writeMask: 0, comparison: COMPARE_EQUAL, pass: OPERATION_KEEP };
    if (interaction === MV_MASK_OUTSIDE) return { reference: 0, readMask: MV_MASK_BIT, writeMask: 0, comparison: COMPARE_EQUAL, pass: OPERATION_KEEP };
    return null;
}

/**
 * Whether a renderer of the mask interaction `interaction` is drawn in what a stage's mirror shows
 * (`PlanarReflectionPass`). That pass draws the renderers' `ReflectionCaster` passes alone, which
 * the engine's `Sprites-Mask` has none of, so no mask marks the stencil of the mirror's picture:
 * it holds what the game's `Sekai/Live/DrawStencil` wrote, 1 where the mirror is and 0 elsewhere.
 * Unity tests a renderer the masks act on against the stencil by a state of its own in place of
 * the pass's, taken here to be the engine's (reference 1; inside the masks where it is no more than
 * the stencil, outside them where it is more): in the mirror, one drawn inside the masks is drawn
 * where the mirror is, as a renderer the masks do not act on is (the casters test that the mirror
 * is there), and one drawn outside them only where it is not, which the floor never shows.
 */
export function maskShownInMirror(interaction: number): boolean {
    return interaction !== MV_MASK_OUTSIDE;
}

/** The mesh of a sprite: the places of its vertices in Unity's space (3 numbers each), their texture's coordinates (2, v upwards as Unity's) and its triangles. */
export interface MvSpriteMesh {
    readonly positions: Float32Array;
    readonly uvs: Float32Array;
    readonly indices: Uint16Array;
}

type Fields = Record<string, unknown>;

/** Unity's `VertexAttribute` of the places, and the sizes of its `VertexAttributeFormat`s by their numbers, in bytes. */
const ATTRIBUTE_POSITION = 0;
const FORMAT_SIZES = [4, 2, 1, 1, 2, 2, 1, 1, 2, 2, 4, 4];
const FORMAT_FLOAT = 0;
/** How Unity aligns the streams of a mesh's vertex data. */
const STREAM_ALIGNMENT = 16;

/** The bytes of a field written as `{"$bytes": {..., "base64": "…"}}`; null for one written otherwise. */
export function inlineBytes(value: unknown): Uint8Array | null {
    const bytes = (value as { $bytes?: { base64?: unknown; size?: unknown } } | null | undefined)?.$bytes;
    if (typeof bytes?.base64 !== "string") return null;
    const text = atob(bytes.base64);
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    return out;
}

const numberOf = (value: unknown, fallback = 0): number => (typeof value === "number" ? value : fallback);

/**
 * The mesh of the sprite whose stored fields are `sprite`, its texture being `width` by `height`
 * texels; a string that says why not for one the player cannot read: vertex data of a layout it
 * does not know, or bytes not written in the document.
 */
export function readSpriteMesh(sprite: Fields, width: number, height: number): MvSpriteMesh | string {
    const rd = (sprite.m_RD ?? {}) as Fields;
    const vertexData = (rd.m_VertexData ?? {}) as Fields;
    const count = numberOf(vertexData.m_VertexCount);
    const data = inlineBytes(vertexData.m_DataSize);
    const indexBytes = inlineBytes(rd.m_IndexBuffer);
    if (!data || !indexBytes) return "bytes not in the document";
    const channels = (vertexData.m_Channels ?? []) as Array<{ stream?: number; offset?: number; format?: number; dimension?: number }>;
    const position = channels[ATTRIBUTE_POSITION];
    if (!position || numberOf(position.format) !== FORMAT_FLOAT || numberOf(position.dimension) < 2) return "vertices of no places of floats";
    // Each stream holds its channels one vertex after another, and starts where the one before ends, aligned.
    const strides: number[] = [];
    for (const channel of channels) {
        const dimension = numberOf(channel.dimension) & 15;
        if (dimension === 0) continue;
        const stream = numberOf(channel.stream);
        strides[stream] = Math.max(strides[stream] ?? 0, numberOf(channel.offset) + (FORMAT_SIZES[numberOf(channel.format)] ?? 4) * dimension);
    }
    const starts: number[] = [];
    let at = 0;
    for (let stream = 0; stream < strides.length; stream++) {
        starts[stream] = at;
        at += Math.ceil((strides[stream] ?? 0) * count / STREAM_ALIGNMENT) * STREAM_ALIGNMENT;
    }
    const stream = numberOf(position.stream), stride = strides[stream] ?? 0;
    if (starts[stream] + stride * count > data.length) return "vertex data too short";
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const positions = new Float32Array(count * 3);
    const dimension = numberOf(position.dimension) & 15;
    for (let i = 0; i < count; i++) {
        const base = starts[stream] + i * stride + numberOf(position.offset);
        for (let c = 0; c < Math.min(dimension, 3); c++) positions[i * 3 + c] = view.getFloat32(base + c * 4, true);
    }
    // The texture's coordinates from the places: x times the pixels a unit, plus where the pivot is in the texture.
    const transform = (rd.uvTransform ?? {}) as { x?: unknown; y?: unknown; z?: unknown; w?: unknown };
    const pixels = numberOf(sprite.m_PixelsToUnits, 100);
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        uvs[i * 2] = (positions[i * 3] * numberOf(transform.x, pixels) + numberOf(transform.y)) / Math.max(width, 1);
        uvs[i * 2 + 1] = (positions[i * 3 + 1] * numberOf(transform.z, pixels) + numberOf(transform.w)) / Math.max(height, 1);
    }
    // The first sub-mesh's triangles, of 16 bits.
    const sub = ((rd.m_SubMeshes ?? []) as Fields[])[0] ?? {};
    const first = numberOf(sub.firstByte) / 2, indexCount = numberOf(sub.indexCount, indexBytes.length / 2), baseVertex = numberOf(sub.baseVertex);
    if ((first + indexCount) * 2 > indexBytes.length) return "index buffer too short";
    const indexView = new DataView(indexBytes.buffer, indexBytes.byteOffset, indexBytes.byteLength);
    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
        const index = indexView.getUint16((first + i) * 2, true) + baseVertex;
        if (index >= count) return "an index past the vertices";
        indices[i] = index;
    }
    return { positions, uvs, indices };
}

/** Unity's `SpriteMeshType` of a sprite's settings (`m_RD.settingsRaw`, bit 6): a quad of its whole rect, or a mesh tight round its pixels. */
export const MV_SPRITE_FULL_RECT = 0;
export const MV_SPRITE_TIGHT = 1;

/** The `SpriteMeshType` of the sprite whose stored fields are `sprite`. */
export function spriteMeshType(sprite: Fields): number {
    // Unity's `SpriteSettings`: packed (bit 0), packing mode (1), packing rotation (2 to 5), mesh type (6).
    return (numberOf(((sprite.m_RD ?? {}) as Fields).settingsRaw) >> 6) & 1;
}

/**
 * The part of its texture the sprite whose stored fields are `sprite` covers, its texture being
 * `width` by `height` texels: `[u0, v0, u1, v1]`, v upwards as Unity's. It is its render data's
 * `textureRect`, which for a sprite of a tight mesh is the box round its pixels rather than the
 * whole of its rect (`m_Rect`), and for one of a full rect is that rect.
 */
export function spriteTextureRect(sprite: Fields, width: number, height: number): [number, number, number, number] {
    const rd = (sprite.m_RD ?? {}) as Fields;
    const rect = (rd.textureRect ?? sprite.m_Rect ?? {}) as { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
    const x = numberOf(rect.x), y = numberOf(rect.y);
    const w = Math.max(width, 1), h = Math.max(height, 1);
    return [x / w, y / h, (x + numberOf(rect.width)) / w, (y + numberOf(rect.height)) / h];
}
