"use client";

import React, { useEffect, useRef, useState } from "react";
import {
    Button,
    Card,
    CircularProgress,
    EmptyState,
    SectionCard,
    SegmentedButton,
    TextField,
} from "@/components/md3";
import {
    mdContentCopy,
    mdDelete,
    mdDownload,
    mdPerson,
    mdRefresh,
    mdUploadFile,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { fetchProfileExtras, PROFILE_CORE_KEYS } from "@/hooks/useProfileExtras";
import { useStarMoeAccountSync } from "@/hooks/useStarMoeAccountSync";
import { normalizeAccountDataError } from "@/lib/account";
import { useViewedGameAccount } from "@/lib/account/hooks";
import { renderDeckShowcaseCanvas } from "@/lib/honor-maker/compositor";
import { HONOR_FCAP_MISSION_IDS } from "@/lib/honor-maker/constants";
import { parseSavedPresetsArray, sanitizeFileStem } from "@/lib/honor-maker/storage";
import type {
    BondsViewType,
    DeckLayoutKind,
    DeckRenderConfig,
    DeckSlotItem,
    DeckThemeKind,
    OfficialRenderConfig,
    SavedPreset,
} from "@/lib/honor-maker/types";
import { canvasToPngBlob, copyImageBlob, saveBlob } from "@/lib/imageActions";
import { countClearStatus, honorMissionCountFromTable } from "@/lib/music-clear-status";

interface DeckShowcaseProps {
    deck: DeckRenderConfig;
    onChangeDeck: (next: DeckRenderConfig) => void;
    presets: readonly SavedPreset[];
    onLoadPreset: (preset: SavedPreset) => void;
    onDeletePreset: (id: string) => void;
    onImportPresetsJson: (presets: SavedPreset[]) => void;
    onNotify: (msg: string) => void;
}

export default function DeckShowcase({
    deck,
    onChangeDeck,
    presets,
    onLoadPreset,
    onDeletePreset,
    onImportPresetsJson,
    onNotify,
}: DeckShowcaseProps) {
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const viewedAccount = useViewedGameAccount();
    useStarMoeAccountSync();

    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [rendering, setRendering] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [syncingAccount, setSyncingAccount] = useState(false);
    const renderSeqRef = useRef(0);
    const previewUrlRef = useRef<string | null>(null);
    const importInputRef = useRef<HTMLInputElement>(null);

    const deckKey = JSON.stringify(deck);

    useEffect(() => {
        const seq = ++renderSeqRef.current;
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            setRendering(true);
            try {
                const canvas = await renderDeckShowcaseCanvas({ ...deck, scale_out: 2 }, assetSource);
                if (cancelled || seq !== renderSeqRef.current) return;
                const blob = await canvasToPngBlob(canvas);
                if (cancelled || seq !== renderSeqRef.current) return;
                const nextUrl = URL.createObjectURL(blob);
                if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
                previewUrlRef.current = nextUrl;
                setPreviewUrl(nextUrl);
            } catch {
                // Keep previous preview
            } finally {
                if (!cancelled && seq === renderSeqRef.current) setRendering(false);
            }
        }, 120);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deckKey, assetSource]);

    useEffect(() => {
        return () => {
            if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        };
    }, []);

    const patch = (partial: Partial<DeckRenderConfig>) => {
        onChangeDeck({ ...deck, ...partial });
    };

    const clearSlot = (slot: "main" | "sub1" | "sub2") => {
        patch({ [slot]: { mode: "empty" } });
    };

    const handleDownloadDeck = async () => {
        setExporting(true);
        try {
            const canvas = await renderDeckShowcaseCanvas(deck, assetSource);
            const blob = await canvasToPngBlob(canvas);
            const stem = sanitizeFileStem(deck.player_name || "honor_deck", "honor_deck");
            const saved = await saveBlob(blob, `${stem}_${deck.layout}_${deck.scale_out}x.png`);
            if (saved) onNotify(t("page.honorMaker.toast.exportedPng"));
        } catch {
            onNotify(t("page.honorMaker.errors.exportFailed"));
        } finally {
            setExporting(false);
        }
    };

    const handleCopyDeck = async () => {
        setExporting(true);
        try {
            const blobPromise = renderDeckShowcaseCanvas(deck, assetSource).then((c) => canvasToPngBlob(c));
            await copyImageBlob(blobPromise);
            onNotify(t("page.honorMaker.toast.copiedPng"));
        } catch {
            onNotify(t("page.honorMaker.errors.copyFailed"));
        } finally {
            setExporting(false);
        }
    };

    const handleImportFromAccount = async () => {
        if (!viewedAccount) {
            onNotify(t("page.honorMaker.deck.noAccountSelected"));
            return;
        }
        setSyncingAccount(true);
        try {
            const extras = await fetchProfileExtras(viewedAccount, [
                ...PROFILE_CORE_KEYS,
                "userMusicResults",
            ]).catch(() => fetchProfileExtras(viewedAccount, PROFILE_CORE_KEYS));

            const clearTable = extras.musicResults ? countClearStatus(extras.musicResults) : null;
            const slots: [DeckSlotItem, DeckSlotItem, DeckSlotItem] = [
                { mode: "empty" },
                { mode: "empty" },
                { mode: "empty" },
            ];

            extras.honors.forEach((honor, idx) => {
                const seq = Math.round(honor.seq ?? 0);
                const slotIdx = seq >= 1 && seq <= 3 ? seq - 1 : idx;
                if (slotIdx < 0 || slotIdx > 2 || slots[slotIdx].mode !== "empty") return;
                const honorId = Math.round(honor.honorId ?? 0);
                if (honorId <= 0) return;
                const isBonds = honor.profileHonorType === "bonds";
                const fcapMeta = !isBonds ? HONOR_FCAP_MISSION_IDS[honorId] : undefined;
                const fcapCount =
                    fcapMeta && clearTable
                        ? honorMissionCountFromTable(
                            clearTable,
                            `${fcapMeta.difficulty}_${fcapMeta.kind === "ap" ? "full_perfect" : "full_combo"}`,
                        )
                        : undefined;
                const official: OfficialRenderConfig = {
                    region: viewedAccount.server,
                    profile_honor_type: isBonds ? "bonds" : "normal",
                    honor_id: honorId,
                    honor_level: Math.max(1, Math.round(honor.honorLevel ?? 1)),
                    slot: slotIdx === 0 ? "main" : "sub",
                    rarity_override: null,
                    honor_background_id: honor.honorBackgroundId ?? null,
                    honor_word_id: honor.honorWordId ?? null,
                    bonds_honor_word_id: honor.bondsHonorWordId ?? null,
                    bonds_honor_view_type:
                        honor.bondsHonorViewType === "reverse"
                        || honor.bondsHonorViewType === "unit_virtual_singer"
                        || honor.bondsHonorViewType === "unit_virtual_singer_reverse"
                            ? (honor.bondsHonorViewType as BondsViewType)
                            : "normal",
                    custom_word_override: null,
                    fcap_value: fcapCount !== undefined ? String(fcapCount) : null,
                    scale_out: 2,
                };
                slots[slotIdx] = {
                    mode: "official",
                    label: `#${honorId} (Lv.${official.honor_level})`,
                    official,
                };
            });

            const accountName = viewedAccount.userGamedata?.name?.trim() || deck.player_name;
            onChangeDeck({
                ...deck,
                main: slots[0],
                sub1: slots[1],
                sub2: slots[2],
                player_name: accountName,
            });
            onNotify(
                t("page.honorMaker.deck.accountImported", {
                    name: accountName || viewedAccount.gameId,
                }),
            );
        } catch (err) {
            const code = normalizeAccountDataError(err);
            onNotify(
                code === "API_NOT_PUBLIC" || code === "NOT_FOUND"
                    ? t("page.honorMaker.deck.accountNotPublic")
                    : t("page.honorMaker.deck.accountImportFailed"),
            );
        } finally {
            setSyncingAccount(false);
        }
    };

    const handleExportPresetsJson = async () => {
        const json = JSON.stringify(presets, null, 2);
        const blob = new Blob([json], { type: "application/json" });
        const saved = await saveBlob(blob, "moesekai_honor_presets.json");
        if (saved) onNotify(t("page.honorMaker.toast.presetsExported"));
    };

    const handleImportPresetsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            if (!Array.isArray(parsed)) throw new Error("Invalid format");
            const valid = parseSavedPresetsArray(parsed);
            onImportPresetsJson(valid);
            onNotify(t("page.honorMaker.toast.presetsImported", { count: String(valid.length) }));
        } catch {
            onNotify(t("page.honorMaker.errors.invalidPresetsFile"));
        }
    };

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Left: Live Deck Preview */}
                <div className="lg:col-span-6">
                    <Card variant="outlined" className="space-y-4 p-4 sm:p-5">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="type-title-m text-on-surface">
                                {t("page.honorMaker.deck.previewTitle")}
                            </h2>
                            {rendering && <CircularProgress size={16} />}
                        </div>

                        <div className="flex min-h-[240px] items-center justify-center overflow-x-auto rounded-md3-lg border border-outline-variant bg-surface-container-low p-6">
                            {previewUrl ? (
                                <img
                                    src={previewUrl}
                                    alt={t("page.honorMaker.deck.previewTitle")}
                                    className="max-h-[320px] max-w-full object-contain"
                                />
                            ) : (
                                <span className="type-body-s text-on-surface-variant">
                                    {t("page.honorMaker.preview.rendering")}
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <Button
                                size="s"
                                variant="filled"
                                icon={mdDownload}
                                disabled={exporting}
                                onClick={() => void handleDownloadDeck()}
                            >
                                {t("page.honorMaker.deck.exportPng")}
                            </Button>
                            <Button
                                size="s"
                                variant="tonal"
                                icon={mdContentCopy}
                                disabled={exporting}
                                onClick={() => void handleCopyDeck()}
                            >
                                {t("page.honorMaker.deck.copyPng")}
                            </Button>
                        </div>
                    </Card>
                </div>

                {/* Right: Layout, Slots & Account Import */}
                <div className="space-y-4 lg:col-span-6">
                    <SectionCard
                        title={t("page.honorMaker.deck.slotsTitle")}
                        actions={
                            <Button
                                size="xs"
                                variant="tonal"
                                icon={syncingAccount ? mdRefresh : mdPerson}
                                disabled={syncingAccount}
                                onClick={() => void handleImportFromAccount()}
                            >
                                {t("page.honorMaker.deck.importFromAccount")}
                            </Button>
                        }
                    >
                        <div className="space-y-2.5">
                            {(["main", "sub1", "sub2"] as const).map((slot) => {
                                const item = deck[slot];
                                return (
                                    <div
                                        key={slot}
                                        className="flex items-center justify-between gap-3 rounded-md3-md border border-outline-variant bg-surface-container-low px-3 py-2.5"
                                    >
                                        <div className="min-w-0">
                                            <div className="type-label-l text-on-surface">
                                                {t(`page.honorMaker.preview.slots.${slot}`)}
                                            </div>
                                            <div className="truncate type-body-s text-on-surface-variant">
                                                {item.mode === "empty"
                                                    ? t("page.honorMaker.deck.slotEmpty")
                                                    : item.label || item.mode}
                                            </div>
                                        </div>
                                        {item.mode !== "empty" && (
                                            <Button
                                                size="xs"
                                                variant="text"
                                                color="error"
                                                icon={mdDelete}
                                                onClick={() => clearSlot(slot)}
                                            >
                                                {t("page.honorMaker.deck.clearSlot")}
                                            </Button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </SectionCard>

                    <SectionCard title={t("page.honorMaker.deck.layoutSettings")}>
                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <span className="block type-label-m text-on-surface-variant">
                                    {t("page.honorMaker.deck.layoutLabel")}
                                </span>
                                <SegmentedButton<DeckLayoutKind>
                                    density={-2}
                                    value={deck.layout}
                                    onValueChange={(v) => patch({ layout: v })}
                                    options={[
                                        { value: "multilive_card", label: t("page.honorMaker.deck.layouts.multilive_card") },
                                        { value: "profile_row", label: t("page.honorMaker.deck.layouts.profile_row") },
                                        { value: "horizontal", label: t("page.honorMaker.deck.layouts.horizontal") },
                                        { value: "stacked", label: t("page.honorMaker.deck.layouts.stacked") },
                                    ]}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <span className="block type-label-m text-on-surface-variant">
                                    {t("page.honorMaker.deck.themeLabel")}
                                </span>
                                <SegmentedButton<DeckThemeKind>
                                    density={-2}
                                    value={deck.theme}
                                    onValueChange={(v) => patch({ theme: v })}
                                    options={[
                                        { value: "light_card", label: t("page.honorMaker.deck.themes.light_card") },
                                        { value: "dark_card", label: t("page.honorMaker.deck.themes.dark_card") },
                                        { value: "transparent", label: t("page.honorMaker.deck.themes.transparent") },
                                    ]}
                                />
                            </div>

                            <TextField
                                label={t("page.honorMaker.deck.playerNameLabel")}
                                value={deck.player_name}
                                maxLength={32}
                                onValueChange={(v) => patch({ player_name: v })}
                            />

                            <div className="flex items-center justify-between gap-2">
                                <span className="type-label-m text-on-surface-variant">
                                    {t("page.honorMaker.preview.exportScale")}
                                </span>
                                <SegmentedButton<string>
                                    density={-2}
                                    className="w-auto"
                                    value={String(deck.scale_out)}
                                    onValueChange={(v) => patch({ scale_out: Number(v) || 2 })}
                                    options={[
                                        { value: "1", label: "1\u00d7" },
                                        { value: "2", label: "2\u00d7" },
                                        { value: "3", label: "3\u00d7" },
                                    ]}
                                />
                            </div>
                        </div>
                    </SectionCard>
                </div>
            </div>

            {/* Saved Presets Manager */}
            <SectionCard
                title={t("page.honorMaker.deck.presetsTitle", { count: String(presets.length) })}
                actions={
                    <div className="flex gap-2">
                        <Button
                            size="xs"
                            variant="outlined"
                            icon={mdDownload}
                            disabled={presets.length === 0}
                            onClick={() => void handleExportPresetsJson()}
                        >
                            {t("page.honorMaker.deck.exportPresets")}
                        </Button>
                        <Button
                            size="xs"
                            variant="outlined"
                            icon={mdUploadFile}
                            onClick={() => importInputRef.current?.click()}
                        >
                            {t("page.honorMaker.deck.importPresets")}
                        </Button>
                        <input
                            ref={importInputRef}
                            type="file"
                            accept="application/json,.json"
                            onChange={(e) => void handleImportPresetsFile(e)}
                            className="hidden"
                        />
                    </div>
                }
            >
                {presets.length === 0 ? (
                    <EmptyState title={t("page.honorMaker.deck.noPresets")} />
                ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {presets.map((preset) => (
                            <div
                                key={preset.id}
                                className="flex items-center justify-between gap-2 rounded-md3-md border border-outline-variant bg-surface-container-low p-3"
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="truncate type-label-l text-on-surface">{preset.name}</div>
                                    <div className="type-label-s text-on-surface-variant">
                                        {t(`page.honorMaker.tabs.${preset.mode}`)}
                                    </div>
                                </div>
                                <div className="flex shrink-0 gap-1">
                                    <Button
                                        size="xs"
                                        variant="tonal"
                                        onClick={() => onLoadPreset(preset)}
                                    >
                                        {t("page.honorMaker.deck.loadPreset")}
                                    </Button>
                                    <Button
                                        size="xs"
                                        variant="text"
                                        color="error"
                                        icon={mdDelete}
                                        aria-label={t("page.honorMaker.deck.deletePreset")}
                                        onClick={() => onDeletePreset(preset.id)}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </SectionCard>
        </div>
    );
}
