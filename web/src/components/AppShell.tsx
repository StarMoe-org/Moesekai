"use client";
import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useContext, createContext, Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import MainNavbar from "./MainNavbar";
import Sidebar from "./Sidebar";
import SekaiLoader from "./SekaiLoader";
import MainFooter from "./MainFooter";
import ScrollToTop from "./ScrollToTop";
import FilterDrawer from "./FilterDrawer";
import FilterTabHandle from "./FilterTabHandle";
import BackgroundPattern from "./BackgroundPattern";
import KeyboardShortcutsHelp from "./KeyboardShortcutsHelp";
import OAuthMigrationPrompt from "./OAuthMigrationPrompt";
import CommunityPromoPrompt from "./CommunityPromoPrompt";
import ReleaseNotesModal, { hasSeenReleaseNotes, markReleaseNotesSeen } from "./ReleaseNotesModal";
import type { SettingsTab } from "./SettingsPanel";
import { getAccounts } from "@/lib/account";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { usePageListShortcuts } from "@/hooks/usePageListShortcuts";
import { useTheme } from "@/contexts/ThemeContext";
import { useQuickFilterContext } from "@/contexts/QuickFilterContext";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { localizePathForBrowser, stripRouteLocale } from "@/lib/localized-path";
import { commitRouteScroll, trackRouteScroll } from "@/lib/route-scroll";
import { endNavigation, startNavigation } from "@/lib/nav-pending";

/**
 * How the content column follows the rails (navigation pane, docked filter pane) as they
 * open or collapse. The panes animate with the same duration and easing so their edges and
 * the content move as one. M3 "emphasized": the content stays on screen, so it eases in and
 * out rather than jumping most of the way on the first frame like the decelerate curve did.
 */
const RAIL_SHIFT_TRANSITION = "transition-[margin] duration-400 ease-md3-emphasized";

// html[data-sidebar] from the head script describes the state at page load only:
// the first AppShell to mount takes it, later mounts (after a bare route such as
// /blank) read sessionStorage as before. AppShell keeps the attribute in sync.
let headScriptSidebarConsumed = false;

/** Same rule as the head script: innerWidth alone misreports the layout viewport on old phones. */
function canDockSidebar(): boolean {
    return window.innerWidth >= 768 && screen.width >= 768;
}

function ScreenshotParamsListener({ onChange }: { onChange: (isScreenshot: boolean) => void }) {
    const searchParams = useSearchParams();
    useEffect(() => {
        onChange(searchParams.get("mode") === "screenshot");
    }, [searchParams, onChange]);
    return null;
}

function getHistoryStateObject() {
    return typeof window.history.state === "object" && window.history.state !== null
        ? window.history.state as Record<string, unknown>
        : {};
}

function hasOverlayHistoryState() {
    return Boolean(getHistoryStateObject().moesekaiOverlay);
}

/**
 * Routes drawn without the chrome (header, navigation pane, background, footer). Every other route
 * gets it, whether or not the page renders MainLayout, so a new full-screen page (a player, an
 * embed, a popup) must be added here. Decided by route rather than by the page so the server
 * renders the same shell the client hydrates.
 */
/**
 * Pages that open behind the launch screen (SekaiLoader) on a page load: home, about, changelog
 * and patreon. It is rendered here, ahead of the chrome, so it is the first thing in the HTML
 * and sits above the app bar (the page root is its own stacking context).
 */
const LAUNCH_SCREEN_ROUTE = /^(?:\/(?:about|changelog|patreon)?\/?)?$/;

const BARE_ROUTE = /^\/(?:blank|leave|chart-image|(?:guess-who|guess-jacket)\/multiplayer)(?:\/|$)/;
const SETUP_COMPLETED_KEY = "moesekai_setup_completed";
const OAUTH_MIGRATION_PROMPT_KEY = "moesekai_oauth_migration_prompt_v1";
const RELEASE_NOTES_AUTO_OPEN_DELAY_MS = 350;

