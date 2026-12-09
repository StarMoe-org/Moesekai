/**
 * The time of a video's picture, from the clock its sound plays by.
 *
 * The game runs the timelines of a video on the position of the song. A page plays the song
 * through the Web Audio API, whose clock moves a block of samples at a time and is ahead of what
 * is heard by the latency of the output. A picture drawn at the position of the playback as read
 * would stutter, and lead the sound. So the picture is timed in two steps:
 *
 * - `MvClockSmoother` follows the clock of the sound on the steady clock that times the frames;
 * - `MvPlayhead` keeps where the video is as a function of that clock, and is asked where it was
 *   at the moment that is heard now: the clock less the latency. A change of the playback takes
 *   that long to be heard, and the picture changes with it.
 */

/** Seconds the game takes to fade the picture of a video out to black once it has shown what follows the song. */
export const MV_FADE_OUT = 2;

/**
 * How bright the picture of a video is at `time` seconds into it, for a fade to black that
 * starts at `from`: 1 as drawn, 0 black. The game shows the picture of the 3D camera, with its
 * post-processing, on a quad whose colour multiplies it (`FrontMusicVideoView`); at the end it
 * tweens that colour from white to black over `MV_FADE_OUT` seconds (`Finish`, `DOColor`) with
 * DOTween's default ease, set to `OutQuad` in the game (`dotweensettings`), in gamma space (the
 * project's colour space). The timelines go on running meanwhile. A `from` of Infinity never fades.
 */
export function mvFade(time: number, from: number): number {
    if (!(time > from)) return 1;
    const left = 1 - Math.min((time - from) / MV_FADE_OUT, 1);
    // OutQuad eases the colour 1 - left² of the way to black.
    return left * left;
}

/** Seconds the white cover the game starts a video under stays opaque, from the start of the song. */
export const MV_START_COVER_HOLD = 1;
/** Seconds the white cover then takes to clear. */
export const MV_START_COVER_FADE = 1;

/**
 * How opaque the white cover over the picture is at `time` seconds into a video: 1 white, 0 not
 * there. The game loads a video behind its screen transition (`ScreenLayerLiveLoading`,
 * `LiveTransitioner`), a white cover over everything. When the song starts, which is when the
 * timelines start too (`BaseLiveController.LiveStart`, `MusicVideoController.OnMusicStart`), it
 * lets the cover go (`LiveTransitioner.Finish`): opaque for `MV_START_COVER_HOLD` seconds more,
 * then clear after `MV_START_COVER_FADE` seconds of a linear fade (`ColorFader.Play`, its own
 * lerp, not DOTween), the colours mixed as stored (gamma space). The particles of the transition
 * are not drawn.
 *
 * That cover is the start the game shows. The quad the picture is shown on also starts black and
 * is tweened to white at the start of the song (`FrontMusicVideoView.MusicStart`), but over as
 * many seconds as the song starts into itself, `max(note timing adjustment, 0)`: none at the
 * game's default timing, and the page has no timing to adjust. So the picture itself does not
 * fade in, and `mvFade` is 1 from the start.
 */
export function mvStartCover(time: number): number {
    if (!(time > MV_START_COVER_HOLD)) return 1;
    return Math.max(1 - (time - MV_START_COVER_HOLD) / MV_START_COVER_FADE, 0);
}

/**
 * Follows a clock that advances in steps on a steady one. What the two differ by is taken as
 * steady too, so each reading moves the estimate of it a little, and a reading that is far off
 * the estimate is a jump of the clock, which is followed at once.
 */
export class MvClockSmoother {
    private readonly gain: number;
    private readonly jump: number;
    private difference = NaN;

    /** `gain`: the share of a reading's disagreement that is taken up. `jump`: how many seconds off a reading is no longer jitter. */
    constructor(gain = 0.05, jump = 0.05) {
        this.gain = gain;
        this.jump = jump;
    }

    /** Forgets what was followed: the next reading is taken as it is. */
    reset(): void {
        this.difference = NaN;
    }

