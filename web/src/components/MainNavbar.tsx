"use client";
import React, { useEffect, useState } from "react";
import Link from "@/components/LocalizedLink";
import { usePathname } from "next/navigation";
import { findGroupMatch, findNavMatch } from "@/lib/navigation";
import RouteProgress from "./RouteProgress";
import SettingsPanel, { type SettingsTab } from "./SettingsPanel";
import CommandPalette from "./CommandPalette";
import NotificationBell from "./community/NotificationBell";
import { getPrimaryShortcutLabel } from "@/lib/shortcuts";
import { MOE_LOGO_URL } from "@/lib/assets";
import Breadcrumb from "./Breadcrumb";
import { useI18n } from "@/contexts/I18nContext";
import { stripRouteLocale } from "@/lib/localized-path";
import { Icon, IconButton, cn } from "@/components/md3";
import { mdKeyboard, mdMenu, mdSearch, mdSettings } from "@/components/md3/icons";

interface MainNavbarProps {
    onMenuToggle: () => void;
    isSearchOpen: boolean;
    onSearchToggle: () => void;
    onSearchClose: () => void;
    onSearchNavigate: (href: string) => void;
    isSettingsOpen: boolean;
    onSettingsToggle: () => void;
    onSettingsClose: () => void;
    settingsRequestedTab?: { tab: SettingsTab; nonce: number } | null;
    onOpenReleaseNotes?: () => void;
    onShortcutsHelpToggle: () => void;
}

function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <kbd className={cn("inline-flex h-6 items-center rounded-md3-xs border border-outline-variant px-1.5 font-sans type-label-s text-on-surface-variant", className)}>
            {children}
        </kbd>
    );
}

/**
 * Top app bar: transparent, with its controls grouped in floating glass
 * capsules. Content scrolling under it fades out through the scroll edge.
 * Below `sm`, non-home pages get a second row carrying the breadcrumb.
 */
export default function MainNavbar({
    onMenuToggle,
    isSearchOpen,
    onSearchToggle,
    onSearchClose,
    onSearchNavigate,
    isSettingsOpen,
    onSettingsToggle,
    onSettingsClose,
    settingsRequestedTab,
    onOpenReleaseNotes,
    onShortcutsHelpToggle,
}: MainNavbarProps) {
    const pathname = usePathname();
    const isHome = stripRouteLocale(pathname) === "/";
    // Pages outside the menu (privacy, unknown URLs) have none: no empty capsule for them.
    const hasBreadcrumb = Boolean(findGroupMatch(pathname) || findNavMatch(pathname));
    const { t } = useI18n();
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 4);
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    const sidebarShortcut = getPrimaryShortcutLabel("toggle-sidebar");
    const searchShortcut = getPrimaryShortcutLabel("toggle-search");
    const settingsShortcut = getPrimaryShortcutLabel("toggle-settings");
    const helpShortcut = getPrimaryShortcutLabel("toggle-shortcuts-help");

    return (
        <header data-scrolled={scrolled} className="scroll-edge fixed inset-x-0 top-0 z-[100] text-on-surface">
            <RouteProgress />
            <div className="flex h-16 items-center gap-2 px-2 sm:px-3">
                {/* Leading capsule: menu, logo and, from sm, the breadcrumb. */}
                <div className="glass flex h-12 min-w-0 items-center gap-1 rounded-full pl-1 pr-2 sm:pr-4">
                    <IconButton icon={mdMenu} label={t("layout.nav.menu")} title={`${t("layout.nav.menu")} (${sidebarShortcut})`} onClick={onMenuToggle} />

                    <Link href="/" className="focus-ring flex shrink-0 items-center rounded-full px-1 py-2" title="Moesekai">
                        <span
                            className="block h-7 w-[4.5rem] bg-primary-container sm:h-8 sm:w-[5.5rem]"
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
                        />
                    </Link>

                    <div className="ml-1 hidden min-w-0 items-center gap-1.5 overflow-visible sm:flex">
                        <Breadcrumb />
                    </div>
                </div>

                <div className="min-w-0 flex-1" />

                {/* Search: its own capsule on wide screens, an icon in the trailing capsule on narrow ones */}
                <button
                    type="button"
                    onClick={onSearchToggle}
                    title={`${t("layout.nav.search")} (${searchShortcut})`}
                    className="glass state-layer focus-ring hidden h-12 w-72 shrink cursor-pointer items-center gap-2 rounded-full pl-4 pr-3 text-left text-on-surface-variant lg:flex"
                >
                    <Icon path={mdSearch} size={20} />
                    <span className="min-w-0 flex-1 truncate type-body-m">{t("layout.nav.search")}</span>
                    <Kbd>{searchShortcut}</Kbd>
                </button>

                <div className="glass flex h-12 shrink-0 items-center gap-0.5 rounded-full px-1">
                    <IconButton
                        icon={mdSearch}
                        label={t("layout.nav.search")}
                        title={`${t("layout.nav.search")} (${searchShortcut})`}
                        onClick={onSearchToggle}
                        className="lg:hidden"
                    />

                    <div className="hidden md:block">
                        <IconButton
                            icon={mdKeyboard}
                            label={t("layout.nav.shortcutsHelp")}
                            title={`${t("layout.nav.shortcutsHelp")} (${helpShortcut})`}
                            onClick={onShortcutsHelpToggle}
                        />
                    </div>

                    <NotificationBell />

                    <div className="relative">
                        <IconButton
                            id="settings-button"
                            icon={mdSettings}
                            label={t("layout.nav.settings")}
                            title={`${t("layout.nav.settings")} (${settingsShortcut})`}
                            onClick={onSettingsToggle}
                            selected={isSettingsOpen ? true : undefined}
                        />
                        <SettingsPanel
                            isOpen={isSettingsOpen}
                            onClose={onSettingsClose}
                            requestedTab={settingsRequestedTab}
                            onOpenReleaseNotes={onOpenReleaseNotes}
                        />
                    </div>
                </div>

                <CommandPalette isOpen={isSearchOpen} onClose={onSearchClose} onNavigate={onSearchNavigate} />
            </div>

            {/* Row 2: breadcrumb on compact windows (non-home only), in its own capsule so content scrolling under it stays behind glass. */}
            {!isHome && hasBreadcrumb && (
                <div className="flex h-10 items-start px-2 sm:hidden">
                    <div className="glass flex h-9 min-w-0 max-w-full items-center gap-1.5 overflow-visible rounded-full px-3">
                        <Breadcrumb />
                    </div>
                </div>
            )}
        </header>
    );
}
