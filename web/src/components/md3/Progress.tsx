"use client";
import React from "react";
import { animate, useAnimationFrame, useMotionValue, useReducedMotion } from "framer-motion";
import { cn, withOverrides } from "./cn";
import { useI18n } from "@/contexts/I18nContext";
import { md3EasingEmphasizedAccelerate, md3EasingStandard } from "@/lib/motion";

/* ==========================================================================
   M3 progress indicators + M3 Expressive LoadingIndicator (morphing shape).
   ========================================================================== */

export interface ProgressProps {
    /** 0–1. Omit for indeterminate. */
    value?: number;
    className?: string;
    "aria-label"?: string;
}

export interface LinearProgressProps extends ProgressProps {
    /**
     * M3 Expressive wavy shape, for a determinate indicator: while true the
     * active part is a travelling wave, while false it lies flat. A process
     * that can pause passes whether it is running.
     */
    wavy?: boolean;
    /**
     * For a value that moves continuously (a countdown): how often it is
     * updated, in ms. The bar then glides linearly from one value to the next
     * instead of easing toward each, which reads as a stutter.
     */
    tickMs?: number;
    /**
     * M3 stop indicator: a dot marking the end of the track. A bar with its
     * percentage printed beside it already shows where it stands, so it can
     * pass false.
     */
    stop?: boolean;
}

export function LinearProgress({ value, wavy, tickMs, stop = true, className, "aria-label": label }: LinearProgressProps) {
    const { t } = useI18n();
    const determinate = typeof value === "number";
    if (determinate && wavy !== undefined) {
        return <WavyLinearProgress value={value} wavy={wavy} stop={stop} className={className} aria-label={label ?? t("common.md3.loading")} />;
    }
    const pct = determinate ? Math.max(0, Math.min(1, value)) * 100 : 0;
    return (
        <div
            role="progressbar"
            aria-label={label ?? t("common.md3.loading")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={determinate ? Math.round(pct) : undefined}
            className={withOverrides(cn("relative h-1 w-full overflow-hidden", determinate && "flex gap-1"), className)}
        >
            {determinate ? (
                <>
                    {/* One row: the track fills whatever the active part leaves, 4px after it, so the two
                        move as one while the active part animates. */}
                    {pct > 0 && (
                        <span
                            className={cn("rounded-full bg-primary transition-[width]", tickMs ? "ease-linear" : "duration-300 ease-md3-standard")}
                            style={{ width: `${pct}%`, transitionDuration: tickMs ? `${tickMs}ms` : undefined }}
                        />
                    )}
                    {pct < 100 && <span className="min-w-0 flex-1 rounded-full bg-secondary-container" />}
                    {stop && <span className="absolute right-0 top-0 h-1 w-1 rounded-full bg-primary" />}
                </>
            ) : (
                <>
                    <span className="absolute inset-0 rounded-full bg-secondary-container" />
                    <span className="md3-linear-indeterminate absolute inset-y-0 rounded-full bg-primary" />
                </>
            )}
        </div>
    );
}

/* The wavy linear indicator's measures (M3 Expressive, in px): a 4 stroke, a
   wave of amplitude 3 and wavelength 40 in a container 10 high, one wavelength
   a second; the track begins 4 after the active part and ends in a stop of 4.
   The wave is flat below 10% and from 95% of the progress. */
const WAVE = { height: 10, stroke: 4, amplitude: 3, wavelength: 40, gap: 4, seconds: 0.5 };

function WavyLinearProgress({ value, wavy, stop, className, "aria-label": label }: { value: number; wavy: boolean; stop: boolean; className?: string; "aria-label": string }) {
    const reducedMotion = useReducedMotion();
    const target = Math.max(0, Math.min(1, value));
    const waves = wavy && !reducedMotion && target > 0.1 && target < 0.95;
    const progress = useMotionValue(target);
    const amplitude = useMotionValue(0);
    const rootRef = React.useRef<HTMLDivElement>(null);
    const activeRef = React.useRef<SVGPathElement>(null);
    const trackRef = React.useRef<SVGLineElement>(null);
    const stopRef = React.useRef<SVGCircleElement>(null);
    const drawn = React.useRef({ width: 0, phase: 0, key: "" });

    React.useEffect(() => {
        const moving = animate(progress, target, { duration: reducedMotion ? 0 : WAVE.seconds, ease: "linear" });
        return () => moving.stop();
    }, [progress, target, reducedMotion]);
    React.useEffect(() => {
        const changing = animate(amplitude, waves ? 1 : 0, {
            duration: reducedMotion ? 0 : WAVE.seconds,
            ease: waves ? [...md3EasingStandard] : [...md3EasingEmphasizedAccelerate],
        });
        return () => changing.stop();
    }, [amplitude, waves, reducedMotion]);
    React.useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const observer = new ResizeObserver(() => { drawn.current.width = root.clientWidth; });
        observer.observe(root);
        drawn.current.width = root.clientWidth;
        return () => observer.disconnect();
    }, []);

    useAnimationFrame((_, delta) => {
        const state = drawn.current;
        const height = amplitude.get();
        if (height > 0) state.phase = (state.phase + delta / 1000 * WAVE.wavelength) % WAVE.wavelength;
        const key = `${state.width}:${progress.get()}:${height}:${height > 0 ? state.phase : 0}`;
        if (key === state.key || !activeRef.current || !trackRef.current) return;
        state.key = key;

        const middle = WAVE.height / 2;
        const cap = WAVE.stroke / 2;
        const end = progress.get() * state.width;
        // the strokes have round caps: each line is drawn between the centres of its caps
        let path = "";
        for (let x = cap; x < end - cap; x += 2) {
            const y = middle + WAVE.amplitude * height * Math.sin(2 * Math.PI * (x - state.phase) / WAVE.wavelength);
            path += `${path ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(2)}`;
        }
        if (path) {
            const x = end - cap;
            const y = middle + WAVE.amplitude * height * Math.sin(2 * Math.PI * (x - state.phase) / WAVE.wavelength);
            path += `L${x.toFixed(1)} ${y.toFixed(2)}`;
        }
        activeRef.current.setAttribute("d", path);
        const from = end + WAVE.gap + cap;
        const to = state.width - cap;
        trackRef.current.setAttribute("x1", String(Math.min(from, to)));
        trackRef.current.setAttribute("x2", String(to));
        trackRef.current.style.visibility = from < to ? "visible" : "hidden";
        stopRef.current?.setAttribute("cx", String(to));
    });

    return (
        <div
            ref={rootRef}
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(target * 100)}
            className={cn("relative w-full overflow-hidden", className)}
            style={{ height: WAVE.height }}
        >
            <svg className="absolute inset-0 h-full w-full" fill="none" strokeWidth={WAVE.stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line ref={trackRef} y1={WAVE.height / 2} y2={WAVE.height / 2} className="stroke-secondary-container" />
                <path ref={activeRef} className="stroke-primary" />
                {stop && <circle ref={stopRef} cy={WAVE.height / 2} r={WAVE.stroke / 2} stroke="none" className="fill-primary" />}
            </svg>
        </div>
    );
}

