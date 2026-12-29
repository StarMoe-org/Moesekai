"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import SekaiCardThumbnail from "@/components/cards/SekaiCardThumbnail";
import { Button, Icon, IconButton, LinearProgress, LoadingIndicator, Snackbar, cn, useOverlay } from "@/components/md3";
import { OverlayParentContext } from "@/components/md3/useOverlay";
import {
    mdClose,
    mdError,
    mdFullscreen,
    mdFullscreenExit,
    mdPhotoCamera,
    mdRefresh,
    mdReplay,
    mdStopCircle,
    mdVideocam,
    mdViewInAr,
    mdVolumeOff,
    mdVolumeUp,
} from "@/components/md3/icons";
import { getAssetLine, MOE_LOGO_URL } from "@/lib/assets";
import { md3EffectsDefault, md3SpatialDefault, reducedMotionFade } from "@/lib/motion";
import { costume3dRegions, type Costume3dRegion } from "@/lib/costume3d/config";
import { sekaiGachaOrigin, sekaiGachaUrl } from "@/lib/sekaiGacha/config";
import {
    gachaCostumeCacheKey,
    resolveGachaCanonicalCostume,
    type GachaCostumeSelection,
} from "@/lib/sekaiGacha/costume";
import {
    costumeCommand,
    hairTweakCommand,
    playCommand,
    readStageMessage,
    resetCostumeCommand,
    type SekaiGachaCommand,
    type SekaiGachaPhase,
} from "@/lib/sekaiGacha/protocol";
import type { ICardInfo } from "@/types/types";

export interface GachaStageCard {
    card: ICardInfo;
    trained: boolean;
    pickup: boolean;
}

/** One presentation. A new `id` plays `cards` (1–10, revealed in order). */
export interface GachaStageRequest {
    id: number;
    cards: GachaStageCard[];
}

interface Props {
    request: GachaStageRequest;
    open: boolean;
    onClose(): void;
    /** Draws again with the same spin and plays the new result. */
    onAgain(): void;
    againLabel: string;
    title: string;
    logoUrl: string;
    backdropUrl: string;
    /** Optional custom 3D dress-up (+ hair swap) applied to the gacha presentation character. */
    costumeSelection?: GachaCostumeSelection | null;
}

