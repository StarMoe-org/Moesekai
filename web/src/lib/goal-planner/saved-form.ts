// What the visitor typed into the planner, kept in this browser so a reload or a look at another page does not
// empty the form. Results are not kept: they are worked out again from these inputs.

const STORAGE_KEY = "planner:form:v1";

/** Song, stamina and team strength: the same from one event to the next. */
export interface SavedPtInputs {
    mode?: "deck" | "manual" | "direct";
    live?: "coop" | "solo";
    musicId?: number;
    difficulty?: string;
    fire?: number;
    autoFire?: number;
    customRoom?: boolean;
    gap?: string;
    power?: string;
    effectiveSkill?: string;
}

export interface SavedTimeInputs {
    dailyManualHours?: number;
    /** Absent while the number follows the event's daily limit. */
    dailyAutoRuns?: number;
    targetTier?: number;
}

/** Inputs that mean something for one event only (bonus, PT per play, own score); the last event's are kept. */
export interface SavedEventInputs {
    /** `server:eventId` */
    key: string;
    bonus?: string;
    directManual?: string;
    directAuto?: string;
    directPlaysPerHour?: string;
    /** `server:eventId:scope`; the scores below belong to this ranking. */
    scope?: string;
    /** Only when typed by hand; otherwise it follows the border. */
    currentScore?: number;
    /** A custom target; absent when a tier is chosen. */
    targetScore?: number;
}

export interface SavedPlannerForm {
    pt: SavedPtInputs;
    time: SavedTimeInputs;
    event: SavedEventInputs | null;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value.slice(0, 24) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined);
const oneOf = <T extends string>(value: unknown, options: readonly T[]) => options.find((option) => option === value);
const record = (value: unknown) => (typeof value === "object" && value !== null ? value as Record<string, unknown> : {});

/** Reads a stored form; anything missing or of the wrong kind is left out, so its field starts at the default. */
export function parsePlannerForm(json: string | null): SavedPlannerForm {
    let stored: Record<string, unknown> = {};
    try {
        stored = record(JSON.parse(json ?? "null"));
    } catch {
        // Not JSON: the same as nothing stored.
    }
    const pt = record(stored.pt);
    const time = record(stored.time);
    const event = record(stored.event);
    const key = text(event.key);
    return {
        pt: {
            mode: oneOf(pt.mode, ["deck", "manual", "direct"]),
            live: oneOf(pt.live, ["coop", "solo"]),
            musicId: count(pt.musicId),
            difficulty: text(pt.difficulty),
            fire: count(pt.fire),
            autoFire: count(pt.autoFire),
            customRoom: pt.customRoom === true,
            gap: text(pt.gap),
            power: text(pt.power),
            effectiveSkill: text(pt.effectiveSkill),
        },
        time: {
            dailyManualHours: count(time.dailyManualHours),
            dailyAutoRuns: count(time.dailyAutoRuns),
            targetTier: count(time.targetTier),
        },
        event: key ? {
            key,
            bonus: text(event.bonus),
            directManual: text(event.directManual),
            directAuto: text(event.directAuto),
            directPlaysPerHour: text(event.directPlaysPerHour),
            scope: text(event.scope),
            currentScore: count(event.currentScore),
            targetScore: count(event.targetScore),
        } : null,
    };
}

export function readPlannerForm(): SavedPlannerForm {
    try {
        return parsePlannerForm(localStorage.getItem(STORAGE_KEY));
    } catch {
        return parsePlannerForm(null);
    }
}

/** Whether anything was typed for the event; opening another event's planner alone does not count. */
function hasEventInput(event: SavedEventInputs): boolean {
    return [event.bonus, event.directManual, event.directAuto, event.directPlaysPerHour, event.currentScore, event.targetScore]
        .some((value) => value != null && value !== "");
}

/** Merges into what is stored. Another event's inputs replace the previous event's instead of mixing with them. */
export function mergePlannerForm(
    saved: SavedPlannerForm,
    patch: { pt?: SavedPtInputs; time?: SavedTimeInputs; event?: SavedEventInputs },
): SavedPlannerForm {
    let event = saved.event;
    if (patch.event) {
        if (event?.key === patch.event.key) event = { ...event, ...patch.event };
        else if (hasEventInput(patch.event)) event = patch.event;
    }
    return { pt: { ...saved.pt, ...patch.pt }, time: { ...saved.time, ...patch.time }, event };
}

export function savePlannerForm(patch: Parameters<typeof mergePlannerForm>[1]): void {
    const next = mergePlannerForm(readPlannerForm(), patch);
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // Private mode or a full store: the form then lasts as long as the page.
    }
}
