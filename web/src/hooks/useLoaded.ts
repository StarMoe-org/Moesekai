import { useEffect, useState } from "react";

type Loaded<T> = { key: string; value: T } | { key: string; error: unknown };

/** Loads `load()` whenever `key` changes; null while it is on its way, or without a key. */
export function useLoaded<T>(key: string | null, load: () => Promise<T>): { value: T | null; error: unknown } {
    const [state, setState] = useState<Loaded<T> | null>(null);
    useEffect(() => {
        if (!key) return;
        let cancelled = false;
        load().then(
            value => { if (!cancelled) setState({ key, value }); },
            (error: unknown) => { if (!cancelled) setState({ key, error }); },
        );
        return () => { cancelled = true; };
        // the key names everything `load` reads
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    if (!key || state?.key !== key) return { value: null, error: null };
    return "value" in state ? { value: state.value, error: null } : { value: null, error: state.error };
}
