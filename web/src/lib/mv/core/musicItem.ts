/**
 * What a performer holds or plays in a video, which the game calls a music item: a guitar, a
 * drum kit with the drummer's chair, a keyboard, a microphone, a paper plane. Each is a prefab of
 * its own (sekai-exporter `docs/spec/music-video-item.md`), which the game puts beside the
 * performers and moves by the tracks of the character timeline alone, never by a bone of a
 * performer (`CharacterNode.SetupAndBindMusicItem`, `Sekai.Core.MusicItemModel`).
 *
 * This is what the game decides of the items without the scene: which items of a video's data it
 * puts up, by which names its tracks find them, and how the script of an item reads the values a
 * video gives it. The item in the scene is `components/musicItem.ts`.
 */
import type { MvCharacterInfo } from "@/types/mv";
import { MV_CLASS_SCRIPT, MvComponentClass, mvInt, mvVector } from "./components.ts";
import type { MvTimelineClip } from "./timeline.ts";

/** The track classes of an item besides its animation and its activation. */
export const MV_TRACK_MUSIC_ITEM_UV_SCROLL = "MusicItemUvScrollTrack";
export const MV_TRACK_MUSIC_ITEM_SCALE_OVERRIDE = "MusicItemScaleOverrideTrack";
export const MV_TRACK_MUSIC_ITEM_OPACITY = "MusicItemOpacityTrack";

/** The shaders the script draws an item with: opaque, and while it is partly seen through (`MusicItemModel.OpaqueShaderName`, `TransparentShaderName`). */
export const MV_MUSIC_ITEM_OPAQUE_SHADER = "Sekai/Live/Character/Toon";
export const MV_MUSIC_ITEM_TRANSPARENT_SHADER = "Sekai/Live/MusicItem/Toon";
/** The shaders an item that keeps its own materials may have beside those two (`AllowedNonDefaultShaderNames`); any other draws as the error shader. */
export const MV_MUSIC_ITEM_OWN_SHADERS: readonly string[] = ["Sekai/Live/Stage/LightMap"];

/**
 * The script the game adds to every item (`Sekai.Core.MusicItemModel`), as far as a clip
 * animates it: how much of the item is seen, from 0 to 1, and whether the script runs at all
 * (`m_Enabled`, the component's `enabled`). Its other fields the game sets itself.
 */
export const MV_MUSIC_ITEM_MODEL = new MvComponentClass(MV_CLASS_SCRIPT, "Assembly-CSharp/Sekai.Core.MusicItemModel", "MusicItemModel", {
    opacity: 1,
    formationId: mvInt(0),
    uvScale: mvVector(1, 1),
    uvOffset: mvVector(0, 0),
});

/** The names the tracks of one item have: the item of entry `index` of the `musicItemInfos` of the position `formation`. */
export interface MvMusicItemTracks {
    /** The animation and the activation of the item, and the scripts' own tracks of it. */
    readonly name: string;
    /** More animation of the item: the game creates the item for a track of either name. */
    readonly mv: string;
    readonly opacity: string;
    readonly uvScroll: string;
    readonly scaleOverride: string;
}

/**
 * The track names of an item. The game counts the positions of `characterInfos` here, inserted
 * performers among them, and not the numbers in the names of the performers' own tracks.
 */
export function musicItemTracks(formation: number, index: number): MvMusicItemTracks {
    const name = `MusicItem${formation}_${index}`;
    return { name, mv: `${name}_MV`, opacity: `${name}_Opacity`, uvScroll: `${name}_UvScroll`, scaleOverride: `${name}_ScaleOverride` };
}

/** One item the game puts up for a video. */
export interface MvMusicItemEntry {
    /** The position of the performer it is set up for, and its entry among the performer's items. */
    readonly formation: number;
    readonly index: number;
    /** The item's prefab (`live_pv/model/music_item/<id>`). */
    readonly id: number;
    /** Whether the item keeps the materials of its prefab, and is drawn with their shaders. */
    readonly ownShaders: boolean;
    readonly tracks: MvMusicItemTracks;
    /** Whether a timeline has a track of the item's own name: only then do the tracks of its script find it, as the game binds them. */
    readonly named: boolean;
}

/**
 * The items of a video: for every entry of the `musicItemInfos` of every position `performers`
 * has (its position among `characterInfos` and the entry of the video's data for it), the item
 * the game creates, as long as a timeline has a track of its name or of its `_MV` name
 * (`trackNames`). Two positions with the same item each have their own.
 */
export function musicItemEntries(performers: Iterable<{ readonly formation: number; readonly info: MvCharacterInfo }>, trackNames: ReadonlySet<string>): MvMusicItemEntry[] {
    const entries: MvMusicItemEntry[] = [];
    for (const { formation, info } of performers) {
        (info.musicItemInfos ?? []).forEach((item, index) => {
            const tracks = musicItemTracks(formation, index);
            if (!trackNames.has(tracks.name) && !trackNames.has(tracks.mv)) return;
            if (!Number.isInteger(item?.id) || item.id < 0) return;
            entries.push({ formation, index, id: item.id, ownShaders: !!item.useNonDefaultShader, tracks, named: trackNames.has(tracks.name) });
        });
    }
    return entries.sort((a, b) => a.formation - b.formation || a.index - b.index);
}

