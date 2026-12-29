"use client";
import React, { useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Checkbox, Icon } from "@/components/md3";
import { cn } from "@/components/md3/cn";
import { mdKeyboardArrowDown, mdKeyboardArrowUp, mdVerticalAlignTop } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { md3SpatialFast } from "@/lib/motion";

export interface ReorderListItem {
    id: string;
    label: string;
    /** Material Symbols path shown before the label. */
    icon?: string;
}

interface ReorderListProps {
    items: readonly ReorderListItem[];
    /** Moves the entry at `index` by `offset` places. */
    onMove: (index: number, offset: number) => void;
    /** With `onToggle`, each row gets a checkbox that shows or hides its entry. */
    hidden?: readonly string[];
    onToggle?: (id: string, visible: boolean) => void;
    className?: string;
}

type Move = "top" | "up" | "down";

/** Rows the user moves up and down one step at a time or to the top at once, optionally with show/hide checkboxes. */
export default function ReorderList({ items, onMove, hidden, onToggle, className }: ReorderListProps) {
    const { t } = useI18n();
    const reduced = useReducedMotion();
    const listRef = useRef<HTMLDivElement>(null);
    const [announcement, setAnnouncement] = useState("");
    const moveButtonClass =
        "state-layer focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-on-surface-variant disabled:opacity-38";

    const move = (item: ReorderListItem, index: number, offset: number, pressed: Move) => {
        onMove(index, offset);
        const position = index + offset + 1;
        setAnnouncement(t("common.action.movedTo", { item: item.label, position, total: items.length }));
        // The row went elsewhere, and at either end its button is off: the keyboard goes on with it.
        requestAnimationFrame(() => {
            const row = listRef.current?.querySelector<HTMLElement>(`[data-reorder-id="${CSS.escape(item.id)}"]`);
            const button = (name: Move) => row?.querySelector<HTMLButtonElement>(`button[data-move="${name}"]:not(:disabled)`);
            (button(pressed) ?? button("down") ?? button("up"))?.focus({ preventScroll: true });
            row?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
        });
    };

    const moveButton = (item: ReorderListItem, index: number, name: Move, offset: number, icon: string, label: string, disabled = false) => (
        <button
            type="button"
            data-move={name}
            disabled={disabled}
            onClick={() => move(item, index, offset, name)}
            className={moveButtonClass}
            title={label}
            aria-label={`${label}: ${item.label}`}
        >
            <Icon path={icon} size={20} />
        </button>
    );

    return (
        <div ref={listRef} className={cn("space-y-2", className)}>
            {items.map((item, index) => {
                const label = (
                    <span className="flex min-w-0 items-center gap-2">
                        {item.icon && <Icon path={item.icon} size={20} className="shrink-0 text-on-surface-variant" />}
                        <span className="truncate">{item.label}</span>
                    </span>
                );
                return (
                    // The outer box is at its new place at once, which is what gets scrolled to.
                    <div key={item.id} data-reorder-id={item.id}>
                    <motion.div
                        // rows trade places in sight, or it is hard to tell which one moved
                        layout={reduced ? false : "position"}
                        transition={md3SpatialFast}
                        className="flex items-center rounded-md3-md bg-surface-container-low py-1.5 pl-3 pr-1.5"
                    >
                        {onToggle ? (
                            <Checkbox
                                checked={!hidden?.includes(item.id)}
                                onCheckedChange={(checked) => onToggle(item.id, checked)}
                                label={label}
                                className="min-w-0 flex-1"
                            />
                        ) : (
                            <div className="min-w-0 flex-1 type-body-l text-on-surface">{label}</div>
                        )}
                        {index >= 2 && moveButton(item, index, "top", -index, mdVerticalAlignTop, t("common.action.moveToTop"))}
                        {moveButton(item, index, "up", -1, mdKeyboardArrowUp, t("common.action.moveUp"), index === 0)}
                        {moveButton(item, index, "down", 1, mdKeyboardArrowDown, t("common.action.moveDown"), index === items.length - 1)}
                    </motion.div>
                    </div>
                );
            })}
            <p role="status" className="sr-only">{announcement}</p>
        </div>
    );
}
