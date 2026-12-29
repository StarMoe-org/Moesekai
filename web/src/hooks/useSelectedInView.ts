import { useEffect, useRef } from "react";

/**
 * Keeps the pressed chip of a sideways-scrolling row in view when the choice changes from elsewhere (a table row, the
 * URL). It moves the row only, never the page. `ready` re-runs it once a row that waits for data is there.
 */
export function useSelectedInView<T extends HTMLElement>(selected: unknown, ready: boolean = true) {
    const ref = useRef<T>(null);
    useEffect(() => {
        const row = ref.current;
        const item = row?.querySelector('[aria-pressed="true"]');
        if (!row || !item) return;
        const rowBox = row.getBoundingClientRect();
        const itemBox = item.getBoundingClientRect();
        if (itemBox.left >= rowBox.left && itemBox.right <= rowBox.right) return;
        row.scrollLeft += itemBox.left - rowBox.left - (rowBox.width - itemBox.width) / 2;
    }, [selected, ready]);
    return ref;
}
