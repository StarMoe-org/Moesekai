/**
 * The script on a character's face that keeps its eyes (`SekaiCharacterEye`). Every frame it
 * sets, on the materials of the face:
 *
 * - which tile of their textures the eyes and their highlights show;
 * - the tint of the eyes, and the glow of the highlights;
 * - whether each eye is shut, read from the blend shapes that shut it, for the materials that
 *   draw differently over a shut eye;
 * - how much of the light the eyes and their highlights take.
 *
 * A timeline animates the fields of the script like those of any component.
 */
import type { MvComponent } from "../core/components.ts";
import { MV_CHARACTER_EYE } from "../core/scripts.ts";
import type { MvDrawRenderer } from "../draw.ts";
import type { MvMaterial } from "../material.ts";

/** The node of a character the script is on. */
export const MV_EYE_NODE = "Face";

const EYE_SHADER = "Sekai/Live/Character/Eye-Base";
const HIGHLIGHT_SHADER = "Sekai/Live/Character/Eye-Highlight";
const LASH_MATERIAL = "Eyelash";
/** The blend shapes that shut the left eye and the right. */
const SHUT_LEFT = ["BS_eye.eye_close", "BS_eye.eye_wink_L"];
const SHUT_RIGHT = ["BS_eye.eye_close", "BS_eye.eye_wink_R"];
/** The weight from which an eye counts as shut; 100 applies a blend shape fully. */
const SHUT = 99.9;
const FULL_WEIGHT = 100;

const LIGHT = MV_CHARACTER_EYE.index("lightInfluence");
const HIGHLIGHT_LIGHT = MV_CHARACTER_EYE.index("lightInfluenceForEyeHighlight");
const TINT = MV_CHARACTER_EYE.index("tintColor.r");
const EMISSION = MV_CHARACTER_EYE.index("emissionColor.r");
const EYE_TILING = MV_CHARACTER_EYE.index("baseTiling.TileX");
const HIGHLIGHT_TILING = MV_CHARACTER_EYE.index("highlightTiling.TileX");

/** One blend shape of the face, on one primitive of its mesh. */
interface Weight {
    influences: number[];
    index: number;
    full: number;
}

export class MvCharacterEye {
    /** The fields of the script. */
    readonly component: MvComponent = MV_CHARACTER_EYE.create();
    private readonly eye: MvMaterial | null = null;
    private readonly highlight: MvMaterial | null = null;
    private readonly lash: MvMaterial | null = null;
    private readonly left: Weight[];
    private readonly right: Weight[];

    /** `face`: the node of the character the script is on, with its mesh. */
    constructor(face: MvDrawRenderer) {
        for (const material of face.materials) {
            if (!this.lash && material.name.includes(LASH_MATERIAL)) this.lash = material;
            if (material.shader.name === EYE_SHADER) this.eye = material;
            else if (material.shader.name === HIGHLIGHT_SHADER) this.highlight = material;
        }
        // The eye is shut when the first primitive that has the shape says so: the primitives of a mesh share their weights.
        const weights = (names: string[]): Weight[] => names.flatMap(name => {
            for (const mesh of face.meshes) {
                const index = mesh.morphTargetDictionary?.[name];
                const influences = mesh.morphTargetInfluences;
                if (index === undefined || !influences) continue;
                return [{ influences, index, full: (mesh.userData as { fullWeights?: number[] }).fullWeights?.[index] || FULL_WEIGHT }];
            }
            return [];
        });
        this.left = weights(SHUT_LEFT);
        this.right = weights(SHUT_RIGHT);
    }

    private tile(material: MvMaterial | null, at: number): void {
        if (!material) return;
        const values = this.component.values;
        const columns = Math.trunc(values[at]), rows = Math.trunc(values[at + 1]), sample = Math.trunc(values[at + 2]);
        // The tiles are counted along the rows from the top.
        if (columns === 0 || rows === 0) material.offset("_MainTex", 0, 0);
        else material.offset("_MainTex", (sample % columns) / columns, 1 - Math.trunc(sample / rows) / rows);
    }

    update(): void {
        const { eye, highlight, lash } = this;
        const values = this.component.values;
        this.tile(eye, EYE_TILING);
        this.tile(highlight, HIGHLIGHT_TILING);
        const tint = [values[TINT], values[TINT + 1], values[TINT + 2], values[TINT + 3]];
        eye?.set("_TintColor", tint);
        highlight?.set("_TintColor", tint);
        highlight?.set("_EmissionColor", [values[EMISSION], values[EMISSION + 1], values[EMISSION + 2], values[EMISSION + 3]]);
        const shut = (weights: Weight[]): number => {
            let most = 0;
            for (const weight of weights) most = Math.max(most, weight.influences[weight.index] * weight.full);
            return most >= SHUT ? 1 : 0;
        };
        const left = shut(this.left), right = shut(this.right);
        for (const material of [eye, highlight, lash]) {
            material?.set("_IsLeftEyeClose", left);
            material?.set("_IsRightEyeClose", right);
        }
        eye?.set("_LightInfluence", values[LIGHT]);
        highlight?.set("_LightInfluenceForEyeHighlight", values[HIGHLIGHT_LIGHT]);
    }
}