function isSetupCompleted(): boolean {
    try {
        return localStorage.getItem(SETUP_COMPLETED_KEY) === "true";
    } catch {
        return true;
    }
}

function hasPendingOAuthMigration(): boolean {
    try {
        if (localStorage.getItem(OAUTH_MIGRATION_PROMPT_KEY) !== null) return false;
        return getAccounts().some((account) => account.authSource === "oauth2" && !account.starmoeSource);
    } catch {
        return false;
    }
}

interface AppShellContextValue {
    /** Hides the chrome until the returned function is called. */
    enterImmersiveMode: () => () => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

/** A page's MainLayout asks the shell to hide its chrome while `immersiveMode` is on. */
export function useShellImmersiveMode(immersiveMode: boolean) {
    const shell = useContext(AppShellContext);
    // Layout effect: the chrome hides in the same paint as the page enters immersive mode.
    useLayoutEffect(() => {
        if (!immersiveMode || !shell) return;
        return shell.enterImmersiveMode();
    }, [immersiveMode, shell]);
}

/**
 * The app chrome: app bar, navigation drawer, filter sheet, background and footer. The root
 * layout mounts it once, so it survives navigations and only the page inside it is swapped.
 * Pages describe themselves through MainLayout.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
    const pathname = usePathname();
    const routePath = stripRouteLocale(pathname);
    // Marks the document once the app has hydrated: the launch screen (SekaiLoader) belongs to
    // page loads only, never to client-side navigations after this.
    useEffect(() => {
        document.documentElement.dataset.appHydrated = "true";
    }, []);
    // New pages open at the top, returns land where the visitor was (lib/route-scroll).
    useLayoutEffect(() => {
        commitRouteScroll(pathname);
        endNavigation();
    }, [pathname]);
    useEffect(() => trackRouteScroll(), []);
    const isLegacyGameRoute = /^\/(?:guess-who|guess-jacket)\/multiplayer(?:\/|$)/.test(routePath);
    useEffect(() => {
        document.documentElement.dataset.legacyGame = String(isLegacyGameRoute);
    }, [isLegacyGameRoute]);
    const [immersiveCount, setImmersiveCount] = useState(0);
    const value = useMemo<AppShellContextValue>(() => ({
        enterImmersiveMode: () => {
            setImmersiveCount((count) => count + 1);
            return () => setImmersiveCount((count) => count - 1);
        },
    }), []);

    return (
        <AppShellContext.Provider value={value}>
            {LAUNCH_SCREEN_ROUTE.test(routePath) && <SekaiLoader />}
            {BARE_ROUTE.test(routePath)
                ? children
                : <AppChrome immersiveMode={immersiveCount > 0}>{children}</AppChrome>}
        </AppShellContext.Provider>
    );
}

interface AppChromeProps {
    children: React.ReactNode;
    immersiveMode: boolean;
}

function AppChrome({
    children,
    immersiveMode,
}: AppChromeProps) {
    const router = useRouter();
    const pathname = usePathname();
    const routePath = stripRouteLocale(pathname);
    const isHomeRoute = routePath === "/";
    const { useTrainedThumbnail, setUseTrainedThumbnail } = useTheme();
    const pageContentRef = useRef<HTMLDivElement>(null);

    // Keep the initial value false to avoid hydration mismatch. Until the state is
    // resolved after hydration, the rail follows html[data-sidebar] in CSS.
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [sidebarResolved, setSidebarResolved] = useState(false);
    const [hasMounted, setHasMounted] = useState(false);
    const [isScreenshotMode, setIsScreenshotMode] = useState(false);

    // Centralized UI states managed by MainLayout.
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [settingsRequestedTab, setSettingsRequestedTab] = useState<{ tab: SettingsTab; nonce: number } | null>(null);
    const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] = useState(false);
    const [isReleaseNotesOpen, setIsReleaseNotesOpen] = useState(false);
    const [releaseNotesCheckSettled, setReleaseNotesCheckSettled] = useState(false);

    // Filter drawer state lives in QuickFilterContext (pages register their own
    // filter panels into it); the layout only needs to know whether the drawer
    // is currently taking horizontal space, and how to dismiss it.
    const {
        hasFilters,
        isOpen: isFilterDrawerOpen,
        isDocked: isFilterDrawerDocked,
        open: openFilterDrawer,
        close: closeFilterDrawer,
    } = useQuickFilterContext();

    // Track whether we pushed a history entry for an overlay, so the mobile
    // back button closes the overlay instead of navigating away.
    const overlayHistoryRef = useRef(false);
    const overlayHistoryArmedRef = useRef(false);
    const overlayHistoryArmRafRef = useRef<number | null>(null);
    const skipNextOverlayHistoryCleanupRef = useRef(false);

    const anyOverlayOpen = isSearchOpen || isSettingsOpen || isShortcutsHelpOpen || isReleaseNotesOpen;

    const isMediumUp = useMediaQuery("(min-width: 48rem)", false);

    // The chrome outlives the page, so overlays opened on one page close when the route changes.
    const [overlayRoutePath, setOverlayRoutePath] = useState(routePath);
    if (overlayRoutePath !== routePath) {
        setOverlayRoutePath(routePath);
        setIsSearchOpen(false);
        setIsSettingsOpen(false);
        setIsShortcutsHelpOpen(false);
        setIsReleaseNotesOpen(false);
        // The phone menu too, however the page changed (iPhone's swipe back leaves it open otherwise).
        if (sidebarResolved && !isMediumUp) setIsSidebarOpen(false);
    }

    /**
     * Whether the drawer is currently docked beside the content rather than
     * floating over it. Only in that case does the page need to give up width —
     * a floating drawer is an overlay and must not reflow the grid underneath.
     */
    const isFilterDrawerDockedOpen = Boolean(hasFilters && isFilterDrawerOpen && isFilterDrawerDocked);
    /** Docked but collapsed: the sheet shrinks to a narrow rail in place (see FilterDrawer). */
    const isFilterRailCollapsed = Boolean(hasFilters && !isFilterDrawerOpen && isFilterDrawerDocked);

