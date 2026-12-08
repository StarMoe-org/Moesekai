import type { AssetSourceType } from "@/contexts/ThemeContext";
import { ASSET_DOMAIN_BACKUP, ASSET_DOMAIN_MAIN, getAssetLine } from "@/lib/assets";
import type { CnPreset, HonorMakerFontEntry, WordEngine } from "./types";

const CDN_FONT_DEFS: ReadonlyArray<{
    id: string;
    family: string;
    labelKey: string;
    path: string;
    weight?: string;
}> = [
    {
        id: "rodin-eb",
        family: "HM_RodinEB",
        labelKey: "page.honorMaker.fonts.rodinEb",
        path: "/client/jp/player/font/fot-rodinntlgpro-eb@Font.otf",
        weight: "800",
    },
    {
        id: "rodin-db",
        family: "HM_RodinDB",
        labelKey: "page.honorMaker.fonts.rodinDb",
        path: "/client/jp/player/font/fot-rodinntlgpro-db@Font.otf",
        weight: "700",
    },
    {
        id: "cn-sourcehan",
        family: "HM_CnSourceHan",
        labelKey: "page.honorMaker.fonts.cnSourceHan",
        path: "/client/cn/font.ab/font/fot-rodinntlgpro-eb@Font.otf",
        weight: "700",
    },
];

const LOCAL_OPEN_FONT_DEFS: ReadonlyArray<{
    id: string;
    family: string;
    labelKey: string;
    url: string;
    weight?: string;
}> = [
    {
        id: "open-mplus1",
        family: "HM_MPlus1",
        labelKey: "page.honorMaker.fonts.mplus1",
        url: "/story-fonts/MPLUS1%5Bwght%5D.ttf",
        weight: "800",
    },
    {
        id: "open-sourcehan-jp-heavy",
        family: "HM_SourceHanJPHeavy",
        labelKey: "page.honorMaker.fonts.sourceHanJpHeavy",
        url: "/story-fonts/SourceHanSansJP-Heavy.otf",
        weight: "900",
    },
    {
        id: "open-maoken",
        family: "HM_Maoken",
        labelKey: "page.honorMaker.fonts.maoken",
        url: "https://moe.exmeaning.com/sticker-maker/fonts/MaokenAssortedSans-Lite.ttf",
        weight: "700",
    },
];

const loadedFonts = new Map<string, boolean>();
const loadingPromises = new Map<string, Promise<boolean>>();
const uploadedFonts = new Map<string, HonorMakerFontEntry>();

function domainOrder(source: AssetSourceType): [string, string] {
    return getAssetLine(source) === "backup"
        ? [ASSET_DOMAIN_BACKUP, ASSET_DOMAIN_MAIN]
        : [ASSET_DOMAIN_MAIN, ASSET_DOMAIN_BACKUP];
}

export function listHonorMakerFonts(): HonorMakerFontEntry[] {
    const base: HonorMakerFontEntry[] = [
        ...CDN_FONT_DEFS.map((def) => ({
            id: def.id,
            family: def.family,
            labelKey: def.labelKey,
            source: "cdn" as const,
            weight: def.weight,
            loaded: loadedFonts.get(def.id) === true,
        })),
        ...LOCAL_OPEN_FONT_DEFS.map((def) => ({
            id: def.id,
            family: def.family,
            labelKey: def.labelKey,
            source: "local-open" as const,
            url: def.url,
            weight: def.weight,
            loaded: loadedFonts.get(def.id) === true,
        })),
    ];
    for (const entry of uploadedFonts.values()) {
        base.push(entry);
    }
    return base;
}

async function loadFontUrls(id: string, family: string, urls: string[]): Promise<boolean> {
    if (typeof window === "undefined" || typeof FontFace === "undefined") return false;
    if (loadedFonts.get(id)) return true;

    const existing = loadingPromises.get(id);
    if (existing) return existing;

    const promise = (async () => {
        for (const url of urls) {
            try {
                const face = new FontFace(family, `url("${url}")`);
                await face.load();
                document.fonts.add(face);
                loadedFonts.set(id, true);
                return true;
            } catch {
                // Try next mirror.
            }
        }
        return false;
    })().finally(() => {
        loadingPromises.delete(id);
    });

    loadingPromises.set(id, promise);
    return promise;
}

export async function ensureFontLoaded(fontId: string, source: AssetSourceType): Promise<boolean> {
    if (loadedFonts.get(fontId)) return true;
    const uploaded = uploadedFonts.get(fontId);
    if (uploaded) return uploaded.loaded;

    const cdnDef = CDN_FONT_DEFS.find((item) => item.id === fontId);
    if (cdnDef) {
        const [primary, backup] = domainOrder(source);
        return loadFontUrls(cdnDef.id, cdnDef.family, [`${primary}${cdnDef.path}`, `${backup}${cdnDef.path}`]);
    }

    const openDef = LOCAL_OPEN_FONT_DEFS.find((item) => item.id === fontId);
    if (openDef) {
        return loadFontUrls(openDef.id, openDef.family, [openDef.url]);
    }
    return false;
}

