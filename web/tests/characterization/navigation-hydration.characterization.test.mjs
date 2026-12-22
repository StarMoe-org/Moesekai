import assert from "node:assert/strict";
import test from "node:test";

import { JSDOM } from "jsdom";
import React, { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import ts from "typescript";

import { importWebTypeScript, readWeb } from "./test-helpers.mjs";

const HYDRATION_ERROR_PATTERN = /hydrat|server rendered html|didn't match/i;
const TEST_ACCOUNT_STORAGE_KEY = "navigation-hydration-account";
const LocaleContext = React.createContext("zh-CN");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let moduleSequence = 0;

function stripImports(source) {
  return source
    .replace(/^"use client";\s*/u, "")
    .replace(/^import[\s\S]*?;\s*$/gmu, "");
}

async function importTsxComponent(relativePath, prelude, exportName = "default") {
  moduleSequence += 1;
  const transpiled = ts.transpileModule(
    `${prelude}\n${stripImports(readWeb(relativePath))}`,
    {
      compilerOptions: {
        jsx: ts.JsxEmit.React,
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: relativePath,
      reportDiagnostics: true,
    },
  );
  const diagnostics = transpiled.diagnostics ?? [];
  assert.deepEqual(
    diagnostics.filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error),
    [],
    `${relativePath} must transpile for the component hydration harness`,
  );

  const encoded = Buffer.from(
    `${transpiled.outputText}\n//# sourceURL=${relativePath}-${moduleSequence}.mjs`,
  ).toString("base64");
  const importedModule = await import(`data:text/javascript;base64,${encoded}`);
  assert.ok(importedModule[exportName], `${relativePath} must export ${exportName}`);
  return importedModule[exportName];
}

async function importLocalizedPath(routing) {
  const dependencyKey = "__moesekaiNavigationHydrationRouting";
  globalThis[dependencyKey] = routing;
  return importWebTypeScript("src/lib/localized-path.ts", [[
    'import { DEFAULT_ROUTE_LOCALE, isRouteLocale, type RouteLocale } from "@/lib/locale-routing";',
    `const { DEFAULT_ROUTE_LOCALE, isRouteLocale } = globalThis.${dependencyKey};\ntype RouteLocale = string;`,
  ]]);
}

let componentHarnessPromise;

async function getComponentHarness() {
  if (componentHarnessPromise) return componentHarnessPromise;

  componentHarnessPromise = (async () => {
    const routing = await importWebTypeScript("src/lib/locale-routing.ts");
    const localizedPath = await importLocalizedPath(routing);
    const dependencies = {
      React,
      LocaleContext,
      currentPathname: "/",
      navigationCalls: [],
      routing,
      localizedPath,
      getActiveAccount() {
        if (typeof window === "undefined") return null;
        const nickname = window.localStorage.getItem(TEST_ACCOUNT_STORAGE_KEY);
        return nickname ? { id: "test", gameId: "1", nickname } : null;
      },
      router: {
        back() {},
        push(href) {
          dependencies.navigationCalls.push({ method: "push", href });
        },
        replace(href) {
          dependencies.navigationCalls.push({ method: "replace", href });
        },
      },
    };
    globalThis.__moesekaiNavigationHydration = dependencies;

    const localizedLinkPrelude = `
      const dependencies = globalThis.__moesekaiNavigationHydration;
      const React = dependencies.React;
      const { useI18n, localizePath, Link, startNavigation } = dependencies;
    `;
    dependencies.useI18n = function useI18n() {
      const locale = React.useContext(LocaleContext);
      return {
        locale,
        routeLocale: routing.uiLocaleToRouteLocale(locale),
        t: (key) => key,
      };
    };
    Object.assign(dependencies, {
      startNavigation: () => {},
      usePendingPath: () => null,
      useOverlay: () => ({ overlayRef: { current: null }, onFocusCapture: () => {} }),
      modalOpen: false,
      isModalOpen: () => dependencies.modalOpen,
      useCloseWatcher: () => {},
    });
    dependencies.localizePath = localizedPath.localizePath;
    dependencies.Link = function LinkStub({ href, onClick, onNavigate: _onNavigate, children, prefetch, ...props }) {
      const resolvedHref = typeof href === "string" ? href : href.pathname ?? "";
      return React.createElement("a", {
        ...props,
        href: resolvedHref,
        "data-prefetch": prefetch === false ? "false" : prefetch === true ? "true" : "auto",
        onClick(event) {
          event.preventDefault();
          onClick?.(event);
        },
      }, children);
    };
    const LocalizedLink = await importTsxComponent(
      "src/components/LocalizedLink.tsx",
      localizedLinkPrelude,
    );

    const shortcutCombos = {
      "sidebar-focus-next": ["arrowdown"],
      "sidebar-focus-prev": ["arrowup"],
      "sidebar-open-focused": ["enter"],
      "close-overlay": ["escape"],
    };
    Object.assign(dependencies, {
      Image({ unoptimized: _unoptimized, ...props }) {
        return React.createElement("img", props);
      },
      LocalizedLink,
      usePathname: () => dependencies.currentPathname,
      useRouter: () => dependencies.router,
      localizePathForBrowser: localizedPath.localizePathForBrowser,
      stripRouteLocale: localizedPath.stripRouteLocale,
      ACCOUNTS_CHANGED_EVENT: "moesekai-accounts-changed",
      getCharacterIconUrl: () => "/avatar.webp",
      getTopCharacterId: () => 21,
      getCachedAvatarUrl: () => null,
      useCardThumbnail: () => null,
      useTheme: () => ({ assetSource: "main" }),
      NAV_ITEM_LABEL_KEYS: {},
      LYRICS_ENTRY_VISIBLE: false,
      getShortcutById: (id) => ({ combos: shortcutCombos[id] ?? [] }),
      isEditableEventTarget: () => false,
      isKeyboardEventComposing: () => false,
      matchesShortcutCombo: (event, combo) => event.key.toLowerCase() === combo[0],
      parseShortcutCombos: (combos) => combos.map((combo) => [combo]),
    });
    // Load the real MD3 primitives: their active semantics and prefetch defaults
    // are part of the navigation contract, so a permissive stub would hide bugs.
    const icons = await importWebTypeScript("src/components/md3/icons.generated.ts");
    Object.assign(dependencies, icons, await importWebTypeScript("src/components/md3/cn.ts"));
    const md3Prelude = `
      const dependencies = globalThis.__moesekaiNavigationHydration;
      const React = dependencies.React;
      const { cn, withOverrides, LocalizedLink } = dependencies;
    `;
    dependencies.Icon = await importTsxComponent("src/components/md3/Icon.tsx", md3Prelude, "Icon");
    const md3IconPrelude = `${md3Prelude}\nconst Icon = dependencies.Icon;`;
    dependencies.IconButton = await importTsxComponent("src/components/md3/Button.tsx", md3IconPrelude, "IconButton");
    dependencies.NavigationDrawerItem = await importTsxComponent("src/components/md3/Navigation.tsx", md3IconPrelude, "NavigationDrawerItem");

    // The drawer's groups and the user's saved order are real modules: their
    // server snapshot decides what the server renders, so stubs would hide drift.
    const orderedPreferences = await importWebTypeScript("src/lib/ordered-preferences.ts");
    dependencies.mergeSavedOrder = orderedPreferences.mergeSavedOrder;
    Object.assign(dependencies, await importWebTypeScript("src/lib/sidebar-order.ts", [[
      'import { mergeSavedOrder } from "@/lib/ordered-preferences";',
      "const { mergeSavedOrder } = globalThis.__moesekaiNavigationHydration;",
    ]]));
    const navigationGroupsPrelude = `
      const dependencies = globalThis.__moesekaiNavigationHydration;
      const { LYRICS_ENTRY_VISIBLE, ${Object.keys(icons).join(", ")} } = dependencies;
    `;
    dependencies.navigationGroups = await importTsxComponent("src/components/navigation-groups.ts", navigationGroupsPrelude, "navigationGroups");
    dependencies.SIDEBAR_GROUP_LABEL_KEYS = await importTsxComponent("src/components/navigation-groups.ts", navigationGroupsPrelude, "SIDEBAR_GROUP_LABEL_KEYS");
    dependencies.AccountCenter = () => null;

    const sidebarPrelude = `
      const dependencies = globalThis.__moesekaiNavigationHydration;
      const React = dependencies.React;
      const { useState, useEffect, useRef, useMemo, useSyncExternalStore } = React;
      const Image = dependencies.Image;
      const Link = dependencies.LocalizedLink;
      const {
        usePathname, useRouter, localizePathForBrowser, stripRouteLocale,
        ACCOUNTS_CHANGED_EVENT, getActiveAccount, getCharacterIconUrl,
        getTopCharacterId, getCachedAvatarUrl, useCardThumbnail, useTheme,
        useI18n, NAV_ITEM_LABEL_KEYS, LYRICS_ENTRY_VISIBLE, getShortcutById, isEditableEventTarget,
        isKeyboardEventComposing, matchesShortcutCombo, parseShortcutCombos,
        Icon, IconButton, NavigationDrawerItem, cn, ${Object.keys(icons).join(", ")},
        AccountCenter, navigationGroups, SIDEBAR_GROUP_LABEL_KEYS,
        applySidebarOrder, getServerSidebarOrder, readSidebarOrder, subscribeSidebarOrder,
        usePendingPath, useOverlay, isModalOpen, useCloseWatcher,
      } = dependencies;
    `;
    const Sidebar = await importTsxComponent("src/components/Sidebar.tsx", sidebarPrelude);

    Object.assign(dependencies, {
      Sidebar,
      useSearchParams: () => ({ get: () => null }),
      MainNavbar: () => null,
      MainFooter: () => null,
      SekaiLoader: () => null,
      commitRouteScroll: () => {},
      trackRouteScroll: () => () => {},
      endNavigation: () => {},
      ScrollToTop: () => null,
      FilterDrawer: () => null,
      FilterTabHandle: () => null,
      FilterDrawerGuide: () => null,
      BackgroundPattern: () => null,
      KeyboardShortcutsHelp: () => null,
      useKeyboardShortcuts: () => {},
      usePageListShortcuts: () => {},
      useMainLayoutTheme: () => ({
        useTrainedThumbnail: false,
        setUseTrainedThumbnail: () => {},
        backgroundAnimationBudget: "off",
      }),
      useQuickFilterContext: () => ({
        hasFilters: false,
        isOpen: false,
        isDocked: false,
        close: () => {},
      }),
      useMediaQuery: (_query, serverFallback = false) => serverFallback,
      OAuthMigrationPrompt: () => null,
      CommunityPromoPrompt: () => null,
      ReleaseNotesModal: () => null,
      hasSeenReleaseNotes: () => true,
      markReleaseNotesSeen: () => {},
      getAccounts: () => [],
    });
    const appShellPrelude = `
      const dependencies = globalThis.__moesekaiNavigationHydration;
      const React = dependencies.React;
      const { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, useContext, createContext, Suspense } = React;
      const { usePathname, useRouter, useSearchParams, MainNavbar, Sidebar, MainFooter, SekaiLoader, commitRouteScroll, trackRouteScroll, startNavigation, endNavigation,
        ScrollToTop, FilterDrawer, FilterTabHandle, FilterDrawerGuide, BackgroundPattern,
        KeyboardShortcutsHelp, useKeyboardShortcuts, usePageListShortcuts,
        localizePathForBrowser, stripRouteLocale, OAuthMigrationPrompt, CommunityPromoPrompt,
        ReleaseNotesModal, hasSeenReleaseNotes, markReleaseNotesSeen, getAccounts } = dependencies;
      const useTheme = dependencies.useMainLayoutTheme;
      const useQuickFilterContext = dependencies.useQuickFilterContext;
      const useMediaQuery = dependencies.useMediaQuery;
    `;
    const AppShell = await importTsxComponent("src/components/AppShell.tsx", appShellPrelude);

    return { dependencies, LocalizedLink, AppShell, Sidebar };
  })();

  return componentHarnessPromise;
}

function clearDomGlobals() {
  for (const key of [
    "window",
    "document",
    "navigator",
    "screen",
    "HTMLElement",
    "Node",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "StorageEvent",
    "localStorage",
    "sessionStorage",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ]) {
    delete globalThis[key];
  }
}

function installDom(url, width = 1280) {
  const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>", { url });
  const { window } = dom;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window.screen, "width", { configurable: true, value: width });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(Date.now()), 0);
  window.cancelAnimationFrame = (handle) => window.clearTimeout(handle);

  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    screen: window.screen,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    Event: window.Event,
    MouseEvent: window.MouseEvent,
    KeyboardEvent: window.KeyboardEvent,
    StorageEvent: window.StorageEvent,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
  });
  return dom;
}

