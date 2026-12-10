/**
 * The sprites of the effects' document (sekai-exporter `docs/spec/music-video-effect.md`: a
 * `Sprite` object has all its stored fields, its texture is an object whose image is a member of
 * the asset): finding them and their textures, for the sprite masks (`spriteMasks.ts`), the
 * texture sheets of sprites of the particle systems (`particles.ts`) and the sprite renderers
 * (`spriteRenderers.ts`).
 */
import type { Costume3dAssetDocument, Costume3dFile } from "@/types/costume3d";
import type { MvObject } from "@/types/mv";
import type { MvSampler } from "./gl/texture.ts";
import type { MvPublication } from "./publication.ts";

/** The effects' asset and the objects of its document, which sprites and their textures are of. */
export interface MvEffectObjects {
    readonly publication: MvPublication;
    readonly asset: Costume3dAssetDocument;
    readonly objects: readonly MvObject[];
    readonly signal?: AbortSignal;
}

/** The sprite an object reference `{"$ref": {"object": k}}` names; null for one that names none, or no sprite. */
export function spriteNamed(objects: readonly MvObject[], reference: unknown): MvObject | null {
    const at = (reference as { $ref?: { object?: unknown } } | null | undefined)?.$ref?.object;
    return spriteAt(objects, typeof at === "number" ? at : -1);
}

/** The sprite that is object `at` of the document; null for none. */
export function spriteAt(objects: readonly MvObject[], at: number): MvObject | null {
    const sprite = at >= 0 ? objects[at] : undefined;
    return sprite && sprite.class === "Sprite" && sprite.fields ? sprite : null;
}

/** The texture of a sprite, with the place of its object in the document and its image; null where the document lacks either. */
export function spriteTexture(effects: MvEffectObjects, sprite: MvObject): { at: number; texture: MvObject; image: Costume3dFile } | null {
    const at = ((sprite.fields?.m_RD as { texture?: { $ref?: unknown } } | undefined)?.texture)?.$ref;
    const texture = typeof at === "number" ? effects.objects[at] : undefined;
    const image = texture?.member ? effects.publication.file(effects.asset, texture.member) : null;
    return typeof at === "number" && texture && image ? { at, texture, image } : null;
}

/** The size of a texture object, in texels. */
export function textureSize(texture: MvObject): { width: number; height: number } {
    return { width: (texture.fields?.m_Width as number | undefined) ?? 1, height: (texture.fields?.m_Height as number | undefined) ?? 1 };
}

/** Unity's `TextureWrapMode` and `FilterMode` of a texture object, as a sampler of a model file has them. */
export function textureSampler(texture: MvObject): MvSampler {
    const settings = (texture.fields?.m_TextureSettings ?? {}) as { m_FilterMode?: number; m_WrapU?: number; m_WrapV?: number };
    const wrap = (mode: number | undefined): number => (mode === 1 ? 33071 : mode === 2 ? 33648 : 10497);
    const nearest = settings.m_FilterMode === 0;
    return { magFilter: nearest ? 9728 : 9729, minFilter: nearest ? 9728 : 9729, wrapS: wrap(settings.m_WrapU), wrapT: wrap(settings.m_WrapV) };
}
