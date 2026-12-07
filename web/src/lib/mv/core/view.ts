/**
 * The cameras of the game that draw a video, one bit each: the main camera, whose picture is the
 * video, and the camera of the stage's screens (`SubCamera`), which sees the stage from elsewhere
 * for the screens that show it. A renderer or a performer says by these which of them draw it.
 *
 * The game says it by layers: what is on `MainCamera` only the main camera draws, what is on
 * `SubCamera` only the other, and what is on `LiveMV`, where everything of a video starts, both.
 * The draw-camera-select tracks move a performer or a part of a stage between the three.
 */
import { MV_CAMERAS_MAIN, MV_CAMERAS_SUB } from "./tracks.ts";

export const MV_VIEW_MAIN = 1;
export const MV_VIEW_SUB = 2;
export const MV_VIEW_ALL = MV_VIEW_MAIN | MV_VIEW_SUB;

/** The cameras that draw what a `DisplayCameraLayerKinds` value (`drawCameras`) is set for. */
export function mvViewsOf(kind: number): number {
    if (kind === MV_CAMERAS_MAIN) return MV_VIEW_MAIN;
    if (kind === MV_CAMERAS_SUB) return MV_VIEW_SUB;
    return MV_VIEW_ALL;
}
