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
