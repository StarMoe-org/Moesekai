/**
 * The 3D costume stage: one character on a round platform, with its costume shop motion. The
 * character is put together as `assembly.ts` describes.
 *
 * The renderer is transparent: the page paints the background. Rendering stops while the stage
 * is off screen or the tab is hidden.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type {
    Costume3dFile, Costume3dOptionalTransformDocument, Costume3dPartModel, StageLoad,
} from "@/types/costume3d";
import type { Costume3dPublication } from "./publication";
import { HAIR_NODES, loadPart, type Part } from "./assembly";
import { addOutlines, dress, type ColorTextures, type DressTextureOverrides } from "./materials";
import { bindClip, clipOf, MotionPlayer, rigOf, type Clip, type ClipPair, type MotionPhase } from "./motion";
import { Costume3dPhysics, pinned, resolverFor, type PhysicsSource } from "./physics";
import {
    applySplitPosXSubmeshThree,
    classifyMaterialKind,
    DEFAULT_HAIR_SWAP_TWEAKS,
    extractMeshFromThree,
    findRoleNode,
    HairSwapRuntime,
    isAccPartNodeName,
    isHairPartNodeName,
    prefabRootOf,
    prefabTopChild,
    rgbaToThreeTexture,
    runHairSwapPipeline,
    threeTextureToRgba,
    type HairSwapTweaks,
} from "./hairSwap";

const STAGE_RADIUS = 0.5;
const STAGE_HEIGHT = 0.04;
/** Full body from slightly above, so the platform reads as a round stage. */
const BODY_VIEW = { target: new THREE.Vector3(0, 0.5, 0), from: new THREE.Vector3(0.32, 0.36, 1).normalize(), distance: 3.1 };
/** Textures kept for later looks; beyond this, those the current look does not use are released. */
const TEXTURE_CACHE_LIMIT = 160;
/** The clips of the costume screen, by their name in the role document. */
const CLIPS = ["motion", "face", "motion_loop", "face_loop"] as const;

