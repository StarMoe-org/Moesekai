/**
 * What a video hangs before its camera (sekai-exporter `docs/spec/music-video-camera-decoration.md`):
 * frames, overlays and other models that stay on the picture while the camera moves.
 *
 * The game instantiates the model as `CameraDecoration` and adds the script
 * `Sekai.CameraDecoration` to it, which makes it a child of the main camera, 0.15 before it, not
 * turned and not scaled. After all animation of a frame the script scales it on every axis by
 * 0.15 times the tangent of half the camera's vertical field of view: that of a picture of 16 to
 * 9 where the picture is narrower, and the camera's field of view was widened for it
 * (`invertVerticalFieldOfView`). From -1 to 1 along its y axis, the model then covers the height
 * of a picture of 16 to 9, whatever the camera's field of view.
 *
 * The tracks named `CameraDecoration`, in the stage's timeline, animate the model where its root
 * has an animator, and a few switch the script off and on: while it is off the model keeps the
 * scale it had. The scripts the model stores are those of a stage (`components/stage.ts`); one
 * model of the game stores another `Sekai.CameraDecoration` on its root, which scales it the same
 * way, and which the tracks then switch in place of the game's.
 *
 * The game draws the model on a layer of its own, which the cameras of the scene leave out, over
 * the picture after its post-processing (`MvOverlay` in `renderer.ts`).
 */
import type * as THREE from "three";
import { MvRig, mvModelRig } from "../binding.ts";
import { invertVerticalFieldOfView } from "../core/camera.ts";
import type { MvComponent } from "../core/components.ts";
import { MV_CAMERA_DECORATION } from "../core/scripts.ts";
import { MV_VIEW_MAIN } from "../core/view.ts";
import { nameGameObject } from "../hierarchy.ts";
import type { MvScenery } from "../scenery.ts";
import { setUnityVector } from "../space.ts";
import type { MvStageScripts } from "./stage.ts";

/** The name the game gives the model, which its tracks name. */
export const MV_CAMERA_DECORATION_NAME = "CameraDecoration";

const f = Math.fround;
/** How far before the camera the model hangs (`Distance`). */
const DISTANCE = f(0.15);
/** Degrees to radians, as the game works it out in single precision. */
const RADIANS = f(f(Math.PI) / 180);

/** What a video hangs before its camera, in the scene. */
export class MvCameraDecoration {
    readonly model: MvScenery;
    /** The scripts the model stores. */
    readonly scripts: MvStageScripts;
    /** The object the tracks of its name animate; null where its root has no animator, and they move nothing. */
    readonly rig: MvRig | null;
    /** The scripts that scale the model: any the model stores on its root, and the game's. */
    private readonly scalers: readonly MvComponent[];

    /** Hangs `model`, with its scripts `scripts`, before the camera that stands on `camera`, a node of Unity's sense of forward. */
    constructor(model: MvScenery, scripts: MvStageScripts, camera: THREE.Object3D) {
        this.model = model;
        this.scripts = scripts;
        const own = MV_CAMERA_DECORATION.create();
        const stored = scripts.attached.filter(({ path, component }) => path === "" && component.type === MV_CAMERA_DECORATION).map(({ component }) => component);
        this.scalers = [...stored, own];
        camera.add(model.group);
        const root = model.root;
        // The name the game gives it: effects find it by it.
        nameGameObject(root, MV_CAMERA_DECORATION_NAME);
        setUnityVector(root.position, 0, 0, DISTANCE);
        root.quaternion.identity();
        root.scale.setScalar(1);
        if (model.animated) {
            const rig = mvModelRig(MV_CAMERA_DECORATION_NAME, model);
            for (const { path, component } of scripts.attached) rig.attach(path, component);
            // After those the model stores: a track switches the first on the root.
            rig.attach("", own);
            this.rig = rig;
        } else {
            this.rig = null;
        }
    }

    /**
     * What the script does after all animation of a frame, once the camera has its field of view
     * `fieldOfView`, in degrees, for a picture `aspect` wide to 1 high: scales the model. The
     * world matrices of the camera must be current; those of the model are brought up to date.
     */
    lateUpdate(fieldOfView: number, aspect: number): void {
        const root = this.model.root;
        if (this.model.group.visible && root.visible && this.scalers.some(script => script.enabled)) {
            const half = f(f(f(invertVerticalFieldOfView(fieldOfView, aspect)) * 0.5) * RADIANS);
            root.scale.setScalar(f(f(Math.tan(half)) * DISTANCE));
        }
        root.updateMatrixWorld(true);
    }

    /** Poses the model for the picture (`MvScenery.pose`). The world matrices of the scene must be current. */
    pose(): void {
        this.model.pose(MV_VIEW_MAIN);
    }

    dispose(): void {
        this.model.dispose();
    }
}
