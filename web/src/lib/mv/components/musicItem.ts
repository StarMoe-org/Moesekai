/**
 * What a performer holds or plays, in the scene: a music item (`core/musicItem.ts`), a model of the
 * form `music-video-item` (sekai-exporter `docs/spec/music-video-item.md`) with the script the
 * game adds to it (`Sekai.Core.MusicItemModel`).
 *
 * The game instantiates the item's prefab beside the performers, under the node they all stand
 * on, where it stays: the clips of the item's tracks move its nodes to the hands, the lap or the
 * floor of its performer. It sets the item up once for that performer: the first node named
 * `Position` gets the performer's height as its scale, as the performer's own `Position` does,
 * and each node named `PositionOffset` rises by the lift of the performer's shoes, or, where
 * parts of a keyboard below it carry the game's `KeyboardAdjuster`, those parts move for it.
 *
 * The script runs after all animation of a frame, while it is enabled (a clip may switch it off,
 * which leaves everything as it last set it). It draws the item by its opacity, a field a clip
 * may animate:
 *
 * - of no opacity the item is not drawn at all, nor while the game hides the performers' meshes
 *   for a while (`MeshVisible`, which a cut-in sets; the player shows no cut-ins);
 * - of full opacity it is drawn with the character shader of old (`Sekai/Live/Character/Toon`),
 *   whatever its prefab's material names, with all of that material's properties;
 * - in between, with the shader of items seen through (`Sekai/Live/MusicItem/Toon`), whose passes
 *   the renderer draws after the transparent picture (`renderer.ts`), and `_Transparency` set to
 *   the opacity.
 *
 * Every renderer of the item is switched on each frame it is drawn: what a clip says of one does
 * not last, while the script runs; whether a node is there is the clip's to say. The script also
 * gives the materials the scale and the offset of the main texture a track asks for, the position
 * of the performer as `_CharacterId`, by which the shaders pick its lights, and
 * `_CharacterReflectionOff` while a track leaves the performer at that position out of the mirror
 * image on the floor.
 *
 * An item of the video's data marked so (`useNonDefaultShader`) keeps the materials of its prefab:
 * opacity does nothing then, the materials get no `_CharacterId`, and one whose shader is none of
 * the two above and none the game allows (`MV_MUSIC_ITEM_OWN_SHADERS`) draws as the engine's error
 * shader, which is left out here.
 */
import type * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import { MvRig, mvModelRig, type MvRigModel } from "../binding.ts";
import type { MvComponent } from "../core/components.ts";
import {
    MV_KEYBOARD_ADJUSTER, MV_MUSIC_ITEM_MODEL, MV_MUSIC_ITEM_OPAQUE_SHADER, MV_MUSIC_ITEM_OWN_SHADERS, MV_MUSIC_ITEM_TRANSPARENT_SHADER, keyboardAdjusted,
    musicItemLook, musicItemOverrideScale, type MvMusicItemEntry,
} from "../core/musicItem.ts";
import { MV_VIEW_MAIN } from "../core/view.ts";
import type { MvDraw, MvDrawRenderer, MvDrawable } from "../draw.ts";
import type { MvMaterial } from "../material.ts";
import type { MvShader } from "../shaderProgram.ts";
import type { MvMusicItemScripted } from "../tracks.ts";

/** The names of the nodes the script sets up. */
const HEIGHT_NODE = "Position";
const HEEL_NODE = "PositionOffset";
/** The main texture of the materials, whose scale and offset a track sets. */
const MAIN_TEXTURE_TILING = "_MainTex_ST";

/** The model of an item as the scenery gives it (`MvScenery`). */
export interface MvMusicItemModel extends MvRigModel {
    readonly group: THREE.Group;
    readonly renderers: readonly MvDrawRenderer[];
    readonly draws: readonly MvDraw[];
    /** The scripts the prefab stores, each on the node at its path. */
    readonly components: readonly Costume3dComponent[];
    pose(views: number): void;
    dispose(): void;
}

