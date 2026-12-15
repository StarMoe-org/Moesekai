"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useState } from "react";
import Modal from "@/components/common/Modal";
import { CharacterPicker } from "@/components/costume3d/CharacterPicker";
import { HairSwapPanel } from "@/components/costume3d/HairSwapPanel";
import { Button, Checkbox, Icon, LoadingState, Tabs, TextField, cn } from "@/components/md3";
import { mdApparel, mdBlock, mdCheck, mdCheckroom, mdCrown, mdFace3, mdRestartAlt, mdSearch } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { replaceAssetSourceRegion, useTheme, type ServerSourceType } from "@/contexts/ThemeContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { getCostumeThumbnailUrl } from "@/lib/assets";
import { costume3dRegions, type Costume3dRegion } from "@/lib/costume3d/config";
import { loadCatalog, openOutputRoles, peekCatalog } from "@/lib/costume3d/data";
import {
    bodyGroupOfCharacterId,
    hairOptions,
    headGroups,
    released,
    roleCostumes,
} from "@/lib/costume3d/look";
import type { Costume3dPublication } from "@/lib/costume3d/publication";
import { fetchMasterData } from "@/lib/fetch";
import {
    DEFAULT_GACHA_COSTUME_SELECTION,
    type GachaCostumeSelection,
} from "@/lib/sekaiGacha/costume";
import type { ICostumeInfo, IMoeCostumeData } from "@/types/costume";
import type { Costume3dCatalog, Costume3dPart } from "@/types/costume3d";
import { UNIT_DATA, UNIT_FIELD_TO_ID } from "@/types/types";

interface GachaCostumePickerModalProps {
    isOpen: boolean;
    onClose: () => void;
    selection: GachaCostumeSelection;
    onChange: (next: GachaCostumeSelection) => void;
}

type PickerTab = "costume" | "hair" | "head";

function homeUnit(characterId: number): string {
    const unit = UNIT_DATA.find(entry => entry.charIds.includes(characterId));
    return Object.entries(UNIT_FIELD_TO_ID).find(([, id]) => id === unit?.id)?.[0] ?? "piapro";
}

function thumbnailName(info: ICostumeInfo | undefined, partType: string, colorId: number, characterId: number): string | null {
    if (!info) return null;
    const shared = info.parts[partType];
    const extra = info.extraParts?.find(part => part.characterId === characterId && part.partType === partType)?.variants;
    const pick = (list: ICostumeInfo["parts"][string] | undefined) => list?.find(part => part.colorId === colorId) ?? list?.[0];
    return (pick(extra) ?? pick(shared))?.assetbundleName ?? null;
}

