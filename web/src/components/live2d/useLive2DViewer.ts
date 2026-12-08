"use client";
import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { live2dCoreUrl, type Live2DModel, type Live2DSources } from "@moesekai/story-core";
import { IDENTITY_VIEW, type Live2DView } from "@/lib/live2dViewer/view";
import { createLive2DViewerWithFallback } from "@/lib/live2dViewer/request";
import {
    LIVE2D_VIEWER_AVAILABLE, live2dViewerScriptBase, loadLive2DViewer,
    type Live2DViewer, type Live2DViewerError, type Live2DViewerErrorKind, type Live2DViewerMissing,
} from "@/lib/live2dViewer/viewer";

export type Live2DViewerPhase =
    | { kind: "idle" }
    | { kind: "unavailable" }
    | { kind: "loading"; loaded: number; total: number }
    | { kind: "ready" }
    | { kind: "unsupported"; missing: Live2DViewerMissing[] }
    | { kind: "failed"; error: Live2DViewerErrorKind; message: string; url?: string };

/** What the panel shows of the viewer: its lists and the current choices. */
export interface Live2DViewerState {
    motions: readonly string[];
    facials: readonly string[];
    motion: string | null;
    facial: string | null;
    defaultMotion: string | null;
    defaultFacial: string | null;
    hasPhysics: boolean;
    physics: boolean;
    breath: boolean;
    paused: boolean;
}

function read(viewer: Live2DViewer): Live2DViewerState {
    return {
        motions: viewer.motions,
        facials: viewer.facials,
        motion: viewer.motion,
        facial: viewer.facial,
        defaultMotion: viewer.defaultMotion,
        defaultFacial: viewer.defaultFacial,
        hasPhysics: viewer.hasPhysics,
        physics: viewer.physics,
        breath: viewer.breath,
        paused: viewer.paused,
    };
}

function failure(error: unknown): Live2DViewerPhase {
    const detail = error as Live2DViewerError | undefined;
    if (detail?.kind === "unsupported") return { kind: "unsupported", missing: detail.missing ?? [] };
    return {
        kind: "failed",
        error: detail?.kind ?? "internal",
        message: error instanceof Error ? error.message : String(error),
        ...(detail?.url ? { url: detail.url } : {}),
    };
}

/** How long the stage keeps one size before the drawing buffer follows it. */
const RESIZE_SETTLE_MS = 150;

/** Device pixels per CSS pixel the stage is drawn at: sharp on high-density screens, capped at 2. */
function pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, 2);
}

/**
 * Whether a new stage size is drawn by a new viewer rather than by resizing the one there. On
 * Android (Chrome, Edge), the viewer's canvas stops showing frames once it is resized -- going
 * full screen, or turning the phone -- and stays blank, with no error, until the page is
 * reloaded. A viewer made on a new canvas at the new size draws again. There a stage changes size
 * only then (its height is in `svh`), and the model's files come from the cache.
 */
function rebuildsOnResize(): boolean {
    return /Android/i.test(navigator.userAgent);
}

/** What a rebuilt viewer takes over from the one it replaces. */
interface Live2DViewerCarry {
    key: string;
    state: Live2DViewerState;
}

/** Gives `viewer` the motion, facial and switches `state` had (the view is applied by the hook). */
async function carryOver(viewer: Live2DViewer, state: Live2DViewerState, loop: boolean): Promise<void> {
    if (viewer.hasPhysics && viewer.physics !== state.physics) viewer.physics = state.physics;
    if (viewer.breath !== state.breath) viewer.breath = state.breath;
    const changes: Promise<unknown>[] = [];
    // the default motion plays once by itself; anything else (or looping) is played again
    if (state.motion && viewer.motions.includes(state.motion) && (state.motion !== viewer.defaultMotion || loop)) {
        changes.push(viewer.playMotion(state.motion, { loop }));
    }
    if (state.facial && state.facial !== viewer.defaultFacial && viewer.facials.includes(state.facial)) {
        changes.push(viewer.setFacial(state.facial));
    }
    // a clip that cannot be had leaves the default one playing
    await Promise.allSettled(changes);
    if (state.paused) viewer.pause();
}

