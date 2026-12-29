/**
 * What the game's post-processing is set to at one moment of a video: the numbers the game keeps
 * for it beside its camera (`PostEffectV2`). The tracks of the camera's timeline write them
 * (`postTracks.ts`), and the passes read them, each effect only while its numbers say that it
 * shows (`post/pipeline.ts`).
 *
 * The game clamps some of the numbers as they are written and some as they are handed on to the
 * passes; here a number is within both ranges from when it is written. What a pass is told is
 * worked out here as well, as the game works it out from the numbers.
 *
 * Nothing here touches a context.
 */

/** A colour look-up cube: a texture of three dimensions, `size` texels along each. */
export interface MvLut {
    readonly size: number;
}

/** One of the two colour look-ups a frame may go through, the one it comes from and the one it goes to. */
export class MvLutSetting {
    lut: MvLut | null = null;
    /** How much of the look-up shows, 0 to 1. */
    blend = 0;
    /** Where on the picture the look-up is in full, and where there is none of it; both off the picture for one that is in full everywhere. */
    readonly point: [number, number] = [0, 0];
    readonly nonPoint: [number, number] = [0, 0];

    reset(): void {
        this.lut = null;
        this.blend = 0;
        this.point[0] = this.point[1] = this.nonPoint[0] = this.nonPoint[1] = 0;
    }
}

/** The ways the picture is smeared (`DirectionalBlur.BlurType`): along a direction, or away from a point. */
export const MV_BLUR_DIRECTIONAL = 0;
export const MV_BLUR_RADIAL = 1;

/** The ways the colours of the picture are pulled apart (`ChromaticAberrationType`): all of the picture by an offset, or from its middle outwards. */
export const MV_CHROMATIC_FULL_SCREEN = 0;
export const MV_CHROMATIC_LATERAL = 1;

/** The two makes of the blur that glows over the picture (`SaturationBlurVolumeType`); a video's data names one. */
export const MV_SATURATION_BLUR_V1 = 0;
export const MV_SATURATION_BLUR_V2 = 1;

const fround = Math.fround;
const clamp = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value);

/** The colour of a light overlay that changes nothing. */
const NEUTRAL = 0.5;
/** How near two colours or two points are that Unity takes for equal: the square of their distance. */
const SAME = 9.9999994e-11;

function set(target: number[], ...values: number[]): void {
    for (let i = 0; i < target.length; i++) target[i] = values[i];
}

/**
 * `out` as the vector from `from` to `to`, its length, and one over the square of its length, 0
 * for a vector without length: a program finds how far along the vector a point is with that.
 */
function span(out: Float32Array, to: readonly number[], from: readonly number[]): Float32Array {
    const x = fround(to[0] - from[0]), y = fround(to[1] - from[1]);
    const length = fround(Math.sqrt(fround(x * x) + fround(y * y)));
    out[0] = x;
    out[1] = y;
    out[2] = length;
    out[3] = length !== 0 ? 1 / length / length : 0;
    return out;
}

/** The settings of post-processing; as the game makes them, until `reset` or a track says otherwise. */
export class MvPostEffect {
    /** The make of the blur that glows over the picture, from the video's data; no track changes it. */
    saturationBlurType = MV_SATURATION_BLUR_V1;

    // Depth of field: a lens of `focalLength` millimetres opened `aperture` wide, focused `focusDistance` metres away.
    private focusDistanceValue = 10;
    private apertureValue = 32;
    private focalLengthValue = 0;
    /** Whether what is nearer than the focus stays sharp. */
    disableForeBokeh = false;

    // The glow around what is bright.
    private bloomIntensityValue = fround(0.05);
    private bloomScatterValue = 2;
    bloomNewBlend = false;

    /** The light overlay: a colour over the bright end of the picture and one over the dark end, red, green, blue and alpha, and where on the picture each end is. */
    readonly brightColor: number[] = [NEUTRAL, NEUTRAL, NEUTRAL, 1];
    readonly darkColor: number[] = [NEUTRAL, NEUTRAL, NEUTRAL, 1];
    readonly brightPosition: number[] = [0, 0];
    readonly darkPosition: number[] = [0, 0];