    /**
     * Whether the drawer is on screen as a modal sheet. The open preference
     * outlives the page that set it, so it only counts while the current page
     * has registered filters — otherwise nothing is showing.
     */
    const isFilterDrawerModal = Boolean(hasFilters && isFilterDrawerOpen && !isFilterDrawerDocked);

    // Mark overlays on <html> so CSS can pause heavy background animations and
    // tone down backdrop blur on mobile while an overlay is present. This is the
    // main lever for keeping the "open settings panel" interaction smooth on phones:
    // a live blurred backdrop (liquid-glass-modal, 28px blur) sitting on top of a
    // continuously animating background forces the compositor to re-run the blur
    // every frame. Freezing the background while an overlay is up removes that
    // per-frame cost entirely.
    useEffect(() => {
        if (typeof document === "undefined") return;
        document.documentElement.dataset.overlayOpen = anyOverlayOpen ? "true" : "false";
        return () => {
            // Only clear when we were the ones to set it.
            if (document.documentElement.dataset.overlayOpen === "true") {
                document.documentElement.dataset.overlayOpen = "false";
            }
        };
    }, [anyOverlayOpen]);

    const cancelOverlayHistoryArm = useCallback(() => {
        if (overlayHistoryArmRafRef.current !== null) {
            cancelAnimationFrame(overlayHistoryArmRafRef.current);
            overlayHistoryArmRafRef.current = null;
        }
    }, []);

