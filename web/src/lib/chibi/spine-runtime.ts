import type { Spine } from "@esotericsoftware/spine-pixi";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import {
    getAreaSdAtlasPngUrl,
    getAreaSdAtlasTextUrl,
    getAreaSdSkeletonUrl,
    getAssetLine,
    getAssetSourceFallbackOrder,
} from "@/lib/assets";
import type { ChibiFamily, ChibiSourceRegion } from "@/types/chibi";

export type PixiModule = typeof import("pixi.js");
export type SpineModule = typeof import("@esotericsoftware/spine-pixi");

export interface LoadedSpineModules {
    pixi: PixiModule;
    spine: SpineModule;
}

let spineModulesPromise: Promise<LoadedSpineModules> | null = null;

/** Lazily loads PixiJS 7 and Spine 4.1 runtime modules in the browser. */
export function loadSpineModules(): Promise<LoadedSpineModules> {
    if (!spineModulesPromise) {
        spineModulesPromise = Promise.all([
            import("pixi.js"),
            import("@esotericsoftware/spine-pixi"),
        ])
            .then(([pixi, spine]) => ({ pixi, spine }))
            .catch((error: unknown) => {
                spineModulesPromise = null;
                throw error;
            });
    }
    return spineModulesPromise;
}

/** Checks whether the current browser can create a WebGL context. */
export function canCreateWebGLContext(): boolean {
    if (typeof document === "undefined") return false;
    try {
        const canvas = document.createElement("canvas");
        const gl =
            canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ??
            canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) ??
            canvas.getContext("experimental-webgl");
        if (!gl) return false;
        const loseContext = (gl as WebGLRenderingContext).getExtension?.("WEBGL_lose_context");
        loseContext?.loseContext();
        return true;
    } catch {
        return false;
    }
}

export interface LoadedChibiSpineModel {
    readonly spineObject: Spine;
    readonly animationNames: readonly string[];
    readonly premultiplied: boolean;
    getAnimationDuration(name: string): number;
    setAnimation(name: string, loop: boolean): boolean;
    setShadow(enabled: boolean): void;
    destroy(): void;
}

const skeletonBytesCache = new Map<string, Promise<Uint8Array>>();

async function fetchWithFallback(
    urls: readonly string[],
    signal?: AbortSignal
): Promise<Response> {
    let lastError: unknown;
    for (const url of urls) {
        signal?.throwIfAborted();
        try {
            const response = await fetch(url, { signal });
            if (response.ok) return response;
            lastError = new Error(`HTTP ${response.status} loading ${url}`);
        } catch (error) {
            if (signal?.aborted) throw error;
            lastError = error;
        }
    }
    throw lastError ?? new Error("All asset source endpoints failed");
}

function loadSkeletonBytes(
    family: ChibiFamily,
    source: AssetSourceType
): Promise<Uint8Array> {
    const cacheKey = `${getAssetLine(source)}:${family}`;
    const cached = skeletonBytesCache.get(cacheKey);
    if (cached) return cached;

    const urls = getAssetSourceFallbackOrder(source).map((candidate) =>
        getAreaSdSkeletonUrl(family, candidate)
    );
    // Do not attach a single caller's AbortSignal because this skeleton is shared across models.
    const pending = fetchWithFallback(urls)
        .then((response) => response.arrayBuffer())
        .then((buffer) => new Uint8Array(buffer))
        .catch((error: unknown) => {
            if (skeletonBytesCache.get(cacheKey) === pending) {
                skeletonBytesCache.delete(cacheKey);
            }
            throw error;
        });

    skeletonBytesCache.set(cacheKey, pending);
    return pending;
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!signal) return promise;
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
        const onAbort = (): void => reject(signal.reason);
        signal.addEventListener("abort", onAbort, { once: true });
        promise.then(resolve, reject).finally(() => {
            signal.removeEventListener("abort", onAbort);
        });
    });
}

async function loadAtlasTexture(
    pixi: PixiModule,
    urls: readonly string[],
    premultiplied: boolean,
    signal?: AbortSignal
): Promise<import("pixi.js").BaseTexture> {
    let lastError: unknown;
    for (const url of urls) {
        signal?.throwIfAborted();
        // Build BaseTexture directly with createBitmap: false so PMA RGB pixels are preserved untouched.
        const baseTexture = new pixi.BaseTexture(
            new pixi.ImageResource(url, {
                autoLoad: false,
                createBitmap: false,
                crossorigin: "anonymous",
            }),
            {
                alphaMode: premultiplied ? pixi.ALPHA_MODES.PMA : pixi.ALPHA_MODES.UNPACK,
            }
        );
        try {
            await abortable(baseTexture.resource.load(), signal);
            if (signal?.aborted) {
                baseTexture.destroy();
                signal.throwIfAborted();
            }
            return baseTexture;
        } catch (error) {
            baseTexture.destroy();
            if (signal?.aborted) throw error;
            lastError = error;
        }
    }
    throw lastError ?? new Error("Failed to load chibi atlas PNG texture");
}

export interface LoadChibiModelParams {
    modelName: string;
    family: ChibiFamily;
    sourceRegion: ChibiSourceRegion;
    assetSource?: AssetSourceType;
    signal?: AbortSignal;
}

/**
 * Loads one Spine 4.1 chibi instance by pairing the family's shared .skel binary
 * with the model's sekai_atlas.atlas.txt and lossless sekai_atlas.png texture.
 */
