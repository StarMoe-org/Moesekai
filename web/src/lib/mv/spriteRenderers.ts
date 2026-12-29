/**
 * The sprite renderers of an effect (`effect.ts`): the `SpriteRenderer`s of an instance, drawn as Unity
 * draws a sprite of the simple draw mode: the sprite's mesh (`core/spriteMask.ts`
 * `readSpriteMesh`) at its node, mirrored along x and y where the renderer flips it, of the
 * renderer's colour, with the sprite's texture in place of its material's `_MainTex`.
 *
 * Every sprite renderer of the game's effects (two, in 0457) draws with the engine's
 * `Sprites-Default`, which no bundle holds: the player draws it with a program of its own
 * (`MV_SPRITES_DEFAULT_SHADER`) that does what the engine's does (`UnitySprites.cginc`): the
 * texture times the vertex colour, which is the renderer's colour (`m_Color`), times the material's
 * `_Color` and `_RendererColor`, its colour then multiplied by its alpha and blended as one
 * premultiplied (`Blend One OneMinusSrcAlpha`), no culling, depth tested and not written, in the
 * transparent queue. A clip of 0457 animates the `_Color` of one (`binding.ts`), which reaches the
 * program through the renderer's property block as a material's curve does. That the renderer's
 * colour multiplies as a vertex colour does and so is not touched by those curves, and that the
 * flip mirrors the mesh round the node, are Unity's (`SpriteRenderer.color`, `flipX`/`flipY`).
 *
 * A renderer is sorted by its sorting order (`m_SortingOrder`, -1 for 0457's backdrop on the sub
 * camera) among the transparent ones, then by its distance, and is drawn inside or outside the
 * sprite masks as its `m_MaskInteraction` says. A renderer of a draw mode other than simple
 * (sliced, tiled), one of another material, one whose sprite or texture is not in the document, or
 * whose mesh the player cannot read is left out with a note; the game's two are of the simple mode.
 */
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import type { MvShaderState } from "@/types/mv";
import { readSpriteMesh } from "./core/spriteMask.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { drawPlace, drawRenderer, drawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import { MvMaterial, MvMaterialOverrides, type MvStoredMaterial } from "./material.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvModelFile, MvScenery } from "./scenery.ts";
import { MV_STAGE_BASE, type MvShader } from "./shaderProgram.ts";
import { setUnityMatrix } from "./space.ts";
import { spriteNamed, spriteTexture, textureSampler, textureSize, type MvEffectObjects } from "./sprites.ts";

/** The kind of note of the sprite renderers. */
export const MV_NOTE_SPRITE_RENDERER = "sprite renderer";

const VERTEX = `#version 300 es
uniform vec4 hlslcc_mtx4x4unity_ObjectToWorld[4];
uniform vec4 hlslcc_mtx4x4unity_MatrixVP[4];
uniform mediump vec4 _Color;
uniform mediump vec4 _RendererColor;
uniform mediump vec4 _SpriteColor;
in highp vec4 in_POSITION0;
in highp vec2 in_TEXCOORD0;
out highp vec2 vs_TEXCOORD0;
out mediump vec4 vs_COLOR0;
void main()
{
    vec4 world = hlslcc_mtx4x4unity_ObjectToWorld[0] * in_POSITION0.xxxx + hlslcc_mtx4x4unity_ObjectToWorld[1] * in_POSITION0.yyyy
        + hlslcc_mtx4x4unity_ObjectToWorld[2] * in_POSITION0.zzzz + hlslcc_mtx4x4unity_ObjectToWorld[3];
    gl_Position = hlslcc_mtx4x4unity_MatrixVP[0] * world.xxxx + hlslcc_mtx4x4unity_MatrixVP[1] * world.yyyy
        + hlslcc_mtx4x4unity_MatrixVP[2] * world.zzzz + hlslcc_mtx4x4unity_MatrixVP[3] * world.wwww;
    vs_TEXCOORD0 = in_TEXCOORD0;
    // The vertex colour (the renderer's), times the material's tint and the renderer's colour of the engine's sprites.
    vs_COLOR0 = _SpriteColor * _Color * _RendererColor;
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform mediump sampler2D _MainTex;
in highp vec2 vs_TEXCOORD0;
in mediump vec4 vs_COLOR0;
layout(location = 0) out mediump vec4 SV_Target0;
void main()
{
    // The engine's Sprites-Default: c = tex * color; c.rgb *= c.a.
    mediump vec4 c = texture(_MainTex, vs_TEXCOORD0) * vs_COLOR0;
    SV_Target0 = vec4(c.rgb * c.a, c.a);
}
`;