    useEffect(() => {
        if (anyOverlayOpen) {
            // Push a sentinel state so the back button can close the overlay.
            if (!overlayHistoryRef.current) {
                window.history.pushState(
                    { ...getHistoryStateObject(), moesekaiOverlay: true },
                    "",
                );
                overlayHistoryRef.current = true;
                overlayHistoryArmedRef.current = false;
                cancelOverlayHistoryArm();
                // Mobile browsers can emit a popstate around URL normalization
                // right after pushState. Arm the listener one frame later to
                // avoid immediately closing the just-opened topbar overlay.
                overlayHistoryArmRafRef.current = requestAnimationFrame(() => {
                    overlayHistoryArmedRef.current = true;
                    overlayHistoryArmRafRef.current = null;
                });
            }
            return;
        }

        if (!overlayHistoryRef.current) return;

        cancelOverlayHistoryArm();
        overlayHistoryArmedRef.current = false;

        const shouldSkipCleanup = skipNextOverlayHistoryCleanupRef.current;
        skipNextOverlayHistoryCleanupRef.current = false;
        overlayHistoryRef.current = false;

        // Search result navigation replaces the overlay sentinel entry with the
        // destination page, so there is no extra history entry to pop here.
        if (!shouldSkipCleanup && hasOverlayHistoryState()) {
            window.history.back();
        }
    }, [anyOverlayOpen, cancelOverlayHistoryArm]);

    useEffect(() => {
        const handlePopState = () => {
            // If an overlay is open and the user pressed back, close it.
            if (overlayHistoryRef.current && overlayHistoryArmedRef.current) {
                overlayHistoryRef.current = false;
                overlayHistoryArmedRef.current = false;
                cancelOverlayHistoryArm();
                skipNextOverlayHistoryCleanupRef.current = false;
                setIsSearchOpen(false);
                setIsSettingsOpen(false);
                setIsShortcutsHelpOpen(false);
                setIsReleaseNotesOpen((open) => {
                    if (open) markReleaseNotesSeen();
                    return false;
                });
                return;
            }

            // A floating filter drawer is modal, so Android's back gesture should
            // dismiss it rather than leave the page. A docked drawer is ordinary
            // page furniture and is left alone — closing it on back would be an
            // invisible change on a wide screen and would swallow the navigation.
            if (isFilterDrawerModal) {
                closeFilterDrawer();
            }
        };

        window.addEventListener("popstate", handlePopState);
        return () => {
            cancelOverlayHistoryArm();
            window.removeEventListener("popstate", handlePopState);
        };
    }, [cancelOverlayHistoryArm, isFilterDrawerModal, closeFilterDrawer]);

    useEffect(() => {
        if (!immersiveMode) return;

        const raf = requestAnimationFrame(() => {
            setIsSearchOpen(false);
            setIsSettingsOpen(false);
            setIsShortcutsHelpOpen(false);
            setIsReleaseNotesOpen(false);
        });

        return () => cancelAnimationFrame(raf);
    }, [immersiveMode]);

    // Auto-open the v2.2 release announcement once for visitors who have not seen it yet.
    useEffect(() => {
        if (immersiveMode || isScreenshotMode) {
            return;
        }
        const params = new URLSearchParams(window.location.search);
        const mode = params.get("mode");
        const suppress = params.get("noReleaseModal");
        const forceOpen = params.get("release") === "v2.2" || params.get("whatsNew") === "1";

        if (mode === "screenshot" || suppress === "1" || suppress === "true") {
            const raf = requestAnimationFrame(() => setReleaseNotesCheckSettled(true));
            return () => cancelAnimationFrame(raf);
        }

        if (forceOpen) {
            const raf = requestAnimationFrame(() => {
                setIsReleaseNotesOpen(true);
                setReleaseNotesCheckSettled(true);
            });
            return () => cancelAnimationFrame(raf);
        }

        if (
            routePath.startsWith("/oauth2")
            || ((routePath === "/" || routePath === "") && !isSetupCompleted())
            || hasPendingOAuthMigration()
            || hasSeenReleaseNotes()
        ) {
            const raf = requestAnimationFrame(() => setReleaseNotesCheckSettled(true));
            return () => cancelAnimationFrame(raf);
        }

        const timer = window.setTimeout(() => {
            if (!hasSeenReleaseNotes()) {
                setIsReleaseNotesOpen(true);
            }
            setReleaseNotesCheckSettled(true);
        }, RELEASE_NOTES_AUTO_OPEN_DELAY_MS);

        return () => window.clearTimeout(timer);
    }, [routePath, immersiveMode, isScreenshotMode]);

