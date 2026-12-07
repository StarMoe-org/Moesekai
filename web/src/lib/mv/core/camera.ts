/**
 * What the game's scripts work out for the main camera of a video each frame, after its
 * animation: the field of view for the shape of the picture, and how far the camera is lifted
 * for the performer it follows.
 */

/** The shape of picture the cameras of a video are animated for: 16 to 9. */
export const MV_CAMERA_ASPECT = 16 / 9;

/**
 * The vertical field of view, in degrees, for a picture `aspect` wide to 1 high, from the one the
 * animation gives for a picture of 16 to 9. A narrower picture keeps the horizontal field of
 * view, so that nothing is cut off at the sides; a wider one keeps the vertical.
 */
export function verticalFieldOfView(fieldOfView: number, aspect: number): number {
    // The game compares the two as 32-bit floats, so a picture of 16 to 9 in any size is not narrower.
    if (!(Math.fround(aspect) < Math.fround(MV_CAMERA_ASPECT))) return fieldOfView;
    const half = Math.tan(fieldOfView * Math.PI / 360) * MV_CAMERA_ASPECT / aspect;
    return Math.atan(half) * 360 / Math.PI;
}

/**
 * The vertical field of view, in degrees, of a picture of 16 to 9 from that of a picture `aspect`
 * wide to 1 high: what `verticalFieldOfView` widened for a narrower picture, narrowed back (the
 * game's `CalculateInvertVerticalFov`).
 */
export function invertVerticalFieldOfView(fieldOfView: number, aspect: number): number {
    if (!(Math.fround(aspect) < Math.fround(MV_CAMERA_ASPECT))) return fieldOfView;
    const half = Math.tan(fieldOfView * Math.PI / 360) * aspect / MV_CAMERA_ASPECT;
    return Math.atan(half) * 360 / Math.PI;
}

/** The fields of the camera's `CameraAdjustment`. `target` and `secondTarget` are positions of the video, -1 for none. */
export interface MvCameraAdjustment {
    defaultHeight: number;
    secondDefaultHeight: number;
    target: number;
    secondTarget: number;
    targetLerp: number;
}

/**
 * What the adjustment knows of the performers, each list in the order of the video's positions:
 * the height of each character in metres, how far its shoes lift it in this video (0 for a video
 * that does not lift its performers), and how far the video's data says shoes lift a performer
 * of the build the camera was animated for.
 */
export interface MvCameraPerformers {
    heights: readonly number[];
    heelOffsets: readonly number[];
    defaultHeelOffsets: readonly number[];
    /** Who stands in for the performer at a position, once a video has exchanged performers; the position itself otherwise. */
    standIn?: (position: number) => number;
}

const f = Math.fround;
/** The share of a character's height the camera of a video is kept at, as the game has it. */
const EYE_LEVEL = f(0.883);

function liftFor(target: number, adjustment: MvCameraAdjustment, performers: MvCameraPerformers): number {
    if (target === -1) return 0;
    const standIn = performers.standIn?.(target) ?? target;
    const position = standIn < 0 ? target : standIn;
    // A position without a performer has no height, and lifts nothing.
    if (!(position >= 0 && position < performers.heights.length) || !(performers.heights[position] > 0)) return 0;
    // The height the camera was animated for: the second target may have its own.
    const animated = adjustment.secondTarget === target && adjustment.secondDefaultHeight !== 0 ? adjustment.secondDefaultHeight : adjustment.defaultHeight;
    // In the game's 32-bit arithmetic, so that a performer of the height the camera was animated for lifts it by nothing at all.
    return f(f(f(performers.heights[position]) * f(f(performers.heelOffsets[position] ?? 0) + EYE_LEVEL))
        - f(f(animated) * f(f(performers.defaultHeelOffsets[position] ?? 0) + EYE_LEVEL)));
}

/**
 * How far the camera is lifted, in metres: by the difference between the eye level of the
 * performer it follows and that of the height it was animated for, going from the first target
 * to the second as `targetLerp` goes from 0 to 1.
 */
export function cameraLift(adjustment: MvCameraAdjustment, performers: MvCameraPerformers): number {
    const first = liftFor(adjustment.target, adjustment, performers);
    const second = liftFor(adjustment.secondTarget, adjustment, performers);
    const lerp = adjustment.targetLerp;
    return f(first + f(f(second - first) * f(!(lerp > 0) ? 0 : lerp > 1 ? 1 : lerp)));
}
