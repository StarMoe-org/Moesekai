"use client";
import { useState } from "react";

interface NumberDraftOptions {
    value: number;
    min: number;
    max: number;
    onCommit: (value: number) => void;
    /** Below 1 the field takes fractions, as they are typed. */
    step?: number;
    /** Take over every number within the limits at once, for a page that shows its effect while typing. */
    live?: boolean;
}

/**
 * Props for a number input that can be typed into freely. A limit applied on every keystroke rewrites
 * the number under the visitor's hands ("12" cannot be typed when the least is 3), so the limits are
 * only applied on leaving the field or with Enter.
 */
export function useNumberDraft({ value, min, max, onCommit, step = 1, live = false }: NumberDraftOptions) {
    const [draft, setDraft] = useState<string | null>(null);

    const parse = (text: string): number | null => {
        const typed = Number(text);
        if (text.trim() === "" || !Number.isFinite(typed)) return null;
        return step < 1 ? typed : Math.round(typed);
    };
    const take = (next: number) => {
        if (next !== value) onCommit(next);
    };

    const commit = () => {
        if (draft === null) return;
        setDraft(null);
        const typed = parse(draft);
        if (typed !== null) take(Math.max(min, Math.min(max, typed)));
    };

    return {
        type: "number",
        inputMode: step < 1 ? "decimal" : "numeric",
        min,
        max,
        step,
        value: draft ?? String(value),
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            setDraft(event.target.value);
            const typed = live ? parse(event.target.value) : null;
            if (typed !== null && typed >= min && typed <= max) take(typed);
        },
        onBlur: commit,
        onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
            if (event.key === "Enter") commit();
        },
    } as const;
}
