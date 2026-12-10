/**
 * The time of a video's picture (src/lib/mv/core/clock.ts, src/lib/mv/clock.ts): following the
 * stepped clock of the sound, the position of the video as a function of that clock, and the two
 * together behind a transport that plays through a stand-in for the Web Audio API.
 * Run with: node --experimental-strip-types --test tests/mv-clock.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { MV_FADE_OUT, MV_START_COVER_FADE, MV_START_COVER_HOLD, MvClockSmoother, MvPlayhead, MvSoundChanges, mvFade, mvStartCover } from "../src/lib/mv/core/clock.ts";
import { MV_AFTER_SONG, MvClock } from "../src/lib/mv/clock.ts";

const close = (actual, expected, message, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${message ?? ""} ${actual} != ${expected}`);

test("a clock that differs from the steady one by a constant is followed exactly", () => {
    const smoother = new MvClockSmoother();
    for (let frame = 0; frame < 200; frame++) {
        const steady = 1000 + frame / 60;
        close(smoother.update(steady - 987.25, steady), steady - 987.25, `frame ${frame}`);
    }
});

test("a clock that advances in steps is followed steadily", () => {
    const smoother = new MvClockSmoother();
    // The clock of the sound moves 10 ms at a time; the frames come every 60th of a second.
    const stepped = seconds => Math.floor(seconds / 0.01) * 0.01;
    let last = NaN, worstRaw = 0, worst = 0, lastRaw = NaN;
    for (let frame = 0; frame < 600; frame++) {
        const steady = 50 + frame / 60;
        const raw = stepped(steady - 50);
        const followed = smoother.update(raw, steady);
        // Once it has settled, each frame moves on by the time of a frame.
        if (frame > 120) {
            worst = Math.max(worst, Math.abs(followed - last - 1 / 60));
            worstRaw = Math.max(worstRaw, Math.abs(raw - lastRaw - 1 / 60));
            // And it stays within the step of the clock it follows.
            assert.ok(followed <= steady - 50 + 1e-9 && followed >= steady - 50 - 0.01, `frame ${frame}: ${followed} against ${steady - 50}`);
        }
        last = followed;
        lastRaw = raw;
    }
    assert.ok(worstRaw > 0.003, `the readings themselves are uneven by ${worstRaw}`);
    assert.ok(worst < 0.0005, `the followed clock is uneven by ${worst}`);
});

test("a jump of the clock is followed at once, and after a reset the next reading is taken as it is", () => {
    const smoother = new MvClockSmoother(0.05, 0.05);
    for (let frame = 0; frame < 10; frame++) smoother.update(frame / 60, frame / 60);
    // Within the limit it is jitter: a twentieth of it is taken up.
    close(smoother.update(10 / 60 + 0.04, 10 / 60), 10 / 60 + 0.002);
    // Beyond it the clock has jumped, forwards or back.
    close(smoother.update(11 / 60 + 3, 11 / 60), 11 / 60 + 3);
    close(smoother.update(12 / 60 - 7, 12 / 60), 12 / 60 - 7);
    close(smoother.update(13 / 60 - 7 + 0.02, 13 / 60), 13 / 60 - 7 + 0.001);
    smoother.reset();
    close(smoother.update(0.5, 14 / 60), 0.5);
    assert.ok(Number.isNaN(new MvClockSmoother().update(NaN, 1)), "a clock that reads no number gives none");
});

test("a playhead holds where it is until its playback changes", () => {
    const playhead = new MvPlayhead();
    assert.equal(playhead.at(-1e9), 0);
    assert.equal(playhead.at(12), 0);
    const from = new MvPlayhead(42.5);
    assert.equal(from.at(0), 42.5);
    from.reset(7);
    assert.equal(from.at(1e9), 7);
});

test("from the moment of a change the playhead moves at the rate of the change", () => {
    const playhead = new MvPlayhead(3);
    playhead.set(100, 3, 1);
    assert.equal(playhead.at(99.5), 3, "before the change it still holds");
    assert.equal(playhead.at(100), 3);
    close(playhead.at(100.25), 3.25);
    close(playhead.at(160), 63);
    // Stopping: it holds from then on.
    playhead.set(160, 63, 0);
    close(playhead.at(159.9), 62.9, "what came before the stop still counts");
    assert.equal(playhead.at(160), 63);
    assert.equal(playhead.at(500), 63);
    // Half speed, from somewhere else.
    playhead.set(600, 10, 0.5);
    assert.equal(playhead.at(599), 63);
    close(playhead.at(604), 12);
});

test("a change set for a moment gives way to one set for that moment or before", () => {
    const playhead = new MvPlayhead();
    playhead.set(10, 0, 1);
    playhead.set(20, 10, 0);
    playhead.set(30, 50, 1);
    // A change at 15 replaces what was to happen at 20 and at 30.
    playhead.set(15, 100, 2);
    close(playhead.at(12), 2);
    close(playhead.at(16), 102);
    close(playhead.at(31), 132);

    // One at the same moment replaces it, and leaves what came before.
    const other = new MvPlayhead();
    other.set(10, 0, 1);
    other.set(15, 100, 2);
    other.set(15, 200, 0);
    close(other.at(14), 4);
    close(other.at(15), 200);
    close(other.at(40), 200);
});

test("a playhead whose clock steps back a little still answers", () => {
    const playhead = new MvPlayhead();
    playhead.set(10, 0, 1);
    playhead.set(20, 10, 1);
    close(playhead.at(25), 15);
    // What came before the change in force is forgotten: the line of that change is followed back.
    close(playhead.at(19.99), 9.99);
    close(playhead.at(18), 8);
});

/** A stand-in for the browser's audio context: its clock is set by the test, and it reports a latency of 50 ms. */
class FakeAudioContext {
    static last = null;
    static audioSeconds = 100;
    currentTime = 0;
    state = "suspended";
    baseLatency = 0.01;
    outputLatency = 0.04;
    destination = {};
    started = [];

