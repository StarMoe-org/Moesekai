"use client";
import { FilterProbeContext, reportFilterSummary } from "@/lib/filter-summary";
import React, { useEffect, useState, useRef, useCallback } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/contexts/I18nContext";
import { isKeyboardEventComposing } from "@/lib/shortcuts";
import { Icon } from "@/components/md3/Icon";
import { cn, withOverrides } from "@/components/md3/cn";
import { mdFilterList, mdKeyboardArrowDown, mdRestartAlt, mdSearch, mdArrowDownward } from "@/components/md3/icons";

// ============================================================================
// Types
// ============================================================================

export interface SortOption {
    id: string;
    label: string;
}

export interface BaseFiltersProps {
    /** Visual style variant: "card" (standalone panel with own header/card) or "plain" (flat content for drawer/modal, default: "plain") */
    variant?: "card" | "plain";
    /** Title shown in the header (default: t("common.filter.title")) */
    title?: string;
    /** Count display format: "filtered / total" or just "total" */
    filteredCount: number;
    totalCount: number;
    /** Unit name for count display (e.g., cards, songs, items) */
    countUnit?: string;

    /** Compact inline layout: one reset action and visually hidden search label. */
    compact?: boolean;

    // Search
    /** Search query value */
    searchQuery?: string;
    /** Search change handler */
    onSearchChange?: (query: string) => void;
    /** Placeholder text for search input */
    searchPlaceholder?: string;
    /** Whether to show search box (default: true if onSearchChange provided) */
    showSearch?: boolean;
    /** Optional advanced-search syntax help panel (shown via the "?" button next to the input) */
    searchHelp?: React.ReactNode;

    // Sort
    /** Available sort options */
    sortOptions?: SortOption[];
    /** Current sort field */
    sortBy?: string;
    /** Current sort order */
    sortOrder?: "asc" | "desc";
    /** Sort change handler */
    onSortChange?: (sortBy: string, sortOrder: "asc" | "desc") => void;

    // Reset
    /** Whether to show reset button */
    hasActiveFilters?: boolean;
    /** Reset handler */
    onReset?: () => void;

    // Children (custom filter sections)
    children?: React.ReactNode;
}

// ============================================================================
// Shared filter styles
// ============================================================================

interface FilterSearchInputProps {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    /** For the box itself: another fill where the surface under it has the same one. */
    className?: string;
}

/** The search box of the filter panels, for a page that shows it apart from the filters. */
export function FilterSearchField(props: FilterSearchInputProps) {
    return (
        <div className="relative">
            <Icon path={mdSearch} size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
            <FilterSearchInput {...props} />
        </div>
    );
}

function FilterSearchInput({ value, onChange, placeholder, className }: FilterSearchInputProps) {
    const [localValue, setLocalValue] = useState(value);
    const [prevValue, setPrevValue] = useState(value);
    const isComposingRef = useRef(false);

    if (value !== prevValue) {
        setPrevValue(value);
        setLocalValue(value);
    }

    const handleCompositionStart = useCallback(() => {
        isComposingRef.current = true;
    }, []);

    const handleCompositionEnd = useCallback((e: React.CompositionEvent<HTMLInputElement>) => {
        isComposingRef.current = false;
        const nextValue = e.currentTarget.value;
        setLocalValue(nextValue);
        onChange(nextValue);
    }, [onChange]);

    const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const nextValue = e.target.value;
        setLocalValue(nextValue);
        if (!isComposingRef.current) {
            onChange(nextValue);
        }
    }, [onChange]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
        if (
            isComposingRef.current ||
            isKeyboardEventComposing(e.nativeEvent) ||
            e.nativeEvent.isComposing ||
            e.key === "Process" ||
            (e as unknown as { keyCode?: number }).keyCode === 229
        ) {
            e.stopPropagation();
            return;
        }
        // The results are already there: the on-screen keyboard only covers the rest of the filters.
        if (e.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
            e.currentTarget.blur();
            return;
        }
        if (e.key === "Escape") {
            if (localValue) {
                e.preventDefault();
                e.stopPropagation();
                setLocalValue("");
                onChange("");
            }
        }
    }, [localValue, onChange]);

    return (
        <input
            data-shortcut-search="true"
            type="text"
            aria-label={placeholder}
            placeholder={placeholder}
            value={localValue}
            onChange={handleChange}
            onCompositionStart={handleCompositionStart}
            onCompositionEnd={handleCompositionEnd}
            onKeyDown={handleKeyDown}
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className={withOverrides("h-10 w-full rounded-md3-md bg-surface-container-high pl-10 pr-10 type-body-m text-on-surface placeholder:text-on-surface-variant caret-primary outline-none transition-shadow duration-150 focus:shadow-[inset_0_0_0_2px_var(--md-sys-color-primary)]", className)}
        />
    );
}

