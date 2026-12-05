/**
 * The classes of component a video's clips animate, with the values the game's objects have when
 * a video starts: those of the game's prefabs (`core/common/camera`, `core/common/light`, a
 * character's face), after what the game sets on them before it binds the timelines.
 *
 * Fields are listed by the names the game's classes serialize them under, which is how a clip
 * names them. A class marked as ignored is one the player knows and does not act on yet.
 */
import { MV_CLASS_SCRIPT, MvComponentClass, mvColor, mvInt, mvVector } from "./components.ts";

const script = (assembly: string, name: string, fields: ConstructorParameters<typeof MvComponentClass>[3], ignored = false): MvComponentClass => (
    new MvComponentClass(MV_CLASS_SCRIPT, `${assembly}/${name}`, name.slice(name.lastIndexOf(".") + 1), fields, { ignored })
);
const GAME = "Assembly-CSharp";
const RENDERING = "Unity.RenderPipelines.Universal.Runtime";

/**
 * Unity's `Camera`. The field of view is in degrees, vertical. The game sets it anew after the
 * animation of every frame (`core/camera.ts`), so the focal length a clip animates changes
 * nothing; nor do the focus and the barrel of a physical camera, which the game's render
 * pipeline does not read.
 */
export const MV_CAMERA = new MvComponentClass(20, null, "Camera", {
    "field of view": 50,
    "near clip plane": 0.1,
    "far clip plane": 500,
}, { unused: ["m_FocalLength", "m_FocusDistance", "m_BarrelClipping"] });

/**
 * Lifts the camera for the performer it follows: `target` and `secondTarget` are positions of the
 * video, -1 for none, and `targetLerp` goes from the first to the second.
 */
export const MV_CAMERA_ADJUSTMENT = script(GAME, "Sekai.Core.CameraAdjustment", {
    defaultHeight: 1.6,
    secondDefaultHeight: 0,
    target: mvInt(-1),
    secondTarget: mvInt(-1),
    targetLerp: 0,
});

/** The light all characters share: it shines along the forward axis of its object. */
export const MV_DIRECTIONAL_LIGHT = script(GAME, "Sekai.SekaiDirectionalLight", {
    shadowColor: mvColor(1, 1, 1, 1),
    shadowThreshold: 0.40625,
});

/** How that light has the shadows of the characters drawn, as the game initializes it when the light starts. `fade`: 0 the shadow fades out, 1 it spreads. */
export const MV_CHARACTER_DIRECTIONAL_LIGHT = script(GAME, "Sekai.SekaiCharacterDirectionalLight", {
    useFaceShadowLimiter: 1,
    faceShadowLimitRange: 0,
    shadowTexWeight: 1,
    useShadowFade: 0,
    fade: mvInt(1),
    shadowWidth: 0,
    useHsvControl: 0,
    hue: 0,
    saturation: 0.5,
    value: 0.5,
    contrast: 0.5,
});

/** The ambient light of the characters of one position. */
export const MV_CHARACTER_AMBIENT_LIGHT = script(GAME, "Sekai.Core.SekaiCharacterAmbientLight", {
    ambientColor: mvColor(0.5, 0.5, 0.5, 1),
    intensity: 1,
    specularColor: mvColor(1, 1, 1, 1),
    outlineColor: mvColor(0, 0, 0, 1),
    outlineBlending: 0.5,
});

/**
 * The rim light of the characters of one position. The prefab's range is 1; the game sets 9 when
 * it puts the light into a video. `directionMode`: 0 the light shines along the forward axis of
 * its object, 1 along `rimDirectionVector` as the main camera sees it.
 */
export const MV_CHARACTER_RIM_LIGHT = script(GAME, "Sekai.Core.SekaiCharacterRimLight", {
    rimColor: mvColor(1, 1, 1, 1),
    range: 9,
    edgeSmoothness: 0.001,
    emission: 0,
    directionMode: mvInt(0),
    rimDirectionVector: mvVector(-1, 0, 0),
    lightInfluence: 1,
    isUseShadowColor: 0,
    shadowRimColor: mvColor(0, 0, 0, 1),
    shadowSharpness: 0.5,
});

/** The fog and the strength of all lights. `quality` is the level of detail the shaders are held to; the player draws at the highest. */
export const MV_GLOBAL_SETTINGS = script(GAME, "Sekai.Core.SekaiGlobalSettings", {
    fogColor: mvColor(1, 1, 1, 1),
    fogStart: 1,
    fogEnd: 300,
    intensity: 1,
    quality: mvInt(500),
});

/** The eyes of a face: which tile of their textures shows, their tint, and how much of the light they take. */
export const MV_CHARACTER_EYE = script(RENDERING, "Sekai.Rendering.SekaiCharacterEye", {
    lightInfluence: 1,
    lightInfluenceForEyeHighlight: 1,
    tintColor: mvColor(1, 1, 1, 1),
    emissionColor: mvColor(0, 0, 0, 1),
    "baseTiling.TileX": mvInt(2),
    "baseTiling.TileY": mvInt(2),
    "baseTiling.Sample": mvInt(0),
    "highlightTiling.TileX": mvInt(5),
    "highlightTiling.TileY": mvInt(5),
    "highlightTiling.Sample": mvInt(0),
});

/**
 * The light of the stage: its colour and strength, and how bright what glows on the stage is.
 * The shaders of characters do not read it.
 */
export const MV_AMBIENT_LIGHT = script(GAME, "Sekai.SekaiAmbientLight", {
    ambientColor: mvColor(0.503, 0.503, 0.503, 1),
    intensity: 1,
    glowIntensity: 1,
});
/** The shadows characters cast on the stage. */
export const MV_CHARACTER_SHADOW_LIGHT = script(GAME, "Sekai.Core.SekaiGlobalCharacterShadowLight", {}, true);
/** The camera of the stage's screens. */
export const MV_SUB_CAMERA = script(GAME, "Sekai.Core.SubCamera", {}, true);
/** The post-processing of a camera: a script a clip names no class for. */
export const MV_POST_EFFECT = new MvComponentClass(MV_CLASS_SCRIPT, null, "PostEffectV2", {}, { ignored: true });

/**
 * What steps the hair and the clothes of a character that swing (`physics.ts`): one on the hip
 * for all of them, one on the neck for the hair. A clip switches one off where the motion itself
 * has the swing, and nothing else of it.
 */
export const MV_SPRING_MANAGER = script("ThirdParty.SpringBone", "UTJ.SpringManager", {});