    /** The incident light: a light of a colour that falls on the picture from a point, as far as `incidentLength`; its kind is 0 for a flare and 1 for a beam. */
    incidentType = 0;
    readonly incidentColor: number[] = [0, 0, 0, 1];
    readonly incidentPosition: number[] = [0, 0];
    incidentLength = 0;

    // The blur that glows over the picture: how saturated it is, and how much of it shows.
    private satValue = 1;
    private satAlphaValue = 0;
    // The saturation of the picture itself.
    private saturationValue = 1;

    /** The smear: its kind (`MV_BLUR_DIRECTIONAL`, `MV_BLUR_RADIAL`), how strong, which way in degrees for the first and around which point for the second. */
    blurType = MV_BLUR_DIRECTIONAL;
    private blurStrengthValue = 0;
    private blurDirectionValue = 0;
    readonly blurCenter: number[] = [0, 0];

    private solarizationValue = 0;

    /** The picture moved aside: by how much of itself, what shows where it has left (0 its edge, 1 itself again, 2 itself mirrored), and whether what reads the picture by where it is on the screen moves along. */
    readonly uvScrollOffset: number[] = [0, 0];
    uvScrollWrap = 0;
    uvScrollScreen = false;

    // The fades to black and to white, 0.5 for none: after everything, and before what is drawn in front of the camera.
    private fadeOutValue = 0.5;
    private fadeOutLerpValue = 0.5;
    private fadeOutBeforePropValue = 0.5;
    private fadeOutBeforePropLerpValue = 0.5;

    /** The colour look-ups: the one the picture comes from and the one it goes to. */
    readonly frontLut = new MvLutSetting();
    readonly backLut = new MvLutSetting();

    /** The colours pulled apart: the kind (`MV_CHROMATIC_FULL_SCREEN`, `MV_CHROMATIC_LATERAL`), the offsets of red, green and blue for the first and their scales for the second. */
    chromaticType = MV_CHROMATIC_FULL_SCREEN;
    readonly chromaticOffsetR: number[] = [0, 0];
    readonly chromaticOffsetG: number[] = [0, 0];
    readonly chromaticOffsetB: number[] = [0, 0];
    readonly chromaticScale: number[] = [0, 0, 0];

    /** The vignette: its colour, its middle, and how strong, soft and round it is. */
    readonly vignetteColor: number[] = [0, 0, 0];
    readonly vignetteCenter: number[] = [0, 0];
    private vignetteIntensityValue = 0;
    private vignetteSmoothnessValue = fround(0.01);
    private vignetteRoundnessValue = 0;

    /** The ripple over the picture: how strong, how fine and how far along, and the noise that moves it. */
    distortionIntensity = 0;
    distortionScale = 0;
    distortionOffset = 0;
    distortionNoise = false;
    readonly distortionNoiseScale: number[] = [0, 0];
    readonly distortionNoiseSpeed: number[] = [0, 0];
    distortionTime = 0;

    /** Everything as the game makes it, but the make of the blur a video's data names. */
    reset(): void {
        this.focusDistanceValue = 10;
        this.apertureValue = 32;
        this.focalLengthValue = 0;
        this.disableForeBokeh = false;
        this.bloomIntensityValue = fround(0.05);
        this.bloomScatterValue = 2;
        this.bloomNewBlend = false;
        set(this.brightColor, NEUTRAL, NEUTRAL, NEUTRAL, 1);
        set(this.darkColor, NEUTRAL, NEUTRAL, NEUTRAL, 1);
        set(this.brightPosition, 0, 0);
        set(this.darkPosition, 0, 0);
        this.incidentType = 0;
        set(this.incidentColor, 0, 0, 0, 1);
        set(this.incidentPosition, 0, 0);
        this.incidentLength = 0;
        this.satValue = 1;
        this.satAlphaValue = 0;
        this.saturationValue = 1;
        this.blurType = MV_BLUR_DIRECTIONAL;
        this.blurStrengthValue = 0;
        this.blurDirectionValue = 0;
        set(this.blurCenter, 0, 0);
        this.solarizationValue = 0;
        set(this.uvScrollOffset, 0, 0);
        this.uvScrollWrap = 0;
        this.uvScrollScreen = false;
        this.fadeOutValue = this.fadeOutLerpValue = this.fadeOutBeforePropValue = this.fadeOutBeforePropLerpValue = 0.5;
        this.frontLut.reset();
        this.backLut.reset();
        this.chromaticType = MV_CHROMATIC_FULL_SCREEN;
        set(this.chromaticOffsetR, 0, 0);
        set(this.chromaticOffsetG, 0, 0);
        set(this.chromaticOffsetB, 0, 0);
        set(this.chromaticScale, 0, 0, 0);
        set(this.vignetteColor, 0, 0, 0);
        set(this.vignetteCenter, 0, 0);
        this.vignetteIntensityValue = 0;
        this.vignetteSmoothnessValue = fround(0.01);
        this.vignetteRoundnessValue = 0;
        this.distortionIntensity = this.distortionScale = this.distortionOffset = this.distortionTime = 0;
        this.distortionNoise = false;
        set(this.distortionNoiseScale, 0, 0);
        set(this.distortionNoiseSpeed, 0, 0);
    }