    constructor() {
        FakeAudioContext.last = this;
    }

    async decodeAudioData() {
        return { duration: FakeAudioContext.audioSeconds };
    }

    createBufferSource() {
        return {
            buffer: null, playbackRate: { value: 1 }, onended: null, connect() {}, disconnect() {}, stop() {},
            start: (when, offset) => { this.started.push([when, offset]); },
        };
    }

    createGain() {
        return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }

    async resume() {
        this.state = "running";
    }

    async close() {
        this.state = "closed";
    }
}

/** A clock with sound, the audio context it plays through, and how to ask it for the picture when the sound's clock reads `seconds`. */
async function audible(t, duration = 120) {
    globalThis.AudioContext = FakeAudioContext;
    t.after(() => { delete globalThis.AudioContext; });
    // The page's clock and the sound's run alike, a constant apart.
    let page = 5000;
    t.mock.method(performance, "now", () => page * 1000);
    const clock = new MvClock();
    assert.equal(await clock.load(new ArrayBuffer(8), duration), true);
    const context = FakeAudioContext.last;
    /** The picture when the sound's clock reads `seconds`, in a frame the browser started `early` seconds before it is drawn. */
    const at = (seconds, early = 0) => {
        context.currentTime = seconds;
        page = seconds + 5000;
        return clock.time((page - early) * 1000);
    };
    return { clock, context, at };
}