    // Restore the sidebar state before the browser paints after hydration. The
    // first time, take the state the head script already applied through CSS
    // (html[data-sidebar], same rule as below), so the rail and the content
    // margin stay exactly where the first frame put them.
    useLayoutEffect(() => {
        const fromHeadScript = headScriptSidebarConsumed ? undefined : document.documentElement.dataset.sidebar;
        headScriptSidebarConsumed = true;
        const nextSidebarOpen = isScreenshotMode
            ? false
            : immersiveMode
            ? false
            : fromHeadScript === "open" || fromHeadScript === "closed"
            ? fromHeadScript === "open"
            : (() => {
                // On phones the menu covers the page: it always starts closed.
                if (!canDockSidebar()) return false;
                return sessionStorage.getItem("sidebar_open") !== "false";
            })();
        // Deliberately synchronous in a layout effect: the resolved state must commit
        // before the next paint, or the intermediate frame is exactly the shift this avoids.
        /* eslint-disable react-hooks/set-state-in-effect */
        setIsSidebarOpen(nextSidebarOpen);
        setSidebarResolved(true);
        /* eslint-enable react-hooks/set-state-in-effect */
    }, [immersiveMode, isScreenshotMode]);

    // Keep html[data-sidebar] current, so a later remount's pending frame (before
    // its layout effect) and the CSS fallback agree with the user's last choice.
    useEffect(() => {
        if (!sidebarResolved || isScreenshotMode || immersiveMode) return;
        document.documentElement.dataset.sidebar = isSidebarOpen ? "open" : "closed";
    }, [sidebarResolved, isSidebarOpen, isScreenshotMode, immersiveMode]);

    // Enable the rail transitions only once the resolved position has painted.
    useEffect(() => {
        if (!sidebarResolved) return;
        const raf = requestAnimationFrame(() => setHasMounted(true));
        return () => cancelAnimationFrame(raf);
    }, [sidebarResolved]);

    /**
     * Sidebar/drawer mutual exclusion, resolved at render rather than by writing
     * state back.
     *
     * Below `md` the sidebar is itself a modal drawer, and stacking two modals
     * buries whichever lost. When the filter sheet is up, the sidebar therefore
     * yields — treated as visually closed without touching `isSidebarOpen`, so
     * the user's menu preference survives and the menu reappears the moment
     * the sheet is dismissed.
     *
     * From `md` up the sidebar is docked on the left and the modal filter sheet
     * opens on the right, beside its FAB; from `xlarge` the filter sheet docks
     * beside the sidebar. Nothing yields, so opening the filters never shifts
     * the page under the scrim.
     */
    const sidebarYieldsToDrawer = isFilterDrawerModal && !isMediumUp;
    const effectiveSidebarOpen = isScreenshotMode || immersiveMode || sidebarYieldsToDrawer
        ? false
        : isSidebarOpen;

    /**
     * How far the content column is pushed right.
     *
     * Two independent rails can claim space: the navigation sidebar (from `md`)
     * and a docked filter drawer (from `xlarge`, 1600px). The offsets are declared
     * per breakpoint rather than computed, because the drawer only docks at `xlarge` —
     * reserving `--dual-rail-w` any earlier would indent the page against a
     * drawer that is still floating, leaving a visibly empty gutter.
     *
     * Chrome is suppressed entirely in screenshot and immersive modes, so those
     * paths keep the content flush left.
     */
    const railOffsetClass = !sidebarResolved
        ? "shell-rail-pending"
        : effectiveSidebarOpen
        ? (isFilterDrawerDockedOpen
            ? "md:ml-[var(--sidebar-w)] xlarge:ml-[var(--dual-rail-w)]"
            : isFilterRailCollapsed
              ? "md:ml-[var(--sidebar-w)] xlarge:ml-[calc(var(--sidebar-w)+var(--filter-rail-w))]"
              : "md:ml-[var(--sidebar-w)]")
        : (isFilterDrawerDockedOpen
            ? "md:ml-0 xlarge:ml-[var(--filter-drawer-w)]"
            : isFilterRailCollapsed
              ? "md:ml-0 xlarge:ml-[var(--filter-rail-w)]"
              : "md:ml-0");

