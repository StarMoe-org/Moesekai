/**
 * For something that fills the page in place of the browser's full screen, which an iPhone only
 * gives to videos. The page stops scrolling behind it, and turns black: beside its notch Safari
 * shows the page's background, not what fills the page.
 */
export function holdPageBehindStage(): () => void {
    const parts = [document.documentElement, document.body];
    const before = parts.map(({ style }) => [style.overflow, style.backgroundColor] as const);
    for (const { style } of parts) {
        style.overflow = "hidden";
        style.backgroundColor = "black";
    }
    return () => {
        parts.forEach(({ style }, index) => { [style.overflow, style.backgroundColor] = before[index]; });
    };
}

/** Lifts an element over everything on the page, wherever it sits in it. */
export function raiseToTopLayer(element: HTMLElement): boolean {
    if (typeof element.showPopover !== "function") return false;
    element.setAttribute("popover", "manual");
    element.showPopover();
    return true;
}

export function lowerFromTopLayer(element: HTMLElement | null): void {
    if (!element?.hasAttribute("popover")) return;
    if (element.isConnected) element.hidePopover();
    element.removeAttribute("popover");
}

/** Replaces the browser's own look of a popover: all of the window. */
export const TOP_LAYER_CLASS = "fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none rounded-none border-0 p-0";
