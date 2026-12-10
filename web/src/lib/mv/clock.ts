/**
 * The clock of a video on a page: it plays the video's sound, and says for each frame which
 * moment of the video to show (`core/clock.ts` has the reasons).
 *
 * The game starts its timelines with the song and lets them run on the game's own clock, lining
 * them up again only when the playback stops and starts. Here every frame is timed by the sound,
 * which keeps the two together however long the video is.
 */
import { AudioTransport } from "../chart-preview/audioTransport.ts";
import { MV_FADE_OUT, MvClockSmoother, MvPlayhead } from "./core/clock.ts";

/** Seconds the game goes on showing a video after its song has ended, before it fades out: `max(left - 1, 4)` at the end. */
export const MV_AFTER_SONG = 4;

/** The share by which the latency in use moves to what the browser reports, each frame: the report wavers. */
const LATENCY_GAIN = 0.02;

export class MvClock {
    /**
     * Seconds the picture is held back beyond the latency the browser reports, for an output
     * whose latency it does not know; negative shows the picture earlier.
     */
    offset = 0;
    /** Whether the video is playing. */
    playing = false;
    /**
     * The length of the video in seconds. With sound it is that of the song, followed by
     * `MV_AFTER_SONG` seconds of the timelines and then the `MV_FADE_OUT` seconds of the fade to
     * black: when the song ends the game waits that long with the timelines running, then fades
     * the picture out as they go on, and leaves (`BaseLiveController.CallPreExit`,
     * `MusicVideoController.LiveExit`). The wait is not shortened for timelines that end before
     * it, which hold their last pose. Some timelines run on well past it (the rim lights of 0074
     * to 180 s, the song being 84 s), and the game never shows those. Without sound it is the
     * length of the timelines, with no fade.
     */
    duration = 0;
    /**
     * Where the picture starts to fade to black, in seconds (`mvFade`): `MV_AFTER_SONG` seconds
     * after the song, `MV_FADE_OUT` seconds before the end of the video.
     * Infinity for a video without sound, which does not fade.
     */
    fadeFrom = Infinity;
    private readonly transport = new AudioTransport();
    private readonly playhead = new MvPlayhead();
    private readonly smoother = new MvClockSmoother();
    private readonly listeners = new Set<() => void>();
    private audible = false;
    private latency = NaN;
    private settling = false;
    /** The loads asked for so far, and the end of the one that is under way. */
    private turn = 0;
    private disposed = false;
    private loading: Promise<void> = Promise.resolve();

    constructor() {
        this.transport.subscribe(() => this.settle());
    }

    /** Calls `listener` whenever the playback starts, stops or moves; returns how to end that. */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** The clock the playback runs by, in seconds: that of the sound, or without sound that of the page. */
    private now(): number {
        return this.audible ? this.transport.getAudioContext().currentTime : performance.now() / 1000;
    }

    /** Takes over what the transport says after it changed: from now on the video holds or moves from where it says. */
    private settle(): void {
        // Asking the transport where it is can end the playback, which tells this again.
        if (this.settling) return;
        this.settling = true;
        try {
            const snapshot = this.transport.getSnapshot();
            const playing = snapshot.state === "playing";
            this.audible = snapshot.hasAudio;
            this.duration = snapshot.durationSec;
            if (playing) {
                // The clock of the sound stood still while nothing played.
                if (!this.playing) this.smoother.reset();
                this.playhead.set(this.now(), snapshot.currentTimeSec, snapshot.playbackRate);
            } else if (this.playing) {
                // What was sent to the output before the stop is still to be heard.
                this.playhead.set(this.now(), snapshot.currentTimeSec, 0);
            } else {
                this.playhead.reset(snapshot.currentTimeSec);
            }
            this.playing = playing;
        } finally {
            this.settling = false;
        }
        for (const listener of this.listeners) listener();
    }

