import assert from "node:assert/strict";
import test from "node:test";
import { claimStorySlot, isStorySlotTaken, stopStoryAudio } from "../src/lib/story-exclusive.ts";
import { STORY_LINE_AT_PARAM, STORY_LINE_PARAM, findStoryLine, normalizeStoryLine, withStoryLine } from "../src/lib/story-search/line.ts";

test("a slot is one's at a time, and only its holder gives it back", () => {
    const stopped = [];
    const releaseA = claimStorySlot("voice", () => stopped.push("a"));
    const releaseMusic = claimStorySlot("bgm", () => stopped.push("music"));
    const releaseB = claimStorySlot("voice", () => stopped.push("b"));
    assert.deepEqual(stopped, ["a"], "music goes on under another voice");
    releaseA();
    claimStorySlot("voice", () => stopped.push("c"));
    assert.deepEqual(stopped, ["a", "b"], "a late release of the first took nothing from the second");
    releaseB();
    releaseMusic();
    stopStoryAudio();
    assert.deepEqual(stopped, ["a", "b", "c"]);
    stopStoryAudio();
    assert.deepEqual(stopped, ["a", "b", "c"], "nothing is stopped twice");
});

test("claiming a slot again does not stop its own holder", () => {
    let stops = 0;
    const stop = () => { stops++; };
    claimStorySlot("reader", stop);
    claimStorySlot("reader", stop)();
    assert.equal(stops, 0);
});

test("a link to a line keeps the part it is in and stays short", () => {
    assert.equal(withStoryLine("/story/event/1/1", undefined), "/story/event/1/1");
    assert.equal(withStoryLine("/story/event/1/1", " \n "), "/story/event/1/1");
    const href = withStoryLine("/story/card/9#part-episode-2", "我点了咖啡\n和 培根煎蛋。");
    const url = new URL(href, "https://pjsk.moe");
    assert.equal(url.hash, "#part-episode-2");
    assert.equal(url.searchParams.get(STORY_LINE_PARAM), "我点了咖啡和培根煎蛋。");
    const long = new URL(withStoryLine("/story/event/1/1", "𠮷".repeat(60)), "https://pjsk.moe").searchParams.get(STORY_LINE_PARAM);
    assert.equal(Array.from(long).length, 24, "cut between characters, not inside one");
    assert.ok(normalizeStoryLine("a b\u3000c\nd").includes("abcd"));
});

test("a slot is taken by another, not by its own holder", () => {
    const own = () => {};
    const release = claimStorySlot("autoplay", own);
    assert.equal(isStorySlotTaken("autoplay"), true);
    assert.equal(isStorySlotTaken("autoplay", own), false);
    release();
    assert.equal(isStorySlotTaken("autoplay"), false);
});

test("a link finds the line itself, not an earlier one that holds its words", () => {
    const talk = (...texts) => ({ texts, isTalk: true });
    const rows = [
        { texts: [undefined], isTalk: false },
        talk("一歌ちゃん……。お、おはよう"),
        talk("おはよう"),
        { texts: ["数時間後"], isTalk: false },
        talk("…………"),
        talk("おはよう", "早上好"),
    ];
    const at = (href) => new URL(href, "https://pjsk.moe").searchParams.get(STORY_LINE_AT_PARAM);
    assert.equal(at(withStoryLine("/story/event/1/1", "おはよう", 3)), "3");
    assert.equal(at(withStoryLine("/story/event/1/1", "おはよう")), null);
    assert.equal(findStoryLine(rows, "おはよう"), 2);
    assert.equal(findStoryLine(rows, "おはよう", 3), 5);
    assert.equal(findStoryLine(rows, "おはよう", 0), 2, "the line itself, though another is nearer");
    assert.equal(findStoryLine(rows, "一歌ちゃん"), 1);
    assert.equal(findStoryLine(rows, "早上好"), 5);
    assert.equal(findStoryLine(rows, "ありません"), -1);
});
