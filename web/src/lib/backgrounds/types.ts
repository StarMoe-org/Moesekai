import type { ServerType } from "@/lib/account-servers";

/** The game servers that publish story backgrounds. */
export type BackgroundRegion = ServerType;

/**
 * `cg` are the story CG backgrounds (`bg_a` 1..99 and every `bg_s`), `scene` the ordinary
 * location backgrounds and `other` the few oddly named directories (`bg00026`, `bg_white`, ...).
 */
export type BackgroundCategory = "scene" | "cg" | "other";

/** The letter after `bg_` that a background's name starts with; `other` for names without one. */
export type BackgroundPrefix =
    | "bg_a" | "bg_b" | "bg_c" | "bg_d" | "bg_e"
    | "bg_f" | "bg_g" | "bg_h" | "bg_i" | "bg_s"
    | "other";

export interface BackgroundEntry {
    /** The directory and file name under `scenario/background/`, such as `bg_a000101`. */
    id: string;
    prefix: BackgroundPrefix;
    category: BackgroundCategory;
    /** The number in the name, or null when it has none. */
    number: number | null;
}

export interface BackgroundCatalog {
    entries: BackgroundEntry[];
    counts: {
        total: number;
        byCategory: Record<BackgroundCategory, number>;
        byPrefix: Partial<Record<BackgroundPrefix, number>>;
    };
}