test("a video with sound plays its song, four seconds of its timelines after and a fade of two, as in the game; it starts at its beginning", async t => {
    const { clock, at } = await audible(t, 120);
    assert.equal(MV_AFTER_SONG, 4);
    assert.equal(MV_FADE_OUT, 2);
    assert.equal(clock.fadeFrom, 104, "the game shows four seconds past the song's end, not timelines that run on long after it");
    assert.equal(clock.duration, 106, "and then fades the picture out over two");
    assert.equal(clock.playing, false);
    assert.equal(at(0), 0);
    assert.equal(at(3), 0);
    assert.equal(await clock.load(new ArrayBuffer(8), 101), true);
    assert.equal(clock.fadeFrom, 104, "timelines that end within those seconds hold their last pose to the fade, as the game's wait is not shortened");
    assert.equal(clock.duration, 106);
    assert.equal(await clock.load(new ArrayBuffer(8), 60), true);
    assert.equal(clock.fadeFrom, 104, "and so do timelines that stop before the song's end");
    assert.equal(clock.duration, 106);
    clock.dispose();
});

test("a sound that cannot be read leaves the video as long as it was, fading where it did", async t => {
    const { clock } = await audible(t, 120);
    t.mock.method(FakeAudioContext.prototype, "decodeAudioData", async () => { throw new Error("not audio"); });
    await assert.rejects(clock.load(new ArrayBuffer(8), 60), /not audio/);
    assert.equal(clock.duration, 106);
    assert.equal(clock.fadeFrom, 104);
    clock.dispose();
});

test("a first sound that cannot be read leaves a video of its timelines, which does not fade", async t => {
    globalThis.AudioContext = class extends FakeAudioContext {
        async decodeAudioData() {
            throw new Error("not audio");
        }
    };
    t.after(() => { delete globalThis.AudioContext; });
    const clock = new MvClock();
    await assert.rejects(clock.load(new ArrayBuffer(8), 60), /not audio/);
    assert.equal(clock.duration, 60);
    assert.equal(clock.fadeFrom, Infinity);
    clock.dispose();
});

test("a video without sound is as long as its timelines and does not fade, also after one with sound", async t => {
    const { clock } = await audible(t, 120);
    assert.equal(await clock.load(null, 30), true);
    assert.equal(clock.duration, 30);
    assert.equal(clock.fadeFrom, Infinity);
    assert.equal(mvFade(30, clock.fadeFrom), 1);
    clock.dispose();
});

test("the picture fades to black over the last two seconds, eased out as the game's tween is", () => {
    assert.equal(mvFade(0, 104), 1);
    assert.equal(mvFade(104, 104), 1, "it starts at full brightness");
    // DOTween's OutQuad takes the colour 1 - (1 - x)² of the way from white to black.
    close(mvFade(104.5, 104), 0.5625);
    close(mvFade(105, 104), 0.25);
    close(mvFade(105.5, 104), 0.0625);
    assert.equal(mvFade(106, 104), 0, "and ends black");
    assert.equal(mvFade(200, 104), 0);
    assert.equal(mvFade(1e9, Infinity), 1, "a video that does not fade never darkens");
    assert.equal(mvFade(NaN, 104), 1);
    let last = 1;
    for (let time = 104; time <= 106; time += 0.01) {
        const level = mvFade(time, 104);
        assert.ok(level <= last + 1e-12, `it only darkens: ${time}`);
        last = level;
    }
});

test("a seek into the fade shows the picture as dark as it is there", async t => {
    const { clock, at } = await audible(t, 120);
    clock.seek(105);
    const time = at(3);
    assert.equal(time, 105);
    close(mvFade(time, clock.fadeFrom), 0.25);
    clock.dispose();
});

test("a video starts under a white cover that stays a second and clears over the next, linearly, as the game's transition does", () => {
    assert.equal(MV_START_COVER_HOLD, 1);
    assert.equal(MV_START_COVER_FADE, 1);
    assert.equal(mvStartCover(0), 1, "the first frame is white");
    assert.equal(mvStartCover(-1), 1);
    assert.equal(mvStartCover(0.5), 1);
    assert.equal(mvStartCover(1), 1, "it starts to clear a second in");
    close(mvStartCover(1.25), 0.75);
    close(mvStartCover(1.5), 0.5);
    close(mvStartCover(1.75), 0.25);
    assert.equal(mvStartCover(2), 0, "and is gone two seconds in");
    assert.equal(mvStartCover(60), 0);
    assert.equal(mvStartCover(NaN), 1);
});

