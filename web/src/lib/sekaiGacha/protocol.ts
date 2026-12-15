/**
 * Messages between the gacha page and the SekaiGacha stage iframe (protocol v1+, documented in
 * the build's WebGL template). The page draws the cards; the stage only plays them.
 *
 * Page → stage:
 * - `play` (1–10 cards revealed in order, each its asset name and rarity, plus the server `region`
 *   and Settings `assetSource` line), `skip`, `finish`, `mute`
 * - `costume` (optional custom 3D character outfit + cross-character hair swap in canonical GLB
 *   mode reading `storage.pjsk.moe`, or legacy bundle-URL mode)
 * - `hair-tweak` (60fps live hair-swap vertex tweaks)
 * - `screenshot`, `record-start`, `record-stop` (cross-origin-safe canvas capture inside iframe)
 *
 * Stage → page: engine download progress, phase changes, rejected commands, capture results.
 */

const PREFIX = "sekai-gacha:";

/** At most ten cards are revealed per presentation, as in the game. */
export const SEKAI_GACHA_MAX_CARDS = 10;

/** `tap`: the intro waits on its loop, showing the game's TAP TO START, until the reader taps the stage. */
export type SekaiGachaPhase = "booting" | "ready" | "loading" | "tap" | "intro" | "reveal" | "complete" | "error";

const PHASES: readonly SekaiGachaPhase[] = ["booting", "ready", "loading", "tap", "intro", "reveal", "complete", "error"];

export type SekaiGachaMessage =
    | { kind: "loader"; progress: number }
    | { kind: "state"; phase: SekaiGachaPhase; revealed: number; total: number; card?: string; error?: string }
    | { kind: "rejected"; code: string; message: string }
    | { kind: "screenshot-result"; ok: boolean; dataUrl?: string; width?: number; height?: number; error?: string }
    | { kind: "record-state"; recording: boolean; elapsedMs: number }
    | { kind: "record-result"; ok: boolean; mimeType?: string; blob?: Blob; error?: string }
    | { kind: "hotkey"; key: "r" | "s" };

/** The rarities the stage has presentations for, in masterdata's `cardRarityType` spelling. */
export type SekaiGachaRarity = "rarity_2" | "rarity_3" | "rarity_4" | "rarity_birthday";

export interface SekaiGachaCard {
    id: string;
    rarity: SekaiGachaRarity;
    /** The card's name; the unit name on ★2 cards. */
    prefix?: string;
    /** The gacha phrase; the stage shows it from ★3 up, as the game does. */
    phrase?: string;
}

interface PlayableCard {
    assetbundleName: string;
    cardRarityType: string;
    prefix?: string;
    gachaPhrase?: string;
}

/** The Settings asset CDN line the stage fetches card art and voices from. */
export type SekaiGachaAssetSource = "main" | "backup";

/** One canonical `costume-model` asset resolved from `storage.pjsk.moe`. */
export interface SekaiGachaCanonicalPart {
    modelUrl: string;
    componentsUrl?: string;
    /** Map from glTF image index (as string `"0"`, `"1"`, ...) to its PNG member URL. */
    textures: Record<string, string>;
}

/** Optional colour-variation texture URLs (`_C`, `_S`, `_H`). */
export interface SekaiGachaColorUrls {
    colorUrl?: string;
    shadowUrl?: string;
    valueUrl?: string;
}

export interface SekaiGachaHairTweaksPayload {
    fitBlend: number;
    scaleX: number;
    scaleY: number;
    scaleZ: number;
    offsetYMm: number;
    offsetZMm: number;
}

/** Canonical Route A payload consumed by `GachaCanonicalGlbLoader` in Unity WebGL. */
export interface SekaiGachaCanonicalCostume {
    mode: "canonical";
    characterId: number;
    unit: string;
    faceId: string;
    donorFaceId?: string;
    body: SekaiGachaCanonicalPart;
    bodyColors?: SekaiGachaColorUrls;
    face: SekaiGachaCanonicalPart;
    accessory?: SekaiGachaCanonicalPart & {
        attachPoint: string;
        optionalTransformUrl?: string;
    };
    accessoryColors?: SekaiGachaColorUrls;
    skinColors: [string, string, string];
    heightCm: number;
    normalizeHeight: boolean;
    stripExtraCurves: boolean;
    hairSwap?: {
        enabled: true;
        donorHair: SekaiGachaCanonicalPart;
        stripDonorAcc: boolean;
        fitDeltaBase64: string;
        hairMainDataUrl?: string;
        hairShadowDataUrl?: string;
        hairPosXMainDataUrl?: string;
        hairPosXShadowDataUrl?: string;
        faceMainDataUrl?: string;
        faceShadowDataUrl?: string;
        tweaks: SekaiGachaHairTweaksPayload;
    };
}

/** Legacy Route B UnityFS bundle URLs payload kept for backward compatibility. */
export interface SekaiGachaBundleCostume {
    mode: "bundle";
    characterId: number;
    unit: string;
    faceId: string;
    attachPoint: string;
    skinColors: [string, string, string];
    heightCm: number;
    normalizeHeight: boolean;
    stripExtraCurves: boolean;
    bundleUrls: {
        body: string;
        bodyColor?: string;
        face: string;
        accessory?: string;
        accessoryColor?: string;
        donorHair?: string;
        hairFitDelta?: string;
        donorHairPosXMain?: string;
        donorHairPosXShadow?: string;
    };
    hairSwapEnabled?: boolean;
    stripDonorAcc?: boolean;
    hairTweaks?: SekaiGachaHairTweaksPayload;
}