/** No culling, depth tested and not written, premultiplied alpha. */
const STATE: MvShaderState = {
    cull: 0, z_test: 4, z_write: 0, z_clip: 1, conservative: 0, offset_factor: 0, offset_units: 0, alpha_to_mask: 0,
    // Unity's BlendMode One (1) and OneMinusSrcAlpha (10).
    blend: [{ src: 1, dst: 10, src_alpha: 1, dst_alpha: 10, op: 0, op_alpha: 0, color_mask: 15 }],
    // The stencil left alone (always passes, keeps what is there); the masks' test takes its place where the renderer is masked.
    stencil: {
        ref: 0, read_mask: 255, write_mask: 255,
        both: { comp: 8, pass: 0, fail: 0, z_fail: 0 }, front: { comp: 8, pass: 0, fail: 0, z_fail: 0 }, back: { comp: 8, pass: 0, fail: 0, z_fail: 0 },
    },
};

const WHITE: [number, number, number, number] = [1, 1, 1, 1];

/** What the player draws a sprite renderer of the engine's `Sprites-Default` with. */
export const MV_SPRITES_DEFAULT_SHADER: MvShader = {
    name: "Sprites/Default",
    queue: 3000,
    properties: new Map([
        ["_MainTex", { name: "_MainTex", type: 4, flags: 0, default: [0, 0, 0, 0], texture: { name: "white", dimension: 2 } }],
        ["_Color", { name: "_Color", type: 0, flags: 0, default: WHITE }],
        ["_RendererColor", { name: "_RendererColor", type: 0, flags: 0, default: WHITE }],
        ["_SpriteColor", { name: "_SpriteColor", type: 0, flags: 0, default: WHITE }],
    ]),
    passes: [{
        // The engine's pass names no light mode, which URP draws as `SRPDefaultUnlit`.
        shader: "Sprites/Default", name: "", stage: MV_STAGE_BASE, state: STATE, known: new Set(),
        variants: [{ id: "player:sprites-default", keywords: [], vertex: VERTEX, fragment: FRAGMENT }],
    }],
    deferred: [],
};

/** The engine's `Sprites-Default` as the effects' model file names it: a material of no shader of its own, of the engine's resources. */
function isSpritesDefault(stored: MvStoredMaterial | undefined, name: string | undefined): boolean {
    // `Resources/unity_builtin_extra` path 10753 is `Sprites-Default` in the game's builds (the one material of 0457 that names it is called so).
    const engine = (stored as { engineShader?: { pathId?: unknown } | null } | undefined)?.engineShader;
    return !!stored && !stored.shader && !!engine && (String(engine.pathId ?? "") === "10753" || name === "Sprites-Default");
}

interface StoredSpriteRenderer {
    m_Sprite?: unknown;
    m_Color?: { r?: number; g?: number; b?: number; a?: number };
    m_FlipX?: boolean;
    m_FlipY?: boolean;
    m_DrawMode?: number;
    m_SortingOrder?: number;
    m_MaskInteraction?: number;
    m_Materials?: Array<{ $ref?: { material?: number } } | null>;
}

