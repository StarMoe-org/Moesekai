"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import { LoadingIndicator } from "@/components/md3";
import { cn } from "@/components/md3/cn";
import { useI18n } from "@/contexts/I18nContext";
import { clamp, clampView, FIT_ENLARGEMENT, FITTED_VIEW, panLimit, zoomLimits, zoomViewAt, type ImagePoint, type ImageSize, type ImageView } from "@/lib/image-zoom";
import { md3SpatialDefault } from "@/lib/motion";

/** A press that travels less than this is a tap. */
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const KEY_PAN = 80;
/** A flick is measured over its last moments, and is none when the finger rested before it lifted. */
const FLICK_MS = 100;
const REST_MS = 80;

export interface ZoomableImageHandle {
    /** Between the whole picture and the closer view, as a double tap does. */
    toggleZoom: () => void;
}

interface ZoomableImageProps {
    ref?: Ref<ZoomableImageHandle>;
    /** The picture the page already shows: it appears at once. */
    src: string;
    /** The lossless copy that takes its place once loaded; `src` itself when there is none. */
    losslessSrc: string;
    alt: string;
    /** Called when the picture's own size is known. */
    onSize?: (size: ImageSize) => void;
    onLosslessError?: () => void;
    onZoomedChange?: (zoomed: boolean) => void;
    /** Called when the lossless copy is on screen. */
    onLosslessReady?: () => void;
    className?: string;
    style?: CSSProperties;
}

/** WebKit's trackpad pinch on the desktop; other browsers send a wheel event with ctrlKey. */
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

/**
 * A picture fitted to its box, with zoom: a double tap or a click goes closer and back, two
 * fingers pinch, the wheel zooms about the cursor, a drag moves the enlarged picture, and the
 * keys + - 0 and the arrows do the same. The box keeps its size; the picture moves inside it.
 */