/**
 * Ensures the preferred font for a given rendering engine is ready, falling back
 * gracefully to bundled open-source fonts when CDN fonts cannot be fetched.
 */
export async function ensureWordFontStack(
    engine: WordEngine,
    cnPreset: CnPreset,
    customFontId: string | null,
    source: AssetSourceType,
): Promise<{ fontFamily: string; fontWeight: string; loadedId: string | null }> {
    if (engine === "custom" && customFontId) {
        const uploaded = uploadedFonts.get(customFontId);
        if (uploaded) {
            return {
                fontFamily: `"${uploaded.family}", "HM_RodinEB", "HM_MPlus1", sans-serif`,
                fontWeight: "700",
                loadedId: uploaded.id,
            };
        }
        const ok = await ensureFontLoaded(customFontId, source);
        const def = [...CDN_FONT_DEFS, ...LOCAL_OPEN_FONT_DEFS].find((item) => item.id === customFontId);
        if (ok && def) {
            return {
                fontFamily: `"${def.family}", "HM_MPlus1", sans-serif`,
                fontWeight: def.weight ?? "700",
                loadedId: def.id,
            };
        }
    }

    if (engine === "cn") {
        // If the user uploaded a local font and selected lanting preset or matching custom font, prefer it if named.
        const uploadedLanting = Array.from(uploadedFonts.values()).find((f) =>
            /lanting|lth|fzlt/i.test(f.customLabel ?? ""),
        );
        if (cnPreset === "game-lanting" && uploadedLanting) {
            return {
                fontFamily: `"${uploadedLanting.family}", "HM_CnSourceHan", "PingFang SC", "Microsoft YaHei", sans-serif`,
                fontWeight: "700",
                loadedId: uploadedLanting.id,
            };
        }
        const okCn = await ensureFontLoaded("cn-sourcehan", source);
        if (okCn) {
            return {
                fontFamily: `"HM_CnSourceHan", "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif`,
                fontWeight: "700",
                loadedId: "cn-sourcehan",
            };
        }
        const okOpen = await ensureFontLoaded("open-sourcehan-jp-heavy", source);
        return {
            fontFamily: okOpen
                ? `"HM_SourceHanJPHeavy", "PingFang SC", "Microsoft YaHei", sans-serif`
                : `"PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif`,
            fontWeight: "800",
            loadedId: okOpen ? "open-sourcehan-jp-heavy" : null,
        };
    }

    // Default JP engine: prefer official Rodin EB from storage.pjsk.moe, fallback to bundled M PLUS 1 / Source Han JP.
    const okRodin = await ensureFontLoaded("rodin-eb", source);
    if (okRodin) {
        return {
            fontFamily: `"HM_RodinEB", "HM_MPlus1", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`,
            fontWeight: "800",
            loadedId: "rodin-eb",
        };
    }
    const okMplus = await ensureFontLoaded("open-mplus1", source);
    return {
        fontFamily: okMplus
            ? `"HM_MPlus1", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`
            : `"Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif`,
        fontWeight: "800",
        loadedId: okMplus ? "open-mplus1" : null,
    };
}

export async function ensureRodinDbFont(source: AssetSourceType): Promise<string> {
    const ok = await ensureFontLoaded("rodin-db", source);
    if (ok) return `"HM_RodinDB", "HM_RodinEB", "HM_MPlus1", sans-serif`;
    const okMplus = await ensureFontLoaded("open-mplus1", source);
    return okMplus ? `"HM_MPlus1", sans-serif` : `sans-serif`;
}

export async function registerUploadedFont(file: File): Promise<HonorMakerFontEntry> {
    if (typeof window === "undefined" || typeof FontFace === "undefined") {
        throw new Error("FontFace API is unavailable");
    }
    const buffer = await file.arrayBuffer();
    const id = `uploaded-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const family = `HM_User_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`;
    const face = new FontFace(family, buffer);
    await face.load();
    document.fonts.add(face);

    const displayName = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, "");
    const entry: HonorMakerFontEntry = {
        id,
        family,
        customLabel: displayName,
        source: "uploaded",
        weight: "700",
        loaded: true,
    };
    uploadedFonts.set(id, entry);
    loadedFonts.set(id, true);
    return entry;
}

export function getLoadedFontCount(): number {
    let count = 0;
    for (const loaded of loadedFonts.values()) {
        if (loaded) count++;
    }
    return count;
}
