import type {
    Application,
    BaseTexture,
    Container,
    FederatedPointerEvent,
    Graphics,
    Rectangle,
    Sprite,
} from "pixi.js";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { pickDefaultChibiAnimation } from "@/lib/chibi/catalog";
import {
    encodeFrameSequence,
    getSupportedWebmMimeType,
} from "@/lib/chibi/export";
import {
    canCreateWebGLContext,
    loadChibiSpineModel,
    loadSpineModules,
    type LoadedChibiSpineModel,
    type PixiModule,
} from "@/lib/chibi/spine-runtime";
import type {
    ChibiAnimatedExportOptions,
    ChibiBackgroundConfig,
    ChibiCatalogItem,
    ChibiPngExportOptions,
    ChibiStageInstance,
    ChibiStageState,
} from "@/types/chibi";

const ASSUMED_MODEL_SIZE = 800;
const STAGE_BASE_FILL = 0.56;
const MAX_RECORD_SECONDS = 30;
const MIN_RECORD_SECONDS = 0.4;
const DEFAULT_RECORD_SECONDS = 2.5;

export type ChibiStageListener = (state: ChibiStageState) => void;

export type ChibiAddInput = Pick<
    ChibiCatalogItem,
    "modelName" | "family" | "sourceRegion" | "isArchive" | "characterId"
>;

export interface AddChibiOptions {
    initialAnimation?: string;
    replaceSelected?: boolean;
}

interface InternalEntry {
    instance: ChibiStageInstance;
    model: LoadedChibiSpineModel | null;
    abortController: AbortController | null;
}

function resolveBackgroundHex(config: ChibiBackgroundConfig): number | null {
    switch (config.mode) {
        case "transparent":
        case "image":
            return null;
        case "light":
            return 0xf5f5f7;
        case "dark":
            return 0x14151a;
        case "green":
            return 0x00ff00;
        case "custom": {
            const cleaned = config.customColor.trim().replace(/^#/, "");
            if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
                return Number.parseInt(cleaned, 16);
            }
            if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
                const expanded = cleaned
                    .split("")
                    .map((c) => c + c)
                    .join("");
                return Number.parseInt(expanded, 16);
            }
            return 0x202124;
        }
    }
}

function resolveBackgroundCss(config: ChibiBackgroundConfig): string | null {
    switch (config.mode) {
        case "transparent":
        case "image":
            return null;
        case "light":
            return "#f5f5f7";
        case "dark":
            return "#14151a";
        case "green":
            return "#00ff00";
        case "custom":
            return /^#[0-9a-fA-F]{3,6}$/.test(config.customColor.trim())
                ? config.customColor.trim()
                : "#202124";
    }
}

function getCappedDpr(): number {
    if (typeof window === "undefined") return 1;
    return Math.min(Math.max(1, window.devicePixelRatio || 1), 2);
}

function findOpaqueCanvasBounds(
    canvas: HTMLCanvasElement
): { left: number; top: number; width: number; height: number } | null {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const { width, height } = canvas;
    if (width <= 0 || height <= 0) return null;
    const { data } = ctx.getImageData(0, 0, width, height);

    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = 0; x < width; x += 1) {
            if (data[rowOffset + x * 4 + 3] > 0) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }

    if (maxX < minX || maxY < minY) return null;
    return {
        left: minX,
        top: minY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
    };
}

/**
 * Multi-chibi interactive PixiJS 7 + Spine 4.1 stage controller.
 * Manages WebGL lifecycle, pointer drag/selection, transforms, playback, and PNG/animation exports.
 */
export class ChibiStageController {
    private host: HTMLElement;
    private pixi: PixiModule | null = null;
    private app: Application | null = null;
    private bgLayer: Graphics | null = null;
    private bgImageLayer: Container | null = null;
    private bgSprite: Sprite | null = null;
    private bgBaseTexture: BaseTexture | null = null;
    private bgLoadedUrl: string | null = null;
    private bgLoadToken = 0;
    private chibiLayer: Container | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private initPromise: Promise<boolean> | null = null;

    private assetSource: AssetSourceType;
    private webglSupported: boolean;
    private destroyed = false;
    private capturing = false;
    private globalPlaying = true;
    private nextInstanceSeq = 1;

    private background: ChibiBackgroundConfig = {
        mode: "transparent",
        customColor: "#1f2937",
    };
    private stageWidth = 640;
    private stageHeight = 480;

    private entries: InternalEntry[] = [];
    private selectedInstanceId: string | null = null;
    private listeners = new Set<ChibiStageListener>();
    private activeCaptures = new Set<AbortController>();

    private dragState: {
        instanceId: string;
        dx: number;
        dy: number;
    } | null = null;

    constructor(host: HTMLElement, assetSource: AssetSourceType = "main-jp") {
        this.host = host;
        this.assetSource = assetSource;
        this.webglSupported = canCreateWebGLContext();
        this.stageWidth = Math.max(1, host.clientWidth || 640);
        this.stageHeight = Math.max(1, host.clientHeight || 480);
    }

