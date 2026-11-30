"use client";
import React, { useId, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { AssetLineLabel } from "@/components/common/AssetLine";
import { ServerRegionLabel, getServerDisplayCode } from "@/components/common/ServerRegion";
import { useTheme, CHAR_COLORS } from "@/contexts/ThemeContext";
import { useI18n } from "@/contexts/I18nContext";
import { md3EffectsDefault, reducedMotionFade } from "@/lib/motion";
import { UNIT_DATA, UNIT_ID_LABEL_KEYS } from "@/types/types";
import { useMasterData } from "@/contexts/MasterDataContext";
import { ADS_SETTINGS_VISIBLE } from "@/lib/ads";
import { MOE_LOGO_URL, getCharacterIconUrl } from "@/lib/assets";
import {
    getShortcutById,
    isEditableEventTarget,
    isKeyboardEventComposing,
    matchesShortcutCombo,
    parseShortcutCombos,
} from "@/lib/shortcuts";
import { getCharacterName, SUPPORTED_UI_LOCALES, UI_LOCALE_LABELS, type UiLocale } from "@/lib/i18n";
import { APP_COMMIT_URL, APP_RELEASE_URL, APP_VERSION } from "@/lib/app-version";
import ExternalLink from "@/components/ExternalLink";
import SidebarCustomizeDialog from "@/components/SidebarCustomizeDialog";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
    Banner,
    BottomSheet,
    SideSheet,
    CircularProgress,
    Icon,
    IconButton,
    Radio,
    SegmentedButton,
    Switch,
    Tabs,
    buttonClassName,
    cn,
} from "@/components/md3";
import {
    mdBrightnessAuto,
    mdCheck,
    mdMenuOpen,
    mdDarkMode,
    mdDatabase,
    mdFavoriteFill,
    mdInfo,
    mdLightMode,
    mdOpenInNew,
    mdPalette,
    mdScience,
    mdRefresh,
    mdKeyboardArrowDown,
    mdClose,
    mdTune,
    mdWandStars,
} from "@/components/md3/icons";

export type SettingsTab = "visual" | "content" | "data" | "experimental" | "about";

interface SettingsPanelProps {
    isOpen: boolean;
    onClose: () => void;
    requestedTab?: { tab: SettingsTab; nonce: number } | null;
    onOpenReleaseNotes?: () => void;
}

type ColorSchemeOption = "system" | "light" | "dark";
type ServerRegion = "en" | "jp" | "cn" | "tw" | "kr";
type AssetLine = "main" | "backup";

// Group characters by unit for better organization (derived from UNIT_DATA)
const unitGroups = UNIT_DATA.map(u => ({ id: u.id, labelKey: UNIT_ID_LABEL_KEYS[u.id] ?? `common.units.${u.id}`, charIds: u.charIds, color: u.color }));

const SETTINGS_TOGGLE_COMBO = parseShortcutCombos(
    getShortcutById("toggle-settings")?.combos ?? []
)[0] ?? [];

const appearanceOptions = [
    { id: "system", labelKey: "settings.appearance.system", icon: mdBrightnessAuto },
    { id: "light", labelKey: "settings.appearance.light", icon: mdLightMode },
    { id: "dark", labelKey: "settings.appearance.dark", icon: mdDarkMode },
] as const;

const assetLineOptions = [
    { key: "main", labelKey: "settings.assetSource.main", value: "main" },
    { key: "backup", labelKey: "settings.assetSource.backup", value: "backup" },
] as const;

const SERVER_REGIONS: readonly ServerRegion[] = ["en", "jp", "cn", "tw", "kr"];

const tabs: { id: SettingsTab; labelKey: string; icon: string }[] = [
    { id: "visual", labelKey: "settings.sections.visual", icon: mdPalette },
    { id: "content", labelKey: "settings.sections.content", icon: mdTune },
    { id: "data", labelKey: "settings.sections.data", icon: mdDatabase },
    { id: "experimental", labelKey: "settings.sections.experimental", icon: mdScience },
    { id: "about", labelKey: "settings.sections.about", icon: mdInfo },
];

