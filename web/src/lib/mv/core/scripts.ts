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
 * Unity's `TrailRenderer` (`trails.ts`), as far as the game's clips animate it: the multiplier of
 * its width.
 */
export const MV_TRAIL_RENDERER = new MvComponentClass(96, null, "TrailRenderer", {
    "m_Parameters.widthMultiplier": 1,
});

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
/**
 * The script of the camera of the stage's screens (`components/subCamera.ts`): whether it turns
 * to its target, whether it takes its field of view from `CamParam`, and whether it draws the
 * performers side by side, one for each screen. A clip that points it to another target is not
 * followed: its field is an object, which the player does not animate.
 */
export const MV_SUB_CAMERA = script(GAME, "Sekai.Core.SubCamera", {
    activeTarget: 0,
    useCameraParam: 0,
    isRenderManyCharacter: 0,
});
/** The post-processing of a camera: a script a clip names no class for. */
export const MV_POST_EFFECT = new MvComponentClass(MV_CLASS_SCRIPT, null, "PostEffectV2", {}, { ignored: true });

/**
 * The scripts of the models of a stage, with the values the game's classes start from; a model
 * has its own for each (`components/stage.ts`).
 *
 * `ShaderProperty` gives the materials of its renderer a colour, its own times its strength, and
 * the way its node points upwards; with `autoDisableRenderer`, the renderer is not drawn while
 * the colour is all but clear.
 */
export const MV_SHADER_PROPERTY = script(GAME, "Sekai.Core.ShaderProperty", {
    color: mvColor(1, 1, 1, 1),
    intensity: 1,
    autoDisableRenderer: 0,
});
/** Gives a list of `ShaderProperty` its colour, its strength, or both. */
export const MV_SHADER_PROPERTY_GROUP = script(GAME, "Sekai.Core.ShaderPropertyGroup", {
    color: mvColor(0, 0, 0, 0),
    overrideColor: 0,
    intensity: 0,
    overrideIntensity: 0,
});
/** Turns its node about one of its axes (0 x, 1 y, 2 z) towards the camera that draws. */
export const MV_LOOK_AT_AXIS = script(GAME, "Sekai.Core.LookAtAxis", { axis: mvInt(1) });
/** Puts its node where another object is, which it names. */
export const MV_COPY_TRANSFORM = script(GAME, "Sekai.Core.Live.CopyTransform", {});
/** Scales its node to the height of the performer at one position. */
export const MV_CHARACTER_ADJUSTER = script(GAME, "Sekai.Core.CharacterAdjuster", { _formationId: mvInt(0) });
/**
 * A screen of the stage. `imageType`: 0 it shows what the main camera sees, 1 what the camera of
 * the screens sees, 2 the tiles of its own texture one after another, `tileX` by `tileY` of
 * them at `fps` a second.
 */
export const MV_LIVE_MONITOR = script(GAME, "Sekai.Core.LiveMonitor", {
    time: 0,
    imageType: mvInt(0),
    tileX: mvInt(0),
    tileY: mvInt(0),
    isOverrideBgTextureTilingOffset: 0,
    bgTexTilingX: 1,
    bgTexTilingY: 1,
    bgTexOffsetX: 0,
    bgTexOffsetY: 0,
    fps: mvInt(0),
    brightness: 1,
    fade: 0,
    fadeColor: mvColor(1, 1, 1, 1),
    overrideIntensity: 0,
    intensity: 0.1,
    baseColor: mvColor(0, 0, 0, 1),
    characterIndex: mvInt(0),
});
/** Says, through a track of its own, which cameras draw its node and what hangs from it. */
export const MV_DRAW_CAMERA_SELECT = script(GAME, "Sekai.Core.Live.StageObjDrawCameraSelectController", {});
/**
 * Gives the renderer of its node a strength (`_Intensity`) and the tiling and offset of its
 * texture (`_MainTex_ST`), every frame: on particle systems of the effects.
 */
export const MV_BRIGHTNESS_MATERIAL = script(GAME, "Sekai.Core.Live.MaterialController.BrightnessMaterial", {
    intensity: 0.1,
    mainTexST: mvVector(1, 1, 0, 0),
});
/**
 * Has the particles of its system carry 1 (`mode` 0, additive) or 0 (alpha blended) as the first
 * number of their custom data, the third of their first texture coordinates. None of the game's
 * particle shaders reads more of those than two, so it changes nothing that is drawn.
 */
export const MV_PARTICLE_SHADER_SETTINGS = script(GAME, "Sekai.Core.Live.ParticleShaderSettings", { mode: mvInt(0) });
/**
 * Moves its node, and what hangs from it, to the layer of the cameras `_displayCameraLayerKind`
 * names (0 the main camera alone, 1 the screens' camera alone, 2 both) when a clip changes it
 * from the value it noted (`core/effect.ts` `MvLayerKindWatch`, `effect.ts`).
 */