function canvasTexture(draw: (g: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void, width: number, height = width): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d");
    if (g) draw(g, canvas);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function radialTexture(stops: Array<[number, string]>, size = 256): THREE.CanvasTexture {
    return canvasTexture(g => {
        const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (const [at, color] of stops) gradient.addColorStop(at, color);
        g.fillStyle = gradient;
        g.fillRect(0, 0, size, size);
    }, size);
}

/** The platform top: matte, faint concentric rings and a bright rim. Unlit, so the shading is painted in. */
function platformTopTexture(size = 1024): THREE.CanvasTexture {
    const texture = canvasTexture(g => {
        const c = size / 2;
        const fill = g.createRadialGradient(c, c * 0.92, 0, c, c, c);
        fill.addColorStop(0, "#ffffff");
        fill.addColorStop(0.7, "#f3f4f7");
        fill.addColorStop(1, "#e4e6eb");
        g.fillStyle = fill;
        g.fillRect(0, 0, size, size);
        const ring = (r: number, width: number, color: string) => {
            g.beginPath();
            g.arc(c, c, r * c, 0, Math.PI * 2);
            g.lineWidth = width;
            g.strokeStyle = color;
            g.stroke();
        };
        for (const r of [0.28, 0.46, 0.64]) ring(r, 2, "rgba(120, 128, 145, 0.10)");
        ring(0.82, 3, "rgba(120, 128, 145, 0.16)");
        ring(0.955, 6, "rgba(255, 255, 255, 0.95)");
        ring(0.985, 4, "rgba(150, 156, 170, 0.35)");
    }, size);
    texture.anisotropy = 8;
    return texture;
}

function platformSideTexture(): THREE.CanvasTexture {
    return canvasTexture(g => {
        const fill = g.createLinearGradient(0, 0, 0, 64);
        fill.addColorStop(0, "#f7f8fa");
        fill.addColorStop(0.15, "#d9dce3");
        fill.addColorStop(1, "#a9aeb9");
        g.fillStyle = fill;
        g.fillRect(0, 0, 4, 64);
    }, 4, 64);
}

/** Face onto body (see `assembly.ts`); when `moveExtraNodes` is false, target hair bones stay behind. */
function attachFace(body: THREE.Object3D, face: THREE.Object3D, moveExtraNodes = true): number {
    const bodyNodes = new Map<string, THREE.Object3D>();
    body.traverse(object => { if (object !== body && !bodyNodes.has(object.name)) bodyNodes.set(object.name, object); });
    const fallbackHead = (bodyNodes.get("Head") as THREE.Bone | undefined) ?? null;
    face.traverse(object => {
        const mesh = object as THREE.SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const bones = mesh.skeleton.bones.map(bone => (bodyNodes.get(bone.name) as THREE.Bone | undefined) ?? (moveExtraNodes ? bone : fallbackHead ?? bone));
        mesh.bind(new THREE.Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix);
    });
    if (!moveExtraNodes) return 0;
    const moves: Array<[THREE.Object3D, THREE.Object3D]> = [];
    face.traverse(object => {
        if (object === face || bodyNodes.has(object.name) || !object.parent || object.parent === face || (object as THREE.Mesh).isMesh) return;
        const target = bodyNodes.get(object.parent.name);
        if (target) moves.push([object, target]);
    });
    for (const [node, target] of moves) target.add(node);
    return moves.length;
}

/** Returns true if `node` is `ancestor` or nested beneath it. */
function isInSubtree(node: THREE.Object3D, ancestor: THREE.Object3D | null): boolean {
    if (!ancestor) return false;
    for (let cur: THREE.Object3D | null = node; cur; cur = cur.parent) {
        if (cur === ancestor) return true;
    }
    return false;
}

/** Extracts Unity `faceId` (e.g. `"01/0001"`) from a canonical face asset name. */
export function faceIdFromAsset(assetName: string | null | undefined): string | null {
    if (!assetName) return null;
    const match = /\/face\/([^/]+\/[^/]+)\//.exec(assetName);
    if (!match) return null;
    return match[1].replace(/_head_(?:all|front|back)$/i, "");
}

/** Resolves a `component-documents` relative node path (`""` = root, `"A/B"` = child) under `root`. */
function resolveNodePath(root: THREE.Object3D, path: string): THREE.Object3D | null {
    if (!path) return root;
    let current: THREE.Object3D | null = root;
    for (const segment of path.split("/")) {
        if (!current) return null;
        current = current.children.find(child => child.name === segment) ?? null;
    }
    return current;
}

/** Applies a `costume-optional-transform` document's Unity LH local transform in Three.js glTF RH space. */
function applyOptionalTransform(
    accessoryScene: THREE.Object3D,
    doc: Costume3dOptionalTransformDocument | null,
    faceId: string | null,
): void {
    if (!doc || !faceId) return;
    const prefabRoot = accessoryScene.getObjectByName("optional") ?? accessoryScene.children[0] ?? accessoryScene;
    const deg2rad = Math.PI / 180;
    for (const ctrl of doc.controllers) {
        if (!ctrl.enabled) continue;
        const entry = ctrl.transforms[faceId];
        if (!entry) continue;
        const target = resolveNodePath(prefabRoot, ctrl.node);
        if (!target) continue;
        // Unity LH -> glTF RH mirror across X: pos (-x, y, z), quat (x, -y, -z, w) from Unity ZXY (= Three intrinsic YXZ).
        target.position.set(-entry.pos[0], entry.pos[1], entry.pos[2]);
        const eulerUnity = new THREE.Euler(entry.rot[0] * deg2rad, entry.rot[1] * deg2rad, entry.rot[2] * deg2rad, "YXZ");
        const qUnity = new THREE.Quaternion().setFromEuler(eulerUnity);
        target.quaternion.set(qUnity.x, -qUnity.y, -qUnity.z, qUnity.w);
        target.scale.set(Math.abs(entry.scale[0]), Math.abs(entry.scale[1]), Math.abs(entry.scale[2]));
    }
}

/** Takes the meshes off `model` that `drop` selects, before materials or outlines are added. */
function removeMeshes(model: THREE.Object3D, drop: (mesh: THREE.Mesh) => boolean): void {
    const meshes: THREE.Mesh[] = [];
    model.traverse(object => {
        if ((object as THREE.Mesh).isMesh && drop(object as THREE.Mesh)) {
            meshes.push(object as THREE.Mesh);
        }
    });
    for (const mesh of meshes) {
        mesh.removeFromParent();
        disposeGroup(mesh);
    }
}

function disposeGroup(group: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    group.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (!mesh.userData.isOutline && !mesh.userData.isSplitPosX) geometries.add(mesh.geometry);
        else if (mesh.userData.isSplitPosX) mesh.geometry.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.dispose();
    });
    for (const geom of geometries) geom.dispose();
}
export interface StageLoadOptions {
    signal?: AbortSignal;
    /** Parts done out of parts to fetch (models, colour textures, motion). */
    onProgress?: (done: number, total: number) => void;
}

export class Costume3dStageAbortedError extends Error {
    constructor() {
        super("costume3d_stage_aborted");
    }
}

export interface Costume3dStageOptions {
    /** Start paused on the first frame of the loop (reduced motion). */
    still?: boolean;
    /** The browser took the graphics away and has not given them back: only a new stage helps. */
    onContextLost?: () => void;
    /** They are back after all. */
    onContextRestored?: () => void;
}

/** Usually the graphics are back within a second. */
const CONTEXT_WAIT_MS = 3000;

