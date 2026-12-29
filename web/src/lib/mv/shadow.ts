/**
 * The shadows of a performer on the floor (`core/shadow.ts`): four squares, a cross and a cast
 * shadow below each toe, drawn as the game draws them after the floor.
 *
 * The nodes carry the names the game gives them below the performer's root, so that the curves
 * of a video that switch them on and off find them (`paths`). Their places are worked out after
 * the performer is posed, as the game works them out before it draws, and only where a stage is
 * shown: without a floor they would hang in the air.
 */
import * as THREE from "three";
import type { Costume3dAssetDocument } from "@/types/costume3d";
import { readTimelineMaterial } from "./core/material.ts";
import { mvUnreadReason } from "./core/settle.ts";
import {
    MV_CROSS_SHADOW_FLOOR, MV_DIRECTIONAL_SHADOW_FLOOR, directionalShadowAlpha, directionalShadowPlace, shadowFade, shadowPaths, type MvShadowMix,
} from "./core/shadow.ts";
import type { MvTimeline } from "./core/timeline.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { buffersOf, drawPlace, drawRenderer, drawn, type MvDraw, type MvDrawable } from "./draw.ts";
import type { MvCharacter } from "./character.ts";
import { nameGameObject } from "./hierarchy.ts";
import { MvMaterial, MvMaterialOverrides } from "./material.ts";
import type { MvPublication } from "./publication.ts";
import type { MvRenderer } from "./renderer.ts";
import { MvCpuSkin } from "./skinCpu.ts";

/**
 * The shader of the crosses, and the texture of their material (`Materials/Live/CharacterShadow`).
 * The client package stores the texture without a path of its own; the client view publishes it
 * by its name, as one a material of the package refers to.
 */
export const MV_CROSS_SHADOW_SHADER = "Sekai/Live/Character/Shadow";
export const MV_CROSS_SHADOW_TEXTURE = "player/loose/Texture2D/shadow";

/** The kind of note a shadow leaves that the player cannot draw. */
export const MV_NOTE_SHADOW = "shadow";

/**
 * The squares the game makes for the shadows, in the scene's coordinates: Unity's with x the
 * other way, and so each triangle the other way round, as a model file has them, for its face to
 * be up. Texture coordinates are those of a model file, v downwards.
 */
function square(gl: WebGL2RenderingContext, near: number, far: number): { mesh: THREE.Mesh; skin: MvCpuSkin; buffers: ReturnType<typeof buffersOf> } {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0.5, 0, far, -0.5, 0, far, 0.5, 0, near, -0.5, 0, near], 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    geometry.setIndex([0, 2, 1, 1, 2, 3]);
    const mesh = new THREE.Mesh(geometry);
    mesh.matrixAutoUpdate = false;
    const skin = new MvCpuSkin(mesh);
    return { mesh, skin, buffers: buffersOf(gl, mesh, skin, false) };
}

/** One shadow of one toe. */
interface Shadow {
    draw: MvDraw;
    toe: THREE.Object3D;
    /** Where the toe stood when the performer was set up, for a cast shadow that fades as it rises. */
    initial: number;
}

const scratch = new THREE.Vector3();
const matrix = new THREE.Matrix4();
const inverse = new THREE.Matrix4();