export type SekaiGachaCostumePayload = SekaiGachaCanonicalCostume | SekaiGachaBundleCostume;

export type SekaiGachaCommand =
    | { type: "sekai-gacha:play"; cards: SekaiGachaCard[]; region: SekaiGachaRegion; assetSource: SekaiGachaAssetSource }
    /** The game's skip: passes the intro and skippable cards, stopping on each 4★, birthday or new 3★ card. */
    | { type: "sekai-gacha:skip" }
    /** Ends the presentation at once. */
    | { type: "sekai-gacha:finish" }
    | { type: "sekai-gacha:mute"; muted: boolean }
    | { type: "sekai-gacha:costume"; enabled: false }
    | ({ type: "sekai-gacha:costume"; enabled: true } & SekaiGachaCostumePayload)
    | ({ type: "sekai-gacha:hair-tweak" } & SekaiGachaHairTweaksPayload)
    | { type: "sekai-gacha:screenshot" }
    | { type: "sekai-gacha:record-start"; fps?: number }
    | { type: "sekai-gacha:record-stop" };

const CARD_NAME = /^res\d+_no\d+$/;
const RARITIES: readonly string[] = ["rarity_2", "rarity_3", "rarity_4", "rarity_birthday"];
/** What the stage accepts as card text: one line of at most 64 characters. */
const MAX_TEXT = 64;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** Text the stage would refuse is left out, so one card's text never stops the whole pull. */
const cardText = (value: unknown) => typeof value === "string" && value.length <= MAX_TEXT && !CONTROL.test(value) ? value : undefined;

/** Whether the stage can play this card: its asset name and a rarity it has a presentation for. */
export function isSekaiGachaCard(card: { assetbundleName: string; cardRarityType: string }): boolean {
    return CARD_NAME.test(card.assetbundleName) && RARITIES.includes(card.cardRarityType);
}

/** The server the cards' master data (and so their name and phrase) comes from. */
export type SekaiGachaRegion = "jp" | "en" | "tw" | "cn" | "kr";

export function playCommand(
    cards: PlayableCard[],
    region: SekaiGachaRegion,
    assetSource: SekaiGachaAssetSource = "main",
): SekaiGachaCommand {
    if (cards.length < 1 || cards.length > SEKAI_GACHA_MAX_CARDS || !cards.every(isSekaiGachaCard)) {
        throw new Error("sekai_gacha_invalid_cards");
    }
    return {
        type: `${PREFIX}play`,
        cards: cards.map(card => ({
            id: card.assetbundleName,
            rarity: card.cardRarityType as SekaiGachaRarity,
            prefix: cardText(card.prefix),
            phrase: cardText(card.gachaPhrase),
        })),
        region,
        assetSource,
    };
}

export function resetCostumeCommand(): SekaiGachaCommand {
    return { type: `${PREFIX}costume`, enabled: false };
}

export function costumeCommand(payload: SekaiGachaCostumePayload): SekaiGachaCommand {
    return { type: `${PREFIX}costume`, enabled: true, ...payload };
}

export function hairTweakCommand(tweaks: SekaiGachaHairTweaksPayload): SekaiGachaCommand {
    return { type: `${PREFIX}hair-tweak`, ...tweaks };
}

const count = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= SEKAI_GACHA_MAX_CARDS ? value : 0;
const text = (value: unknown) => typeof value === "string" ? value.slice(0, 500) : undefined;

/** Reads one message from the stage; anything that is not a v1 stage message gives null. */
export function readStageMessage(data: unknown): SekaiGachaMessage | null {
    if (!data || typeof data !== "object") return null;
    const message = data as Record<string, unknown>;
    if (message.v !== 1 || typeof message.type !== "string" || !message.type.startsWith(PREFIX)) return null;
    switch (message.type.slice(PREFIX.length)) {
        case "loader": {
            const progress = typeof message.progress === "number" && Number.isFinite(message.progress) ? message.progress : 0;
            return { kind: "loader", progress: Math.min(1, Math.max(0, progress)) };
        }
        case "state": {
            const phase = PHASES.find(item => item === message.phase);
            if (!phase) return null;
            return { kind: "state", phase, revealed: count(message.revealed), total: count(message.total), card: text(message.card), error: text(message.error) };
        }
        case "error":
            return { kind: "rejected", code: text(message.code) ?? "", message: text(message.message) ?? "" };
        case "screenshot-result": {
            const ok = message.ok === true;
            const dataUrl = typeof message.dataUrl === "string" && message.dataUrl.startsWith("data:image/") ? message.dataUrl : undefined;
            const width = typeof message.width === "number" && Number.isFinite(message.width) ? message.width : undefined;
            const height = typeof message.height === "number" && Number.isFinite(message.height) ? message.height : undefined;
            return { kind: "screenshot-result", ok, dataUrl, width, height, error: text(message.error) };
        }
        case "record-state": {
            const recording = message.recording === true;
            const elapsedMs = typeof message.elapsedMs === "number" && Number.isFinite(message.elapsedMs) ? Math.max(0, message.elapsedMs) : 0;
            return { kind: "record-state", recording, elapsedMs };
        }
        case "record-result": {
            const ok = message.ok === true;
            const mimeType = typeof message.mimeType === "string" ? message.mimeType.slice(0, 80) : undefined;
            const blob = typeof Blob !== "undefined" && message.blob instanceof Blob ? message.blob : undefined;
            return { kind: "record-result", ok, mimeType, blob, error: text(message.error) };
        }
        case "hotkey": {
            if (message.key !== "r" && message.key !== "s") return null;
            return { kind: "hotkey", key: message.key };
        }
        default:
            return null;
    }
}