    /** How far away the camera is focused, in metres: a tenth of one at the least. */
    get focusDistance(): number {
        return this.focusDistanceValue;
    }

    set focusDistance(value: number) {
        this.focusDistanceValue = fround(Math.max(value, 0.1));
    }

    /** 0 to 32. */
    get aperture(): number {
        return this.apertureValue;
    }

    set aperture(value: number) {
        this.apertureValue = fround(clamp(value, 0, 32));
    }

    /** In millimetres, 0 to 330; nothing is out of focus at 0. */
    get focalLength(): number {
        return this.focalLengthValue;
    }

    set focalLength(value: number) {
        this.focalLengthValue = fround(clamp(value, 0, 330));
    }

    /** 0 to 1. */
    get bloomIntensity(): number {
        return this.bloomIntensityValue;
    }

    set bloomIntensity(value: number) {
        this.bloomIntensityValue = fround(clamp(value, 0, 1));
    }

    /** How far the glow reaches, 0 to 3. */
    get bloomScatter(): number {
        return this.bloomScatterValue;
    }

    set bloomScatter(value: number) {
        this.bloomScatterValue = fround(clamp(value, 0, 3));
    }

    /** The saturation of the blur that glows over the picture, 0 to 2. */
    get sat(): number {
        return this.satValue;
    }

    set sat(value: number) {
        this.satValue = fround(clamp(value, 0, 2));
    }

    /** How much of that blur shows, 0 to 1. */
    get satAlpha(): number {
        return this.satAlphaValue;
    }

    set satAlpha(value: number) {
        this.satAlphaValue = fround(clamp(value, 0, 1));
    }

    /** The saturation of the picture: 0, without colour, to 1, as it is. */
    get saturation(): number {
        return this.saturationValue;
    }

    set saturation(value: number) {
        this.saturationValue = fround(clamp(value, 0, 1));
    }

    /** Not below 0. */
    get blurStrength(): number {
        return this.blurStrengthValue;
    }

    set blurStrength(value: number) {
        this.blurStrengthValue = fround(Math.max(value, 0));
    }

    /** In degrees, 0 to 360. */
    get blurDirection(): number {
        return this.blurDirectionValue;
    }

    set blurDirection(value: number) {
        this.blurDirectionValue = fround(clamp(value, 0, 360));
    }

    /** How far the bright colours of the picture are turned over, 0 to 1. */
    get solarization(): number {
        return this.solarizationValue;
    }

    set solarization(value: number) {
        this.solarizationValue = fround(clamp(value, 0, 1));
    }

    /** The fade after everything: 0 for all the way one way, 1 for all the way the other, 0.5 for none. */
    get fadeOut(): number {
        return this.fadeOutValue;
    }

    set fadeOut(value: number) {
        this.fadeOutValue = fround(clamp(value, 0, 1));
    }

    get fadeOutLerp(): number {
        return this.fadeOutLerpValue;
    }

    set fadeOutLerp(value: number) {
        this.fadeOutLerpValue = fround(clamp(value, 0, 1));
    }