export const MV_EFFECT_DRAW_CAMERA_SELECT = script(GAME, "Sekai.Core.Live.EffectDrawCameraSelectController", { _displayCameraLayerKind: mvInt(2) });
/** A list of `ShaderProperty` that tracks of colour and of strength drive; the player does not play those tracks yet. */
export const MV_SHADER_PROPERTY_CONTROL_GROUP = script(GAME, "Sekai.Core.ShaderPropertyControlGroup", {}, true);
/**
 * Makes the meshes of its node and of those below it a mirror (`MvRenderer.mirror`), where the
 * video switches the game's mirrors on, and moves the first material of each to the queue
 * before the transparent ones.
 */
export const MV_PLANAR_REFLECTION = script(GAME, "Sekai.Rendering.PlanarReflection", {});
/** Gives the renderer of its node, the water of a stage, what the video's `WaterSurfaceTrack` sets (`MvWaterSurfaceHandler`). */
export const MV_WATER_SURFACE = script(GAME, "Sekai.Rendering.WaterSurfaceController", {});

/**
 * Hangs its node before the main camera and scales it to the camera's field of view
 * (`components/cameraDecoration.ts`). The game adds one to what a video hangs before its camera;
 * one such model of the game stores another on its root, which does the same.
 */
export const MV_CAMERA_DECORATION = script(GAME, "Sekai.CameraDecoration", {});

/**
 * The classes of script a model of a stage may carry, by the name its asset lists them under,
 * and so may what a video hangs before its camera and its effects.
 */
export const MV_STAGE_SCRIPTS: ReadonlyMap<string, MvComponentClass> = new Map([
    MV_SHADER_PROPERTY, MV_SHADER_PROPERTY_GROUP, MV_LOOK_AT_AXIS, MV_COPY_TRANSFORM, MV_CHARACTER_ADJUSTER, MV_LIVE_MONITOR, MV_DRAW_CAMERA_SELECT,
    MV_SHADER_PROPERTY_CONTROL_GROUP, MV_PLANAR_REFLECTION, MV_WATER_SURFACE, MV_CAMERA_DECORATION, MV_BRIGHTNESS_MATERIAL, MV_PARTICLE_SHADER_SETTINGS,
    MV_EFFECT_DRAW_CAMERA_SELECT,
].map(type => [type.script as string, type]));

/**
 * The scripts of the penlights (`components/penlight.ts`). `PenlightParameter`, on the root of
 * the model, gives the material of its renderer the colours and the movements of its children
 * and its own values. Its pattern, where it uses one: `_patternFadePreset` 0 none, 1 a circle,
 * 2 a line; the rotations are in degrees.
 */
export const MV_PENLIGHT_PARAMETER = script(GAME, "Sekai.Live.PenlightParameter", {
    viewThreshold: 1,
    bloomIntensity: 0.5,
    BloomSatMultiplier: 3.5,
    consolidationRateY: 0.2,
    _usePatternTexture: 0,
    _patternFadePreset: mvInt(0),
    _patternAnimation: 0,
    _patternThreshold: 0,
    _patternFade: 0,
    _usePolarPatternAnimation: 0,
    _patternAnimationOffset: mvVector(0, 0),
    _patternAnimationUVRotation: 0,
    _usePolarPatternColor: 0,
    _patternColorOffset: mvVector(0, 0),
    _patternColorUVRotation: 0,
    _usePatternMask: 0,
    _patternMaskThreshold: 0,
});
/** One of the eight colours of the penlights, and how many of them have it. */
export const MV_PENLIGHT_COLOR = script(GAME, "Sekai.Live.PenlightColor", {
    weight: 0,
    color: mvColor(1, 1, 1, 1),
});
/** One of the eight ways the penlights move, and how many of them move so. */
export const MV_PENLIGHT_ANIMATION_KEY = script(GAME, "Sekai.Live.PenlightAnimationKey", {
    weight: 0,
    armPitch: 0,
    armRoll: 0,
    handPitch: 0,
    handRoll: 0,
    yawOffset: 0,
    elbowPosition: mvVector(0, 1, 0),
    centerPosition: mvVector(0, 0),
    armRandomness: mvVector(0, 0),
    handRandomness: mvVector(0, 0),
    yawRandomness: 0,
    armLength: 1,
    handLength: 0.2,
});

/**
 * What steps the hair and the clothes of a character that swing (`physics.ts`): one on the hip
 * for all of them, one on the neck for the hair. A clip switches one off where the motion itself
 * has the swing, and nothing else of it.
 */
export const MV_SPRING_MANAGER = script("ThirdParty.SpringBone", "UTJ.SpringManager", {});
