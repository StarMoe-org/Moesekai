/**
 * The components of the game's objects a video animates, as far as a clip sees them: a class with
 * named fields, each one number. A clip names a field by the CRC-32 of its name, and for a
 * script component the script; a colour is four fields (`shadowColor.r` to `.a`), a vector one
 * field a component (`.x`, `.y`, `.z`).
 *
 * A class here lists the fields the game's own class serializes and the values an object has
 * when a video starts. What each component does with its values every frame is the player's
 * (`components/`).
 */
import { crc32 } from "./hash.ts";

/** Unity's class of script components. */
export const MV_CLASS_SCRIPT = 114;

/** A field that is one number as a clip animates it: a float, or a truth value as 0 or 1. */
type Scalar = number;
/** A whole number or the member of an enumeration: a clip steps it and does not blend it. */
interface Integer { readonly int: number }
interface Color { readonly color: readonly [number, number, number, number] }
interface Vector { readonly vector: readonly number[] }

export type MvFieldSpec = Scalar | Integer | Color | Vector;

export const mvInt = (value: number): Integer => ({ int: value });
export const mvColor = (r: number, g: number, b: number, a: number): Color => ({ color: [r, g, b, a] });
export const mvVector = (...components: number[]): Vector => ({ vector: components });

const COLOR_PARTS = ["r", "g", "b", "a"];
const VECTOR_PARTS = ["x", "y", "z", "w"];

/**
 * Unity's reading of an animated number as a truth value: anything but zero, with a margin for
 * what blending leaves of one.
 */
export function mvFlag(value: number): boolean {
    return value > 0.001 || value < -0.001;
}

export interface MvComponentOptions {
    /** A class the player knows and does not act on: its curves are counted apart from those nothing claims. */
    ignored?: boolean;
    /**
     * Fields of the game's class that change nothing of what the player draws: a curve of one is
     * counted with what the player knows and does not act on.
     */
    unused?: readonly string[];
}

/**
 * Fills the values of `component` from what an asset stores of it (a component document's
 * `fields`): a number, a truth value, or the parts of a colour or a vector. What the class does
 * not list, and what is not a number, is left as it is.
 */
export function mvFillComponent(component: MvComponent, fields: Record<string, unknown>): void {
    const type = component.type, values = component.values;
    const set = (name: string, value: unknown): void => {
        const at = type.fields.indexOf(name);
        if (at >= 0 && (typeof value === "number" || typeof value === "boolean")) values[at] = Number(value);
    };
    for (const [name, value] of Object.entries(fields)) {
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            for (const parts of [COLOR_PARTS, VECTOR_PARTS]) for (const part of parts) set(`${name}.${part}`, (value as Record<string, unknown>)[part]);
        } else {
            set(name, value);
        }
    }
}

/** A class of component. */
export class MvComponentClass {
    /** Unity's class: 114 for a script, otherwise the engine's own (20 `Camera`). */
    readonly classId: number;
    /** For a script, `<assembly>/<namespace>.<class>` as a clip names it; null for an engine class, and for a script a clip does not name. */
    readonly script: string | null;
    /** The name the class goes by in notes. */
    readonly name: string;
    readonly ignored: boolean;
    /** The names of the fields, in the order of `defaults`. */
    readonly fields: readonly string[];
    readonly defaults: Float64Array;
    /** For each field, whether it is stepped. */
    readonly stepped: readonly boolean[];
    private readonly byName = new Map<string, number>();
    private readonly byHash = new Map<number, number>();
    private readonly unusedByHash = new Map<number, string>();

    constructor(classId: number, script: string | null, name: string, fields: Record<string, MvFieldSpec>, options: MvComponentOptions = {}) {
        this.classId = classId;
        this.script = script;
        this.name = name;
        this.ignored = options.ignored ?? false;
        const names: string[] = [], defaults: number[] = [], stepped: boolean[] = [];
        const add = (field: string, value: number, step: boolean): void => {
            this.byName.set(field, names.length);
            this.byHash.set(crc32(field), names.length);
            names.push(field);
            defaults.push(value);
            stepped.push(step);
        };
        for (const [field, spec] of Object.entries(fields)) {
            if (typeof spec === "number") add(field, spec, false);
            else if ("int" in spec) add(field, spec.int, true);
            else if ("color" in spec) spec.color.forEach((value, i) => add(`${field}.${COLOR_PARTS[i]}`, value, false));
            else spec.vector.forEach((value, i) => add(`${field}.${VECTOR_PARTS[i]}`, value, false));
        }
        this.fields = names;
        this.defaults = Float64Array.from(defaults);
        this.stepped = stepped;
        for (const field of options.unused ?? []) this.unusedByHash.set(crc32(field), field);
    }

    /** Where field `name` is among the values of a component. A name the class lacks is a mistake of the caller. */
    index(name: string): number {
        const index = this.byName.get(name);
        if (index === undefined) throw new Error(`mv_component:${this.name} has no field ${name}`);
        return index;
    }

    /** Where the field a clip names by `hash` is; -1 for one the class does not list. */
    find(hash: number): number {
        return this.byHash.get(hash >>> 0) ?? -1;
    }

    /** The name of the field a clip names by `hash`, when it is one the class lists as changing nothing; null otherwise. */
    unused(hash: number): string | null {
        return this.unusedByHash.get(hash >>> 0) ?? null;
    }

    /** A component of the class, as an object has it when a video starts. */
    create(): MvComponent {
        return new MvComponent(this);
    }
}

/** One component of an object. */
export class MvComponent {
    readonly type: MvComponentClass;
    /** The value of each field (`MvComponentClass.index`). */
    readonly values: Float64Array;
    /** Unity's `enabled`: a component that is not does nothing each frame, and what it set last stays. */
    enabled = true;

    constructor(type: MvComponentClass) {
        this.type = type;
        this.values = Float64Array.from(type.defaults);
    }
}
