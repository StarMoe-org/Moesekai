import { useSyncExternalStore } from "react";

/** An iPhone, iPod or iPad; an iPad presents itself as a Mac, but a Mac has no touch screen. */
export function isAppleMobile(): boolean {
    if (typeof navigator === "undefined") return false;
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Safari itself, in a tab: it deletes what a site saved after seven days without a visit. Pages put on the home screen are exempt. */
function forgetsAfterAWeek(): boolean {
    return /^((?!Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android).)*Safari\//.test(navigator.userAgent)
        && !window.matchMedia("(display-mode: standalone)").matches;
}

const never = () => () => {};

export function useForgetsAfterAWeek(): boolean {
    return useSyncExternalStore(never, forgetsAfterAWeek, () => false);
}
