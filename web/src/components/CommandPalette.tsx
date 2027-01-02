"use client";
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, useDeferredValue } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { searchableNavItems, SEARCH_GROUP_LABEL_KEYS, SEARCH_GROUP_ROUTES, SEARCH_STATIC_GROUP_LABEL_KEYS, NAV_ITEM_LABEL_KEYS } from "@/lib/navigation";
import { CHARACTER_NAMES, CHAR_NAMES, getCardUnitField } from "@/types/types";
import { getCharacterName } from "@/lib/i18n/characters";
import type { SearchContext, SearchHit, SearchIndexItem } from "@/lib/search-palette";
import { getPrimaryShortcutLabel, isKeyboardEventComposing } from "@/lib/shortcuts";
import { fetchMusicAliases } from "@/lib/musicAliases";
import { SEARCH_INDEX_URL } from "@/lib/lyrics-aliases.mjs";
import { SWEETSEA_SITE } from "@/lib/musicExtra";
import { useI18n } from "@/contexts/I18nContext";
import { md3EffectsDefault, md3SpatialDefault, reducedMotionFade } from "@/lib/motion";
import { CircularProgress, Icon, IconButton, Switch, cn, withOverrides } from "@/components/md3";
import { useOverlay } from "@/components/md3/useOverlay";
import { mdArrowBack, mdArrowForward, mdClose, mdSearch } from "@/components/md3/icons";

type SearchEngine = typeof import("@/lib/search-palette");

/** One row of the result list: a page, a character, an item, or "see all" of a group. */
interface ResultRow {
    key: string;
    href: string;
    title: string;
    subtitle?: string;
    tag?: string;
    isMore?: boolean;
}

interface ResultGroup {
    key: string;
    title: string;
    isMusic?: boolean;
    rows: ResultRow[];
}

// Lists that read ?search=, so that "see all" can hand the query over.
const SEARCHABLE_LIST_GROUPS = new Set(["cards", "music", "events", "gacha"]);

interface CommandPaletteProps {
    isOpen: boolean;
    onClose: () => void;
    onNavigate: (href: string) => void;
}