test("the picture itself does not fade in: the game tweens it to white over as long as the song starts late, none at its default timing", () => {
    for (const time of [0, 0.25, 0.5, 1, 2]) assert.equal(mvFade(time, 104), 1, `at ${time}`);
});

test("a seek to the start shows the cover as it is there, with sound or without; the fade at the end is another matter", async t => {
    const { clock, at } = await audible(t, 120);
    for (const [to, cover] of [[0, 1], [0.5, 1], [1.5, 0.5], [3, 0]]) {
        clock.seek(to);
        const time = at(3 + to);
        assert.equal(time, to);
        close(mvStartCover(time), cover, `at ${to}`);
        assert.equal(mvFade(time, clock.fadeFrom), 1);
    }
    // A video without sound starts with its timelines, as the game's starts with its song: it starts under the cover too.
    assert.equal(await clock.load(null, 30), true);
    clock.seek(1.5);
    close(mvStartCover(at(10)), 0.5);
    clock.dispose();
});

test("playing a video from its end starts it again under the cover", async t => {
    const { clock, at } = await audible(t, 100);
    clock.seek(clock.duration);
    at(8);
    assert.equal(mvStartCover(at(8)), 0);
    assert.equal(await clock.play(), true);
    close(at(8.05), 0);
    assert.equal(mvStartCover(at(8.05)), 1, "the white again");
    close(mvStartCover(at(9.55)), 0.5);
    clock.dispose();
});

test("playing a video that has played to its end starts it again", async t => {
    const { clock, at } = await audible(t, 100);
    clock.seek(clock.duration);
    at(8);
    assert.equal(clock.position, 106);
    assert.equal(await clock.play(), true);
    assert.equal(clock.playing, true);
    close(at(8.05), 0);
    clock.dispose();
});

test("the picture starts when the sound is heard, not when it is sent", async t => {
    const { clock, context, at } = await audible(t);
    at(2);
    assert.equal(await clock.play(), true);
    assert.equal(clock.playing, true);
    assert.deepEqual(context.started, [[2, 0]], "the sound starts from its beginning, now");
    // For the 50 ms the sound takes to the ear, the picture waits.
    assert.equal(at(2), 0);
    assert.equal(at(2.03), 0);
    close(at(2.05), 0);
    close(at(2.1), 0.05);
    close(at(3.05), 1);
    close(clock.position, 1.05, "the playback itself is ahead by the latency");
    clock.dispose();
});

test("a frame shows the moment the browser started it at, whenever in the frame it is drawn", async t => {
    const { clock, at } = await audible(t);
    at(2);
    await clock.play();
    close(at(4), 1.95);
    // Drawn 7 ms into its frame, the frame shows what was heard 7 ms earlier.
    close(at(4.107, 0.007), 2.05);
    close(at(4.2, 0), 2.15);
    clock.dispose();
});

test("after a pause the picture goes on to where the sound stopped, and holds", async t => {
    const { clock, at } = await audible(t);
    at(2);
    await clock.play();
    at(3.05);
    clock.pause();
    assert.equal(clock.playing, false);
    close(clock.position, 1.05);
    close(at(3.07), 1.02, "what was sent before the pause is still heard");
    close(at(3.1), 1.05);
    close(at(9), 1.05);
    // Playing again: the picture waits for the sound once more.
    await clock.play();
    close(at(9.02), 1.05);
    close(at(9.55), 1.55);
    clock.dispose();
});

test("moving a paused video shows at once; moving a playing one shows when it is heard", async t => {
    const { clock, context, at } = await audible(t);
    clock.seek(30);
    assert.equal(at(1), 30);
    at(5);
    await clock.play();
    close(at(5.5), 30.45);
    at(6);
    clock.seek(60);
    assert.deepEqual(context.started.at(-1), [6, 60]);
    close(at(6.02), 30.97, "the old sound is still heard");
    close(at(6.05), 60);
    close(at(7.05), 61);
    clock.dispose();
});