function localeProvider(locale, child) {
  return React.createElement(LocaleContext.Provider, { value: locale }, child);
}

function captureHydrationErrors() {
  const consoleErrors = [];
  const recoverableErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    consoleErrors.push(args);
  };
  return {
    consoleErrors,
    recoverableErrors,
    restore() {
      console.error = originalConsoleError;
    },
    assertNone(label) {
      const hydrationConsoleErrors = consoleErrors.filter((args) =>
        HYDRATION_ERROR_PATTERN.test(args.map(String).join(" ")),
      );
      assert.deepEqual(hydrationConsoleErrors, [], `${label} logged hydration errors`);
      assert.deepEqual(recoverableErrors, [], `${label} reported recoverable hydration errors`);
    },
  };
}

function sidebarSnapshot(container) {
  const home = container.querySelector('aside a[data-nav-index="0"]');
  const cards = container.querySelector('aside a[data-nav-index="1"]');
  assert.ok(home);
  assert.ok(cards);
  return {
    homeHref: home.getAttribute("href"),
    homeClass: home.getAttribute("class"),
    homeCurrent: home.getAttribute("aria-current"),
    cardsHref: cards.getAttribute("href"),
    cardsClass: cards.getAttribute("class"),
    cardsCurrent: cards.getAttribute("aria-current"),
  };
}

