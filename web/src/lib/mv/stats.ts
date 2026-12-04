/**
 * What the player met and does not handle: a shader without a document, a uniform nothing gives a
 * value, a pass state WebGL cannot express. Nothing of this is dropped silently: each is noted
 * here by kind, and the debug panel and the checks read the notes.
 */
export class MvStats {
    private readonly notes = new Map<string, Map<string, number>>();

    /** Notes one more occurrence of `detail` among the notes of `kind`. */
    note(kind: string, detail: string): void {
        let details = this.notes.get(kind);
        if (!details) this.notes.set(kind, details = new Map());
        details.set(detail, (details.get(detail) ?? 0) + 1);
    }

    /** The details noted for `kind`, in the order they were first met. */
    list(kind: string): string[] {
        return [...this.notes.get(kind)?.keys() ?? []];
    }

    /** Every note: for each kind, how often each detail was met. */
    all(): Record<string, Record<string, number>> {
        const all: Record<string, Record<string, number>> = {};
        for (const [kind, details] of this.notes) all[kind] = Object.fromEntries(details);
        return all;
    }

    /** Forgets the notes of `kind`, or all of them. */
    clear(kind?: string): void {
        if (kind === undefined) this.notes.clear();
        else this.notes.delete(kind);
    }
}
