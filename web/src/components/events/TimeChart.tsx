"use client";
import { useEffect, useMemo, useRef } from "react";
import ReactECharts from "echarts-for-react";
import { useReducedMotion } from "framer-motion";

interface TimeChartProps {
    option: Record<string, unknown>;
    /** Names the chart for screen readers; the values themselves are in the page's tables. */
    label: string;
    className?: string;
}

const FULL_SIZE = { height: "100%", width: "100%" } as const;
const SVG_RENDERER = { renderer: "svg" } as const;
/** A redraw replaces the lines and keeps the rest, so new data does not undo the reader's zoom. */
const REPLACED_PARTS = ["series"];

/**
 * An ECharts time chart the page can be scrolled across. ECharts cancels every wheel event over a zoomable plot,
 * even with wheel zoom switched off (its roam controller stops the event before asking), so a plain wheel is kept
 * from it here and stays with the page; Ctrl/Cmd + wheel still zooms. A vertical finger drag scrolls the page
 * (touch-action), a horizontal one moves the crosshair.
 */
export default function TimeChart({ option, label, className = "h-full w-full" }: TimeChartProps) {
    const ref = useRef<HTMLDivElement>(null);
    const reducedMotion = useReducedMotion();

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const leaveToPage = (event: Event) => {
            const { ctrlKey, metaKey } = event as WheelEvent;
            if (!ctrlKey && !metaKey) event.stopPropagation();
        };
        // Browsers send the legacy event as well, and zrender falls back to it when "wheel" does not arrive.
        const events = ["wheel", "mousewheel"];
        for (const name of events) element.addEventListener(name, leaveToPage, { capture: true, passive: true });

        // WebKit drops a mouse wheel over any element with a wheel listener (ECharts has its own) while the root says
        // overscroll-behavior: none, as globals.css does against the bounce. So that rests while the pointer is here.
        const root = document.documentElement;
        const allowScroll = () => root.style.setProperty("overscroll-behavior-y", "auto");
        const restore = () => root.style.removeProperty("overscroll-behavior-y");
        element.addEventListener("pointerenter", allowScroll);
        element.addEventListener("pointerleave", restore);
        return () => {
            for (const name of events) element.removeEventListener(name, leaveToPage, { capture: true });
            element.removeEventListener("pointerenter", allowScroll);
            element.removeEventListener("pointerleave", restore);
            restore();
        };
    }, []);

    const drawn = useMemo(() => (reducedMotion ? { ...option, animation: false } : option), [option, reducedMotion]);

    return (
        <div ref={ref} role="img" aria-label={label} className={`touch-pan-y ${className}`}>
            <ReactECharts option={drawn} style={FULL_SIZE} opts={SVG_RENDERER} replaceMerge={REPLACED_PARTS} />
        </div>
    );
}
