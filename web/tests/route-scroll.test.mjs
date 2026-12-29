import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { JSDOM } from "jsdom";
import ts from "typescript";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The module keeps the session's navigation state, so every test gets a fresh one.
async function load(url, { entryType = "navigate", pageHeight = 5000 } = {}) {
    const dom = new JSDOM("<!doctype html><body></body>", { url, pretendToBeVisual: true });
    const { window } = dom;
    const state = { pageHeight, y: 0, scrolls: [] };
    Object.defineProperty(window.document.documentElement, "scrollHeight", { get: () => state.pageHeight });
    Object.defineProperty(window, "innerHeight", { value: 800 });
    Object.defineProperty(window, "scrollY", { get: () => state.y });
    window.scrollTo = ({ top }) => {
        state.y = Math.max(0, Math.min(top, state.pageHeight - 800));
        state.scrolls.push(state.y);
        window.dispatchEvent(new window.Event("scroll"));
    };
    for (const name of ["window", "document", "sessionStorage", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) globalThis[name] = name === "window" ? window : window[name]?.bind && !/^[A-Z]/.test(name) ? window[name].bind(window) : window[name];
    globalThis.CSS = { escape: (value) => value };
    globalThis.performance.getEntriesByType = () => [{ type: entryType }];
    const source = readFileSync(path.join(webRoot, "src/lib/route-scroll.ts"), "utf8")
        .replace(/import .*localized-path";/, 'const stripRouteLocale = (p) => p.replace(/^\\/(zh-cn|ja-jp)(?=\\/|$)/, "") || "/";');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    const module = await import(`data:text/javascript;base64,${Buffer.from(`${outputText}\n//${Math.random()}`).toString("base64")}`);
    const go = (pathname, how = "push") => {
        if (how === "pop") {
            window.history.replaceState({}, "", pathname);
            window.dispatchEvent(new window.PopStateEvent("popstate"));
        } else window.history.pushState({}, "", pathname);
        const returning = module.isReturningToRoute(pathname);
        module.commitRouteScroll(pathname);
        return returning;
    };
    module.commitRouteScroll(new URL(url).pathname);
    const stopTracking = module.trackRouteScroll();
    const scrollTo = (y) => window.scrollTo({ top: y });
    return { module, state, go, scrollTo, window, done: () => { stopTracking(); module.cancelRouteScrollRestore(); window.close(); } };
}

test("a new page opens at its top, and Back returns to where the visitor was", async () => {
    const t = await load("https://pjsk.moe/zh-cn/cards/");
    t.scrollTo(2400);
    assert.equal(t.go("/zh-cn/music/"), false);
    assert.equal(t.state.y, 0);
    t.scrollTo(900);
    assert.equal(t.go("/zh-cn/cards/", "pop"), true);
    assert.equal(t.state.y, 2400);
    t.done();
});

test("the menu opens a list from its top even if it was scrolled before", async () => {
    const t = await load("https://pjsk.moe/zh-cn/cards/");
    t.scrollTo(2400);
    t.go("/zh-cn/");
    assert.equal(t.go("/zh-cn/cards/"), false);
    assert.equal(t.state.y, 0);
    t.done();
});

test("a link from a page below counts as a return, from an unrelated page it does not", async () => {
    const t = await load("https://pjsk.moe/zh-cn/cards/");
    t.scrollTo(1500);
    t.go("/zh-cn/cards/12/");
    assert.equal(t.go("/zh-cn/cards/"), true);
    assert.equal(t.state.y, 1500);
    assert.equal(t.module.isReturnToParent("/cards", "/cards-other"), false);
    assert.equal(t.module.isReturnToParent("/", "/cards"), false);
    t.done();
});

test("a return waits until the page is tall enough, and the visitor scrolling cancels it", async () => {
    const t = await load("https://pjsk.moe/zh-cn/story/event/1/");
    t.scrollTo(3000);
    t.go("/zh-cn/music/");
    t.state.pageHeight = 900;
    t.go("/zh-cn/story/event/1/", "pop");
    assert.equal(t.state.y, 0);
    assert.equal(t.module.isRouteScrollRestoring(), true);
    t.state.pageHeight = 5000;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(t.state.y, 3000);

    t.go("/zh-cn/music/");
    t.state.pageHeight = 900;
    t.go("/zh-cn/story/event/1/", "pop");
    t.window.dispatchEvent(new t.window.Event("wheel"));
    t.state.pageHeight = 5000;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(t.module.isRouteScrollRestoring(), false);
    assert.equal(t.state.y, 0);
    t.done();
});

test("a position reached while the page still loads is held until its content is there", async () => {
    const t = await load("https://pjsk.moe/zh-cn/story/event/1/1/");
    t.scrollTo(300);
    t.go("/zh-cn/music/");
    const loader = t.window.document.body.appendChild(t.window.document.createElement("div"));
    loader.setAttribute("data-loading", "");
    t.state.pageHeight = 2000;
    t.go("/zh-cn/story/event/1/1/", "pop");
    assert.equal(t.state.y, 300);
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.equal(t.module.isRouteScrollRestoring(), true);
    // the content comes in, and the browser keeps the footer in view
    loader.remove();
    t.state.pageHeight = 18000;
    t.state.y = 17000;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(t.state.y, 300);
    await new Promise((resolve) => setTimeout(resolve, 800));
    assert.equal(t.module.isRouteScrollRestoring(), false);
    t.done();
});

test("Back that only closes an overlay is not a navigation", async () => {
    const t = await load("https://pjsk.moe/zh-cn/cards/");
    t.scrollTo(1200);
    t.window.dispatchEvent(new t.window.PopStateEvent("popstate"));
    assert.equal(t.go("/zh-cn/music/"), false);
    assert.equal(t.state.y, 0);
    t.done();
});

test("a reload returns, a fresh visit starts at the top", async () => {
    const first = await load("https://pjsk.moe/zh-cn/cards/");
    first.scrollTo(2000);
    first.window.dispatchEvent(new first.window.Event("pagehide"));
    const saved = first.window.sessionStorage.getItem("moesekai_route_scroll");
    first.done();
    assert.match(saved, /"\/cards",\{"y":2000\}/);
    const fresh = await load("https://pjsk.moe/zh-cn/cards/");
    assert.equal(fresh.module.isReturningToRoute("/zh-cn/cards/"), false);
    fresh.done();
    const reloaded = await load("https://pjsk.moe/zh-cn/cards/", { entryType: "reload" });
    assert.equal(reloaded.module.isReturningToRoute("/zh-cn/cards/"), true);
    reloaded.done();
});