    const handleMenuToggle = useCallback(() => {
        if (isScreenshotMode || immersiveMode) return;
        setIsSidebarOpen(prev => {
            const newState = !prev;
            if (canDockSidebar()) sessionStorage.setItem('sidebar_open', String(newState));
            // Opening the menu dismisses a floating filter sheet, so a menu
            // drawer and a filter sheet never stack. The reverse direction needs
            // no action here: below `md`, `effectiveSidebarOpen` already treats
            // the sidebar as closed while the sheet is up.
            if (newState && isFilterDrawerModal) {
                closeFilterDrawer();
            }
            return newState;
        });
    }, [immersiveMode, isScreenshotMode, isFilterDrawerModal, closeFilterDrawer]);

    const handleSidebarClose = useCallback(() => {
        setIsSidebarOpen(false);
        if (!isScreenshotMode && !immersiveMode && canDockSidebar()) {
            sessionStorage.setItem('sidebar_open', 'false');
        }
    }, [immersiveMode, isScreenshotMode]);

    const handleSearchClose = useCallback(() => {
        setIsSearchOpen(false);
    }, []);

    const handleSearchNavigate = useCallback((href: string) => {
        skipNextOverlayHistoryCleanupRef.current = true;
        setIsSearchOpen(false);
        startNavigation(localizePathForBrowser(href));
        router.replace(localizePathForBrowser(href));
    }, [router]);

    const handleOpenReleaseNotes = useCallback(() => {
        setIsReleaseNotesOpen(true);
    }, []);

    const handleCloseReleaseNotes = useCallback(() => {
        markReleaseNotesSeen();
        setIsReleaseNotesOpen(false);
    }, []);

    const handleReleaseNotesNavigate = useCallback((href: string) => {
        markReleaseNotesSeen();
        skipNextOverlayHistoryCleanupRef.current = true;
        setIsReleaseNotesOpen(false);
        router.push(localizePathForBrowser(href));
    }, [router]);

    const handleOpenAssetLineSettings = useCallback(() => {
        markReleaseNotesSeen();
        setIsReleaseNotesOpen(false);
        setSettingsRequestedTab((prev) => ({ tab: "data", nonce: (prev?.nonce ?? 0) + 1 }));
        setIsSettingsOpen(true);
    }, []);

    const goTo = useCallback((path: string) => {
        const href = localizePathForBrowser(path);
        startNavigation(href);
        router.push(href);
    }, [router]);

    // Keyboard shortcut handlers.
    const shortcutHandlers = useMemo(() => ({
        onToggleSidebar: handleMenuToggle,
        onToggleSettings: () => setIsSettingsOpen(prev => !prev),
        onToggleSearch: () => setIsSearchOpen(prev => !prev),
        onToggleShortcutsHelp: () => setIsShortcutsHelpOpen(prev => !prev),
        onToggleTrainedThumbnail: () => setUseTrainedThumbnail(!useTrainedThumbnail),
        onNavigateBack: () => router.back(),
        onNavigateForward: () => window.history.forward(),
        onNavigateHome: () => goTo("/"),
        onNavigateCards: () => goTo("/cards"),
        onNavigateMusic: () => goTo("/music"),
        onNavigateEvents: () => goTo("/events"),
        onNavigateProfile: () => goTo("/profile"),
    }), [goTo, router, useTrainedThumbnail, setUseTrainedThumbnail, handleMenuToggle]);

    // The modal filter sheet traps focus like the other overlays, so page
    // shortcuts must not act on the content behind it.
    const isShortcutScopeLocked = anyOverlayOpen || immersiveMode || isFilterDrawerModal;

    useKeyboardShortcuts(shortcutHandlers, {
        disabled: isShortcutScopeLocked,
    });

    usePageListShortcuts({
        rootRef: pageContentRef,
        disabled: isShortcutScopeLocked,
        resetKey: routePath,
        openFilters: hasFilters ? openFilterDrawer : undefined,
    });