    /** Initializes the PixiJS WebGL Application inside the host element. */
    async init(): Promise<boolean> {
        if (this.destroyed) return false;
        if (!this.webglSupported) {
            this.emit();
            return false;
        }
        if (this.initPromise) return this.initPromise;

        this.initPromise = (async () => {
            const { pixi } = await loadSpineModules();
            if (this.destroyed) return false;
            this.pixi = pixi;

            const width = Math.max(1, this.host.clientWidth || 640);
            const height = Math.max(1, this.host.clientHeight || 480);
            this.stageWidth = width;
            this.stageHeight = height;

            const app = new pixi.Application({
                antialias: true,
                autoDensity: true,
                backgroundAlpha: 0,
                preserveDrawingBuffer: true,
                resolution: getCappedDpr(),
                width,
                height,
            });
            this.app = app;

            const view = app.view as unknown as HTMLCanvasElement;
            view.style.display = "block";
            view.style.width = "100%";
            view.style.height = "100%";
            this.host.appendChild(view);

            const bgLayer = new pixi.Graphics();
            const bgImageLayer = new pixi.Container();
            bgImageLayer.eventMode = "none";
            bgImageLayer.visible = false;
            const chibiLayer = new pixi.Container();
            this.bgLayer = bgLayer;
            this.bgImageLayer = bgImageLayer;
            this.chibiLayer = chibiLayer;

            app.stage.addChild(bgLayer);
            app.stage.addChild(bgImageLayer);
            app.stage.addChild(chibiLayer);
            app.stage.eventMode = "static";
            app.stage.hitArea = app.screen;

            this.redrawBackground();
            this.syncBackgroundImage();

            app.stage.on("pointermove", this.handlePointerMove);
            app.stage.on("pointerup", this.handlePointerUp);
            app.stage.on("pointerupoutside", this.handlePointerUp);

            app.ticker.add(this.handleTick);

            if (typeof ResizeObserver !== "undefined") {
                this.resizeObserver = new ResizeObserver((items) => {
                    const rect = items[0]?.contentRect;
                    if (!rect) return;
                    this.resize(Math.round(rect.width), Math.round(rect.height));
                });
                this.resizeObserver.observe(this.host);
            }

            this.emit();
            return true;
        })().catch((error: unknown) => {
            console.error("[ChibiStageController] Failed to initialize WebGL stage:", error);
            this.webglSupported = false;
            this.initPromise = null;
            this.emit();
            return false;
        });

        return this.initPromise;
    }

    getState(): ChibiStageState {
        return {
            instances: this.entries.map((entry) => ({
                ...entry.instance,
                animations: [...entry.instance.animations],
            })),
            selectedInstanceId: this.selectedInstanceId,
            globalPlaying: this.globalPlaying,
            background: { ...this.background },
            webglSupported: this.webglSupported,
            stageWidth: this.stageWidth,
            stageHeight: this.stageHeight,
        };
    }

    subscribe(listener: ChibiStageListener): () => void {
        this.listeners.add(listener);
        listener(this.getState());
        return () => {
            this.listeners.delete(listener);
        };
    }

    private emit(): void {
        if (this.destroyed) return;
        const snapshot = this.getState();
        for (const listener of this.listeners) {
            listener(snapshot);
        }
    }

    setAssetSource(source: AssetSourceType): void {
        this.assetSource = source;
    }

    private baseScale(): number {
        return (Math.min(this.stageWidth, this.stageHeight) * STAGE_BASE_FILL) / ASSUMED_MODEL_SIZE;
    }

    private applyEntryDisplay(entry: InternalEntry): void {
        if (!entry.model) return;
        const obj = entry.model.spineObject;
        const scale = this.baseScale() * entry.instance.scale;
        obj.scale.set(scale * (entry.instance.flipX ? -1 : 1), scale);
        obj.angle = entry.instance.rotation;
        obj.position.set(entry.instance.x, entry.instance.y);
        obj.visible = entry.instance.visible;
        obj.eventMode = entry.instance.visible ? "static" : "none";
        obj.cursor = entry.instance.visible ? "grab" : "default";
    }

    private syncLayerOrder(): void {
        if (!this.chibiLayer) return;
        let idx = 0;
        for (const entry of this.entries) {
            if (!entry.model) continue;
            const obj = entry.model.spineObject;
            if (obj.parent !== this.chibiLayer) {
                this.chibiLayer.addChild(obj);
            }
            this.chibiLayer.setChildIndex(obj, Math.min(idx, this.chibiLayer.children.length - 1));
            idx += 1;
        }
    }

    private redrawBackground(): void {
        if (!this.bgLayer) return;
        const hex = resolveBackgroundHex(this.background);
        this.bgLayer.clear();
        if (hex === null) {
            this.bgLayer.visible = false;
            return;
        }
        this.bgLayer.visible = true;
        this.bgLayer.beginFill(hex, 1);
        this.bgLayer.drawRect(0, 0, this.stageWidth, this.stageHeight);
        this.bgLayer.endFill();
    }

    private disposeBackgroundSprite(): void {
        if (this.bgSprite) {
            this.bgImageLayer?.removeChild(this.bgSprite);
            this.bgSprite.destroy({ texture: true, baseTexture: false });
            this.bgSprite = null;
        }
        if (this.bgBaseTexture) {
            this.bgBaseTexture.destroy();
            this.bgBaseTexture = null;
        }
        this.bgLoadedUrl = null;
    }

    private clearBackgroundImage(): void {
        this.bgLoadToken += 1;
        this.disposeBackgroundSprite();
        if (this.bgImageLayer) {
            this.bgImageLayer.visible = false;
        }
    }