export default function GachaCostumePickerModal({
    isOpen,
    onClose,
    selection,
    onChange,
}: GachaCostumePickerModalProps) {
    const { t } = useI18n();
    const { t: translate } = useTranslation();
    const { serverSource, assetSource, isShowSpoiler, costume3dUnrestricted } = useTheme();
    const [now] = useState(() => Date.now());
    const [tab, setTab] = useState<PickerTab>("costume");
    const [query, setQuery] = useState("");
    const [autoSyncHead, setAutoSyncHead] = useState(true);

    const regions = useMemo(() => costume3dRegions(), []);
    const region: Costume3dRegion = regions.includes(serverSource as Costume3dRegion)
        ? (serverSource as Costume3dRegion)
        : regions[0] ?? "jp";
    const regionAssets = replaceAssetSourceRegion(assetSource, region as ServerSourceType);

    const [outputState, setOutputState] = useState<{
        key: string;
        output: { publication: Costume3dPublication; roles: Costume3dCatalog["role"][] } | null;
        costumeData: Map<number, ICostumeInfo>;
        error: string | null;
    } | null>(null);
    const [catalogState, setCatalogState] = useState<{ key: string; catalog: Costume3dCatalog } | null>(null);

    const outputKey = isOpen ? region : null;
    // Open published roles + costume metadata on demand when modal opens.
    useEffect(() => {
        if (!outputKey) return;
        let cancelled = false;
        Promise.all([
            openOutputRoles(outputKey),
            fetchMasterData<IMoeCostumeData>("moe_costume.json", false, outputKey as ServerSourceType)
                .then(data => new Map((data.costumes ?? []).map(c => [c.costumeNumber, c])))
                .catch(() => new Map<number, ICostumeInfo>()),
        ]).then(
            ([out, meta]) => {
                if (!cancelled) setOutputState({ key: outputKey, output: out, costumeData: meta, error: null });
            },
            err => {
                if (!cancelled) {
                    setOutputState({
                        key: outputKey,
                        output: null,
                        costumeData: new Map(),
                        error: err instanceof Error ? err.message : String(err),
                    });
                }
            },
        );
        return () => { cancelled = true; };
    }, [outputKey]);

    const output = outputKey && outputState?.key === outputKey ? outputState.output : null;
    const costumeData = useMemo(
        () => (outputKey && outputState?.key === outputKey ? outputState.costumeData : new Map<number, ICostumeInfo>()),
        [outputKey, outputState],
    );
    const error = outputKey && outputState?.key === outputKey ? outputState.error : null;
    const loading = Boolean(outputKey && outputState?.key !== outputKey);

    const role = useMemo(() => {
        if (!output?.roles.length) return null;
        const mine = output.roles.filter(r => r.characterId === selection.characterId);
        const candidates = mine.length ? mine : output.roles;
        return candidates.find(r => r.unit === selection.unit)
            ?? candidates.find(r => r.unit === homeUnit(r.characterId))
            ?? candidates[0];
    }, [output, selection.characterId, selection.unit]);

    const catalogKey = isOpen && output && role ? `${output.publication.root}|${role.characterId}-${role.unit}` : null;
    const cachedCatalog = catalogKey && output && role ? peekCatalog(output.publication, role) : null;
    useEffect(() => {
        if (!catalogKey || !output || !role || cachedCatalog) return;
        let cancelled = false;
        loadCatalog(output.publication, role).then(
            cat => { if (!cancelled) setCatalogState({ key: catalogKey, catalog: cat }); },
            () => {},
        );
        return () => { cancelled = true; };
    }, [catalogKey, output, role, cachedCatalog]);
    const catalog = cachedCatalog ?? (catalogKey && catalogState?.key === catalogKey ? catalogState.catalog : null);

    const available = useMemo(() => new Set(output?.roles.map(r => r.characterId) ?? []), [output]);
    const characterUnits = useMemo(() => {
        if (!output || !role) return [];
        const unitOrder = (unit: string) => (unit === homeUnit(role.characterId) ? -1 : UNIT_DATA.findIndex(entry => entry.id === UNIT_FIELD_TO_ID[unit]));
        return output.roles
            .filter(r => r.characterId === role.characterId)
            .map(r => r.unit)
            .sort((a, b) => unitOrder(a) - unitOrder(b));
    }, [output, role]);

    const costumes = useMemo(() => {
        if (!catalog) return [];
        return roleCostumes(catalog).filter(c => isShowSpoiler || released(c.publishedAt, now));
    }, [catalog, isShowSpoiler, now]);

    const hairs = useMemo(() => {
        if (!catalog) return [];
        return hairOptions(catalog).filter(p => (p.costumeNumber ?? 0) === 0 || isShowSpoiler || released(p.publishedAt ?? null, now));
    }, [catalog, isShowSpoiler, now]);

    const heads = useMemo(() => {
        if (!catalog) return [];
        return headGroups(catalog).filter(g => isShowSpoiler || released(g.publishedAt, now));
    }, [catalog, isShowSpoiler, now]);

    const partThumbnail = useCallback((part: Costume3dPart, ownerCharId: number) => {
        const name = thumbnailName(costumeData.get(part.costumeNumber ?? 0), part.slot, part.colorId, ownerCharId);
        return name ? getCostumeThumbnailUrl(name, regionAssets) : null;
    }, [costumeData, regionAssets]);

    const costumeThumb = useCallback((costumeNumber: number, colorId: number) => {
        const cid = role?.characterId ?? selection.characterId;
        const name = thumbnailName(costumeData.get(costumeNumber), "body", colorId, cid);
        return name ? getCostumeThumbnailUrl(name, regionAssets) : null;
    }, [costumeData, regionAssets, role, selection.characterId]);

    const q = query.trim().toLowerCase();
    const displayName = useCallback((raw: string) => translate("costumes", "name", raw) || raw, [translate]);
    const matchesQuery = useCallback((num: number | undefined, raw: string) => {
        if (!q) return true;
        return String(num ?? "").includes(q) || raw.toLowerCase().includes(q) || displayName(raw).toLowerCase().includes(q);
    }, [q, displayName]);

    const filteredCostumes = useMemo(() => costumes.filter(c => matchesQuery(c.costumeNumber, c.name)), [costumes, matchesQuery]);
    const filteredHairs = useMemo(() => hairs.filter(p => matchesQuery(p.costumeNumber, p.name ?? "")), [hairs, matchesQuery]);
    const filteredHeads = useMemo(() => heads.filter(g => matchesQuery(g.costumeNumber, g.name)), [heads, matchesQuery]);

    const handleSelectChar = (characterId: number) => {
        const unit = output?.roles.find(r => r.characterId === characterId && r.unit === homeUnit(characterId))?.unit
            ?? output?.roles.find(r => r.characterId === characterId)?.unit
            ?? homeUnit(characterId);
        const disableSwap = selection.hairSwap.enabled
            && !costume3dUnrestricted
            && bodyGroupOfCharacterId(selection.hairSwap.donorCharacterId) !== bodyGroupOfCharacterId(characterId);
        onChange({
            ...selection,
            enabled: true,
            characterId,
            unit,
            costumeNumber: null,
            colorId: 1,
            bodyId: null,
            hairId: null,
            headId: null,
            hairSwap: disableSwap ? { ...selection.hairSwap, enabled: false } : selection.hairSwap,
        });
    };

    const handleSelectUnit = (unit: string) => {
        onChange({
            ...selection,
            enabled: true,
            unit,
            costumeNumber: null,
            colorId: 1,
            bodyId: null,
            hairId: null,
            headId: null,
        });
    };

    const handleSelectCostume = (costumeNumber: number, colorId = 1) => {
        if (!catalog) return;
        const bodyPart = catalog.parts.find(p => p.slot === "body" && p.costumeNumber === costumeNumber && p.colorId === colorId)
            ?? catalog.parts.find(p => p.slot === "body" && p.costumeNumber === costumeNumber);
        let nextHeadId = selection.headId;
        if (autoSyncHead) {
            const matchingHead = catalog.parts.find(p => p.slot === "head" && p.costumeNumber === costumeNumber && p.colorId === colorId)
                ?? catalog.parts.find(p => p.slot === "head" && p.costumeNumber === costumeNumber);
            nextHeadId = matchingHead ? matchingHead.costume3dId : 0;
        }
        onChange({
            ...selection,
            enabled: true,
            costumeNumber,
            colorId: bodyPart?.colorId ?? colorId,
            bodyId: bodyPart?.costume3dId ?? null,
            headId: nextHeadId,
        });
    };

    const handleReset = () => {
        onChange({ ...DEFAULT_GACHA_COSTUME_SELECTION, enabled: false });
        onClose();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.gachaSimulator.costume.modalTitle")}
            size="xl"
            syncHistory={false}
            headerActions={
                <Button variant="text" size="xs" icon={mdRestartAlt} onClick={handleReset}>
                    {t("page.gachaSimulator.costume.resetDefault")}
                </Button>
            }
            actions={
                <Button variant="filled" size="m" onClick={onClose}>
                    {t("common.action.confirm")}
                </Button>
            }
        >
            {loading && !output ? (
                <LoadingState label={t("common.state.loading")} />
            ) : error ? (
                <p className="py-8 text-center type-body-m text-error">{error}</p>
            ) : output && role ? (
                <div className="space-y-4">
                    <CharacterPicker
                        available={available}
                        selected={role.characterId}
                        onSelect={handleSelectChar}
                        units={characterUnits}
                        unit={role.unit}
                        onUnit={handleSelectUnit}
                    />

                    <div className="h-px bg-outline-variant" />

                    <Tabs
                        value={tab}
                        onValueChange={v => { setTab(v); setQuery(""); }}
                        aria-label={t("page.gachaSimulator.costume.modalTitle")}
                        items={[
                            { value: "costume", icon: mdApparel, label: `${t("page.costume3d.costumes")} (${costumes.length})` },
                            { value: "hair", icon: mdFace3, label: `${t("page.costume3d.hair")} (${hairs.length})` },
                            { value: "head", icon: mdCrown, label: `${t("page.costume3d.head")} (${heads.length})` },
                        ]}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                        <TextField
                            className="min-w-0 flex-1"
                            icon={mdSearch}
                            value={query}
                            onValueChange={setQuery}
                            clearable
                            clearLabel={t("page.costume3d.clearSearch")}
                            placeholder={t("page.costume3d.searchPlaceholder")}
                            aria-label={t("page.costume3d.searchPlaceholder")}
                        />
                        {tab === "costume" && (
                            <Checkbox
                                checked={autoSyncHead}
                                onCheckedChange={setAutoSyncHead}
                                label={<span className="type-label-m text-on-surface-variant">{t("page.gachaSimulator.costume.autoSyncHead")}</span>}
                            />
                        )}
                    </div>

                    {!catalog ? (
                        <LoadingState label={t("common.state.loading")} />
                    ) : (
                        <div className="space-y-3 sm:max-h-[48dvh] sm:overflow-y-auto sm:pr-1">
                            {tab === "costume" && (
                                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
                                    {filteredCostumes.map(c => {
                                        const selected = selection.costumeNumber === c.costumeNumber;
                                        const activeColor = selected ? selection.colorId : c.colors[0]?.colorId ?? 1;
                                        const thumb = costumeThumb(c.costumeNumber, activeColor);
                                        return (
                                            <div key={c.costumeNumber} className="flex flex-col gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSelectCostume(c.costumeNumber, activeColor)}
                                                    aria-pressed={selected}
                                                    className={cn(
                                                        "state-layer focus-ring relative aspect-square overflow-hidden rounded-md3-md bg-surface-container-high outline outline-2 -outline-offset-2",
                                                        selected ? "outline-primary" : "outline-transparent hover:outline-outline-variant",
                                                    )}
                                                >
                                                    {thumb ? (
                                                        <Image src={thumb} alt={displayName(c.name)} fill className="object-contain p-1" unoptimized />
                                                    ) : (
                                                        <Icon path={mdCheckroom} className="m-auto h-7 w-7 text-on-surface-variant" />
                                                    )}
                                                    {selected && (
                                                        <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-on-primary">
                                                            <Icon path={mdCheck} size={13} />
                                                        </span>
                                                    )}
                                                </button>
                                                <p className={cn("truncate type-label-s", selected ? "font-medium text-primary" : "text-on-surface")} title={displayName(c.name)}>
                                                    {displayName(c.name)}
                                                </p>
                                                {c.colors.length > 1 && (
                                                    <div className="flex flex-wrap gap-1">
                                                        {c.colors.map(col => (
                                                            <button
                                                                key={col.colorId}
                                                                type="button"
                                                                onClick={() => handleSelectCostume(c.costumeNumber, col.colorId)}
                                                                className={cn(
                                                                    "h-4 w-4 rounded-full border text-[10px] leading-none",
                                                                    selected && col.colorId === selection.colorId
                                                                        ? "border-primary bg-primary text-on-primary"
                                                                        : "border-outline-variant bg-surface-container text-on-surface-variant",
                                                                )}
                                                            >
                                                                {col.colorId}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {tab === "hair" && (
                                <>
                                    <HairSwapPanel
                                        publication={output.publication}
                                        roles={output.roles}
                                        targetCharacterId={role.characterId}
                                        targetFigure={catalog.role.figure}
                                        allowCrossGender={costume3dUnrestricted}
                                        value={selection.hairSwap}
                                        onChange={hairSwap => onChange({ ...selection, enabled: true, hairSwap })}
                                        partThumbnail={partThumbnail}
                                        now={now}
                                        showSpoilers={isShowSpoiler}
                                        showLiveTweaks={false}
                                    />
                                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
                                        {filteredHairs.map(part => {
                                            const selected = !selection.hairSwap.enabled && (selection.hairId === part.costume3dId || (selection.hairId == null && part.costume3dId === catalog.role.defaultHair));
                                            const thumb = partThumbnail(part, role.characterId);
                                            const title = (part.costumeNumber ?? 0) === 0 ? t("page.costume3d.defaultHair") : displayName(part.name ?? "");
                                            return (
                                                <button
                                                    key={part.costume3dId}
                                                    type="button"
                                                    onClick={() => onChange({
                                                        ...selection,
                                                        enabled: true,
                                                        hairId: part.costume3dId,
                                                        hairSwap: { ...selection.hairSwap, enabled: false },
                                                    })}
                                                    aria-pressed={selected}
                                                    className="flex flex-col gap-1 text-left"
                                                >
                                                    <span
                                                        className={cn(
                                                            "state-layer focus-ring relative aspect-square w-full overflow-hidden rounded-md3-md bg-surface-container-high outline outline-2 -outline-offset-2",
                                                            selected ? "outline-primary" : "outline-transparent hover:outline-outline-variant",
                                                        )}
                                                    >
                                                        {thumb ? (
                                                            <Image src={thumb} alt={title} fill className="object-contain p-1" unoptimized />
                                                        ) : (
                                                            <Icon path={mdCheckroom} className="m-auto h-7 w-7 text-on-surface-variant" />
                                                        )}
                                                        {selected && (
                                                            <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-on-primary">
                                                                <Icon path={mdCheck} size={13} />
                                                            </span>
                                                        )}
                                                    </span>
                                                    <span className={cn("truncate type-label-s", selected ? "font-medium text-primary" : "text-on-surface")}>
                                                        {title}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </>
                            )}

                            {tab === "head" && (
                                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
                                    <button
                                        type="button"
                                        onClick={() => onChange({ ...selection, enabled: true, headId: 0 })}
                                        aria-pressed={selection.headId === 0}
                                        className="flex flex-col gap-1 text-left"
                                    >
                                        <span
                                            className={cn(
                                                "state-layer focus-ring relative grid aspect-square w-full place-items-center rounded-md3-md bg-surface-container-high outline outline-2 -outline-offset-2",
                                                selection.headId === 0 ? "outline-primary" : "outline-transparent hover:outline-outline-variant",
                                            )}
                                        >
                                            <Icon path={mdBlock} size={28} className="text-on-surface-variant" />
                                        </span>
                                        <span className={cn("truncate type-label-s", selection.headId === 0 ? "font-medium text-primary" : "text-on-surface")}>
                                            {t("page.costume3d.noHead")}
                                        </span>
                                    </button>
                                    {filteredHeads.map(group => {
                                        const worn = group.parts.find(p => p.costume3dId === selection.headId);
                                        const shownPart = worn ?? group.parts[0];
                                        const thumb = partThumbnail(shownPart, role.characterId);
                                        const selected = Boolean(worn);
                                        return (
                                            <div key={group.key} className="flex flex-col gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => onChange({ ...selection, enabled: true, headId: group.parts[0].costume3dId })}
                                                    aria-pressed={selected}
                                                    className={cn(
                                                        "state-layer focus-ring relative aspect-square overflow-hidden rounded-md3-md bg-surface-container-high outline outline-2 -outline-offset-2",
                                                        selected ? "outline-primary" : "outline-transparent hover:outline-outline-variant",
                                                    )}
                                                >
                                                    {thumb ? (
                                                        <Image src={thumb} alt={displayName(group.name)} fill className="object-contain p-1" unoptimized />
                                                    ) : (
                                                        <Icon path={mdCheckroom} className="m-auto h-7 w-7 text-on-surface-variant" />
                                                    )}
                                                    {selected && (
                                                        <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-on-primary">
                                                            <Icon path={mdCheck} size={13} />
                                                        </span>
                                                    )}
                                                </button>
                                                <p className={cn("truncate type-label-s", selected ? "font-medium text-primary" : "text-on-surface")} title={displayName(group.name)}>
                                                    {displayName(group.name)}
                                                </p>
                                                {group.parts.length > 1 && (
                                                    <div className="flex flex-wrap gap-1">
                                                        {group.parts.map(p => (
                                                            <button
                                                                key={p.costume3dId}
                                                                type="button"
                                                                onClick={() => onChange({ ...selection, enabled: true, headId: p.costume3dId })}
                                                                className={cn(
                                                                    "h-4 w-4 rounded-full border text-[10px] leading-none",
                                                                    p.costume3dId === selection.headId
                                                                        ? "border-primary bg-primary text-on-primary"
                                                                        : "border-outline-variant bg-surface-container text-on-surface-variant",
                                                                )}
                                                            >
                                                                {p.colorId}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            ) : null}
        </Modal>
    );
}