    return (
        <main className="relative flex min-h-screen flex-col text-on-surface selection:bg-primary-container selection:text-on-primary-container">
            <Suspense fallback={null}>
                <ScreenshotParamsListener onChange={setIsScreenshotMode} />
            </Suspense>

            {/* Background: MD3 surface on <body>, a faint seed-tinted wash (globals.css), and shards and shapes drifting with the scroll. */}
            <div aria-hidden="true" className="brand-wash" />
            <BackgroundPattern />

            {/* Navbar */}
            {!immersiveMode && (
                <MainNavbar
                    onMenuToggle={handleMenuToggle}
                    isSearchOpen={isSearchOpen}
                    onSearchToggle={() => setIsSearchOpen(prev => !prev)}
                    onSearchClose={handleSearchClose}
                    onSearchNavigate={handleSearchNavigate}
                    isSettingsOpen={isSettingsOpen}
                    onSettingsToggle={() => setIsSettingsOpen(prev => !prev)}
                    onSettingsClose={() => setIsSettingsOpen(false)}
                    settingsRequestedTab={settingsRequestedTab}
                    onOpenReleaseNotes={handleOpenReleaseNotes}
                    onShortcutsHelpToggle={() => setIsShortcutsHelpOpen(prev => !prev)}
                />
            )}

            {/* Layout with Sidebar */}
            <div className={`relative flex flex-grow ${immersiveMode ? "" : isHomeRoute ? "pt-16" : "pt-[6.5rem] sm:pt-16"}`}>
                {/* Sidebar */}
                {!immersiveMode && (
                    <Sidebar
                        isOpen={effectiveSidebarOpen}
                        pending={!sidebarResolved}
                        onClose={handleSidebarClose}
                        isModal={!isMediumUp}
                        hasMounted={hasMounted}
                        disableKeyboardNavigation={isShortcutScopeLocked}
                    />
                )}

                {/* Main content area */}
                <div ref={pageContentRef} data-shortcut-page-root="true" className={`relative z-10 w-full min-w-0 flex-grow ${hasMounted ? RAIL_SHIFT_TRANSITION : ""} ${railOffsetClass}`}>
                    {children}
                </div>
            </div>

            {!immersiveMode && (
                <>
                    {/* Footer. Never the scroll anchor: content arriving above it must not carry the visitor
                        down with it (nor keep the load-more sentinel on screen, loading the whole list). */}
                    <div className={`relative z-[5] [overflow-anchor:none] ${hasMounted ? RAIL_SHIFT_TRANSITION : ""} ${railOffsetClass}`}>
                        <MainFooter onOpenReleaseNotes={handleOpenReleaseNotes} />
                    </div>

                    {/* Scroll To Top */}
                    <ScrollToTop />

                    {/* Filter sheet (single mount point for every page's filters) and its FAB entry point. */}
                    <FilterDrawer isSidebarOpen={effectiveSidebarOpen} />
                    <FilterTabHandle isSidebarOpen={effectiveSidebarOpen} />

                    {/* Keyboard Shortcuts Help */}
                    <KeyboardShortcutsHelp isOpen={isShortcutsHelpOpen} onClose={() => setIsShortcutsHelpOpen(false)} />

                    {/* v2.2 Release Announcement Modal */}
                    <ReleaseNotesModal
                        isOpen={isReleaseNotesOpen}
                        onClose={handleCloseReleaseNotes}
                        onNavigate={handleReleaseNotesNavigate}
                        onOpenAssetLineSettings={handleOpenAssetLineSettings}
                    />

                    {/* One-time prompt for visitors still on the retired in-browser Haruki OAuth2 binding. */}
                    <OAuthMigrationPrompt />

                    {/* Visit counter and dismissible community/support popups. */}
                    <CommunityPromoPrompt blocked={anyOverlayOpen || isFilterDrawerModal || isScreenshotMode || !releaseNotesCheckSettled} />
                </>
            )}
        </main>
    );
}
