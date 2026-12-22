"use client";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cancelRouteScrollRestore, isReturningToRoute } from "@/lib/route-scroll";
import { STORY_LINE_AT_PARAM, STORY_LINE_PARAM, findStoryLine, normalizeStoryLine } from "@/lib/story-search/line";
import { SnippetAction, type IProcessedScenarioData } from "@/types/story";

const MARK_MS = 2500;
/** On the row a link led to, while it is marked: another reader of the page leaves the link alone. */
const TARGET_ATTRIBUTE = "data-story-target";
const VISITOR_INPUT = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

/**
 * A link into an episode: `?line=` holds the words of a search hit, `#id` names a part of the page
 * (a card's second half). Shows the row, or else the part, once the script is there. Returns the
 * row for as long as it is marked, else -1. Coming back to the page keeps the visitor's own place.
 */
export function useStoryTarget(rootRef: RefObject<HTMLElement | null>, scenarioData: IProcessedScenarioData | null): number {
    const [target, setTarget] = useState(-1);
    const hasScript = scenarioData !== null;
    const isTranslated = useMemo(() => Boolean(scenarioData?.actions.some((action) => action.translatedBody)), [scenarioData]);
    /** What came of the link: a line of a translation may be looked for again when that merges in. */
    const linkRef = useRef<"new" | "missed" | "done">("new");

    useEffect(() => {
        const root = rootRef.current;
        if (linkRef.current === "done" || !root || !scenarioData || isReturningToRoute(window.location.pathname)) return;
        const params = new URLSearchParams(window.location.search);
        const words = normalizeStoryLine(params.get(STORY_LINE_PARAM) ?? "");
        const partId = window.location.hash.slice(1);
        const part = partId ? document.getElementById(partId) : null;
        if (part && !part.contains(root)) return;
        if ((!words && !part) || document.querySelector(`[${TARGET_ATTRIBUTE}]`)) return;

        const at = params.get(STORY_LINE_AT_PARAM);
        const index = words
            ? findStoryLine(
                scenarioData.actions.map((action) => ({
                    texts: [action.body, action.translatedBody, action.cnBody],
                    isTalk: action.type === SnippetAction.Talk,
                })),
                words,
                at && /^\d+$/.test(at) ? Number(at) : undefined,
            )
            : -1;
        const row = index >= 0 ? root.querySelector<HTMLElement>(`#snippet-${index}`) : null;
        if (row) {
            linkRef.current = "done";
            cancelRouteScrollRestore();
            row.scrollIntoView({ block: "center", behavior: "instant" });
            row.setAttribute(TARGET_ATTRIBUTE, "");
            setTarget(index);
            return;
        }
        if (part && linkRef.current === "new") {
            cancelRouteScrollRestore();
            part.scrollIntoView({ block: "start", behavior: "instant" });
        }
        if (!words || isTranslated) return;
        // Looked for once more with the translation, unless the visitor has begun to read by then.
        linkRef.current = "missed";
        const settle = () => { linkRef.current = "done"; };
        for (const type of VISITOR_INPUT) window.addEventListener(type, settle, { once: true, passive: true });
        return () => {
            for (const type of VISITOR_INPUT) window.removeEventListener(type, settle);
        };
        // the script's arrival and its translation's are what it waits for, not every change of it
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasScript, isTranslated]);

    useEffect(() => {
        if (target < 0) return;
        const row = rootRef.current?.querySelector<HTMLElement>(`#snippet-${target}`);
        const timer = setTimeout(() => setTarget(-1), MARK_MS);
        return () => {
            clearTimeout(timer);
            row?.removeAttribute(TARGET_ATTRIBUTE);
        };
    }, [target, rootRef]);

    return target;
}
