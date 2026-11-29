/**
 * The honor catalogue the player-frame preview picks from: the ordinary title families plus the
 * bonds plates, which live in their own masterdata tables.
 *
 * A bonds honor is a different entity in masterdata (`bondsHonors` + `bondsHonorWords`), but the
 * preview has to treat every plate the same way: one integer in a slot, one entry in the shareable
 * link, one id for the account sync. A bonds honor therefore gets a negative synthetic id and a
 * negative synthetic group id, so nothing else has to change shape. The row keeps the real
 * `IBondsHonor` in `bonds`, which is what the renderers read.
 */
import type { IBondsHonor, IBondsHonorWord, IGameCharaUnit } from "@/types/honor";

/** One honor as the preview reads it; a bonds row carries its masterdata entry in `bonds`. */
export interface HonorRow {
    id: number;
    seq?: number;
    groupId: number;
    honorRarity?: string;
    name?: string;
    assetbundleName?: string;
    /** Set on the titles whose badge prints a counter (the mission families). */
    honorMissionType?: string;
    /** Per-level bundles and rarities; the first one is the level the previews draw. */
    levels?: readonly HonorLevelRow[];
    /** Set on a bonds plate: the `bondsHonors` row this synthetic entry stands for. */
    bonds?: IBondsHonor;
}

/** The part of a level the preview reads; normal honors pass `IHonorInfo["levels"]` as they are. */
export interface HonorLevelRow {
    level: number;
    description?: string;
    honorRarity?: string;
    assetbundleName?: string;
}

export interface HonorGroupRow {
    id: number;
    honorType?: string;
    name?: string;
    backgroundAssetbundleName?: string;
    frameName?: string;
}

export interface HonorLibrary {
    byId: Map<number, HonorRow>;
    groupById: Map<number, HonorGroupRow>;
    /** Pre-sorted for the picker: the character's own honors first, then the common families. */
    ordered: HonorRow[];
    /** The words each bonds group can print, lowest seq first. */
    bondsWordsByGroup: Map<number, IBondsHonorWord[]>;
    /** The units a bonds plate draws its two characters from; empty when its server has none. */
    gameCharaUnits: IGameCharaUnit[];
}

/**
 * The order the picker lists the families in. Bonds sits right behind the character titles: it is
 * the second family a visitor looks for, and the picker's type chips follow this order too.
 */
export const HONOR_TYPE_ORDER = ["character", "bonds", "achievement", "rank_match", "event", "birthday"];
export const BONDS_HONOR_TYPE = "bonds";

/** The slot id of a bonds honor: negative, so it never collides with a normal honor id. */
export function bondsHonorSlotId(bondsHonorId: number): number {
    return -Math.abs(Math.trunc(bondsHonorId));
}

export function isBondsHonorSlotId(slotId: number | null | undefined): slotId is number {
    return typeof slotId === "number" && slotId < 0;
}

/** The real `bondsHonors` id behind a negative slot id. */
export function bondsHonorIdFromSlot(slotId: number): number {
    return Math.abs(Math.trunc(slotId));
}

