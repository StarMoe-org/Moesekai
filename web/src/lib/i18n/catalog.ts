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
const forRender: Partial<Record<UiLocale, Promise<MessageTree>>> = {};

const RETRY_DELAYS_MS = [400, 1200];

async function importCatalog(locale: UiLocale): Promise<MessageTree> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await loaders[locale]();
        } catch (error) {
            const delay = RETRY_DELAYS_MS[attempt];
            if (delay === undefined) throw error;
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
}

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

/**
 * Load a catalog once (retrying a failed chunk download a couple of times).
 * Callers that switch locale wait on this and keep the current locale if it
 * rejects; a rejection is kept, so nothing retries in a loop.
 */
export function loadCatalog(locale: UiLocale): Promise<MessageTree> {
    const existing = pending[locale];
    if (existing) return existing;
    const promise = importCatalog(locale).then((tree) => {
        loaded[locale] = tree;
        promise.status = "fulfilled";
        promise.value = tree;
        return tree;
    }) as CatalogPromise;
    pending[locale] = promise;
    return promise;
}

/**
 * The promise the provider suspends on while hydrating: it resolves with the
 * catalog, and never settles if the catalog cannot load, which leaves the
 * server-rendered page in place (as a failed layout chunk did before catalogs
 * were split) rather than throwing at the root.
 */
export function catalogForRender(locale: UiLocale): Promise<MessageTree> {
    const existing = forRender[locale];
    if (existing) return existing;
    const promise = loadCatalog(locale).catch(() => new Promise<MessageTree>(() => {}));
    forRender[locale] = promise;
    return promise;
}
