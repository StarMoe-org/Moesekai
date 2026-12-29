/**
 * The stage of the music video page: a canvas in an element of the page, the renderer that draws
 * on it, the video that is on it, and the clock that times the video by its sound.
 *
 * One video is on the stage at a time. Showing another takes the one before off first, so the
 * two are never held together; showing the same video with another sound changes only the sound.
 * A frame is drawn only when it would differ from the one on the canvas: while the video plays,
 * and once after anything else changed.
 */
import type { Costume3dPublication } from "../costume3d/publication.ts";
import { fetchUnlessStalled } from "../costume3d/request.ts";
import { MV_NOTE_CURVE, MV_NOTE_IGNORED } from "./binding.ts";
import { MvClock } from "./clock.ts";
import { resolveCast } from "./core/cast.ts";
import { MvSoundChanges, mvFade, mvStartCover } from "./core/clock.ts";
import { MV_NOTE_SCENERY, mvStagePlan } from "./core/stagePlan.ts";
import { MV_NOTE_PERFORMER, MV_NOTE_TRACK, MvPlayer } from "./player.ts";
import { MV_CLIENT_SHADERS, MvPublication } from "./publication.ts";
import { MvRenderer } from "./renderer.ts";
import { MV_NOTE_SHADOW } from "./shadow.ts";
import { describeFrameTimes, MvFrameTimes } from "./stats.ts";

export { mvFailureOf, type MvFailure } from "./core/config.ts";

/** What the loading of a video is busy with. */
export type MvStagePhase = "data" | "models" | "motions" | "shaders" | "audio";

/** Why the stage cannot show: the browser gives no WebGL 2 context or took it back, or the video is not among the published. */
export class MvStageError extends Error {
    readonly reason: "webgl2" | "lost" | "unpublished";

    constructor(reason: "webgl2" | "lost" | "unpublished", detail?: string) {
        super(`mv_stage:${reason}${detail ? `:${detail}` : ""}`);
        this.reason = reason;
    }
}

/** A video to show. */
export interface MvStageLoad {
    /** The published version the video and the models of its performers are read from. */
    models: Costume3dPublication;
    /**
     * Opens the client view of the same server, as the listing of `directory` in it names it: the
     * shaders of post-processing are there. It gives null where that directory is not published,
     * and the video is then shown without post-processing. None reads no client view.
     */
    client?: (directory: string) => Promise<Costume3dPublication | null>;
    mvId: number;
    /** The address of the video's sound; null for a video that plays in silence. */
    audio: string | null;
    /** The height of a game character in metres; undefined for one that is not known. */
    height: (characterId: number) => number | undefined;
}

export interface MvStageShowOptions {
    signal?: AbortSignal;
    /** Told how far the loading is: of `total`, `done` are there; a total of 0 says only what is being done. */
    onProgress?: (phase: MvStagePhase, done: number, total: number) => void;
}

/** What the player met on the way and does not handle, by kind, with how often each was met. */
export type MvStageNotes = Record<string, Record<string, number>>;

/** The colour behind performers without a stage: the dark of one, whatever the theme of the page. */
const BACKGROUND: [number, number, number] = [0.09, 0.095, 0.115];
/** The colour behind a stage: what the game's camera clears to. */
const STAGE_BACKGROUND: [number, number, number] = [0, 0, 0];
/** The picture has at most this many pixels for each of the page's, and at most this many in all. */
const MAX_PIXEL_RATIO = 2;
const MAX_PIXELS = 3840 * 2160;
/**
 * The longest side of a texture on a device whose main pointer is a finger, which is taken for a
 * phone or a tablet: its GPU memory is small, and a stage's textures are many. Other devices
 * keep every texture at its size.
 */
const TOUCH_TEXTURE_SIZE = 2048;
/** The kind of note the stage leaves for what of a video's data it could not follow. */
export const MV_NOTE_CAST = "cast";
/** Two frames further apart than this many milliseconds do not follow each other: the playback stood still between them. */
const FRAME_GAP = 250;

/** The kinds of notes that are about one video; the others are about the shaders, which stay with the renderer. */
const VIDEO_NOTES = [MV_NOTE_CAST, MV_NOTE_CURVE, MV_NOTE_IGNORED, MV_NOTE_PERFORMER, MV_NOTE_SCENERY, MV_NOTE_SHADOW, MV_NOTE_TRACK];