async function hydrate(element, container, capture) {
  let root;
  await act(async () => {
    root = hydrateRoot(container, element, {
      onRecoverableError(error) {
        capture.recoverableErrors.push(error);
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
  });
  return root;
}

async function unmount(root, dom, capture) {
  await act(async () => root.unmount());
  capture.restore();
  dom.window.close();
  clearDomGlobals();
}

test("LocalizedLink and Sidebar hydrate rewritten root and nested routes without byte drift", async (t) => {
  const { dependencies, Sidebar } = await getComponentHarness();
  const scenarios = [
    { routeLocale: "zh-cn", uiLocale: "zh-CN", internalPath: "/", publicPath: "/zh-cn/", active: "home" },
    { routeLocale: "en-us", uiLocale: "en-US", internalPath: "/", publicPath: "/en-us/", active: "home" },
    { routeLocale: "zh-cn", uiLocale: "zh-CN", internalPath: "/cards/", publicPath: "/zh-cn/cards/", active: "cards" },
    { routeLocale: "en-us", uiLocale: "en-US", internalPath: "/cards/", publicPath: "/en-us/cards/", active: "cards" },
  ];

  for (const scenario of scenarios) {
    await t.test(scenario.publicPath, async () => {
      clearDomGlobals();
      dependencies.currentPathname = scenario.internalPath;
      const element = localeProvider(
        scenario.uiLocale,
        React.createElement(Sidebar, { isOpen: true, onClose: () => {}, hasMounted: true }),
      );
      const serverHtml = renderToString(element);

      const dom = installDom(`https://pjsk.moe${scenario.publicPath}`);
      const container = document.getElementById("root");
      container.innerHTML = serverHtml;
      const beforeHydration = sidebarSnapshot(container);
      const serverHome = container.querySelector('aside a[data-nav-index="0"]');
      const serverCards = container.querySelector('aside a[data-nav-index="1"]');
      assert.equal(beforeHydration.homeHref, `/${scenario.routeLocale}/`);
      assert.equal(beforeHydration.cardsHref, `/${scenario.routeLocale}/cards`);
      assert.equal(beforeHydration.homeCurrent, scenario.active === "home" ? "page" : null);
      assert.equal(beforeHydration.cardsCurrent, scenario.active === "cards" ? "page" : null);
      assert.equal(container.querySelectorAll('aside a[aria-current="page"]').length, 1);
      assert.equal(beforeHydration.homeClass.includes("glass-selected"), scenario.active === "home");
      assert.equal(beforeHydration.cardsClass.includes("glass-selected"), scenario.active === "cards");

      dependencies.currentPathname = scenario.publicPath;
      const capture = captureHydrationErrors();
      const root = await hydrate(element, container, capture);
      assert.deepEqual(sidebarSnapshot(container), beforeHydration);
      assert.ok(container.querySelector('aside a[data-nav-index="0"]') === serverHome, "hydration must retain the SSR home anchor");
      assert.ok(container.querySelector('aside a[data-nav-index="1"]') === serverCards, "hydration must retain the SSR cards anchor");
      capture.assertNone(scenario.publicPath);
      await unmount(root, dom, capture);
    });
  }
});

test("Sidebar links opt out of automatic RSC prefetch without changing localized navigation", async () => {
  const { dependencies, LocalizedLink, Sidebar } = await getComponentHarness();
  clearDomGlobals();
  dependencies.currentPathname = "/cards/";
  for (const [uiLocale, routeLocale] of [["zh-CN", "zh-cn"], ["en-US", "en-us"]]) {
    const element = localeProvider(uiLocale, React.createElement(React.Fragment, null,
      React.createElement(Sidebar, { isOpen: true, onClose: () => {}, hasMounted: true }),
      React.createElement(LocalizedLink, { href: "/music", "data-ordinary-link": true }, "ordinary link"),
    ));
    const dom = new JSDOM(renderToString(element));
    try {
      const links = [...dom.window.document.querySelectorAll("aside a")];
      assert.ok(links.length > 3, "the expanded drawer must include grouped navigation and the account link");
      for (const link of links) {
        const href = link.getAttribute("href");
        assert.ok(href.startsWith(`/${routeLocale}/`), `${href} must retain the route locale`);
        assert.equal(link.dataset.prefetch, "false", `${href} must not automatically prefetch RSC data`);
      }
      assert.ok(links.some((link) => link.getAttribute("href") === `/${routeLocale}/cards`));
      assert.ok(links.some((link) => link.getAttribute("href") === `/${routeLocale}/profile`));
      const ordinaryLink = dom.window.document.querySelector("a[data-ordinary-link]");
      assert.equal(ordinaryLink.getAttribute("href"), `/${routeLocale}/music`);
      assert.equal(ordinaryLink.dataset.prefetch, "auto", "LocalizedLink must not globally disable prefetch");
    } finally {
      dom.window.close();
    }
  }
});

test("a saved sidebar order applies after hydration and keyboard order follows it", async () => {
  const { dependencies, Sidebar } = await getComponentHarness();
  clearDomGlobals();
  dependencies.currentPathname = "/";
  dependencies.navigationCalls.length = 0;
  const element = localeProvider(
    "zh-CN",
    React.createElement(Sidebar, { isOpen: true, onClose: () => {}, hasMounted: true }),
  );
  const serverHtml = renderToString(element);
  const dom = installDom("https://pjsk.moe/zh-cn/");
  localStorage.setItem("sidebar_order", JSON.stringify({
    groups: ["tools", "database", "retired-group"],
    items: { database: ["musicList", "cards", "retired-page"] },
  }));
  localStorage.setItem("sidebar_groups", JSON.stringify({ database: true }));
  const container = document.getElementById("root");
  container.innerHTML = serverHtml;
  dependencies.currentPathname = "/zh-cn/";
  const capture = captureHydrationErrors();
  const root = await hydrate(element, container, capture);

  const groupLabels = [...container.querySelectorAll("aside nav > div > button")].map((button) => button.textContent);
  assert.deepEqual(groupLabels, [
    "layout.nav.groups.tools",
    "layout.nav.groups.database",
    "layout.nav.groups.activity",
    "layout.nav.groups.story",
    "layout.nav.groups.community",
    "layout.nav.groups.games",
    "layout.nav.groups.personal",
  ], "saved groups lead and the rest keep their default order");

  // Off the nav (home), the first group in the user's order opens; database is open by choice.
  const indexed = [...container.querySelectorAll("aside a[data-nav-index]")]
    .sort((a, b) => Number(a.dataset.navIndex) - Number(b.dataset.navIndex))
    .map((anchor) => anchor.getAttribute("href"));
  assert.equal(indexed[1], "/zh-cn/asset-viewer");
  const databaseStart = indexed.indexOf("/zh-cn/music");
  assert.ok(databaseStart > 1, "the database group follows the tools group");
  assert.deepEqual(indexed.slice(databaseStart, databaseStart + 3), ["/zh-cn/music", "/zh-cn/cards", "/zh-cn/music/meta"]);

  await act(async () => {
    localStorage.removeItem("sidebar_order");
    window.dispatchEvent(new StorageEvent("storage", { key: "sidebar_order" }));
  });
  assert.equal(
    container.querySelector("aside nav > div > button").textContent,
    "layout.nav.groups.database",
    "clearing the saved order in another tab restores the default order",
  );
  capture.assertNone("saved sidebar order");
  await unmount(root, dom, capture);
});

test("post-hydration storage, keyboard navigation, and mobile close remain interactive", async () => {
  const { dependencies, Sidebar } = await getComponentHarness();
  clearDomGlobals();
  dependencies.currentPathname = "/";
  dependencies.navigationCalls.length = 0;
  const element = localeProvider(
    "zh-CN",
    React.createElement(Sidebar, { isOpen: true, onClose: () => {}, hasMounted: true }),
  );
  const serverHtml = renderToString(element);
  const dom = installDom("https://pjsk.moe/zh-cn/");
  const container = document.getElementById("root");
  container.innerHTML = serverHtml;
  dependencies.currentPathname = "/zh-cn/";
  const capture = captureHydrationErrors();
  const root = await hydrate(element, container, capture);

  dependencies.modalOpen = true;
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  assert.doesNotMatch(container.querySelector('a[data-nav-index="0"]').className, /ring-2/, "arrow keys belong to an open dialog");
  dependencies.modalOpen = false;
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  assert.match(container.querySelector('a[data-nav-index="0"]').className, /ring-2/);
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  assert.ok(container.querySelector('a[data-nav-index="1"]').classList.contains("ring-2"), "ArrowDown must highlight the cards anchor itself");
  assert.ok(!container.querySelector('a[data-nav-index="0"]').classList.contains("ring-2"), "keyboard highlight must leave the previous anchor");
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  assert.deepEqual(dependencies.navigationCalls.at(-1), { method: "push", href: "/zh-cn/cards" });

  capture.assertNone("desktop interactions");
  await unmount(root, dom, capture);

  let mobileCloseCount = 0;
  dependencies.currentPathname = "/cards/";
  const mobileElement = localeProvider(
    "en-US",
    React.createElement(Sidebar, {
      isOpen: true,
      onClose: () => { mobileCloseCount += 1; },
      hasMounted: true,
    }),
  );
  const mobileServerHtml = renderToString(mobileElement);
  const mobileDom = installDom("https://pjsk.moe/en-us/cards/", 390);
  const mobileContainer = document.getElementById("root");
  mobileContainer.innerHTML = mobileServerHtml;
  dependencies.currentPathname = "/en-us/cards/";
  const mobileCapture = captureHydrationErrors();
  const mobileRoot = await hydrate(mobileElement, mobileContainer, mobileCapture);
  await act(async () => {
    mobileContainer.querySelector('a[data-nav-index="1"]').dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
  assert.equal(mobileCloseCount, 1);
  mobileCapture.assertNone("mobile navigation");
  await unmount(mobileRoot, mobileDom, mobileCapture);
});

test("AppShell restores the saved sidebar preference only after hydration", async () => {
  const { dependencies, AppShell } = await getComponentHarness();
  clearDomGlobals();
  dependencies.currentPathname = "/";
  const element = localeProvider(
    "zh-CN",
    React.createElement(AppShell, null, React.createElement("div", null, "content")),
  );
  const serverHtml = renderToString(element);
  const dom = installDom("https://pjsk.moe/zh-cn/");
  sessionStorage.setItem("sidebar_open", "true");
  const container = document.getElementById("root");
  container.innerHTML = serverHtml;
  // Until AppShell resolves the preference, the drawer is "pending": globals.css keeps it offscreen unless
  // the head script marked html[data-sidebar="open"] (wide screens), so the server HTML never shows it open.
  assert.ok(container.querySelector("aside").classList.contains("sidebar-pending"), "SSR drawer must start pending (offscreen by CSS) before restoring storage");
  assert.doesNotMatch(container.querySelector("aside").className, /translate-x-0/);
  assert.doesNotMatch(container.querySelector("aside").className, /transition-transform/);

  dependencies.currentPathname = "/zh-cn/";
  const capture = captureHydrationErrors();
  const root = await hydrate(element, container, capture);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.match(container.querySelector("aside").className, /translate-x-0/);
  assert.match(container.querySelector("aside").className, /transition-transform/);
  capture.assertNone("saved sidebar preference");
  await unmount(root, dom, capture);
});

test("AppShell keeps the chrome mounted when the page changes", async () => {
  const { dependencies, AppShell } = await getComponentHarness();
  clearDomGlobals();
  dependencies.currentPathname = "/cards/";
  const page = (name) => localeProvider(
    "zh-CN",
    React.createElement(AppShell, null, React.createElement("div", { id: "page" }, name)),
  );
  const dom = installDom("https://pjsk.moe/cards/");
  const root = document.getElementById("root");
  root.innerHTML = renderToString(page("cards"));
  const capture = captureHydrationErrors();
  const reactRoot = await hydrate(page("cards"), root, capture);
  const aside = root.querySelector("aside");
  assert.ok(aside, "the chrome renders the navigation drawer");

  dependencies.currentPathname = "/music/";
  await act(async () => {
    reactRoot.render(page("music"));
    await new Promise((resolve) => setImmediate(resolve));
  });
  assert.equal(root.querySelector("#page").textContent, "music");
  assert.equal(root.querySelector("aside"), aside, "navigating must not remount the navigation drawer");
  capture.assertNone("page change inside the shell");
  await unmount(reactRoot, dom, capture);
});

test("AppShell leaves bare routes without chrome", async () => {
  const { dependencies, AppShell } = await getComponentHarness();
  clearDomGlobals();
  for (const pathname of ["/leave/", "/zh-cn/blank/", "/guess-who/multiplayer/"]) {
    dependencies.currentPathname = pathname;
    const html = renderToString(localeProvider(
      "zh-CN",
      React.createElement(AppShell, null, React.createElement("div", { id: "page" }, "bare")),
    ));
    assert.doesNotMatch(html, /<aside|<header/, `${pathname} renders without the app chrome`);
    assert.match(html, /id="page"/);
  }
  dependencies.currentPathname = "/";
});

test("Enter on a focused button or link is left to the browser, and opens the current list item elsewhere", async () => {
  await getComponentHarness();
  clearDomGlobals();
  globalThis.__moesekaiNavigationHydration.shortcuts = await importWebTypeScript("src/lib/shortcuts.ts");
  const usePageListShortcuts = await importTsxComponent("src/hooks/usePageListShortcuts.ts", `
    const { useCallback, useEffect, useRef } = globalThis.__moesekaiNavigationHydration.React;
    const { getShortcutById, isEditableEventTarget, isKeyboardEventComposing, matchesShortcutCombo, parseShortcutCombos } = globalThis.__moesekaiNavigationHydration.shortcuts;
    const FILTER_DRAWER_ID = "filter-drawer";
  `, "usePageListShortcuts");
  function Page() {
    const [rootRef] = React.useState(() => ({ current: null }));
    usePageListShortcuts({ rootRef });
    return React.createElement("div", { ref: rootRef },
      React.createElement("button", { type: "button" }, React.createElement("span", null, "Open")),
      React.createElement("a", { href: "/zh-cn/cards/" }, "Cards"));
  }
  const element = React.createElement(Page);
  const serverHtml = renderToString(element);
  const dom = installDom("https://pjsk.moe/zh-cn/");
  const container = document.getElementById("root");
  container.innerHTML = serverHtml;
  const capture = captureHydrationErrors();
  const root = await hydrate(element, container, capture);
  const pressEnter = (target) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(pressEnter(container.querySelector("button")), false, "a button presses itself");
  assert.equal(pressEnter(container.querySelector("a")), false, "a link opens itself");
  assert.equal(pressEnter(document.body), true, "elsewhere Enter opens the current item");
  await unmount(root, dom, capture);
});
