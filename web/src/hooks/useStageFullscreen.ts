"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { holdPageBehindStage, lowerFromTopLayer, raiseToTopLayer } from "@/lib/page-stage";

const never = () => () => {};
const canFill = () => document.fullscreenEnabled === true || typeof HTMLElement.prototype.showPopover === "function";

/**
 * Full screen for a stage: the browser's own, or all of the page where there is none (iPhone).
 * In the page the stage needs TOP_LAYER_CLASS while `inPage` is on.
 */
export function useStageFullscreen(stageRef: RefObject<HTMLElement | null>) {
    const [mode, setMode] = useState<"off" | "browser" | "page">("off");
    const letGoRef = useRef<(() => void) | null>(null);

    const leavePage = useCallback(() => {
        letGoRef.current?.();
        letGoRef.current = null;
        setMode((current) => (current === "page" ? "off" : current));
    }, []);

    const enterPage = useCallback(() => {
        const stage = stageRef.current;
        if (!stage || letGoRef.current || !raiseToTopLayer(stage)) return;
        const release = holdPageBehindStage();
        letGoRef.current = () => {
            lowerFromTopLayer(stage);
            release();
        };
        setMode("page");
    }, [stageRef]);

    useEffect(() => {
        const onChange = () => setMode((current) =>
            document.fullscreenElement !== null && document.fullscreenElement === stageRef.current ? "browser" : current === "browser" ? "off" : current);
        document.addEventListener("fullscreenchange", onChange);
        return () => document.removeEventListener("fullscreenchange", onChange);
    }, [stageRef]);
    useEffect(() => leavePage, [leavePage]);

    useEffect(() => {
        if (mode !== "page") return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            leavePage();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [mode, leavePage]);

    const toggle = useCallback(() => {
        const stage = stageRef.current;
        if (!stage) return;
        if (letGoRef.current) leavePage();
        else if (document.fullscreenElement === stage) void document.exitFullscreen().catch(() => {});
        else if (document.fullscreenEnabled && typeof stage.requestFullscreen === "function") void stage.requestFullscreen().catch(enterPage);
        else enterPage();
    }, [enterPage, leavePage, stageRef]);

    /** False where there is no way at all (before iOS 17): then there should be no button. */
    const canFullscreen = useSyncExternalStore(never, canFill, () => false);

    return { fullscreen: mode !== "off", inPage: mode === "page", canFullscreen, toggleFullscreen: toggle, leavePage };
}