    private fitBackgroundSprite(): void {
        if (!this.bgSprite || !this.bgBaseTexture) return;
        const texW = this.bgBaseTexture.realWidth || this.bgBaseTexture.width;
        const texH = this.bgBaseTexture.realHeight || this.bgBaseTexture.height;
        if (texW <= 0 || texH <= 0) return;
        const coverScale = Math.max(this.stageWidth / texW, this.stageHeight / texH);
        this.bgSprite.anchor.set(0.5, 0.5);
        this.bgSprite.scale.set(coverScale, coverScale);
        this.bgSprite.position.set(this.stageWidth * 0.5, this.stageHeight * 0.5);
    }

    private syncBackgroundImage(): void {
        if (this.destroyed || !this.pixi || !this.bgImageLayer) return;
        const url = this.background.mode === "image" ? this.background.imageUrl?.trim() || null : null;
        if (!url) {
            this.clearBackgroundImage();
            return;
        }

        if (this.bgLoadedUrl === url && this.bgSprite) {
            this.bgImageLayer.visible = true;
            this.fitBackgroundSprite();
            return;
        }

        const pixi = this.pixi;
        const token = ++this.bgLoadToken;
        const baseTexture = new pixi.BaseTexture(
            new pixi.ImageResource(url, {
                autoLoad: false,
                createBitmap: false,
                crossorigin: "anonymous",
            })
        );

        void baseTexture.resource
            .load()
            .then(() => {
                if (
                    this.destroyed ||
                    token !== this.bgLoadToken ||
                    this.background.mode !== "image" ||
                    this.background.imageUrl?.trim() !== url ||
                    !this.bgImageLayer
                ) {
                    baseTexture.destroy();
                    return;
                }
                this.disposeBackgroundSprite();
                const texture = new pixi.Texture(baseTexture);
                const sprite = new pixi.Sprite(texture);
                sprite.eventMode = "none";
                this.bgBaseTexture = baseTexture;
                this.bgSprite = sprite;
                this.bgLoadedUrl = url;
                this.bgImageLayer.addChild(sprite);
                this.bgImageLayer.visible = true;
                this.fitBackgroundSprite();
            })
            .catch(() => {
                baseTexture.destroy();
            });
    }

    private handleTick = (): void => {
        if (this.destroyed || this.capturing || !this.app || !this.globalPlaying) return;
        const dtSec = Math.min(this.app.ticker.deltaMS / 1000, 0.1);
        for (const entry of this.entries) {
            if (!entry.model || !entry.instance.playing) continue;
            entry.model.spineObject.update(dtSec * entry.instance.speed);
        }
    };

    private handlePointerMove = (event: FederatedPointerEvent): void => {
        if (!this.dragState || !this.chibiLayer) return;
        const entry = this.entries.find((e) => e.instance.instanceId === this.dragState?.instanceId);
        if (!entry?.model) return;
        const pos = this.chibiLayer.toLocal(event.global);
        entry.instance.x = Math.round(pos.x - this.dragState.dx);
        entry.instance.y = Math.round(pos.y - this.dragState.dy);
        entry.model.spineObject.position.set(entry.instance.x, entry.instance.y);
        this.emit();
    };

    private handlePointerUp = (): void => {
        if (!this.dragState) return;
        const entry = this.entries.find((e) => e.instance.instanceId === this.dragState?.instanceId);
        if (entry?.model) {
            entry.model.spineObject.alpha = 1;
            entry.model.spineObject.cursor = "grab";
        }
        this.dragState = null;
        this.emit();
    };

    resize(width: number, height: number): void {
        if (this.destroyed || width <= 0 || height <= 0) return;
        const prevW = Math.max(1, this.stageWidth);
        const prevH = Math.max(1, this.stageHeight);
        this.stageWidth = width;
        this.stageHeight = height;

        if (this.app) {
            this.app.renderer.resolution = getCappedDpr();
            this.app.renderer.resize(width, height);
            this.app.stage.hitArea = this.app.screen;
            this.redrawBackground();
            this.fitBackgroundSprite();
        }

        for (const entry of this.entries) {
            entry.instance.x = Math.round((entry.instance.x / prevW) * width);
            entry.instance.y = Math.round((entry.instance.y / prevH) * height);
            this.applyEntryDisplay(entry);
        }
        this.emit();
    }

    private computeSpawnPosition(existingCount: number): { x: number; y: number } {
        const centerX = Math.round(this.stageWidth * 0.5);
        const baseY = Math.round(this.stageHeight * 0.74);
        if (existingCount === 0) return { x: centerX, y: baseY };
        const step = Math.ceil(existingCount / 2);
        const sign = existingCount % 2 === 1 ? 1 : -1;
        const spread = Math.min(130, Math.round(this.stageWidth * 0.18));
        const x = Math.max(
            48,
            Math.min(this.stageWidth - 48, centerX + sign * step * spread)
        );
        return { x, y: baseY };
    }