/** What a load ends with when another took its place. */
function superseded(): Error {
    return new DOMException("another video was asked for", "AbortError");
}

export class MvStage {
    readonly canvas: HTMLCanvasElement;
    private readonly host: HTMLElement;
    private readonly gl: WebGL2RenderingContext;
    private readonly clock = new MvClock();
    private readonly listeners = new Set<() => void>();
    private readonly resizeObserver: ResizeObserver;
    /** The renderer, and the published version whose shaders it draws with. */
    private rendering: { models: Costume3dPublication; publication: MvPublication; renderer: MvRenderer } | null = null;
    private player: MvPlayer | null = null;
    /** Which video the player is of. */
    private video: { models: Costume3dPublication; mvId: number } | null = null;
    /** What is kept of the playback while the sound of the video is changed. */
    private readonly changes = new MvSoundChanges();
    private frameRequest = 0;
    /** The moment of the video that is on the canvas; NaN when the canvas does not show what the stage holds. */
    private drawn = NaN;
    private readonly times = new MvFrameTimes();
    /** The time of the page at which the last frame was drawn, and what its two halves took: milliseconds. */
    private drawnAt = NaN;
    private spentEvaluating = 0;
    private spentRendering = 0;
    private lost = false;
    /** What stopped the video on the stage from being drawn, as the error said; null while it is drawn. */
    private failure: string | null = null;
    private disposed = false;
    /**
     * Whether the video on the stage has been played. Until then its frames are stills that show
     * what is there to play, and leave out the white the game starts a video under (`mvStartCover`).
     */
    private started = false;
    /** Whether the frames are post-processed, where they can be; kept for the renderers made later. */
    private postEnabled = true;

    /** Puts a canvas into `host` and fills it. Fails with an `MvStageError` when the browser gives no WebGL 2 context. */
    constructor(host: HTMLElement) {
        this.host = host;
        const canvas = document.createElement("canvas");
        canvas.style.display = "block";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
        if (!gl) throw new MvStageError("webgl2");
        this.canvas = canvas;
        this.gl = gl;
        host.prepend(canvas);

        canvas.addEventListener("webglcontextlost", this.contextLost);
        this.clock.subscribe(this.changed);
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(host);
        document.addEventListener("visibilitychange", this.visibilityChanged);
        this.resize();
    }

    /** Calls `listener` whenever the playback starts, stops or moves, a video comes on or goes off, or the context is lost. */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private readonly changed = (): void => {
        this.schedule();
        for (const listener of this.listeners) listener();
    };

    /** Whether a video is on the stage. */
    get ready(): boolean {
        return this.player !== null;
    }

    /** Whether the browser took the WebGL context back: the stage is of no more use, and a new one has to be made. */
    get contextIsLost(): boolean {
        return this.lost;
    }

    /**
     * What stopped the video on the stage from being drawn: the message of the error a frame met.
     * The playback is paused, and stays so until a video is put on the stage again. Null while
     * the video is drawn.
     */
    get failed(): string | null {
        return this.failure;
    }

    /** Whether the video plays, or will once its sound is there. */
    get playing(): boolean {
        return this.changes.pending?.playing ?? this.clock.playing;
    }

    /** The length of the video on the stage in seconds; 0 without one. */
    get duration(): number {
        return this.player ? this.clock.duration : 0;
    }

    /** Where the playback is, in seconds. */
    get position(): number {
        return this.player ? this.changes.pending?.position ?? this.clock.position : 0;
    }

    /**
     * Whether the frames are post-processed: null where they cannot be (no video yet, or the
     * shaders of post-processing are not published in the client view), and else whether it is
     * switched on.
     */
    get postProcessing(): boolean | null {
        return this.rendering?.renderer.post?.available ? this.postEnabled : null;
    }

    /** Switches post-processing on or off, for this video and the ones after; the frame on the stage is drawn again. */
    switchPostProcessing(on: boolean): void {
        this.postEnabled = on;
        const post = this.rendering?.renderer.post;
        if (post) post.enabled = on;
        this.drawn = NaN;
        this.changed();
    }

