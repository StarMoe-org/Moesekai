"use client";

import React, { useEffect, useState } from "react";
import {
    Button,
    IconButton,
    cn,
} from "@/components/md3";
import { mdAdd, mdRemove } from "@/components/md3/icons";
import { getCharacterIconUrl } from "@/lib/assets";

/**
 * Unified single-choice option group for honor-maker settings.
 * Uses standard MD3 tonal toggle buttons (same pill / pressed-square morph) with natural wrapping,
 * so all categorical choices across both studios share one visual language.
 */
export interface ChoiceOption<T extends string = string> {
    value: T;
    label: React.ReactNode;
    disabled?: boolean;
    title?: string;
    icon?: React.ReactNode;
}

export function ChoiceGroup<T extends string>({
    value,
    options,
    onChange,
    label,
    size = "s",
    color = "primary",
    className,
}: {
    value: T;
    options: ReadonlyArray<ChoiceOption<T>>;
    onChange: (next: T) => void;
    label?: string;
    size?: "xs" | "s";
    color?: "primary" | "secondary";
    className?: string;
}) {
    return (
        <div className={cn("flex flex-wrap gap-2", className)} role="group" aria-label={label}>
            {options.map((opt) => (
                <Button
                    key={opt.value}
                    type="button"
                    variant="tonal"
                    size={size}
                    color={color}
                    selected={value === opt.value}
                    disabled={opt.disabled}
                    title={opt.title}
                    onClick={() => onChange(opt.value)}
                >
                    {opt.icon && <span className="inline-flex shrink-0 items-center">{opt.icon}</span>}
                    {opt.label}
                </Button>
            ))}
        </div>
    );
}

export function FieldLabel({
    children,
    action,
}: {
    children: React.ReactNode;
    action?: React.ReactNode;
}) {
    return (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="type-label-m text-on-surface-variant">{children}</span>
            {action}
        </div>
    );
}

/** Integer stepper: [-] [input] [+] */
export function NumberStepper({
    value,
    min,
    max,
    step = 1,
    onChange,
    label,
    formatSuffix,
    disabled = false,
    className,
}: {
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (next: number) => void;
    label?: string;
    /** Optional text shown next to the input (e.g. "CR180"). */
    formatSuffix?: string;
    disabled?: boolean;
    className?: string;
}) {
    const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v)));
    const [draft, setDraft] = useState(String(value));
    useEffect(() => {
        setDraft(String(value));
    }, [value]);
    const commitInput = (raw: string) => {
        const num = Number(raw.trim());
        if (raw.trim() === "" || !Number.isFinite(num)) return;
        onChange(clamp(num));
    };

    return (
        <div className={cn("space-y-1.5", className)}>
            {label && <span className="block type-label-m text-on-surface-variant">{label}</span>}
            <div className="flex items-center gap-2">
                <IconButton
                    variant="tonal"
                    size="s"
                    icon={mdRemove}
                    label={`-${label ?? ""}`}
                    disabled={disabled || value <= min}
                    onClick={() => onChange(clamp(value - step))}
                />
                <input
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={max}
                    step={step}
                    disabled={disabled}
                    value={draft}
                    aria-label={label}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={(e) => commitInput(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            commitInput(e.currentTarget.value);
                            e.currentTarget.blur();
                        } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            onChange(clamp(value + step));
                        } else if (e.key === "ArrowDown") {
                            e.preventDefault();
                            onChange(clamp(value - step));
                        }
                    }}
                    className="focus-ring h-10 w-20 rounded-md3-sm border border-outline-variant bg-surface-container px-2 text-center type-title-s tabular-nums text-on-surface [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <IconButton
                    variant="tonal"
                    size="s"
                    icon={mdAdd}
                    label={`+${label ?? ""}`}
                    disabled={disabled || value >= max}
                    onClick={() => onChange(clamp(value + step))}
                />
                {formatSuffix && (
                    <span className="type-label-m text-on-surface-variant">{formatSuffix}</span>
                )}
            </div>
        </div>
    );
}

/**
 * Unified character trigger row used in all studios: avatar + character name (+ unit badge) + action label.
 * No inline "click to switch..." descriptions — the button opens the shared CharacterFilter dialog.
 */
export function CharacterTrigger({
    characterId,
    label,
    subLabel,
    actionLabel,
    onClick,
    color,
}: {
    characterId: number;
    label: string;
    subLabel?: string;
    actionLabel: string;
    onClick: () => void;
    color?: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="state-layer focus-ring flex w-full items-center gap-3 rounded-md3-md border border-outline-variant bg-surface-container p-2.5 text-left transition-colors hover:bg-surface-container-high"
        >
            <img
                src={getCharacterIconUrl(characterId)}
                alt={label}
                className="size-10 shrink-0 rounded-full object-cover"
                style={color ? { boxShadow: `0 0 0 2px ${color}` } : undefined}
            />
            <span className="min-w-0 flex-1">
                <span className="block truncate type-label-l text-on-surface">{label}</span>
                {subLabel && (
                    <span className="block truncate type-label-s text-on-surface-variant">{subLabel}</span>
                )}
            </span>
            <span className="shrink-0 rounded-md3-sm bg-secondary-container px-2.5 py-1 type-label-s text-on-secondary-container">
                {actionLabel}
            </span>
        </button>
    );
}
