"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, EmptyState, Icon, IconButton, LinearProgress, Slider, cn } from "@/components/md3";
import { mdFullscreen, mdFullscreenExit, mdPauseFill, mdPlayArrowFill, mdSmartDisplay, mdWandShine } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useStageFullscreen } from "@/hooks/useStageFullscreen";
import { TOP_LAYER_CLASS } from "@/lib/page-stage";
import { isStalled } from "@/lib/costume3d/request";
import { MvStage, MvStageError, mvFailureOf, type MvFailure, type MvStageLoad, type MvStageNotes, type MvStagePhase } from "@/lib/mv/stage";

interface MvViewportProps {
    /** The video to show; a new object loads it, and null empties the stage. */
    load: MvStageLoad | null;
    /** What the stage says on behalf of the screen reader: which video it shows. */
    label: string;
    /** Told what the player left out of a video once it is on the stage, and null when the stage is emptied. */
    onNotes?: (notes: MvStageNotes | null) => void;
    /** Told whether the frames on the stage are post-processed or can be (`MvStage.postProcessing`: null where they cannot be), whenever that changes. */
    onPostProcessing?: (state: boolean | null) => void;
    /** Told once a second, while given, how the last frames went (`MvStage.frameTimes`). */
    onFrameTimes?: (times: string | null) => void;
    className?: string;
}

/** How far the loading of one video onto one stage is, or how it ended. */
interface LoadState {
    stage: MvStage;
    load: MvStageLoad;
    attempt: number;
    phase: MvStagePhase;
    /** The share of the phase that is done; null when it cannot be told. */
    share: number | null;
    /** How the load failed; `stalled` is the seconds nothing arrived for, where its requests stalled. */
    failure: { kind: MvFailure; detail: string; stalled?: number } | null;
    shown: boolean;
}

interface Playback {
    ready: boolean;
    playing: boolean;
    duration: number;
    lost: boolean;
    /** What stopped the video from being drawn; null while it is. */
    failed: string | null;
    /** `MvStage.postProcessing`. */
    post: boolean | null;
}

const IDLE: Playback = { ready: false, playing: false, duration: 0, lost: false, failed: null, post: null };
/** How far the arrow keys move the playback, in seconds. */
const SEEK_STEP = 5;
/** A video that is this many seconds in at most is at its start. */
const START = 0.05;

