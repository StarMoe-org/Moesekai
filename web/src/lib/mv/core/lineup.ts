/**
 * The performers of a music video: who stands at each position of its `characterInfos`, by which
 * names the timelines address them, and which models they wear.
 *
 * The positions and the names follow the game. The models are this player's own rule: a part the
 * video names is worn when it is published, with the game's fallbacks for one that is not, and a
 * part it does not name is the default of the character's role (`costume-role`). The game itself
 * dresses the performers of a video in what the player's characters wear.
 */
import type { Costume3dCatalog, Costume3dPartModel } from "@/types/costume3d";
import type { MvCharacterInfo, MvData } from "@/types/mv";
import { MvFormatError } from "./config.ts";

/** The units, in the order of the characters and of the ids 27 to 31. */
const UNITS = ["light_sound", "idol", "street", "theme_park", "school_refusal", "piapro"];
const CHARACTERS = 26;
const HATSUNE_MIKU = 21;
/** How many positions have lights of their own. */
export const MV_CHARACTER_LIGHTS = 12;
/** `motionInfo.motionType`: the motion tracks are named by the performer's gender. */
const MOTION_BY_GENDER = 1;

const MODELS = "live_pv/model/characterv2/";
/** The directory of models that were not remade for the second character shader. */
const OLD_MODELS = "live_pv/model/character/";

/** One position of a video. */
export interface MvSlot {
    /** The position among `characterInfos`. Lights and stencil bits are assigned by it. */
    readonly formation: number;
    readonly info: MvCharacterInfo;
    /** The game character, 1 to 26, and the unit whose version of the character performs. */
    readonly characterId: number;
    readonly unit: string;
    /** The character's `costume-role` asset. */
    readonly role: string;
    /** Whether the video adds this performer to its main performers. */
    readonly insert: boolean;
    /** Whether the performer starts hidden. */
    readonly loadInactive: boolean;
    /** The number in the names of the performer's tracks: counted among the main performers, or among the inserted ones. */
    readonly trackIndex: number;
    /** The number in the names of the performer's lights; -1 for a position without lights. */
    readonly lightIndex: number;
}

/** The unit a game character belongs to. */
export function characterUnit(characterId: number): string {
    return characterId >= HATSUNE_MIKU ? UNITS[5] : UNITS[Math.floor((characterId - 1) / 4)];
}

/** The positions of a video, in order. */
export function lineupSlots(data: MvData): MvSlot[] {
    const infos = data.characterInfos ?? [];
    const mainCount = infos.filter(info => !info.isInsertCharacter).length;
    let mainLights = 0, insertLights = 0;
    return infos.map((info, formation) => {
        const id = info.id;
        if (!Number.isInteger(id) || id < 1 || id > CHARACTERS + 5) throw new MvFormatError("lineup", `position ${formation} has character ${id}`);
        // 27 to 31 are Hatsune Miku as she appears in each of the five other units.
        const characterId = id > CHARACTERS ? HATSUNE_MIKU : id;
        const unit = id > CHARACTERS ? UNITS[id - CHARACTERS - 1] : characterUnit(id);
        const insert = !!info.isInsertCharacter;
        let lightIndex = -1;
        if (formation < MV_CHARACTER_LIGHTS) lightIndex = insert ? insertLights++ : mainLights++;
        return {
            formation,
            info,
            characterId,
            unit,
            role: `costume/role/${characterId}-${unit}`,
            insert,
            loadInactive: !!info.isLoadInActive,
            trackIndex: formation - (insert ? mainCount : 0),
            lightIndex,
        };
    });
}

/** Whether a figure is one the game counts as a man's. */
export function isMaleFigure(figure: string): boolean {
    return figure === "boys" || figure === "mens";
}

/** The names of the tracks that address one performer. */
export interface MvCharacterTracks {
    /** The performer's motion. The performer is bound when a timeline has a track of this name or of `motionMv`. */
    readonly motion: string;
    readonly motionMv: string;
    readonly meshOff: string;
    readonly reflectionOff: string;
    readonly heelOffsetOff: string;
    readonly heightOverride: string;
    readonly waterEye: string;
    readonly eyeFlipbook: string;
    readonly drawCameraSelect: string;
    readonly springBoneSlow: string;
    readonly springBoneControl: string;
    readonly windVolume: string;
    readonly partsAmbientLight: string;
    readonly override: string;
    readonly positionUpdate: string;
}

