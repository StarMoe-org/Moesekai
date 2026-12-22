import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";

import "./globals.css";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { I18nProvider } from "@/contexts/I18nContext";
import { MasterDataProvider } from "@/contexts/MasterDataContext";
import { TranslationProvider } from "@/contexts/TranslationContext";
import { QuickFilterProvider } from "@/contexts/QuickFilterContext";
import { BreadcrumbProvider } from "@/contexts/BreadcrumbContext";
import AppShell from "@/components/AppShell";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import { DEFAULT_THEME_SEED_ID, THEME_SEED_COLORS } from "@/lib/theme-seeds";
import { MD3_DEFAULT_SURFACE } from "@/styles/md3-default-surface.generated";
import "@fontsource-variable/roboto-flex/wght.css";
import {
  COLOR_SCHEME_STORAGE_KEY,
  DARK_MEDIA_QUERY,
  THEME_CHAR_STORAGE_KEY,
} from "@/lib/colorScheme";
import {
  ADSENSE_SCRIPT_ID,
  ADSENSE_SCRIPT_SRC,
  ADS_FEATURE_ENABLED,
  DEFAULT_SHOW_ADS,
  SHOW_ADS_STORAGE_KEY,
} from "@/lib/ads";
import { generateRootMetadata, getSiteBaseUrl } from "@/lib/seo-metadata";
import { generateRootJsonLd, generateSiteNavigationItemListJsonLd } from "@/lib/structured-data";
import GoogleTagBootstrap from "@/components/GoogleTagBootstrap";
import { TRANSLATION_ORIGIN } from "@/lib/translations";
import RootHeadScripts from "@/components/RootHeadScripts";
import {
  SUPPORTED_UI_LOCALES,
  UI_LOCALE_HTML_LANG,
  UI_LOCALE_STORAGE_KEY,
  resolveAcceptLanguageUiLocale,
  resolveUiLocale,
} from "@/lib/i18n";
import { BACKGROUND_ANIMATION_BUDGET_STORAGE_KEY } from "@/lib/backgroundAnimation";
import { isRouteLocale, routeLocaleToUiLocale, SUPPORTED_ROUTE_LOCALES } from "@/lib/locale-routing";
import { buildGoogleTagBootstrapScript } from "@/lib/googleTag";
import { HOME_LAYOUT_CSS_SOURCE, HOME_LAYOUT_STYLE_ID } from "@/lib/home-layout";
import { serializeJsonLd } from "@/lib/json-ld";

const ROUTE_LOCALE_HEADER = "x-moesekai-route-locale";

const SITE_BASE_URL = getSiteBaseUrl();
const googleTagScript = buildGoogleTagBootstrapScript();

