/**
 * The sprite masks of an effect (`effect.ts`) in the scene (`core/spriteMask.ts`): what each
 * marks of the stencil buffer, drawn as Unity's `SpriteMask` draws itself, with its sprite's mesh
 * at its node.
 *
 * A mask is a renderer: the game switches it on with the others it collects as it builds the
 * instance, so it marks while its node and every node above it are active and the instance is
 * shown, whatever its own switch stores. Its material is the engine's `Sprites-Mask`, which no
 * bundle holds: the player draws it with a program of its own (`MV_SPRITE_MASK_SHADER`) that does
 * what the engine's does, the alpha of the sprite's texture tested against the mask's cutoff and
 * no colour written. It is not depth-written, and is depth-tested, as the engine's.
 *
 * The renderer draws the masks before the transparent picture of each camera (`renderer.ts`).
 */
import * as THREE from "three";
import type { Costume3dAssetDocument, Costume3dComponent } from "@/types/costume3d";
import type { MvObject, MvShaderState } from "@/types/mv";
import { MV_MASK_WRITE, readSpriteMesh } from "./core/spriteMask.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { drawPlace, drawRenderer, drawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import type { MvSampler } from "./gl/texture.ts";
import { MvMaterial } from "./material.ts";
import type { MvPublication } from "./publication.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvScenery } from "./scenery.ts";
import type { MvShader } from "./shaderProgram.ts";
import { setUnityMatrix } from "./space.ts";

/** The kind of note of the masks. */
export const MV_NOTE_SPRITE_MASK = "sprite mask";