    /** The fade before what is drawn in front of the camera, as `fadeOut`. */
    get fadeOutBeforeProp(): number {
        return this.fadeOutBeforePropValue;
    }

    set fadeOutBeforeProp(value: number) {
        this.fadeOutBeforePropValue = fround(clamp(value, 0, 1));
    }

    get fadeOutBeforePropLerp(): number {
        return this.fadeOutBeforePropLerpValue;
    }

    set fadeOutBeforePropLerp(value: number) {
        this.fadeOutBeforePropLerpValue = fround(clamp(value, 0, 1));
    }

    /** 0 to 1. */
    get vignetteIntensity(): number {
        return this.vignetteIntensityValue;
    }

    set vignetteIntensity(value: number) {
        this.vignetteIntensityValue = fround(clamp(value, 0, 1));
    }

    /** 0.01 to 1. */
    get vignetteSmoothness(): number {
        return this.vignetteSmoothnessValue;
    }

    set vignetteSmoothness(value: number) {
        this.vignetteSmoothnessValue = fround(clamp(value, 0.01, 1));
    }

    /** 0 to 1. */
    get vignetteRoundness(): number {
        return this.vignetteRoundnessValue;
    }

    set vignetteRoundness(value: number) {
        this.vignetteRoundnessValue = fround(clamp(value, 0, 1));
    }

    /** Whether anything is out of focus. */
    get dofActive(): boolean {
        return this.focalLengthValue > 0;
    }

    get bloomActive(): boolean {
        return this.bloomIntensityValue > 0;
    }

    /** Whether either colour of the light overlay is other than the one that changes nothing. */
    get lightOverlayActive(): boolean {
        const other = (color: readonly number[]): boolean => (color[0] - NEUTRAL) ** 2 + (color[1] - NEUTRAL) ** 2 + (color[2] - NEUTRAL) ** 2 + (color[3] - 1) ** 2 >= SAME;
        return other(this.brightColor) || other(this.darkColor);
    }

    get incidentLightActive(): boolean {
        return this.incidentLength > 0;
    }

    get saturationBlurActive(): boolean {
        return this.satAlphaValue > 0;
    }

    get saturationActive(): boolean {
        return Math.abs(fround(this.saturationValue - 1)) > fround(0.01);
    }

    get blurActive(): boolean {
        return this.blurStrengthValue > 0;
    }

    get solarizationActive(): boolean {
        return this.solarizationValue > 0;
    }

    get fadeOutActive(): boolean {
        return Math.abs(fround(this.fadeOutValue - 0.5)) > fround(0.01) || Math.abs(fround(this.fadeOutLerpValue - 0.5)) > fround(0.01);
    }

    get fadeOutBeforePropActive(): boolean {
        return Math.abs(fround(this.fadeOutBeforePropValue - 0.5)) > fround(0.01) || Math.abs(fround(this.fadeOutBeforePropLerpValue - 0.5)) > fround(0.01);
    }

    /** Whether either look-up is there and shows. */
    get lutActive(): boolean {
        return (this.frontLut.lut !== null && this.frontLut.blend > 0) || (this.backLut.lut !== null && this.backLut.blend > 0);
    }

    get chromaticActive(): boolean {
        const moved = (offset: readonly number[]): boolean => offset[0] ** 2 + offset[1] ** 2 >= SAME;
        return moved(this.chromaticOffsetR) || moved(this.chromaticOffsetG) || moved(this.chromaticOffsetB) || this.chromaticScale.some(scale => scale !== 0);
    }

    get vignetteActive(): boolean {
        return this.vignetteIntensityValue > 0;
    }

    get distortionActive(): boolean {
        return this.distortionIntensity > 0;
    }

    /**
     * `_CoCParams`, by which every program that draws the scene says how far out of focus a pixel
     * is: the distance in focus, and the size of the blur a point far away has, in the game's
     * measure. No blur while nothing is out of focus.
     */
    cocParams(out: Float32Array): Float32Array {
        const distance = this.focusDistanceValue, focal = fround(this.focalLengthValue / 1000);
        out[0] = distance;
        out[1] = this.dofActive ? fround(focal * fround(this.focalLengthValue / this.apertureValue)) / fround(distance - focal) : 0;
        out[2] = out[3] = 0;
        return out;
    }

