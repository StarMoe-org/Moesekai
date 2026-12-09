/**
 * The composite of the game's post-processing: the one pass that makes the picture that is shown
 * out of the frame and of what the passes before it made. Here is what its program is told, from
 * the settings of the moment (`core/postEffect.ts`).
 *
 * The program comes in variants by keyword, one keyword for each effect that takes work, and an
 * effect that does not show leaves its keyword off: the variant then has none of its code, and
 * reads none of what is set for it. The smear, which is not in the composite but in the pass after
 * it, has its keywords here too, and the passes of the smear read what is set for it here. The vignette, the fade before what is in front of the camera,
 * the turning over of bright colours, the ripple and the moving aside of the picture are in every
 * variant, and are told to do nothing where they do not show.
 */
import { MV_BLUR_DIRECTIONAL, MV_SATURATION_BLUR_V2, type MvLutSetting, type MvPostEffect } from "../core/postEffect.ts";
import type { MvLutTexture } from "../gl/texture.ts";
import type { MvPostSource } from "./painter.ts";

/** WebGL's `TEXTURE_3D`. */
const TEXTURE_3D = 0x806f;

/** The keyword of the composite that adds the glow, which `MvPostPipeline.render` names once the glow is made. */
export const MV_BLOOM_KEYWORD = "_BLOOM";

const NOWHERE: readonly number[] = [0, 0];
const NO_VECTOR: readonly number[] = [0, 0, 0, 0];

/** What the composite is told of one of the two colour look-ups, by the names its program has for them. */
interface LutNames {
    readonly texture: string;
    readonly nonPosition: string;
    readonly vector: string;
    readonly blend: string;
}

const FRONT: LutNames = { texture: "_FrontLut", nonPosition: "_FrontNonLutPosition", vector: "_FrontLutVector", blend: "_FrontLutBlend" };
const BACK: LutNames = { texture: "_BackLut", nonPosition: "_BackNonLutPosition", vector: "_BackLutVector", blend: "_BackLutBlend" };

/** What the composite is told for one frame. */
export class MvUber {
    /** The keywords of the effects that show, as of the last `update`; the passes before the composite add those of what they made. */
    readonly keywords = new Set<string>();
    private readonly vignette1 = new Float32Array(4);
    private readonly vignette2 = new Float32Array(4);
    private readonly distortion = new Float32Array(4);
    private readonly noise = new Float32Array(4);
    private readonly before = new Float32Array(2);
    private readonly light = new Float32Array(4);
    private readonly incident = new Float32Array(4);
    private readonly front = new Float32Array(4);
    private readonly back = new Float32Array(4);
    private readonly blurDirection = new Float32Array(2);

