/**
 * The penlights of the audience (sekai-exporter `docs/spec/music-video-penlight.md`): thousands
 * of sticks of light in one mesh, which wave and change colour as the video's `penlight`
 * timeline says.
 *
 * The game puts the model up with the stage, at the middle of the scene, under the name
 * `penlight`. Its script `PenlightParameter`, on the root, replaces every child of the root with
 * eight colours (`Color_00` to `Color_07`, each a `PenlightColor`) and eight movements (`Anim_00`
 * to `Anim_07`, each a `PenlightAnimationKey`), all with the values their classes start from;
 * the tracks of the timeline animate those by their names, and the root by its own where it has
 * an animator. After the animation of every frame the script gives the material of the root's
 * renderer the colours and the movements (`core/penlight.ts`) and its own values, and as it
 * starts the box of that renderer in the scene (`_Bounds`).
 *
 * The shader works out where each stick goes from its vertices, in the model's own space, and
 * lays a pattern over the sticks by where they are in Unity's world: the model is drawn in
 * Unity's space (`MvDraw.unitySpace`).
 *
 * In the game the script runs before the animation of a frame; here after it, as the scripts of
 * the stage do (`components/stage.ts`). The material's keyword for the pattern follows the
 * script's field: the game switches it only as the field changes, and the material of every
 * penlight model has it as the field has it. A model without the script, as the empty one many
 * videos name, is drawn as its material is, and nothing replaces its children.
 */
import * as THREE from "three";
import { MvRig } from "../binding.ts";
import { mvFillComponent, mvFlag, type MvComponent } from "../core/components.ts";
import { MV_PENLIGHT_COLORS, MV_PENLIGHT_MOVES, MV_PENLIGHT_SLOTS, mvPenlightMove, mvPenlightSlots } from "../core/penlight.ts";
import { MV_PENLIGHT_ANIMATION_KEY, MV_PENLIGHT_COLOR, MV_PENLIGHT_PARAMETER } from "../core/scripts.ts";
import { mvWorldBox } from "../core/sort.ts";
import { MV_VIEW_MAIN } from "../core/view.ts";
import type { MvDrawRenderer } from "../draw.ts";
import { MvMaterialOverrides } from "../material.ts";
import type { MvScenery } from "../scenery.ts";

/** The name the game gives the model, which the track of its root names. */
export const MV_PENLIGHT_NAME = "penlight";
/** The names of the children the script makes, which the tracks of the colours and the movements name. */
export const MV_PENLIGHT_COLOR_NAME = "Color_";
export const MV_PENLIGHT_MOVE_NAME = "Anim_";

const VIEW_THRESHOLD = MV_PENLIGHT_PARAMETER.index("viewThreshold");
const CONSOLIDATION = MV_PENLIGHT_PARAMETER.index("consolidationRateY");
const BLOOM_INTENSITY = MV_PENLIGHT_PARAMETER.index("bloomIntensity");
const BLOOM_SATURATION = MV_PENLIGHT_PARAMETER.index("BloomSatMultiplier");
const USE_PATTERN = MV_PENLIGHT_PARAMETER.index("_usePatternTexture");
const PATTERN_FADE_PRESET = MV_PENLIGHT_PARAMETER.index("_patternFadePreset");
const PATTERN_ANIMATION = MV_PENLIGHT_PARAMETER.index("_patternAnimation");
const PATTERN_THRESHOLD = MV_PENLIGHT_PARAMETER.index("_patternThreshold");
const PATTERN_FADE = MV_PENLIGHT_PARAMETER.index("_patternFade");
const PATTERN_ANIMATION_OFFSET = MV_PENLIGHT_PARAMETER.index("_patternAnimationOffset.x");
const PATTERN_COLOR_OFFSET = MV_PENLIGHT_PARAMETER.index("_patternColorOffset.x");
const PATTERN_ANIMATION_TURN = MV_PENLIGHT_PARAMETER.index("_patternAnimationUVRotation");
const PATTERN_COLOR_TURN = MV_PENLIGHT_PARAMETER.index("_patternColorUVRotation");
const PATTERN_MASK = MV_PENLIGHT_PARAMETER.index("_usePatternMask");
const PATTERN_MASK_THRESHOLD = MV_PENLIGHT_PARAMETER.index("_patternMaskThreshold");
const POLAR_ANIMATION = MV_PENLIGHT_PARAMETER.index("_usePolarPatternAnimation");
const POLAR_COLOR = MV_PENLIGHT_PARAMETER.index("_usePolarPatternColor");
const COLOR_WEIGHT = MV_PENLIGHT_COLOR.index("weight");
const COLOR_RED = MV_PENLIGHT_COLOR.index("color.r");
const MOVE_WEIGHT = MV_PENLIGHT_ANIMATION_KEY.index("weight");
/** The keyword of the material while it lays the pattern over the sticks. */
export const MV_PENLIGHT_PATTERN_KEYWORD = "_USE_PATTERN_TEXTURE";
/** Degrees to radians, as the game works it out in single precision. */
const RADIANS = Math.fround(Math.fround(Math.PI) / 180);