function escapeRegExp(string: string) {
    return string.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

// Max dynamic results per group
const MAX_DYNAMIC_PER_GROUP = 8;
const WILDCARD_STORAGE_KEY = "moesekai_search_wildcard_enabled";

export default function CommandPalette({ isOpen, onClose, onNavigate }: CommandPaletteProps) {
    const [mounted, setMounted] = useState(false);
    const [query, setQuery] = useState("");
    const deferredQuery = useDeferredValue(query);
    const [activeIndex, setActiveIndex] = useState(0);
    const [useWildcard, setUseWildcard] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const isComposingRef = useRef(false);
    const compositionEndedAtRef = useRef(0);

    const handleCompositionStart = useCallback(() => {
        isComposingRef.current = true;
    }, []);

    const handleCompositionEnd = useCallback((e: React.CompositionEvent<HTMLInputElement>) => {
        isComposingRef.current = false;
        compositionEndedAtRef.current = Date.now();
        setQuery(e.currentTarget.value);
    }, []);

    // Dynamic search index state (loaded once per session)
    const [searchIndex, setSearchIndex] = useState<SearchIndexItem[] | null>(null);
    const [musicAliasesMap, setMusicAliasesMap] = useState<Map<number, string[]> | null>(null);
    const [isLoadingIndex, setIsLoadingIndex] = useState(false);
    const indexLoadedRef = useRef(false);
    const [engine, setEngine] = useState<SearchEngine | null>(null);
    const wildcardShortcut = getPrimaryShortcutLabel("toggle-search-wildcard");
    const { locale, t } = useI18n();
    const prefersReducedMotion = useReducedMotion();

    useEffect(() => {
        try {
            const savedWildcard = localStorage.getItem(WILDCARD_STORAGE_KEY);
            if (savedWildcard === "true") {
                setUseWildcard(true);
            }
        } catch {}
        setMounted(true);
    }, []);

    useEffect(() => {
        if (!mounted) return;
        try {
            localStorage.setItem(WILDCARD_STORAGE_KEY, String(useWildcard));
        } catch {}
    }, [useWildcard, mounted]);

    // Load search index on first open
    useEffect(() => {
        if (isOpen && !indexLoadedRef.current && !isLoadingIndex) {
            indexLoadedRef.current = true;
            setIsLoadingIndex(true);
            import("@/lib/search-palette").then(setEngine).catch((err) => console.warn("Failed to load search:", err));

            // Aliases are optional and must not delay the primary multilingual index.
            fetch(SEARCH_INDEX_URL)
                .then((res) => res.json() as Promise<SearchIndexItem[]>)
                .then((indexData) => {
                    setSearchIndex(indexData);
                })
                .catch((err) => {
                    console.warn("Failed to load search index:", err);
                })
                .finally(() => {
                    setIsLoadingIndex(false);
                });

            fetchMusicAliases()
                .then(setMusicAliasesMap)
                .catch(() => setMusicAliasesMap(new Map()));
        }
    }, [isOpen, isLoadingIndex]);

    // Filter items based on query
    const searchRegex = useMemo(() => {
        if (!useWildcard) return null;
        const q = deferredQuery.trim();
        if (!q) return null;
        try {
            // Convert * and ? to regex equivalents, escape other regex specials
            const parts = q.split(/([*?])/);
            const regexPattern = parts.map(part => {
                if (part === '*') return '.*';
                if (part === '?') return '.';
                return escapeRegExp(part);
            }).join('');
            return new RegExp(regexPattern, 'i');
        } catch (_e) {
            return null;
        }
    }, [deferredQuery, useWildcard]);

    const filtered = useMemo(() => {
        const qStr = deferredQuery.trim();
        if (!qStr) return searchableNavItems;
        const q = qStr.toLowerCase();

        return searchableNavItems.filter((item) => {
            if (searchRegex) {
                const label = t(NAV_ITEM_LABEL_KEYS[item.href] ?? item.href);
                const groupLabel = t(SEARCH_STATIC_GROUP_LABEL_KEYS[item.group] ?? item.group);
                return searchRegex.test(label) ||
                    searchRegex.test(item.href) ||
                    searchRegex.test(groupLabel) ||
                    item.keywords.some((kw) => searchRegex.test(kw));
            }
            const texts = [t(NAV_ITEM_LABEL_KEYS[item.href] ?? item.href), item.href, t(SEARCH_STATIC_GROUP_LABEL_KEYS[item.group] ?? item.group), ...item.keywords];
            return engine ? engine.matchesSearch(qStr, texts) : texts.some((text) => text.toLowerCase().includes(q));
        });
    }, [deferredQuery, engine, searchRegex, t]);

    const searchContext = useMemo<SearchContext | null>(() => engine && ({
        musicAliases: musicAliasesMap,
        characterNames: engine.buildCharacterSearchNames((id) => [
            getCharacterName(t, id, "full"), getCharacterName(t, id, "short"), CHARACTER_NAMES[id], CHAR_NAMES[id],
        ].filter(Boolean)),
        unitOfCharacter: (characterId) => getCardUnitField({ characterId, supportUnit: "none" }),
    }), [engine, musicAliasesMap, t]);

    // Every result, best match first within its group and between groups.
    const resultGroups = useMemo<ResultGroup[]>(() => {
        const groups: ResultGroup[] = [];
        for (const item of filtered) {
            const key = `nav-${item.group}`;
            let group = groups.find((candidate) => candidate.key === key);
            if (!group) {
                group = { key, title: t(SEARCH_STATIC_GROUP_LABEL_KEYS[item.group] ?? item.group), rows: [] };
                groups.push(group);
            }
            group.rows.push({ key: item.href, href: item.href, title: t(NAV_ITEM_LABEL_KEYS[item.href] ?? item.href), tag: item.href });
        }

        const text = deferredQuery.trim();
        if (!text || !engine || !searchContext) return groups;

        // A wildcard only tells what it matches, not how well.
        const wildcardCharacters = searchRegex && [...searchContext.characterNames]
            .filter(([id, names]) => names.some((name) => searchRegex.test(name)) || searchRegex.test(CHARACTER_NAMES[id] ?? ""))
            .map(([id]) => id);
        const characters = wildcardCharacters ?? engine.searchCharacters(text, searchContext);
        if (characters.length > 0 && characters.length <= MAX_DYNAMIC_PER_GROUP) {
            groups.push({
                key: "characters",
                title: t(NAV_ITEM_LABEL_KEYS["/character"] ?? "/character"),
                rows: characters.map((id) => ({ key: `character-${id}`, href: `/character/${id}`, title: getCharacterName(t, id, "full"), tag: `#${id}` })),
            });
        }

        const found: { group: string; hits: SearchHit[] }[] = [];
        if (wildcardCharacters) {
            for (const item of searchIndex ?? []) {
                const matchedText = item.g === "music" ? musicAliasesMap?.get(item.id)?.find((alias) => searchRegex.test(alias)) : undefined;
                const named = [String(item.id), item.n, item.cn, item.en].some((name) => name && searchRegex.test(name));
                if (!named && !matchedText && !(item.c && wildcardCharacters.includes(item.c))) continue;
                const hit = { ...item, score: 2, matchedText: named ? undefined : matchedText };
                const group = found.find((candidate) => candidate.group === item.g);
                if (group) group.hits.push(hit);
                else found.push({ group: item.g, hits: [hit] });
            }
            for (const { hits } of found) hits.sort((x, y) => y.id - x.id);
        } else {
            found.push(...engine.searchIndex(text, searchIndex ?? [], searchContext));
        }

        for (const { group, hits: items } of found) {
            const route = SEARCH_GROUP_ROUTES[group] || `/${group}`;
            const title = t(SEARCH_GROUP_LABEL_KEYS[group] || group);
            const rows: ResultRow[] = items.slice(0, MAX_DYNAMIC_PER_GROUP).map((item) => {
                const localized = (locale === "zh-CN" ? item.cn : locale === "en-US" ? item.en : "") || "";
                const translated = localized !== item.n ? localized : "";
                // The song list leads with the original title, the other lists with the translated one.
                const leadsWithTranslation = item.g !== "music" && Boolean(translated);
                const matched = item.matchedText && item.matchedText !== translated ? `(${item.matchedText})` : "";
                return {
                    key: `${item.g}-${item.id}`,
                    href: `${route}/${item.id}`,
                    title: leadsWithTranslation ? translated : item.n,
                    subtitle: [
                        [leadsWithTranslation ? item.n : translated, matched].filter(Boolean).join(" "),
                        item.c ? getCharacterName(t, item.c, "full") : "",
                    ].filter(Boolean).join(" · "),
                    tag: `#${item.id}`,
                };
            });
            if (items.length > MAX_DYNAMIC_PER_GROUP && !searchRegex && SEARCHABLE_LIST_GROUPS.has(group)) {
                rows.push({
                    key: `${group}-all`,
                    href: `${route}?search=${encodeURIComponent(text)}`,
                    title: t("search.commandPalette.viewAll", { group: title, count: items.length }),
                    isMore: true,
                });
            }
            groups.push({ key: `dyn-${group}`, title, isMusic: group === "music", rows });
        }
        return groups;
    }, [deferredQuery, engine, filtered, locale, musicAliasesMap, searchContext, searchIndex, searchRegex, t]);

    // Flat list for keyboard navigation
    const flatRows = useMemo(() => resultGroups.flatMap((group) => group.rows), [resultGroups]);
    const totalItems = flatRows.length;

    // Focus trap, Escape from anywhere, scroll lock and focus return, as in every other dialog.
    // AppShell owns the palette's history entry.
    const { overlayRef, onFocusCapture } = useOverlay(isOpen, onClose, { syncHistory: false, autoFocus: false });

    // Reset state when opening/closing
    useEffect(() => {
        if (isOpen) {
            setQuery("");
            setActiveIndex(0);
        }
    }, [isOpen]);

    // In the same task as the tap: iOS only brings up the keyboard for a focus it can tie to it.
    useLayoutEffect(() => {
        if (isOpen) inputRef.current?.focus({ preventScroll: true });
    }, [isOpen]);

    // Full screen on phones: end above the on-screen keyboard, so every result can be scrolled to.
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!isOpen || !viewport) return;
        const fit = () => {
            overlayRef.current?.style.setProperty("--palette-h", `${Math.round(viewport.height)}px`);
            overlayRef.current?.style.setProperty("--palette-top", `${Math.round(viewport.offsetTop)}px`);
        };
        fit();
        viewport.addEventListener("resize", fit);
        viewport.addEventListener("scroll", fit);
        return () => {
            viewport.removeEventListener("resize", fit);
            viewport.removeEventListener("scroll", fit);
        };
    }, [isOpen, overlayRef]);

    // Reset active index when filtered results change
    useEffect(() => {
        setActiveIndex(0);
    }, [flatRows]);

    const navigate = useCallback(
        (href: string) => {
            onNavigate(href);
        },
        [onNavigate]
    );

    // Scroll active item into view
    useEffect(() => {
        if (!listRef.current) return;
        const activeEl = listRef.current.querySelector("[data-active='true']");
        if (activeEl) {
            activeEl.scrollIntoView({ block: "nearest" });
        }
    }, [activeIndex]);

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            if (
                isComposingRef.current ||
                isKeyboardEventComposing(e.nativeEvent) ||
                e.nativeEvent.isComposing ||
                e.key === "Process" ||
                (e as unknown as { keyCode?: number }).keyCode === 229
            ) {
                return;
            }

            // On macOS / WebKit / Blink, confirming an IME composition with Enter
            // dispatches a keydown for Enter immediately after compositionend.
            if (e.key === "Enter" && Date.now() - compositionEndedAtRef.current < 100) {
                return;
            }

            switch (e.key) {
                case "ArrowDown":
                    if (totalItems === 0) return;
                    e.preventDefault();
                    setActiveIndex((prev) => (prev + 1) % totalItems);
                    break;
                case "ArrowUp":
                    if (totalItems === 0) return;
                    e.preventDefault();
                    setActiveIndex((prev) => (prev - 1 + totalItems) % totalItems);
                    break;
                case "Enter":
                    if (totalItems === 0) return;
                    e.preventDefault();
                    if (flatRows[activeIndex]) navigate(flatRows[activeIndex].href);
                    break;
                default:
                    // The shortcut that opened the palette closes it too.
                    if (e.code === "KeyK" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
                        e.preventDefault();
                        onClose();
                    }
                    // By key position: Option+Q types œ on a Mac.
                    if (e.code === "KeyQ" && e.altKey && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                        setUseWildcard((prev) => !prev);
                    }
            }
        },
        [flatRows, activeIndex, navigate, onClose, totalItems]
    );

    // Flat index counter for rendering
    let flatIndex = -1;

    if (!mounted) return null;

    const kbdClass = "inline-flex items-center rounded-md3-xs border border-outline-variant px-1.5 type-label-s text-on-surface-variant";
    const groupHeaderClass = "flex items-center gap-2 px-4 pb-1 pt-3 type-title-s text-primary";
    const rowClass = (isActive: boolean) =>
        cn(
            "state-layer flex w-full min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-left",
            isActive ? "bg-secondary-container text-on-secondary-container" : "text-on-surface",
        );

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <div className="fixed inset-0 z-[200] isolate flex items-start justify-center sm:px-4 sm:pt-[min(15vh,6rem)]">
                    {/* Scrim */}
                    <motion.div
                        className="absolute inset-0 touch-none bg-scrim/32"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={prefersReducedMotion ? reducedMotionFade : md3EffectsDefault}
                        onClick={onClose}
                    />

                    {/* Search view — full screen on compact, docked dialog on wider windows */}
                    <motion.div
                        ref={overlayRef}
                        onFocusCapture={onFocusCapture}
                        tabIndex={-1}
                        role="dialog"
                        aria-modal="true"
                        aria-label={t("search.commandPalette.placeholder")}
                        className="relative top-[var(--palette-top,0px)] flex h-[var(--palette-h,100%)] w-full flex-col overflow-hidden sm:top-0 bg-surface-container-high outline-none text-on-surface shadow-elev-3 sm:h-auto sm:max-h-[70vh] sm:max-w-xl sm:rounded-md3-xl"
                        style={{ transformOrigin: "top center" }}
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scaleY: 0.9, y: -12 }}
                        animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scaleY: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scaleY: 0.95, y: -8 }}
                        transition={prefersReducedMotion ? reducedMotionFade : md3SpatialDefault}
                        onKeyDown={handleKeyDown}
                    >
                        {/* Search bar */}
                        <div className="shrink-0 p-2 sm:p-3">
                            <div className="flex h-12 items-center gap-1 rounded-md3-md bg-surface-container-highest pl-1 pr-1 sm:bg-surface-container">
                                <IconButton
                                    icon={mdArrowBack}
                                    label={t("common.action.close")}
                                    onClick={onClose}
                                    className="sm:hidden"
                                />
                                <Icon path={mdSearch} size={20} className="ml-3 hidden shrink-0 text-on-surface-variant sm:block" />
                                <input
                                    ref={inputRef}
                                    type="text"
                                    role="combobox"
                                    aria-expanded={totalItems > 0}
                                    aria-controls="command-palette-results"
                                    aria-activedescendant={totalItems > 0 ? `command-palette-row-${activeIndex}` : undefined}
                                    aria-autocomplete="list"
                                    enterKeyHint="go"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    onCompositionStart={handleCompositionStart}
                                    onCompositionEnd={handleCompositionEnd}
                                    placeholder={t("search.commandPalette.placeholder")}
                                    aria-label={t("search.commandPalette.placeholder")}
                                    className="min-w-0 flex-1 bg-transparent px-2 type-body-l text-on-surface outline-none placeholder:text-on-surface-variant"
                                />
                                {query && (
                                    <IconButton
                                        icon={mdClose}
                                        label={t("common.md3.clear")}
                                        onClick={() => {
                                            setQuery("");
                                            inputRef.current?.focus();
                                        }}
                                    />
                                )}
                                <kbd className={withOverrides(kbdClass, "hidden sm:inline-flex")}>{t("common.shortcut.escape")}</kbd>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2 px-3">
                                <span className="flex items-center gap-1.5 type-label-l text-on-surface-variant">
                                    {t("search.commandPalette.wildcard")}
                                    <kbd className={withOverrides(kbdClass, "hidden font-mono sm:inline-flex")}>{wildcardShortcut}</kbd>
                                </span>
                                <Switch
                                    checked={useWildcard}
                                    onCheckedChange={setUseWildcard}
                                    aria-label={t("search.commandPalette.wildcard")}
                                />
                            </div>
                        </div>

                        <div className="h-px shrink-0 bg-outline-variant" role="separator" />

                        {/* Results */}
                        <div ref={listRef} id="command-palette-results" role="listbox" aria-label={t("search.commandPalette.placeholder")} className="flex-1 overflow-y-auto overscroll-contain py-2">
                            {totalItems === 0 && !isLoadingIndex ? (
                                <div className="px-4 py-10 text-center type-body-m text-on-surface-variant">
                                    {t("search.commandPalette.noResults")}
                                </div>
                            ) : (
                                <>
                                    {resultGroups.map((group) => (
                                        <div key={group.key} role="group" aria-label={group.title}>
                                            <div className={groupHeaderClass}>
                                                {group.title}
                                                {group.isMusic && (
                                                    <span className="type-label-s text-on-surface-variant">
                                                        ({t("search.commandPalette.musicAliasHint")} · <a href="https://github.com/Team-Haruki" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-primary hover:underline">haruki</a> / <a href={SWEETSEA_SITE} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-primary hover:underline">SweetSea</a>)
                                                    </span>
                                                )}
                                            </div>
                                            {group.rows.map((row) => {
                                                flatIndex++;
                                                const isActive = flatIndex === activeIndex;
                                                const idx = flatIndex;
                                                const quiet = isActive ? "text-on-secondary-container/70" : "text-on-surface-variant";
                                                return (
                                                    <button
                                                        key={row.key}
                                                        id={`command-palette-row-${idx}`}
                                                        type="button"
                                                        role="option"
                                                        tabIndex={-1}
                                                        aria-selected={isActive}
                                                        data-active={isActive}
                                                        onClick={() => navigate(row.href)}
                                                        onMouseEnter={() => setActiveIndex(idx)}
                                                        className={rowClass(isActive)}
                                                    >
                                                        <span className="flex min-w-0 flex-col items-start">
                                                            <span className={cn("max-w-full truncate", row.isMore ? "type-label-l text-primary" : "type-body-l")}>{row.title}</span>
                                                            {row.subtitle && <span className={cn("max-w-full truncate type-body-m", quiet)}>{row.subtitle}</span>}
                                                        </span>
                                                        {row.isMore
                                                            ? <Icon path={mdArrowForward} size={18} className="shrink-0 text-primary" />
                                                            : <span className={cn("shrink-0 type-label-m", row.tag?.startsWith("#") && "font-mono", quiet)}>{row.tag}</span>}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ))}

                                    {/* Loading indicator for first load */}
                                    {isLoadingIndex && query && (
                                        <div className="flex items-center justify-center gap-2 px-4 py-3 type-body-s text-on-surface-variant">
                                            <CircularProgress size={16} strokeWidth={2} />
                                            {t("search.commandPalette.loadingIndex")}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Footer hints */}
                        <div className="hidden shrink-0 items-center gap-4 border-t border-outline-variant px-4 py-2 type-label-s text-on-surface-variant sm:flex">
                            <span className="flex items-center gap-1">
                                <kbd className={kbdClass}>↑</kbd>
                                <kbd className={kbdClass}>↓</kbd>
                                {t("search.commandPalette.footer.navigate")}
                            </span>
                            <span className="flex items-center gap-1">
                                <kbd className={kbdClass}>Enter</kbd>
                                {t("search.commandPalette.footer.open")}
                            </span>
                            <span className="flex items-center gap-1">
                                <kbd className={kbdClass}>Esc</kbd>
                                {t("search.commandPalette.footer.close")}
                            </span>
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>,
        document.body
    );
}
