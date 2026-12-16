import type { UiLocale } from "./locales";
import type { MessageTree } from "./messages/types";

/**
 * Per-locale message catalogs, loaded on demand so a page only downloads the
 * catalog it renders. Client code must use this module, never
 * `./messages/index.ts` (which statically imports all five catalogs; it stays
 * for server code and the lint scripts).
 */

type CatalogPromise = Promise<MessageTree> & { status?: "fulfilled"; value?: MessageTree };

const loaders: Record<UiLocale, () => Promise<MessageTree>> = {
    "zh-CN": () => import("./messages/zh-CN").then((m) => m.zhCNMessages),
    "zh-TW": () => import("./messages/zh-TW").then((m) => m.zhTWMessages),
    "en-US": () => import("./messages/en-US").then((m) => m.enUSMessages),
    "ja-JP": () => import("./messages/ja-JP").then((m) => m.jaJPMessages),
    "ko-KR": () => import("./messages/ko-KR").then((m) => m.koKRMessages),
};

const loaded: Partial<Record<UiLocale, MessageTree>> = {};
const pending: Partial<Record<UiLocale, CatalogPromise>> = {};

function settled(tree: MessageTree): CatalogPromise {
    // Marked fulfilled so React's use() reads it without suspending.
    const promise = Promise.resolve(tree) as CatalogPromise;
    promise.status = "fulfilled";
    promise.value = tree;
    return promise;
}

/** The catalog if it has already loaded, without starting a download. */
export function getLoadedCatalog(locale: UiLocale): MessageTree | undefined {
    return loaded[locale];
}

/** Record a catalog that was imported statically (see contexts/i18n-preload). */
export function registerCatalog(locale: UiLocale, tree: MessageTree): void {
    loaded[locale] = tree;
    pending[locale] = settled(tree);
}

/** Load a catalog once; the same promise is returned until it settles. */
export function loadCatalog(locale: UiLocale): Promise<MessageTree> {
    const existing = pending[locale];
    if (existing) return existing;
    const promise = loaders[locale]().then(
        (tree) => {
            loaded[locale] = tree;
            promise.status = "fulfilled";
            promise.value = tree;
            return tree;
        },
        (error: unknown) => {
            // Let a later render retry a failed chunk download.
            delete pending[locale];
            throw error;
        },
    ) as CatalogPromise;
    pending[locale] = promise;
    return promise;
}