/** The penlights of a video in the scene. */
export class MvPenlight {
    readonly model: MvScenery;
    /** The objects the tracks of the timeline animate, each by the name of its track. */
    readonly rigs: readonly MvRig[];
    /** The script of the root; null for a model without it. */
    private readonly parameter: MvComponent | null;
    private readonly colors: MvComponent[] = [];
    private readonly moves: MvComponent[] = [];
    /** The renderer of the root, which the script gives its values; null where the root draws nothing. */
    private readonly renderer: MvDrawRenderer | null;
    private readonly colorWeights = new Float64Array(MV_PENLIGHT_COLORS);
    private readonly colorValues = new Float64Array(MV_PENLIGHT_COLORS * 3);
    private readonly moveWeights = new Float64Array(MV_PENLIGHT_MOVES);
    private readonly slots = new Float32Array(MV_PENLIGHT_SLOTS * 4);
    private readonly keys = new Float32Array(MV_PENLIGHT_MOVES * 16);
    private readonly animationOffset = new Float32Array(4);
    private readonly colorOffset = new Float32Array(4);

    /** Puts the penlights together from their model, read in Unity's space (`loadPenlight` in `scenery.ts`). */
    constructor(model: MvScenery) {
        this.model = model;
        const root = model.root;
        this.renderer = model.renderers.find(drawn => drawn.node === root) ?? null;
        const stored = model.components.find(component => component.script === MV_PENLIGHT_PARAMETER.script && component.node === "");
        const rigs: MvRig[] = [];
        let parameter: MvComponent | null = null;
        if (stored) {
            parameter = MV_PENLIGHT_PARAMETER.create();
            parameter.enabled = stored.enabled;
            mvFillComponent(parameter, stored.fields);
            // The children the model stores are not there: the script's own take their places.
            for (const [path, node] of model.paths) if (!path.includes("/")) node.visible = false;
            for (let i = 0; i < MV_PENLIGHT_COLORS; i++) {
                const rig = new MvRig(`${MV_PENLIGHT_COLOR_NAME}${String(i).padStart(2, "0")}`, new THREE.Group());
                this.colors.push(rig.attach("", MV_PENLIGHT_COLOR.create()));
                rigs.push(rig);
            }
            for (let i = 0; i < MV_PENLIGHT_MOVES; i++) {
                const rig = new MvRig(`${MV_PENLIGHT_MOVE_NAME}${String(i).padStart(2, "0")}`, new THREE.Group());
                this.moves.push(rig.attach("", MV_PENLIGHT_ANIMATION_KEY.create()));
                rigs.push(rig);
            }
        }
        this.parameter = parameter;
        if (model.animated) {
            const rig = new MvRig(MV_PENLIGHT_NAME, root);
            // Without the script the children stay, and the track may move them.
            if (!parameter) for (const [path, node] of model.paths) rig.node(path, node);
            for (const drawn of model.renderers) {
                if (drawn.node === root) rig.renderer("", drawn);
            }
            if (parameter) rig.attach("", parameter);
            rigs.push(rig);
        }
        this.rigs = rigs;
        if (parameter && this.renderer?.bounds) {
            // The box of the renderer in Unity's world as the model is put up: its middle and its size across x and z.
            model.group.updateMatrixWorld(true);
            const box = mvWorldBox(new Float64Array(6), this.renderer.frame.matrixWorld.elements, this.renderer.bounds);
            const overrides = this.renderer.overrides ??= new MvMaterialOverrides();
            overrides.set("_Bounds", new Float32Array([-box[0], box[2], box[3] + box[3], box[5] + box[5]]));
        }
    }