/** The shadows of one performer. */
export class MvCharacterShadows implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The nodes of the shadows by their paths below the performer's root, as a clip names them. */
    readonly paths = new Map<string, THREE.Object3D>();
    /** What the shadow track of the performer says now; null without one, or before it is applied: crosses. */
    mix: MvShadowMix | null = null;
    /** Whether the track fades cast shadows as the toes rise. */
    fadeCast = false;
    /** The material of the cast shadows the last clip that started gave them; null for none, when they are not drawn. */
    castMaterial: MvMaterial | null = null;
    private readonly character: MvCharacter;
    private readonly crosses: Shadow[] = [];
    private readonly cast: Shadow[] = [];
    private readonly light: THREE.Object3D | null;
    /** The height of the performer with its shoes, by which a cast shadow is pushed along the light. */
    private readonly figure: number;
    private readonly body: { enabled: boolean } | null;
    private readonly root: THREE.Group;

    /**
     * The shadows of `character`, at the position `formation`, cast away from the node `light`;
     * `figure` is the height of the performer with its shoes. Nothing is drawn of the crosses
     * until they have a material (`setCrossMaterial`).
     */
    constructor(renderer: MvRenderer, character: MvCharacter, formation: number, light: THREE.Object3D | null, figure: number) {
        this.character = character;
        this.light = light;
        this.figure = figure;
        this.body = character.part("Body");
        const names = shadowPaths(formation);
        const root = this.root = new THREE.Group();
        root.name = names.root;
        nameGameObject(root, names.root);
        character.group.add(root);
        this.paths.set(names.root, root);
        character.group.updateMatrixWorld(true);
        names.toes.forEach(paths => {
            // The game looks for the toe by its name, depth first, as the paths of the character are in.
            const bone = paths.toe.slice(names.root.length + 1);
            const toe = [...character.paths].find(([path]) => path === bone || path.endsWith(`/${bone}`))?.[1];
            if (!toe) return;
            const node = new THREE.Group();
            node.name = toe.name;
            nameGameObject(node, bone.slice(bone.lastIndexOf("/") + 1));
            root.add(node);
            this.paths.set(paths.toe, node);
            const initial = toe.getWorldPosition(scratch).y;
            for (const [path, list, near, far] of [[paths.cross, this.crosses, -0.5, 0.5], [paths.directional, this.cast, 0, 1]] as const) {
                const { mesh, skin, buffers } = square(renderer.gl, near, far);
                mesh.name = path.slice(path.lastIndexOf("/") + 1);
                nameGameObject(mesh, mesh.name);
                node.add(mesh);
                this.paths.set(path, mesh);
                const owner = drawRenderer(mesh, false);
                owner.meshes.push(mesh);
                owner.overrides = new MvMaterialOverrides();
                owner.bounds = { center: [0, 0, (near + far) / 2], extent: [0.5, 0, (far - near) / 2] };
                const draw: MvDraw = {
                    mesh, renderer: owner, material: null as unknown as MvMaterial, skin, buffers, gpu: null,
                    objectToWorld: new Float32Array(16), worldToObject: new Float32Array(16), mirrored: false, place: drawPlace(),
                };
                // A square is drawn once it has a material.
                owner.enabled = false;
                list.push({ draw, toe, initial });
                this.draws.push(draw);
            }
        });
    }

    /** Gives the crosses their material. */
    setCrossMaterial(material: MvMaterial): void {
        for (const { draw } of this.crosses) {
            draw.material = material;
            draw.renderer.materials = [material];
        }
    }

    /** Whether any of the shadows is drawn by the cameras `views`: they go with the performer. */
    shownIn(views: number): boolean {
        return (this.character.cameras & views) !== 0 && this.character.group.visible;
    }

    /**
     * Puts each shadow where it lies now, and says which are drawn: the crosses unless the track
     * casts the shadows, and none while the performer's body is hidden. The performer must be
     * posed and its world matrices current. Nothing is drawn unless `on`.
     */
    pose(views = MV_VIEW_MAIN, on = true): void {
        const mix = this.mix;
        const cast = mix?.directional === true && this.castMaterial !== null;
        const shown = on && (this.body?.enabled ?? true);
        for (const shadow of this.crosses) shadow.draw.renderer.enabled = shown && !cast && shadow.draw.material !== null;
        for (const shadow of this.cast) {
            shadow.draw.renderer.enabled = shown && cast;
            if (cast && shadow.draw.material !== this.castMaterial) {
                shadow.draw.material = this.castMaterial!;
                shadow.draw.renderer.materials = [this.castMaterial!];
            }
        }
        const root = this.character.group.matrixWorld;
        for (const shadow of this.crosses) {
            if (!drawn(shadow.draw, views)) continue;
            const toe = shadow.toe.getWorldPosition(scratch);
            // Turned and scaled as the performer is, right below the toe.
            matrix.copy(root).setPosition(toe.x, MV_CROSS_SHADOW_FLOOR, toe.z);
            place(shadow, matrix);
            shadow.draw.renderer.overrides!.animate("_Alpha", shadowFade(toe.y));
        }
        if (!cast || !mix) return;
        const light = this.light ? this.light.getWorldPosition(new THREE.Vector3()) : null;
        for (const shadow of this.cast) {
            if (!drawn(shadow.draw, views)) continue;
            const toe = shadow.toe.getWorldPosition(scratch);
            // In Unity's coordinates, then back to the scene's: x the other way.
            const at = directionalShadowPlace([-toe.x, toe.y, toe.z], light && [-light.x, light.z], mix.height, mix.adjust, this.figure);
            const { width, height } = mix;
            matrix.set(
                at.forwardZ * width, 0, -at.forwardX * height, -at.x,
                0, 1, 0, MV_DIRECTIONAL_SHADOW_FLOOR,
                at.forwardX * width, 0, at.forwardZ * height, at.z,
                0, 0, 0, 1,
            );
            place(shadow, matrix);
            const [r, g, b, a] = mix.color;
            shadow.draw.renderer.overrides!.animate("_Color", [r, g, b, directionalShadowAlpha(a, this.fadeCast, toe.y, shadow.initial)]);
        }
    }

    /** Releases the buffers. */
    dispose(): void {
        for (const draw of this.draws) draw.buffers.dispose();
        this.root.removeFromParent();
    }
}

