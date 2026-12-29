/**
 * The game objects of the scene as Unity has them, for what the game finds by name below an
 * object (`core/effect.ts`). A node of a model file is one, named in its `extras`; so is an object
 * the player makes for one of the game's and names as the game does (`nameGameObject`). The other
 * objects the player adds around them are not, and their children count as their parent's.
 */
import type * as THREE from "three";
import type { MvNodeTree } from "./core/effect.ts";

const nameOf = (object: THREE.Object3D): string | undefined => (object.userData as { name?: string }).name;

/** The game objects of the scene, walked as Unity's transforms are. */
export const MV_SCENE_TREE: MvNodeTree<THREE.Object3D> = {
    children(node) {
        const found: THREE.Object3D[] = [];
        const add = (object: THREE.Object3D): void => {
            for (const child of object.children) {
                if (nameOf(child) === undefined) add(child);
                else found.push(child);
            }
        };
        add(node);
        return found;
    },
    name: nameOf,
};

/** Gives an object the player makes the name the game gives its game object. */
export function nameGameObject(object: THREE.Object3D, name: string): void {
    (object.userData as { name?: string }).name = name;
}

/** Whether `object` is `node` or hangs from it. */
export function mvWithin(object: THREE.Object3D, node: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = object; at; at = at.parent) if (at === node) return true;
    return false;
}

/**
 * The game objects below `root` by their paths, as the game's documents name them: the names from
 * below `root` down, joined by `/`; of two of one path, the first.
 */
export function mvNodePaths(root: THREE.Object3D): Map<string, THREE.Object3D> {
    const paths = new Map<string, THREE.Object3D>();
    const walk = (object: THREE.Object3D, prefix: string): void => {
        for (const child of object.children) {
            const childName = nameOf(child);
            if (childName === undefined) {
                walk(child, prefix);
                continue;
            }
            const path = prefix ? `${prefix}/${childName}` : childName;
            if (!paths.has(path)) paths.set(path, child);
            walk(child, path);
        }
    };
    walk(root, "");
    return paths;
}
