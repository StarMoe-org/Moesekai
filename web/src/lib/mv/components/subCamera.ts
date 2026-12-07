/**
 * The camera of the stage's screens, as the game's prefab has it (`core/common/camera/subcamera`):
 *
 *     SubCamera         the animated object; lifted for the performer the camera follows
 *       subCam          where the camera stands
 *         Camera        the camera itself, and its script (`SubCamera`)
 *         target        what the camera turns to, where its script says so
 *         CamParam      not drawn: its position along z is the field of view in hundreds of
 *                       degrees, where its script says so
 *
 * A video has one where its data asks for it, and the camera draws, before the picture, what a
 * screen of the stage then shows (`components/stage.ts`): the stage and the performers as the
 * picture has them, but seen from elsewhere and without post-processing, on a light blue ground.
 *
 * Each frame, after the animation, the game's scripts lift the root as the main camera's are
 * (`core/camera.ts`), turn the camera to its target and take its field of view from `CamParam`,
 * as its script says; unlike the main camera's, the field of view is not made to suit the shape
 * of the picture. The game leaves the camera turned and its field of view as they were when its
 * script stops saying so; the player gives the camera back what the animation gives it, so that
 * a frame is drawn the same whichever frame came before.
 *
 * Its script may also have it draw the performers side by side, one for each screen. The player
 * does not draw that (`manyCharacters`).
 */
import * as THREE from "three";
import { mvFlag, type MvComponent } from "../core/components.ts";
import type { MvCameraPerformers } from "../core/camera.ts";
import { MV_CAMERA, MV_CAMERA_ADJUSTMENT, MV_SUB_CAMERA } from "../core/scripts.ts";
import { MvRig } from "../binding.ts";
import { nameGameObject } from "../hierarchy.ts";
import { setUnityCameraRotation, setUnityVector } from "../space.ts";
import { NO_PERFORMERS, adjustmentLift } from "./camera.ts";

/** The name of the sub camera's tracks. */
export const MV_SUB_CAMERA_NAME = "SubCamera";
/** The colour the camera clears its picture to: the prefab's light blue, as it is (the game does not work in linear colours). */
export const MV_SUB_CAMERA_BACKGROUND: readonly [number, number, number] = [0.7294118, 0.8666667, 1];

const FIELD_OF_VIEW = MV_CAMERA.index("field of view");
const NEAR = MV_CAMERA.index("near clip plane");
const FAR = MV_CAMERA.index("far clip plane");
const ACTIVE_TARGET = MV_SUB_CAMERA.index("activeTarget");
const USE_CAMERA_PARAM = MV_SUB_CAMERA.index("useCameraParam");
const MANY_CHARACTERS = MV_SUB_CAMERA.index("isRenderManyCharacter");

export class MvSubCameraRig {
    readonly rig: MvRig;
    /** The root of the rig in the scene. */
    readonly root = new THREE.Group();
    /** The camera the screens' picture is seen through. */
    readonly camera = new THREE.PerspectiveCamera(30, 2, 0.01, 1000);
    /** What the lifting of the camera knows of the performers. */
    performers: MvCameraPerformers = NO_PERFORMERS;
    private readonly stand = new THREE.Group();
    /** The node the game's camera sits on (`subCam/Camera`), as the animation leaves it. */
    private readonly node = new THREE.Group();
    /** Below it, what the script turns to the target, which the camera hangs from. */
    private readonly turn = new THREE.Group();
    private readonly target = new THREE.Group();
    private readonly parameters = new THREE.Group();
    private readonly lens: MvComponent;
    private readonly script: MvComponent;
    private readonly adjustment: MvComponent;
    private readonly aim = new THREE.Vector3();

    constructor() {
        // The prefab's own pose: everything where its parent is, but the field of view on `CamParam`.
        setUnityVector(this.parameters.position, 0, 0, 0.35);
        setUnityCameraRotation(this.camera.quaternion, 0, 0, 0, 1);
        this.turn.add(this.camera);
        this.node.add(this.turn);
        this.stand.add(this.node, this.target, this.parameters);
        this.root.add(this.stand);
        // What hangs from the game's camera turns with it: the node it is turned on stands for it.
        nameGameObject(this.root, MV_SUB_CAMERA_NAME);
        nameGameObject(this.stand, "subCam");
        nameGameObject(this.turn, "Camera");
        nameGameObject(this.target, "target");
        nameGameObject(this.parameters, "CamParam");

        this.rig = new MvRig(MV_SUB_CAMERA_NAME, this.root);
        this.rig.node("subCam", this.stand);
        this.rig.node("subCam/Camera", this.node);
        this.rig.node("subCam/target", this.target);
        this.rig.node("subCam/CamParam", this.parameters);
        this.adjustment = this.rig.attach("", MV_CAMERA_ADJUSTMENT.create());
        this.lens = this.rig.attach("subCam/Camera", MV_CAMERA.create());
        // The prefab's lens, which is not the main camera's.
        this.lens.values[FIELD_OF_VIEW] = 30;
        this.lens.values[NEAR] = 0.01;
        this.lens.values[FAR] = 1000;
        this.script = this.rig.attach("subCam/Camera", MV_SUB_CAMERA.create());
    }

    /** Whether the camera's script has it draw the performers side by side, one for each screen. */
    get manyCharacters(): boolean {
        return mvFlag(this.script.values[MANY_CHARACTERS]);
    }

    /**
     * What the game's scripts do to the camera after the animation of a frame; `aspect` is the
     * width of its picture over its height. The matrices of the rig are brought up to date.
     */
    lateUpdate(aspect: number): void {
        if (this.adjustment.enabled) this.root.position.y = adjustmentLift(this.adjustment, this.performers);
        const script = this.script, values = script.values;
        let fieldOfView = this.lens.values[FIELD_OF_VIEW];
        this.turn.quaternion.identity();
        if (script.enabled) {
            if (mvFlag(values[ACTIVE_TARGET])) {
                this.root.updateMatrixWorld(true);
                // Unity's `LookAt` with the world's up: the camera's forward to the target, its up as near the world's as that allows.
                this.turn.lookAt(this.target.getWorldPosition(this.aim));
            }
            if (mvFlag(values[USE_CAMERA_PARAM])) fieldOfView = this.parameters.position.z * 100;
        }
        const camera = this.camera;
        camera.fov = fieldOfView;
        camera.aspect = aspect;
        camera.near = this.lens.values[NEAR];
        camera.far = this.lens.values[FAR];
        camera.updateProjectionMatrix();
        this.root.updateMatrixWorld(true);
    }
}