function formatRecTime(ms: number): string {
    const totalSec = Math.max(0, ms) / 1000;
    const m = Math.floor(totalSec / 60);
    const s = Math.floor(totalSec % 60);
    const d = Math.floor((totalSec * 10) % 10);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${d}`;
}

function downloadStamp(): string {
    const now = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

function triggerDownloadUrl(url: string, filename: string): void {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

interface StageState {
    phase: SekaiGachaPhase;
    revealed: number;
    total: number;
    error?: string;
}

const MUTED_KEY = "gacha-stage-3d-muted";
const PLAYING: readonly SekaiGachaPhase[] = ["loading", "tap", "intro", "reveal"];
const isFourStar = (card: ICardInfo) => card.cardRarityType === "rarity_4" || card.cardRarityType === "rarity_birthday";

function readMuted(): boolean {
    try { return localStorage.getItem(MUTED_KEY) === "1"; } catch { return false; }
}

/**
 * Full-screen stage for the 3D gacha presentation. The Unity build runs in a cross-origin
 * iframe that stays loaded while this component is mounted, so later draws start at once;
 * closing only hides it (a hidden cross-origin frame is throttled by the browser).
 */
export default function GachaStage3d({ request, open, onClose, onAgain, againLabel, title, logoUrl, backdropUrl, costumeSelection }: Props) {
    const { t } = useI18n();
    const reduced = useReducedMotion();
    const { mounted, overlayRef, overlayContext, onFocusCapture } = useOverlay(open, onClose);
    const frame = useRef<HTMLIFrameElement>(null);
    const [frameKey, setFrameKey] = useState(0);
    const [frameLoaded, setFrameLoaded] = useState(false);
    const [engineReady, setEngineReady] = useState(false);
    const [loader, setLoader] = useState(0);
    const [stage, setStage] = useState<StageState>({ phase: "booting", revealed: 0, total: 0 });
    const [muted, setMuted] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
    const [costumePreparing, setCostumePreparing] = useState(false);
    const [recording, setRecording] = useState(false);
    const [recordElapsedMs, setRecordElapsedMs] = useState(0);
    const [toast, setToast] = useState<string | null>(null);
    // The newest request the stage has not accepted yet, and the one it is playing.
    const wanted = useRef<GachaStageRequest | null>(null);
    const playing = useRef<GachaStageRequest | null>(null);
    const mutedRef = useRef(false);
    const openRef = useRef(open);
    const stageRef = useRef(stage);
    const recordingRef = useRef(false);
    const costumeRef = useRef(costumeSelection);
    const sentCostumeKeyRef = useRef<string | null>(null);
    const sentTweaksKeyRef = useRef<string | null>(null);
    const flushingRef = useRef(false);
    const captureTimerRef = useRef<number | null>(null);
    const origin = sekaiGachaOrigin();
    // The cards come from this server's master data; the stage picks the font for their text from it
    // and loads card art and voices from the chosen asset line.
    const { assetSource, serverSource } = useTheme();
    const assetLine = getAssetLine(assetSource);
    const availableCostumeRegions = costume3dRegions();
    const costumeRegion: Costume3dRegion = availableCostumeRegions.includes(serverSource as Costume3dRegion)
        ? (serverSource as Costume3dRegion)
        : (availableCostumeRegions[0] ?? "jp");

    useEffect(() => { costumeRef.current = costumeSelection; }, [costumeSelection]);
    useEffect(() => { recordingRef.current = recording; }, [recording]);

    useEffect(() => {
        const value = readMuted();
        setMuted(value);
        mutedRef.current = value;
        setFullscreenAvailable(Boolean(document.fullscreenEnabled));
    }, []);
    useEffect(() => { stageRef.current = stage; }, [stage]);
    // Declared before the effects that send commands, so they see the current value.
    useEffect(() => { openRef.current = open; }, [open]);

    const post = useCallback((command: SekaiGachaCommand) => {
        frame.current?.contentWindow?.postMessage(command, origin);
    }, [origin]);

    // Hands the newest request to the stage once it can take one. Resolves any enabled custom
    // 3D costume (+ hair swap) from canonical storage before posting `play`.
    const flush = useCallback(() => {
        const next = wanted.current;
        if (!next || !frameLoaded || flushingRef.current || PLAYING.includes(stageRef.current.phase)) return;
        wanted.current = null;
        playing.current = next;
        flushingRef.current = true;

        const run = async () => {
            const sel = costumeRef.current;
            const wantCustom = Boolean(sel?.enabled);
            const desiredKey = wantCustom && sel ? gachaCostumeCacheKey(sel, costumeRegion) : null;
            const desiredTweaksKey = wantCustom && sel?.hairSwap.enabled
                ? JSON.stringify(sel.hairSwap.tweaks)
                : null;

            if (wantCustom && sel && desiredKey !== sentCostumeKeyRef.current) {
                setCostumePreparing(true);
                try {
                    const { payload } = await resolveGachaCanonicalCostume(sel, costumeRegion);
                    post(costumeCommand(payload));
                    sentCostumeKeyRef.current = desiredKey;
                    sentTweaksKeyRef.current = desiredTweaksKey;
                } catch (error) {
                    console.warn("[sekai-gacha] custom costume resolve failed", error);
                    setToast(t("page.gacha.stage3d.costumeFallbackToast"));
                    if (sentCostumeKeyRef.current !== null) {
                        post(resetCostumeCommand());
                        sentCostumeKeyRef.current = null;
                        sentTweaksKeyRef.current = null;
                    }
                } finally {
                    setCostumePreparing(false);
                }
            } else if (wantCustom && sel && desiredTweaksKey && desiredTweaksKey !== sentTweaksKeyRef.current) {
                post(hairTweakCommand(sel.hairSwap.tweaks));
                sentTweaksKeyRef.current = desiredTweaksKey;
            } else if (!wantCustom && sentCostumeKeyRef.current !== null) {
                post(resetCostumeCommand());
                sentCostumeKeyRef.current = null;
                sentTweaksKeyRef.current = null;
            }

            post({ type: "sekai-gacha:mute", muted: mutedRef.current || !openRef.current });
            post(playCommand(next.cards.map(item => item.card), serverSource, assetLine));
            if (stageRef.current.phase !== "booting") {
                const state = { phase: "loading" as const, revealed: 0, total: next.cards.length };
                stageRef.current = state;
                setStage(state);
            }
        };

        void run().finally(() => {
            flushingRef.current = false;
            if (wanted.current) flush();
        });
    }, [frameLoaded, post, serverSource, costumeRegion, assetLine, t]);

    useEffect(() => {
        if (playing.current?.id === request.id || wanted.current?.id === request.id) return;
        wanted.current = request;
        flush();
    }, [request, flush]);

    useEffect(() => {
        if (!frameLoaded) return;
        if (open) {
            post({ type: "sekai-gacha:mute", muted: mutedRef.current });
            return;
        }
        // Hidden: silence it, stop any active recording, and end a running presentation at once.
        post({ type: "sekai-gacha:mute", muted: true });
        if (recordingRef.current) post({ type: "sekai-gacha:record-stop" });
        if (PLAYING.includes(stageRef.current.phase)) post({ type: "sekai-gacha:finish" });
        if (document.fullscreenElement && document.fullscreenElement === overlayRef.current) void document.exitFullscreen().catch(() => {});
    }, [open, frameLoaded, post, overlayRef]);

    const clearCaptureTimer = useCallback(() => {
        if (captureTimerRef.current !== null) {
            window.clearTimeout(captureTimerRef.current);
            captureTimerRef.current = null;
        }
    }, []);

    const requestScreenshot = useCallback(() => {
        if (!frameLoaded || !engineReady) return;
        clearCaptureTimer();
        captureTimerRef.current = window.setTimeout(() => {
            captureTimerRef.current = null;
            setToast(t("page.gacha.stage3d.captureUnsupported"));
        }, 2500);
        post({ type: "sekai-gacha:screenshot" });
    }, [frameLoaded, engineReady, clearCaptureTimer, post, t]);

    const toggleRecording = useCallback(() => {
        if (!frameLoaded || !engineReady) return;
        clearCaptureTimer();
        if (recordingRef.current) {
            post({ type: "sekai-gacha:record-stop" });
        } else {
            captureTimerRef.current = window.setTimeout(() => {
                captureTimerRef.current = null;
                setToast(t("page.gacha.stage3d.captureUnsupported"));
            }, 2500);
            post({ type: "sekai-gacha:record-start", fps: 60 });
        }
    }, [frameLoaded, engineReady, clearCaptureTimer, post, t]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
            const k = event.key.toLowerCase();
            if (k === "s") {
                event.preventDefault();
                requestScreenshot();
            } else if (k === "r") {
                event.preventDefault();
                toggleRecording();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, requestScreenshot, toggleRecording]);

    useEffect(() => () => clearCaptureTimer(), [clearCaptureTimer]);

    useEffect(() => {
        const receive = (event: MessageEvent) => {
            if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
            const message = readStageMessage(event.data);
            if (!message) return;
            if (message.kind === "loader") {
                setLoader(message.progress);
            } else if (message.kind === "state") {
                if (message.phase !== "booting" && message.phase !== "error") setEngineReady(true);
                const state = { phase: message.phase, revealed: message.revealed, total: message.total, error: message.error };
                stageRef.current = state;
                setStage(state);
                flush();
            } else if (message.kind === "screenshot-result") {
                clearCaptureTimer();
                if (message.ok && message.dataUrl) {
                    triggerDownloadUrl(message.dataUrl, `moesekai-gacha-${downloadStamp()}.png`);
                    setToast(t("page.gacha.stage3d.screenshotSaved"));
                } else {
                    setToast(t("page.gacha.stage3d.screenshotFailed"));
                }
            } else if (message.kind === "record-state") {
                clearCaptureTimer();
                setRecording(message.recording);
                setRecordElapsedMs(message.elapsedMs);
            } else if (message.kind === "record-result") {
                clearCaptureTimer();
                setRecording(false);
                if (message.ok && message.blob) {
                    const ext = message.mimeType?.includes("mp4") ? "mp4" : "webm";
                    const url = URL.createObjectURL(message.blob);
                    triggerDownloadUrl(url, `moesekai-gacha-${downloadStamp()}.${ext}`);
                    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                    setToast(t("page.gacha.stage3d.recordSaved"));
                } else {
                    setToast(t("page.gacha.stage3d.recordFailed"));
                }
            } else if (message.kind === "hotkey") {
                if (message.key === "s") requestScreenshot();
                else if (message.key === "r") toggleRecording();
            } else if (message.code === "busy" && playing.current) {
                // Refused because the previous presentation was still ending: send it again then.
                wanted.current ??= playing.current;
            } else if (
                message.code === "unknown_command"
                || message.code === "unknown_type"
                || message.code === "unsupported"
                || (
                    message.code === "invalid_message"
                    && /sekai-gacha:(costume|hair-tweak|screenshot|record-start|record-stop)\b/.test(message.message)
                )
            ) {
                // Older deployed WebGL builds (e.g. 1.5.0) reject newer optional commands with
                // `invalid_message` (mentioning the unrecognized `sekai-gacha:*` command type)
                // instead of a dedicated unknown_command code.
                clearCaptureTimer();
                setToast(t("page.gacha.stage3d.featureRequiresNewerStage"));
            } else {
                console.warn("[sekai-gacha] command rejected", message.code, message.message);
                const state = { phase: "error" as const, revealed: 0, total: 0, error: `${message.code}: ${message.message}` };
                stageRef.current = state;
                setStage(state);
            }
        };
        window.addEventListener("message", receive);
        return () => window.removeEventListener("message", receive);
    }, [origin, flush, clearCaptureTimer, requestScreenshot, toggleRecording, t]);

    useEffect(() => { flush(); }, [frameLoaded, flush]);

    useEffect(() => {
        const change = () => setFullscreen(Boolean(overlayRef.current && document.fullscreenElement === overlayRef.current));
        document.addEventListener("fullscreenchange", change);
        return () => document.removeEventListener("fullscreenchange", change);
    }, [overlayRef]);

    const toggleMuted = () => {
        const value = !muted;
        setMuted(value);
        mutedRef.current = value;
        try { localStorage.setItem(MUTED_KEY, value ? "1" : "0"); } catch { /* storage unavailable */ }
        post({ type: "sekai-gacha:mute", muted: value });
    };
    const toggleFullscreen = () => {
        const root = overlayRef.current;
        if (!root) return;
        if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => {});
        else void root.requestFullscreen?.().catch(() => setFullscreenAvailable(false));
    };
    const retry = () => {
        if (!engineReady) {
            // The engine itself failed to start: load the page again.
            wanted.current = playing.current ?? request;
            playing.current = null;
            sentCostumeKeyRef.current = null;
            sentTweaksKeyRef.current = null;
            setFrameLoaded(false);
            setLoader(0);
            const state = { phase: "booting" as const, revealed: 0, total: 0 };
            stageRef.current = state;
            setStage(state);
            setFrameKey(key => key + 1);
            return;
        }
        wanted.current = playing.current ?? request;
        playing.current = null;
        flush();
    };

    if (!mounted) return null;

    const { phase } = stage;
    const preparing = costumePreparing || phase === "booting" || phase === "ready" || phase === "loading";
    const booting = !costumePreparing && !engineReady && phase !== "error";
    const shown = playing.current ?? request;
    const fourStars = shown.cards.filter(item => isFourStar(item.card)).length;
    const pickups = shown.cards.filter(item => item.pickup).length;
    const fade = reduced ? reducedMotionFade : md3EffectsDefault;
    const rise = reduced ? reducedMotionFade : md3SpatialDefault;

    return createPortal(
        <OverlayParentContext.Provider value={overlayContext}>
            <div
                ref={overlayRef}
                onFocusCapture={onFocusCapture}
                role="dialog"
                aria-modal={open || undefined}
                aria-label={t("page.gacha.stage3d.dialogLabel", { name: title })}
                aria-hidden={!open || undefined}
                inert={!open}
                tabIndex={-1}
                className={cn(
                    "fixed inset-0 z-[200] isolate overflow-hidden bg-scrim outline-none",
                    "transition-[opacity,visibility] duration-300 ease-md3-standard motion-reduce:transition-none",
                    open ? "visible opacity-100" : "pointer-events-none invisible opacity-0",
                )}
            >
                <iframe
                    key={frameKey}
                    ref={frame}
                    src={sekaiGachaUrl()}
                    title={t("page.gacha.stage3d.frameTitle")}
                    allow="autoplay; fullscreen"
                    sandbox="allow-scripts allow-same-origin"
                    onLoad={() => setFrameLoaded(true)}
                    className="absolute inset-0 h-full w-full border-0"
                />

                {/* Preparing: the banner art with the engine or card download progress. */}
                <AnimatePresence>
                    {preparing && (
                        <motion.div
                            key="preparing"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={fade}
                            className="absolute inset-0 grid place-items-center p-4"
                        >
                            <Image src={backdropUrl} alt="" fill unoptimized className="object-cover" />
                            <div className="absolute inset-0 bg-scrim/50" />
                            <motion.div
                                initial={{ opacity: 0, y: 16 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={rise}
                                className="glass-thick relative flex w-full max-w-sm flex-col items-center gap-4 rounded-md3-xl px-6 pb-6 pt-5 text-center"
                                aria-live="polite"
                            >
                                <div className="relative h-24 w-full">
                                    <Image src={logoUrl} alt={title} fill unoptimized className="object-contain" />
                                </div>
                                <div className="w-full space-y-3">
                                    <p className="type-title-m text-on-surface">
                                        {costumePreparing
                                            ? t("page.gacha.stage3d.loadingCostume")
                                            : booting
                                                ? t("page.gacha.stage3d.loadingEngine")
                                                : t("page.gacha.stage3d.loadingCards")}
                                    </p>
                                    {booting ? (
                                        <LinearProgress value={loader} wavy={loader < 1} aria-label={t("page.gacha.stage3d.loadingEngine")} />
                                    ) : (
                                        <div className="flex justify-center"><LoadingIndicator size={40} aria-label={costumePreparing ? t("page.gacha.stage3d.loadingCostume") : t("page.gacha.stage3d.loadingCards")} /></div>
                                    )}
                                    <p className="type-body-s text-on-surface-variant">
                                        {costumePreparing
                                            ? t("page.gacha.stage3d.loadingCostumeHint")
                                            : booting
                                                ? t("page.gacha.stage3d.loadingEngineHint", { percent: Math.round(loader * 100) })
                                                : t("page.gacha.stage3d.loadingCardsHint", { count: shown.cards.length })}
                                    </p>
                                </div>
                            </motion.div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Top bar: what is playing, and the stage controls. Both stay on the left: the stage draws the
                    game's own skip button in the top-right corner of the picture while cards are playing. */}
                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 p-3 sm:p-4">
                    <div className="glass pointer-events-auto flex h-12 min-w-0 items-center gap-2 rounded-full pl-4 pr-2">
                        <Icon path={mdViewInAr} size={20} className="shrink-0 text-primary" />
                        <span className="truncate type-title-s text-on-surface">{title}</span>
                        {(phase === "reveal" || phase === "complete") && stage.total > 0 && (
                            <span className="shrink-0 rounded-full bg-primary-container px-2.5 py-1 type-label-m text-on-primary-container tabular-nums">
                                {t("page.gacha.stage3d.progress", { current: stage.revealed, total: stage.total })}
                            </span>
                        )}
                    </div>
                    <div className="glass pointer-events-auto flex shrink-0 items-center gap-1 rounded-full p-1">
                        {recording && (
                            <span className="flex items-center gap-1.5 rounded-full bg-error-container px-2.5 py-1 type-label-m text-on-error-container tabular-nums">
                                <span className="h-2 w-2 animate-pulse rounded-full bg-error" />
                                {t("page.gacha.stage3d.recordingBadge", { time: formatRecTime(recordElapsedMs) })}
                            </span>
                        )}
                        <IconButton
                            icon={mdPhotoCamera}
                            label={t("page.gacha.stage3d.screenshot")}
                            disabled={!engineReady || preparing}
                            onClick={requestScreenshot}
                        />
                        <IconButton
                            icon={recording ? mdStopCircle : mdVideocam}
                            label={recording ? t("page.gacha.stage3d.stopRecord") : t("page.gacha.stage3d.startRecord")}
                            selected={recording}
                            disabled={!engineReady || preparing}
                            onClick={toggleRecording}
                        />
                        <IconButton
                            icon={muted ? mdVolumeOff : mdVolumeUp}
                            label={muted ? t("page.gacha.stage3d.unmute") : t("page.gacha.stage3d.mute")}
                            onClick={toggleMuted}
                        />
                        {fullscreenAvailable && (
                            <IconButton
                                icon={fullscreen ? mdFullscreenExit : mdFullscreen}
                                label={fullscreen ? t("page.gacha.stage3d.exitFullscreen") : t("page.gacha.stage3d.fullscreen")}
                                onClick={toggleFullscreen}
                            />
                        )}
                        <IconButton icon={mdClose} label={t("common.action.close")} variant="filled" onClick={onClose} />
                    </div>
                </div>

                {/* Brand logo in the bottom-right corner while intro or reveals are visible. */}
                {!preparing && (phase === "tap" || phase === "intro" || phase === "reveal") && (
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-2.5 right-3 h-6 w-[7.5rem] select-none bg-primary-container opacity-85 sm:bottom-3.5 sm:right-4 sm:h-7 sm:w-[8.75rem]"
                        style={{
                            maskImage: `url(${MOE_LOGO_URL})`,
                            maskSize: "contain",
                            maskPosition: "right center",
                            maskRepeat: "no-repeat",
                            WebkitMaskImage: `url(${MOE_LOGO_URL})`,
                            WebkitMaskSize: "contain",
                            WebkitMaskPosition: "right center",
                            WebkitMaskRepeat: "no-repeat",
                        }}
                    />
                )}

                {/* Results once every card is out. */}
                <AnimatePresence>
                    {phase === "complete" && (
                        <motion.section
                            key={`results-${shown.id}`}
                            initial={{ opacity: 0, y: 32 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 32 }}
                            transition={rise}
                            aria-label={t("page.gacha.stage3d.resultsTitle")}
                            className="glass-thick absolute inset-x-3 bottom-3 mx-auto max-w-4xl rounded-md3-xl p-4 sm:inset-x-6 sm:bottom-6 sm:p-5"
                        >
                            <div className="mb-3 flex flex-wrap items-center gap-2">
                                <h2 className="mr-auto type-title-m text-on-surface">{t("page.gacha.stage3d.resultsTitle")}</h2>
                                {fourStars > 0 && (
                                    <span className="rounded-full bg-yellow-400 px-2.5 py-1 type-label-m text-black/80">
                                        {t("page.gacha.stage3d.fourStarCount", { count: fourStars })}
                                    </span>
                                )}
                                {pickups > 0 && (
                                    <span className="rounded-full bg-tertiary px-2.5 py-1 type-label-m text-on-tertiary">
                                        {t("page.gacha.stage3d.pickupCount", { count: pickups })}
                                    </span>
                                )}
                            </div>
                            <ol className={cn("grid gap-2", shown.cards.length > 5 ? "grid-cols-5 sm:grid-cols-10" : "grid-cols-5")}>
                                {shown.cards.map((item, index) => (
                                    <motion.li
                                        key={`${shown.id}-${index}`}
                                        initial={{ opacity: 0, y: 12 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={reduced ? reducedMotionFade : { ...md3SpatialDefault, delay: 0.04 * index }}
                                        className={cn(
                                            "overflow-hidden rounded-md3-sm bg-surface-container-lowest",
                                            item.pickup ? "ring-2 ring-tertiary" : isFourStar(item.card) ? "ring-2 ring-yellow-400" : "ring-1 ring-outline-variant",
                                        )}
                                    >
                                        <SekaiCardThumbnail card={item.card} trained={item.trained} className="w-full" />
                                    </motion.li>
                                ))}
                            </ol>
                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                                <Button variant="tonal" onClick={onClose}>{t("page.gacha.stage3d.done")}</Button>
                                <Button variant="filled" icon={mdReplay} onClick={onAgain}>{againLabel}</Button>
                            </div>
                        </motion.section>
                    )}
                </AnimatePresence>

                {/* A failed engine start or card download. */}
                <AnimatePresence>
                    {phase === "error" && (
                        <motion.div
                            key="error"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={fade}
                            className="absolute inset-0 grid place-items-center bg-scrim/60 p-4"
                        >
                            <div role="alert" className="glass-thick flex w-full max-w-sm flex-col items-center gap-3 rounded-md3-xl p-6 text-center">
                                <Icon path={mdError} size={40} className="text-error" />
                                <p className="type-title-m text-on-surface">
                                    {engineReady ? t("page.gacha.stage3d.cardsFailed") : t("page.gacha.stage3d.engineFailed")}
                                </p>
                                <p className="type-body-s text-on-surface-variant">
                                    {engineReady ? t("page.gacha.stage3d.cardsFailedHint") : t("page.gacha.stage3d.engineFailedHint")}
                                </p>
                                {stage.error && <p className="max-h-20 w-full overflow-auto break-all rounded-md3-sm bg-surface-container px-3 py-2 font-mono type-label-s text-on-surface-variant">{stage.error}</p>}
                                <div className="mt-1 flex gap-2">
                                    <Button variant="tonal" onClick={onClose}>{t("common.action.close")}</Button>
                                    <Button variant="filled" icon={mdRefresh} onClick={retry}>{t("common.action.retry")}</Button>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
                <Snackbar
                    open={toast !== null}
                    message={toast}
                    onClose={() => setToast(null)}
                />
            </div>
        </OverlayParentContext.Provider>,
        document.body,
    );
}
