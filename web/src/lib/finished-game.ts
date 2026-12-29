import { isReturningToRoute } from "@/lib/route-scroll";

/**
 * The result of the last game on a page. Its rows link to the answers, and coming back from one
 * (or a reload) has to show the result again; arriving any other way starts from the settings.
 */
export interface FinishedGameStore<T> {
    save(game: T): void;
    clear(): void;
    /** The saved result for a visitor who is coming back; null, and forgotten, for anyone else. */
    restore(pathname: string): T | null;
}

export function finishedGameStore<T>(name: string): FinishedGameStore<T> {
    const key = `moesekai_finished_game_${name}`;
    const clear = () => {
        try {
            sessionStorage.removeItem(key);
        } catch {
            // No storage: nothing was kept.
        }
    };
    return {
        clear,
        save(game) {
            try {
                sessionStorage.setItem(key, JSON.stringify(game));
            } catch {
                // Private mode or quota: the result is only lost on leaving the page.
            }
        },
        restore(pathname) {
            if (!isReturningToRoute(pathname)) {
                clear();
                return null;
            }
            try {
                return JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null;
            } catch {
                return null;
            }
        },
    };
}
