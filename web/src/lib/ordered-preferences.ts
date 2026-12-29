/**
 * Helpers for lists the user can reorder (home sections, home shortcuts, the
 * navigation drawer). A saved order is always read against the current
 * defaults, so entries added to the site later still appear for people who
 * saved an order before they existed.
 */

/** Saved ids that still exist, in saved order, without duplicates. */
export function keepKnownIds<T extends string>(saved: unknown, defaults: readonly T[]): T[] {
    if (!Array.isArray(saved)) return [];
    const known = new Set<string>(defaults);
    const seen = new Set<string>();
    const result: T[] = [];
    for (const id of saved) {
        if (typeof id === "string" && known.has(id) && !seen.has(id)) {
            seen.add(id);
            result.push(id as T);
        }
    }
    return result;
}

/** The saved order with unknown ids dropped and the ids it lacks appended in default order. */
export function mergeSavedOrder<T extends string>(saved: unknown, defaults: readonly T[]): T[] {
    const kept = keepKnownIds(saved, defaults);
    const placed = new Set<string>(kept);
    return [...kept, ...defaults.filter((id) => !placed.has(id))];
}

/** A copy of the list with the entry at `index` moved by `offset` places; the entries it passes close up. */
export function moveListItem<T>(list: readonly T[], index: number, offset: number): T[] {
    const next = [...list];
    const target = index + offset;
    if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
    next.splice(target, 0, ...next.splice(index, 1));
    return next;
}

/** Whether two id lists hold the same ids in the same order. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index]);
}
