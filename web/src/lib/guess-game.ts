/**
 * What the picture-guessing games share: Guess Who and Guess the Jacket, alone and in a room.
 *
 * A seed has to give every player the same game, so nothing here may depend on the browser:
 * decks are drawn from a list in id order, and colour effects are computed on the pixels
 * (Safari has no `CanvasRenderingContext2D.filter`).
 */
import { getCardDefaultTrainedStatus, isTrainableCard, type ICardInfo } from "@/types/types";

export type DistortionType = "none" | "hue-rotate" | "flip-v" | "flip-h" | "grayscale" | "invert" | "rgb-shuffle";

export interface ActiveDistortion {
    type: DistortionType;
}

const DISTORTION_POOL: ActiveDistortion[] = [
    { type: "none" },
    { type: "hue-rotate" },
    { type: "flip-v" },
    { type: "flip-h" },
    { type: "grayscale" },
    { type: "invert" },
    { type: "rgb-shuffle" },
];

export const DISTORTION_LABEL_KEYS: Record<DistortionType, string> = {
    none: "none",
    "hue-rotate": "hueRotate",
    "flip-v": "flipV",
    "flip-h": "flipH",
    grayscale: "grayscale",
    invert: "invert",
    "rgb-shuffle": "rgbShuffle",
};

export class SeededRandom {
    private seed: number;

    constructor(seed: string) {
        this.seed = SeededRandom.hash(seed || Date.now().toString());
    }

    private static hash(text: string): number {
        let hash = 0;
        for (let i = 0; i < text.length; i++) hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
        return hash;
    }

    next(): number {
        const x = Math.sin(this.seed++) * 10000;
        return x - Math.floor(x);
    }

    /** `count` different items (all of them when there are fewer), in the order drawn. */
    pickMultiple<T>(items: readonly T[], count: number): T[] {
        const pool = [...items];
        const picked: T[] = [];
        while (picked.length < count && pool.length > 0) {
            picked.push(...pool.splice(Math.floor(this.next() * pool.length), 1));
        }
        return picked;
    }
}

/** The questions of one game. */
export function drawDeck<T extends { id: number }>(items: readonly T[], random: SeededRandom, rounds: number): T[] {
    return random.pickMultiple([...items].sort((a, b) => a.id - b.id), rounds);
}

/** One to three effects for a round of the hardest difficulty; drawing "none" leaves one out. */
export function drawDistortions(random: SeededRandom): ActiveDistortion[] {
    const count = Math.floor(random.next() * 3) + 1;
    return random.pickMultiple(DISTORTION_POOL, count).filter(({ type }) => type !== "none");
}

/** Whether a round shows the card's trained picture. Birthday cards have none, a few cards have only that one. */
export function drawTrainedArt(
    card: Pick<ICardInfo, "cardRarityType" | "initialSpecialTrainingStatus" | "specialTrainingPower1BonusFixed" | "specialTrainingPower2BonusFixed" | "specialTrainingPower3BonusFixed">,
    random: SeededRandom,
): boolean {
    const drawn = card.cardRarityType !== "rarity_1" && card.cardRarityType !== "rarity_2" && random.next() > 0.5;
    return getCardDefaultTrainedStatus(card) || (drawn && isTrainableCard(card));
}

type ColourMatrix = readonly [number, number, number, number, number, number, number, number, number];

// The matrices of the CSS filter functions: https://www.w3.org/TR/filter-effects-1/#ShorthandEquivalents
const GRAYSCALE: ColourMatrix = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const HUE_ROTATE_180: ColourMatrix = [-0.574, 1.43, 0.144, 0.426, 0.43, 0.144, 0.426, 1.43, -0.856];
const SATURATE_120: ColourMatrix = [1.1574, -0.143, -0.0144, -0.0426, 1.057, -0.0144, -0.0426, -0.143, 1.1856];
const CONTRAST_130 = 1.3;

function applyMatrix(data: Uint8ClampedArray, m: ColourMatrix): void {
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        data[i] = m[0] * r + m[1] * g + m[2] * b;
        data[i + 1] = m[3] * r + m[4] * g + m[5] * b;
        data[i + 2] = m[6] * r + m[7] * g + m[8] * b;
    }
}

export interface PictureEffects {
    distortions?: readonly ActiveDistortion[];
    /** Stronger colours, as `saturate(120%) contrast(130%)`. */
    vivid?: boolean;
}

/** Applies the colour effects to RGBA pixels, in place. The two flips are drawn, not computed. */
export function applyColourEffects(data: Uint8ClampedArray, { distortions = [], vivid = false }: PictureEffects): void {
    const has = (type: DistortionType) => distortions.some((distortion) => distortion.type === type);
    if (vivid) {
        applyMatrix(data, SATURATE_120);
        for (let i = 0; i < data.length; i++) {
            if (i % 4 !== 3) data[i] = (data[i] - 127.5) * CONTRAST_130 + 127.5;
        }
    }
    if (has("grayscale")) applyMatrix(data, GRAYSCALE);
    if (has("invert")) {
        for (let i = 0; i < data.length; i++) {
            if (i % 4 !== 3) data[i] = 255 - data[i];
        }
    }
    if (has("hue-rotate")) applyMatrix(data, HUE_ROTATE_180);
    if (has("rgb-shuffle")) {
        for (let i = 0; i < data.length; i += 4) {
            const red = data[i];
            data[i] = data[i + 1];
            data[i + 1] = data[i + 2];
            data[i + 2] = red;
        }
    }
}

export interface PictureCrop {
    x: number;
    y: number;
    size: number;
}

/** Draws the cut-out of a round, `size` pixels square, with its effects. */
export function drawRoundPicture(canvas: HTMLCanvasElement, image: HTMLImageElement, crop: PictureCrop, size: number, effects: PictureEffects = {}): void {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    canvas.width = size;
    canvas.height = size;

    const has = (type: DistortionType) => effects.distortions?.some((distortion) => distortion.type === type) ?? false;
    ctx.save();
    if (has("flip-h")) {
        ctx.translate(size, 0);
        ctx.scale(-1, 1);
    }
    if (has("flip-v")) {
        ctx.translate(0, size);
        ctx.scale(1, -1);
    }
    ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
    ctx.restore();

    if (effects.vivid || effects.distortions?.some(({ type }) => type !== "flip-h" && type !== "flip-v" && type !== "none")) {
        const pixels = ctx.getImageData(0, 0, size, size);
        applyColourEffects(pixels.data, effects);
        ctx.putImageData(pixels, 0, 0);
    }
}

export interface LoadedPicture {
    image: HTMLImageElement;
    url: string;
}

/** The first of `urls` that loads, with readable pixels; null when none does. */
export async function loadFirstPicture(urls: readonly string[]): Promise<LoadedPicture | null> {
    for (const url of urls) {
        const image = await new Promise<HTMLImageElement | null>((resolve) => {
            const element = new window.Image();
            element.crossOrigin = "anonymous";
            element.onload = () => resolve(element);
            element.onerror = () => resolve(null);
            element.src = url;
        });
        if (image) return { image, url };
    }
    return null;
}
