/**
 * Keeps a finger drag on a modal layer from scrolling the page behind it.
 *
 * `overscroll-behavior: contain` only works on boxes that overflow (WebKit bug 243452), and iOS
 * Safari ignores `overflow: hidden` on the body, so a short sheet or its header would still move
 * the page. The guard cancels the pan unless something under the finger can take it.
 */
function canScroll(element: Element): boolean {
    const { overflowX, overflowY } = getComputedStyle(element);
    return (/(auto|scroll)/.test(overflowY) && element.scrollHeight > element.clientHeight + 1)
        || (/(auto|scroll)/.test(overflowX) && element.scrollWidth > element.clientWidth + 1);
}

/** `getLayer` returns the modal layer on top; null lets every drag through. */
export function guardTouchScroll(getLayer: () => Element | null | undefined): () => void {
    if (typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches) return () => {};
    const handleTouchMove = (event: TouchEvent) => {
        const layer = getLayer();
        if (!layer || !event.cancelable || event.touches.length > 1 || !(event.target instanceof Element)) return;
        // A menu or tooltip above the layer handles its own touches.
        for (let element: Element | null = event.target; element && element !== document.body; element = element.parentElement) {
            if (element.matches('input[type="range"], textarea') || canScroll(element)) return;
            if (element === layer) break;
        }
        event.preventDefault();
    };
    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    return () => document.removeEventListener("touchmove", handleTouchMove);
}