/** Which tracks find the items put up, by the tracks' names. */
export interface MvMusicItemRoutes<T> {
    /** The item's game object, for the animation and the activation tracks of its name and of its `_MV` name. */
    readonly objects: ReadonlyMap<string, T>;
    /**
     * The item's script, for the tracks that scroll and scale it: only where a timeline has a track
     * of the item's own name, as the game binds the script with that track alone (CharacterNode.cs:271-284).
     */
    readonly scripts: ReadonlyMap<string, T>;
}

/** The routes of the tracks of `items` to them; the first item of a name keeps it. */
export function musicItemRoutes<T extends { readonly entry: MvMusicItemEntry }>(items: Iterable<T>): MvMusicItemRoutes<T> {
    const objects = new Map<string, T>(), scripts = new Map<string, T>();
    for (const item of items) {
        const { tracks, named } = item.entry;
        for (const name of [tracks.name, tracks.mv]) if (!objects.has(name)) objects.set(name, item);
        if (named) for (const name of [tracks.uvScroll, tracks.scaleOverride]) if (!scripts.has(name)) scripts.set(name, item);
    }
    return { objects, scripts };
}

const MUSIC_ITEM_TRACK = /^MusicItem\d+_\d+(?:_|$)/;

/** Whether a track is one of an item's: where the item is not put up, it finds nothing and is left out, as the game leaves it. */
export function isMusicItemTrack(name: string): boolean {
    return MUSIC_ITEM_TRACK.test(name);
}

/** The directory of the prefab of item `id` in a published version, and the name of its asset. */
export function mvMusicItemDirectory(id: number): string {
    return `live_pv/model/music_item/${String(id).padStart(4, "0")}/`;
}

export function mvMusicItemAsset(id: number): string {
    return `${mvMusicItemDirectory(id)}item`;
}

/** How the script draws an item: not at all, opaque, or partly seen through. */
export type MvMusicItemLook = "hidden" | "opaque" | "transparent";

/**
 * How the script draws an item of opacity `opacity` (`MusicItemModel.UpdateMaterial`): an item
 * whose meshes the game hides, or of no opacity, is not drawn, one of full opacity is opaque.
 */
export function musicItemLook(opacity: number, meshVisible = true): MvMusicItemLook {
    if (!meshVisible || !(opacity > 0)) return "hidden";
    return opacity < 1 ? "transparent" : "opaque";
}

/** The single-precision numbers the game's scripts work out. */
const f = Math.fround;
const MIN_OVERRIDE_HEIGHT = f(1.5);

/**
 * The scale a scale-override clip of `scale` gives the `Position` node of an item set up for a
 * performer `height` metres tall (`MusicItemModel.ApplyScaleOverride`): the clip's scale for a
 * performer of 1.5 metres or more, and as much less for a shorter one.
 */
export function musicItemOverrideScale(height: number, scale: number): number {
    const h = f(height);
    return f(h * f(f(scale) / Math.max(h, MIN_OVERRIDE_HEIGHT)));
}

/** What the name of a part of a keyboard has where the game lifts it rather than moves it (`KeyboardAdjuster.KEYBOARD_BOTTOM_PARTS_KEYWORD`). */
const KEYBOARD_BOTTOM = "bottom";

/**
 * Where a part of a keyboard goes for a performer lifted by `heel` (`KeyboardAdjuster.AdjustHeelOffset`):
 * a part whose name has `bottom` in it rises by up to 3 centimetres as the lift grows, any other
 * moves along its x axis by the lift. `position` is the part's own, in Unity's coordinates.
 */
export function keyboardAdjusted(name: string, position: readonly [number, number, number], heel: number): [number, number, number] {
    const [x, y, z] = position.map(f);
    if (name.includes(KEYBOARD_BOTTOM)) return [x, f(f(f(0.03) / f(f(Math.exp(f(f(heel) * -50))) + 1)) + y), z];
    return [f(x + f(heel)), y, z];
}

/** The script of a keyboard's parts that the game moves for the lift of the performer. */
export const MV_KEYBOARD_ADJUSTER = "Assembly-CSharp/Sekai.Core.KeyboardAdjuster";

/** What a clip of an item's UV-scroll track gives the main texture of its materials. */
export interface MvMusicItemUvScroll {
    readonly scale: readonly [number, number];
    readonly offset: readonly [number, number];
}

const pair = (value: unknown, fallback: number): [number, number] => {
    const v = (value ?? {}) as { x?: unknown; y?: unknown };
    return [typeof v.x === "number" ? v.x : fallback, typeof v.y === "number" ? v.y : fallback];
};

/** Reads a clip of a UV-scroll track (`MusicItemUvScrollClip`); one of another class gives the texture as it is stored. */
export function readMusicItemUvScroll(clip: MvTimelineClip): MvMusicItemUvScroll {
    const fields = clip.assetClass === "MusicItemUvScrollClip" ? clip.asset?.fields ?? {} : {};
    return { scale: pair(fields.uvScale, 1), offset: pair(fields.uvOffset, 0) };
}

/** Reads the scale of a clip of a scale-override track (`MusicItemScaleOverrideClip`); null for a clip of another class. */
export function readMusicItemScaleOverride(clip: MvTimelineClip): number | null {
    if (clip.assetClass !== "MusicItemScaleOverrideClip") return null;
    const scale = clip.asset?.fields?.scale;
    return typeof scale === "number" ? scale : 1.5;
}
