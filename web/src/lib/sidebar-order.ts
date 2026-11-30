import { mergeSavedOrder } from "@/lib/ordered-preferences";

/**
 * The user's own order for the navigation drawer: the groups, and the pages
 * inside each group. It is kept on this device. Groups or pages the saved
 * order does not mention (including ones added to the site later) follow the
 * moved ones in their default order.
 */
export interface SidebarOrder {
    groups?: readonly string[];
    items?: Readonly<Record<string, readonly string[]>>;
}

interface OrderableGroup {
    id: string;
    items: readonly { id: string }[];
}

const SIDEBAR_ORDER_STORAGE_KEY = "sidebar_order";
const SIDEBAR_ORDER_EVENT = "moesekai_sidebar_order_change";

export const DEFAULT_SIDEBAR_ORDER: SidebarOrder = {};

// Parsed form of the last stored string, so the snapshot keeps its identity
// until the stored value actually changes.
let sidebarOrderCache: { raw: string | null; value: SidebarOrder } | null = null;
// An order chosen while localStorage refuses writes; it lasts for this page only.
let unsavedSidebarOrder: SidebarOrder | null = null;

function stringIds(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
}

function parseSidebarOrder(raw: string | null): SidebarOrder {
    try {
        const parsed: unknown = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const { groups, items } = parsed as { groups?: unknown; items?: unknown };
            const order: { groups?: string[]; items?: Record<string, string[]> } = {};
            if (Array.isArray(groups)) order.groups = stringIds(groups);
            if (items && typeof items === "object" && !Array.isArray(items)) {
                order.items = Object.fromEntries(
                    Object.entries(items)
                        .filter((entry) => Array.isArray(entry[1]))
                        .map(([group, ids]) => [group, stringIds(ids)]),
                );
            }
            return order;
        }
    } catch {
    }
    return DEFAULT_SIDEBAR_ORDER;
}

export function readSidebarOrder(): SidebarOrder {
    if (unsavedSidebarOrder) return unsavedSidebarOrder;
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(SIDEBAR_ORDER_STORAGE_KEY);
    } catch {
    }
    if (sidebarOrderCache?.raw !== raw) {
        sidebarOrderCache = { raw, value: parseSidebarOrder(raw) };
    }
    return sidebarOrderCache.value;
}

/** Server snapshot: the server always renders the default order. */
export function getServerSidebarOrder(): SidebarOrder {
    return DEFAULT_SIDEBAR_ORDER;
}

export function subscribeSidebarOrder(callback: () => void) {
    const handleStorage = (e: StorageEvent) => {
        if (e.key === SIDEBAR_ORDER_STORAGE_KEY || e.key === null) callback();
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(SIDEBAR_ORDER_EVENT, callback);
    return () => {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener(SIDEBAR_ORDER_EVENT, callback);
    };
}

/** Save an order; an empty one restores the default and clears the stored value. */
export function writeSidebarOrder(next: SidebarOrder) {
    const isDefault = !next.groups && !next.items;
    try {
        if (isDefault) {
            localStorage.removeItem(SIDEBAR_ORDER_STORAGE_KEY);
            sidebarOrderCache = { raw: null, value: DEFAULT_SIDEBAR_ORDER };
        } else {
            const raw = JSON.stringify(next);
            localStorage.setItem(SIDEBAR_ORDER_STORAGE_KEY, raw);
            sidebarOrderCache = { raw, value: next };
        }
        unsavedSidebarOrder = null;
    } catch {
        unsavedSidebarOrder = isDefault ? null : next;
    }
    window.dispatchEvent(new Event(SIDEBAR_ORDER_EVENT));
}

/** The groups, and the pages in each, in the user's order. */
export function applySidebarOrder<G extends OrderableGroup>(groups: readonly G[], order: SidebarOrder): G[] {
    if (!order.groups && !order.items) return [...groups];
    const groupsById = new Map(groups.map((group) => [group.id, group]));
    return mergeSavedOrder(order.groups, groups.map((group) => group.id)).map((groupId) => {
        const group = groupsById.get(groupId) as G;
        const savedItems = order.items?.[groupId];
        if (!savedItems) return group;
        const itemsById = new Map(group.items.map((item) => [item.id, item]));
        const items = mergeSavedOrder(savedItems, group.items.map((item) => item.id)).map((itemId) => itemsById.get(itemId));
        return { ...group, items } as G;
    });
}