    /** Takes a reading: the clock reads `stepped` when the steady one reads `steady`, both in seconds. Returns the followed clock at that moment. */
    update(stepped: number, steady: number): number {
        const difference = stepped - steady;
        // Also the first reading, whose distance from no estimate is not a number.
        if (!(Math.abs(difference - this.difference) <= this.jump)) this.difference = difference;
        else this.difference += (difference - this.difference) * this.gain;
        return steady + this.difference;
    }

    /** The followed clock when the steady one reads `steady`; not a number before the first reading. */
    at(steady: number): number {
        return steady + this.difference;
    }
}

/** From `at` of the clock on, the video is at `position` and moves `rate` seconds in each second. */
interface Change {
    at: number;
    position: number;
    rate: number;
}

/** Where a video is, as a function of a clock: it holds or moves from each moment its playback changed. */
export class MvPlayhead {
    /** The changes that still matter, in the order of their moments; the first reaches back for ever. */
    private changes: Change[];

    constructor(position = 0) {
        this.changes = [{ at: -Infinity, position, rate: 0 }];
    }

    /** Holds the video at `position`, as if it had always been there. */
    reset(position: number): void {
        this.changes = [{ at: -Infinity, position, rate: 0 }];
    }

    /** From `at` of the clock on, the video is at `position` and moves at `rate`. Changes set for that moment or later give way. */
    set(at: number, position: number, rate: number): void {
        const changes = this.changes;
        while (changes.length > 0 && changes[changes.length - 1].at >= at) changes.pop();
        changes.push({ at, position, rate });
    }

    /** The position of the video at `clock`. Changes before the one in force then are forgotten, so the clock should not go far back. */
    at(clock: number): number {
        const changes = this.changes;
        let index = changes.length - 1;
        while (index > 0 && changes[index].at > clock) index--;
        if (index > 0) changes.splice(0, index);
        const { at, position, rate } = changes[0];
        return rate === 0 || at === -Infinity ? position : position + (clock - at) * rate;
    }
}

/**
 * What is kept of a playback while its sound is changed: where it was and whether it played, to
 * be taken up with the new sound, and the moment its picture stays at meanwhile. A change may
 * take over from one that has not ended: that one found the playback as it was, the later one
 * finds it stopped at its start, so what the first found is what counts.
 */
export class MvSoundChanges {
    /** The moment the picture stays at while a change is under way; null while none is. */
    held: number | null = null;
    private found: { position: number; playing: boolean } | null = null;
    private under = 0;

    /**
     * A change starts, before the sound in use is stopped: the playback is at `position`,
     * `playing` or not, and the picture shows the moment `drawn`, not a number when it shows none.
     */
    begin(position: number, playing: boolean, drawn: number): void {
        this.found ??= { position, playing };
        this.held ??= drawn === drawn ? drawn : this.found.position;
        this.under++;
    }

    /**
     * Where the playback will go on and whether it will play, while a change is under way and the
     * clock does not say; null when the clock does.
     */
    get pending(): Readonly<{ position: number; playing: boolean }> | null {
        return this.found;
    }

    /** Moves where the playback will go on, and the picture with it. Without a change under way, nothing. */
    seek(position: number): void {
        if (!this.found) return;
        this.found.position = position;
        this.held = position;
    }

    /** Sets whether the playback will play once the sound is there. Without a change under way, nothing. */
    play(playing: boolean): void {
        if (this.found) this.found.playing = playing;
    }

    /** The new sound is in use: where the playback goes on, and whether it plays. */
    taken(): { position: number; playing: boolean } {
        const found = this.found ?? { position: 0, playing: false };
        this.found = null;
        return found;
    }

    /**
     * A change ends, with its sound in use or not. When it was the last under way and none of
     * them got that far, returns the position to put the playback back to; null otherwise.
     */
    end(): number | null {
        if (--this.under > 0) return null;
        const found = this.found;
        this.found = null;
        this.held = null;
        return found ? found.position : null;
    }

    /** The video the changes were for is gone: nothing of it is kept. Changes under way still end. */
    reset(): void {
        this.found = null;
        this.held = null;
    }
}