function clock(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Where the playback of `stage` is, read a few times a second while it plays and whenever it changes. */
function usePosition(stage: MvStage | null, playing: boolean): number {
    const [position, setPosition] = useState(0);
    useEffect(() => {
        if (!stage) return;
        const read = () => setPosition(stage.position);
        const unsubscribe = stage.subscribe(read);
        const timer = playing ? window.setInterval(read, 100) : 0;
        return () => {
            unsubscribe();
            if (timer) window.clearInterval(timer);
        };
    }, [stage, playing]);
    return stage ? position : 0;
}

/**
 * The stage of a music video with its controls. A video that cannot be shown leaves the stage
 * empty with the reason on it; only a failure that may pass offers to try again.
 */
export function MvViewport({ load, label, onNotes, onPostProcessing, onFrameTimes, className }: MvViewportProps) {
    const { t } = useI18n();
    const rootRef = useRef<HTMLDivElement>(null);
    const hostRef = useRef<HTMLDivElement>(null);
    const [stage, setStage] = useState<MvStage | null>(null);
    /** Counts the stages made: one more after the browser took the context of the last. */
    const [generation, setGeneration] = useState(0);
    const [webglUnavailable, setWebglUnavailable] = useState(false);
    const [playback, setPlayback] = useState<Playback>(IDLE);
    const [loadState, setLoadState] = useState<LoadState | null>(null);
    const [attempt, setAttempt] = useState(0);
    const { fullscreen, inPage, canFullscreen, toggleFullscreen, leavePage } = useStageFullscreen(rootRef);
    const notesRef = useRef(onNotes);
    useEffect(() => {
        notesRef.current = onNotes;
    }, [onNotes]);
    const post = playback.post;
    useEffect(() => {
        onPostProcessing?.(post);
    }, [post, onPostProcessing]);
    useEffect(() => {
        if (!stage || !onFrameTimes) return;
        const tell = () => onFrameTimes(stage.frameTimes);
        tell();
        const timer = window.setInterval(tell, 1000);
        return () => window.clearInterval(timer);
    }, [stage, onFrameTimes]);
    /** The video last asked of the stage: asking for it again, with another sound, leaves what was noted of it. */
    const askedRef = useRef<{ stage: MvStage; load: MvStageLoad } | null>(null);

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        let made: MvStage;
        try {
            made = new MvStage(host);
        } catch (error) {
            // No WebGL 2 context (hardware acceleration off, an old browser, too many contexts):
            // only the stage gives way, not the page around it.
            console.warn("[mv] WebGL 2 unavailable", error);
            // There is nothing left that could fill the page.
            leavePage();
            // what the browser offers is only known here, after mounting
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setWebglUnavailable(!(error instanceof MvStageError) || error.reason === "webgl2");
            return;
        }
        const unsubscribe = made.subscribe(() => setPlayback({ ready: made.ready, playing: made.playing, duration: made.duration, lost: made.contextIsLost, failed: made.failed, post: made.postProcessing }));
        setStage(made);
        setPlayback(IDLE);
        return () => {
            unsubscribe();
            setStage(null);
            made.dispose();
        };
    }, [generation, leavePage]);

    useEffect(() => {
        if (!stage) return;
        const asked = askedRef.current;
        askedRef.current = load ? { stage, load } : null;
        if (!load) {
            stage.clear();
            notesRef.current?.(null);
            return;
        }
        const controller = new AbortController();
        const state = (rest: Partial<LoadState>) => {
            if (controller.signal.aborted) return;
            setLoadState(current => ({
                ...(current?.stage === stage && current.load === load && current.attempt === attempt ? current : { phase: "data", share: null, failure: null, shown: false }),
                ...rest, stage, load, attempt,
            }));
        };
        if (asked?.stage !== stage || asked.load.models !== load.models || asked.load.mvId !== load.mvId) notesRef.current?.(null);
        stage.show(load, {
            signal: controller.signal,
            onProgress: (phase, done, total) => state({ phase, share: total > 0 ? done / total : null }),
        }).then(() => {
            state({ shown: true });
            if (!controller.signal.aborted) notesRef.current?.(stage.notes);
        }, (error: unknown) => {
            if (controller.signal.aborted) return;
            console.warn("[mv] load failed", error);
            state({
                failure: {
                    kind: mvFailureOf(error),
                    detail: error instanceof Error ? error.message : String(error),
                    ...(isStalled(error) ? { stalled: error.seconds } : {}),
                },
            });
            notesRef.current?.(stage.notes);
        });
        return () => controller.abort();
    }, [stage, load, attempt]);

    const position = usePosition(stage, playback.playing);
    // What is known of the video asked for now; of one asked for before, or of a stage that is gone, nothing counts.
    const current = load && loadState?.stage === stage && loadState.load === load && loadState.attempt === attempt ? loadState : null;
    const failure = current?.failure ?? null;
    const loading = load !== null && stage !== null && !playback.lost && !failure && !current?.shown;
    // A video that was shown and then could not be drawn is said to have failed as one that could not be loaded.
    const stopped = !loading && !failure && playback.failed !== null ? playback.failed : null;
    const usable = playback.ready && !playback.lost && !loading && !failure && stopped === null;

    const notice: { title: string; detail?: string; retry?: () => void } | null = playback.lost
        ? { title: t("page.mv.status.contextLost"), retry: () => setGeneration(n => n + 1) }
        : stopped !== null
            ? { title: t("page.mv.status.loadFailed"), detail: stopped, retry: () => setAttempt(n => n + 1) }
        : failure?.kind === "loadFailed"
            ? {
                title: t("page.mv.status.loadFailed"),
                // A load whose requests stalled says so, not which request it was.
                detail: failure.stalled !== undefined ? t("page.mv.status.stalled", { seconds: String(failure.stalled) }) : failure.detail,
                retry: () => setAttempt(n => n + 1),
            }
            : failure ? { title: t(`page.mv.status.${failure.kind}`) } : null;

    const togglePlay = useCallback(() => {
        if (!stage) return;
        if (stage.playing) stage.pause();
        else void stage.play();
    }, [stage]);

    const togglePost = useCallback(() => {
        if (stage && stage.postProcessing !== null) stage.switchPostProcessing(!stage.postProcessing);
    }, [stage]);

    const shortcutsId = useId();
    const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!stage || !usable || event.target !== event.currentTarget) return;
        const actions: Record<string, () => void> = {
            " ": togglePlay,
            k: togglePlay,
            ArrowLeft: () => stage.seek(Math.max(0, stage.position - SEEK_STEP)),
            ArrowRight: () => stage.seek(Math.min(stage.duration, stage.position + SEEK_STEP)),
            Home: () => stage.seek(0),
            f: toggleFullscreen,
        };
        const action = actions[event.key];
        if (!action) return;
        event.preventDefault();
        action();
    }, [stage, usable, togglePlay, toggleFullscreen]);

    if (webglUnavailable) {
        return (
            <div className={cn("grid aspect-video place-items-center overflow-hidden rounded-md3-lg bg-surface-container", className)}>
                <EmptyState icon={mdSmartDisplay} title={t("page.mv.status.noWebgl2Title")} description={t("page.mv.status.noWebgl2")} />
            </div>
        );
    }

    return (
        <div ref={rootRef} className={cn(inPage ? TOP_LAYER_CLASS : "relative aspect-video rounded-md3-lg [&:fullscreen]:rounded-none", "overflow-hidden", notice ? "bg-surface-container" : "bg-scrim", className)}>
            {/* The stage is operated by clicks and keys, which its description names. */}
            <div
                ref={hostRef}
                role="group"
                aria-label={label}
                aria-describedby={shortcutsId}
                aria-keyshortcuts="Space K ArrowLeft ArrowRight Home F"
                tabIndex={0}
                onKeyDown={onKeyDown}
                onClick={usable ? togglePlay : undefined}
                onDoubleClick={canFullscreen ? toggleFullscreen : undefined}
                // Under a notice the dark picture would show through at the rounded corners.
                className={cn("focus-ring absolute inset-0", notice && "invisible")}
            />
            <span id={shortcutsId} className="sr-only">{t("page.mv.stageShortcuts")}</span>

            {loading && (
                <>
                    <div className="absolute inset-x-0 top-0" aria-live="polite">
                        <LinearProgress value={current?.share ?? undefined} aria-label={t(`page.mv.loading.${current?.phase ?? "data"}`)} />
                    </div>
                    <div className="pointer-events-none absolute inset-0 grid place-items-center">
                        <span className="glass-thick rounded-full px-4 py-1.5 type-body-m text-on-surface">{t(`page.mv.loading.${current?.phase ?? "data"}`)}</span>
                    </div>
                </>
            )}

            {/* What keeps the video off the stage covers it, as the page shows a song without a video. Only what may pass offers to try again. */}
            {notice && (
                <div
                    role={notice.retry ? "alert" : "status"}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-y-auto bg-surface-container px-6 py-4 text-center"
                >
                    <Icon path={mdSmartDisplay} size={32} className="shrink-0 text-on-surface-variant" />
                    <div className="type-title-m text-on-surface">{notice.title}</div>
                    {notice.detail && <div className="max-w-md break-all type-body-s text-on-surface-variant">{notice.detail}</div>}
                    {notice.retry && <Button variant="tonal" className="shrink-0" onClick={notice.retry}>{t("page.mv.status.retry")}</Button>}
                </div>
            )}

            {/* Without the controls, a phone filling the page has no other way out. */}
            {inPage && !usable && (
                <IconButton
                    icon={mdFullscreenExit}
                    label={t("page.mv.controls.exitFullscreen")}
                    variant="tonal"
                    onClick={toggleFullscreen}
                    className="absolute right-3 top-3 z-10"
                />
            )}

            {/* Over the first picture only: one that was paused on is there to be looked at. It keeps clear of the controls, which a phone's stage leaves little room above. */}
            {usable && !playback.playing && position < START && (
                <div className="pointer-events-none absolute inset-x-0 bottom-16 top-0 grid place-items-center">
                    <IconButton icon={mdPlayArrowFill} label={t("page.mv.controls.play")} variant="filled" size="l" className="pointer-events-auto" onClick={togglePlay} />
                </div>
            )}

            {usable && (
                <div className="glass-thick absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-full py-1 pl-1 pr-2">
                    <IconButton
                        icon={playback.playing ? mdPauseFill : mdPlayArrowFill}
                        label={playback.playing ? t("page.mv.controls.pause") : t("page.mv.controls.play")}
                        variant="filled"
                        onClick={togglePlay}
                    />
                    <span className="shrink-0 tabular-nums type-label-l text-on-surface">{clock(position)}</span>
                    <Slider
                        value={Math.min(position, playback.duration)}
                        onValueChange={value => stage?.seek(value)}
                        min={0}
                        max={Math.max(playback.duration, 0.01)}
                        step={0.01}
                        aria-label={t("page.mv.controls.seek")}
                        aria-valuetext={`${clock(position)} / ${clock(playback.duration)}`}
                        className="min-w-0 flex-1"
                    />
                    <span className="shrink-0 tabular-nums type-label-l text-on-surface">{clock(playback.duration)}</span>
                    {playback.post !== null && (
                        <IconButton
                            icon={mdWandShine}
                            label={t("page.mv.controls.postProcessing")}
                            selected={playback.post}
                            onClick={togglePost}
                        />
                    )}
                    {canFullscreen && (
                        <IconButton
                            icon={fullscreen ? mdFullscreenExit : mdFullscreen}
                            label={fullscreen ? t("page.mv.controls.exitFullscreen") : t("page.mv.controls.fullscreen")}
                            onClick={toggleFullscreen}
                        />
                    )}
                </div>
            )}
        </div>
    );
}