export interface CircularProgressProps extends ProgressProps {
    size?: number;
    strokeWidth?: number;
}

export function CircularProgress({ value, size = 48, strokeWidth = 4, className, "aria-label": label }: CircularProgressProps) {
    const { t } = useI18n();
    const determinate = typeof value === "number";
    const r = (size - strokeWidth) / 2;
    const c = 2 * Math.PI * r;
    const pct = determinate ? Math.max(0, Math.min(1, value)) : 0.25;
    return (
        <span
            role="progressbar"
            aria-label={label ?? t("common.md3.loading")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={determinate ? Math.round(pct * 100) : undefined}
            className={withOverrides("inline-flex", !determinate && "animate-spin", className)}
            style={{ width: size, height: size }}
        >
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={strokeWidth} className="stroke-secondary-container" />
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    className="stroke-primary transition-[stroke-dashoffset] duration-300"
                    strokeDasharray={c}
                    strokeDashoffset={c * (1 - pct)}
                />
            </svg>
        </span>
    );
}

/* --------------------------------------------------------------------------
   Loading indicator: the game's download indicator (UIPartsDownloadIndicator),
   Miku whose hair fills from the bottom while she blinks, over three pulsing
   dots. Shapes, colours and timings live in styles/md3-loading.css.
   -------------------------------------------------------------------------- */

const EYE_CLASSES = ["mk-eye-open", "mk-eye-half", "mk-eye-shut", "mk-eye-happy"] as const;

type MikuStyle = React.CSSProperties & { "--mk-w"?: string; "--mk-p"?: string };

function MikuDots() {
    return (
        <span className="mk-dots">
            <span className="mk-dot" />
            <span className="mk-dot" />
            <span className="mk-dot" />
        </span>
    );
}

/**
 * The game's Miku gauge. `progress` (0–1) fills the hair; without it the hair
 * fills on its own (`auto`), fast at first and then creeping towards full.
 * `done` plays the game's completion: the happy face and a hop.
 */
export function MikuGauge({
    width,
    progress,
    done = false,
    dots = true,
    className,
}: {
    width: number;
    progress?: number;
    done?: boolean;
    dots?: boolean;
    className?: string;
}) {
    const style: MikuStyle = { "--mk-w": `${width}px` };
    if (progress !== undefined) style["--mk-p"] = `${Math.max(0, Math.min(1, progress)) * 100}%`;
    return (
        <span className={cn("mk", progress === undefined && "mk-auto", done && "mk-done", className)} style={style} aria-hidden="true">
            <span className="mk-head">
                <span className="mk-layer mk-base" />
                <span className="mk-fill">
                    <span className="mk-fill-in">
                        <span className="mk-layer mk-hair" />
                    </span>
                </span>
                <span className="mk-layer mk-cheeks" />
                <span className="mk-layer mk-outline" />
                {EYE_CLASSES.map((eye) => <span key={eye} className={cn("mk-layer mk-eye", eye)} />)}
            </span>
            {dots && <MikuDots />}
        </span>
    );
}

/*
 * When one loader replaces another during the same wait (a Suspense fallback
 * giving way to the page's own loader), the new one carries on from the
 * progress the first had reached instead of filling from empty again. Only a
 * loader that has just gone hands over: one still on screen elsewhere does not.
 */
const HANDOFF_GRACE_MS = 500;
let handoff: { start: number; until: number } | null = null;

function fillAnimations(element: HTMLElement): Animation[] {
    return element
        .getAnimations({ subtree: true })
        .filter((animation) => (animation as CSSAnimation).animationName?.startsWith("mk-progress"));
}

function useLoadingHandoff() {
    const ref = React.useRef<HTMLSpanElement>(null);
    React.useLayoutEffect(() => {
        const element = ref.current;
        const now = document.timeline?.currentTime;
        if (!element || typeof now !== "number" || typeof element.getAnimations !== "function") return;
        const fills = fillAnimations(element);
        // The dots-only size has no fill: nothing to take over or to hand on.
        if (fills.length === 0) return;
        let start: number;
        if (handoff && now <= handoff.until) {
            start = handoff.start;
            for (const animation of fills) animation.currentTime = now - start;
        } else {
            const current = fills[0]?.currentTime;
            start = now - (typeof current === "number" ? current : 0);
        }
        return () => {
            const end = document.timeline?.currentTime;
            if (typeof end === "number") handoff = { start, until: end + HANDOFF_GRACE_MS };
        };
    }, []);
    return ref;
}

/**
 * Indeterminate loading indicator. From 40 px it is the game's Miku gauge
 * (`size` is her width); smaller sizes show the gauge's three dots alone, as
 * the line art would be thinner than a pixel.
 */
export function LoadingIndicator({
    size = 48,
    contained,
    surface,
    className,
    "aria-label": label,
}: {
    size?: number;
    /** Show on a tinted disc (for use over images and other content). */
    contained?: boolean;
    /**
     * What it sits on when that is not the page surface: `dark` for scrims (dark in both
     * themes), `inverse` for the inverse surface. The colours follow the backdrop.
     */
    surface?: "dark" | "inverse";
    className?: string;
    "aria-label"?: string;
}) {
    const { t } = useI18n();
    const ref = useLoadingHandoff();
    const compact = !contained && size < 40;
    return (
        <span
            ref={ref}
            role="progressbar"
            aria-label={label ?? t("common.md3.loading")}
            className={withOverrides(
                cn("inline-flex items-center justify-center", contained && "mk-disc", surface && `mk-on-${surface}`),
                className,
            )}
            // Contained and dots-only keep the square footprint the indicator always had.
            style={contained ? { width: size, height: size } : compact ? { width: Math.round(size * 1.25), height: size } : undefined}
        >
            {compact ? (
                <span className="mk mk-compact" style={{ "--mk-w": `${Math.round(size * 1.25)}px` } as MikuStyle} aria-hidden="true">
                    <MikuDots />
                </span>
            ) : (
                <MikuGauge width={contained ? Math.round(size * 0.68) : size} />
            )}
        </span>
    );
}