    async addChibi(item: ChibiAddInput, options?: AddChibiOptions): Promise<string | null> {
        const ready = await this.init();
        if (!ready || this.destroyed) return null;

        let replaceIndex = -1;
        let inheritPos: { x: number; y: number } | null = null;
        if (options?.replaceSelected && this.selectedInstanceId) {
            replaceIndex = this.entries.findIndex(
                (e) => e.instance.instanceId === this.selectedInstanceId
            );
            if (replaceIndex >= 0) {
                const old = this.entries[replaceIndex];
                inheritPos = { x: old.instance.x, y: old.instance.y };
                old.abortController?.abort();
                if (old.model) {
                    this.chibiLayer?.removeChild(old.model.spineObject);
                    old.model.destroy();
                }
                this.entries.splice(replaceIndex, 1);
            }
        }

        const instanceId = `chibi-${this.nextInstanceSeq++}`;
        const spawn = inheritPos ?? this.computeSpawnPosition(this.entries.length);
        const abortController = new AbortController();

        const instance: ChibiStageInstance = {
            instanceId,
            modelName: item.modelName,
            family: item.family,
            sourceRegion: item.sourceRegion,
            isArchive: item.isArchive,
            characterId: item.characterId,
            status: "loading",
            animations: [],
            animation: "",
            animationDuration: 0,
            playing: true,
            loop: true,
            speed: 1,
            x: spawn.x,
            y: spawn.y,
            scale: 1,
            rotation: 0,
            flipX: false,
            visible: true,
            shadow: true,
        };

        const entry: InternalEntry = {
            instance,
            model: null,
            abortController,
        };

        if (replaceIndex >= 0) {
            this.entries.splice(replaceIndex, 0, entry);
        } else {
            this.entries.push(entry);
        }
        this.selectedInstanceId = instanceId;
        this.emit();

        try {
            const loaded = await loadChibiSpineModel({
                modelName: item.modelName,
                family: item.family,
                sourceRegion: item.sourceRegion,
                assetSource: this.assetSource,
                signal: abortController.signal,
            });

            if (this.destroyed || abortController.signal.aborted || !this.entries.includes(entry)) {
                loaded.destroy();
                return null;
            }

            entry.model = loaded;
            entry.abortController = null;

            const animList = [...loaded.animationNames];
            const chosenAnim =
                options?.initialAnimation && animList.includes(options.initialAnimation)
                    ? options.initialAnimation
                    : pickDefaultChibiAnimation(animList);

            entry.instance.status = "ready";
            entry.instance.animations = animList;
            entry.instance.animation = chosenAnim;
            entry.instance.animationDuration = chosenAnim
                ? loaded.getAnimationDuration(chosenAnim)
                : 0;

            if (chosenAnim) {
                loaded.setAnimation(chosenAnim, entry.instance.loop);
                // Advance 0s to evaluate initial setup/pose immediately.
                loaded.spineObject.update(0);
            }
            loaded.setShadow(entry.instance.shadow);

            const spineObj = loaded.spineObject;
            spineObj.on("pointerdown", (event: FederatedPointerEvent) => {
                if (!this.chibiLayer) return;
                this.selectedInstanceId = instanceId;
                // Only primary button initiates drag; right-click opens the context menu without dragging.
                if (event.button !== 0) {
                    this.emit();
                    return;
                }
                const pos = this.chibiLayer.toLocal(event.global);
                this.dragState = {
                    instanceId,
                    dx: pos.x - entry.instance.x,
                    dy: pos.y - entry.instance.y,
                };
                spineObj.alpha = 0.88;
                spineObj.cursor = "grabbing";
                this.emit();
            });

            this.syncLayerOrder();
            this.applyEntryDisplay(entry);
            this.emit();
            return instanceId;
        } catch (error) {
            if (abortController.signal.aborted || this.destroyed) return null;
            entry.abortController = null;
            entry.instance.status = "error";
            entry.instance.errorMessage =
                error instanceof Error ? error.message : "Failed to load chibi model";
            this.emit();
            return null;
        }
    }

