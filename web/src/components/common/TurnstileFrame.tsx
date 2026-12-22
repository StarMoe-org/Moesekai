import type { Ref } from "react";

/**
 * The box Cloudflare's check is drawn into. The check is always 300 by 65 and brings a square border
 * of its own, which rounded corners would cut through: that border is left outside, and one that
 * follows the corners lies over the edge, where the last of it could still show between two pixels.
 */
export default function TurnstileFrame({ hostRef }: { hostRef: Ref<HTMLDivElement> }) {
    return (
        <div className="relative h-[63px] w-[298px] shrink-0 overflow-hidden rounded-md3-md after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border-outline-variant has-[>div>*]:after:border">
            <div ref={hostRef} className="-m-px h-[65px] w-[300px]" />
        </div>
    );
}
