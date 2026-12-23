import assert from "node:assert/strict";
import test from "node:test";

import { importWebTypeScript } from "./characterization/test-helpers.mjs";

const importApi = () => importWebTypeScript("src/lib/masterdata-diff-api.ts", [
  ['import { MOE_STATIC_BASE_URL } from "@/lib/assets";', 'const MOE_STATIC_BASE_URL = "https://static.test";'],
  ['import { MOESEKAI_API_ORIGIN, apiCredentials } from "@/lib/moesekai-api-origin";', 'const MOESEKAI_API_ORIGIN = "", apiCredentials = () => "same-origin";'],
]);

const written = {
  data_version: "7.2.0.30",
  summaries: {
    "zh-CN": { source: "ai", model: "m", generated_at: "2026-12-23T00:00:00Z", headline: "新增活动", highlights: ["一"], sections: [] },
  },
};

async function withFetch(answer, run) {
  const before = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push(String(url));
    return answer(String(url), options);
  };
  try {
    return await run(asked);
  } finally {
    globalThis.fetch = before;
  }
}

const json = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });

test("the summary written by the Hub is used without asking the API", async () => {
  const api = await importApi();
  await withFetch(() => json(written), async (asked) => {
    const summary = await api.fetchMasterdataSummary("jp", "abc", "zh-CN");
    assert.deepEqual(asked, ["https://static.test/data/masterdata_summary/jp/abc.json"]);
    assert.deepEqual(summary, {
      source: "ai", model: "m", headline: "新增活动", highlights: ["一"], sections: [],
      server: "jp", sha: "abc", locale: "zh-CN", dataVersion: "7.2.0.30", generatedAt: "2026-12-23T00:00:00Z", cached: true,
    });
  });
});

test("the API answers for an update or a language the Hub has not written, and when its host is down", async () => {
  const api = await importApi();
  const fallback = { source: "fallback", headline: "rule" };
  const cases = [() => json({}, 404), () => json(written), () => { throw new TypeError("Failed to fetch"); }];
  for (const fromHub of cases) {
    await withFetch((url) => (url.startsWith("https://static.test") ? fromHub() : json(fallback)), async (asked) => {
      assert.deepEqual(await api.fetchMasterdataSummary("jp", "abc", "ko-KR"), fallback);
      assert.match(asked[1], /\/api\/masterdata-diff\/summary\?server=jp&sha=abc&locale=ko-KR$/);
    });
  }
});

test("a reader who has moved on causes no second request", async () => {
  const api = await importApi();
  const reader = new AbortController();
  await withFetch((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    reader.abort();
  }), async (asked) => {
    await assert.rejects(api.fetchMasterdataSummary("jp", "abc", "zh-CN", reader.signal), { name: "AbortError" });
    assert.equal(asked.length, 1);
  });
});