export async function loadChibiSpineModel({
    modelName,
    family,
    sourceRegion,
    assetSource = "main-jp",
    signal,
}: LoadChibiModelParams): Promise<LoadedChibiSpineModel> {
    signal?.throwIfAborted();

    const fallbackSources = getAssetSourceFallbackOrder(assetSource);
    const atlasUrls = fallbackSources.map((candidate) =>
        getAreaSdAtlasTextUrl(modelName, sourceRegion, candidate)
    );
    const pngUrls = fallbackSources.map((candidate) =>
        getAreaSdAtlasPngUrl(modelName, sourceRegion, candidate)
    );

    const [{ pixi, spine }, atlasText, skeletonBytes] = await Promise.all([
        abortable(loadSpineModules(), signal),
        fetchWithFallback(atlasUrls, signal).then((res) => res.text()),
        abortable(loadSkeletonBytes(family, assetSource), signal),
    ]);

    signal?.throwIfAborted();

    const atlas = new spine.TextureAtlas(atlasText);
    const premultiplied = atlas.pages.every((page) => page.pma);

    let baseTexture: import("pixi.js").BaseTexture | null = null;
    let spineObject: Spine | null = null;
    let destroyed = false;

    const release = (): void => {
        if (destroyed) return;
        destroyed = true;
        spineObject?.destroy({ children: true });
        spineObject = null;
        atlas.dispose();
        baseTexture?.destroy();
        baseTexture = null;
    };

    try {
        baseTexture = await loadAtlasTexture(pixi, pngUrls, premultiplied, signal);
        for (const page of atlas.pages) {
            page.setTexture(spine.SpineTexture.from(baseTexture));
        }

        const parser = new spine.SkeletonBinary(new spine.AtlasAttachmentLoader(atlas));
        const skeletonData = parser.readSkeletonData(skeletonBytes);
        spineObject = new spine.Spine(skeletonData, { autoUpdate: false });
        spineObject.state.data.defaultMix = 0;

        if (signal?.aborted) {
            release();
            signal.throwIfAborted();
        }
    } catch (error) {
        release();
        throw error;
    }

    const createdSpine = spineObject;
    sanitizeStaticPoseAnimations(createdSpine.skeleton.data, spine);
    const animationNames = createdSpine.skeleton.data.animations.map((a) => a.name);

    // Cache original AttachmentTimeline attachment names for the "shadow" slot on this model's own SkeletonData.
    let originalShadowNames: Map<unknown, (string | null)[]> | null = null;
    let shadowEnabled = true;

    const applyShadowSlotAttachment = (enabled: boolean): void => {
        const data = createdSpine.skeleton.data;
        const slotData = data.findSlot("shadow");
        const liveSlot = createdSpine.skeleton.findSlot("shadow");
        if (!slotData || !liveSlot) return;
        if (!enabled) {
            liveSlot.setAttachment(null);
        } else if (slotData.attachmentName) {
            liveSlot.setAttachment(
                createdSpine.skeleton.getAttachment(slotData.index, slotData.attachmentName)
            );
        }
    };

    return {
        spineObject: createdSpine,
        animationNames,
        premultiplied,
        getAnimationDuration(name: string): number {
            return createdSpine.skeleton.data.findAnimation(name)?.duration ?? 0;
        },
        setAnimation(name: string, loop: boolean): boolean {
            if (destroyed || !createdSpine.skeleton.data.findAnimation(name)) return false;
            createdSpine.skeleton.setToSetupPose();
            createdSpine.state.setAnimation(0, name, loop);
            if (!shadowEnabled) {
                applyShadowSlotAttachment(false);
            }
            return true;
        },
        setShadow(enabled: boolean): void {
            if (destroyed) return;
            shadowEnabled = enabled;
            const data = createdSpine.skeleton.data;
            const slotData = data.findSlot("shadow");
            if (!slotData) return;

            if (!originalShadowNames) {
                originalShadowNames = new Map();
            }
            for (const animation of data.animations) {
                for (const timeline of animation.timelines) {
                    if (
                        !(timeline instanceof spine.AttachmentTimeline) ||
                        timeline.slotIndex !== slotData.index
                    ) {
                        continue;
                    }
                    if (!originalShadowNames.has(timeline)) {
                        originalShadowNames.set(timeline, [...timeline.attachmentNames]);
                    }
                    const originals = originalShadowNames.get(timeline) ?? [];
                    timeline.attachmentNames = originals.map((attName) =>
                        enabled ? attName : null
                    );
                }
            }

            applyShadowSlotAttachment(enabled);
        },
        destroy: release,
    };
}

/**
 * Upstream v2_sd_main.skel (v2_pose_default) and sd_main.skel (pose_default) are static
 * bind poses whose bone/attachment/deform timelines all end at t=0, but contain stray
 * DrawOrderTimeline keyframes at t=0.667s and t=0.833s that momentarily pop F_twintailL
 * in front of F_accehairLf/bangs and F_earingR to the top of the draw order.
 * Clamping DrawOrderTimeline on zero-motion pose animations to t=0 eliminates the loop flicker.
 */
function sanitizeStaticPoseAnimations(
    skeletonData: Spine["skeleton"]["data"],
    spine: SpineModule
): void {
    for (const animation of skeletonData.animations) {
        if (animation.duration <= 0) continue;
        let hasMotionTimeline = false;
        let hasMultiKeyDrawOrder = false;

        for (const timeline of animation.timelines) {
            if (timeline instanceof spine.DrawOrderTimeline) {
                if (timeline.frames.length > 1) {
                    hasMultiKeyDrawOrder = true;
                }
                continue;
            }
            if (timeline.getDuration() > 0) {
                hasMotionTimeline = true;
                break;
            }
        }

        if (hasMotionTimeline || !hasMultiKeyDrawOrder) continue;

        for (const timeline of animation.timelines) {
            if (timeline instanceof spine.DrawOrderTimeline && timeline.frames.length > 1) {
                timeline.frames = [0];
                timeline.drawOrders = [timeline.drawOrders[0] ?? null];
            }
        }
        animation.duration = 0;
    }
}