/** Gives a shadow the world matrix `world`: its node, for what finds it in the scene, and its draw. */
function place(shadow: Shadow, world: THREE.Matrix4): void {
    const mesh = shadow.draw.mesh;
    mesh.matrix.copy(inverse.copy(mesh.parent!.matrixWorld).invert()).multiply(world);
    mesh.matrixWorld.copy(world);
    shadow.draw.objectToWorld.set(world.elements);
    shadow.draw.worldToObject.set(inverse.copy(world).invert().elements);
    shadow.draw.mirrored = false;
}

/** The material of the crosses (`Materials/Live/CharacterShadow`): the shader's own values but for its texture. Null, with a note, where it cannot be read. */
export async function loadCrossShadowMaterial(renderer: MvRenderer, publication: MvPublication, signal?: AbortSignal): Promise<MvMaterial | null> {
    const note = (reason: string): null => {
        renderer.stats.note(MV_NOTE_SHADOW, `crosses: ${reason}`);
        return null;
    };
    try {
        const [shader, image] = await Promise.all([renderer.shaders.load(MV_CROSS_SHADOW_SHADER), publication.image(MV_CROSS_SHADOW_TEXTURE)]);
        if (!shader) return note(`shader ${MV_CROSS_SHADOW_SHADER} not read`);
        if (!image) return note(`texture ${MV_CROSS_SHADOW_TEXTURE} not published`);
        const material = new MvMaterial(renderer, "CharacterShadow", shader, {
            floats: { _Alpha: 1 },
        }, []);
        material.setTexture("_MainTex", await renderer.textures.load(image, {}, signal));
        return material;
    } catch (error) {
        // An aborted load, or a request that stalled, is not left out (`mvUnreadReason` throws again).
        return note(mvUnreadReason(error, signal));
    }
}

/**
 * The material object `reference` of a timeline's document, with its textures, which the asset
 * of the timeline has as members. Null, with a note, where it cannot be read.
 */
export async function loadTimelineMaterial(
    renderer: MvRenderer, publication: MvPublication, asset: Costume3dAssetDocument, timeline: MvTimeline, reference: number, signal?: AbortSignal,
): Promise<MvMaterial | null> {
    const objects = timeline.document.objects;
    const object = objects[reference];
    const label = `${asset.name}: material ${object?.name ?? reference}`;
    if (object?.class !== "Material" || !object.fields) {
        renderer.stats.note(MV_NOTE_SHADOW, `${label}: not a material`);
        return null;
    }
    const stored = readTimelineMaterial(object.fields);
    const shaderName = objects[stored.shader]?.name ?? "";
    const slots = Object.entries(stored.textures).filter(([, slot]) => slot.object >= 0);
    const [shader, textures] = await Promise.all([
        renderer.shaders.load(shaderName),
        Promise.all(slots.map(async ([property, slot]) => {
            const member = objects[slot.object]?.member;
            const file = member ? publication.file(asset, member) : null;
            if (!file) {
                renderer.stats.note(MV_NOTE_SHADOW, `${label}: texture ${property} not published`);
                return null;
            }
            return renderer.textures.load(file, {}, signal).catch(error => {
                renderer.stats.note(MV_NOTE_SHADOW, `${label}: texture ${property} ${mvUnreadReason(error, signal)}`);
                return null;
            });
        })),
    ]);
    if (!shader) {
        renderer.stats.note(MV_NOTE_SHADOW, `${label}: shader ${shaderName} not read`);
        return null;
    }
    const material = new MvMaterial(renderer, object.name ?? "", shader, {
        keywords: { valid: stored.keywords }, floats: stored.floats, ints: stored.ints, colors: stored.colors, renderQueue: stored.renderQueue,
        textures: Object.fromEntries(Object.entries(stored.textures).map(([property, slot]) => [property, { texture: null, scale: slot.scale, offset: slot.offset }])),
    }, []);
    slots.forEach(([property], i) => material.setTexture(property, textures[i]));
    return material;
}