/**
 * MD3 filter chip state classes (shared by filter panels across pages).
 * Unselected chips are filled, not outlined: a panel of hairline boxes reads as
 * one flat sheet, while filled chips sit on it like the search field does.
 */
const MD3_CHIP_BASE =
    "state-layer focus-ring relative inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md3-sm border px-3 py-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 type-label-l cursor-pointer transition-colors duration-150 ease-md3-standard";
const MD3_CHIP_SELECTED = `${MD3_CHIP_BASE} border-transparent bg-primary-container text-on-primary-container`;
const MD3_CHIP_UNSELECTED = `${MD3_CHIP_BASE} border-transparent bg-surface-container-high text-on-surface`;

export function getFilterChipStateClasses(
    selected: boolean,
    selectedClassName?: string,
    unselectedClassName?: string
) {
    const selectedState = selectedClassName ?? MD3_CHIP_SELECTED;
    const unselectedState = unselectedClassName ?? MD3_CHIP_UNSELECTED;

    return selected ? selectedState : unselectedState;
}

export function getFilterIconStateClasses(
    selected: boolean,
    selectedClassName?: string,
    unselectedClassName?: string
) {
    const selectedState = selectedClassName ?? cn(MD3_CHIP_SELECTED, "ring-2 ring-primary ring-offset-1 ring-offset-surface-card");
    const unselectedState = unselectedClassName ?? MD3_CHIP_UNSELECTED;

    return selected ? selectedState : unselectedState;
}

/** The switch alone shows the state; a filled row only when on reads as a different kind of item. */
export function getFilterToggleStateClasses(selected: boolean) {
    return selected ? "text-on-surface" : "text-on-surface-variant";
}

export const FilterDrawerContext = React.createContext<boolean>(false);

// ============================================================================
// Component
// ============================================================================

