/**
 * Unity's space and the scene's.
 *
 * The scene keeps the space of the models, glTF's: right-handed, the mirror image of Unity's
 * left-handed one along x. Every value that crosses from Unity's data (a clip, a component, a
 * light) into the scene is converted here; nothing else negates a component by hand.
 */
import type * as THREE from "three";

/** A position or a direction of Unity's, in the scene. */
export function setUnityVector(target: THREE.Vector3, x: number, y: number, z: number): THREE.Vector3 {
    return target.set(-x, y, z);
}

/** A rotation of Unity's, in the scene. */
export function setUnityRotation(target: THREE.Quaternion, x: number, y: number, z: number, w: number): THREE.Quaternion {
    return target.set(x, -y, -z, w);
}

/**
 * The rotation of a camera of Unity's, for a camera of the scene: Unity's looks along its +z, the
 * scene's along its -z, half a turn about y apart.
 */
export function setUnityCameraRotation(target: THREE.Quaternion, x: number, y: number, z: number, w: number): THREE.Quaternion {
    // The rotation in the scene, (x, -y, -z, w), times the half turn (0, 1, 0, 0).
    return target.set(z, w, x, y);
}

/** The direction an object of Unity's faces (its +z), for its rotation in the scene. */
export function unityForward(target: THREE.Vector3, rotation: THREE.Quaternion): THREE.Vector3 {
    return target.set(0, 0, 1).applyQuaternion(rotation);
}

/**
 * The y of Unity's Euler angles of a rotation, in degrees from 0 to 360, from the direction it
 * faces in the scene (`unityForward`): the angle about the vertical, from +z towards Unity's +x.
 */
export function unityYaw(forward: THREE.Vector3): number {
    return (Math.atan2(-forward.x, forward.z) * 180 / Math.PI + 360) % 360;
}

/**
 * A matrix of the scene's that takes one space of the scene to another (16 numbers, a column
 * after another), between the same spaces as Unity has them: both turned around along x.
 */
export function setUnityMatrix(out: Float32Array, m: ArrayLike<number>): Float32Array {
    for (let i = 0; i < 16; i++) out[i] = m[i];
    // Turning x around on both sides negates the first row and the first column, and leaves where they meet.
    for (let i = 1; i < 4; i++) {
        out[i] = -m[i];
        out[i * 4] = -m[i * 4];
    }
    return out;
}

/** A matrix of the scene's that takes its world somewhere (a camera's view, or view and projection), for Unity's world. */
export function setFromUnityWorld(out: Float32Array, m: ArrayLike<number>): Float32Array {
    for (let i = 0; i < 16; i++) out[i] = i < 4 ? -m[i] : m[i];
    return out;
}

/** Turns channels of the vertices of a mesh of the scene (positions, normals) around along x, into Unity's space. */
export function toUnityVertices(...channels: Array<THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined>): void {
    for (const channel of channels) {
        if (channel) for (let i = 0; i < channel.count; i++) channel.setX(i, -channel.getX(i));
    }
}