    /** What the player met of the video on the stage and does not handle. */
    get notes(): MvStageNotes {
        return this.rendering?.renderer.stats.all() ?? {};
    }

    /** How the last frames went, as a line for the debug panel; null before any frame of a video. */
    get frameTimes(): string | null {
        const summary = this.times.summary();
        return summary && describeFrameTimes(summary, this.rendering?.renderer.skinning.active ? "gpu" : "cpu");
    }

    /**
     * Starts the playback; false when there is no video, or the browser does not let the sound
     * start before the page was touched. While the sound is being changed the playback starts
     * once it is there.
     */
    async play(): Promise<boolean> {
        if (this.player === null || this.lost || this.failure !== null) return false;
        if (!this.changes.pending) {
            const player = this.player;
            const playing = await this.clock.play();
            if (playing && this.player === player) this.start();
            return playing;
        }
        this.changes.play(true);
        this.start();
        this.changed();
        return true;
    }

    /** Takes the video on the stage as played: its frames are drawn as the game shows them from then on. */
    private start(): void {
        if (this.started) return;
        this.started = true;
        this.drawn = NaN;
    }

    pause(): void {
        if (this.changes.pending) {
            this.changes.play(false);
            this.changed();
        } else {
            this.clock.pause();
        }
    }

    /** Moves the playback to `time` seconds into the video. */
    seek(time: number): void {
        if (!this.player) return;
        if (this.changes.pending) {
            this.changes.seek(Math.min(Math.max(time, 0), this.clock.duration));
            this.changed();
        } else {
            this.clock.seek(time);
        }
    }

