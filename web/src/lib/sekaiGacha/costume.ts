/**
 * Gacha 3D Dress-up persistence, `/costume-3d` handoff parsing, and Route A
 * canonical asset resolver (reads `storage.pjsk.moe` directly — zero backend).
 */
import { loadCatalog, openOutputRoles } from "@/lib/costume3d/data";
import {
    DEFAULT_HAIR_SWAP_CONFIG,
    DEFAULT_HAIR_SWAP_TWEAKS,
    bytesToBase64,
    loadRgbaImage,
    parseGlbFaceModel,
    rgbaToPngDataUrl,
    runHairSwapPipeline,
    type HairSwapConfig,
    type HairSwapSummary,
} from "@/lib/costume3d/hairSwap";
import {
    hairOptions,
    parseHairSwapParams,
    resolveDonorFaceAsset,
} from "@/lib/costume3d/look";
import type { Costume3dPublication } from "@/lib/costume3d/publication";
import { faceIdFromAsset } from "@/lib/costume3d/stage";
import type { Costume3dCatalog, Costume3dPart, Costume3dPartModel } from "@/types/costume3d";
import type {
    SekaiGachaCanonicalCostume,
    SekaiGachaCanonicalPart,
    SekaiGachaColorUrls,
} from "./protocol";

export const GACHA_COSTUME_STORAGE_KEY = "moesekai_gacha_3d_costume_v1";

/** Default official heights (cm) for characters 1–26 (matching SekaiGachaCostume). */
const CHARACTER_HEIGHT_CM: Record<number, number> = {
    1: 162, 2: 160, 3: 166, 4: 159,
    5: 159, 6: 163, 7: 156, 8: 168,
    9: 156, 10: 160, 11: 176, 12: 179,
    13: 173, 14: 152, 15: 156, 16: 182,
    17: 154, 18: 162, 19: 158, 20: 165,
    21: 158, 22: 152, 23: 156, 24: 162, 25: 167, 26: 175,
};

export interface GachaCostumeSelection {
    enabled: boolean;
    characterId: number;
    unit: string;
    costumeNumber: number | null;
    colorId: number;
    /** Explicit body part costume3dId (optional; falls back to costumeNumber+colorId or default). */
    bodyId: number | null;
    /** Explicit hair part costume3dId (null = role default hair). */
    hairId: number | null;
    /** Explicit head part costume3dId (0 = none, null = follow costume / default). */
    headId: number | null;
    normalizeHeight: boolean;
    stripExtraCurves: boolean;
    hairSwap: HairSwapConfig;
}

export const DEFAULT_GACHA_COSTUME_SELECTION: GachaCostumeSelection = {
    enabled: false,
    characterId: 21,
    unit: "piapro",
    costumeNumber: null,
    colorId: 1,
    bodyId: null,
    hairId: null,
    headId: null,
    normalizeHeight: true,
    stripExtraCurves: true,
    hairSwap: { ...DEFAULT_HAIR_SWAP_CONFIG, tweaks: { ...DEFAULT_HAIR_SWAP_TWEAKS } },
};

export function readSavedGachaCostume(): GachaCostumeSelection {
    if (typeof window === "undefined") return { ...DEFAULT_GACHA_COSTUME_SELECTION };
    try {
        const raw = localStorage.getItem(GACHA_COSTUME_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_GACHA_COSTUME_SELECTION };
        const parsed = JSON.parse(raw) as Partial<GachaCostumeSelection>;
        if (!parsed || typeof parsed !== "object") return { ...DEFAULT_GACHA_COSTUME_SELECTION };
        return {
            ...DEFAULT_GACHA_COSTUME_SELECTION,
            ...parsed,
            characterId: typeof parsed.characterId === "number" && parsed.characterId >= 1 && parsed.characterId <= 26
                ? parsed.characterId
                : 21,
            unit: typeof parsed.unit === "string" && parsed.unit ? parsed.unit : "piapro",
            colorId: typeof parsed.colorId === "number" && parsed.colorId >= 1 ? parsed.colorId : 1,
            hairSwap: {
                ...DEFAULT_HAIR_SWAP_CONFIG,
                ...(parsed.hairSwap ?? {}),
                tweaks: {
                    ...DEFAULT_HAIR_SWAP_TWEAKS,
                    ...(parsed.hairSwap?.tweaks ?? {}),
                },
            },
        };
    } catch {
        return { ...DEFAULT_GACHA_COSTUME_SELECTION };
    }
}

