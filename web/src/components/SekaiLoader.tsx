"use client";
import { useEffect, useRef, useState } from "react";
import { MikuGauge } from "@/components/md3/Progress";

/** Never later than this after navigation start is the page shown. */
const READY_CAP_MS = 1200;
/** How long the hair takes to settle at full before the completion hop. */
const FILL_SETTLE_MS = 250;
/** The game's completion clip lasts 0.55 s; the screen fades during its landing. */
const FADE_AFTER_HOP_MS = 200;
const FADE_MS = 300;
/** Past this the CSS fail-safe (md3-loading.css) has already hidden the screen. */
const FAILSAFE_MS = 3900;

/** Hair progress the CSS has reached on its own, read from the fill window's transform. */
function cssProgress(root: HTMLElement | null): number {
    const fill = root?.querySelector<HTMLElement>(".mk-fill");
    if (!fill) return 0;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(fill).transform);
    const height = fill.getBoundingClientRect().height || 1;
    return Math.max(0, Math.min(1, 1 - matrix.m42 / height));
}

/**
 * Launch screen for a page load: the game's download indicator, Miku whose hair fills as
 * the page gets ready, then her completion hop as the screen fades. It is in the server
 * HTML and styled by global CSS, so it is complete from the first frame; until the app
 * takes over, the hair fills on its own. Client-side navigations (after AppShell marks the
 * document hydrated) never show it.
 */
export default function SekaiLoader() {
    const [show] = useState(() => typeof document === "undefined" || document.documentElement.dataset.appHydrated !== "true");
    const rootRef = useRef<HTMLDivElement>(null);
    const [live, setLive] = useState(false);
    const [progress, setProgress] = useState<number | undefined>(undefined);
    const [done, setDone] = useState(false);
    const [out, setOut] = useState(false);
    const [gone, setGone] = useState(false);

    useEffect(() => {
        if (!show) return;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const later = (ms: number, run: () => void) => timers.push(setTimeout(run, ms));
        const sinceStart = performance.now();
        if (sinceStart > FAILSAFE_MS) {
            // The CSS fail-safe is hiding it, or about to: fade it out (the transition outranks
            // that animation), then drop it.
            const frame = requestAnimationFrame(() => setOut(true));
            const timer = setTimeout(() => setGone(true), FADE_MS + 50);
            return () => {
                cancelAnimationFrame(frame);
                clearTimeout(timer);
            };
        }

        // Take over from the CSS fill at the point it reached, then step on real milestones.
        let reached = cssProgress(rootRef.current);
        const step = (value: number) => {
            reached = Math.max(reached, value);
            setProgress(reached);
        };
        const frame = requestAnimationFrame(() => {
            setLive(true);
            step(Math.max(reached, 0.7)); // hydrated
        });

        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            step(1);
            later(FILL_SETTLE_MS, () => {
                setDone(true);
                later(FADE_AFTER_HOP_MS, () => {
                    setOut(true);
                    later(FADE_MS, () => setGone(true));
                });
            });
        };
        // Ready once the page has loaded (or shortly after hydration), never later than the cap.
        const onLoad = () => later(80, finish);
        if (document.readyState === "complete") onLoad();
        else window.addEventListener("load", onLoad, { once: true });
        later(400, finish);
        later(Math.max(0, READY_CAP_MS - sinceStart), finish);

        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("load", onLoad);
            timers.forEach(clearTimeout);
        };
    }, [show]);

    if (!show || gone) return null;
    return (
        <div
            ref={rootRef}
            className="mk-splash"
            data-live={live ? "" : undefined}
            data-out={out ? "" : undefined}
            aria-hidden="true"
        >
            <MikuGauge width={120} progress={progress} done={done} />
        </div>
    );
}