test("a video that has played to its end stops there", async t => {
    FakeAudioContext.audioSeconds = 120;
    t.after(() => { FakeAudioContext.audioSeconds = 100; });
    const { clock, at } = await audible(t, 120);
    let told = 0;
    clock.subscribe(() => told++);
    assert.equal(clock.duration, 126, "the song, the four seconds after it, and the fade");
    clock.seek(125.75);
    at(8);
    await clock.play();
    close(at(8.125), 125.825);
    assert.equal(clock.playing, true);
    const before = told;
    // The playback reaches the end 50 ms before the picture does.
    close(at(8.275), 125.975);
    assert.equal(clock.playing, false, "the playback has ended");
    assert.ok(told > before, "and those who listen were told");
    assert.equal(at(8.3), 126);
    assert.equal(at(20), 126);
    assert.equal(mvFade(at(20), clock.fadeFrom), 0, "on a black picture");
    assert.equal(clock.position, 126);
    clock.dispose();
});

test("the sound of the video asked for last is the one that stays, whichever is ready first", async t => {
    globalThis.AudioContext = class extends FakeAudioContext {
        decodes = 0;
        // The first sound takes its time to decode.
        async decodeAudioData() {
            const mine = ++this.decodes;
            await new Promise(resolve => setTimeout(resolve, mine === 1 ? 30 : 1));
            return { duration: mine === 1 ? 300 : 40 };
        }
    };
    t.after(() => { delete globalThis.AudioContext; });
    const clock = new MvClock();
    const first = clock.load(new ArrayBuffer(8), 10);
    await new Promise(resolve => setTimeout(resolve, 5));
    // While the first is decoded two more are asked for: the second never gets its turn.
    const second = clock.load(new ArrayBuffer(8), 20);
    const third = clock.load(new ArrayBuffer(8), 30);
    assert.deepEqual(await Promise.all([first, second, third]), [false, false, true], "only the last load says that its sound is the one in place");
    assert.equal(FakeAudioContext.last.decodes, 2);
    assert.equal(clock.duration, 46, "its song, the four seconds after it, and the fade");
    clock.dispose();
});

test("without sound a video plays by the page's clock, with no latency", async t => {
    let now = 1000;
    t.mock.method(performance, "now", () => now);
    const clock = new MvClock();
    assert.equal(await clock.load(null, 10), true);
    assert.equal(clock.duration, 10);
    assert.equal(clock.time(now), 0);
    assert.equal(await clock.play(), true);
    now = 1500;
    close(clock.time(now), 0.5);
    now = 2000;
    clock.pause();
    now = 2600;
    close(clock.time(now), 1);
    clock.seek(4);
    assert.equal(clock.time(now), 4);
    // The picture can be held back by hand all the same.
    await clock.play();
    clock.offset = 0.25;
    now = 3000;
    close(clock.time(now), 4.15);
    now = 20000;
    assert.equal(clock.time(now), 10);
    assert.equal(clock.playing, false);
    clock.dispose();
});

test("a disposed clock has closed its audio context and tells nobody any more", async t => {
    const { clock, context, at } = await audible(t);
    let told = 0;
    clock.subscribe(() => told++);
    at(1);
    await clock.play();
    const before = told;
    clock.dispose();
    assert.equal(context.state, "closed");
    assert.equal(clock.playing, false);
    assert.equal(told, before);
});

test("a load still waiting for its turn when the clock is released makes no audio context", async t => {
    let made = 0;
    globalThis.AudioContext = class extends FakeAudioContext {
        constructor() {
            super();
            made++;
        }

        async decodeAudioData() {
            await new Promise(resolve => setTimeout(resolve, 20));
            return { duration: 40 };
        }
    };
    t.after(() => { delete globalThis.AudioContext; });
    const clock = new MvClock();
    const first = clock.load(new ArrayBuffer(8), 10);
    await new Promise(resolve => setTimeout(resolve, 5));
    // The page is left while the first sound is decoded and a second waits behind it.
    const second = clock.load(new ArrayBuffer(8), 20);
    clock.dispose();
    assert.equal(await second, false);
    await first.catch(() => false);
    assert.equal(made, 1, "only the context of the first load was made");
    // Nor does a load asked for afterwards make one.
    assert.equal(await clock.load(new ArrayBuffer(8), 30), false);
    assert.equal(made, 1);
});