    /** What the script does after the animation of a frame: gives the material the colours, the movements and its values. */
    update(): void {
        const parameter = this.parameter, renderer = this.renderer;
        if (!parameter || !parameter.enabled || !renderer) return;
        const { colorWeights, colorValues, moveWeights, slots, keys } = this;
        this.colors.forEach((color, i) => {
            colorWeights[i] = color.values[COLOR_WEIGHT];
            for (let c = 0; c < 3; c++) colorValues[i * 3 + c] = color.values[COLOR_RED + c];
        });
        this.moves.forEach((move, i) => {
            moveWeights[i] = move.values[MOVE_WEIGHT];
            mvPenlightMove(keys, i * 16, move.values);
        });
        mvPenlightSlots(slots, colorWeights, colorValues, moveWeights);
        const values = parameter.values;
        const overrides = renderer.overrides ??= new MvMaterialOverrides();
        overrides.set("_ColorArray", slots);
        overrides.set("hlslcc_mtx4x4_AnimationKey", keys);
        overrides.set("_ViewThreshold", values[VIEW_THRESHOLD]);
        overrides.set("_ConsolidationRateY", values[CONSOLIDATION]);
        overrides.set("_Intensity", values[BLOOM_INTENSITY]);
        overrides.set("_BloomSat", values[BLOOM_SATURATION]);
        // The pattern.
        for (const material of renderer.materials) material.keyword(MV_PENLIGHT_PATTERN_KEYWORD, mvFlag(values[USE_PATTERN]));
        overrides.set("_PatternFadePreset", Math.trunc(values[PATTERN_FADE_PRESET]));
        overrides.set("_PatternAnimation", values[PATTERN_ANIMATION]);
        overrides.set("_PatternThreshold", values[PATTERN_THRESHOLD]);
        overrides.set("_PatternFade", values[PATTERN_FADE]);
        this.animationOffset[0] = values[PATTERN_ANIMATION_OFFSET];
        this.animationOffset[1] = values[PATTERN_ANIMATION_OFFSET + 1];
        overrides.set("_PatternAnimationOffset", this.animationOffset);
        this.colorOffset[0] = values[PATTERN_COLOR_OFFSET];
        this.colorOffset[1] = values[PATTERN_COLOR_OFFSET + 1];
        overrides.set("_PatternColorOffset", this.colorOffset);
        overrides.set("_PatternAnimationUVRotation", Math.fround(values[PATTERN_ANIMATION_TURN]) * RADIANS);
        overrides.set("_PatternColorUVRotation", Math.fround(values[PATTERN_COLOR_TURN]) * RADIANS);
        overrides.set("_UsePatternMask", mvFlag(values[PATTERN_MASK]) ? 1 : 0);
        overrides.set("_PatternMaskThreshold", values[PATTERN_MASK_THRESHOLD]);
        overrides.set("_PolarPatternAnimation", mvFlag(values[POLAR_ANIMATION]) ? 1 : 0);
        overrides.set("_PolarPatternColor", mvFlag(values[POLAR_COLOR]) ? 1 : 0);
    }

    /** Poses the model for the cameras `views` (`MvScenery.pose`). The world matrices of the scene must be current. */
    pose(views = MV_VIEW_MAIN): void {
        this.model.pose(views);
    }

    dispose(): void {
        this.model.dispose();
    }
}