    /** `_LightVector`: from the dark end of the light overlay to its bright end, the length of that and one over its square. */
    lightVector(out: Float32Array): Float32Array {
        return span(out, this.brightPosition, this.darkPosition);
    }

    /** `_IncidentLightVector`: where the incident light comes from, one over the square of how far it reaches, and its kind. */
    incidentLightVector(out: Float32Array): Float32Array {
        const length = this.incidentLength;
        out[0] = this.incidentPosition[0];
        out[1] = this.incidentPosition[1];
        out[2] = length > 0 ? 1 / length / length : 0;
        out[3] = this.incidentType;
        return out;
    }

    /** `_FrontLutVector` and `_BackLutVector`: from where a look-up is not to where it is in full, as `lightVector`. */
    lutVector(out: Float32Array, setting: MvLutSetting): Float32Array {
        return span(out, setting.point, setting.nonPoint);
    }

    /** `_DirBlurDirection`: the way the picture is smeared, a direction of 0 degrees being upwards and one of 90 to the right. */
    blurVector(out: Float32Array): Float32Array {
        const angle = fround(fround(90 - this.blurDirectionValue) * fround(Math.PI / 180));
        out[0] = Math.cos(angle);
        out[1] = Math.sin(angle);
        return out;
    }

    /** `_Vignette_Params1`: the colour of the vignette, and how round it is. */
    vignetteParams1(out: Float32Array): Float32Array {
        out[0] = this.vignetteColor[0];
        out[1] = this.vignetteColor[1];
        out[2] = this.vignetteColor[2];
        out[3] = this.vignetteRoundnessValue;
        return out;
    }

    /** `_Vignette_Params2`: the middle of the vignette, how strong and how soft it is. */
    vignetteParams2(out: Float32Array): Float32Array {
        out[0] = this.vignetteCenter[0];
        out[1] = this.vignetteCenter[1];
        out[2] = this.vignetteIntensityValue;
        out[3] = this.vignetteSmoothnessValue;
        return out;
    }

    /** `_SekaiScreenDistortionParam`: how strong, how fine and how far along the ripple is, and whether noise moves it. Nothing while there is no ripple. */
    distortionParam(out: Float32Array): Float32Array {
        const on = this.distortionActive;
        out[0] = on ? this.distortionIntensity : 0;
        out[1] = on ? this.distortionScale : 0;
        out[2] = on ? this.distortionOffset : 0;
        out[3] = on && this.distortionNoise ? 1 : 0;
        return out;
    }

    /** `_SekaiScreenDistortionNoiseTextureParam`: how often the noise repeats, and how far it has moved. */
    distortionNoiseParam(out: Float32Array): Float32Array {
        const on = this.distortionActive;
        out[0] = on ? this.distortionNoiseScale[0] : 0;
        out[1] = on ? this.distortionNoiseScale[1] : 0;
        out[2] = on ? fround(this.distortionTime * this.distortionNoiseSpeed[0]) : 0;
        out[3] = on ? fround(this.distortionTime * this.distortionNoiseSpeed[1]) : 0;
        return out;
    }

    /** `_FadeOutParams`: the fade after everything, from -1 to 1 with 0 for none. */
    fadeOutParams(out: Float32Array): Float32Array {
        out[0] = fround(this.fadeOutValue + this.fadeOutValue) - 1;
        out[1] = fround(this.fadeOutLerpValue + this.fadeOutLerpValue) - 1;
        out[2] = out[3] = 0;
        return out;
    }

    /** `_FadeOutBeforeProp` and `_FadeOutBeforePropLerp`: the fade before what is in front of the camera, as `fadeOutParams`; 0 while there is none. */
    fadeOutBeforePropParams(out: Float32Array): Float32Array {
        const on = this.fadeOutBeforePropActive;
        out[0] = on ? fround(this.fadeOutBeforePropValue + this.fadeOutBeforePropValue) - 1 : 0;
        out[1] = on ? fround(this.fadeOutBeforePropLerpValue + this.fadeOutBeforePropLerpValue) - 1 : 0;
        return out;
    }
}