interface UseLive2DViewerOptions {
    /** Where the model is read from. */
    sources: Live2DSources;
    /** The model shown; null for none. */
    model: Live2DModel | null;
    /** Whether motions are played over and over (for a viewer rebuilt at a new size). */
    loop?: boolean;
}

/**
 * The Live2D model viewer on a stage: one viewer per model, created on a canvas of its own in
 * `hostRef` (the canvas is handed to the viewer's worker and cannot be taken back), destroyed when
 * the model changes or the page is left. The stage's size is followed, and the view (zoom and
 * pan) applied.
 */
export function useLive2DViewer({ sources, model, loop = false }: UseLive2DViewerOptions) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewerRef = useRef<Live2DViewer | null>(null);
    const asset = model?.asset ?? null;
    // A viewer rebuilt at a new size (see `rebuildsOnResize`) is the same viewer to the page: it
    // keeps the key, so the view and what the panel shows stay, and takes over `carryRef`'s state.
    const [build, setBuild] = useState(0);
    const carryRef = useRef<Live2DViewerCarry | null>(null);
    const loopRef = useRef(loop);
    useEffect(() => {
        loopRef.current = loop;
    }, [loop]);
    // a model without a motion bundle is shown without motions or facials
    const motion = model?.motion ?? model?.motions[0] ?? null;
    const baseKey = asset
        ? `${sources.site}|${sources.region}|${sources.version ?? ""}|${sources.proxy ?? ""}|${asset}|${motion ?? ""}`
        : null;
    const [retryOf, setRetryOf] = useState<{ key: string; count: number } | null>(null);
    const attempt = baseKey && retryOf?.key === baseKey ? retryOf.count : 0;
    // What each viewer reports is kept with the viewer it is about (`key`): another model, or a
    // retry, starts from a loading stage, no lists and the identity view.
    const key = baseKey ? `${baseKey}|${attempt}` : null;
    const [phaseOf, setPhaseOf] = useState<{ key: string; phase: Live2DViewerPhase } | null>(null);
    const [stateOf, setStateOf] = useState<{ key: string; state: Live2DViewerState } | null>(null);
    const [viewOf, setViewOf] = useState<{ key: string; view: Live2DView } | null>(null);
    const [clipErrorOf, setClipErrorOf] = useState<{ key: string; url: string } | null>(null);
    const phase: Live2DViewerPhase = !LIVE2D_VIEWER_AVAILABLE ? { kind: "unavailable" }
        : !key ? { kind: "idle" }
        : phaseOf?.key === key ? phaseOf.phase
        : { kind: "loading", loaded: 0, total: 0 };
    const state = key && stateOf?.key === key ? stateOf.state : null;
    const view = key && viewOf?.key === key ? viewOf.view : IDENTITY_VIEW;
    /** A motion or facial whose clip could not be fetched (the viewer went on with what it played). */
    const clipError = key && clipErrorOf?.key === key ? clipErrorOf.url : null;
    // the view a rebuilt viewer starts with
    const viewRef = useRef(view);

    useEffect(() => {
        const host = hostRef.current;
        if (!host || !key || !asset || !LIVE2D_VIEWER_AVAILABLE) return;
        const setPhase = (next: Live2DViewerPhase) => setPhaseOf({ key, phase: next });
        const controller = new AbortController();
        const { signal } = controller;
        let viewer: Live2DViewer | null = null;
        const mountCanvas = () => {
            const canvas = document.createElement("canvas");
            canvas.className = "absolute inset-0 size-full";
            host.replaceChildren(canvas);
            return canvas;
        };
        host.replaceChildren();

        const measure = () => {
            const rect = host.getBoundingClientRect();
            return [Math.max(1, Math.round(rect.width * pixelRatio())), Math.max(1, Math.round(rect.height * pixelRatio()))] as const;
        };
        // The drawing buffer follows the stage once its size has settled. Resizing the buffer
        // clears it until the next frame, so a stage resized on every frame (iOS Safari's toolbars
        // sliding as the page scrolls) would flicker; meanwhile the canvas stretches the last frame.
        let applied = "";
        let settling = 0;
        const follow = () => {
            const [width, height] = measure();
            if (`${width}x${height}` === applied) return;
            applied = `${width}x${height}`;
            if (viewer && rebuildsOnResize()) {
                carryRef.current = { key, state: read(viewer) };
                setBuild(value => value + 1);
                return;
            }
            viewer?.resize(width, height);
        };
        // what this viewer takes over, if it replaces one of the same key
        const carry = carryRef.current?.key === key ? carryRef.current.state : null;
        carryRef.current = null;
        const observer = new ResizeObserver(() => {
            window.clearTimeout(settling);
            settling = window.setTimeout(follow, RESIZE_SETTLE_MS);
        });
        const refresh = () => {
            if (viewer && !signal.aborted) setStateOf({ key, state: read(viewer) });
        };

        (async () => {
            const Viewer = await loadLive2DViewer();
            const { ok, missing } = await Viewer.supported();
            if (signal.aborted) return;
            if (!ok) {
                setPhase({ kind: "unsupported", missing });
                return;
            }
            const [width, height] = measure();
            applied = `${width}x${height}`;
            const core = live2dCoreUrl();
            const created = await createLive2DViewerWithFallback(Viewer, {
                createCanvas: mountCanvas,
                js: live2dViewerScriptBase(),
                ...(core ? { core } : {}),
                sources,
                asset,
                motion,
                preferDirectoryFallback: attempt > 0,
                width,
                height,
                signal,
                onProgress: ({ loaded, total }) => {
                    if (!signal.aborted) setPhase({ kind: "loading", loaded, total });
                },
            });
            if (signal.aborted) {
                created.destroy();
                return;
            }
            viewer = created;
            viewerRef.current = created;
            created.addEventListener("motionstart", refresh);
            created.addEventListener("motionend", refresh);
            created.addEventListener("error", (event) => {
                if (signal.aborted) return;
                setPhase(failure(Object.assign(new Error((event as CustomEvent).detail?.message ?? "internal"), (event as CustomEvent).detail ?? {})));
            });
            if (carry) {
                created.setView(viewRef.current);
                await carryOver(created, carry, loopRef.current);
                if (signal.aborted) return;
            }
            observer.observe(host);
            follow();
            refresh();
            setPhase({ kind: "ready" });
        })().catch((error: unknown) => {
            if (!signal.aborted) setPhase(failure(error));
        });

        return () => {
            controller.abort();
            observer.disconnect();
            window.clearTimeout(settling);
            viewerRef.current = null;
            viewer?.destroy();
            host.replaceChildren();
        };
    }, [key, sources, asset, motion, attempt, build]);

    useEffect(() => {
        viewRef.current = view;
        viewerRef.current?.setView(view);
    }, [view, state]);

    /**
     * Runs `change` on the viewer, then shows what it did. A motion or facial is fetched the first
     * time it is used, so a change may be a promise: what it did is shown once it settles, and a
     * clip that could not be fetched is told. Settles when the change has (failed or not).
     */
    const act = useCallback(async (change: (viewer: Live2DViewer) => void | Promise<unknown>): Promise<void> => {
        const viewer = viewerRef.current;
        if (!viewer || !key) return;
        const show = () => {
            if (viewerRef.current === viewer) setStateOf({ key, state: read(viewer) });
        };
        let result: void | Promise<unknown>;
        try {
            result = change(viewer);
        } catch {
            // a name the model does not have: nothing changes
            return;
        }
        show();
        if (result instanceof Promise) {
            setClipErrorOf(null);
            await result.then(show, (error: unknown) => {
                if (viewerRef.current !== viewer) return;
                const detail = error as Live2DViewerError | undefined;
                setClipErrorOf({ key, url: detail?.url ?? (error instanceof Error ? error.message : String(error)) });
            });
        }
    }, [key]);

    const retry = useCallback(() => {
        if (!baseKey) return;
        setRetryOf(previous => ({ key: baseKey, count: previous?.key === baseKey ? previous.count + 1 : 1 }));
    }, [baseKey]);
    const setView = useCallback((next: SetStateAction<Live2DView>) => {
        if (!key) return;
        setViewOf(previous => {
            const current = previous?.key === key ? previous.view : IDENTITY_VIEW;
            return { key, view: typeof next === "function" ? next(current) : next };
        });
    }, [key]);

    return { hostRef, phase, state, view, setView, act, clipError, retry };
}