/** The sprite renderers of one instance of an effect. */
export class MvSpriteRenderers implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** Their renderers, for clips to switch and animate and for the cameras that draw them. */
    readonly renderers: MvDrawRenderer[] = [];
    private readonly group: THREE.Object3D;

    private constructor(group: THREE.Object3D) {
        this.group = group;
    }

    /**
     * The sprite renderers `components` list on the nodes of `model` the game collects
     * (`collected`), their sprites objects of `effects`. One the player cannot draw is noted and
     * left out.
     */
    static async build(
        renderer: MvRenderer, effects: MvEffectObjects, file: MvModelFile, model: MvScenery,
        components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>,
    ): Promise<MvSpriteRenderers> {
        const made = new MvSpriteRenderers(model.group);
        const note = (what: string): void => renderer.stats.note(MV_NOTE_SPRITE_RENDERER, `${model.name}: ${what}`);
        const pending: Array<Promise<void>> = [];
        for (const component of components) {
            if (component.class !== "SpriteRenderer") continue;
            const node = component.node === "" ? model.root : model.paths.get(component.node);
            if (!node || !collected.has(node)) continue;
            const fields = component.fields as StoredSpriteRenderer;
            if ((fields.m_DrawMode ?? 0) !== 0) {
                note("a draw mode other than simple");
                continue;
            }
            const sprite = spriteNamed(effects.objects, fields.m_Sprite);
            if (!sprite) {
                note("no sprite");
                continue;
            }
            const found = spriteTexture(effects, sprite);
            if (!found) {
                note(`sprite ${sprite.name ?? ""}: no image`);
                continue;
            }
            const { width, height } = textureSize(found.texture);
            const mesh = readSpriteMesh(sprite.fields!, width, height);
            if (typeof mesh === "string") {
                note(`sprite ${sprite.name ?? ""}: ${mesh}`);
                continue;
            }
            const materialAt = fields.m_Materials?.[0]?.$ref?.material;
            const stored = materialAt === undefined ? undefined : file.json.materials?.[materialAt];
            if (!isSpritesDefault(stored?.extras?.unity, stored?.name)) {
                note(`a material other than Sprites-Default: ${stored?.name ?? "none"}`);
                continue;
            }
            const flipX = fields.m_FlipX ? -1 : 1, flipY = fields.m_FlipY ? -1 : 1;
            const positions = mesh.positions;
            for (let i = 0; i < positions.length; i += 3) {
                positions[i] *= flipX;
                positions[i + 1] *= flipY;
            }
            const color = fields.m_Color ?? {};
            pending.push(renderer.textures.load(found.image, textureSampler(found.texture), effects.signal).then(read => {
                const material = new MvMaterial(renderer, stored?.name ?? "Sprites-Default", MV_SPRITES_DEFAULT_SHADER, stored?.extras?.unity ?? {}, []);
                const anchor = new THREE.Object3D();
                node.add(anchor);
                // A renderer the prefab stores disabled (`m_Enabled` 0) is not drawn until a clip's `m_Enabled` curve switches it on, as trails' and scenery's are.
                const drawnBy = drawRenderer(node, false, component.enabled !== false);
                drawnBy.meshes.push(anchor as THREE.Mesh);
                drawnBy.materials.push(material);
                drawnBy.order = fields.m_SortingOrder ?? 0;
                drawnBy.mask = fields.m_MaskInteraction ?? 0;
                // The sprite's texture, and the renderer's colour, are the renderer's own, as Unity's property block of a sprite has them.
                const overrides = drawnBy.overrides = new MvMaterialOverrides();
                overrides.setTexture("_MainTex", () => read.handle);
                overrides.set("_SpriteColor", [color.r ?? 1, color.g ?? 1, color.b ?? 1, color.a ?? 1]);
                made.renderers.push(drawnBy);
                made.draws.push({
                    mesh: anchor as THREE.Mesh, renderer: drawnBy, material, skin: null,
                    buffers: new MvMeshBuffers(renderer.gl, [{ name: "in_POSITION0", data: positions, size: 3 }, { name: "in_TEXCOORD0", data: mesh.uvs, size: 2 }], mesh.indices),
                    gpu: null, objectToWorld: new Float32Array(16), worldToObject: new Float32Array(16), mirrored: false, unitySpace: true, place: drawPlace(),
                });
            }, () => note(`sprite ${sprite.name ?? ""}: image not read`)));
        }
        await Promise.all(pending);
        return made;
    }

    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.draws.length > 0;
    }

    /** Places the sprites the cameras `views` draw where their nodes are. The world matrices must be current. */
    pose(views = MV_VIEW_MAIN): void {
        for (const draw of this.draws) {
            if (!drawn(draw, views)) continue;
            const world = draw.renderer.node.matrixWorld;
            setUnityMatrix(draw.objectToWorld, world.elements);
            draw.mirrored = world.determinant() < 0;
        }
    }

    dispose(): void {
        for (const draw of this.draws) draw.buffers.dispose();
        this.draws.length = 0;
    }
}
