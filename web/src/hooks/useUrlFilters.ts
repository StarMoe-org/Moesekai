"use client";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";

type Filters = Record<string, string>;

/**
 * A list's filters, kept in the address (a reload, Back or a link shows the same list) and in this
 * tab's memory (so does coming back by the menu). A value equal to its default is left out of both.
 * `ready` is false until they were read: pass a null `resetKey` to useScrollRestore before that.
 */
export function useUrlFilters<T extends Filters>(storageKey: string, defaults: T) {
    const [initial] = useState(defaults);
    const [{ values, ready }, setState] = useState({ values: initial, ready: false });

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        let given = Object.keys(initial).flatMap((name) => (params.has(name) ? [[name, params.get(name)]] : []));
        if (given.length === 0) {
            try {
                const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
                given = Object.keys(initial).flatMap((name) => (typeof saved[name] === "string" ? [[name, saved[name]]] : []));
            } catch {
                // nothing to go by
            }
        }
        // The server cannot know them, so they can only come after hydration.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setState({ values: { ...initial, ...Object.fromEntries(given) }, ready: true });
    }, [initial, storageKey]);

    // The menu's link to this very page empties the address but not the filters: written again then.
    const address = useSearchParams().toString();
    useEffect(() => {
        if (!ready) return;
        const changed = Object.entries(values).filter(([name, value]) => value.trim() !== initial[name]);
        const params = new URLSearchParams(window.location.search);
        for (const name of Object.keys(initial)) params.delete(name);
        for (const [name, value] of changed) params.set(name, value.trim());
        replaceCurrentUrlSearchParams(params);
        try {
            sessionStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(changed)));
        } catch {
            // the address still has them
        }
    }, [address, initial, ready, storageKey, values]);

    const setFilters = useCallback((patch: Partial<T>) => setState((current) => ({ ...current, values: { ...current.values, ...patch } })), []);
    return { filters: values, setFilters, ready };
}