export function saveGachaCostume(selection: GachaCostumeSelection): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.setItem(GACHA_COSTUME_STORAGE_KEY, JSON.stringify(selection));
    } catch {
        // storage unavailable
    }
}

/** Parses `/gacha-simulator?fromCostume3d=1&...` handoff params into a `GachaCostumeSelection`. */
export function parseCostume3dHandoff(params: URLSearchParams): GachaCostumeSelection | null {
    if (params.get("fromCostume3d") !== "1") return null;
    const num = (key: string, min: number): number | null => {
        const raw = params.get(key);
        if (raw == null || !/^\d+$/.test(raw)) return null;
        const v = Number(raw);
        return Number.isSafeInteger(v) && v >= min ? v : null;
    };
    const characterId = num("ch", 1);
    const unit = params.get("u")?.trim() ?? "";
    if (!characterId || !/^[a-z_]+$/.test(unit)) return null;

    const existing = readSavedGachaCostume();
    const hairSwap = parseHairSwapParams(params);
    return {
        ...existing,
        enabled: true,
        characterId,
        unit,
        costumeNumber: num("c", 1),
        colorId: num("col", 1) ?? 1,
        bodyId: num("bodyId", 1),
        hairId: num("hairId", 1),
        headId: num("headId", 0),
        hairSwap,
    };
}

/** Resolves one `costume-model` asset's canonical GLB + components + PNG texture URLs. */
async function resolveCanonicalPart(
    publication: Costume3dPublication,
    assetName: string,
): Promise<SekaiGachaCanonicalPart> {
    const asset = await publication.asset(assetName);
    const modelFile = publication.member(asset, "model");
    const componentsFile = publication.file(asset, "components");
    const textures: Record<string, string> = {};
    for (const member of asset.members) {
        const match = /^texture\/(\d+)$/.exec(member.role);
        if (!match) continue;
        const file = publication.file(asset, member.role);
        if (file) textures[match[1]] = file.url;
    }
    return {
        modelUrl: modelFile.url,
        ...(componentsFile ? { componentsUrl: componentsFile.url } : {}),
        textures,
    };
}

async function resolveColorUrls(
    publication: Costume3dPublication,
    colors: Costume3dPartModel["colors"],
): Promise<SekaiGachaColorUrls | undefined> {
    if (!colors) return undefined;
    const fetchOne = async (name?: string) => {
        if (!name) return undefined;
        const asset = await publication.asset(name);
        return publication.member(asset, "image").url;
    };
    const [colorUrl, shadowUrl, valueUrl] = await Promise.all([
        fetchOne(colors.color),
        fetchOne(colors.shadow),
        fetchOne(colors.value),
    ]);
    if (!colorUrl && !shadowUrl && !valueUrl) return undefined;
    return { colorUrl, shadowUrl, valueUrl };
}