const VERTEX = `#version 300 es
uniform vec4 hlslcc_mtx4x4unity_ObjectToWorld[4];
uniform vec4 hlslcc_mtx4x4unity_MatrixVP[4];
in highp vec4 in_POSITION0;
in highp vec2 in_TEXCOORD0;
out highp vec2 vs_TEXCOORD0;
void main()
{
    vec4 world = hlslcc_mtx4x4unity_ObjectToWorld[0] * in_POSITION0.xxxx + hlslcc_mtx4x4unity_ObjectToWorld[1] * in_POSITION0.yyyy
        + hlslcc_mtx4x4unity_ObjectToWorld[2] * in_POSITION0.zzzz + hlslcc_mtx4x4unity_ObjectToWorld[3];
    gl_Position = hlslcc_mtx4x4unity_MatrixVP[0] * world.xxxx + hlslcc_mtx4x4unity_MatrixVP[1] * world.yyyy
        + hlslcc_mtx4x4unity_MatrixVP[2] * world.zzzz + hlslcc_mtx4x4unity_MatrixVP[3] * world.wwww;
    vs_TEXCOORD0 = in_TEXCOORD0;
}
`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform float _Cutoff;
uniform mediump sampler2D _MainTex;
in highp vec2 vs_TEXCOORD0;
layout(location = 0) out mediump vec4 SV_Target0;
void main()
{
    // The engine's Sprites-Mask: clip(c.a - _Cutoff).
    if (texture(_MainTex, vs_TEXCOORD0).w - _Cutoff < 0.0) discard;
    SV_Target0 = vec4(1.0);
}
`;

/** No culling, depth tested and not written, no colour, the mask's bit of the stencil set where it is drawn (`MV_MASK_WRITE`). */
const STATE: MvShaderState = {
    cull: 0, z_test: 4, z_write: 0, z_clip: 1, conservative: 0, offset_factor: 0, offset_units: 0, alpha_to_mask: 0,
    blend: [{ src: 1, dst: 0, src_alpha: 1, dst_alpha: 0, op: 0, op_alpha: 0, color_mask: 0 }],
    stencil: {
        ref: MV_MASK_WRITE.reference, read_mask: MV_MASK_WRITE.readMask, write_mask: MV_MASK_WRITE.writeMask,
        both: { comp: MV_MASK_WRITE.comparison, pass: MV_MASK_WRITE.pass, fail: 0, z_fail: 0 },
        front: { comp: 8, pass: 0, fail: 0, z_fail: 0 },
        back: { comp: 8, pass: 0, fail: 0, z_fail: 0 },
    },
};

/** What the player draws a mask with, in place of the engine's `Sprites-Mask`. */
export const MV_SPRITE_MASK_SHADER: MvShader = {
    name: "Sprites-Mask",
    queue: 3000,
    properties: new Map([
        ["_MainTex", { name: "_MainTex", type: 4, flags: 0, default: [0, 0, 0, 0], texture: { name: "white", dimension: 2 } }],
        ["_Cutoff", { name: "_Cutoff", type: 3, flags: 0, default: [0, 0, 0, 0] }],
    ]),
    passes: [{
        shader: "Sprites-Mask", name: "", stage: "", state: STATE, known: new Set(),
        variants: [{ id: "player:sprites-mask", keywords: [], vertex: VERTEX, fragment: FRAGMENT }],
    }],
    deferred: [],
};

/** The pass the masks are drawn with. */
export const MV_SPRITE_MASK_PASS = MV_SPRITE_MASK_SHADER.passes[0];

/** Unity's `TextureWrapMode` and `FilterMode` as a sampler of a model file has them. */
function samplerOf(texture: MvObject): MvSampler {
    const settings = (texture.fields?.m_TextureSettings ?? {}) as { m_FilterMode?: number; m_WrapU?: number; m_WrapV?: number };
    const wrap = (mode: number | undefined): number => (mode === 1 ? 33071 : mode === 2 ? 33648 : 10497);
    const nearest = settings.m_FilterMode === 0;
    return { magFilter: nearest ? 9728 : 9729, minFilter: nearest ? 9728 : 9729, wrapS: wrap(settings.m_WrapU), wrapT: wrap(settings.m_WrapV) };
}

/** The masks of one instance of an effect. */
export class MvSpriteMasks implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The renderers of the masks, for clips to switch and for the cameras that draw them. */
    readonly renderers: MvDrawRenderer[] = [];
    private readonly group: THREE.Object3D;

    private constructor(group: THREE.Object3D) {
        this.group = group;
    }

    /**
     * The masks `components` list on the nodes of `model` the game collects (`collected`), their
     * sprites objects of `objects`, the effects' document, whose images are members of `asset`.
     * One the player cannot draw is noted and left out.
     */
    static async build(
        renderer: MvRenderer, publication: MvPublication, asset: Costume3dAssetDocument, objects: readonly MvObject[], model: MvScenery,
        components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>, signal?: AbortSignal,
    ): Promise<MvSpriteMasks> {
        const masks = new MvSpriteMasks(model.group);
        const note = (what: string): void => renderer.stats.note(MV_NOTE_SPRITE_MASK, `${model.name}: ${what}`);
        const pending: Array<Promise<void>> = [];
        for (const component of components) {
            if (component.class !== "SpriteMask") continue;
            const node = component.node === "" ? model.root : model.paths.get(component.node);
            if (!node || !collected.has(node)) continue;
            const fields = component.fields as { m_Sprite?: { $ref?: { object?: unknown } } | null; m_MaskAlphaCutoff?: number; m_IsCustomRangeActive?: boolean };
            if (fields.m_IsCustomRangeActive) note("a custom range");
            const at = fields.m_Sprite?.$ref?.object;
            const sprite = typeof at === "number" ? objects[at] : undefined;
            if (!sprite || sprite.class !== "Sprite" || !sprite.fields) {
                note("no sprite");
                continue;
            }
            const textureAt = ((sprite.fields.m_RD as { texture?: { $ref?: unknown } } | undefined)?.texture)?.$ref;
            const texture = typeof textureAt === "number" ? objects[textureAt] : undefined;
            const image = texture?.member ? publication.file(asset, texture.member) : null;
            if (!texture || !image) {
                note(`sprite ${sprite.name ?? at}: no image`);
                continue;
            }
            const width = (texture.fields?.m_Width as number | undefined) ?? 1, height = (texture.fields?.m_Height as number | undefined) ?? 1;
            const mesh = readSpriteMesh(sprite.fields, width, height);
            if (typeof mesh === "string") {
                note(`sprite ${sprite.name ?? at}: ${mesh}`);
                continue;
            }
            pending.push(renderer.textures.load(image, samplerOf(texture), signal).then(read => {
                const material = new MvMaterial(renderer, "Sprites-Mask", MV_SPRITE_MASK_SHADER, { floats: { _Cutoff: fields.m_MaskAlphaCutoff ?? 0 } }, []);
                material.setTexture("_MainTex", read);
                const anchor = new THREE.Object3D();
                node.add(anchor);
                const drawnBy = drawRenderer(node, false, true);
                drawnBy.writesMask = true;
                drawnBy.meshes.push(anchor as THREE.Mesh);
                drawnBy.materials.push(material);
                masks.renderers.push(drawnBy);
                masks.draws.push({
                    mesh: anchor as THREE.Mesh, renderer: drawnBy, material, skin: null,
                    buffers: new MvMeshBuffers(renderer.gl, [{ name: "in_POSITION0", data: mesh.positions, size: 3 }, { name: "in_TEXCOORD0", data: mesh.uvs, size: 2 }], mesh.indices),
                    gpu: null, objectToWorld: new Float32Array(16), worldToObject: new Float32Array(16), mirrored: false, unitySpace: true, place: drawPlace(),
                });
            }, error => {
                // A load given up on (another song was chosen) is not an image that could not be read: the build stops with it.
                if (signal?.aborted) throw error;
                note(`sprite ${sprite.name ?? at}: image not read`);
            }));
        }
        try {
            await Promise.all(pending);
            // One given up on after its images were read stops here all the same.
            signal?.throwIfAborted();
        } catch (error) {
            // The others go on loading; what they made once read is not kept.
            await Promise.allSettled(pending);
            masks.dispose();
            throw error;
        }
        return masks;
    }

    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.draws.length > 0;
    }

    /** Places the masks the cameras `views` draw where their nodes are. The world matrices must be current. */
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