    /**
     * Has `source` say what the composite reads of the settings `effect`, and `keywords` name the
     * effects among them that show (`keywordsOf`, but for the glow). `noLut` is a look-up to stand in where one of the two is not
     * there.
     */
    update(effect: MvPostEffect, source: MvPostSource, noLut: WebGLTexture): void {
        this.keywords.clear();
        MvUber.keywordsOf(effect, this.keywords, false);

        source.set("_Vignette_Params1", effect.vignetteParams1(this.vignette1));
        source.set("_Vignette_Params2", effect.vignetteParams2(this.vignette2));
        source.set("_SekaiScreenDistortionParam", effect.distortionParam(this.distortion));
        source.set("_SekaiScreenDistortionNoiseTextureParam", effect.distortionNoiseParam(this.noise));
        source.set("_MainCameraUvScrollOffset", effect.uvScrollOffset);
        source.set("_MainCameraUvScrollWrapMode", effect.uvScrollWrap);
        source.set("_MainCameraUvScrollApplyToScreenPos", effect.uvScrollScreen ? 1 : 0);
        source.set("_Solarisation", effect.solarization);
        const before = effect.fadeOutBeforePropParams(this.before);
        source.set("_FadeOutBeforeProp", before[0]);
        source.set("_FadeOutBeforePropLerp", before[1]);

        if (effect.lightOverlayActive) {
            source.set("_BrightColor", effect.brightColor);
            source.set("_DarkColor", effect.darkColor);
            source.set("_DarkPosition", effect.darkPosition);
            source.set("_LightVector", effect.lightVector(this.light));
        }
        if (effect.incidentLightActive) {
            source.set("_IncidentLightColor", effect.incidentColor);
            source.set("_IncidentLightVector", effect.incidentLightVector(this.incident));
        }
        if (effect.blurActive) {
            source.set("_DirBlurStrength", effect.blurStrength);
            if (effect.blurType === MV_BLUR_DIRECTIONAL) source.set("_DirBlurDirection", effect.blurVector(this.blurDirection));
            else source.set("_DirBlurCenterPosition", effect.blurCenter);
        }
        if (effect.saturationActive) source.set("_Saturation", effect.saturation);
        if (effect.chromaticActive) {
            source.set("_ChromaticAberrationParamType", effect.chromaticType);
            source.set("_ChromaticAberrationOffsetR", effect.chromaticOffsetR);
            source.set("_ChromaticAberrationOffsetG", effect.chromaticOffsetG);
            source.set("_ChromaticAberrationOffsetB", effect.chromaticOffsetB);
            source.set("_ChromaticAberrationScale", effect.chromaticScale);
        }
        if (effect.lutActive) {
            // Where both are there, the program finds a colour in either by the size of the second.
            this.lut(effect, source, FRONT, effect.frontLut, this.front, noLut);
            this.lut(effect, source, BACK, effect.backLut, this.back, noLut);
        }
    }

    /**
     * The keywords the composite is drawn with for the settings `effect`, added to `keywords`:
     * the variant a frame with these settings needs. The glow's is among them unless `bloom` is
     * false, since the glow's pass names it (`MvPostPipeline.render`).
     */
    static keywordsOf(effect: MvPostEffect, keywords = new Set<string>(), bloom = true): Set<string> {
        if (effect.lightOverlayActive) keywords.add("_LIGHT_OVERLAY");
        if (effect.incidentLightActive) keywords.add("_INCIDENT_LIGHT");
        if (effect.saturationBlurActive) keywords.add(effect.saturationBlurType === MV_SATURATION_BLUR_V2 ? "_SATURATION_BLUR_V2" : "_SATURATION_BLUR_V1");
        if (effect.blurActive) keywords.add(effect.blurType === MV_BLUR_DIRECTIONAL ? "_DIRECTIONAL_BLUR" : "_RADIAL_BLUR");
        if (effect.saturationActive) keywords.add("_SATURATION");
        if (effect.chromaticActive) keywords.add("_CHROMATIC_ABERRATION");
        if (effect.lutActive) keywords.add("_COLOR_LUT");
        if (bloom && effect.bloomActive) keywords.add(MV_BLOOM_KEYWORD);
        return keywords;
    }

    private lut(effect: MvPostEffect, source: MvPostSource, names: LutNames, setting: MvLutSetting, vector: Float32Array, noLut: WebGLTexture): void {
        const lut = setting.lut as MvLutTexture | null;
        if (!lut) {
            source.sample(names.texture, noLut, null, TEXTURE_3D);
            source.set(names.nonPosition, NOWHERE);
            source.set(names.vector, NO_VECTOR);
            source.set(names.blend, 0);
            return;
        }
        source.sample(names.texture, lut.handle, null, TEXTURE_3D);
        // A colour is found in the middles of the texels: from half a texel in, over all but one.
        source.set("_HalfCol", 0.5 / lut.size);
        source.set("_Threshold", (lut.size - 1) / lut.size);
        source.set(names.nonPosition, setting.nonPoint);
        source.set(names.vector, effect.lutVector(vector, setting));
        source.set(names.blend, setting.blend);
    }
}