export function buildHonorLibrary(
    honors: readonly HonorRow[],
    groups: readonly HonorGroupRow[],
    bondsHonors: readonly IBondsHonor[],
    bondsWords: readonly IBondsHonorWord[],
    gameCharaUnits: readonly IGameCharaUnit[],
    characterId: number,
): HonorLibrary {
    const groupById = new Map(groups.map(group => [group.id, group]));

    const wordsByGroup = new Map<number, IBondsHonorWord[]>();
    for (const word of bondsWords) {
        const list = wordsByGroup.get(word.bondsGroupId) ?? [];
        list.push(word);
        wordsByGroup.set(word.bondsGroupId, list);
    }
    for (const list of wordsByGroup.values()) {
        list.sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0) || left.id - right.id);
    }

    // The bonds rows are folded into the same catalogue: a negative group per pair, a negative honor
    // per rarity tier, so every lookup that already works for a title keeps working for a plate.
    const bondsRows: HonorRow[] = bondsHonors.map(bonds => {
        const groupId = -Math.abs(bonds.bondsGroupId);
        if (!groupById.has(groupId)) {
            groupById.set(groupId, { id: groupId, honorType: BONDS_HONOR_TYPE, name: bonds.name });
        }
        return {
            id: bondsHonorSlotId(bonds.id),
            seq: bonds.seq,
            groupId,
            honorRarity: bonds.honorRarity,
            name: bonds.name,
            levels: bonds.levels.map(level => ({ level: level.level, description: level.description })),
            bonds,
        };
    });

    const score = (honor: HonorRow): number[] => {
        const group = groupById.get(honor.groupId);
        const isCharacterHonor = group?.honorType === "character";
        // This character's own titles first, then the shared honor families, then other characters'.
        const own = isCharacterHonor ? (honor.groupId === characterId ? 0 : 2) : 1;
        const typeIndex = HONOR_TYPE_ORDER.indexOf(group?.honorType ?? "");
        return [own, typeIndex < 0 ? HONOR_TYPE_ORDER.length : typeIndex];
    };
    const ordered = [...honors, ...bondsRows].sort((left, right) => {
        const leftScore = score(left);
        const rightScore = score(right);
        return (
            leftScore[0] - rightScore[0] ||
            leftScore[1] - rightScore[1] ||
            (right.seq ?? 0) - (left.seq ?? 0) ||
            left.id - right.id
        );
    });
    return {
        byId: new Map([...honors, ...bondsRows].map(honor => [honor.id, honor])),
        groupById,
        ordered,
        bondsWordsByGroup: wordsByGroup,
        gameCharaUnits: [...gameCharaUnits],
    };
}

/**
 * What a plate looks like. Every rarity of one character title reads the same, so they share a key:
 * the randomiser uses it to keep the three slots from showing the same plate twice. Bonds honors
 * share it per pair for the same reason — their three rarities only change the frame's colour.
 */
export function honorPlateKey(library: HonorLibrary | null, honor: HonorRow): string {
    const group = library?.groupById.get(honor.groupId);
    if (group?.honorType === "character") return `character:${honor.groupId}`;
    if (honor.bonds) return `bonds:${honor.bonds.bondsGroupId}`;
    return `honor:${honor.id}`;
}

/** The words a bonds plate can print, in the order the game offers them. */
export function bondsWordsOf(
    library: HonorLibrary | null,
    honor: HonorRow | null | undefined,
): readonly IBondsHonorWord[] {
    const groupId = honor?.bonds?.bondsGroupId;
    return groupId === undefined ? [] : (library?.bondsWordsByGroup.get(groupId) ?? []);
}

/** The chosen word, else the group's first one — exactly what the game shows by default. */
export function bondsWordOf(
    library: HonorLibrary | null,
    honor: HonorRow | null | undefined,
    wordId: number | null | undefined,
): IBondsHonorWord | null {
    const words = bondsWordsOf(library, honor);
    return words.find(word => word.id === wordId) ?? words[0] ?? null;
}

/** `honors` in the shareable link: normal honors positive, bonds honors negative, 0 is an empty slot. */
export function parseHonorIdsParam(value: string | null, count = 3): (number | null)[] | null {
    if (!value) return null;
    const entries = value.split(",").map(item => {
        const id = Number(item.trim());
        return Number.isInteger(id) && id !== 0 ? id : null;
    });
    if (entries.every(entry => entry === null)) return null;
    return Array.from({ length: count }, (_unused, index) => entries[index] ?? null);
}

/** `honorBondsWord` in the shareable link: a `bondsHonorWords` id per slot, 0 is the default. */
export function parseBondsWordIdsParam(value: string | null, count = 3): (number | null)[] {
    const entries = (value ?? "").split(",").map(item => {
        const id = Number(item.trim());
        return Number.isInteger(id) && id > 0 ? id : null;
    });
    return Array.from({ length: count }, (_unused, index) => entries[index] ?? null);
}

export type BondsHonorViewType = "normal" | "reverse";

/** `honorBondsView` in the shareable link: `r` (or `reverse`) swaps the two characters. */
export function parseBondsViewsParam(value: string | null, count = 3): BondsHonorViewType[] {
    const entries = (value ?? "").split(",").map(item => {
        const token = item.trim().toLowerCase();
        return token === "r" || token === "reverse" ? "reverse" : "normal";
    });
    return Array.from({ length: count }, (_unused, index) => entries[index] ?? "normal");
}
