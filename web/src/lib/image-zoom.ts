/**
 * The arithmetic of the image preview's zoom and pan.
 *
 * Every point and offset is measured in CSS pixels from the centre of the stage; the picture is
 * centred on it and drawn as `translate(x, y) scale(scale)`, where scale 1 is the fitted picture.
 */
export interface ImageSize {
    width: number;
    height: number;
}

export interface ImagePoint {
    x: number;
    y: number;
}

export interface ImageView extends ImagePoint {
    scale: number;
}

export const FITTED_VIEW: ImageView = { x: 0, y: 0, scale: 1 };

/** Small pictures (stickers, banners) are enlarged at most this much when fitted. */
export const FIT_ENLARGEMENT = 1.5;

/** The size of the whole picture inside the stage. */
export function fitImage(stage: ImageSize, natural: ImageSize): ImageSize {
    const ratio = Math.min(stage.width / natural.width, stage.height / natural.height, FIT_ENLARGEMENT);
    return { width: natural.width * ratio, height: natural.height * ratio };
}

/** `step`: what a double tap zooms to, enough to fill the stage; `max`: the closest a pinch gets. */
export function zoomLimits(stage: ImageSize, natural: ImageSize): { step: number; max: number } {
    const fit = fitImage(stage, natural);
    const fill = Math.max(stage.width / fit.width, stage.height / fit.height);
    const step = Math.min(4, Math.max(2.5, fill));
    return { step, max: Math.min(8, Math.max(4, natural.width / fit.width)) };
}

/** How far the picture may move each way before its edge would leave the edge of the stage. */
export function panLimit(stage: ImageSize, natural: ImageSize, scale: number): ImagePoint {
    const fit = fitImage(stage, natural);
    return {
        x: Math.max(0, (fit.width * scale - stage.width) / 2),
        y: Math.max(0, (fit.height * scale - stage.height) / 2),
    };
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function clampView(view: ImageView, stage: ImageSize, natural: ImageSize): ImageView {
    const scale = clamp(view.scale, 1, zoomLimits(stage, natural).max);
    const limit = panLimit(stage, natural, scale);
    return { scale, x: clamp(view.x, -limit.x, limit.x), y: clamp(view.y, -limit.y, limit.y) };
}

/** Zooms to `scale` with the part of the picture under `point` staying where it is. */
export function zoomViewAt(view: ImageView, scale: number, point: ImagePoint, stage: ImageSize, natural: ImageSize): ImageView {
    const next = clamp(scale, 1, zoomLimits(stage, natural).max);
    const change = next / view.scale;
    return clampView({
        scale: next,
        x: point.x - (point.x - view.x) * change,
        y: point.y - (point.y - view.y) * change,
    }, stage, natural);
}
