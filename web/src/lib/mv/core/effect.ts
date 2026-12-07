/**
 * The effects of a video as the game places them (sekai-exporter `docs/spec/music-video-effect.md`;
 * the game's `LiveEffectBehaviour`), as far as that does not depend on the scene.
 *
 * A track of effects (`LiveEffectTrack`) is bound by its name, as the other timelines: to the
 * root of the main camera, a performer, a decoration of the stage or the camera of the screens,
 * and otherwise to the node `Effect` below the root of the video. Each of its clips places the
 * prefab its template names, a scene of the model file, below the bound object, or below the node
 * of the template's `parentNodeName` there (`findEffectParent`). The game builds every instance as
 * the timeline is built, and shows it only while its clip plays: what it shows at a time `t` into
 * the clip is what its particle systems do in `t` seconds from their start, and what its own
 * animation clip says at `t`.
 */
import type { MvTimelineDocument } from "@/types/mv";
import type { MvTimelineClip } from "./timeline.ts";

/** The node the game makes below the root of a video for the effects whose tracks name nothing else. */
export const MV_EFFECT_NODE = "Effect";

/** What a clip of a track of effects places. */
export interface MvEffectTemplate {
    /** The scene of the model file that is the prefab the clip places. */
    readonly scene: number;
    /** The path of the node below the bound object the prefab is placed under; empty for the object itself. */
    readonly parentNodeName: string;
    /** The member of the asset that holds the clip's own animation clip (`clip/<n>`); null for a clip without one. */
    readonly clip: string | null;
}

interface StoredTemplate {
    parentNodeName?: unknown;
    prefab?: { $ref?: unknown } | null;
    clip?: { $ref?: unknown } | null;
}

/**
 * What a clip of a track of effects places; a string where it places nothing the player can:
 * `no prefab` for a template without one, `elsewhere` for a prefab of another bundle, which only
 * clips of muted tracks name.
 */
export function readEffectTemplate(clip: MvTimelineClip, document: MvTimelineDocument): MvEffectTemplate | "no prefab" | "elsewhere" {
    const template = ((clip.asset?.fields ?? {}) as { template?: StoredTemplate }).template ?? {};
    const prefab = template.prefab?.$ref;
    if (prefab == null) return "no prefab";
    const scene = (prefab as { scene?: unknown }).scene;
    if (typeof scene !== "number" || (prefab as { node?: unknown }).node !== undefined) return "elsewhere";
    const at = template.clip?.$ref;
    const member = typeof at === "number" ? (document.objects[at] as { member?: unknown } | undefined)?.member : undefined;
    return {
        scene,
        parentNodeName: typeof template.parentNodeName === "string" ? template.parentNodeName : "",
        clip: typeof member === "string" ? member : null,
    };
}

/** How the nodes of a tree are walked as Unity's transforms are: the children of a node in order, and its name. */
export interface MvNodeTree<T> {
    children(node: T): readonly T[];
    name(node: T): string | undefined;
}

/**
 * The node below `node` that `path` names, as the game finds the node an effect is placed under
 * (`FindChild`); `node` for an empty path, and null where nothing matches. The path is split at
 * `/`. The first segment names a node at any depth, the first in depth-first order; each later
 * segment a child of the node before. The search goes on past a node whose name matches the first
 * segment but whose children do not match the rest, without looking below it for the first again.
 */
export function findEffectParent<T>(node: T, path: string, tree: MvNodeTree<T>): T | null {
    if (path === "") return node;
    const segments = path.split("/");
    const find = (at: T, index: number): T | null => {
        if (index >= segments.length) return at;
        for (const child of tree.children(at)) {
            const found = tree.name(child) === segments[index] ? find(child, index + 1) : index === 0 ? find(child, 0) : null;
            if (found !== null) return found;
        }
        return null;
    };
    return find(node, 0);
}

/**
 * The nodes of an instance whose components the game collects as it builds the instance
 * (`GetComponentsInChildren`): the root, which it searches whether or not it is active, and every
 * node below whose own switch and those of the nodes between it and the root are on. `active`
 * says whether a node's own switch is on, as its prefab stores it.
 */
export function collectedNodes<T>(root: T, tree: Pick<MvNodeTree<T>, "children">, active: (node: T) => boolean): T[] {
    const found: T[] = [];
    const walk = (node: T): void => {
        found.push(node);
        for (const child of tree.children(node)) if (active(child)) walk(child);
    };
    walk(root);
    return found;
}
