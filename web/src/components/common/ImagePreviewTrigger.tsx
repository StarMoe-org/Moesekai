"use client";

import type { ReactNode } from "react";
import { Icon } from "@/components/md3";
import { withOverrides } from "@/components/md3/cn";
import { mdZoomIn } from "@/components/md3/icons";

interface ImagePreviewTriggerProps {
    onOpen: () => void;
    /** What the corner of the picture says ("Click to expand"). */
    label?: string;
    className?: string;
    children: ReactNode;
}

/** A picture on a page that opens in the image preview. */
export default function ImagePreviewTrigger({ onOpen, label, className, children }: ImagePreviewTriggerProps) {
    return (
        <button
            type="button"
            onClick={onOpen}
            // The focus ring is drawn inside and above the picture: the cards around these pictures cut off what is outside.
            className={withOverrides(
                "relative block w-full cursor-zoom-in overflow-hidden outline-hidden",
                "after:pointer-events-none after:absolute after:inset-0 after:z-30 after:rounded-[inherit] after:border-secondary focus-visible:after:border-[3px]",
                className,
            )}
        >
            {children}
            {label && (
                <span className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-md3-sm bg-inverse-surface/80 px-2 py-1 type-label-m text-inverse-on-surface">
                    <Icon path={mdZoomIn} size={16} />
                    {label}
                </span>
            )}
        </button>
    );
}
