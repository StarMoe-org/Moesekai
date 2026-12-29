import type { Application } from "pixi.js";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { getAssetLine } from "@/lib/assets";
import { pickDefaultChibiAnimation } from "@/lib/chibi/catalog";
import { canEncodeWebpCanvas } from "@/lib/chibi/export";
import {
    canCreateWebGLContext,
    loadChibiSpineModel,
    loadSpineModules,
    type PixiModule,
    type SpineModule,
} from "@/lib/chibi/spine-runtime";
import type { ChibiCatalogItem } from "@/types/chibi";

/** Minimal item descriptor needed to render or look up a chibi catalog thumbnail. */
export type ChibiThumbnailInput = Pick<
    ChibiCatalogItem,
    "modelName" | "family" | "sourceRegion"
>;

const OFFSCREEN_SIZE = 320;
const OFFSCREEN_FIT_SIZE = 276;
const OUTPUT_SIZE = 192;
const OUTPUT_PADDING = 10;

const IDB_NAME = "moesekai-chibi-thumbs-v1";
const IDB_STORE = "thumbs";
const IDB_MAX_ENTRIES = 600;

interface StoredThumbRecord {
    key: string;
    blob: Blob;
    updatedAt: number;
}

interface PendingJob {
    key: string;
    item: ChibiThumbnailInput;
    source: AssetSourceType;
    waiters: Set<JobWaiter>;
    abortController: AbortController;
    running: boolean;
}

interface JobWaiter {
    resolve: (url: string | null) => void;
    signal?: AbortSignal;
    onAbort?: () => void;
}

const memoryCache = new Map<string, string>();
const inFlightJobs = new Map<string, PendingJob>();
const renderQueue: PendingJob[] = [];

let workerActive = false;
let webglAvailable: boolean | null = null;
let sharedAppPromise: Promise<SharedOffscreenContext | null> | null = null;
let sharedApp: SharedOffscreenContext | null = null;
let idbPromise: Promise<IDBDatabase | null> | null = null;
let idbWriteCount = 0;

interface SharedOffscreenContext {
    pixi: PixiModule;
    spine: SpineModule;
    app: Application;
    probeCanvas: HTMLCanvasElement;
    probeCtx: CanvasRenderingContext2D;
    outCanvas: HTMLCanvasElement;
    outCtx: CanvasRenderingContext2D;
    useWebp: boolean;
    handleContextLost: (event: Event) => void;
}

/** Builds a stable cache key scoped to asset line, source region, and model name. */
export function getChibiThumbnailCacheKey(
    item: ChibiThumbnailInput,
    source: AssetSourceType = "main-jp"
): string {
    return `${getAssetLine(source)}:${item.sourceRegion}:${item.modelName}`;
}

/** Synchronously returns an already-rendered thumbnail object URL from in-memory cache, or null. */
export function getCachedChibiThumbnail(
    item: ChibiThumbnailInput,
    source: AssetSourceType = "main-jp"
): string | null {
    return memoryCache.get(getChibiThumbnailCacheKey(item, source)) ?? null;
}

function openThumbDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (idbPromise) return idbPromise;

    idbPromise = new Promise<IDBDatabase | null>((resolve) => {
        try {
            const req = indexedDB.open(IDB_NAME, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(IDB_STORE)) {
                    const store = db.createObjectStore(IDB_STORE, { keyPath: "key" });
                    store.createIndex("updatedAt", "updatedAt", { unique: false });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        } catch {
            resolve(null);
        }
    });

    return idbPromise;
}