export default function BaseFilters({
    variant,
    compact = false,
    title,
    filteredCount,
    totalCount,
    countUnit = "",
    searchQuery = "",
    onSearchChange,
    searchPlaceholder,
    showSearch = true,
    searchHelp,
    sortOptions,
    sortBy,
    sortOrder,
    onSortChange,
    hasActiveFilters = false,
    onReset,
    children,
}: BaseFiltersProps) {
    const isInsideDrawer = React.useContext(FilterDrawerContext);
    const resolvedVariant = variant ?? (isInsideDrawer ? "plain" : "card");
    const { t } = useI18n();
    const resolvedTitle = title ?? t("common.filter.title");
    const resolvedSearchPlaceholder = searchPlaceholder ?? t("common.filter.search") + "...";
    const pathname = usePathname();
    const STORAGE_KEY = `filters_collapsed:${pathname}`;
    const [mobileCollapsed, setMobileCollapsed] = useState(true);
    const [showSearchHelp, setShowSearchHelp] = useState(false);

    useEffect(() => {
        if (resolvedVariant !== "card") return;
        const frameId = window.requestAnimationFrame(() => {
            try {
                const saved = localStorage.getItem(STORAGE_KEY);
                setMobileCollapsed(saved === null ? true : saved === "true");
            } catch {
                setMobileCollapsed(true);
            }
        });

        return () => window.cancelAnimationFrame(frameId);
    }, [STORAGE_KEY, resolvedVariant]);

    const toggleCollapsed = () => {
        setMobileCollapsed(prev => {
            const next = !prev;
            try { localStorage.setItem(STORAGE_KEY, String(next)); } catch {}
            return next;
        });
    };

    const handleSortClick = (optionId: string) => {
        if (!onSortChange) return;
        const newOrder = sortBy === optionId && sortOrder === "desc" ? "asc" : "desc";
        onSortChange(optionId, newOrder);
    };

    // Shared filter inner content (Search, Sort, Custom sections, Reset)
    // "a / b" only when the visitor's filters made the difference: hidden spoilers do too.
    const countText = filteredCount === totalCount || !hasActiveFilters
        ? `${filteredCount}${countUnit ? ` ${countUnit}` : ""}`
        : `${filteredCount} / ${totalCount}${countUnit ? ` ${countUnit}` : ""}`;

    const isProbe = React.useContext(FilterProbeContext);
    const onResetRef = React.useRef(onReset);
    useEffect(() => { onResetRef.current = onReset; }, [onReset]);
    const stableReset = React.useCallback(() => onResetRef.current?.(), []);
    const canReset = Boolean(onReset);
    useEffect(() => {
        if (!isProbe) return;
        reportFilterSummary({ active: hasActiveFilters, countText: totalCount > 0 ? countText : "", onReset: canReset ? stableReset : undefined });
    }, [isProbe, hasActiveFilters, totalCount, countText, canReset, stableReset]);
    useEffect(() => isProbe ? () => reportFilterSummary(null) : undefined, [isProbe]);
    if (isProbe) return null;

    const isCard = resolvedVariant === "card";
    const searchField = showSearch && onSearchChange ? (
        <div>
            <label className={compact ? "sr-only" : isCard ? "sr-only lg:not-sr-only lg:mb-2 lg:block lg:px-1 lg:type-title-s lg:text-on-surface" : "mb-2 block px-1 type-title-s text-on-surface"}>
                {t("common.filter.search")}
            </label>
            <div className="relative">
                <Icon path={mdSearch} size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
                <FilterSearchInput
                    placeholder={resolvedSearchPlaceholder}
                    value={searchQuery ?? ""}
                    onChange={onSearchChange}
                />
                {searchHelp && (
                    <button
                        type="button"
                        data-shortcut-search="true"
                        onClick={() => setShowSearchHelp(v => !v)}
                        aria-label={t("search.syntax.title")}
                        aria-expanded={showSearchHelp}
                        className={cn(
                            "state-layer focus-ring absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 after:absolute after:-inset-1.5 cursor-pointer items-center justify-center rounded-full type-label-l",
                            showSearchHelp ? "bg-primary text-on-primary" : "text-on-surface-variant",
                        )}
                    >
                        ?
                    </button>
                )}
            </div>
            {showSearchHelp && searchHelp && (
                <div data-search-help="true" className="mt-2">
                    {searchHelp}
                </div>
            )}
        </div>
    ) : null;

    const filterControls = (
        <div className={compact ? "space-y-3 workspace-compact-filters" : "space-y-5"}>
            {/* Filter item count summary if provided; the drawer and the card show it in their header, which stays in view */}
            {totalCount > 0 && !isInsideDrawer && !isCard && (
                <div className="flex min-h-8 items-center justify-between px-0.5 type-label-l text-on-surface-variant">
                    <span>{countText}</span>
                    {hasActiveFilters && onReset && (
                        <button
                            type="button"
                            onClick={onReset}
                            className="state-layer focus-ring -mr-2 h-8 cursor-pointer pointer-coarse:h-10 rounded-full px-3 type-label-l text-primary"
                        >
                            {t("common.filter.reset")}
                        </button>
                    )}
                </div>
            )}

            {!isCard && searchField}

            {/* Sort Options */}
            {sortOptions && sortOptions.length > 0 && onSortChange && (
                <div>
                    <label className="mb-2 block px-1 type-title-s text-on-surface">
                        {t("common.filter.sort")}
                    </label>
                    <div className={`grid gap-2 ${sortOptions.length <= 2 ? "grid-cols-2" : sortOptions.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                        {sortOptions.map((opt) => {
                            const active = sortBy === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => handleSortClick(opt.id)}
                                    className={withOverrides(getFilterChipStateClasses(active), "gap-0")}
                                >
                                    {/* The arrow grows in rather than popping, so the centred label glides aside. */}
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "grid transition-[grid-template-columns,opacity] duration-[250ms] ease-md3-emphasized-decelerate motion-reduce:transition-none",
                                            active ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0",
                                        )}
                                    >
                                        <span className="overflow-hidden">
                                            <Icon
                                                path={mdArrowDownward}
                                                size={18}
                                                className={cn("mr-1 transition-transform duration-[350ms] ease-md3-spatial motion-reduce:transition-none", sortOrder === "asc" && "rotate-180")}
                                            />
                                        </span>
                                    </span>
                                    <span className="truncate">{opt.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Custom Filter Sections */}
            {children}

            {/* Reset Button */}
            {!compact && hasActiveFilters && onReset && (
                <button
                    type="button"
                    onClick={onReset}
                    className="state-layer focus-ring flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-outline-variant type-label-l text-on-surface-variant"
                >
                    <Icon path={mdRestartAlt} size={18} />
                    {t("common.filter.reset")}
                </button>
            )}
        </div>
    );

    // 1. Plain flat variant (Used seamlessly inside FilterDrawer without nested card container)
    if (resolvedVariant === "plain") {
        return (
            <div data-shortcut-filters="true" className="w-full">
                {filterControls}
            </div>
        );
    }

    // 2. Standalone Card variant (For in-page static layouts like Information page)
    return (
        <div data-shortcut-filters="true" className="overflow-hidden rounded-md3-xl bg-surface-card border border-outline-variant/70 text-on-surface">
            {/* Header — clickable on mobile to toggle collapse */}
            <div
                className="flex cursor-pointer select-none items-center justify-between gap-2 px-5 py-4 lg:cursor-default"
                onClick={toggleCollapsed}
            >
                <h2 className="flex items-center gap-2 type-title-m text-on-surface">
                    <Icon path={mdFilterList} size={24} className="text-primary" />
                    {resolvedTitle}
                    {hasActiveFilters && mobileCollapsed && (
                        <span className="h-2 w-2 rounded-full bg-primary lg:hidden" />
                    )}
                </h2>
                <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2">
                    {hasActiveFilters && onReset && (
                        <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onReset(); }}
                            className="state-layer focus-ring -my-1 h-8 cursor-pointer pointer-coarse:h-10 rounded-full px-2 type-label-l text-primary"
                        >
                            {t("common.filter.reset")}
                        </button>
                    )}
                    <span className="type-label-m text-on-surface-variant" role="status">{countText}</span>
                    <Icon
                        path={mdKeyboardArrowDown}
                        size={24}
                        className={cn("text-on-surface-variant transition-transform duration-300 ease-md3-spatial lg:hidden", !mobileCollapsed && "rotate-180")}
                    />
                </div>
            </div>

            {/* Searching must not take a tap first, and its results must stay in view */}
            {searchField && <div className="px-5 pb-4 lg:pb-5">{searchField}</div>}

            {/* Collapsible section */}
            <div data-filter-collapsible="true" className={`${mobileCollapsed ? "hidden" : "block"} lg:!block`}>
                <div className="px-5 pb-5">
                    {filterControls}
                </div>
            </div>

            {/* "Tap to expand" hint bar — mobile only, shown when collapsed */}
            {mobileCollapsed && (
                <button
                    type="button"
                    data-filter-collapse-pad="true"
                    className="state-layer flex w-full cursor-pointer select-none items-center justify-center gap-1 border-t border-outline-variant py-2.5 type-label-l text-on-surface-variant lg:hidden"
                    onClick={toggleCollapsed}
                >
                    <Icon path={mdKeyboardArrowDown} size={18} />
                    {t("common.filter.expand")}
                </button>
            )}
        </div>
    );
    }

    // ============================================================================
    // Helper Components for custom filter sections
    // ============================================================================

    interface FilterSectionProps {
    label: string;
    children: React.ReactNode;
    }

    export function FilterSection({ label, children }: FilterSectionProps) {
    return (
        <div>
            <label className="mb-2 block px-1 type-title-s text-on-surface">
                {label}
            </label>
            {children}
        </div>
    );
    }

    interface FilterButtonProps {
    selected: boolean;
    onClick: () => void;
    children: React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
    }

    export function FilterButton({ selected, onClick, children, className = "", style }: FilterButtonProps) {
    return (
        <button
            type="button"
            aria-pressed={selected}
            onClick={onClick}
            className={cn(getFilterChipStateClasses(selected), className)}
            style={style}
        >
            {children}
        </button>
    );
    }

    interface FilterToggleProps {
    selected: boolean;
    onClick: () => void;
    label: string;
    }

    /**
     * Compact list row with a trailing switch, sized for filter panels. The row
     * reaches 8px past its column on each side, so the label lines up with the
     * section labels while the hover layer keeps some room around it.
     */
    export function FilterToggle({ selected, onClick, label }: FilterToggleProps) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={selected}
            onClick={onClick}
            className={cn(
                "state-layer focus-ring -mx-2 flex min-h-10 w-[calc(100%+1rem)] cursor-pointer items-center justify-between gap-3 rounded-md3-sm px-3 py-1 text-left transition-colors duration-150",
                getFilterToggleStateClasses(selected),
            )}
        >
            <span className="type-body-m">{label}</span>
            <span
                aria-hidden
                className={cn(
                    "relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border-2 transition-colors duration-200",
                    selected ? "border-primary bg-primary" : "border-outline bg-surface-container-highest",
                )}
            >
                <span
                    className={cn(
                        "absolute rounded-full transition-all duration-300 ease-md3-spatial",
                        selected ? "left-[18px] size-4 bg-on-primary" : "left-1 size-3 bg-outline",
                    )}
                />
            </span>
        </button>
    );
    }