export default function ZoomableImage({
    ref, src, losslessSrc, alt, onSize, onLosslessError, onLosslessReady, onZoomedChange, className, style,
}: ZoomableImageProps) {
    const { t } = useI18n();
    const reducedMotion = useReducedMotion();
    const stageRef = useRef<HTMLDivElement>(null);
    const [natural, setNatural] = useState<ImageSize | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [losslessState, setLosslessState] = useState<"loading" | "ready" | "failed">("loading");
    const [srcFailed, setSrcFailed] = useState(false);
    const x = useMotionValue(0);
    const y = useMotionValue(0);
    const scale = useMotionValue(1);
    // Where the picture is, or is on its way to.
    const viewRef = useRef<ImageView>(FITTED_VIEW);

    const hasLossless = losslessSrc !== src;
    const failed = srcFailed && (!hasLossless || losslessState === "failed");

    const stop = useCallback(() => {
        x.stop();
        y.stop();
        scale.stop();
        viewRef.current = { x: x.get(), y: y.get(), scale: scale.get() };
    }, [scale, x, y]);

    const show = useCallback((view: ImageView, animated: boolean) => {
        viewRef.current = view;
        setZoomed(view.scale > 1);
        for (const [value, target] of [[x, view.x], [y, view.y], [scale, view.scale]] as const) {
            value.stop();
            if (animated && !reducedMotion) animate(value, target, md3SpatialDefault);
            else value.set(target);
        }
    }, [reducedMotion, scale, x, y]);

    const toggleZoom = useCallback((point: ImagePoint = { x: 0, y: 0 }) => {
        const stage = stageRef.current;
        if (!stage || !natural) return;
        const box = { width: stage.clientWidth, height: stage.clientHeight };
        show(viewRef.current.scale > 1 ? FITTED_VIEW : zoomViewAt(FITTED_VIEW, zoomLimits(box, natural).step, point, box, natural), true);
    }, [natural, show]);

    useImperativeHandle(ref, () => ({ toggleZoom: () => toggleZoom() }), [toggleZoom]);
    useEffect(() => { onZoomedChange?.(zoomed); }, [onZoomedChange, zoomed]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage || !natural) return;
        const pointers = new Map<number, ImagePoint>();
        let press: ImagePoint | null = null;
        let moved = false;
        let gliding = false;
        let trail: Array<ImagePoint & { time: number }> = [];
        let lastTap = 0;
        let gestureScale = 1;

        const box = () => ({ width: stage.clientWidth, height: stage.clientHeight });
        const fromCentre = (point: ImagePoint) => {
            const rect = stage.getBoundingClientRect();
            return { x: point.x - rect.left - rect.width / 2, y: point.y - rect.top - rect.height / 2 };
        };
        const move = (dx: number, dy: number, animated = false) => {
            const view = viewRef.current;
            show(clampView({ ...view, x: view.x + dx, y: view.y + dy }, box(), natural), animated);
        };
        const zoomBy = (factor: number, point: ImagePoint, animated = false) => {
            const view = viewRef.current;
            show(zoomViewAt(view, view.scale * factor, point, box(), natural), animated);
        };
        /** The middle of the two fingers and the distance between them. */
        const pinch = () => {
            const [a, b] = [...pointers.values()];
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
        };
        /** Stops whatever is moving where it is. */
        const hold = () => {
            gliding = false;
            stop();
        };
        const glide = (now: number) => {
            const last = trail.at(-1);
            const first = last && trail.find((point) => last.time - point.time < FLICK_MS);
            if (reducedMotion || viewRef.current.scale <= 1 || !first || last.time <= first.time || now - last.time > REST_MS) return;
            const seconds = (last.time - first.time) / 1000;
            const limit = panLimit(box(), natural, viewRef.current.scale);
            for (const [value, max, distance] of [[x, limit.x, last.x - first.x], [y, limit.y, last.y - first.y]] as const) {
                const velocity = distance / seconds;
                if (max === 0 || Math.abs(velocity) < 60) continue;
                gliding = true;
                // Slows down towards a place inside the limits, so the picture never leaves the edge and comes back.
                animate(value, 0, { type: "inertia", velocity, power: 0.3, timeConstant: 220, modifyTarget: (target) => clamp(target, -max, max) });
            }
        };

        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            if (gliding) hold();
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (pointers.size === 1) {
                press = { x: event.clientX, y: event.clientY };
                moved = false;
                trail = [];
            } else if (!moved) {
                moved = true;
                hold();
            }
            // Not for a mouse on the whole picture, which may be dragged out of the page.
            if (event.pointerType !== "mouse" || viewRef.current.scale > 1) stage.setPointerCapture(event.pointerId);
        };
        const onPointerMove = (event: PointerEvent) => {
            const previous = pointers.get(event.pointerId);
            if (!previous || !press) return;
            const at = { x: event.clientX, y: event.clientY };
            if (!moved) {
                if (Math.hypot(at.x - press.x, at.y - press.y) < TAP_SLOP) return;
                moved = true;
                hold();
                pointers.set(event.pointerId, at);
                return;
            }
            if (pointers.size > 1) {
                trail = [];
                const before = pinch();
                pointers.set(event.pointerId, at);
                const after = pinch();
                move(after.x - before.x, after.y - before.y);
                zoomBy(after.distance / before.distance, fromCentre(after));
                return;
            }
            pointers.set(event.pointerId, at);
            trail = [...trail.slice(-9), { ...at, time: event.timeStamp }];
            if (viewRef.current.scale > 1) move(at.x - previous.x, at.y - previous.y);
        };
        const onPointerEnd = (event: PointerEvent) => {
            if (!pointers.delete(event.pointerId) || pointers.size > 0) return;
            if (moved) {
                glide(event.timeStamp);
                return;
            }
            if (event.type !== "pointerup") return;
            const again = event.timeStamp - lastTap < DOUBLE_TAP_MS;
            lastTap = again ? 0 : event.timeStamp;
            // A finger needs two taps, a mouse one click; the second click of a double click is nothing new.
            if ((event.pointerType === "mouse") !== again) toggleZoom(fromCentre({ x: event.clientX, y: event.clientY }));
        };
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            // One notch of a mouse wheel (about 100 px) is about 1.2x; a trackpad pinch sends small steps.
            hold();
            const speed = event.deltaMode === 1 ? 0.05 : event.ctrlKey ? 0.01 : 0.0018;
            zoomBy(Math.exp(-event.deltaY * speed), fromCentre({ x: event.clientX, y: event.clientY }));
        };
        const onGesture = (event: Event) => {
            event.preventDefault();
            const gesture = event as GestureEvent;
            if (gesture.type === "gesturestart") gestureScale = 1;
            else if (pointers.size === 0) {
                hold();
                zoomBy(gesture.scale / gestureScale, fromCentre({ x: gesture.clientX, y: gesture.clientY }));
                gestureScale = gesture.scale;
            }
        };
        const onDragStart = (event: DragEvent) => {
            if (viewRef.current.scale > 1) event.preventDefault();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
            const centre = { x: 0, y: 0 };
            if (gliding) hold();
            if (event.key === "+" || event.key === "=") zoomBy(1.5, centre, true);
            else if (event.key === "-") zoomBy(1 / 1.5, centre, true);
            else if (event.key === "0") show(FITTED_VIEW, true);
            else if (viewRef.current.scale > 1 && event.key.startsWith("Arrow")) {
                move(
                    event.key === "ArrowLeft" ? KEY_PAN : event.key === "ArrowRight" ? -KEY_PAN : 0,
                    event.key === "ArrowUp" ? KEY_PAN : event.key === "ArrowDown" ? -KEY_PAN : 0,
                    true,
                );
            } else return;
            event.preventDefault();
        };
        // A turned phone or a resized window: keep the enlarged picture inside the new box.
        const resized = new ResizeObserver(() => {
            if (viewRef.current.scale <= 1) return;
            hold();
            show(clampView(viewRef.current, box(), natural), false);
        });

        const listeners: Array<[string, (event: never) => void]> = [
            ["pointerdown", onPointerDown], ["pointermove", onPointerMove], ["pointerup", onPointerEnd], ["pointercancel", onPointerEnd],
            ["dragstart", onDragStart], ["gesturestart", onGesture], ["gesturechange", onGesture], ["wheel", onWheel],
        ];
        for (const [type, listener] of listeners) stage.addEventListener(type, listener as EventListener, { passive: false });
        window.addEventListener("keydown", onKeyDown);
        resized.observe(stage);
        return () => {
            for (const [type, listener] of listeners) stage.removeEventListener(type, listener as EventListener);
            window.removeEventListener("keydown", onKeyDown);
            resized.disconnect();
        };
    }, [natural, reducedMotion, show, stop, toggleZoom, x, y]);

    const measure = (image: HTMLImageElement | null) => {
        if (natural || !image?.complete || !image.naturalWidth) return;
        const size = { width: image.naturalWidth, height: image.naturalHeight };
        setNatural(size);
        onSize?.(size);
    };
    const showLossless = async (image: HTMLImageElement) => {
        measure(image);
        // Decoded first, so that the swap does not hold up a frame.
        await image.decode().catch(() => {});
        setLosslessState("ready");
        onLosslessReady?.();
    };
    const picture = "absolute inset-0 h-full w-full object-contain";

    return (
        <div
            ref={stageRef}
            className={cn("relative touch-none select-none overflow-hidden", zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in", className)}
            style={style}
        >
            {failed ? (
                <p className="absolute inset-0 flex items-center justify-center p-6 text-center type-body-m text-on-surface-variant">{t("common.imageActions.imageUnavailable")}</p>
            ) : (
                <>
                    {!natural && <div className="absolute inset-0 flex items-center justify-center"><LoadingIndicator size={48} /></div>}
                    <motion.div
                        className="absolute inset-0 m-auto h-full w-full"
                        style={{ x, y, scale, ...(natural && { maxWidth: natural.width * FIT_ENLARGEMENT, maxHeight: natural.height * FIT_ENLARGEMENT }) }}
                    >
                        {!srcFailed && (
                            // Hidden once the lossless copy has covered it: the two would show double along soft edges.
                            <img
                                ref={measure}
                                src={src}
                                alt={hasLossless && losslessState !== "failed" ? "" : alt}
                                onLoad={(event) => measure(event.currentTarget)}
                                onError={() => setSrcFailed(true)}
                                className={cn(picture, hasLossless && losslessState === "ready" && "opacity-0 delay-200")}
                            />
                        )}
                        {hasLossless && losslessState !== "failed" && (
                            <img
                                src={losslessSrc}
                                alt={alt}
                                decoding="async"
                                onLoad={(event) => void showLossless(event.currentTarget)}
                                onError={() => { setLosslessState("failed"); onLosslessError?.(); }}
                                className={cn(picture, "transition-opacity duration-150 ease-md3-standard", losslessState === "loading" && "opacity-0")}
                            />
                        )}
                    </motion.div>
                </>
            )}
        </div>
    );
}
