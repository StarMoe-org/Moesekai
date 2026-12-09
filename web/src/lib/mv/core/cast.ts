/**
 * The cast of a music video: each position of its data as a performer the player can put on the
 * stage, with the models it wears, its height and the colours of its skin.
 *
 * The positions and the models are worked out in `lineup.ts`. What is added here comes from the
 * character's role (`costume-role`: its build and its skin) and from the game's table of
 * characters (its height).
 */
import type { Costume3dCatalog, Costume3dPartModel } from "@/types/costume3d";
import type { MvData } from "@/types/mv";
import { isMaleFigure, lineupSlots, resolveParts, type MvPartSource, type MvPartsOptions, type MvSlot } from "./lineup.ts";
import { colorOfCode, type MvColor } from "./material.ts";

/** Where the cast is read from. */
export interface MvCastSources {
    /** The document of the `costume-role` asset `name`. */
    role(name: string): Promise<Costume3dCatalog>;
    /** Whether `asset` is a published `costume-model`. */
    hasModel(asset: string): Promise<boolean>;
    /** The height of a game character in metres; undefined for one the table does not have. */
    height(characterId: number): number | undefined;
}

/** One performer of a video, ready for the player. */
export interface MvCastMember {
    slot: MvSlot;
    parts: {
        body: Costume3dPartModel;
        face: string | null;
        accessory: { model: Costume3dPartModel; attach: string | null } | null;
    };
    /** The character's height in metres. */
    height: number;
    /** Whether the character's build is a man's. */
    male: boolean;
    /** The colours of the character's skin in light and in the two depths of shadow; null when the role does not give all three. */
    skin: { base: MvColor; shadow1: MvColor; shadow2: MvColor } | null;
    /** Where each part comes from. */
    sources: { body: MvPartSource | null; face: MvPartSource | null; accessory: MvPartSource | null };
}

/** The cast of a video, and what of its data could not be followed. */
export interface MvCast {
    members: MvCastMember[];
    /** One line for each thing that is not as the video's data asks: a part that is not published, a position that cannot be staged. */
    notes: string[];
}

/** The height a character is given when the game's table does not have it: about that of the characters it does have. */
const UNKNOWN_HEIGHT = 1.6;

/**
 * The cast of the video `data` describes. A position whose character has no published role, or
 * no body among the published models, is left out of the cast and noted. `sources.role` says
 * that a role is not published by an error whose `reason` is `missing`; any other error ends the
 * resolving.
 */
export async function resolveCast(data: MvData, sources: MvCastSources, options: MvPartsOptions = {}): Promise<MvCast> {
    const notes: string[] = [];
    const resolved = await Promise.all(lineupSlots(data).map(async (slot): Promise<MvCastMember | null> => {
        const where = `position ${slot.formation}`;
        let catalog: Costume3dCatalog;
        try {
            catalog = await sources.role(slot.role);
        } catch (error) {
            if ((error as { reason?: unknown } | null)?.reason !== "missing") throw error;
            notes.push(`${where}: ${slot.role} is not published`);
            return null;
        }
        const parts = await resolveParts(slot.info, catalog, sources.hasModel, options);
        for (const asset of parts.missing) notes.push(`${where}: ${asset} is not published`);
        if (!parts.body) {
            notes.push(`${where}: ${slot.role} has no body`);
            return null;
        }
        let height = sources.height(slot.characterId);
        if (!(height !== undefined && height > 0)) {
            notes.push(`${where}: character ${slot.characterId} has no height`);
            height = UNKNOWN_HEIGHT;
        }
        const role = catalog.role;
        const base = colorOfCode(role.skin?.default ?? ""), shadow1 = colorOfCode(role.skin?.shadow1 ?? ""), shadow2 = colorOfCode(role.skin?.shadow2 ?? "");
        return {
            slot,
            parts: { body: parts.body, face: parts.face, accessory: parts.accessory },
            height,
            male: isMaleFigure(role.figure),
            skin: base && shadow1 && shadow2 ? { base, shadow1, shadow2 } : null,
            sources: parts.sources,
        };
    }));
    // The notes were made as the positions resolved, in no order.
    notes.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    return { members: resolved.filter((member): member is MvCastMember => member !== null), notes };
}
