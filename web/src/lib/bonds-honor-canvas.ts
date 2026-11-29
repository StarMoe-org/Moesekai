/**
 * Draws a bonds honor the way the game composes `UIPartsBondsHonorImage`: the two characters'
 * colours, the shared white pattern, the two SD cutouts, the rarity frame, the word and the level
 * stars. `components/honor/BondsDegreeImage.tsx` draws the same badge as SVG; both read their
 * geometry from `lib/bonds-honor-layout.ts` and their images from `resolveBondsHonorArt()` in
 * `lib/honor-art.ts`, so the preview and the thumbnail cannot drift apart.
 *
 * The player-frame canvas only knows how to scale one finished plate per slot, so the pieces are
 * composed into an offscreen canvas first (`composeBondsHonorCanvas`) and handed over as the slot's
 * `background`. That keeps the frame renderer free of bonds-specific clipping and masks.
 */
import type { BondsHonorArtSpec } from "@/lib/honor-art";

/** The loaded sprites of one bonds badge; any missing piece is skipped. */
export interface BondsHonorArtImages {
    pattern: HTMLImageElement | null;
    leftCharacter: HTMLImageElement | null;
    rightCharacter: HTMLImageElement | null;
    frame: HTMLImageElement | null;
    word: HTMLImageElement | null;
    levelIcon: HTMLImageElement | null;
    levelIconSix: HTMLImageElement | null;
}

function roundedRectPath(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
): void {
    const safe = Math.max(0, Math.min(radius, width / 2, height / 2));
    context.beginPath();
    context.moveTo(x + safe, y);
    context.arcTo(x + width, y, x + width, y + height, safe);
    context.arcTo(x + width, y + height, x, y + height, safe);
    context.arcTo(x, y + height, x, y, safe);
    context.arcTo(x, y, x + width, y, safe);
    context.closePath();
}

/** One SD cutout: in a sub slot the game clips it to a strip from its own edge (see the layout). */
function drawCharacter(
    context: CanvasRenderingContext2D,
    image: HTMLImageElement | null,
    rect: { x: number; y: number; width: number; height: number },
    clip: { x: number; y: number; width: number; height: number } | undefined,
): void {
    if (!image) return;
    context.save();
    if (clip) {
        context.beginPath();
        context.rect(clip.x, clip.y, clip.width, clip.height);
        context.clip();
    }
    context.drawImage(image, rect.x, rect.y, rect.width, rect.height);
    context.restore();
}

function imageWidth(image: HTMLImageElement): number {
    return image.naturalWidth || image.width || 1;
}

function imageHeight(image: HTMLImageElement): number {
    return image.naturalHeight || image.height || 1;
}

/**
 * Draws one bonds badge into `context`, in the layout's own 380x80 / 180x80 coordinates. The caller
 * may have scaled the context already (the preview composes at 2x).
 */
export function drawBondsHonorBadge(
    context: CanvasRenderingContext2D,
    spec: BondsHonorArtSpec,
    images: BondsHonorArtImages,
): void {
    const { layout } = spec;
    const { width, height } = layout;

    // Badge content, clipped to the game's rounded outline (10px inset, 40px corner).
    context.save();
    roundedRectPath(context, 10, 0, width - 20, height, 40);
    context.clip();

    // The right colour fills the badge; the left colour overlaps it past the middle and sits on top.
    if (spec.rightColor) {
        context.fillStyle = spec.rightColor;
        context.fillRect(0, 0, width, height);
    }
    if (spec.leftColor) {
        context.fillStyle = spec.leftColor;
        context.fillRect(
            layout.leftBackground.x,
            layout.leftBackground.y,
            layout.leftBackground.width,
            layout.leftBackground.height,
        );
    }
    if (images.pattern) {
        context.drawImage(images.pattern, 0, 0, width, height);
    } else {
        // The plain ring `BondsDegreeImage` falls back to while the pattern is missing.
        context.save();
        context.strokeStyle = "#ffffff";
        context.lineWidth = 8;
        roundedRectPath(context, 16, 6, width - 32, 68, 34);
        context.stroke();
        context.restore();
    }
    // The right SD is drawn over the left one, exactly like the client's prefab.
    drawCharacter(context, images.leftCharacter, layout.leftCharacter, layout.leftCharacterClip);
    drawCharacter(context, images.rightCharacter, layout.rightCharacter, layout.rightCharacterClip);
    context.restore();

    if (images.frame) context.drawImage(images.frame, 0, 0, width, height);
    if (images.word) {
        context.drawImage(
            images.word,
            (width - imageWidth(images.word)) / 2,
            (height - imageHeight(images.word)) / 2,
        );
    }

    // Level stars: the first five use the one-star sprite, 6+ the level-six sprite — the same
    // restart-at-the-first-slot behaviour the SVG renderer has.
    const drawLevelIcons = (image: HTMLImageElement | null, count: number): void => {
        if (!image) return;
        for (let index = 0; index < count; index += 1) {
            const rect = layout.levelIcon(index);
            context.drawImage(image, rect.x, rect.y, rect.width, rect.height);
        }
    };
    drawLevelIcons(images.levelIcon, spec.levelCount);
    drawLevelIcons(images.levelIconSix, spec.levelSixCount);
}

/**
 * Composes one badge into a canvas at `scale` (2 by default, the preview's own render scale), so
 * the plate stays crisp when the frame renderer scales it into its slot.
 */
export function composeBondsHonorCanvas(
    spec: BondsHonorArtSpec,
    images: BondsHonorArtImages,
    scale = 2,
): HTMLCanvasElement | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(spec.layout.width * scale));
    canvas.height = Math.max(1, Math.round(spec.layout.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.save();
    context.scale(scale, scale);
    drawBondsHonorBadge(context, spec, images);
    context.restore();
    return canvas;
}