/** What the item is set up for: its performer's height in metres, and the lift of the performer's shoes in the units of the performer's model. */
export interface MvMusicItemSetup {
    height: number;
    heelOffset: number;
}

/** The shaders of the two ways the script draws an item; null for one the player has no document for, where the prefab's own material is drawn instead. */
export interface MvMusicItemShaders {
    opaque: MvShader | null;
    transparent: MvShader | null;
}

/** One primitive of the item and the materials it may be drawn with. */
interface Look {
    draw: MvDraw;
    opaque: MvMaterial;
    transparent: MvMaterial;
}

/** Where the script's opacity is among its values. */
const OPACITY = MV_MUSIC_ITEM_MODEL.index("opacity");

const lastName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** Whether a node and every node above it is there. */
const active = (node: THREE.Object3D): boolean => {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
    return true;
};

/** What a performer holds, in the scene. */
export class MvMusicItem implements MvDrawable, MvMusicItemScripted {
    readonly entry: MvMusicItemEntry;
    readonly model: MvMusicItemModel;
    /** The object the item's tracks animate, under the names of its animation tracks. */
    readonly rig: MvRig;
    /** The game's script on the root of the item: its opacity, and whether it runs. */
    readonly script: MvComponent;
    /** The primitives that are drawn: all of the model's, but those an item that keeps its materials draws with the error shader. */
    readonly draws: readonly MvDraw[];
    /** The materials the script may give the primitives besides those they have now, for the renderer to build their programs beforehand. */
    readonly materials: readonly MvMaterial[];
    /** Whether the game shows the meshes of the item (`MusicItemModel.MeshVisible`); it hides them with the performers' for a cut-in. */
    meshVisible = true;
    private readonly looks: readonly Look[];
    /** The node the item is scaled by, and the scale the item is set up with. */
    private readonly heightNode: THREE.Object3D | null;
    private readonly height: number;
    private readonly scrolled = new Float32Array([1, 1, 0, 0]);

    /**
     * Sets the prefab `model` up as the item `entry` for a performer `setup` says of, with its
     * materials of `shaders`. `note` is told of a material the item cannot be drawn with.
     */
    constructor(entry: MvMusicItemEntry, model: MvMusicItemModel, setup: MvMusicItemSetup, shaders: MvMusicItemShaders, note: (detail: string) => void = () => {}) {
        this.entry = entry;
        this.model = model;
        this.script = MV_MUSIC_ITEM_MODEL.create();
        this.script.values[MV_MUSIC_ITEM_MODEL.index("formationId")] = entry.formation;
        const rig = mvModelRig(entry.tracks.name, model);
        rig.attach("", this.script);
        this.rig = rig;

        // The first node of the name that is there, as the game goes over the item, depth first.
        const named = (name: string): Array<[string, THREE.Object3D]> => [...model.paths].filter(([path, node]) => lastName(path) === name && active(node));
        this.heightNode = named(HEIGHT_NODE)[0]?.[1] ?? null;
        this.height = setup.height;
        this.heightNode?.scale.setScalar(setup.height);
        const adjusters = model.components.filter(component => component.script === MV_KEYBOARD_ADJUSTER);
        for (const [path, node] of named(HEEL_NODE)) {
            // The parts of a keyboard below it that are there, the node itself among them.
            const parts = adjusters.flatMap(component => {
                const part = component.node === path || component.node.startsWith(`${path}/`) ? model.paths.get(component.node) : undefined;
                return part && active(part) ? [[component.node, part] as const] : [];
            });
            if (parts.length === 0) {
                node.position.y = setup.heelOffset;
                continue;
            }
            for (const [partPath, part] of parts) {
                // The scene is Unity's mirror image along x.
                const [x, y, z] = keyboardAdjusted(lastName(partPath), [-part.position.x, part.position.y, part.position.z], setup.heelOffset);
                part.position.set(-x, y, z);
            }
        }

        const looks: Look[] = [];
        const draws: MvDraw[] = [];
        const materials = new Set<MvMaterial>();
        const swapped = new Map<MvMaterial, [MvMaterial, MvMaterial]>();
        for (const draw of model.draws) {
            const own = draw.material;
            if (entry.ownShaders) {
                const name = own.shader.name;
                if (name !== MV_MUSIC_ITEM_OPAQUE_SHADER && name !== MV_MUSIC_ITEM_TRANSPARENT_SHADER && !MV_MUSIC_ITEM_OWN_SHADERS.includes(name)) {
                    note(`${entry.tracks.name}: ${own.name} of ${name} draws as the error shader`);
                    continue;
                }
                draws.push(draw);
                continue;
            }
            // Each mesh has its own pair of materials in the game; those of one material of the prefab are alike, and are made once.
            let pair = swapped.get(own);
            if (!pair) {
                own.set("_CharacterId", entry.formation);
                const opaque = shaders.opaque ? own.copy(shaders.opaque) : own;
                const transparent = shaders.transparent ? own.copy(shaders.transparent) : own;
                for (const material of [opaque, transparent]) material.set("_Transparency", 0);
                swapped.set(own, pair = [opaque, transparent]);
                materials.add(opaque);
                materials.add(transparent);
            }
            draw.material = pair[0];
            looks.push({ draw, opaque: pair[0], transparent: pair[1] });
            draws.push(draw);
        }
        this.looks = looks;
        this.draws = draws;
        this.materials = [...materials];
    }

