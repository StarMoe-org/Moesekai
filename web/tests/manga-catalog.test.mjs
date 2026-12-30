import assert from "node:assert/strict";
import test from "node:test";

import { importWebTypeScript } from "./characterization/test-helpers.mjs";

const { buildMangaCatalog, fetchMangaCatalog, matchesMangaQuery, pickMangaLanguage } = await importWebTypeScript("src/lib/manga-catalog.ts", [
    ['import { fetchWithCompression } from "./fetch";', "const fetchWithCompression = (...args) => globalThis.__mangaAnswer(...args);"],
]);

const translation = (id, extra = {}) => ({ id, title: `cn ${id}`, manga: "", date: 5000 + id, url: `https://b/${id}`, contributors: { TL: "a" }, ...extra });
const original = (id, extra = {}) => ({ id, title: `jp ${id}`, date: 1000 * id, url: `https://x/${id}`, ...extra });

const TRANSLATIONS = { 1: translation(1, { rev: 2 }), 2: translation(2, { missing: true }), 10: translation(10) };
const ORIGINALS = { 1: original(1), 2: original(2), 3: original(3, { date: null, url: null, rev: 1 }), 10: original(10) };
const special = (id, date, cn = null) => ({ id, series: "ora2", number: 1, cn, jp: { title: `jp ${id}`, date, url: null } });

test("joins both languages by number and keeps the numbered run in order", () => {
    const catalog = buildMangaCatalog(TRANSLATIONS, ORIGINALS);
    assert.deepEqual(catalog.map((item) => item.id), ["1", "2", "3", "10"]);
    assert.deepEqual(catalog.map((item) => Object.keys(item.editions)), [["cn", "jp"], ["jp"], ["jp"], ["cn", "jp"]]);
    assert.equal(catalog[0].editions.cn.image, "/mangas/1.webp?v=2");
    assert.equal(catalog[0].editions.jp.image, "/mangas/jp/1.webp");
    assert.equal(catalog[2].editions.jp.image, "/mangas/jp/3.webp?v=1");
    assert.equal(catalog[2].editions.jp.url, null);
});

test("puts an unnumbered strip in front of the next one that came out", () => {
    const catalog = buildMangaCatalog(TRANSLATIONS, ORIGINALS, [
        special("pre-1", 1),
        special("mid", 1500, translation("mid")),
        special("undated", null),
        special("late", 99999),
    ]);
    assert.deepEqual(catalog.map((item) => item.id), ["pre-1", "1", "mid", "2", "3", "10", "undated", "late"]);
    assert.equal(catalog[2].editions.cn.image, "/mangas/mid.webp");
});

test("works with the translations alone", () => {
    assert.deepEqual(buildMangaCatalog(TRANSLATIONS).map((item) => item.id), ["1", "10"]);
});

test("falls back to the only edition there is", () => {
    const [both, japanese] = buildMangaCatalog(TRANSLATIONS, ORIGINALS);
    assert.equal(pickMangaLanguage(both, "cn"), "cn");
    assert.equal(pickMangaLanguage(both, "jp"), "jp");
    assert.equal(pickMangaLanguage(japanese, "cn"), "jp");
});

test("finds a strip by either title or by its official number", () => {
    const includes = (text, query) => text.includes(query);
    const [first, second, , tenth] = buildMangaCatalog(TRANSLATIONS, ORIGINALS);
    assert.ok(matchesMangaQuery(first, "cn 1", includes));
    assert.ok(matchesMangaQuery(first, "jp 1", includes));
    assert.ok(matchesMangaQuery(tenth, "#10", includes));
    assert.ok(!matchesMangaQuery(second, "10", includes));
    const [collaboration] = buildMangaCatalog({}, {}, [special("ora2-1", 1)]);
    assert.ok(!matchesMangaQuery(collaboration, "#1", () => false));
});

test("a missing list of originals leaves the translations readable", async () => {
    const answers = { "mangas.json": TRANSLATIONS };
    const warn = console.warn;
    console.warn = () => {};
    globalThis.__mangaAnswer = async (url) => {
        const body = answers[url.split("/").pop()];
        return { ok: Boolean(body), status: body ? 200 : 404, json: async () => body };
    };
    try {
        assert.deepEqual((await fetchMangaCatalog()).map((item) => item.id), ["1", "10"]);
        delete answers["mangas.json"];
        await assert.rejects(fetchMangaCatalog(), /HTTP 404/);
    } finally {
        console.warn = warn;
    }
});