    /** The picture in pixels for the size of the host on the page. */
    private size(): [number, number] {
        const width = Math.max(1, this.host.clientWidth), height = Math.max(1, this.host.clientHeight);
        const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, Math.sqrt(MAX_PIXELS / (width * height)));
        return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))];
    }

    private resize(): void {
        if (this.disposed || this.lost) return;
        const [width, height] = this.size();
        if (width === this.canvas.width && height === this.canvas.height) return;
        // A canvas that changes its size loses its picture.
        this.canvas.width = width;
        this.canvas.height = height;
        this.rendering?.renderer.resize(width, height);
        this.drawn = NaN;
        // Drawn at once, not in the next frame: the browser shows the canvas empty in between.
        this.draw(performance.now());
    }

    /**
     * The renderer for the published version `models`: the shaders are read from the version the
     * video is, and those of post-processing from the client view `client` opens.
     */
    private rendererFor(models: Costume3dPublication, client?: MvStageLoad["client"]): { publication: MvPublication; renderer: MvRenderer } {
        if (this.rendering?.models !== models) {
            this.rendering?.renderer.dispose();
            const publication = new MvPublication(models, undefined, client && (() => client(MV_CLIENT_SHADERS)));
            // With the game's post-processing, as far as its shaders are published in the client view.
            const renderer = new MvRenderer(this.gl, publication, this.canvas.width, this.canvas.height, { post: true });
            if (renderer.post) renderer.post.enabled = this.postEnabled;
            if (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) renderer.textures.maxSize = TOUCH_TEXTURE_SIZE;
            renderer.background = BACKGROUND;
            this.rendering = { models, publication, renderer };
        }
        return this.rendering;
    }

    /** Takes the video off the stage and leaves the canvas empty. */
    clear(): void {
        this.clock.pause();
        this.player?.dispose();
        const had = this.player !== null;
        this.player = null;
        this.video = null;
        this.started = false;
        this.failure = null;
        this.changes.reset();
        if (this.rendering) {
            // Nothing is left that draws with the textures of the video: those of a stage are too large to keep for a video that may never come back.
            this.rendering.renderer.textures.release();
            this.rendering.renderer.background = BACKGROUND;
        }
        this.drawn = NaN;
        this.draw(performance.now());
        if (had) this.changed();
    }

    /** The bytes of the sound at `address`; null without one. */
    private async sound(address: string | null, signal?: AbortSignal): Promise<ArrayBuffer | null> {
        if (address === null) return null;
        const response = await fetchUnlessStalled(address, { signal });
        if (!response.ok) throw new Error(`${response.status} ${address}`);
        return response.arrayBuffer();
    }

    /** Gives the clock the sound `bytes` for a video of `duration` seconds; fails when the load is no longer wanted. */
    private async voice(bytes: ArrayBuffer | null, duration: number, signal?: AbortSignal): Promise<void> {
        const current = await this.clock.load(bytes, duration);
        signal?.throwIfAborted();
        if (this.lost) throw new MvStageError("lost");
        // Another video was asked for meanwhile, or the stage was closed, without ending this load.
        if (!current || this.disposed) throw superseded();
    }

    /**
     * Changes the sound of the video on the stage, which stays where it is, playing or not. A
     * change that fails once the sound before has stopped leaves the video where it was, not
     * playing.
     */
    private async revoice(player: MvPlayer, load: MvStageLoad, options: MvStageShowOptions): Promise<void> {
        const { signal } = options;
        options.onProgress?.("audio", 0, 0);
        const bytes = await this.sound(load.audio, signal);
        signal?.throwIfAborted();
        if (this.player !== player) throw superseded();
        // The picture that is on the canvas stays while the clock stands at the start with the sound that is read.
        this.changes.begin(this.clock.position, this.clock.playing, this.drawn);
        try {
            await this.voice(bytes, player.duration, signal);
            if (this.player !== player) throw superseded();
            const { position, playing } = this.changes.taken();
            this.clock.seek(position);
            // The page was touched when the video first played, so the sound may start on its own.
            if (playing) await this.clock.play();
        } finally {
            const back = this.changes.end();
            if (back !== null && this.player === player && !this.lost && !this.disposed) this.clock.seek(back);
            // Another sound may fade the picture elsewhere.
            this.drawn = NaN;
            this.changed();
        }
    }

    /**
     * Puts a video on the stage, at its start and not playing. The video before is taken off at
     * once, and a load that `options.signal` ends, or that fails, leaves the stage empty. When the
     * video is the one on the stage and only its sound differs, the video stays, and a load that
     * fails leaves it with the sound it had.
     */
    async show(load: MvStageLoad, options: MvStageShowOptions = {}): Promise<void> {
        if (this.lost) throw new MvStageError("lost");
        // A video that failed to be drawn is read anew.
        if (this.player && this.failure === null && this.video?.models === load.models && this.video.mvId === load.mvId) return this.revoice(this.player, load, options);
        // A part of the load that fails, a request that stalled say, stops the others: what they would read serves nothing.
        const own = new AbortController();
        const outer = options.signal;
        const forward = () => own.abort(outer?.reason);
        if (outer?.aborted) forward();
        else outer?.addEventListener("abort", forward, { once: true });
        try {
            await this.put(load, own.signal, options.onProgress ?? (() => {}));
        } catch (error) {
            own.abort(error);
            throw error;
        } finally {
            outer?.removeEventListener("abort", forward);
        }
    }

    /** Puts a video on the stage that is not on it yet (`show`). */
    private async put(load: MvStageLoad, signal: AbortSignal, progress: NonNullable<MvStageShowOptions["onProgress"]>): Promise<void> {
        this.clear();
        const { publication, renderer } = this.rendererFor(load.models, load.client);
        for (const kind of VIDEO_NOTES) renderer.stats.clear(kind);
        // The stage waits in the colour the video will have behind its performers, which only the renderer paints.
        this.drawn = NaN;
        this.draw(performance.now());

        progress("data", 0, 0);
        // The sound is fetched while everything else loads.
        const sound = this.sound(load.audio, signal);
        sound.catch(() => {});
        const data = await publication.data(load.mvId, { signal });
        if (!data) throw new MvStageError("unpublished", String(load.mvId));
        const cast = await resolveCast(data, { role: name => load.models.role(name), hasModel: asset => publication.hasModel(asset), height: load.height });
        signal.throwIfAborted();
        for (const note of cast.notes) renderer.stats.note(MV_NOTE_CAST, note);
        if (cast.members.length === 0) throw new Error(`mv_stage:video ${load.mvId} has no performer that can be staged`);

        // The video is played on its own: it stands on its own stage, among its own decorations. What of them is not published is left out.
        const player = await MvPlayer.load(renderer, publication, load.models, load.mvId, cast.members, {
            signal,
            stage: mvStagePlan(data),
            onProgress: (phase, done, total) => progress(phase === "timelines" ? "data" : phase, done, total),
        });
        try {
            progress("audio", 0, 0);
            await this.voice(await sound, player.duration, signal);
        } catch (error) {
            player.dispose();
            throw error;
        }
        this.player?.dispose();
        this.player = player;
        this.failure = null;
        this.video = { models: load.models, mvId: load.mvId };
        renderer.background = player.scenery.length > 0 ? STAGE_BACKGROUND : BACKGROUND;
        this.drawn = NaN;
        this.changed();
    }

    /** Draws the frame of `frameTime`, a time of the page in milliseconds, if the canvas does not show it yet. */
    private draw(frameTime: number): void {
        if (this.disposed || this.lost || this.failure !== null) return;
        const player = this.player;
        try {
            if (!player) {
                // The empty stage is drawn once.
                if (this.drawn === this.drawn) return;
                if (this.rendering) {
                    this.rendering.renderer.fade = 1;
                    this.rendering.renderer.cover = 0;
                }
                this.rendering?.renderer.render([]);
                this.drawn = 0;
                return;
            }
            // While the sound is changed the clock is not where the video is.
            const time = this.changes.held ?? this.clock.time(frameTime);
            if (time === this.drawn) return;
            const started = performance.now();
            player.evaluate(time);
            const evaluated = performance.now();
            // The video fades to black at its end, and starts under a white cover that clears, as in the game.
            player.renderer.fade = mvFade(time, this.clock.fadeFrom);
            player.renderer.cover = this.started ? mvStartCover(time) : 0;
            player.render();
            this.spentEvaluating = evaluated - started;
            this.spentRendering = performance.now() - evaluated;
            this.drawn = time;
        } catch (error) {
            this.fail(error);
        }
    }

    /**
     * Stops the video where a frame of it could not be drawn: the picture would stand still while
     * the sound went on, and every frame after would fail the same way. The page is told, and may
     * put the video on the stage again.
     */
    private fail(error: unknown): void {
        console.warn("[mv] a frame failed", error);
        this.failure = error instanceof Error ? error.message : String(error);
        this.pause();
        cancelAnimationFrame(this.frameRequest);
        this.frameRequest = 0;
        this.changed();
    }

    private readonly frame = (frameTime: number): void => {
        this.frameRequest = 0;
        const before = this.drawn;
        this.draw(frameTime);
        if (this.drawn !== before && this.player) {
            // A frame follows another when the one before was drawn a moment ago; after a pause it starts anew.
            const interval = frameTime - this.drawnAt;
            this.times.add(interval > 0 && interval < FRAME_GAP ? interval : null, this.spentEvaluating, this.spentRendering);
            this.drawnAt = frameTime;
        }
        // After a stop the picture still moves for as long as the sound is on its way to the ear: frames go on until one shows nothing new.
        if (this.clock.playing || this.drawn !== before) this.schedule();
    };

    /** Asks for a frame, unless one is asked for already or nobody would see it. */
    private schedule(): void {
        if (this.frameRequest || this.disposed || this.lost || this.failure !== null || document.visibilityState === "hidden") return;
        this.frameRequest = requestAnimationFrame(this.frame);
    }

    private readonly visibilityChanged = (): void => {
        // A page nobody sees gets no frames, and the sound would go on without its picture.
        if (document.visibilityState === "hidden") this.pause();
        else this.schedule();
    };

    private readonly contextLost = (): void => {
        this.lost = true;
        this.pause();
        cancelAnimationFrame(this.frameRequest);
        this.frameRequest = 0;
        this.changed();
    };

    /** Releases everything: the video, the renderer, the sound and the canvas. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        cancelAnimationFrame(this.frameRequest);
        document.removeEventListener("visibilitychange", this.visibilityChanged);
        this.canvas.removeEventListener("webglcontextlost", this.contextLost);
        this.resizeObserver.disconnect();
        this.listeners.clear();
        this.clock.dispose();
        this.player?.dispose();
        this.player = null;
        this.rendering?.renderer.dispose();
        this.rendering = null;
        // The browser keeps a context alive until its canvas is collected; a page has only a few.
        this.gl.getExtension("WEBGL_lose_context")?.loseContext();
        this.canvas.remove();
    }
}