export class Costume3dStage {
    readonly canvas: HTMLCanvasElement;
    private readonly host: HTMLElement;
    private readonly renderer: THREE.WebGLRenderer;
    private readonly scene = new THREE.Scene();
    private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.01, 50);
    private readonly controls: OrbitControls;
    private readonly platformTop: THREE.MeshBasicMaterial;
    private readonly platformSide: THREE.MeshBasicMaterial;
    private readonly stageObjects: THREE.Object3D[] = [];
    private readonly player = new MotionPlayer();
    private readonly clock = new THREE.Clock();
    private readonly textures = new Map<string, Promise<THREE.Texture | null>>();
    private readonly clips = new Map<string, Promise<Clip | null>>();
    private readonly resizeObserver: ResizeObserver;
    private readonly intersectionObserver: IntersectionObserver;
    private current: {
        group: THREE.Group;
        key: string;
        physics: Costume3dPhysics | null;
        hairRuntime: HairSwapRuntime | null;
        ownedTextures: THREE.Texture[];
    } | null = null;
    private onScreen = true;
    private disposed = false;
    private drawsFrames = false;
    private size = { width: 0, height: 0 };
    private contextTimer: ReturnType<typeof setTimeout> | undefined;
    private readonly options: Costume3dStageOptions;
    playing: boolean;
    outlines = true;

    constructor(host: HTMLElement, options: Costume3dStageOptions = {}) {
        this.host = host;
        this.options = options;
        this.playing = !options.still;
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setClearColor(0x000000, 0);
        this.canvas = this.renderer.domElement;
        this.canvas.style.display = "block";
        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        this.canvas.style.touchAction = "none";
        host.prepend(this.canvas);

        this.controls = new OrbitControls(this.camera, this.canvas);
        this.controls.enableDamping = true;
        this.controls.enablePan = false;
        this.controls.minDistance = 0.3;
        this.controls.maxDistance = 6;
        this.controls.autoRotateSpeed = 1.5;
        // Never below the horizon: the platform is not meant to be seen from underneath.
        this.controls.minPolarAngle = 0.15;
        this.controls.maxPolarAngle = Math.PI / 2 - 0.02;

        this.platformTop = new THREE.MeshBasicMaterial({ map: platformTopTexture() });
        this.platformSide = new THREE.MeshBasicMaterial({ map: platformSideTexture() });
        const platform = new THREE.Mesh(
            new THREE.CylinderGeometry(STAGE_RADIUS, STAGE_RADIUS * 1.015, STAGE_HEIGHT, 128, 1),
            [this.platformSide, this.platformTop, this.platformSide],
        );
        platform.position.y = STAGE_HEIGHT / 2;
        const shadow = (strength: number) => new THREE.MeshBasicMaterial({
            map: radialTexture([[0, `rgba(20, 24, 32, ${strength})`], [0.55, `rgba(20, 24, 32, ${strength * 0.45})`], [1, "rgba(20, 24, 32, 0)"]]),
            transparent: true,
            depthWrite: false,
        });
        const groundShadow = new THREE.Mesh(new THREE.PlaneGeometry(STAGE_RADIUS * 3, STAGE_RADIUS * 3), shadow(0.28));
        groundShadow.rotation.x = -Math.PI / 2;
        groundShadow.position.y = 0.0005;
        const feetShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), shadow(0.32));
        feetShadow.rotation.x = -Math.PI / 2;
        feetShadow.position.y = STAGE_HEIGHT + 0.0005;
        feetShadow.renderOrder = 1;
        this.stageObjects.push(platform, groundShadow, feetShadow);
        this.scene.add(platform, groundShadow, feetShadow);
        this.setUnitColor(null);

        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(host);
        this.intersectionObserver = new IntersectionObserver(entries => {
            this.onScreen = entries.some(entry => entry.isIntersecting);
            this.updateLoop();
        });
        this.intersectionObserver.observe(host);
        document.addEventListener("visibilitychange", this.updateLoop);
        this.canvas.addEventListener("webglcontextlost", this.onContextLost);
        this.canvas.addEventListener("webglcontextrestored", this.onContextRestored);
        this.resize();
        this.viewBody();
        this.updateLoop();
    }

    private readonly frame = () => {
        // The browser took the graphics away for a while (Safari under load): nothing can be drawn until it gives them back.
        if (this.renderer.getContext().isContextLost()) return;
        const dt = Math.min(this.clock.getDelta(), 0.1);
        if (this.playing) this.player.tick(dt);
        // Springs keep moving while the motion is paused: they settle as they would in the game.
        if (this.current?.physics) this.current.physics.update(this.current.group, dt);
        this.controls.update();
        try {
            this.renderer.render(this.scene, this.camera);
        } catch (error) {
            // Taken away in the middle of a frame: throwing here would end the loop for good.
            if (!this.renderer.getContext().isContextLost()) throw error;
            console.warn("[costume3d] graphics context lost while drawing", error);
        }
    };

    private readonly onContextLost = () => {
        clearTimeout(this.contextTimer);
        this.contextTimer = setTimeout(() => this.options.onContextLost?.(), CONTEXT_WAIT_MS);
    };

    private readonly onContextRestored = () => {
        clearTimeout(this.contextTimer);
        this.renderer.setAnimationLoop(null);
        this.updateLoop();
        this.options.onContextRestored?.();
    };

    private readonly updateLoop = () => {
        const run = !this.disposed && this.onScreen && document.visibilityState !== "hidden";
        this.clock.getDelta();
        this.drawsFrames = run;
        this.renderer.setAnimationLoop(run ? this.frame : null);
    };

    private resize(): void {
        const width = Math.max(1, this.host.clientWidth);
        const height = Math.max(1, this.host.clientHeight);
        if (width === this.size.width && height === this.size.height) return;
        this.size = { width, height };
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        // A new size clears the picture: drawn again before the browser shows it.
        if (this.drawsFrames) this.frame();
    }

    /** Tints the platform with the role's unit colour. */
    setUnitColor(hex: string | null): void {
        const unit = new THREE.Color(hex ?? "#888888");
        this.platformTop.color.set("#ffffff").lerp(unit, 0.1);
        this.platformSide.color.set("#ffffff").lerp(unit, 0.28);
    }

    private frameOn(target: THREE.Vector3, distance: number): void {
        this.controls.target.copy(target);
        const direction = this.camera.position.clone().sub(target).normalize();
        if (!Number.isFinite(direction.x) || direction.lengthSq() === 0) direction.set(0, 0, 1);
        this.camera.position.copy(target).add(direction.multiplyScalar(distance));
        this.controls.update();
    }

    viewBody(): void {
        this.camera.position.copy(BODY_VIEW.target).add(BODY_VIEW.from.clone().multiplyScalar(BODY_VIEW.distance));
        this.frameOn(BODY_VIEW.target, BODY_VIEW.distance);
    }

    viewHead(): void {
        const head = this.current?.group.getObjectByName("Head");
        const target = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0.85, 0);
        this.frameOn(target.add(new THREE.Vector3(0, 0.06, 0)), 0.7);
    }

    /** Rotates the view around the character by `radians`, and zooms by `factor` (< 1 nearer). */
    nudge(radians: number, factor = 1): void {
        const offset = this.camera.position.clone().sub(this.controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), radians);
        const length = THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance);
        this.camera.position.copy(this.controls.target).add(offset.setLength(length));
        this.controls.update();
    }

    get autoRotate(): boolean {
        return this.controls.autoRotate;
    }

    set autoRotate(on: boolean) {
        this.controls.autoRotate = on;
    }

    setOutlines(on: boolean): void {
        this.outlines = on;
        this.current?.group.traverse(object => { if (object.userData.isOutline) object.visible = on; });
    }

    get motionPhase(): MotionPhase {
        return this.player.phase;
    }

    get hasMotion(): boolean {
        return this.player.hasMotion;
    }

    replay(): void {
        this.player.reset();
        this.player.tick(0);
        this.resetPhysics();
        this.playing = true;
    }

    /** Springs at rest in the current pose: after the pose jumped. */
    private resetPhysics(): void {
        if (this.current?.physics) this.current.physics.reset(this.current.group);
    }

    restPose(): void {
        this.playing = false;
        this.player.restPose();
        this.resetPhysics();
    }

    play(): void {
        if (this.player.phase === "rest") this.player.reset();
        this.playing = true;
    }

    pause(): void {
        this.playing = false;
    }

    /** Updates live 60fps hair-swap tweaks without reloading the stage. */
    applyHairTweaks(tweaks: HairSwapTweaks): void {
        this.current?.hairRuntime?.applyTweaks(tweaks);
    }

    /** A texture, shared between looks by the hash of its file. */
    private texture(file: Costume3dFile, srgb: boolean): Promise<THREE.Texture | null> {
        const key = `${file.sha256}${srgb ? "" : "#linear"}`;
        let pending = this.textures.get(key);
        if (!pending) {
            pending = new THREE.TextureLoader().loadAsync(file.url).then(texture => {
                texture.flipY = false; // image rows top first; the glTF UVs are flipped already
                texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
                texture.anisotropy = 4;
                return texture;
            }, () => null);
            this.textures.set(key, pending);
        } else {
            // Most recently used last, for the eviction below.
            this.textures.delete(key);
            this.textures.set(key, pending);
        }
        return pending;
    }

    /** Releases cached textures beyond the limit, oldest first, except those `group` uses. */
    private async trimTextures(group: THREE.Object3D): Promise<void> {
        if (this.textures.size <= TEXTURE_CACHE_LIMIT) return;
        const used = new Set<THREE.Texture>();
        group.traverse(object => {
            const material = (object as THREE.Mesh).material as THREE.ShaderMaterial | THREE.MeshBasicMaterial | undefined;
            if (!material) return;
            const uniforms = (material as THREE.ShaderMaterial).uniforms;
            for (const texture of [uniforms?.mainTex?.value, uniforms?.shadowTex?.value, uniforms?.valueTex?.value, (material as THREE.MeshBasicMaterial).map]) {
                if (texture) used.add(texture as THREE.Texture);
            }
        });
        for (const [key, pending] of this.textures) {
            if (this.textures.size <= TEXTURE_CACHE_LIMIT) break;
            const texture = await pending;
            if (texture && used.has(texture)) continue;
            this.textures.delete(key);
            texture?.dispose();
        }
    }

    /** The colour-variation textures of a part: `_C` → `_MainTex`, `_S` → `_ShadowTex`, `_H` → `_ValueTex`, read once. */
    private colors(publication: Costume3dPublication, colors: Costume3dPartModel["colors"]): ColorTextures | null {
        if (!colors) return null;
        const image = (name: string | undefined, srgb: boolean) => {
            let pending: Promise<THREE.Texture | null> | null = null;
            return (): Promise<THREE.Texture | null> => (pending ??= name
                ? publication.asset(name).then(asset => this.texture(publication.member(asset, "image"), srgb))
                : Promise.resolve(null));
        };
        return { main: image(colors.color, true), shadow: image(colors.shadow, true), value: image(colors.value, false) };
    }

    /** The clips a role's motion assets hold, each read once. */
    private clip(publication: Costume3dPublication, name: string): Promise<Clip | null> {
        let pending = this.clips.get(name);
        if (!pending) {
            pending = publication.asset(name)
                .then(asset => publication.clip(asset))
                .then(clipOf);
            pending.catch(() => this.clips.delete(name));
            this.clips.set(name, pending);
        }
        return pending;
    }

    /**
     * Shows a look. The look on stage stays until the new one is complete, then they swap in
     * one frame; an aborted load leaves the stage as it was. A look that differs only in
     * colour keeps the motion where it is.
     */
    async show({ publication, body, face, accessory, hair, motions, skin, hairSwap }: StageLoad, { signal, onProgress }: StageLoadOptions = {}): Promise<void> {
        const part = (name: string | null | undefined) => (name ? loadPart(publication, name) : Promise.resolve(null));
        const tasks: Array<Promise<unknown>> = [
            part(body.asset), part(face), part(accessory?.model.asset), part(hair),
            accessory?.model.asset ? publication.optionalTransform(accessory.model.asset).catch(() => null) : Promise.resolve(null),
            ...CLIPS.map(name => (motions[name] ? this.clip(publication, motions[name]) : Promise.resolve(null))),
        ];
        let done = 0;
        onProgress?.(0, tasks.length);
        for (const task of tasks) task.then(() => onProgress?.(++done, tasks.length), () => {});
        const [bodyPart, facePart, accessoryPart, hairPart, optionalTransformDoc, motion, motionFace, motionLoop, motionLoopFace] = await Promise.all(tasks) as [
            Part, Part | null, Part | null, Part | null, Costume3dOptionalTransformDocument | null, Clip | null, Clip | null, Clip | null, Clip | null,
        ];
        const loaded = [bodyPart, facePart, accessoryPart, hairPart];
        if (signal?.aborted || this.disposed) {
            for (const source of loaded) if (source) disposeGroup(source.model.scene);
            throw new Costume3dStageAbortedError();
        }
        const texture = (file: Costume3dFile, srgb: boolean) => this.texture(file, srgb);
        const imagesOf = (source: Part) => ({ texture, images: source.images });

        // Browser 3D Hair Swap: compute skull fit + OKLab dyeing + forehead rebake before dressing materials.
        const ownedTextures: THREE.Texture[] = [];
        let faceOverrides: DressTextureOverrides | null = null;
        let hairOverrides: DressTextureOverrides | null = null;
        let posXMainTex: THREE.Texture | null = null;
        let posXShadowTex: THREE.Texture | null = null;
        let fitResult: { deltasUnity: Float32Array; skullPivotUnity: [number, number, number]; rawPositionsUnity: Float32Array } | null = null;
        const stripDonorAcc = hairSwap ? hairSwap.stripDonorAcc : false;

        let hairSwapSummaryToReport: Parameters<NonNullable<NonNullable<StageLoad["hairSwap"]>["onSummary"]>>[0] | undefined;

        if (facePart && hairPart) {
            const targetFaceMesh = extractMeshFromThree(facePart.model.scene, "Face");
            const targetHairMesh = extractMeshFromThree(facePart.model.scene, "Hair");
            const donorFaceMesh = extractMeshFromThree(hairPart.model.scene, "Face");
            const donorHairMesh = extractMeshFromThree(hairPart.model.scene, "Hair");
            const donorAccMesh = extractMeshFromThree(hairPart.model.scene, "Acc");

            if (targetFaceMesh && donorFaceMesh && donorHairMesh) {
                const loadImageSlot = async (source: Part, texIndex: number | null | undefined) => {
                    if (texIndex == null) return null;
                    const file = source.images[texIndex] ?? null;
                    if (!file) return null;
                    const tex = await texture(file, true);
                    return threeTextureToRgba(tex);
                };
                const dyeEnabled = hairSwap ? hairSwap.dyeEnabled : false;
                const foreheadMode = hairSwap ? hairSwap.foreheadMode : "raw";

                const donorHairSub = donorHairMesh.submeshes.find(sm => sm.materialKind === "hair") ?? donorHairMesh.submeshes[0];
                const targetHairSub = targetHairMesh?.submeshes.find(sm => sm.materialKind === "hair") ?? targetHairMesh?.submeshes[0];
                const targetFaceSkinSub = targetFaceMesh.submeshes.find(sm => sm.materialKind === "face") ?? targetFaceMesh.submeshes[0];

                const [donorMainImg, donorShadowImg, targetHairMainImg, targetHairShadowImg, targetFaceMainImg, targetFaceShadowImg] = await Promise.all([
                    dyeEnabled ? loadImageSlot(hairPart, donorHairSub?.texMainIndex) : Promise.resolve(null),
                    dyeEnabled ? loadImageSlot(hairPart, donorHairSub?.texShadowIndex) : Promise.resolve(null),
                    dyeEnabled ? loadImageSlot(facePart, targetHairSub?.texMainIndex) : Promise.resolve(null),
                    dyeEnabled ? loadImageSlot(facePart, targetHairSub?.texShadowIndex) : Promise.resolve(null),
                    foreheadMode !== "raw" ? loadImageSlot(facePart, targetFaceSkinSub?.texMainIndex) : Promise.resolve(null),
                    foreheadMode !== "raw" ? loadImageSlot(facePart, targetFaceSkinSub?.texShadowIndex) : Promise.resolve(null),
                ]);

                if (signal?.aborted || this.disposed) {
                    for (const source of loaded) if (source) disposeGroup(source.model.scene);
                    throw new Costume3dStageAbortedError();
                }

                const pipeline = runHairSwapPipeline({
                    targetFaceMesh,
                    targetHairMesh,
                    donorFaceMesh,
                    donorHairMesh,
                    donorAccMesh,
                    donorMainImg,
                    donorShadowImg,
                    targetHairMainImg,
                    targetHairShadowImg,
                    targetFaceMainImg,
                    targetFaceShadowImg,
                    skinShadowHex: skin.shadow1,
                    dyeEnabled,
                    foreheadMode,
                    stripDonorAcc,
                });

                fitResult = {
                    deltasUnity: pipeline.fit.deltasUnity,
                    skullPivotUnity: pipeline.fit.skullPivotUnity,
                    rawPositionsUnity: donorHairMesh.positionsUnity,
                };

                if (pipeline.dyedMain || pipeline.dyedShadow) {
                    const mainTex = pipeline.dyedMain ? rgbaToThreeTexture(pipeline.dyedMain) : null;
                    const shadowTex = pipeline.dyedShadow ? rgbaToThreeTexture(pipeline.dyedShadow) : null;
                    if (mainTex) ownedTextures.push(mainTex);
                    if (shadowTex) ownedTextures.push(shadowTex);
                    hairOverrides = {
                        main: mainTex,
                        shadow: shadowTex,
                        filter: (meshName, matName) => classifyMaterialKind(matName, meshName) === "hair",
                    };
                }
                if (pipeline.dyedPosXMain) {
                    posXMainTex = rgbaToThreeTexture(pipeline.dyedPosXMain);
                    ownedTextures.push(posXMainTex);
                }
                if (pipeline.dyedPosXShadow) {
                    posXShadowTex = rgbaToThreeTexture(pipeline.dyedPosXShadow);
                    ownedTextures.push(posXShadowTex);
                }
                if (pipeline.foreheadMain || pipeline.foreheadShadow) {
                    const mainTex = pipeline.foreheadMain ? rgbaToThreeTexture(pipeline.foreheadMain) : null;
                    const shadowTex = pipeline.foreheadShadow ? rgbaToThreeTexture(pipeline.foreheadShadow) : null;
                    if (mainTex) ownedTextures.push(mainTex);
                    if (shadowTex) ownedTextures.push(shadowTex);
                    faceOverrides = {
                        main: mainTex,
                        shadow: shadowTex,
                        filter: (meshName, matName) => classifyMaterialKind(matName, meshName) === "face",
                    };
                }

                hairSwapSummaryToReport = {
                    metrics: pipeline.fit.metrics,
                    swatches: pipeline.swatches,
                    elapsedMs: pipeline.elapsedMs,
                };
            }
        } else {
            hairSwapSummaryToReport = null;
        }

        // Prune unwanted meshes BEFORE dressing materials so donor Face/Eye textures and stripped
        // Acc / target old Hair textures are never fetched over the network. Uses the exact same
        // recursive `findRoleNode` resolution as geometry extraction so nested nodes stay consistent.
        if (facePart && hairPart) {
            const targetRoot = prefabRootOf(facePart.model.scene);
            const targetHairNode = findRoleNode(facePart.model.scene, "Hair");
            const targetAccNode = findRoleNode(facePart.model.scene, "Acc");
            const donorRoot = prefabRootOf(hairPart.model.scene);
            const donorHairNode = findRoleNode(hairPart.model.scene, "Hair");
            const donorAccNode = findRoleNode(hairPart.model.scene, "Acc");
            removeMeshes(facePart.model.scene, mesh => {
                if (isInSubtree(mesh, targetHairNode) || isInSubtree(mesh, targetAccNode)) return true;
                const top = prefabTopChild(mesh, targetRoot)?.name ?? mesh.name;
                return HAIR_NODES.has(top) || isHairPartNodeName(top) || isAccPartNodeName(top);
            });
            removeMeshes(hairPart.model.scene, mesh => {
                if (isInSubtree(mesh, donorHairNode)) return false;
                if (!stripDonorAcc && isInSubtree(mesh, donorAccNode)) return false;
                const top = prefabTopChild(mesh, donorRoot)?.name ?? mesh.name;
                if (isHairPartNodeName(top)) return false;
                if (!stripDonorAcc && isAccPartNodeName(top)) return false;
                return true;
            });
        }

        await Promise.all([
            dress(bodyPart.model.scene, { kind: "body", skin, colors: this.colors(publication, body.colors), ...imagesOf(bodyPart) }),
            facePart && dress(facePart.model.scene, { kind: "face", skin, colors: null, overrides: faceOverrides, ...imagesOf(facePart) }),
            accessoryPart && dress(accessoryPart.model.scene, { kind: "accessory", skin, colors: this.colors(publication, accessory?.model.colors), ...imagesOf(accessoryPart) }),
            hairPart && dress(hairPart.model.scene, { kind: "face", skin, colors: null, overrides: hairOverrides, ...imagesOf(hairPart) }),
        ]);
        if (signal?.aborted || this.disposed) {
            for (const source of loaded) if (source) disposeGroup(source.model.scene);
            for (const tex of ownedTextures) tex.dispose();
            throw new Costume3dStageAbortedError();
        }

        const group = new THREE.Group();
        group.position.y = STAGE_HEIGHT;
        const faceMeshes: THREE.Mesh[] = [];
        // The components name nodes by path below each prefab's root; the face's are found before
        // attachFace moves them, and the bones it shares with the body are the body's.
        const bodyRoot = bodyPart.model.scene.getObjectByName("body") ?? bodyPart.model.scene;
        const physicsSources: PhysicsSource[] = [];
        if (bodyPart.components.length) {
            physicsSources.push({ components: bodyPart.components, resolve: pinned(bodyPart.components, resolverFor(bodyRoot)) });
        }
        const bodyNodes = new Map<string, THREE.Object3D>();
        bodyRoot.traverse(object => { if (object !== bodyRoot && !bodyNodes.has(object.name)) bodyNodes.set(object.name, object); });
        // When hairPart is grafted onto facePart, only donor hairPart contributes hair SpringBones & Constraints.
        const headPhysicsParts = facePart && hairPart ? [hairPart] : [facePart, hairPart];
        for (const source of headPhysicsParts) {
            if (!source || !source.components.length) continue;
            const root = source.model.scene.getObjectByName("face") ?? source.model.scene;
            physicsSources.push({ components: source.components, resolve: pinned(source.components, resolverFor(root, bodyNodes)) });
        }

        let hairRuntime: HairSwapRuntime | null = null;
        if (facePart && hairPart) {
            const hairNode = findRoleNode(hairPart.model.scene, "Hair");
            const donorHead = hairPart.model.scene.getObjectByName("Head") ?? null;
            if (hairNode && posXMainTex) {
                applySplitPosXSubmeshThree(hairNode, posXMainTex, posXShadowTex);
            }
            if (hairNode && fitResult) {
                hairRuntime = new HairSwapRuntime(
                    hairNode,
                    fitResult.rawPositionsUnity,
                    fitResult.deltasUnity,
                    fitResult.skullPivotUnity,
                );
                hairRuntime.captureBoneAnchors(hairNode, donorHead);
                if (!stripDonorAcc) {
                    const accNode = findRoleNode(hairPart.model.scene, "Acc");
                    hairRuntime.registerDonorAccNode(accNode);
                }
            }
        }
        group.add(bodyPart.model.scene);
        if (facePart) {
            facePart.model.scene.traverse(object => {
                const mesh = object as THREE.Mesh;
                if (mesh.isMesh && mesh.morphTargetDictionary) faceMeshes.push(mesh);
            });
            group.add(facePart.model.scene);
            // When hairPart is active, do NOT move target facePart's old EX_* hair bones or a01..a10 onto body.
            attachFace(bodyPart.model.scene, facePart.model.scene, !hairPart);
        }
        if (hairPart) {
            group.add(hairPart.model.scene);
            attachFace(bodyPart.model.scene, hairPart.model.scene, true);
        }
        if (accessoryPart) {
            const rawAttach = accessory?.attach ?? null;
            const attachLeaf = rawAttach ? rawAttach.split("/").pop() ?? rawAttach : null;
            let anchor: THREE.Object3D | null = null;
            if (attachLeaf) {
                bodyPart.model.scene.traverse(object => { if (!anchor && object.name === attachLeaf) anchor = object; });
            }
            const effectiveFaceId = faceIdFromAsset(hair ?? face);
            applyOptionalTransform(accessoryPart.model.scene, optionalTransformDoc, effectiveFaceId);
            (anchor ?? bodyNodes.get("Head") ?? group).add(accessoryPart.model.scene);
            if (hairRuntime) {
                hairRuntime.registerOptionalAccessory(accessoryPart.model.scene, attachLeaf ?? "Head");
            }
        }
        if (hairRuntime) {
            hairRuntime.applyTweaks(hairSwap?.tweaks ?? DEFAULT_HAIR_SWAP_TWEAKS);
        }
        const offsetValue = bodyPart.model.scene.getObjectByName("OffsetValue");
        const positionOffset = bodyPart.model.scene.getObjectByName("PositionOffset");
        if (offsetValue && positionOffset) positionOffset.position.copy(offsetValue.position);
        addOutlines(group);
        group.traverse(object => { if (object.userData.isOutline) object.visible = this.outlines; });

        // In the rest pose, before the motion: constraints keep the offsets they have here.
        const physics = physicsSources.length ? Costume3dPhysics.build(group, physicsSources) : null;
        const rig = rigOf(bodyRoot);
        const pair = (bodyClip: Clip | null, faceClip: Clip | null): ClipPair | null => (bodyClip || faceClip
            ? { body: bodyClip && bindClip(bodyClip, rig, faceMeshes), face: faceClip && bindClip(faceClip, rig, faceMeshes) }
            : null);
        const key = [bodyPart.asset.name, face ?? "", hair ?? "", accessory?.model.asset ?? "", ...CLIPS.map(name => motions[name] ?? "")].join("|");
        const sameModels = this.current?.key === key;
        const { time, phase } = this.player;

        if (this.current) {
            this.scene.remove(this.current.group);
            disposeGroup(this.current.group);
            for (const tex of this.current.ownedTextures) tex.dispose();
        }
        this.scene.add(group);
        this.current = { group, key, physics, hairRuntime, ownedTextures };
        if (hairSwapSummaryToReport !== undefined) {
            hairSwap?.onSummary?.(hairSwapSummaryToReport);
        }
        this.player.attach(rig, faceMeshes, pair(motion, motionFace), pair(motionLoop, motionLoopFace));
        if (sameModels && phase !== "rest") {
            this.player.time = time;
            this.player.phase = phase;
            this.player.tick(0);
        } else if (this.playing) {
            this.player.reset();
            this.player.tick(0);
        } else {
            this.player.loopStart();
        }
        this.resetPhysics();
        void this.trimTextures(group);
    }

    dispose(): void {
        this.disposed = true;
        this.updateLoop();
        document.removeEventListener("visibilitychange", this.updateLoop);
        clearTimeout(this.contextTimer);
        this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
        this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);
        this.resizeObserver.disconnect();
        this.intersectionObserver.disconnect();
        this.controls.dispose();
        if (this.current) {
            disposeGroup(this.current.group);
            for (const tex of this.current.ownedTextures) tex.dispose();
        }
        for (const object of this.stageObjects) disposeGroup(object);
        this.platformTop.map?.dispose();
        this.platformSide.map?.dispose();
        for (const object of this.stageObjects.slice(1)) ((object as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose();
        for (const pending of this.textures.values()) void pending.then(texture => texture?.dispose());
        this.textures.clear();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        this.canvas.remove();
    }
}