const BY_BUILD = /^(Character\d+_)(Male|Female)(?=_|$)/;

/**
 * The motion track of the other build of the position `name` is a motion track of, where a video
 * names motions by gender; null for any other name. A position has a track for either build, and
 * its performer is bound to one: the other is nobody's.
 */
export function otherBuildTrack(name: string): string | null {
    const found = BY_BUILD.exec(name);
    return found ? `${found[1]}${found[2] === "Male" ? "Female" : "Male"}${name.slice(found[0].length)}` : null;
}

/** The track names of the performer at `slot`; `male` matters only where the video names motions by gender. */
export function characterTracks(slot: MvSlot, male: boolean): MvCharacterTracks {
    const n = slot.trackIndex;
    const insert = slot.insert ? "_insert" : "";
    // By gender the name counts positions, and has no suffix for an inserted performer.
    const motion = slot.info.motionInfo?.motionType === MOTION_BY_GENDER
        ? `Character${slot.formation}_${male ? "Male" : "Female"}`
        : `Character${n}${insert}`;
    return {
        motion,
        motionMv: `${motion}_MV`,
        meshOff: `Character${n}_MeshOff${insert}`,
        reflectionOff: `Character${n}_ReflectionOff${insert}`,
        heelOffsetOff: `Character${n}_HeelOffsetOff${insert}`,
        heightOverride: `Character${n}_HeightOverride${insert}`,
        waterEye: `Water Eye Track ${n}${insert}`,
        eyeFlipbook: `Eye Flipbook Track ${n}${insert}`,
        drawCameraSelect: `Character${n}_DrawCameraSelect${insert}`,
        springBoneSlow: `Spring Bone Slow Track ${n}${insert}`,
        springBoneControl: `Spring Bone Control Track ${n}${insert}`,
        windVolume: `Wind Volume Track ${n}${insert}`,
        partsAmbientLight: `Character${n}_PartsAmbientLight${insert}`,
        override: slot.insert ? `Character${n} Override (Insert)` : `Character${n} Override`,
        positionUpdate: `Character${n}_PositionUpdate${insert}`,
    };
}

/** The names of the tracks of the lights of the performer at `slot`, or null for a position without lights. */
export function lightTracks(slot: MvSlot): { rim: string; ambient: string } | null {
    if (slot.lightIndex < 0) return null;
    const insert = slot.insert ? "_insert" : "";
    return { rim: `Character${slot.lightIndex}RimLight${insert}`, ambient: `Character${slot.lightIndex}AmbientLight${insert}` };
}

/**
 * Whether the timelines address a performer: `bound` when a track has the name of its motion.
 * Without one, an inserted performer that starts hidden has no tracks of its own (`absent`): it
 * is only ever seen where a track that fills another position names it (`core/tracks.ts`). Any
 * other is an error of the video's data (`unbound`).
 */
export function performerPresence(slot: MvSlot, tracks: MvCharacterTracks, trackNames: ReadonlySet<string>): "bound" | "absent" | "unbound" {
    if (trackNames.has(tracks.motion) || trackNames.has(tracks.motionMv)) return "bound";
    return slot.loadInactive && slot.insert ? "absent" : "unbound";
}

/** Where a part comes from: the video names it, a stand-in for a named part that is not published, or the role's default. */
export type MvPartSource = "video" | "fallback" | "default";

/** The models one performer wears. */
export interface MvParts {
    /** The body; null when neither the video's nor the role's is known. */
    readonly body: Costume3dPartModel | null;
    /** The `costume-model` asset of the face with its hair. */
    readonly face: string | null;
    /** An accessory and the child of the face's `Head` node it hangs from. */
    readonly accessory: { model: Costume3dPartModel; attach: string | null } | null;
    readonly sources: { body: MvPartSource | null; face: MvPartSource | null; accessory: MvPartSource | null };
    /** The parts the video names that are not published, by the name of the asset that was looked for first. */
    readonly missing: string[];
}

