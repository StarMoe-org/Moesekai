import assert from "node:assert/strict";
import test from "node:test";
import { clampView, fitImage, FIT_ENLARGEMENT, FITTED_VIEW, panLimit, zoomLimits, zoomViewAt } from "../src/lib/image-zoom.ts";

const PHONE = { width: 390, height: 750 };
const CARD = { width: 2520, height: 1440 };
const TALL = { width: 376, height: 840 };
const STICKER = { width: 296, height: 256 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test("the fitted picture is whole, keeps its shape and uses the stage from edge to edge", () => {
    const card = fitImage(PHONE, CARD);
    near(card.width, 390);
    near(card.height, 390 * 1440 / 2520);
    const tall = fitImage(PHONE, TALL);
    assert.ok(tall.width <= PHONE.width && tall.height <= PHONE.height);
    near(tall.width / tall.height, 376 / 840);
});

test("a small picture is enlarged only so far", () => {
    const sticker = fitImage({ width: 1000, height: 800 }, STICKER);
    near(sticker.width, 296 * FIT_ENLARGEMENT);
});

test("a double tap fills the stage, within 2.5 to 4 times, and a pinch reaches at least as far", () => {
    const card = zoomLimits(PHONE, CARD);
    near(fitImage(PHONE, CARD).height * card.step, PHONE.height);
    near(zoomLimits(PHONE, { width: 740, height: 740 }).step, 2.5);
    near(zoomLimits(PHONE, { width: 1500, height: 300 }).step, 4);
    for (const natural of [CARD, TALL, STICKER]) {
        const { step, max } = zoomLimits(PHONE, natural);
        assert.ok(max >= step && max <= 8);
    }
});

test("zooming keeps the part of the picture under the finger in place", () => {
    const point = { x: 40, y: -20 };
    const view = zoomViewAt(FITTED_VIEW, 3, point, { width: 390, height: 200 }, CARD);
    // where the point falls on the fitted picture, before and after
    near((point.x - view.x) / view.scale, point.x);
    near((point.y - view.y) / view.scale, point.y);
});

test("the enlarged picture never leaves an empty edge, and one that fits is centred", () => {
    const view = clampView({ scale: 2, x: 5000, y: -5000 }, PHONE, CARD);
    const limit = panLimit(PHONE, CARD, 2);
    near(view.x, limit.x);
    near(view.y, 0); // 446 px high in a stage of 750
    assert.deepEqual(clampView({ scale: 0.4, x: 30, y: 30 }, PHONE, CARD), FITTED_VIEW);
});