    /**
     * Takes the sound of a video, as the bytes of an audio file, and the length of its timelines
     * in seconds; the video is as long as `duration` says. Without sound it plays in silence. The
     * video is at its start, and not playing.
     *
     * Decoding takes a while, and another video may be loaded meanwhile: the loads take their
     * turns, and the last one asked for is the one that stays. Resolves to whether this load is
     * that one.
     */
    load(audio: ArrayBuffer | null, duration: number): Promise<boolean> {
        // A clock that was released plays nothing more: no load would make a new context for its sound.
        if (this.disposed) return Promise.resolve(false);
        const turn = ++this.turn;
        this.transport.stop();
        const loaded = this.loading.then(async () => {
            if (turn !== this.turn) return false;
            if (!audio) {
                this.transport.setDuration(duration);
                await this.transport.setAudioData(null);
                this.fadeFrom = Infinity;
            } else {
                // The transport takes the longer of the length it is given and that of the sound.
                const before = this.transport.getSnapshot().durationSec;
                const fadeBefore = this.fadeFrom;
                this.transport.setDuration(0);
                try {
                    await this.transport.setAudioData(audio);
                } catch (error) {
                    // The sound before stays where this one cannot be read, and so does the length of the video.
                    this.transport.setDuration(before > 0 ? before : duration);
                    this.fadeFrom = before > 0 ? fadeBefore : Infinity;
                    throw error;
                }
                const song = this.transport.getSnapshot().durationSec;
                // The game waits its seconds after the song however long the timelines are (`CallPreExit`): timelines that end
                // before then hold their last pose, and those that run on past the fade are not shown.
                this.fadeFrom = song + MV_AFTER_SONG;
                this.transport.setDuration(this.fadeFrom + MV_FADE_OUT);
            }
            return turn === this.turn;
        });
        this.loading = loaded.then(() => undefined, () => undefined);
        return loaded;
    }

    /** Starts the playback, from the start where it has played to the end; false when the browser does not let the sound start before the page was touched. */
    play(): Promise<boolean> {
        if (this.duration > 0 && this.position >= this.duration) this.transport.seek(0);
        return this.transport.play();
    }

    pause(): void {
        this.transport.pause();
    }

    /** Moves the playback to `time` seconds into the video. */
    seek(time: number): void {
        this.transport.seek(time);
    }

    /** Where the playback is, in seconds: ahead of the picture by the latency of the output while it plays. */
    get position(): number {
        return this.transport.getCurrentTimeSec();
    }

    /** How long what is played takes to be heard, in seconds. */
    private delay(): number {
        if (!this.audible) return this.offset;
        const context = this.transport.getAudioContext();
        const reported = (context.baseLatency || 0) + (context.outputLatency || 0);
        this.latency = this.latency === this.latency ? this.latency + (reported - this.latency) * LATENCY_GAIN : reported;
        return this.latency + this.offset;
    }

    /**
     * The moment of the video to show in the frame of `frameTime`, the time of the page in
     * milliseconds that the browser gives a frame. The frames of a steady display are evenly
     * apart by that time, which the moments they are drawn at are not.
     */
    time(frameTime: number): number {
        // Asking for the position lets the transport notice that the video has played to its end.
        this.transport.getCurrentTimeSec();
        let clock = frameTime / 1000;
        if (this.audible) {
            // The two clocks are read at the same moment, whenever in the frame that is.
            this.smoother.update(this.transport.getAudioContext().currentTime, performance.now() / 1000);
            clock = this.smoother.at(clock);
        }
        return Math.min(Math.max(this.playhead.at(clock - this.delay()), 0), this.duration);
    }

    /** Stops the sound and releases what plays it. */
    dispose(): void {
        this.disposed = true;
        // The loads still waiting for their turn are not the last any more.
        this.turn++;
        this.listeners.clear();
        this.transport.dispose();
        this.playing = false;
        this.audible = false;
    }
}