const WIDE_QUERY = "(min-width: 1024px)";

/** Reload the current page with a cache-busting param after a data-source change. */
function scheduleRefreshReload() {
    setTimeout(() => {
        const url = new URL(window.location.href);
        url.searchParams.set("_refresh", Date.now().toString());
        window.location.href = url.toString();
    }, 100);
}

function SectionTitle({ children }: { children: React.ReactNode }) {
    return <h4 className="mb-2 type-title-s text-primary">{children}</h4>;
}

export default function SettingsPanel({
    isOpen,
    onClose,
    requestedTab,
    onOpenReleaseNotes,
}: SettingsPanelProps) {
    const {
        themeCharId,
        setThemeCharacter,
        colorSchemePreference,
        setColorSchemePreference,
        isShowSpoiler,
        setShowSpoiler,
        useTrainedThumbnail,
        setUseTrainedThumbnail,
        assetSource,
        setAssetSource,
        useLLMTranslation,
        setUseLLMTranslation,
        showAds,
        setShowAds,
        backgroundAnimationBudget,
        setBackgroundAnimationBudget,
        customCursorEnabled,
        setCustomCursorEnabled,
        costume3dUnrestricted,
        setCostume3dUnrestricted,
        storyLive2dAntialiasing,
        setStoryLive2dAntialiasing,
        storyLive2dHighFps,
        setStoryLive2dHighFps,
        autoLoadMore = true,
        setAutoLoadMore,
        serverSource,
        setServerSource,
    } = useTheme();
    const { locale, setLocale, t } = useI18n();
    const { cloudVersion, localVersion, isLoading, isRefreshing, forceRefreshData } = useMasterData();
    const [activeTab, setActiveTab] = useState<SettingsTab>("visual");
    const languageOptions = SUPPORTED_UI_LOCALES.map((id) => ({ id, label: UI_LOCALE_LABELS[id] }));
    const isWide = useMediaQuery(WIDE_QUERY, true);
    const [themeExpanded, setThemeExpanded] = useState(false);
    const [isSidebarCustomizeOpen, setIsSidebarCustomizeOpen] = useState(false);
    const themeOptionsId = useId();
    const prefersReducedMotion = useReducedMotion();

    // Reset only the transient disclosure; the selected theme remains persisted.
    const [wasOpen, setWasOpen] = useState(isOpen);
    if (wasOpen !== isOpen) {
        setWasOpen(isOpen);
        setThemeExpanded(false);
    }

    const [lastRequestedTabNonce, setLastRequestedTabNonce] = useState<number | null>(null);
    if (requestedTab && requestedTab.nonce !== lastRequestedTabNonce) {
        setLastRequestedTabNonce(requestedTab.nonce);
        setActiveTab(requestedTab.tab);
    }

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || isKeyboardEventComposing(event)) return;
            if (isEditableEventTarget(event.target)) return;

            // Escape and focus ownership belong to the shared overlay stack.
            if (!matchesShortcutCombo(event, SETTINGS_TOGGLE_COMBO)) return;

            event.preventDefault();
            onClose();
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen, onClose]);

    const handleNavigateAbout = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        window.location.href = "/about";
    };

    const handleNavigateChangelog = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        window.location.href = "/changelog";
    };

    const handleNavigatePatreon = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        window.location.href = "/patreon";
    };

    const handleSelectLocale = (id: UiLocale) => {
        setLocale(id);
        if (id !== "zh-CN") {
            setUseLLMTranslation(false);
        }
    };

    const handleSelectServer = (region: ServerRegion) => {
        if (serverSource === region) return;
        setServerSource(region);
        scheduleRefreshReload();
    };

    const handleSelectAssetLine = (value: AssetLine) => {
        if (assetSource === value) return;
        setAssetSource(value);
        scheduleRefreshReload();
    };

    const localStale = Boolean(localVersion && localVersion !== cloudVersion);

    const tabContent = (
        <>
            {/* TAB 1: VISUAL */}
            {activeTab === "visual" && (
                <div className="space-y-6">
                    <section>
                        <SectionTitle>{t("settings.appearance.sectionTitle")}</SectionTitle>
                        <SegmentedButton<ColorSchemeOption>
                            aria-label={t("settings.appearance.sectionTitle")}
                            value={colorSchemePreference as ColorSchemeOption}
                            onValueChange={(v) => setColorSchemePreference(v)}
                            showCheckmark={false}
                            options={appearanceOptions.map((option) => ({
                                value: option.id,
                                label: t(option.labelKey),
                                icon: option.icon,
                            }))}
                        />
                    </section>

                    <section>
                        <button
                            type="button"
                            aria-expanded={themeExpanded}
                            aria-controls={themeOptionsId}
                            title={t(themeExpanded ? "settings.themeColor.collapse" : "settings.themeColor.expand")}
                            onClick={() => setThemeExpanded((expanded) => !expanded)}
                            className="state-layer focus-ring flex min-h-12 w-full items-center gap-3 rounded-md3-md px-3 text-left"
                        >
                            <span className="flex-1 type-title-s text-primary">{t("settings.themeColor.sectionTitle")}</span>
                            <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: CHAR_COLORS[themeCharId] }} />
                            <span className="type-body-m text-on-surface-variant" aria-label={t("settings.themeColor.current", { name: getCharacterName(t, Number(themeCharId), "short") })}>
                                {getCharacterName(t, Number(themeCharId), "short")}
                            </span>
                            <Icon path={mdKeyboardArrowDown} size={20} className={cn("transition-transform duration-200", themeExpanded && "rotate-180")} />
                        </button>
                        <div id={themeOptionsId} hidden={!themeExpanded} className="space-y-3 pt-3">
                            {unitGroups.map((unit) => (
                                <div key={unit.id}>
                                    <div className="mb-1.5 type-label-m text-on-surface-variant">{t(unit.labelKey)}</div>
                                    <div className="flex flex-wrap gap-2">
                                        {unit.charIds.map((charId) => {
                                            const id = String(charId);
                                            const isSelected = themeCharId === id;
                                            const name = getCharacterName(t, charId, "short");
                                            return (
                                                <button
                                                    key={charId}
                                                    type="button"
                                                    title={name}
                                                    aria-label={name}
                                                    aria-pressed={isSelected}
                                                    onClick={() => setThemeCharacter(id)}
                                                    className={cn(
                                                        "focus-ring relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden transition-[border-radius] duration-300 ease-md3-standard",
                                                        isSelected
                                                            ? "rounded-md3-lg ring-[3px] ring-primary ring-offset-2 ring-offset-surface-container-high"
                                                            : "rounded-full hover:rounded-md3-lg",
                                                    )}
                                                    style={{ backgroundColor: CHAR_COLORS[id] }}
                                                >
                                                    <img src={getCharacterIconUrl(charId)} alt="" className="h-full w-full object-cover" loading="lazy" />
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>

                    <section>
                        <SectionTitle>{t("settings.uiLanguage.sectionTitle")}</SectionTitle>
                        <div role="radiogroup" aria-label={t("settings.uiLanguage.label")} className="-mx-2 flex flex-col">
                            {languageOptions.map((option) => (
                                <Radio
                                    key={option.id}
                                    name="settings-ui-locale"
                                    checked={locale === option.id}
                                    onSelect={() => handleSelectLocale(option.id)}
                                    label={option.label}
                                    className="w-full rounded-full"
                                />
                            ))}
                        </div>
                        {locale !== "zh-CN" && (
                            <Banner tone="warning" className="mt-2">
                                {t("settings.uiLanguage.machineTranslationNotice")}
                            </Banner>
                        )}
                    </section>

                    <section className="space-y-4">
                        <Switch
                            checked={backgroundAnimationBudget === "on"}
                            onCheckedChange={(checked) => setBackgroundAnimationBudget(checked ? "on" : "off")}
                            label={t("settings.backgroundAnimationBudget.sectionTitle")}
                            description={t(backgroundAnimationBudget === "on" ? "settings.backgroundAnimationBudget.onDescription" : "settings.backgroundAnimationBudget.offDescription")}
                        />
                        <Switch
                            checked={customCursorEnabled}
                            onCheckedChange={setCustomCursorEnabled}
                            label={t("settings.customCursor.sectionTitle")}
                            description={t(customCursorEnabled ? "settings.customCursor.onDescription" : "settings.customCursor.offDescription")}
                        />
                    </section>
                </div>
            )}

            {/* TAB 2: CONTENT */}
            {activeTab === "content" && (
                <div className="space-y-5">
                    <SectionTitle>{t("settings.contentDisplay.sectionTitle")}</SectionTitle>
                    <Switch
                        checked={isShowSpoiler}
                        onCheckedChange={setShowSpoiler}
                        label={t("settings.showSpoiler.label")}
                        description={t("settings.showSpoiler.description")}
                    />
                    <Switch
                        checked={useTrainedThumbnail}
                        onCheckedChange={setUseTrainedThumbnail}
                        label={
                            <span className="inline-flex items-center gap-2">
                                {t("settings.trainedThumbnail.label")}
                                <kbd className="hidden rounded-md3-xs border border-outline-variant px-1.5 type-label-s text-on-surface-variant sm:inline-block">]</kbd>
                            </span>
                        }
                        description={t("settings.trainedThumbnail.description")}
                    />
                    <Switch
                        checked={useLLMTranslation}
                        onCheckedChange={setUseLLMTranslation}
                        label={t("settings.translation.label")}
                        description={t("settings.translation.description")}
                    />
                    <Switch
                        checked={autoLoadMore}
                        onCheckedChange={(checked) => setAutoLoadMore?.(checked)}
                        label={t("settings.autoLoadMore.label")}
                        description={t("settings.autoLoadMore.description")}
                    />
                    {ADS_SETTINGS_VISIBLE && (
                        <Switch
                            checked={showAds}
                            onCheckedChange={setShowAds}
                            label={t("settings.ads.label")}
                            description={t("settings.ads.description")}
                        />
                    )}
                    <section className="pt-1">
                        <SectionTitle>{t("settings.sidebarOrder.sectionTitle")}</SectionTitle>
                        <p className="mb-3 type-body-s text-on-surface-variant">{t("settings.sidebarOrder.description")}</p>
                        <button
                            type="button"
                            onClick={() => setIsSidebarCustomizeOpen(true)}
                            className={buttonClassName({ variant: "tonal", fullWidth: true })}
                        >
                            <Icon path={mdMenuOpen} size={20} />
                            {t("settings.sidebarOrder.open")}
                        </button>
                    </section>
                    <SidebarCustomizeDialog isOpen={isSidebarCustomizeOpen} onClose={() => setIsSidebarCustomizeOpen(false)} />
                </div>
            )}

            {/* TAB 3: DATA */}
            {activeTab === "data" && (
                <div className="space-y-6">
                    <section>
                        <SectionTitle>{t("settings.serverSource.sectionTitle")}</SectionTitle>
                        <SegmentedButton<ServerRegion>
                            aria-label={t("settings.serverSource.sectionTitle")}
                            value={serverSource as ServerRegion}
                            onValueChange={handleSelectServer}
                            showCheckmark={false}
                            density={-1}
                            className="[&_button]:px-2"
                            options={SERVER_REGIONS.map((region) => ({ value: region, label: <ServerRegionLabel server={region} label={getServerDisplayCode(region)} size={16} /> }))}
                        />
                        <p className="mt-2 type-body-s text-on-surface-variant">{t(`settings.serverSource.${serverSource}`)}</p>
                    </section>

                    <section>
                        <SectionTitle>{t("settings.assetSource.sectionTitle")}</SectionTitle>
                        <SegmentedButton<AssetLine>
                            aria-label={t("settings.assetSource.sectionTitle")}
                            value={assetSource as AssetLine}
                            onValueChange={handleSelectAssetLine}
                            options={assetLineOptions.map((option) => ({
                                value: option.value,
                                label: <AssetLineLabel line={option.value} label={t(option.labelKey)} size={18} />,
                            }))}
                        />
                    </section>

                    <section>
                        <SectionTitle>{t("settings.dataVersion.sectionTitle")}</SectionTitle>
                        <dl className="space-y-2 type-body-m">
                            <div className="flex items-center justify-between gap-3">
                                <dt className="text-on-surface-variant">{t("settings.dataVersion.cloudVersion")}</dt>
                                <dd className="font-mono text-on-surface">
                                    {isLoading ? t("settings.dataVersion.checking") : (cloudVersion || t("settings.dataVersion.loadFailed"))}
                                </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <dt className="text-on-surface-variant">{t("settings.dataVersion.localCacheVersion")}</dt>
                                <dd className={cn("flex items-center gap-1 font-mono", localStale ? "text-tertiary type-emphasized" : "text-on-surface")}>
                                    {localVersion ? (
                                        <>
                                            {localVersion}
                                            {localVersion === cloudVersion && <Icon path={mdCheck} size={16} className="text-primary" />}
                                        </>
                                    ) : t("settings.dataVersion.noCache")}
                                </dd>
                            </div>
                        </dl>
                        <button
                            type="button"
                            onClick={forceRefreshData}
                            disabled={isRefreshing || isLoading}
                            className={cn(buttonClassName({ variant: "tonal", fullWidth: true, disabled: isRefreshing || isLoading }), "mt-4")}
                        >
                            {isRefreshing ? <CircularProgress size={18} strokeWidth={2} /> : <Icon path={mdRefresh} size={20} />}
                            {isRefreshing ? t("settings.refresh.refreshing") : t("settings.refresh.idle")}
                        </button>
                    </section>
                </div>
            )}

            {/* TAB 4: EXPERIMENTAL */}
            {activeTab === "experimental" && (
                <div className="space-y-5">
                    <p className="rounded-md3-md bg-tertiary-container px-4 py-3 type-body-s text-on-tertiary-container">
                        {t("settings.experimental.notice")}
                    </p>
                    <section className="space-y-4">
                        <SectionTitle>{t("settings.experimental.costume3d.sectionTitle")}</SectionTitle>
                        <Switch
                            checked={costume3dUnrestricted}
                            onCheckedChange={setCostume3dUnrestricted}
                            label={t("settings.experimental.costume3d.unrestrictedLabel")}
                            description={t("settings.experimental.costume3d.unrestrictedDescription")}
                        />
                    </section>
                    <section className="space-y-4">
                        <SectionTitle>{t("settings.experimental.storyLive2d.sectionTitle")}</SectionTitle>
                        <Switch
                            checked={storyLive2dAntialiasing}
                            onCheckedChange={setStoryLive2dAntialiasing}
                            label={t("settings.experimental.storyLive2d.antialiasingLabel")}
                            description={t("settings.experimental.storyLive2d.antialiasingDescription")}
                        />
                        <Switch
                            checked={storyLive2dHighFps}
                            onCheckedChange={setStoryLive2dHighFps}
                            label={t("settings.experimental.storyLive2d.highFpsLabel")}
                            description={t("settings.experimental.storyLive2d.highFpsDescription")}
                        />
                    </section>
                </div>
            )}

            {/* TAB 5: ABOUT */}
            {activeTab === "about" && (
                <div className="flex flex-col items-center gap-3 rounded-md3-lg bg-surface-container p-6 text-center">
                    <a
                        href="/about"
                        onClick={handleNavigateAbout}
                        className="focus-ring group flex cursor-pointer flex-col items-center rounded-md3-md p-1"
                    >
                        <div
                            className="my-1 h-9 w-32 bg-primary-container"
                            style={{
                                maskImage: `url(${MOE_LOGO_URL})`,
                                maskSize: "contain",
                                maskPosition: "center",
                                maskRepeat: "no-repeat",
                                WebkitMaskImage: `url(${MOE_LOGO_URL})`,
                                WebkitMaskSize: "contain",
                                WebkitMaskPosition: "center",
                                WebkitMaskRepeat: "no-repeat",
                            }}
                            role="img"
                            aria-label="Moesekai Logo"
                        />
                        <span className="mt-1 type-title-m text-on-surface transition-colors group-hover:text-primary">
                            Moesekai Viewer
                        </span>
                    </a>
                    <p className="type-body-m text-on-surface-variant">{t("settings.about.projectDescription")}</p>
                    <dl className="w-full space-y-2 rounded-md3-md bg-surface-container-high px-4 py-3 text-left type-body-m">
                        <div className="flex items-center justify-between gap-3">
                            <dt className="text-on-surface-variant">{t("settings.about.versionLabel")}</dt>
                            <dd className="font-mono text-on-surface">{APP_VERSION.display}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                            <dt className="text-on-surface-variant">{t("settings.about.commitLabel")}</dt>
                            <dd className="font-mono text-on-surface">
                                {APP_VERSION.commitShort ? (
                                    <ExternalLink href={APP_COMMIT_URL} className="state-layer focus-ring rounded-md3-xs px-1 text-primary">
                                        {APP_VERSION.commitShort}
                                    </ExternalLink>
                                ) : "—"}
                            </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                            <dt className="text-on-surface-variant">{t("settings.about.buildDateLabel")}</dt>
                            <dd className="font-mono text-on-surface">{APP_VERSION.buildDate || "—"}</dd>
                        </div>
                    </dl>
                    <div className="flex w-full flex-col gap-2">
                        {onOpenReleaseNotes && (
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenReleaseNotes();
                                }}
                                className={buttonClassName({ variant: "tonal", fullWidth: true })}
                            >
                                <Icon path={mdWandStars} size={18} />
                                {t("settings.about.viewReleaseHighlights")}
                            </button>
                        )}
                        <ExternalLink href={APP_RELEASE_URL} className={buttonClassName({ variant: "tonal", fullWidth: true })}>
                            {t("settings.about.viewRelease")}
                            <Icon path={mdOpenInNew} size={18} />
                        </ExternalLink>
                        <a
                            href="/changelog"
                            onClick={handleNavigateChangelog}
                            className={buttonClassName({ variant: "tonal", fullWidth: true })}
                        >
                            {t("settings.about.viewChangelog")}
                        </a>
                        <a
                            href="/patreon"
                            onClick={handleNavigatePatreon}
                            className={buttonClassName({ variant: "tonal", fullWidth: true })}
                        >
                            {t("settings.about.viewSupport")}
                            <Icon path={mdFavoriteFill} size={18} />
                        </a>
                    </div>
                    <a
                        href="/about"
                        onClick={handleNavigateAbout}
                        className={cn(buttonClassName({ variant: "filled", fullWidth: true }), "mt-2")}
                    >
                        {t("settings.about.viewDetails")}
                        <Icon path={mdOpenInNew} size={20} />
                    </a>
                </div>
            )}
        </>
    );

    const content = (
        <div id="settings-panel-content" className="flex min-h-0 flex-1 flex-col">
            <Tabs<SettingsTab>
                aria-label={t("settings.title")}
                value={activeTab}
                onValueChange={setActiveTab}
                items={tabs.map((tab) => ({ value: tab.id, label: t(tab.labelKey), icon: tab.icon }))}
                className="shrink-0"
            />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
                <motion.div
                    key={activeTab}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={prefersReducedMotion ? reducedMotionFade : md3EffectsDefault}
                >
                    {tabContent}
                </motion.div>
            </div>
        </div>
    );
    const sharedProps = {
        isOpen,
        onClose,
        title: t("settings.title"),
        syncHistory: false,
        bodyClassName: "flex flex-col overflow-hidden! p-0!",
        footer: <p className="text-center type-label-s text-on-surface-variant">{t("settings.footer.version", { version: APP_VERSION.display })}</p>,
    };

    return isWide ? (
        <SideSheet {...sharedProps} floating widthClassName="w-[480px] max-w-full">
            {content}
        </SideSheet>
    ) : (
        <BottomSheet {...sharedProps} headerActions={<IconButton icon={mdClose} label={t("common.action.close")} onClick={onClose} />}>
            {content}
        </BottomSheet>
    );
}