function pickPartsFromCatalog(
    catalog: Costume3dCatalog,
    selection: GachaCostumeSelection,
): {
    bodyPart: Costume3dPart;
    faceAsset: string;
    accessoryPart: Costume3dPart | null;
} {
    const bodies = catalog.parts.filter(p => p.slot === "body" && p.model);
    const hairs = hairOptions(catalog);
    const heads = catalog.parts.filter(p => p.slot === "head" && p.model);

    const bodyPart =
        (selection.bodyId != null ? bodies.find(p => p.costume3dId === selection.bodyId) : undefined)
        ?? (selection.costumeNumber != null
            ? bodies.find(p => p.costumeNumber === selection.costumeNumber && p.colorId === selection.colorId)
                ?? bodies.find(p => p.costumeNumber === selection.costumeNumber)
            : undefined)
        ?? bodies.find(p => p.costume3dId === catalog.role.defaultBody)
        ?? bodies[0];

    if (!bodyPart?.model) {
        throw new Error(`No 3D body model found for character ${catalog.role.characterId}-${catalog.role.unit}`);
    }

    // When using a donor's dedicated full-head headgear (`head_and_hair`) without an explicit
    // target headgear choice, suppress the target character's default accessory so two hats do not stack.
    const suppressDefaultHead = selection.hairSwap.enabled
        && selection.hairSwap.donorHeadId != null
        && selection.headId == null;

    const headPart = selection.headId === 0 || suppressDefaultHead
        ? null
        : (selection.headId != null ? heads.find(p => p.costume3dId === selection.headId) : undefined)
            ?? (selection.headId == null && selection.costumeNumber != null
                ? heads.find(p => p.costumeNumber === selection.costumeNumber && p.colorId === selection.colorId)
                    ?? heads.find(p => p.costumeNumber === selection.costumeNumber)
                : undefined)
            ?? (selection.headId == null && selection.costumeNumber == null
                ? heads.find(p => p.costume3dId === catalog.role.defaultHead)
                : undefined)
            ?? null;

    const hairPart =
        (selection.hairId != null ? hairs.find(p => p.costume3dId === selection.hairId) : undefined)
        ?? (headPart && catalog.defaultHairs[String(headPart.costume3dId)]
            ? hairs.find(p => p.costume3dId === catalog.defaultHairs[String(headPart.costume3dId)])
            : undefined)
        ?? hairs.find(p => p.costume3dId === catalog.role.defaultHair)
        ?? hairs[0];

    const isFullHead = headPart?.headType === "head_and_hair" && Boolean(headPart.model);
    const faceAsset = (isFullHead ? headPart!.model!.asset : hairPart?.model?.asset) ?? "";
    if (!faceAsset) {
        throw new Error(`No 3D face model found for character ${catalog.role.characterId}-${catalog.role.unit}`);
    }

    const accessoryPart = !isFullHead && headPart?.model ? headPart : null;
    return { bodyPart, faceAsset, accessoryPart };
}

export function gachaCostumeCacheKey(selection: GachaCostumeSelection, region: string): string {
    const hs = selection.hairSwap;
    return JSON.stringify({
        r: region,
        ch: selection.characterId,
        u: selection.unit,
        c: selection.costumeNumber,
        col: selection.colorId,
        b: selection.bodyId,
        hr: selection.hairId,
        hd: selection.headId,
        nh: selection.normalizeHeight,
        sc: selection.stripExtraCurves,
        hs: hs.enabled
            ? {
                ch: hs.donorCharacterId,
                u: hs.donorUnit,
                hr: hs.donorHairId,
                hd: hs.donorHeadId,
                dye: hs.dyeEnabled,
                fh: hs.foreheadMode,
                acc: hs.stripDonorAcc,
            }
            : false,
    });
}

const resolvedCache = new Map<string, { payload: SekaiGachaCanonicalCostume; summary: HairSwapSummary | null }>();

/**
 * Resolves a saved `GachaCostumeSelection` into a ready-to-send canonical Route A
 * payload for Unity WebGL (`storage.pjsk.moe` GLB/PNG/components URLs + inline
 * browser-computed SHFD fit delta and dyed/rebaked PNG data URLs when hair swap is on).
 */