export interface MvPartsOptions {
    /** Wear the role's default parts whatever the video names: what the reference player shows, for comparisons with it. */
    defaults?: boolean;
}

/** The directory of a body for a character's build: its figure, and its bust where the figure has one. */
export function figureDirectory(role: { figure: string; breastSize: string }): string {
    return !role.breastSize || role.breastSize === "none" ? role.figure : `${role.figure}_${role.breastSize}`;
}

/** The `costume-model` assets a named part may be published as: remade for the second character shader, or not. */
function candidates(kind: string, name: string, member: string): string[] {
    return [`${MODELS}${kind}/${name}/${member}`, `${OLD_MODELS}${kind}/${name}/${member}`];
}

/**
 * The models of one performer. `exists` says whether a `costume-model` asset is published; it is
 * asked only about the parts the video names.
 *
 * A named part that is not published has the stand-in the game has for a missing model: for a
 * body the common costume of the figure, for a face numbered 0000 (the hair alone) the one
 * numbered 0001, for an accessory none. Where the game would go on to another character's face,
 * the performer wears its own default.
 */
export async function resolveParts(
    info: MvCharacterInfo, catalog: Costume3dCatalog, exists: (asset: string) => Promise<boolean>, options: MvPartsOptions = {},
): Promise<MvParts> {
    const role = catalog.role;
    const named = !options.defaults;
    const missing: string[] = [];
    const published = async (assets: string[]): Promise<string | null> => {
        for (const asset of assets) if (await exists(asset)) return asset;
        return null;
    };
    const part = (id: number) => catalog.parts.find(entry => entry.costume3dId === id) ?? null;
    // The role's default: its body; its hair on its own face, or its head when that has its own hair; its head as an accessory otherwise.
    const head = part(role.defaultHead);
    const fullHead = head?.headType === "head_and_hair" && !!head.model?.asset;
    const defaultBody = part(role.defaultBody)?.model ?? null;
    const defaultFace = (fullHead ? head?.model?.asset : part(role.defaultHair)?.model?.asset) ?? null;
    const defaultAccessory = !fullHead && head?.model?.asset ? { model: head.model, attach: head.model.attach ?? null } : null;

    let body: Costume3dPartModel | null = null;
    let bodySource: MvPartSource | null = null;
    if (named && info.body) {
        const figure = figureDirectory(role);
        const own = candidates("body", `${info.body}/${figure}`, "body");
        let found = await published(own);
        if (found) bodySource = "video";
        else {
            missing.push(own[0]);
            found = await published([`${OLD_MODELS}body/${isMaleFigure(role.figure) ? "99/0002" : "99/0001"}/${figure}/body`]);
            if (found) bodySource = "fallback";
        }
        if (found) body = { asset: found };
    }
    if (!body && defaultBody?.asset) {
        body = defaultBody;
        bodySource = "default";
    }

    let face: string | null = null;
    let faceSource: MvPartSource | null = null;
    if (named && info.face) {
        const own = candidates("face", info.face, "face");
        face = await published(own);
        if (face) faceSource = "video";
        else {
            missing.push(own[0]);
            if (info.face.includes("0000")) face = await published(candidates("face", info.face.split("0000").join("0001"), "face"));
            if (face) faceSource = "fallback";
        }
    }
    if (!face && defaultFace) {
        face = defaultFace;
        faceSource = "default";
    }

    let accessory: MvParts["accessory"] = null;
    let accessorySource: MvPartSource | null = null;
    if (named && info.headOptional) {
        const own = candidates("head_optional", info.headOptional, "optional");
        const found = await published(own);
        if (found) {
            // An accessory hangs from the node named as the last part of its name.
            const attach = info.headOptional.slice(info.headOptional.lastIndexOf("/") + 1);
            accessory = { model: { asset: found, attach }, attach };
            accessorySource = "video";
        } else missing.push(own[0]);
    } else if (defaultAccessory) {
        accessory = defaultAccessory;
        accessorySource = "default";
    }
    return { body, face, accessory, sources: { body: bodySource, face: faceSource, accessory: accessorySource }, missing };
}
