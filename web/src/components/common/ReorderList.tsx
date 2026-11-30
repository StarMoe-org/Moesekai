"use client";
import React from "react";
import { Checkbox, Icon } from "@/components/md3";
import { cn } from "@/components/md3/cn";
import { mdKeyboardArrowDown, mdKeyboardArrowUp } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";

export interface ReorderListItem {
    id: string;
    label: string;
    /** Material Symbols path shown before the label. */
    icon?: string;
}

interface ReorderListProps {
    items: readonly ReorderListItem[];
    onMove: (index: number, offset: -1 | 1) => void;
    /** With `onToggle`, each row gets a checkbox that shows or hides its entry. */
    hidden?: readonly string[];
    onToggle?: (id: string, visible: boolean) => void;
    className?: string;
}

/** Rows the user moves up and down one step at a time, optionally with show/hide checkboxes. */
export default function ReorderList({ items, onMove, hidden, onToggle, className }: ReorderListProps) {
    const { t } = useI18n();
    const moveButtonClass =
        "state-layer focus-ring flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant disabled:opacity-38";

    return (
        <div className={cn("space-y-2", className)}>
            {items.map((item, index) => {
                const label = (
                    <span className="flex min-w-0 items-center gap-2">
                        {item.icon && <Icon path={item.icon} size={20} className="shrink-0 text-on-surface-variant" />}
                        <span className="truncate">{item.label}</span>
                    </span>
                );
                return (
                    <div key={item.id} className="flex items-center gap-2 rounded-md3-md bg-surface-container-low px-3 py-2">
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
                        <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => onMove(index, -1)}
                            className={moveButtonClass}
                            aria-label={`${t("common.action.moveUp")}: ${item.label}`}
                        >
                            <Icon path={mdKeyboardArrowUp} size={20} />
                        </button>
                        <button
                            type="button"
                            disabled={index === items.length - 1}
                            onClick={() => onMove(index, 1)}
                            className={moveButtonClass}
                            aria-label={`${t("common.action.moveDown")}: ${item.label}`}
                        >
                            <Icon path={mdKeyboardArrowDown} size={20} />
                        </button>
                    </div>
                );
            })}
        </div>
    );
}
