"use client";
import { useEffect, useState, type RefObject } from "react";
import { cancelRouteScrollRestore, isReturningToRoute } from "@/lib/route-scroll";
import { STORY_LINE_PARAM, normalizeStoryLine } from "@/lib/story-search/line";
import type { IProcessedScenarioData } from "@/types/story";

const MARK_MS = 2500;
/** On the row a link led to, while it is marked: another reader of the page leaves the link alone. */
const TARGET_ATTRIBUTE = "data-story-target";

/**
 * A link into an episode: `?line=` holds the words of a search hit, `#id` names a part of the page
 * (a card's second half). Shows the row, or else the part, once the script is there. Returns the
 * row for as long as it is marked, else -1. Coming back to the page keeps the visitor's own place.
 */
export function useStoryTarget(rootRef: RefObject<HTMLElement | null>, scenarioData: IProcessedScenarioData | null): number {
    const [target, setTarget] = useState(-1);
    const hasScript = scenarioData !== null;

    useEffect(() => {
        const root = rootRef.current;
        if (!root || !scenarioData || isReturningToRoute(window.location.pathname)) return;
        const words = normalizeStoryLine(new URLSearchParams(window.location.search).get(STORY_LINE_PARAM) ?? "");
        const partId = decodeURIComponent(window.location.hash.slice(1));
        const part = partId ? document.getElementById(partId) : null;
        if (part && !part.contains(root)) return;
        if ((!words && !part) || document.querySelector(`[${TARGET_ATTRIBUTE}]`)) return;

        const index = words
            ? scenarioData.actions.findIndex((action) => [action.body, action.translatedBody, action.cnBody]
                .some((text) => text && normalizeStoryLine(text).includes(words)))
            : -1;
        const row = index >= 0 ? root.querySelector<HTMLElement>(`#snippet-${index}`) : null;
        if (!row) {
            if (!part) return;
            cancelRouteScrollRestore();
            part.scrollIntoView({ block: "start", behavior: "instant" });
            return;
        }
        cancelRouteScrollRestore();
        row.scrollIntoView({ block: "center", behavior: "instant" });
        row.setAttribute(TARGET_ATTRIBUTE, "");
        setTarget(index);
        const timer = setTimeout(() => setTarget(-1), MARK_MS);
        return () => {
            clearTimeout(timer);
            row.removeAttribute(TARGET_ATTRIBUTE);
        };
        // once for an episode: a translation that merges in later moves nothing
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasScript]);

    return target;
}