export async function generateMetadata(): Promise<Metadata> {
  return generateRootMetadata();
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    // MD3 surface of the default seed (Miku) in light / dark.
    { media: "(prefers-color-scheme: light)", color: MD3_DEFAULT_SURFACE.light },
    { media: "(prefers-color-scheme: dark)", color: MD3_DEFAULT_SURFACE.dark },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const routeLocaleHeader = requestHeaders.get(ROUTE_LOCALE_HEADER);
  const routeLocale = isRouteLocale(routeLocaleHeader) ? routeLocaleHeader : undefined;
  const initialUiLocale = routeLocale
    ? routeLocaleToUiLocale(routeLocale)
    : resolveUiLocale(cookieStore.get(UI_LOCALE_STORAGE_KEY)?.value) ??
      resolveAcceptLanguageUiLocale(requestHeaders.get("accept-language"));
  const jsonLd = generateRootJsonLd(SITE_BASE_URL, initialUiLocale);
  const navigationJsonLd = generateSiteNavigationItemListJsonLd(SITE_BASE_URL, initialUiLocale);
  const supportedUiLocales = JSON.stringify(SUPPORTED_UI_LOCALES);
  // Inline script to apply theme color before React hydration
  const themeScript = `
    (function() {
      var routeSegments = window.location.pathname.split('/').filter(Boolean);
      var pageSegment = ${JSON.stringify(SUPPORTED_ROUTE_LOCALES)}.indexOf((routeSegments[0] || '').toLowerCase()) >= 0 ? routeSegments[1] : routeSegments[0];
      document.documentElement.dataset.legacyGame = ['guess-who', 'guess-jacket', 'goods-gacha'].indexOf(pageSegment) >= 0 ? 'true' : 'false';
      var adsFeatureEnabled = ${ADS_FEATURE_ENABLED ? "true" : "false"};
      var showAds = ${DEFAULT_SHOW_ADS ? "true" : "false"};

      if (adsFeatureEnabled) {
        try {
          var savedShowAds = localStorage.getItem('${SHOW_ADS_STORAGE_KEY}');
          if (savedShowAds === 'true') showAds = true;
          if (savedShowAds === 'false') showAds = false;
        } catch (e) {}
      } else {
        showAds = false;
      }

      document.documentElement.dataset.showAds = showAds ? 'true' : 'false';

      // Failed images get data-failed for the broken-image tile (globals.css); a later load clears it.
      document.addEventListener('error', function(event) {
        var target = event.target;
        if (target && target.tagName === 'IMG') target.setAttribute('data-failed', '');
      }, true);
      document.addEventListener('load', function(event) {
        var target = event.target;
        if (target && target.tagName === 'IMG' && target.hasAttribute('data-failed')) target.removeAttribute('data-failed');
      }, true);

      try {
        var savedBackgroundAnimationBudget = localStorage.getItem('${BACKGROUND_ANIMATION_BUDGET_STORAGE_KEY}');
        var backgroundAnimationBudget = savedBackgroundAnimationBudget === 'off' ? 'off' : 'on';
        document.documentElement.dataset.backgroundAnimation = backgroundAnimationBudget;
      } catch (e) {
        document.documentElement.dataset.backgroundAnimation = 'on';
      }

      // Navigation rail state before paint, with the same rule as AppShell, so the
      // docked rail and the content margin are in place from the first frame
      // (globals.css .shell-rail-pending / .sidebar-pending) instead of opening
      // after hydration and shifting the page.
      try {
        var sidebarOpen;
        if (new URLSearchParams(window.location.search).get('mode') === 'screenshot') {
          sidebarOpen = false;
        } else {
          var savedSidebarOpen = sessionStorage.getItem('sidebar_open');
          sidebarOpen = savedSidebarOpen !== 'false' && window.innerWidth >= 768 && screen.width >= 768;
        }
        document.documentElement.dataset.sidebar = sidebarOpen ? 'open' : 'closed';
        if (localStorage.getItem('sidebar_groups') !== null || localStorage.getItem('sidebar_order') !== null) {
          document.documentElement.dataset.sidebarPrefs = 'true';
        }
      } catch (e) {}

      // The card list's desktop view (URL ?view= first, then the saved choice), so its
      // loading skeleton has the right shape before hydration (CardGrid "auto").
      if (pageSegment === 'cards' && routeSegments.length <= 2) {
        try {
          var cardsView = new URLSearchParams(window.location.search).get('view') || localStorage.getItem('cards_view_mode_desktop');
          if (cardsView === 'grid' || cardsView === 'table' || cardsView === 'list') {
            document.documentElement.dataset.cardsView = 'grid';
          }
        } catch (e) {}
      }

      // The home page in the visitor's own order from the first paint; the page removes this
      // once it has rendered that order itself.
      if (!pageSegment) {
        try {
          var homeLayoutCss = (${HOME_LAYOUT_CSS_SOURCE})(localStorage);
          if (homeLayoutCss) {
            var homeLayoutStyle = document.createElement('style');
            homeLayoutStyle.id = '${HOME_LAYOUT_STYLE_ID}';
            homeLayoutStyle.textContent = homeLayoutCss;
            document.head.appendChild(homeLayoutStyle);
          }
        } catch (e) {}
      }

      if (showAds && !document.getElementById('${ADSENSE_SCRIPT_ID}')) {
        var adsenseScript = document.createElement('script');
        adsenseScript.id = '${ADSENSE_SCRIPT_ID}';
        adsenseScript.async = true;
        adsenseScript.crossOrigin = 'anonymous';
        adsenseScript.src = '${ADSENSE_SCRIPT_SRC}';
        document.head.appendChild(adsenseScript);
      }

      try {
        var savedColorSchemePreference = localStorage.getItem('${COLOR_SCHEME_STORAGE_KEY}');
        var colorSchemePreference =
          savedColorSchemePreference === 'light' ||
          savedColorSchemePreference === 'dark' ||
          savedColorSchemePreference === 'system'
            ? savedColorSchemePreference
            : 'system';
        var prefersDark = window.matchMedia('${DARK_MEDIA_QUERY}').matches;
        var resolvedColorScheme =
          colorSchemePreference === 'system'
            ? (prefersDark ? 'dark' : 'light')
            : colorSchemePreference;

        document.documentElement.dataset.theme = resolvedColorScheme;
        document.documentElement.dataset.themePreference = colorSchemePreference;
        document.documentElement.style.colorScheme = resolvedColorScheme;
        document.documentElement.classList.toggle('dark', resolvedColorScheme === 'dark');

        // The status bar follows the theme chosen on the site, not only the system's: the first
        // matching theme-color wins, so this one goes ahead of Next's.
        var themeColorMeta = document.createElement('meta');
        themeColorMeta.id = 'site-theme-color';
        themeColorMeta.name = 'theme-color';
        themeColorMeta.content = ${JSON.stringify(MD3_DEFAULT_SURFACE)}[resolvedColorScheme];
        document.head.insertBefore(themeColorMeta, document.head.firstChild);

        // MD3 Dynamic Color: palettes are pre-generated per seed in md3-schemes.css,
        // so only the seed id needs to be applied before paint.
        var themeSeedIds = ${JSON.stringify(Object.keys(THEME_SEED_COLORS))};
        var savedCharId = localStorage.getItem('${THEME_CHAR_STORAGE_KEY}');
        if (savedCharId && themeSeedIds.indexOf(savedCharId) !== -1) {
          document.documentElement.dataset.seed = savedCharId;
        }
      } catch(e) {}

      try {
        var supportedUiLocales = ${supportedUiLocales};
        var routeUiLocale = ${routeLocale ? `'${initialUiLocale}'` : "null"};
        var savedUiLocale = routeUiLocale ? null : localStorage.getItem('${UI_LOCALE_STORAGE_KEY}');
        var browserUiLocales = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
        var localeCandidates = routeUiLocale ? [routeUiLocale] : (savedUiLocale ? [savedUiLocale] : browserUiLocales);
        var resolvedUiLocale = '${initialUiLocale}';
        for (var i = 0; i < localeCandidates.length; i++) {
          var normalizedUiLocale = String(localeCandidates[i] || '').toLowerCase();
          var matchedUiLocale = supportedUiLocales.find(function(locale) {
            return normalizedUiLocale === locale.toLowerCase() || normalizedUiLocale.split('-')[0] === locale.toLowerCase().split('-')[0];
          });
          if (matchedUiLocale) {
            resolvedUiLocale = matchedUiLocale;
            break;
          }
        }
        document.documentElement.lang = resolvedUiLocale;
        document.documentElement.dataset.uiLocale = resolvedUiLocale;
      } catch (e) {}
    })();
  `;
  return (
    <html
      lang={UI_LOCALE_HTML_LANG[initialUiLocale]}
      data-ui-locale={initialUiLocale}
      data-seed={DEFAULT_THEME_SEED_ID}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        {/* Nearly every page asks these two for its data as soon as it runs. */}
        <link rel="preconnect" href="https://metadata.pjsk.moe" crossOrigin="anonymous" />
        <link rel="preconnect" href={new URL(TRANSLATION_ORIGIN).origin} crossOrigin="anonymous" />
        <RootHeadScripts
          themeScript={themeScript}
          websiteJsonLd={serializeJsonLd(jsonLd.website)}
          videoGameJsonLd={serializeJsonLd(jsonLd.videoGame)}
          navigationJsonLd={serializeJsonLd(navigationJsonLd)}
          googleTagScript={googleTagScript}
        />
      </head>
      <body className="font-sans">
        <ThemeProvider>
          <I18nProvider initialLocale={initialUiLocale} routeLocale={routeLocale}>
            <MasterDataProvider>
              <TranslationProvider>
                <QuickFilterProvider>
                  <BreadcrumbProvider>
                    {/* The chrome stays mounted across navigations; only the page inside it changes. */}
                    <AppShell>{children}</AppShell>
                  </BreadcrumbProvider>
                </QuickFilterProvider>
              </TranslationProvider>
            </MasterDataProvider>
          </I18nProvider>
        </ThemeProvider>
        <GoogleTagBootstrap />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