    async duplicateChibi(instanceId: string): Promise<string | null> {
        const source = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!source) return null;
        const createdId = await this.addChibi(
            {
                modelName: source.instance.modelName,
                family: source.instance.family,
                sourceRegion: source.instance.sourceRegion,
                isArchive: source.instance.isArchive,
                characterId: source.instance.characterId,
            },
            { initialAnimation: source.instance.animation || undefined }
        );
        if (!createdId) return null;
        this.setTransform(createdId, {
            x: Math.min(this.stageWidth - 40, source.instance.x + 64),
            y: source.instance.y,
            scale: source.instance.scale,
            rotation: source.instance.rotation,
            flipX: source.instance.flipX,
        });
        this.setShadow(createdId, source.instance.shadow);
        this.setPlayback(createdId, {
            playing: source.instance.playing,
            loop: source.instance.loop,
            speed: source.instance.speed,
        });
        return createdId;
    }

    removeChibi(instanceId: string): void {
        const index = this.entries.findIndex((e) => e.instance.instanceId === instanceId);
        if (index < 0) return;
        const [removed] = this.entries.splice(index, 1);
        removed.abortController?.abort();
        if (removed.model) {
            this.chibiLayer?.removeChild(removed.model.spineObject);
            removed.model.destroy();
        }
        if (this.dragState?.instanceId === instanceId) {
            this.dragState = null;
        }
        if (this.selectedInstanceId === instanceId) {
            this.selectedInstanceId =
                this.entries[Math.min(index, this.entries.length - 1)]?.instance.instanceId ?? null;
        }
        this.syncLayerOrder();
        this.emit();
    }

    clearStage(): void {
        for (const entry of this.entries) {
            entry.abortController?.abort();
            if (entry.model) {
                this.chibiLayer?.removeChild(entry.model.spineObject);
                entry.model.destroy();
            }
        }
        this.entries = [];
        this.selectedInstanceId = null;
        this.dragState = null;
        this.emit();
    }

    selectChibi(instanceId: string | null): void {
        if (instanceId !== null && !this.entries.some((e) => e.instance.instanceId === instanceId)) {
            return;
        }
        this.selectedInstanceId = instanceId;
        this.emit();
    }

    /**
     * Hit-tests the stage at browser viewport coordinates (e.g. from a MouseEvent)
     * and returns the topmost visible chibi instanceId under the pointer, or null.
     */
    hitTestAtClientPoint(clientX: number, clientY: number): string | null {
        if (this.destroyed || !this.app || !this.chibiLayer) return null;
        const view = this.app.view as unknown as HTMLCanvasElement;
        const rect = view.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;

        const stageX = ((clientX - rect.left) / rect.width) * this.stageWidth;
        const stageY = ((clientY - rect.top) / rect.height) * this.stageHeight;
        if (
            stageX < 0 ||
            stageY < 0 ||
            stageX > this.stageWidth ||
            stageY > this.stageHeight
        ) {
            return null;
        }

        // First try Pixi's EventBoundary hit test for exact mesh/layer accuracy.
        const boundary = this.app.renderer.events?.rootBoundary;
        if (boundary) {
            let current = boundary.hitTest(stageX, stageY) as { parent?: unknown } | null;
            while (current) {
                for (let i = this.entries.length - 1; i >= 0; i -= 1) {
                    const entry = this.entries[i];
                    if (
                        entry.model &&
                        entry.instance.visible &&
                        (current as unknown) === entry.model.spineObject
                    ) {
                        return entry.instance.instanceId;
                    }
                }
                current = (current.parent as { parent?: unknown } | null) ?? null;
            }
        }

        // Fallback: check Spine display bounds from top layer down.
        for (let i = this.entries.length - 1; i >= 0; i -= 1) {
            const entry = this.entries[i];
            if (!entry.model || !entry.instance.visible) continue;
            const bounds = entry.model.spineObject.getBounds();
            if (bounds.width > 0 && bounds.height > 0 && bounds.contains(stageX, stageY)) {
                return entry.instance.instanceId;
            }
        }

        return null;
    }

    moveChibiLayer(instanceId: string, direction: "up" | "down" | number): void {
        const index = this.entries.findIndex((e) => e.instance.instanceId === instanceId);
        if (index < 0 || this.entries.length <= 1) return;
        const delta = direction === "up" ? 1 : direction === "down" ? -1 : direction;
        const targetIndex = Math.max(0, Math.min(this.entries.length - 1, index + delta));
        if (targetIndex === index) return;
        const [moved] = this.entries.splice(index, 1);
        this.entries.splice(targetIndex, 0, moved);
        this.syncLayerOrder();
        this.emit();
    }

    setAnimation(instanceId: string, animation: string): boolean {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry?.model) return false;
        const applied = entry.model.setAnimation(animation, entry.instance.loop);
        if (!applied) return false;
        entry.instance.animation = animation;
        entry.instance.animationDuration = entry.model.getAnimationDuration(animation);
        entry.model.spineObject.update(0);
        this.emit();
        return true;
    }

    setPlayback(
        instanceId: string,
        patch: { playing?: boolean; loop?: boolean; speed?: number }
    ): void {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry) return;
        if (patch.playing !== undefined) entry.instance.playing = patch.playing;
        if (patch.speed !== undefined) {
            entry.instance.speed = Math.max(0.25, Math.min(2, patch.speed));
        }
        if (patch.loop !== undefined && patch.loop !== entry.instance.loop) {
            entry.instance.loop = patch.loop;
            if (entry.model && entry.instance.animation) {
                const current = entry.model.spineObject.state.getCurrent(0);
                if (current) {
                    current.loop = patch.loop;
                } else {
                    entry.model.setAnimation(entry.instance.animation, patch.loop);
                }
            }
        }
        this.emit();
    }

    setGlobalPlaying(playing: boolean): void {
        this.globalPlaying = playing;
        this.emit();
    }

    setTransform(
        instanceId: string,
        patch: { x?: number; y?: number; scale?: number; rotation?: number; flipX?: boolean }
    ): void {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry) return;
        if (patch.x !== undefined && Number.isFinite(patch.x)) entry.instance.x = Math.round(patch.x);
        if (patch.y !== undefined && Number.isFinite(patch.y)) entry.instance.y = Math.round(patch.y);
        if (patch.scale !== undefined && Number.isFinite(patch.scale)) {
            entry.instance.scale = Math.max(0.1, Math.min(3, patch.scale));
        }
        if (patch.rotation !== undefined && Number.isFinite(patch.rotation)) {
            entry.instance.rotation = Math.max(-180, Math.min(180, patch.rotation));
        }
        if (patch.flipX !== undefined) entry.instance.flipX = patch.flipX;
        this.applyEntryDisplay(entry);
        this.emit();
    }

    resetTransform(instanceId: string): void {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry) return;
        entry.instance.x = Math.round(this.stageWidth * 0.5);
        entry.instance.y = Math.round(this.stageHeight * 0.74);
        entry.instance.scale = 1;
        entry.instance.rotation = 0;
        entry.instance.flipX = false;
        this.applyEntryDisplay(entry);
        this.emit();
    }

    /** Arranges all active chibis evenly across the stage at default scale and upright orientation. */
    fitAllChibis(): void {
        const count = this.entries.length;
        if (count === 0) return;
        const baseY = Math.round(this.stageHeight * 0.74);
        const margin = Math.min(120, Math.round(this.stageWidth * 0.14));
        const usableWidth = Math.max(1, this.stageWidth - margin * 2);

        this.entries.forEach((entry, index) => {
            entry.instance.x =
                count === 1
                    ? Math.round(this.stageWidth * 0.5)
                    : Math.round(margin + (usableWidth * index) / (count - 1));
            entry.instance.y = baseY;
            entry.instance.scale = 1;
            entry.instance.rotation = 0;
            this.applyEntryDisplay(entry);
        });
        this.emit();
    }

    setVisible(instanceId: string, visible: boolean): void {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry) return;
        entry.instance.visible = visible;
        this.applyEntryDisplay(entry);
        this.emit();
    }

    setShadow(instanceId: string, shadow: boolean): void {
        const entry = this.entries.find((e) => e.instance.instanceId === instanceId);
        if (!entry) return;
        entry.instance.shadow = shadow;
        entry.model?.setShadow(shadow);
        this.emit();
    }

    setBackground(background: ChibiBackgroundConfig): void {
        this.background = { ...background };
        this.redrawBackground();
        this.syncBackgroundImage();
        this.emit();
    }

    private resolveTargetEntries(target: "stage" | "selected", instanceId?: string): InternalEntry[] {
        if (target === "selected") {
            const targetId = instanceId ?? this.selectedInstanceId;
            const hit = this.entries.find(
                (e) => e.instance.instanceId === targetId && e.model !== null
            );
            return hit ? [hit] : [];
        }
        return this.entries.filter((e) => e.model !== null && e.instance.visible);
    }

    private measureTightBounds(targetEntries: readonly InternalEntry[], pad: number): Rectangle | null {
        if (!this.app || !this.pixi || !this.chibiLayer || targetEntries.length === 0) return null;

        const savedVis = new Map<InternalEntry, boolean>();
        const savedBgVis = this.bgLayer?.visible ?? false;
        const savedBgImageVis = this.bgImageLayer?.visible ?? false;
        if (this.bgLayer) this.bgLayer.visible = false;
        if (this.bgImageLayer) this.bgImageLayer.visible = false;

        for (const entry of this.entries) {
            if (!entry.model) continue;
            savedVis.set(entry, entry.model.spineObject.visible);
            entry.model.spineObject.visible = targetEntries.includes(entry);
        }

        try {
            const rawBounds = this.chibiLayer.getBounds();
            if (rawBounds.width <= 0 || rawBounds.height <= 0) return null;

            const probeTexture = this.app.renderer.generateTexture(this.chibiLayer, {
                region: rawBounds,
                resolution: 1,
            });
            try {
                const probeCanvas = this.app.renderer.extract.canvas(
                    probeTexture
                ) as HTMLCanvasElement;
                const tight = findOpaqueCanvasBounds(probeCanvas);
                if (!tight) {
                    const fallback = rawBounds.clone();
                    fallback.pad(pad, pad);
                    return fallback;
                }
                const rect = new this.pixi.Rectangle(
                    rawBounds.x + tight.left,
                    rawBounds.y + tight.top,
                    tight.width,
                    tight.height
                );
                rect.pad(pad, pad);
                return rect;
            } finally {
                probeTexture.destroy(true);
            }
        } finally {
            for (const [entry, vis] of savedVis.entries()) {
                if (entry.model) entry.model.spineObject.visible = vis;
            }
            if (this.bgLayer) this.bgLayer.visible = savedBgVis;
            if (this.bgImageLayer) this.bgImageLayer.visible = savedBgImageVis;
        }
    }

    /**
     * Exports either the whole stage or a single isolated chibi as a high-resolution PNG Blob.
     */
    async exportPng(options: ChibiPngExportOptions): Promise<Blob | null> {
        if (!this.app || !this.pixi || !this.chibiLayer || this.destroyed) return null;
        const targetEntries = this.resolveTargetEntries(options.target, options.instanceId);
        if (targetEntries.length === 0) return null;

        const pad = options.padding ?? 8;
        const savedShadow = new Map<InternalEntry, boolean>();
        if (options.includeShadow !== undefined) {
            for (const entry of targetEntries) {
                if (!entry.model) continue;
                savedShadow.set(entry, entry.instance.shadow);
                if (entry.instance.shadow !== options.includeShadow) {
                    entry.model.setShadow(options.includeShadow);
                    entry.model.spineObject.update(0);
                }
            }
        }

        const savedVis = new Map<InternalEntry, boolean>();
        const savedBgVis = this.bgLayer?.visible ?? false;
        const savedBgImageVis = this.bgImageLayer?.visible ?? false;
        let renderTexture: import("pixi.js").RenderTexture | null = null;

        try {
            const region = options.autoCrop
                ? this.measureTightBounds(targetEntries, pad)
                : new this.pixi.Rectangle(0, 0, this.stageWidth, this.stageHeight);
            if (!region || region.width <= 0 || region.height <= 0) return null;

            for (const entry of this.entries) {
                if (!entry.model) continue;
                savedVis.set(entry, entry.model.spineObject.visible);
                entry.model.spineObject.visible = targetEntries.includes(entry);
            }

            const includeStageBg =
                !options.transparent &&
                options.target === "stage" &&
                this.background.mode !== "transparent";
            const includeImageBg =
                includeStageBg && this.background.mode === "image" && this.bgSprite !== null;
            const includeSolidBg = includeStageBg && this.background.mode !== "image";

            if (this.bgLayer) {
                this.bgLayer.visible = includeSolidBg;
            }
            if (this.bgImageLayer) {
                this.bgImageLayer.visible = includeImageBg;
            }

            const captureTarget =
                includeSolidBg || includeImageBg ? this.app.stage : this.chibiLayer;

            renderTexture = this.app.renderer.generateTexture(captureTarget, {
                region,
                resolution: options.resolution,
            });
            const canvas = this.app.renderer.extract.canvas(renderTexture) as HTMLCanvasElement;
            return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        } finally {
            renderTexture?.destroy(true);
            for (const [entry, vis] of savedVis.entries()) {
                if (entry.model) entry.model.spineObject.visible = vis;
            }
            for (const [entry, prevShadow] of savedShadow.entries()) {
                if (entry.model && entry.instance.shadow !== options.includeShadow) {
                    entry.model.setShadow(prevShadow);
                    entry.model.spineObject.update(0);
                }
            }
            if (this.bgLayer) this.bgLayer.visible = savedBgVis;
            if (this.bgImageLayer) this.bgImageLayer.visible = savedBgImageVis;
        }
    }

    private beginCapture(signal?: AbortSignal): { signal: AbortSignal; end: () => void } {
        const controller = new AbortController();
        const forward = (): void => controller.abort(signal?.reason);
        if (signal?.aborted) forward();
        else signal?.addEventListener("abort", forward, { once: true });
        this.activeCaptures.add(controller);
        return {
            signal: controller.signal,
            end: () => {
                signal?.removeEventListener("abort", forward);
                this.activeCaptures.delete(controller);
            },
        };
    }

    private computeAutoDuration(targetEntries: readonly InternalEntry[]): number {
        let longest = 0;
        for (const entry of targetEntries) {
            if (!entry.model) continue;
            const track = entry.model.spineObject.state.getCurrent(0);
            const rawDuration = track?.animation?.duration ?? entry.instance.animationDuration;
            if (rawDuration > 0) {
                const effective = rawDuration / Math.max(0.25, entry.instance.speed);
                if (effective > longest) longest = effective;
            }
        }
        return longest > 0 ? longest : DEFAULT_RECORD_SECONDS;
    }

    /**
     * Exports an animation of the whole stage or selected chibi as WebM, GIF, Animated WebP, or PNG-sequence ZIP.
     */
    async exportAnimation(options: ChibiAnimatedExportOptions): Promise<Blob> {
        if (!this.app || !this.pixi || !this.chibiLayer || this.destroyed) {
            throw new Error("Stage is not ready for export");
        }
        const targetEntries = this.resolveTargetEntries(options.target, options.instanceId);
        if (targetEntries.length === 0) {
            throw new Error("No visible chibi available to export");
        }

        options.onProgress?.({ phase: "preparing", current: 0, total: 1, ratio: 0 });

        const savedShadow = new Map<InternalEntry, boolean>();
        const restoreShadowOverrides = (): void => {
            for (const [entry, prevShadow] of savedShadow.entries()) {
                if (entry.model && prevShadow !== options.includeShadow) {
                    entry.model.setShadow(prevShadow);
                    entry.model.spineObject.update(0);
                }
            }
            savedShadow.clear();
        };

        if (options.includeShadow !== undefined) {
            for (const entry of targetEntries) {
                if (!entry.model) continue;
                savedShadow.set(entry, entry.instance.shadow);
                if (entry.instance.shadow !== options.includeShadow) {
                    entry.model.setShadow(options.includeShadow);
                    entry.model.spineObject.update(0);
                }
            }
        }

        const region = this.measureTightBounds(targetEntries, 14);
        if (!region || region.width <= 0 || region.height <= 0) {
            restoreShadowOverrides();
            throw new Error("Failed to determine chibi bounds for export");
        }

        // Clamp bounds within stage canvas when drawing directly from the WebGL view
        const stageRect = new this.pixi.Rectangle(0, 0, this.stageWidth, this.stageHeight);
        const clampedX = Math.max(stageRect.x, Math.floor(region.x));
        const clampedY = Math.max(stageRect.y, Math.floor(region.y));
        const clampedRight = Math.min(stageRect.width, Math.ceil(region.x + region.width));
        const clampedBottom = Math.min(stageRect.height, Math.ceil(region.y + region.height));
        const srcW = Math.max(2, clampedRight - clampedX);
        const srcH = Math.max(2, clampedBottom - clampedY);

        const maxDim = Math.max(64, Math.min(1024, Math.round(options.dimension)));
        const outScale = maxDim / Math.max(srcW, srcH);
        // Ensure even dimensions for video codec compatibility
        const outW = Math.max(2, Math.round((srcW * outScale) / 2) * 2);
        const outH = Math.max(2, Math.round((srcH * outScale) / 2) * 2);

        const autoDuration = !options.duration || options.duration <= 0;
        const durationSec = Math.min(
            MAX_RECORD_SECONDS,
            Math.max(
                MIN_RECORD_SECONDS,
                autoDuration ? this.computeAutoDuration(targetEntries) : options.duration!
            )
        );
        const fps = Math.max(5, Math.min(60, Math.round(options.fps)));

        const outputCanvas = document.createElement("canvas");
        outputCanvas.width = outW;
        outputCanvas.height = outH;
        const ctx = outputCanvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Export 2D canvas context unavailable");

        const includeStageBg = !options.transparent && options.target === "stage";
        const includeImageBg =
            includeStageBg && this.background.mode === "image" && this.bgSprite !== null;
        const bgCss = includeStageBg ? resolveBackgroundCss(this.background) : null;
        const capture = this.beginCapture(options.signal);

        const savedVis = new Map<InternalEntry, boolean>();
        const savedBgVis = this.bgLayer?.visible ?? false;
        const savedBgImageVis = this.bgImageLayer?.visible ?? false;
        for (const entry of this.entries) {
            if (!entry.model) continue;
            savedVis.set(entry, entry.model.spineObject.visible);
            entry.model.spineObject.visible = targetEntries.includes(entry);
        }
        if (this.bgLayer) {
            this.bgLayer.visible = false;
        }
        if (this.bgImageLayer) {
            this.bgImageLayer.visible = includeImageBg;
        }

        if (autoDuration) {
            for (const entry of targetEntries) {
                const track = entry.model?.spineObject.state.getCurrent(0);
                if (track) track.trackTime = 0;
            }
        }

        const view = this.app.view as unknown as HTMLCanvasElement;
        const drawStageSlice = (): void => {
            const resolution = this.app?.renderer.resolution ?? 1;
            ctx.clearRect(0, 0, outW, outH);
            if (bgCss) {
                ctx.fillStyle = bgCss;
                ctx.fillRect(0, 0, outW, outH);
            }
            ctx.drawImage(
                view,
                clampedX * resolution,
                clampedY * resolution,
                srcW * resolution,
                srcH * resolution,
                0,
                0,
                outW,
                outH
            );
        };

        const wasCapturing = this.capturing;
        try {
            if (options.format === "webm") {
                const mimeType = getSupportedWebmMimeType();
                if (!mimeType) {
                    throw new Error("WebM recording is not supported in this browser");
                }
                capture.signal.throwIfAborted();
                const stream = outputCanvas.captureStream(fps);
                const recorder = new MediaRecorder(stream, { mimeType });
                const chunks: Blob[] = [];
                recorder.ondataavailable = (event) => {
                    if (event.data.size > 0) chunks.push(event.data);
                };
                const stopped = new Promise<void>((resolve) => {
                    recorder.onstop = () => resolve();
                });

                const copyTick = (): void => {
                    drawStageSlice();
                };
                this.app.ticker.add(copyTick, undefined, this.pixi.UPDATE_PRIORITY.UTILITY);
                let timer: ReturnType<typeof setTimeout> | undefined;

                try {
                    const started = performance.now();
                    recorder.start(200);
                    await new Promise<void>((resolve, reject) => {
                        const onAbort = (): void => reject(capture.signal.reason);
                        capture.signal.addEventListener("abort", onAbort, { once: true });
                        const poll = (): void => {
                            if (capture.signal.aborted) {
                                reject(capture.signal.reason);
                                return;
                            }
                            const elapsed = (performance.now() - started) / 1000;
                            options.onProgress?.({
                                phase: "capturing",
                                current: Math.min(elapsed, durationSec),
                                total: durationSec,
                                ratio: Math.min(0.95, elapsed / durationSec),
                            });
                            if (elapsed >= durationSec) {
                                capture.signal.removeEventListener("abort", onAbort);
                                resolve();
                            } else {
                                timer = setTimeout(poll, 80);
                            }
                        };
                        poll();
                    });
                    options.onProgress?.({
                        phase: "encoding",
                        current: durationSec,
                        total: durationSec,
                        ratio: 0.97,
                    });
                    recorder.stop();
                    await stopped;
                    options.onProgress?.({
                        phase: "done",
                        current: durationSec,
                        total: durationSec,
                        ratio: 1,
                    });
                    return new Blob(chunks, { type: mimeType });
                } finally {
                    if (timer !== undefined) clearTimeout(timer);
                    if (!this.destroyed && this.app) {
                        this.app.ticker.remove(copyTick);
                    }
                    if (recorder.state !== "inactive") {
                        try {
                            recorder.stop();
                        } catch {
                            // Ignore stop errors during abort cleanup
                        }
                    }
                    stream.getTracks().forEach((track) => track.stop());
                }
            }

            // Deterministic frame stepping for GIF / Animated WebP / PNG Sequence ZIP
            this.capturing = true;
            const totalFrames = Math.max(1, Math.round(durationSec * fps));
            const dt = 1 / fps;

            return await encodeFrameSequence({
                format: options.format,
                width: outW,
                height: outH,
                fps,
                totalFrames,
                signal: capture.signal,
                onProgress: options.onProgress,
                renderFrame: (frameIndex) => {
                    if (frameIndex > 0) {
                        for (const entry of targetEntries) {
                            if (!entry.model) continue;
                            entry.model.spineObject.update(dt * entry.instance.speed);
                        }
                    }
                    this.app?.render();
                    drawStageSlice();
                    return outputCanvas;
                },
            });
        } finally {
            this.capturing = wasCapturing;
            capture.end();
            for (const [entry, vis] of savedVis.entries()) {
                if (entry.model) entry.model.spineObject.visible = vis;
            }
            restoreShadowOverrides();
            if (this.bgLayer) this.bgLayer.visible = savedBgVis;
            if (this.bgImageLayer) this.bgImageLayer.visible = savedBgImageVis;
        }
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        for (const controller of this.activeCaptures) {
            controller.abort();
        }
        this.activeCaptures.clear();
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;

        this.clearBackgroundImage();

        for (const entry of this.entries) {
            entry.abortController?.abort();
            entry.model?.destroy();
        }
        this.entries = [];
        this.listeners.clear();

        if (this.app) {
            this.app.ticker.remove(this.handleTick);
            this.app.stage.off("pointermove", this.handlePointerMove);
            this.app.stage.off("pointerup", this.handlePointerUp);
            this.app.stage.off("pointerupoutside", this.handlePointerUp);
            this.app.stage.removeChildren();
            this.app.destroy(true);
            this.app = null;
        }
        this.bgLayer = null;
        this.bgImageLayer = null;
        this.chibiLayer = null;
    }
}
