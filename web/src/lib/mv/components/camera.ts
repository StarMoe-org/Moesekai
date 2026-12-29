/**
 * The main camera of a video, as the game's prefab has it (`core/common/camera/maincamera_mv`):
 *
 *     MainCamera        the animated object; lifted for the performer the camera follows
 *       mainCam         where the camera stands and looks
 *         Camera        the camera itself
 *         CamParam      not drawn: its position along z is the field of view in hundreds of
 *                       degrees, and its scale along x the distance of the focus
 *
 * Each frame, after the animation, the game's scripts set the camera's field of view from
 * `CamParam`, for the shape of the picture, and lift the root (`core/camera.ts`).
 */
import * as THREE from "three";
import { cameraLift, verticalFieldOfView, type MvCameraPerformers } from "../core/camera.ts";
import type { MvComponent } from "../core/components.ts";
import { MV_CAMERA, MV_CAMERA_ADJUSTMENT, MV_POST_EFFECT } from "../core/scripts.ts";
import { MvRig } from "../binding.ts";
import { nameGameObject } from "../hierarchy.ts";
import { setUnityCameraRotation, setUnityRotation, setUnityVector } from "../space.ts";

/** The name of the main camera's tracks. */
export const MV_MAIN_CAMERA = "MainCamera";

const NEAR = MV_CAMERA.index("near clip plane");
const FAR = MV_CAMERA.index("far clip plane");
const DEFAULT_HEIGHT = MV_CAMERA_ADJUSTMENT.index("defaultHeight");
const SECOND_DEFAULT_HEIGHT = MV_CAMERA_ADJUSTMENT.index("secondDefaultHeight");
const TARGET = MV_CAMERA_ADJUSTMENT.index("target");
const SECOND_TARGET = MV_CAMERA_ADJUSTMENT.index("secondTarget");
const TARGET_LERP = MV_CAMERA_ADJUSTMENT.index("targetLerp");

export const NO_PERFORMERS: MvCameraPerformers = { heights: [], heelOffsets: [], defaultHeelOffsets: [] };

/** How high a camera's root is lifted by its `CameraAdjustment`, `adjustment`, for the performers it knows of. */
export function adjustmentLift(adjustment: MvComponent, performers: MvCameraPerformers): number {
    const values = adjustment.values;
    return cameraLift({
        defaultHeight: values[DEFAULT_HEIGHT], secondDefaultHeight: values[SECOND_DEFAULT_HEIGHT],
        target: values[TARGET], secondTarget: values[SECOND_TARGET], targetLerp: values[TARGET_LERP],
    }, performers);
}

export class MvCameraRig {
    readonly rig: MvRig;
    /** The root of the rig in the scene. */
    readonly root = new THREE.Group();
    /** Where the camera stands and looks (`mainCam`): what of a stage follows the camera follows this. */
    readonly stand = new THREE.Group();
    /** The node the game's camera sits on, with Unity's sense of forward: what a light that follows the screen reads. */
    readonly node = new THREE.Group();
    /** The camera the frame is seen through. */
    readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 500);
    /** What the lifting of the camera knows of the performers. */
    performers: MvCameraPerformers = NO_PERFORMERS;
    private readonly parameters = new THREE.Group();
    private readonly lens: MvComponent;
    private readonly adjustment: MvComponent;

    constructor() {
        const stand = this.stand;
        // The prefab's own pose: what shows while no clip plays.
        setUnityVector(stand.position, 1.8, 1, 6);
        setUnityRotation(stand.quaternion, 0.041145265, -0.9722155, 0.038579978, 0.227191);
        setUnityVector(this.parameters.position, 0, 0, 0.5);
        this.parameters.scale.set(1, 1, 35);
        setUnityCameraRotation(this.camera.quaternion, 0, 0, 0, 1);
        this.node.add(this.camera);
        stand.add(this.node, this.parameters);
        this.root.add(stand);
        nameGameObject(this.root, MV_MAIN_CAMERA);
        nameGameObject(stand, "mainCam");
        nameGameObject(this.node, "Camera");
        nameGameObject(this.parameters, "CamParam");

        this.rig = new MvRig(MV_MAIN_CAMERA, this.root);
        this.rig.node("mainCam", stand);
        this.rig.node("mainCam/Camera", this.node);
        this.rig.node("mainCam/CamParam", this.parameters);
        this.adjustment = this.rig.attach("", MV_CAMERA_ADJUSTMENT.create());
        this.lens = this.rig.attach("mainCam/Camera", MV_CAMERA.create());
        this.rig.attach("mainCam/Camera", MV_POST_EFFECT.create());
    }

    /** The distance the camera focuses at, in metres. */
    get focusDistance(): number {
        return this.parameters.scale.x;
    }

    /**
     * What the game's scripts do to the camera after the animation of a frame; `aspect` is the
     * width of the picture over its height. The matrices of the rig are brought up to date.
     */
    lateUpdate(aspect: number): void {
        if (this.adjustment.enabled) this.root.position.y = adjustmentLift(this.adjustment, this.performers);
        const camera = this.camera;
        camera.fov = verticalFieldOfView(this.parameters.position.z * 100, aspect);
        camera.aspect = aspect;
        camera.near = this.lens.values[NEAR];
        camera.far = this.lens.values[FAR];
        camera.updateProjectionMatrix();
        this.root.updateMatrixWorld(true);
    }
}
