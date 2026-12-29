/**
 * 走势图共用的纯函数：lib/time-series.ts（按时间插值、每小时增速）、components/events/chartOptions.ts（提示框里的玩家名转义、
 * 刻度文字、缩放范围），以及同一批改动里的 lib/realtime-ranking-parking.ts（停车记录的字段）与
 * lib/goal-planner/saved-form.ts（冲榜规划器的表单保存）。
 * Run with: node --test --experimental-strip-types tests/time-charts.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import { hourlyGrowth, toTimePairs, valueAt } from "../src/lib/time-series.ts";
import { escapeHtml, formatAxisScore, formatTickTime, timeZoom, tooltipHtml } from "../src/components/events/chartOptions.ts";
import { formatParkingDuration, normalizeParkingPeriods, parkingSeconds } from "../src/lib/realtime-ranking-parking.ts";
import { mergePlannerForm, parsePlannerForm } from "../src/lib/goal-planner/saved-form.ts";

const HOUR = 3_600_000;
const COLORS = { onSurfaceVariant: "#49454f" };

test("valueAt reads between two samples and answers null outside them", () => {
  const points = [[0, 100], [10, 200], [30, 200], [40, 600]];
  assert.equal(valueAt(points, 0), 100);
  assert.equal(valueAt(points, 5), 150);
  assert.equal(valueAt(points, 10), 200);
  assert.equal(valueAt(points, 20), 200);
  assert.equal(valueAt(points, 35), 400);
  assert.equal(valueAt(points, 40), 600);
  assert.equal(valueAt(points, -1), null);
  assert.equal(valueAt(points, 41), null);
  assert.equal(valueAt([], 5), null);
  assert.equal(valueAt([[5, 7]], 5), 7);
  // Two samples of one moment: the later one counts.
  assert.equal(valueAt([[5, 7], [5, 9]], 5), 9);
});

test("hourlyGrowth measures the last hour, not the whole series", () => {
  const steady = Array.from({ length: 11 }, (_, i) => [i * HOUR, i * 1000]);
  assert.equal(hourlyGrowth(steady), 1000);
  // A burst long ago does not count towards the present speed.
  assert.equal(hourlyGrowth([[0, 0], [HOUR, 1_000_000], [5 * HOUR, 1_000_000], [6 * HOUR, 1_000_500]]), 500);
  // Half an hour of samples is scaled up to an hour.
  assert.equal(hourlyGrowth([[0, 0], [HOUR / 2, 300]]), 600);
  assert.equal(hourlyGrowth([[0, 5]]), null);
  assert.equal(hourlyGrowth([]), null);
  assert.equal(hourlyGrowth([[0, 500], [HOUR, 400]]), 0);
});

test("toTimePairs drops points without a readable time", () => {
  assert.deepEqual(toTimePairs([{ t: "2026-12-21T04:00:00+08:00", y: 1 }, { t: "?", y: 2 }]), [[Date.parse("2026-12-20T20:00:00Z"), 1]]);
  assert.deepEqual(toTimePairs(undefined), []);
});

test("a player's name cannot put markup into the tooltip", () => {
  const name = `<img src=x onerror="alert(1)">&'`;
  assert.ok(!/[<>"']/.test(escapeHtml(name)), escapeHtml(name));
  const html = tooltipHtml(COLORS, name, [{ name, value: "1", color: "#33CCBB", note: name }]);
  assert.ok(!html.includes("<img"), html);
  assert.ok(html.includes("&#60;img"), html);
});

test("ticks name the day at midnight and the time otherwise; scores are shortened", () => {
  assert.equal(formatTickTime(new Date(2026, 11, 21, 0, 0).getTime()), "12/21");
  assert.equal(formatTickTime(new Date(2026, 11, 21, 6, 0).getTime()), "06:00");
  assert.deepEqual([0, 950, 40_000, 13_451_780].map(formatAxisScore), ["0", "950", "40K", "13.5M"]);
});

test("the zoom range is only given on request, so a redraw keeps the reader's own", () => {
  for (const zoom of timeZoom(COLORS)) assert.ok(!("start" in zoom) && !("end" in zoom));
  for (const zoom of timeZoom(COLORS, 40)) assert.deepEqual([zoom.start, zoom.end], [40, 100]);
});

test("parking periods: the API's names, the older names, and an ongoing one", () => {
  const periods = normalizeParkingPeriods([
    { start_ms: 9000, duration_s: 60, active: true },
    { start_ms: 1000, end_ms: 5000, duration_s: 4, resume_score: 12 },
    { since_ms: 6000, end_time: 8000 },
    { duration_s: 5 },
  ]);
  assert.deepEqual(periods, [
    { start_time: 1000, end_time: 5000, duration_s: 4, ongoing: false },
    { start_time: 6000, end_time: 8000, duration_s: undefined, ongoing: false },
    { start_time: 9000, end_time: undefined, duration_s: 60, ongoing: true },
  ]);
  assert.deepEqual(periods.map((p) => parkingSeconds(p, 129_000)), [4, 2, 120]);
  assert.deepEqual(normalizeParkingPeriods(undefined), []);
  assert.deepEqual([45, 750, 7500].map(formatParkingDuration), ["45s", "12m 30s", "2h 05m"]);
});

test("planner form: unreadable or wrong values start at the default", () => {
  for (const stored of [null, "", "{", "[]", "3"]) {
    const form = parsePlannerForm(stored);
    assert.equal(form.event, null);
    assert.equal(form.pt.mode, undefined);
  }
  const form = parsePlannerForm(JSON.stringify({ pt: { mode: "nope", fire: "5", power: "300000" }, time: { dailyManualHours: -1, targetTier: 500 }, event: { key: "jp:230", currentScore: null } }));
  assert.deepEqual([form.pt.mode, form.pt.fire, form.pt.power], [undefined, undefined, "300000"]);
  assert.deepEqual([form.time.dailyManualHours, form.time.targetTier], [undefined, 500]);
  assert.equal(form.event.currentScore, undefined);
});

test("planner form: one event's inputs neither leak into another nor go when another is only looked at", () => {
  let form = mergePlannerForm(parsePlannerForm(null), { pt: { power: "300000" }, event: { key: "jp:230", bonus: "250" } });
  form = mergePlannerForm(form, { event: { key: "jp:230", scope: "jp:230:overall", currentScore: 1_000_000 } });
  assert.deepEqual(form.event, { key: "jp:230", bonus: "250", scope: "jp:230:overall", currentScore: 1_000_000 });

  const looked = mergePlannerForm(form, { event: { key: "cn:180", bonus: "", directManual: "" } });
  assert.deepEqual(looked.event, form.event);
  const typed = mergePlannerForm(form, { event: { key: "cn:180", bonus: "300" } });
  assert.deepEqual(typed.event, { key: "cn:180", bonus: "300" });
  assert.equal(typed.pt.power, "300000");
  // A cleared field stays cleared.
  assert.equal(mergePlannerForm(form, { event: { key: "jp:230", bonus: "" } }).event.bonus, "");
});
