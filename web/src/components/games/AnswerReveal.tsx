"use client";
import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/md3";
import { mdCheckCircle, mdErrorFill } from "@/components/md3/icons";

interface AnswerRevealProps {
    correct: boolean;
    /** Right or wrong, in words. */
    verdict: string;
    /** The whole picture; null when it could not be loaded. */
    imageUrl: string | null;
    imageClassName: string;
    /** How to go on. */
    hint: string;
    onContinue: () => void;
    /** Takes the focus when this closes, so that the keyboard carries on from there. */
    returnFocusRef: React.RefObject<HTMLElement | null>;
    children: React.ReactNode;
}

/** The answer after a round, over the whole page. A click, Enter, Space or Escape goes on. */
export default function AnswerReveal({ correct, verdict, imageUrl, imageClassName, hint, onContinue, returnFocusRef, children }: AnswerRevealProps) {
    const panelRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        panelRef.current?.focus({ preventScroll: true });
        const giveBack = () => returnFocusRef.current?.focus({ preventScroll: true });
        return giveBack;
    }, [returnFocusRef]);

    return createPortal(
        <div role="dialog" aria-modal="true" aria-label={verdict} className="fixed inset-0 z-[9999] transition-opacity duration-200 ease-md3-standard starting:opacity-0">
            <button
                ref={panelRef}
                type="button"
                onClick={onContinue}
                onKeyDown={(event) => {
                    // The key that gave the answer may still be held down.
                    if (event.repeat) event.preventDefault();
                    else if (event.key === "Escape") onContinue();
                }}
                className="flex h-full w-full cursor-pointer flex-col items-center overflow-y-auto bg-inverse-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] text-inverse-on-surface outline-none"
            >
                {/* The outer margins centre it, and let a low window scroll to both ends. */}
                <span className="mt-auto" />
                {imageUrl && (
                    <span className={`block w-full max-w-lg max-h-[55dvh] shrink-0 ${imageClassName}`}>
                        {/* The game read it across origins: ask in the same way, so that it comes from the cache. */}
                        <img src={imageUrl} crossOrigin="anonymous" alt="" className="h-full w-full object-contain" />
                    </span>
                )}
                <span className={`mt-6 flex items-center gap-2 rounded-full px-6 py-3 type-emphasized type-headline-s ${correct ? "bg-primary text-on-primary" : "bg-error text-on-error"}`}>
                    <Icon path={correct ? mdCheckCircle : mdErrorFill} size={28} />
                    {verdict}
                </span>
                <span className="mt-4 block max-w-2xl text-center">{children}</span>
                <span className="mt-6 mb-auto block type-body-m opacity-80">{hint}</span>
            </button>
        </div>,
        document.body,
    );
}
