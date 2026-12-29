"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
    Button,
    Chip,
    Icon,
    SegmentedButton,
    Slider,
    Switch,
    cn,
} from "@/components/md3";
import {
    mdCheck,
    mdCheckroom,
    mdCrown,
    mdKeyboardArrowDown,
    mdKeyboardArrowUp,
    mdPalette,
    mdRestartAlt,
    mdSwapHoriz,
    mdTune,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { getCharacterIconUrl } from "@/lib/assets";
import { loadCatalog, peekCatalog } from "@/lib/costume3d/data";
import {
    DEFAULT_HAIR_SWAP_TWEAKS,
    bodyGroupOfFigure,
    type ForeheadMode,
    type HairSwapConfig,
    type HairSwapSummary,
    type HairSwapTweaks,
} from "@/lib/costume3d/hairSwap";
import {
    bodyGroupOfCharacterId,
    hairOptions,
    matchingDedicatedHead,
    released,
} from "@/lib/costume3d/look";
import type { Costume3dPublication } from "@/lib/costume3d/publication";
import { getCharacterName } from "@/lib/i18n";
import type { Costume3dCatalog, Costume3dPart } from "@/types/costume3d";
import { UNIT_DATA, UNIT_FIELD_LABEL_KEYS, UNIT_FIELD_TO_ID, UNIT_ICON_FILES } from "@/types/types";

interface RoleRef {
    characterId: number;
    unit: string;
}

export interface HairSwapPanelProps {
    publication: Costume3dPublication;
    roles: RoleRef[];
    targetCharacterId: number;
    targetFigure: string;
    allowCrossGender?: boolean;
    value: HairSwapConfig;
    onChange: (next: HairSwapConfig) => void;
    /** Optional 60fps live tweaks handler (avoids stage reload while dragging sliders). */
    onTweaksLive?: (tweaks: HairSwapTweaks) => void;
    summary?: HairSwapSummary | null;
    partThumbnail: (part: Costume3dPart, ownerCharacterId: number) => string | null;
    now: number;
    showSpoilers: boolean;
    /** Hide 60fps tweak sliders (e.g. in gacha costume picker before stage playback). */
    showLiveTweaks?: boolean;
    className?: string;
}

function homeUnitOf(characterId: number): string {
    const unit = UNIT_DATA.find(entry => entry.charIds.includes(characterId));
    return Object.entries(UNIT_FIELD_TO_ID).find(([, id]) => id === unit?.id)?.[0] ?? "piapro";
}

function defaultDonorFor(roles: RoleRef[], targetCharacterId: number, targetGroup: "female" | "male", allowCrossGender: boolean): RoleRef | null {
    const compatible = roles.filter(r =>
        r.characterId !== targetCharacterId
        && (allowCrossGender || bodyGroupOfCharacterId(r.characterId) === targetGroup),
    );
    const preferredId = targetGroup === "male" ? (targetCharacterId === 12 ? 11 : 12) : (targetCharacterId === 21 ? 1 : 21);
    const preferred = compatible.find(r => r.characterId === preferredId && r.unit === homeUnitOf(preferredId))
        ?? compatible.find(r => r.characterId === preferredId)
        ?? compatible.find(r => r.unit === homeUnitOf(r.characterId))
        ?? compatible[0];
    return preferred ?? null;
}

export function HairSwapPanel({
    publication,
    roles,
    targetCharacterId,
    targetFigure,
    allowCrossGender = false,
    value,
    onChange,
    onTweaksLive,
    summary,
    partThumbnail,
    now,
    showSpoilers,
    showLiveTweaks = true,
    className,
}: HairSwapPanelProps) {
    const { t } = useI18n();
    const { t: translate } = useTranslation();
    const [tweaksOpen, setTweaksOpen] = useState(false);
    const [browsing, setBrowsing] = useState<{ characterId: number; unit: string } | null>(null);
    const [catalogRetry, setCatalogRetry] = useState(0);
    const [donorCatalogState, setDonorCatalogState] = useState<{ key: string; catalog: Costume3dCatalog | null; failed: boolean } | null>(null);

    const targetGroup = bodyGroupOfFigure(targetFigure);

    // Filter eligible donor characters.
    const availableChars = useMemo(() => {
        const set = new Set<number>();
        for (const r of roles) {
            if (allowCrossGender || bodyGroupOfCharacterId(r.characterId) === targetGroup) {
                set.add(r.characterId);
            }
        }
        return set;
    }, [roles, targetGroup, allowCrossGender]);

    const appliedDonorRole = useMemo(() => {
        if (!value.donorCharacterId) return null;
        const mine = roles.filter(r => r.characterId === value.donorCharacterId);
        if (!mine.length) return null;
        return mine.find(r => r.unit === value.donorUnit)
            ?? mine.find(r => r.unit === homeUnitOf(value.donorCharacterId))
            ?? mine[0];
    }, [roles, value.donorCharacterId, value.donorUnit]);

    // Decoupled browsing role: switching donor characters previews their hair list without
    // triggering a 3D model reload until the user picks a hairstyle.
    const donorRole = useMemo(() => {
        if (browsing && availableChars.has(browsing.characterId)) {
            const mine = roles.filter(r => r.characterId === browsing.characterId);
            if (mine.length) {
                return mine.find(r => r.unit === browsing.unit)
                    ?? mine.find(r => r.unit === homeUnitOf(browsing.characterId))
                    ?? mine[0];
            }
        }
        return appliedDonorRole;
    }, [roles, browsing, availableChars, appliedDonorRole]);

    const isBrowsingOther = Boolean(
        donorRole
        && appliedDonorRole
        && (donorRole.characterId !== appliedDonorRole.characterId || donorRole.unit !== appliedDonorRole.unit),
    );

    const donorUnits = useMemo(() => {
        if (!donorRole) return [];
        const unitOrder = (unit: string) => (unit === homeUnitOf(donorRole.characterId) ? -1 : UNIT_DATA.findIndex(entry => entry.id === UNIT_FIELD_TO_ID[unit]));
        return roles
            .filter(r => r.characterId === donorRole.characterId)
            .map(r => r.unit)
            .sort((a, b) => unitOrder(a) - unitOrder(b));
    }, [roles, donorRole]);

    const catalogKey = value.enabled && donorRole ? `${publication.root}|${donorRole.characterId}-${donorRole.unit}` : null;
    const cachedDonorCatalog = catalogKey && donorRole ? peekCatalog(publication, donorRole) : null;
    useEffect(() => {
        if (!catalogKey || !donorRole || cachedDonorCatalog) return;
        let cancelled = false;
        loadCatalog(publication, donorRole).then(
            catalog => {
                if (!cancelled) setDonorCatalogState({ key: catalogKey, catalog, failed: false });
            },
            () => {
                if (!cancelled) setDonorCatalogState({ key: catalogKey, catalog: null, failed: true });
            },
        );
        return () => { cancelled = true; };
    }, [catalogKey, publication, donorRole, cachedDonorCatalog, catalogRetry]);

    const donorCatalog = cachedDonorCatalog ?? (catalogKey && donorCatalogState?.key === catalogKey ? donorCatalogState.catalog : null);
    const donorCatalogFailed = Boolean(catalogKey && !donorCatalog && donorCatalogState?.key === catalogKey && donorCatalogState.failed);

    const donorHairs = useMemo(() => {
        if (!donorCatalog) return [];
        return hairOptions(donorCatalog).filter(part => (part.costumeNumber ?? 0) === 0 || showSpoilers || released(part.publishedAt ?? null, now));
    }, [donorCatalog, showSpoilers, now]);

    const selectedHair = useMemo(() => {
        if (!donorCatalog || isBrowsingOther) return null;
        return (value.donorHairId != null ? donorHairs.find(p => p.costume3dId === value.donorHairId) : null)
            ?? donorHairs.find(p => p.costume3dId === donorCatalog.role.defaultHair)
            ?? donorHairs[0]
            ?? null;
    }, [donorCatalog, donorHairs, value.donorHairId, isBrowsingOther]);

    const dedicatedHead = useMemo(() => matchingDedicatedHead(donorCatalog, selectedHair), [donorCatalog, selectedHair]);
    const usingDedicatedHead = Boolean(dedicatedHead && value.donorHeadId === dedicatedHead.costume3dId);
    const appliedHasDedicatedHead = value.donorHeadId != null;

    const handleToggleEnabled = (checked: boolean) => {
        setBrowsing(null);
        if (!checked) {
            onChange({ ...value, enabled: false });
            return;
        }
        const validExisting = value.donorCharacterId > 0 && availableChars.has(value.donorCharacterId);
        if (validExisting) {
            onChange({ ...value, enabled: true });
            return;
        }
        const fallback = defaultDonorFor(roles, targetCharacterId, targetGroup, allowCrossGender);
        if (!fallback) return;
        onChange({
            ...value,
            enabled: true,
            donorCharacterId: fallback.characterId,
            donorUnit: fallback.unit,
            donorHairId: null,
            donorHeadId: null,
        });
    };

    const handleSelectDonorChar = (characterId: number) => {
        const unit = roles.find(r => r.characterId === characterId && r.unit === homeUnitOf(characterId))?.unit
            ?? roles.find(r => r.characterId === characterId)?.unit
            ?? "";
        if (value.enabled && appliedDonorRole) {
            if (characterId === appliedDonorRole.characterId && unit === appliedDonorRole.unit) {
                setBrowsing(null);
            } else {
                setBrowsing({ characterId, unit });
            }
            return;
        }
        setBrowsing(null);
        onChange({
            ...value,
            enabled: true,
            donorCharacterId: characterId,
            donorUnit: unit,
            donorHairId: null,
            donorHeadId: null,
        });
    };

    const handleSelectDonorUnit = (unit: string) => {
        if (!donorRole) return;
        if (value.enabled && appliedDonorRole) {
            if (donorRole.characterId === appliedDonorRole.characterId && unit === appliedDonorRole.unit) {
                setBrowsing(null);
            } else {
                setBrowsing({ characterId: donorRole.characterId, unit });
            }
            return;
        }
        setBrowsing(null);
        onChange({
            ...value,
            donorUnit: unit,
            donorHairId: null,
            donorHeadId: null,
        });
    };

    const handleSelectDonorHair = (part: Costume3dPart) => {
        if (!donorRole) return;
        setBrowsing(null);
        onChange({
            ...value,
            enabled: true,
            donorCharacterId: donorRole.characterId,
            donorUnit: donorRole.unit,
            donorHairId: part.costume3dId,
            donorHeadId: null,
        });
    };

    const handleToggleDedicatedHead = (checked: boolean) => {
        if (!dedicatedHead) return;
        onChange({
            ...value,
            donorHeadId: checked ? dedicatedHead.costume3dId : null,
        });
    };

    const handleTweak = <K extends keyof HairSwapTweaks>(key: K, num: number) => {
        const nextTweaks: HairSwapTweaks = { ...value.tweaks, [key]: num };
        if (onTweaksLive) {
            onTweaksLive(nextTweaks);
        }
        onChange({ ...value, tweaks: nextTweaks });
    };

    const handleResetTweaks = () => {
        const reset = { ...DEFAULT_HAIR_SWAP_TWEAKS };
        if (onTweaksLive) onTweaksLive(reset);
        onChange({ ...value, tweaks: reset });
    };

    const partTitle = (part: Costume3dPart) =>
        (part.costumeNumber ?? 0) === 0
            ? t("page.costume3d.defaultHair")
            : translate("costumes", "name", part.name ?? "") || part.name || `#${part.costumeNumber}`;

    const modeLabel = (tag: HairSwapSummary["swatches"]["modeTag"], sourceSplit: boolean) => {
        const base = t(`page.costume3d.hairSwap.dyeMode.${tag}`);
        return sourceSplit ? `${base} · ${t("page.costume3d.hairSwap.dyeMode.sourceSplit")}` : base;
    };

    const orderedChars = useMemo(() => {
        const list: number[] = [];
        for (const u of UNIT_DATA) {
            for (const cid of u.charIds) {
                if (availableChars.has(cid)) list.push(cid);
            }
        }
        return list;
    }, [availableChars]);

    return (
        <section className={cn("rounded-md3-lg border border-outline-variant bg-surface-container p-3", className)}>
            <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                    <Icon path={mdSwapHoriz} size={20} className="shrink-0 text-primary" />
                    <div className="min-w-0">
                        <p className="truncate type-title-s text-on-surface">{t("page.costume3d.hairSwap.title")}</p>
                        <p className="line-clamp-2 type-body-s text-on-surface-variant">{t("page.costume3d.hairSwap.subtitle")}</p>
                    </div>
                </div>
                <Switch
                    checked={value.enabled}
                    onCheckedChange={handleToggleEnabled}
                    aria-label={t("page.costume3d.hairSwap.title")}
                />
            </div>

            {value.enabled && (
                <div className="mt-3 space-y-3 border-t border-outline-variant pt-3">
                    {/* Donor character compact avatar strip */}
                    <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="shrink-0 type-label-m text-on-surface-variant">
                                {t("page.costume3d.hairSwap.donorCharacter")}
                            </span>
                            {donorRole && (
                                <span className="truncate type-label-m text-primary">
                                    {getCharacterName(t, donorRole.characterId)}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {orderedChars.map(cid => {
                                const selected = cid === donorRole?.characterId;
                                const applied = cid === appliedDonorRole?.characterId;
                                return (
                                    <button
                                        key={cid}
                                        type="button"
                                        onClick={() => handleSelectDonorChar(cid)}
                                        aria-pressed={selected}
                                        title={getCharacterName(t, cid)}
                                        className={cn(
                                            "focus-ring relative h-10 w-10 overflow-hidden rounded-full bg-surface-container-highest transition-transform sm:h-8 sm:w-8",
                                            selected
                                                ? "scale-105 ring-2 ring-primary ring-offset-2 ring-offset-surface-container"
                                                : applied
                                                    ? "ring-2 ring-tertiary ring-offset-1 ring-offset-surface-container"
                                                    : "opacity-75 hover:opacity-100",
                                        )}
                                    >
                                        <Image
                                            src={getCharacterIconUrl(cid)}
                                            alt={getCharacterName(t, cid, "short")}
                                            width={40}
                                            height={40}
                                            className="h-full w-full object-cover"
                                            unoptimized
                                        />
                                        {applied && !selected && (
                                            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-surface-container bg-tertiary" />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Donor unit selector (for Virtual Singers with multiple unit roles) */}
                    {donorUnits.length > 1 && donorRole && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="type-label-s text-on-surface-variant">{t("page.costume3d.version")}</span>
                            {donorUnits.map(unit => {
                                const selected = unit === donorRole.unit;
                                return (
                                    <button
                                        key={unit}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => handleSelectDonorUnit(unit)}
                                        title={t(UNIT_FIELD_LABEL_KEYS[unit] ?? unit)}
                                        className={cn(
                                            "state-layer focus-ring grid h-9 w-11 place-items-center rounded-full transition-colors sm:h-7 sm:w-9",
                                            selected
                                                ? "bg-secondary-container text-on-secondary-container"
                                                : "border border-outline-variant text-on-surface-variant",
                                        )}
                                    >
                                        <Image
                                            src={`/data/icon/${UNIT_ICON_FILES[UNIT_FIELD_TO_ID[unit]]}`}
                                            alt=""
                                            width={18}
                                            height={18}
                                            className="h-4.5 w-4.5 object-contain"
                                            unoptimized
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {/* Donor hair grid */}
                    <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="shrink-0 type-label-m text-on-surface-variant">
                                {t("page.costume3d.hairSwap.donorHair")}
                            </span>
                            <span className="min-w-0 truncate type-label-s text-on-surface-variant">
                                {donorCatalog
                                    ? selectedHair
                                        ? `${partTitle(selectedHair)} · ${donorHairs.length}`
                                        : String(donorHairs.length)
                                    : t("page.costume3d.hairSwap.loadingDonor")}
                            </span>
                        </div>
                        {donorCatalog ? (
                            <div className="grid grid-cols-4 gap-1.5 pr-0.5 sm:max-h-48 sm:grid-cols-5 sm:overflow-y-auto sm:overscroll-contain">
                                {donorHairs.map(part => {
                                    const isSelected = !isBrowsingOther && selectedHair?.costume3dId === part.costume3dId;
                                    const thumb = partThumbnail(part, donorCatalog.role.characterId);
                                    const title = partTitle(part);
                                    return (
                                        <button
                                            key={part.costume3dId}
                                            type="button"
                                            onClick={() => handleSelectDonorHair(part)}
                                            aria-pressed={isSelected}
                                            title={title}
                                            className={cn(
                                                "state-layer focus-ring relative grid aspect-square place-items-center overflow-hidden rounded-md3-md bg-surface-container-high outline outline-2 -outline-offset-2 transition-colors",
                                                isSelected ? "outline-primary" : "outline-transparent hover:outline-outline-variant",
                                            )}
                                        >
                                            {thumb ? (
                                                <Image src={thumb} alt={title} fill className="object-contain p-0.5" unoptimized />
                                            ) : (
                                                <Icon path={mdCheckroom} className="h-5 w-5 text-on-surface-variant" />
                                            )}
                                            {isSelected && (
                                                <span className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full bg-primary text-on-primary">
                                                    <Icon path={mdCheck} size={12} />
                                                </span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : donorCatalogFailed ? (
                            <div className="flex items-center justify-between gap-2 rounded-md3-md bg-surface-container-high px-3 py-2">
                                <span className="type-body-s text-error">{t("page.costume3d.loadFailed")}</span>
                                <Button
                                    variant="text"
                                    size="s"
                                    onClick={() => {
                                        setDonorCatalogState(null);
                                        setCatalogRetry(n => n + 1);
                                    }}
                                >
                                    {t("page.costume3d.stage.retry")}
                                </Button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5" aria-busy="true">
                                {Array.from({ length: 8 }, (_, idx) => (
                                    <span
                                        key={idx}
                                        className="aspect-square animate-pulse rounded-md3-md bg-surface-container-high"
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Optional dedicated head_and_hair headwear toggle */}
                    {dedicatedHead && (
                        <div className="flex items-center justify-between gap-2 rounded-md3-md bg-surface-container-high px-2.5 py-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                                <Icon path={mdCrown} size={16} className="shrink-0 text-tertiary" />
                                <span className="truncate type-label-m text-on-surface">
                                    {t("page.costume3d.hairSwap.dedicatedHead")}
                                </span>
                            </div>
                            <Switch
                                checked={usingDedicatedHead}
                                onCheckedChange={handleToggleDedicatedHead}
                                aria-label={t("page.costume3d.hairSwap.dedicatedHead")}
                            />
                        </div>
                    )}

                    {/* Dyeing & Strip Acc toggles */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                                <Icon path={mdPalette} size={16} className="shrink-0 text-primary" />
                                <span className="type-body-m text-on-surface">{t("page.costume3d.hairSwap.autoDye")}</span>
                            </div>
                            <Switch
                                checked={value.dyeEnabled}
                                onCheckedChange={checked => onChange({ ...value, dyeEnabled: checked })}
                                aria-label={t("page.costume3d.hairSwap.autoDye")}
                            />
                        </div>

                        <div className="flex items-center justify-between gap-2">
                            <span className={cn("type-body-m", appliedHasDedicatedHead ? "text-on-surface-variant" : "text-on-surface")}>
                                {t("page.costume3d.hairSwap.stripDonorAcc")}
                            </span>
                            <Switch
                                checked={appliedHasDedicatedHead ? false : value.stripDonorAcc}
                                disabled={appliedHasDedicatedHead}
                                onCheckedChange={checked => onChange({ ...value, stripDonorAcc: checked })}
                                aria-label={t("page.costume3d.hairSwap.stripDonorAcc")}
                            />
                        </div>
                    </div>

                    {/* Forehead bang shadow mode */}
                    <div className="space-y-1">
                        <span className="block type-label-m text-on-surface-variant">
                            {t("page.costume3d.hairSwap.foreheadMode")}
                        </span>
                        <SegmentedButton<ForeheadMode>
                            density={-2}
                            value={value.foreheadMode}
                            onValueChange={mode => onChange({ ...value, foreheadMode: mode })}
                            aria-label={t("page.costume3d.hairSwap.foreheadMode")}
                            options={[
                                { value: "rebake", label: t("page.costume3d.hairSwap.forehead.rebake") },
                                { value: "clean", label: t("page.costume3d.hairSwap.forehead.clean") },
                                { value: "raw", label: t("page.costume3d.hairSwap.forehead.raw") },
                            ]}
                        />
                    </div>

                    {/* OKLab swatches & fit metrics summary */}
                    {summary && (
                        <div className="space-y-1.5 rounded-md3-md bg-surface-container-high px-2.5 py-2">
                            {value.dyeEnabled && (
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1.5">
                                        <span className="h-4 w-4 rounded-full border border-outline-variant" style={{ backgroundColor: summary.swatches.sourceHex }} title={summary.swatches.sourceHex} />
                                        <span className="type-label-s text-on-surface-variant">→</span>
                                        <span className="h-4 w-4 rounded-full border border-outline-variant" style={{ backgroundColor: summary.swatches.targetHex }} title={summary.swatches.targetHex} />
                                        <span className="type-label-s text-on-surface-variant">=</span>
                                        <span className="h-4 w-4 rounded-full border border-outline-variant" style={{ backgroundColor: summary.swatches.resultHex }} title={summary.swatches.resultHex} />
                                    </div>
                                    <Chip variant="assist" className="h-6 px-2 type-label-s">
                                        {modeLabel(summary.swatches.modeTag, summary.swatches.sourceSplitLR)}
                                    </Chip>
                                </div>
                            )}
                            <p className="type-label-s text-on-surface-variant">
                                {t("page.costume3d.hairSwap.fitMetrics", {
                                    before: summary.metrics.clipBeforeMaxMm.toFixed(1),
                                    after: summary.metrics.clipAfterMaxMm.toFixed(1),
                                    ratio: summary.metrics.widthRatio.toFixed(2),
                                    seam: summary.metrics.earSeamSnapped,
                                })}
                            </p>
                        </div>
                    )}

                    {/* Collapsible 6-slider 60fps live tweaks */}
                    {showLiveTweaks && (
                        <div>
                            <button
                                type="button"
                                onClick={() => setTweaksOpen(open => !open)}
                                className="state-layer focus-ring flex w-full items-center justify-between rounded-md3-md px-2 py-1.5 type-label-m text-on-surface-variant hover:text-on-surface"
                            >
                                <span className="flex items-center gap-1.5">
                                    <Icon path={mdTune} size={16} />
                                    {t("page.costume3d.hairSwap.liveTweaks")}
                                </span>
                                <Icon path={tweaksOpen ? mdKeyboardArrowUp : mdKeyboardArrowDown} size={18} />
                            </button>
                            {tweaksOpen && (
                                <div className="mt-1 space-y-1.5 rounded-md3-md bg-surface-container-low p-2.5">
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.fitBlend")}
                                        value={value.tweaks.fitBlend}
                                        min={0}
                                        max={1.5}
                                        step={0.05}
                                        format={v => `${Math.round(v * 100)}%`}
                                        onChange={v => handleTweak("fitBlend", v)}
                                    />
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.scaleX")}
                                        value={value.tweaks.scaleX}
                                        min={0.8}
                                        max={1.25}
                                        step={0.01}
                                        format={v => `${v.toFixed(2)}×`}
                                        onChange={v => handleTweak("scaleX", v)}
                                    />
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.scaleY")}
                                        value={value.tweaks.scaleY}
                                        min={0.8}
                                        max={1.25}
                                        step={0.01}
                                        format={v => `${v.toFixed(2)}×`}
                                        onChange={v => handleTweak("scaleY", v)}
                                    />
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.scaleZ")}
                                        value={value.tweaks.scaleZ}
                                        min={0.8}
                                        max={1.25}
                                        step={0.01}
                                        format={v => `${v.toFixed(2)}×`}
                                        onChange={v => handleTweak("scaleZ", v)}
                                    />
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.offsetY")}
                                        value={value.tweaks.offsetYMm}
                                        min={-25}
                                        max={25}
                                        step={0.5}
                                        format={v => `${v > 0 ? "+" : ""}${v.toFixed(1)}mm`}
                                        onChange={v => handleTweak("offsetYMm", v)}
                                    />
                                    <TweakSlider
                                        label={t("page.costume3d.hairSwap.tweak.offsetZ")}
                                        value={value.tweaks.offsetZMm}
                                        min={-25}
                                        max={25}
                                        step={0.5}
                                        format={v => `${v > 0 ? "+" : ""}${v.toFixed(1)}mm`}
                                        onChange={v => handleTweak("offsetZMm", v)}
                                    />
                                    <div className="flex justify-end pt-1">
                                        <Button variant="text" size="s" icon={mdRestartAlt} onClick={handleResetTweaks}>
                                            {t("page.costume3d.hairSwap.resetTweaks")}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

function TweakSlider({
    label,
    value,
    min,
    max,
    step,
    format,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    format: (v: number) => string;
    onChange: (v: number) => void;
}) {
    return (
        <div>
            <div className="flex items-center justify-between type-label-s">
                <span className="text-on-surface-variant">{label}</span>
                <span className="tabular-nums text-on-surface">{format(value)}</span>
            </div>
            <Slider
                className="h-10 sm:h-7"
                value={value}
                min={min}
                max={max}
                step={step}
                formatValue={format}
                onValueChange={onChange}
                aria-label={label}
            />
        </div>
    );
}