async function readBlobFromIdb(key: string): Promise<Blob | null> {
    const db = await openThumbDb();
    if (!db) return null;
    return new Promise<Blob | null>((resolve) => {
        try {
            const tx = db.transaction(IDB_STORE, "readonly");
            const store = tx.objectStore(IDB_STORE);
            const req = store.get(key);
            req.onsuccess = () => {
                const record = req.result as StoredThumbRecord | undefined;
                resolve(record?.blob instanceof Blob ? record.blob : null);
            };
            req.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

async function writeBlobToIdb(key: string, blob: Blob): Promise<void> {
    const db = await openThumbDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
        try {
            const tx = db.transaction(IDB_STORE, "readwrite");
            const store = tx.objectStore(IDB_STORE);
            const record: StoredThumbRecord = {
                key,
                blob,
                updatedAt: Date.now(),
            };
            store.put(record);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
        } catch {
            resolve();
        }
    });

    // Periodically prune oldest entries if cache grows past soft cap.
    idbWriteCount += 1;
    if (idbWriteCount % 40 === 0) {
        void pruneThumbDb(db);
    }
}

async function pruneThumbDb(db: IDBDatabase): Promise<void> {
    await new Promise<void>((resolve) => {
        try {
            const tx = db.transaction(IDB_STORE, "readwrite");
            const store = tx.objectStore(IDB_STORE);
            const countReq = store.count();
            countReq.onsuccess = () => {
                const excess = countReq.result - IDB_MAX_ENTRIES;
                if (excess <= 0) {
                    resolve();
                    return;
                }
                const index = store.index("updatedAt");
                let deleted = 0;
                const cursorReq = index.openCursor();
                cursorReq.onsuccess = () => {
                    const cursor = cursorReq.result;
                    if (!cursor || deleted >= excess) {
                        resolve();
                        return;
                    }
                    cursor.delete();
                    deleted += 1;
                    cursor.continue();
                };
                cursorReq.onerror = () => resolve();
            };
            countReq.onerror = () => resolve();
        } catch {
            resolve();
        }
    });
}

function storeInMemory(key: string, blob: Blob): string {
    const existing = memoryCache.get(key);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    memoryCache.set(key, url);
    return url;
}

function destroySharedContext(): void {
    const ctx = sharedApp;
    sharedApp = null;
    sharedAppPromise = null;
    if (!ctx) return;
    const view = ctx.app.view as unknown as HTMLCanvasElement;
    view.removeEventListener("webglcontextlost", ctx.handleContextLost);
    ctx.app.stage.removeChildren();
    try {
        ctx.app.destroy(true);
    } catch {
        // Ignore teardown errors if WebGL context was already lost.
    }
}

async function getSharedOffscreenContext(): Promise<SharedOffscreenContext | null> {
    if (typeof document === "undefined") return null;
    if (webglAvailable === false) return null;
    if (sharedApp) return sharedApp;
    if (sharedAppPromise) return sharedAppPromise;

    if (webglAvailable === null) {
        webglAvailable = canCreateWebGLContext();
        if (!webglAvailable) return null;
    }

    sharedAppPromise = (async () => {
        const { pixi, spine } = await loadSpineModules();
        const app = new pixi.Application({
            antialias: true,
            autoDensity: false,
            autoStart: false,
            backgroundAlpha: 0,
            preserveDrawingBuffer: true,
            resolution: 1,
            width: OFFSCREEN_SIZE,
            height: OFFSCREEN_SIZE,
        });

        const probeCanvas = document.createElement("canvas");
        probeCanvas.width = OFFSCREEN_SIZE;
        probeCanvas.height = OFFSCREEN_SIZE;
        const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

        const outCanvas = document.createElement("canvas");
        outCanvas.width = OUTPUT_SIZE;
        outCanvas.height = OUTPUT_SIZE;
        const outCtx = outCanvas.getContext("2d");

        if (!probeCtx || !outCtx) {
            app.destroy(true);
            return null;
        }

        const handleContextLost = (event: Event): void => {
            event.preventDefault();
            destroySharedContext();
        };
        const view = app.view as unknown as HTMLCanvasElement;
        view.addEventListener("webglcontextlost", handleContextLost, false);

        const ctx: SharedOffscreenContext = {
            pixi,
            spine,
            app,
            probeCanvas,
            probeCtx,
            outCanvas,
            outCtx,
            useWebp: canEncodeWebpCanvas(),
            handleContextLost,
        };
        sharedApp = ctx;
        return ctx;
    })().catch(() => {
        sharedAppPromise = null;
        return null;
    });

    return sharedAppPromise;
}

function findOpaquePixelBounds(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number
): { left: number; top: number; width: number; height: number } | null {
    const { data } = ctx.getImageData(0, 0, width, height);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y += 1) {
        const rowOffset = y * width * 4;
        for (let x = 0; x < width; x += 1) {
            if (data[rowOffset + x * 4 + 3] > 8) {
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

function canvasToThumbBlob(canvas: HTMLCanvasElement, useWebp: boolean): Promise<Blob | null> {
    return new Promise<Blob | null>((resolve) => {
        if (useWebp) {
            canvas.toBlob(
                (blob) => {
                    if (blob && blob.type === "image/webp") {
                        resolve(blob);
                    } else {
                        canvas.toBlob(resolve, "image/png");
                    }
                },
                "image/webp",
                0.88
            );
            return;
        }
        canvas.toBlob(resolve, "image/png");
    });
}

async function renderThumbnailBlob(
    item: ChibiThumbnailInput,
    source: AssetSourceType,
    signal: AbortSignal
): Promise<Blob | null> {
    signal.throwIfAborted();
    const ctx = await getSharedOffscreenContext();
    if (!ctx) return null;
    signal.throwIfAborted();

    const model = await loadChibiSpineModel({
        modelName: item.modelName,
        family: item.family,
        sourceRegion: item.sourceRegion,
        assetSource: source,
        signal,
    });

    try {
        signal.throwIfAborted();

        const defaultAnim = pickDefaultChibiAnimation(model.animationNames);
        if (defaultAnim) {
            model.setAnimation(defaultAnim, false);
        }
        model.setShadow(false);

        const spineObj = model.spineObject;
        spineObj.update(0);
        spineObj.state.apply(spineObj.skeleton);
        spineObj.skeleton.updateWorldTransform();

        // Measure Spine skeleton bounds so the model fits cleanly inside the offscreen WebGL buffer.
        const offset = new ctx.spine.Vector2();
        const size = new ctx.spine.Vector2();
        spineObj.skeleton.getBounds(offset, size, []);

        const boundsW = size.x > 1 ? size.x : 720;
        const boundsH = size.y > 1 ? size.y : 720;
        const centerX = size.x > 1 ? offset.x + size.x * 0.5 : 0;
        const centerY = size.y > 1 ? offset.y + size.y * 0.5 : -340;

        const fitScale = OFFSCREEN_FIT_SIZE / Math.max(boundsW, boundsH, 1);
        spineObj.scale.set(fitScale, fitScale);
        spineObj.position.set(
            OFFSCREEN_SIZE * 0.5 - centerX * fitScale,
            OFFSCREEN_SIZE * 0.5 - centerY * fitScale
        );

        ctx.app.stage.addChild(spineObj);
        try {
            ctx.app.render();

            const view = ctx.app.view as unknown as HTMLCanvasElement;
            ctx.probeCtx.clearRect(0, 0, OFFSCREEN_SIZE, OFFSCREEN_SIZE);
            ctx.probeCtx.drawImage(view, 0, 0, OFFSCREEN_SIZE, OFFSCREEN_SIZE);

            const tight = findOpaquePixelBounds(ctx.probeCtx, OFFSCREEN_SIZE, OFFSCREEN_SIZE);
            ctx.outCtx.clearRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

            if (tight) {
                const maxSide = OUTPUT_SIZE - OUTPUT_PADDING * 2;
                const drawScale = maxSide / Math.max(tight.width, tight.height, 1);
                const drawW = tight.width * drawScale;
                const drawH = tight.height * drawScale;
                const drawX = (OUTPUT_SIZE - drawW) * 0.5;
                const drawY = (OUTPUT_SIZE - drawH) * 0.5;
                ctx.outCtx.imageSmoothingEnabled = true;
                ctx.outCtx.imageSmoothingQuality = "high";
                ctx.outCtx.drawImage(
                    ctx.probeCanvas,
                    tight.left,
                    tight.top,
                    tight.width,
                    tight.height,
                    drawX,
                    drawY,
                    drawW,
                    drawH
                );
            } else {
                ctx.outCtx.drawImage(ctx.probeCanvas, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
            }
        } finally {
            ctx.app.stage.removeChild(spineObj);
        }

        return await canvasToThumbBlob(ctx.outCanvas, ctx.useWebp);
    } finally {
        model.destroy();
    }
}

function settleJob(job: PendingJob, url: string | null): void {
    inFlightJobs.delete(job.key);
    for (const waiter of job.waiters) {
        if (waiter.signal && waiter.onAbort) {
            waiter.signal.removeEventListener("abort", waiter.onAbort);
        }
        waiter.resolve(url);
    }
    job.waiters.clear();
}

function removeFromQueue(job: PendingJob): void {
    const idx = renderQueue.indexOf(job);
    if (idx >= 0) {
        renderQueue.splice(idx, 1);
    }
}

function yieldToBrowser(): Promise<void> {
    return new Promise((resolve) => {
        if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(() => resolve());
        } else {
            setTimeout(resolve, 0);
        }
    });
}

async function pumpQueue(): Promise<void> {
    if (workerActive) return;
    workerActive = true;
    try {
        while (renderQueue.length > 0) {
            const job = renderQueue.shift();
            if (!job || job.waiters.size === 0 || job.abortController.signal.aborted) {
                if (job) inFlightJobs.delete(job.key);
                continue;
            }

            const existingMem = memoryCache.get(job.key);
            if (existingMem) {
                settleJob(job, existingMem);
                continue;
            }

            job.running = true;
            try {
                const blob = await renderThumbnailBlob(
                    job.item,
                    job.source,
                    job.abortController.signal
                );
                if (blob && !job.abortController.signal.aborted) {
                    const url = storeInMemory(job.key, blob);
                    void writeBlobToIdb(job.key, blob);
                    settleJob(job, url);
                } else {
                    settleJob(job, null);
                }
            } catch {
                settleJob(job, null);
            } finally {
                job.running = false;
            }

            // Yield one animation frame between renders so catalog scrolling stays responsive.
            if (renderQueue.length > 0) {
                await yieldToBrowser();
            }
        }
    } finally {
        workerActive = false;
        if (renderQueue.length > 0) {
            void pumpQueue();
        }
    }
}

/**
 * Requests a direct visual preview thumbnail URL for a chibi catalog item.
 * Checks in-memory cache first, then IndexedDB, and finally queues a single-concurrency
 * offscreen WebGL Spine render. Passing an AbortSignal immediately cancels offscreen
 * queued work when cards scroll out of view.
 */
export async function requestChibiThumbnail(
    item: ChibiThumbnailInput,
    source: AssetSourceType = "main-jp",
    signal?: AbortSignal
): Promise<string | null> {
    if (signal?.aborted) return null;

    const key = getChibiThumbnailCacheKey(item, source);
    const cached = memoryCache.get(key);
    if (cached) return cached;

    // Fast path: check IndexedDB without waiting behind the WebGL render queue.
    const storedBlob = await readBlobFromIdb(key);
    if (signal?.aborted) return null;
    if (storedBlob) {
        return storeInMemory(key, storedBlob);
    }

    // Re-check memory cache in case another caller completed while we read IDB.
    const cachedAfterIdb = memoryCache.get(key);
    if (cachedAfterIdb) return cachedAfterIdb;

    return new Promise<string | null>((resolve) => {
        if (signal?.aborted) {
            resolve(null);
            return;
        }

        let job = inFlightJobs.get(key);
        if (!job) {
            job = {
                key,
                item,
                source,
                waiters: new Set(),
                abortController: new AbortController(),
                running: false,
            };
            inFlightJobs.set(key, job);
            renderQueue.push(job);
        }

        const activeJob = job;
        const waiter: JobWaiter = { resolve, signal };

        if (signal) {
            const onAbort = (): void => {
                if (!activeJob.waiters.delete(waiter)) return;
                resolve(null);
                // Cancel the underlying job if no caller still wants this thumbnail.
                if (activeJob.waiters.size === 0) {
                    activeJob.abortController.abort();
                    if (!activeJob.running) {
                        removeFromQueue(activeJob);
                        inFlightJobs.delete(activeJob.key);
                    }
                }
            };
            waiter.onAbort = onAbort;
            signal.addEventListener("abort", onAbort, { once: true });
        }

        activeJob.waiters.add(waiter);
        void pumpQueue();
    });
}

/**
 * Releases all in-memory thumbnail object URLs (IndexedDB cache remains intact).
 * Safe to leave uncalled across tab switches so previews stay instant.
 */
export function clearChibiThumbnailMemoryCache(): void {
    for (const url of memoryCache.values()) {
        URL.revokeObjectURL(url);
    }
    memoryCache.clear();
}

/**
 * Aborts queued thumbnail work and destroys the shared offscreen WebGL context.
 */
export function disposeChibiThumbnailRenderer(): void {
    for (const job of renderQueue.splice(0, renderQueue.length)) {
        job.abortController.abort();
        settleJob(job, null);
    }
    for (const job of inFlightJobs.values()) {
        job.abortController.abort();
    }
    destroySharedContext();
}
