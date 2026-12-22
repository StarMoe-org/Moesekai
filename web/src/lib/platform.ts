/** An iPhone, iPod or iPad; an iPad presents itself as a Mac, but a Mac has no touch screen. */
export function isAppleMobile(): boolean {
    if (typeof navigator === "undefined") return false;
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