    /** The game object of the item: the object its activation track switches. */
    get root(): THREE.Object3D {
        return this.model.root;
    }

    /** The item's opacity as its script has it, from 0 to 1. */
    get opacity(): number {
        return this.script.values[OPACITY];
    }

    /** Whether any of the item is drawn by the cameras `views`: it is in the scene and a mesh of it is shown. */
    shownIn(views: number): boolean {
        return views !== 0 && this.model.group.visible && this.model.root.visible && this.model.renderers.some(renderer => renderer.enabled);
    }

    scroll(scale: readonly [number, number], offset: readonly [number, number]): void {
        this.scrolled[0] = scale[0];
        this.scrolled[1] = scale[1];
        this.scrolled[2] = offset[0];
        this.scrolled[3] = offset[1];
    }

    overrideScale(scale: number | null): void {
        this.heightNode?.scale.setScalar(scale === null ? this.height : musicItemOverrideScale(this.height, scale));
    }

    /**
     * What the script does after all animation of a frame: draws the item by its opacity, and gives
     * its materials what they need. `reflectionHidden` says whether the performer at the item's
     * position is left out of the mirror image on the floor.
     */
    lateUpdate(reflectionHidden: boolean): void {
        // A switched-off script keeps what it set last: after a seek into such a span, that of the frame drawn before the seek, as
        // the game keeps it while one scrubs.
        if (!this.script.enabled) return;
        const renderers = this.model.renderers;
        if (this.entry.ownShaders) {
            for (const renderer of renderers) renderer.enabled = this.meshVisible;
            if (!this.meshVisible) return;
            for (const draw of this.draws) if (draw.material.shader.properties.has("_MainTex")) draw.material.set(MAIN_TEXTURE_TILING, this.scrolled);
            return;
        }
        const opacity = this.opacity;
        const look = musicItemLook(opacity, this.meshVisible);
        for (const renderer of renderers) renderer.enabled = look !== "hidden";
        if (look === "hidden") return;
        for (const { draw, opaque, transparent } of this.looks) {
            const material = look === "opaque" ? opaque : transparent;
            draw.material = material;
            material.set("_Transparency", look === "opaque" ? 0 : opacity);
            material.set(MAIN_TEXTURE_TILING, this.scrolled);
            material.set("_CharacterReflectionOff", reflectionHidden ? 1 : 0);
        }
    }

    /** Poses every primitive the cameras `views` draw (`MvScenery.pose`). The world matrices of the scene must be current. */
    pose(views = MV_VIEW_MAIN): void {
        this.model.pose(views);
    }

    dispose(): void {
        this.model.dispose();
    }
}