// ---------------------------------------------------------------- changing the sound

test("a change of the sound keeps the picture, and takes the playback up where it was", () => {
    const changes = new MvSoundChanges();
    assert.equal(changes.held, null);
    // Playing: the picture is behind the playback by the latency of the output.
    changes.begin(60.05, true, 60);
    assert.equal(changes.held, 60);
    assert.deepEqual(changes.taken(), { position: 60.05, playing: true });
    assert.equal(changes.held, 60, "the picture stays until the change has ended");
    assert.equal(changes.end(), null);
    assert.equal(changes.held, null);
});

test("a canvas without a picture gets the one of where the playback was", () => {
    const changes = new MvSoundChanges();
    changes.begin(12.5, false, NaN);
    assert.equal(changes.held, 12.5);
});

test("a change that takes over from one under way goes on from what the first found", () => {
    const changes = new MvSoundChanges();
    changes.begin(60, true, 59.95);
    // The first stopped the sound to read its own: the second finds the clock at the start, and the canvas as it was.
    changes.begin(0, false, 59.95);
    assert.equal(changes.end(), null, "the first gives way");
    assert.equal(changes.held, 59.95);
    assert.deepEqual(changes.taken(), { position: 60, playing: true });
    assert.equal(changes.end(), null);
    assert.equal(changes.held, null);
});

test("a change that fails puts the playback back where it was", () => {
    const changes = new MvSoundChanges();
    changes.begin(60, true, 60);
    assert.equal(changes.end(), 60);
    assert.equal(changes.held, null);

    // The later of two fails after the earlier gave way: still back to what the first found.
    changes.begin(30, false, 30);
    changes.begin(0, false, 30);
    assert.equal(changes.end(), null);
    assert.equal(changes.end(), 30);

    // Nothing is left over for the next change.
    changes.begin(5, false, 5);
    assert.deepEqual(changes.taken(), { position: 5, playing: false });
    assert.equal(changes.end(), null);
});

test("a change for a video that has gone does not touch the next video", () => {
    const changes = new MvSoundChanges();
    changes.begin(60, true, 60);
    changes.reset();
    assert.equal(changes.held, null);
    // The next video, and a change of its sound, while the change for the one before has not ended.
    changes.begin(5, false, 5);
    assert.equal(changes.end(), null, "the change for the video before ends without a position to go back to");
    assert.equal(changes.held, 5);
    assert.deepEqual(changes.taken(), { position: 5, playing: false });
    assert.equal(changes.end(), null);
    assert.equal(changes.held, null);
});

test("what is asked of the playback during a change is done once the sound is there", () => {
    const changes = new MvSoundChanges();
    // Without a change the clock is the one to ask, and nothing is kept.
    assert.equal(changes.pending, null);
    changes.seek(10);
    changes.play(true);
    assert.equal(changes.pending, null);
    assert.equal(changes.held, null);

    changes.begin(60, true, 59.95);
    assert.deepEqual(changes.pending, { position: 60, playing: true });
    // A page that is hidden meanwhile must not start to sound.
    changes.play(false);
    // Moving the playback moves the picture, which no clock does now.
    changes.seek(90);
    assert.equal(changes.held, 90);
    assert.deepEqual(changes.pending, { position: 90, playing: false });
    changes.play(true);
    assert.deepEqual(changes.taken(), { position: 90, playing: true });
    assert.equal(changes.pending, null, "the clock says again");
    assert.equal(changes.end(), null);
});
