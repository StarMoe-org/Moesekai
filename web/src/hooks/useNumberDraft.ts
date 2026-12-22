"use client";
import { useState } from "react";

interface NumberDraftOptions {
    value: number;
    min: number;
    max: number;
    onCommit: (value: number) => void;
}

/**
 * Props for a whole-number input that can be typed into freely. A limit applied on every keystroke
 * rewrites the number under the visitor's hands ("12" cannot be typed when the least is 3), so the
 * value is only taken over, within the limits, on leaving the field or with Enter.
 */
export function useNumberDraft({ value, min, max, onCommit }: NumberDraftOptions) {
    const [draft, setDraft] = useState<string | null>(null);

    const commit = () => {
        if (draft === null) return;
        setDraft(null);
        const typed = Number(draft);
        if (draft.trim() === "" || !Number.isFinite(typed)) return;
        const next = Math.max(min, Math.min(max, Math.round(typed)));
        if (next !== value) onCommit(next);
    };

    return {
        type: "number",
        inputMode: "numeric",
        min,
        max,
        step: 1,
        value: draft ?? String(value),
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
        onBlur: commit,
        onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Enter") commit();
        },
    } as const;
}
