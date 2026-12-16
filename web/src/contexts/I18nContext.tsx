"use client";

import React, { createContext, startTransition, use, useCallback, useContext, useEffect, useMemo, useState, useRef } from "react";
import dynamic from "next/dynamic";
import {
    DEFAULT_UI_LOCALE,
    UI_LOCALE_STORAGE_KEY,
    applyUiLocaleToDocument,
    detectBrowserUiLocale,
    isUiLocale,
    normalizeUiLocale,
    type UiLocale,
} from "@/lib/i18n/locales";
import { getLoadedCatalog, loadCatalog } from "@/lib/i18n/catalog";
import { getMessageByPath, interpolateMessage, type MessageInterpolationValues } from "@/lib/i18n/format";
import type { MessageTree } from "@/lib/i18n/messages/types";
import { routeLocaleToUiLocale, uiLocaleToRouteLocale, type RouteLocale } from "@/lib/locale-routing";
import { getRouteLocaleFromPathname, localizePath } from "@/lib/localized-path";

interface I18nContextType {
    locale: UiLocale;
    routeLocale: RouteLocale;
    setLocale: React.Dispatch<React.SetStateAction<UiLocale>>;
    /** A live feature can opt into router navigation instead of destroying its realm. */
    registerLocaleNavigation: (navigate: (url: string) => void) => () => void;
    t: (key: string, values?: MessageInterpolationValues) => string;
    formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
    formatDate: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
    messages: MessageTree;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

// One of these is rendered for the request's locale so the server emits a
// preload for that catalog's chunk only (the layout must not import catalogs).
const CATALOG_PRELOADS: Record<UiLocale, React.ComponentType> = {
    "zh-CN": dynamic(() => import("./i18n-preload/zh-CN")),
    "zh-TW": dynamic(() => import("./i18n-preload/zh-TW")),
    "en-US": dynamic(() => import("./i18n-preload/en-US")),
    "ja-JP": dynamic(() => import("./i18n-preload/ja-JP")),
    "ko-KR": dynamic(() => import("./i18n-preload/ko-KR")),
};

// Start downloading the page's catalog as soon as this module runs, before
// hydration reaches the provider. The server sets data-ui-locale.
if (typeof document !== "undefined") {
    const documentLocale = document.documentElement.dataset.uiLocale;
    if (isUiLocale(documentLocale)) loadCatalog(documentLocale).catch(() => {});
}

interface I18nProviderProps {
    children: React.ReactNode;
    initialLocale?: UiLocale;
    routeLocale?: RouteLocale;
}

function readStoredLocale(initialLocale: UiLocale): UiLocale {
    if (typeof window === "undefined") return initialLocale;

    try {
        const stored = localStorage.getItem(UI_LOCALE_STORAGE_KEY);
        if (stored) return normalizeUiLocale(stored);
    } catch {
        // Ignore storage errors and fall back to browser / initial locale.
    }

    return detectBrowserUiLocale(initialLocale);
}

function persistLocale(locale: UiLocale) {
    if (typeof window === "undefined") return;

    try {
        localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
    } catch {
        // Ignore storage failures.
    }

    try {
        document.cookie = `${UI_LOCALE_STORAGE_KEY}=${locale}; path=/; max-age=31536000; samesite=lax`;
    } catch {
        // Ignore cookie failures.
    }
}

export function I18nProvider({ children, initialLocale = DEFAULT_UI_LOCALE, routeLocale }: I18nProviderProps) {
    const explicitLocale = routeLocale ? routeLocaleToUiLocale(routeLocale) : undefined;
    const [locale, setLocaleState] = useState<UiLocale>(explicitLocale ?? initialLocale);
    const [preloadLocale] = useState<UiLocale>(explicitLocale ?? initialLocale);
    const [hydrated, setHydrated] = useState(false);
    // Suspends only until the catalog's chunk arrives; locale changes below load
    // the catalog first or run in a transition, so no fallback ever shows.
    const messages = getLoadedCatalog(locale) ?? use(loadCatalog(locale));
    const [fallbackMessages, setFallbackMessages] = useState<MessageTree | undefined>(
        () => getLoadedCatalog(DEFAULT_UI_LOCALE),
    );
    const fallbackRequested = useRef(false);
    const localeNavigation = useRef<((url: string) => void) | null>(null);
    const registerLocaleNavigation = useCallback((navigate: (url: string) => void) => {
        localeNavigation.current = navigate;
        return () => { if (localeNavigation.current === navigate) localeNavigation.current = null; };
    }, []);
    const resolvedRouteLocale = useMemo(
        () => uiLocaleToRouteLocale(locale),
        [locale],
    );

    useEffect(() => {
        const resolved = explicitLocale ?? readStoredLocale(initialLocale);
        persistLocale(resolved);
        applyUiLocaleToDocument(resolved);
        let cancelled = false;
        let frame = 0;
        const commit = (next: UiLocale | null) => {
            frame = requestAnimationFrame(() => {
                if (next) setLocaleState(next);
                setHydrated(true);
            });
        };
        if (getLoadedCatalog(resolved)) {
            commit(resolved);
        } else {
            // Switch only once the stored locale's catalog is here; if it cannot
            // load, stay on the rendered locale.
            loadCatalog(resolved).then(
                () => { if (!cancelled) commit(resolved); },
                () => { if (!cancelled) commit(null); },
            );
        }
        return () => {
            cancelled = true;
            cancelAnimationFrame(frame);
        };
    }, [explicitLocale, initialLocale]);

    useEffect(() => {
        if (!hydrated) return;
        persistLocale(locale);
        applyUiLocaleToDocument(locale);
    }, [hydrated, locale]);

    useEffect(() => {
        if (!hydrated || explicitLocale || typeof window === "undefined") return;

        const handleStorage = (event: StorageEvent) => {
            if (event.key !== UI_LOCALE_STORAGE_KEY) return;
            const nextLocale = normalizeUiLocale(event.newValue ?? initialLocale);
            loadCatalog(nextLocale).then(() => setLocaleState(nextLocale), () => {});
        };

        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, [explicitLocale, hydrated, initialLocale]);

    const setLocale = useCallback<React.Dispatch<React.SetStateAction<UiLocale>>>((nextLocale) => {
        const resolvedLocale = typeof nextLocale === "function" ? nextLocale(locale) : nextLocale;
        // A transition keeps the current text on screen while the new catalog loads.
        loadCatalog(resolvedLocale).catch(() => {});
        startTransition(() => setLocaleState(resolvedLocale));
        persistLocale(resolvedLocale);

        if (typeof window !== "undefined" && getRouteLocaleFromPathname(window.location.pathname)) {
            const nextRouteLocale = uiLocaleToRouteLocale(resolvedLocale);
            const nextUrl = localizePath(
                `${window.location.pathname}${window.location.search}${window.location.hash}`,
                nextRouteLocale,
            );
            if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
                if (localeNavigation.current) localeNavigation.current(nextUrl);
                else window.location.assign(nextUrl);
            }
        }
    }, [locale]);

    const requestFallback = useCallback(() => {
        if (fallbackRequested.current) return;
        fallbackRequested.current = true;
        loadCatalog(DEFAULT_UI_LOCALE).then(setFallbackMessages, () => {
            fallbackRequested.current = false;
        });
    }, []);

    const t = useCallback((key: string, values?: MessageInterpolationValues) => {
        let current = getMessageByPath(messages, key);
        if (!current && locale !== DEFAULT_UI_LOCALE) {
            // Key parity is checked by scripts/check-i18n-keys.mjs; the zh-CN
            // fallback is only downloaded if a key is actually missing.
            if (fallbackMessages) current = getMessageByPath(fallbackMessages, key);
            else requestFallback();
        }
        if (!current) return key;
        return interpolateMessage(current, values);
    }, [fallbackMessages, locale, messages, requestFallback]);

    const formatNumber = useCallback((value: number, options?: Intl.NumberFormatOptions) => {
        return new Intl.NumberFormat(locale, options).format(value);
    }, [locale]);

    const formatDate = useCallback((value: Date | number | string, options?: Intl.DateTimeFormatOptions) => {
        const date = value instanceof Date ? value : new Date(value);
        return new Intl.DateTimeFormat(locale, options).format(date);
    }, [locale]);

    const CatalogPreload = CATALOG_PRELOADS[preloadLocale];

    return (
        <I18nContext.Provider value={{
            locale,
            routeLocale: resolvedRouteLocale,
            setLocale,
            registerLocaleNavigation,
            t,
            formatNumber,
            formatDate,
            messages,
        }}>
            <CatalogPreload />
            {children}
        </I18nContext.Provider>
    );
}

export function useI18n() {
    const context = useContext(I18nContext);
    if (context === undefined) {
        throw new Error("useI18n must be used within an I18nProvider");
    }
    return context;
}