export async function resolveGachaCanonicalCostume(
    selection: GachaCostumeSelection,
    region: string,
    onProgress?: (stage: "catalog" | "models" | "hairSwap") => void,
): Promise<{ payload: SekaiGachaCanonicalCostume; summary: HairSwapSummary | null }> {
    const cacheKey = gachaCostumeCacheKey(selection, region);
    const cached = resolvedCache.get(cacheKey);
    if (cached) {
        if (cached.payload.hairSwap) {
            cached.payload = {
                ...cached.payload,
                hairSwap: { ...cached.payload.hairSwap, tweaks: { ...selection.hairSwap.tweaks } },
            };
        }
        return cached;
    }

    onProgress?.("catalog");
    const { publication, roles } = await openOutputRoles(region);
    const targetRole =
        roles.find(r => r.characterId === selection.characterId && r.unit === selection.unit)
        ?? roles.find(r => r.characterId === selection.characterId)
        ?? roles[0];
    if (!targetRole) throw new Error(`No 3D costume roles published for region ${region}`);

    const catalog = await loadCatalog(publication, targetRole);
    const { bodyPart, faceAsset, accessoryPart } = pickPartsFromCatalog(catalog, selection);

    onProgress?.("models");
    const [body, bodyColors, face, accessoryBase, accessoryColors, optionalTransformUrl] = await Promise.all([
        resolveCanonicalPart(publication, bodyPart.model!.asset),
        resolveColorUrls(publication, bodyPart.model!.colors),
        resolveCanonicalPart(publication, faceAsset),
        accessoryPart?.model ? resolveCanonicalPart(publication, accessoryPart.model.asset) : Promise.resolve(undefined),
        accessoryPart?.model ? resolveColorUrls(publication, accessoryPart.model.colors) : Promise.resolve(undefined),
        accessoryPart?.model
            ? publication.optionalTransformUrl(accessoryPart.model.asset).catch(() => null)
            : Promise.resolve(null),
    ]);

    const faceId = faceIdFromAsset(faceAsset) ?? "";
    let donorFaceId: string | undefined;
    let hairSwapPayload: SekaiGachaCanonicalCostume["hairSwap"];
    let summary: HairSwapSummary | null = null;

    if (selection.hairSwap.enabled && selection.hairSwap.donorCharacterId > 0) {
        const donorRole =
            roles.find(r => r.characterId === selection.hairSwap.donorCharacterId && r.unit === selection.hairSwap.donorUnit)
            ?? roles.find(r => r.characterId === selection.hairSwap.donorCharacterId);
        if (donorRole) {
            onProgress?.("hairSwap");
            const donorCatalog = await loadCatalog(publication, donorRole);
            const donorResolved = resolveDonorFaceAsset(donorCatalog, selection.hairSwap);
            if (donorResolved.asset) {
                const donorHairPart = await resolveCanonicalPart(publication, donorResolved.asset);
                donorFaceId = faceIdFromAsset(donorResolved.asset) ?? undefined;

                // Fetch both GLBs in parallel and run browser hair-swap engine.
                const [targetGlbBuf, donorGlbBuf] = await Promise.all([
                    fetch(face.modelUrl).then(r => {
                        if (!r.ok) throw new Error(`Target face GLB ${r.status}`);
                        return r.arrayBuffer();
                    }),
                    fetch(donorHairPart.modelUrl).then(r => {
                        if (!r.ok) throw new Error(`Donor hair GLB ${r.status}`);
                        return r.arrayBuffer();
                    }),
                ]);

                const targetParsed = parseGlbFaceModel(targetGlbBuf);
                const donorParsed = parseGlbFaceModel(donorGlbBuf);
                const targetFaceMesh = targetParsed.meshes.Face;
                const targetHairMesh = targetParsed.meshes.Hair ?? null;
                const donorFaceMesh = donorParsed.meshes.Face;
                const donorHairMesh = donorParsed.meshes.Hair;
                const donorAccMesh = donorParsed.meshes.Acc ?? null;

                if (targetFaceMesh && donorFaceMesh && donorHairMesh) {
                    const effectiveStripAcc = selection.hairSwap.donorHeadId != null ? false : selection.hairSwap.stripDonorAcc;
                    const loadSlot = async (
                        part: SekaiGachaCanonicalPart,
                        images: Array<{ uri?: string }>,
                        idx: number | null | undefined,
                    ) => {
                        if (idx == null) return null;
                        const uri = images[idx]?.uri ?? "";
                        const slotKey = /^texture\/(\d+)\.\w+$/.exec(uri)?.[1] ?? String(idx);
                        const url = part.textures[slotKey] ?? part.textures[String(idx)];
                        return url ? loadRgbaImage(url) : null;
                    };
                    const donorHairSub = donorHairMesh.submeshes.find(s => s.materialKind === "hair") ?? donorHairMesh.submeshes[0];
                    const targetHairSub = targetHairMesh?.submeshes.find(s => s.materialKind === "hair") ?? targetHairMesh?.submeshes[0];
                    const targetFaceSkinSub = targetFaceMesh.submeshes.find(s => s.materialKind === "face") ?? targetFaceMesh.submeshes[0];
                    const dye = selection.hairSwap.dyeEnabled;
                    const fh = selection.hairSwap.foreheadMode;

                    const [donorMainImg, donorShadowImg, targetHairMainImg, targetHairShadowImg, targetFaceMainImg, targetFaceShadowImg] = await Promise.all([
                        dye ? loadSlot(donorHairPart, donorParsed.images, donorHairSub?.texMainIndex) : Promise.resolve(null),
                        dye ? loadSlot(donorHairPart, donorParsed.images, donorHairSub?.texShadowIndex) : Promise.resolve(null),
                        dye ? loadSlot(face, targetParsed.images, targetHairSub?.texMainIndex) : Promise.resolve(null),
                        dye ? loadSlot(face, targetParsed.images, targetHairSub?.texShadowIndex) : Promise.resolve(null),
                        fh !== "raw" ? loadSlot(face, targetParsed.images, targetFaceSkinSub?.texMainIndex) : Promise.resolve(null),
                        fh !== "raw" ? loadSlot(face, targetParsed.images, targetFaceSkinSub?.texShadowIndex) : Promise.resolve(null),
                    ]);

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
                        skinShadowHex: catalog.role.skin.shadow1,
                        dyeEnabled: dye,
                        foreheadMode: fh,
                        stripDonorAcc: effectiveStripAcc,
                    });

                    summary = {
                        metrics: pipeline.fit.metrics,
                        swatches: pipeline.swatches,
                        elapsedMs: pipeline.elapsedMs,
                    };

                    hairSwapPayload = {
                        enabled: true,
                        donorHair: donorHairPart,
                        stripDonorAcc: effectiveStripAcc,
                        fitDeltaBase64: bytesToBase64(pipeline.fit.deltaBytes),
                        ...(pipeline.dyedMain ? { hairMainDataUrl: rgbaToPngDataUrl(pipeline.dyedMain) } : {}),
                        ...(pipeline.dyedShadow ? { hairShadowDataUrl: rgbaToPngDataUrl(pipeline.dyedShadow) } : {}),
                        ...(pipeline.dyedPosXMain ? { hairPosXMainDataUrl: rgbaToPngDataUrl(pipeline.dyedPosXMain) } : {}),
                        ...(pipeline.dyedPosXShadow ? { hairPosXShadowDataUrl: rgbaToPngDataUrl(pipeline.dyedPosXShadow) } : {}),
                        ...(pipeline.foreheadMain ? { faceMainDataUrl: rgbaToPngDataUrl(pipeline.foreheadMain) } : {}),
                        ...(pipeline.foreheadShadow ? { faceShadowDataUrl: rgbaToPngDataUrl(pipeline.foreheadShadow) } : {}),
                        tweaks: { ...selection.hairSwap.tweaks },
                    };
                }
            }
        }
    }

    const payload: SekaiGachaCanonicalCostume = {
        mode: "canonical",
        characterId: targetRole.characterId,
        unit: targetRole.unit,
        faceId,
        ...(donorFaceId ? { donorFaceId } : {}),
        body,
        ...(bodyColors ? { bodyColors } : {}),
        face,
        ...(accessoryBase && accessoryPart?.model
            ? {
                accessory: {
                    ...accessoryBase,
                    attachPoint: accessoryPart.model.attach ?? "Head",
                    ...(optionalTransformUrl ? { optionalTransformUrl } : {}),
                },
            }
            : {}),
        ...(accessoryColors ? { accessoryColors } : {}),
        skinColors: [
            catalog.role.skin.default || "#FEF6EC",
            catalog.role.skin.shadow1 || "#E4C5CC",
            catalog.role.skin.shadow2 || "#CC98A3",
        ],
        heightCm: CHARACTER_HEIGHT_CM[targetRole.characterId] ?? 158,
        normalizeHeight: selection.normalizeHeight,
        stripExtraCurves: selection.stripExtraCurves,
        ...(hairSwapPayload ? { hairSwap: hairSwapPayload } : {}),
    };

    const result = { payload, summary };
    if (resolvedCache.size > 12) {
        const firstKey = resolvedCache.keys().next().value;
        if (firstKey) resolvedCache.delete(firstKey);
    }
    resolvedCache.set(cacheKey, result);
    return result;
}
