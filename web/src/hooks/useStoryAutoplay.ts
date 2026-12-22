"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SILENCE } from "@/lib/audio-unlock";
import { claimStorySlot } from "@/lib/story-exclusive";
import { SnippetAction, type IProcessedAction } from "@/types/story";

const SPEEDS = [1, 1.25, 1.5, 2];
/** How long a row without anything to read or hear is passed over in. */
const SKIP_MS = 50;
const TICK_MS = 50;

/** Whether autoplay stops at the row: a line that is spoken or read. */
export function isStoryLine(action: IProcessedAction | undefined): boolean {
    return action?.type === SnippetAction.Talk
        || (action?.type === SnippetAction.SpecialEffect && (action.seType === "FullScreenText" || action.seType === "Telop"));
}

/** How long a line without a voice stays, by its length. */
function readingTime(action: IProcessedAction): number {
    return action.type === SnippetAction.Talk
        ? Math.max(1800, (action.body?.length || 12) * 95)
        : Math.max(2500, (action.body?.length || 15) * 110);
}

/**
 * Plays an episode's rows one after the other: a voiced line as long as its voice, another as
 * long as it takes to read. `index` is -1 while the bar is closed.
 *
 * One audio element speaks all the lines. Safari lets an element play on its own only after a tap
 * has played it once, so whatever starts playback (`toggle`, `playFrom`) has to be called in a tap.
 */
export function useStoryAutoplay(actions: readonly IProcessedAction[] | undefined) {
    const [isPlaying, setIsPlaying] = useState(false);
    const [index, setIndex] = useState(-1);
    const [progress, setProgress] = useState(0);
    const [speed, setSpeed] = useState(1);
    /** The last row was played to its end. */
    const [ended, setEnded] = useState(false);
    /** Counts what was asked to play: asking for the line that is playing starts it over. */
    const [take, setTake] = useState(0);
    /** Where the bar was closed: the next start goes on from there. */
    const [resumeIndex, setResumeIndex] = useState(-1);

    const isOpen = index >= 0;
    const voiceRef = useRef<HTMLAudioElement | null>(null);
    const speedRef = useRef(speed);
    /** The row that `voiceRef` and `shareRef` are at: a pause keeps the place in it. */
    const lineRef = useRef(-1);
    /** How much of a line without a voice has been shown (0-1). */
    const shareRef = useRef(0);

    const goTo = useCallback((next: number) => {
        lineRef.current = -1;
        setProgress(0);
        setEnded(false);
        setIndex(next);
    }, []);

    // The voice stops at once, not with the next render: what takes its place starts right away.
    const pause = useCallback(() => {
        voiceRef.current?.pause();
        setIsPlaying(false);
    }, []);

    const close = useCallback(() => {
        voiceRef.current?.pause();
        setIsPlaying(false);
        setProgress(0);
        setEnded(false);
        lineRef.current = -1;
        setIndex(-1);
    }, []);

    /** Inside a tap: makes the element that speaks the lines, allowed to play from now on. */
    const unlock = () => {
        if (voiceRef.current) return;
        const voice = new Audio(SILENCE);
        voiceRef.current = voice;
        void voice.play().catch(() => { /* refused: the first voiced line asks again, still within the tap */ });
    };

    const playFrom = (row: number) => {
        unlock();
        goTo(row);
        setTake((count) => count + 1);
        setIsPlaying(true);
    };

    const toggle = () => {
        if (isPlaying) {
            pause();
        } else if (index < 0) {
            playFrom(Math.max(0, resumeIndex));
        } else if (ended) {
            playFrom(0);
        } else {
            unlock();
            setIsPlaying(true);
        }
    };

    const stop = () => {
        if (isOpen) setResumeIndex(ended ? -1 : index);
        close();
    };

    const cycleSpeed = () => {
        const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
        speedRef.current = next;
        if (voiceRef.current) voiceRef.current.playbackRate = next;
        setSpeed(next);
    };

    const lines = useMemo(() => (actions ?? []).flatMap((action, row) => (isStoryLine(action) ? [row] : [])), [actions]);
    // Rows between the lines are passed over by themselves: stepping onto one would come straight back.
    const previousLine = lines.findLast((row) => row < index) ?? -1;
    const nextLine = lines.find((row) => row > index) ?? -1;

    // Another script (the server was changed): what was playing is not in it.
    const hasScript = Boolean(actions);
    const [hadScript, setHadScript] = useState(hasScript);
    if (hadScript !== hasScript) {
        setHadScript(hasScript);
        if (!hasScript) {
            setIsPlaying(false);
            setProgress(0);
            setEnded(false);
            setIndex(-1);
            setResumeIndex(-1);
        }
    }

    useEffect(() => {
        if (!isOpen) return;
        return claimStorySlot("reader", () => {
            setResumeIndex(ended ? -1 : index);
            close();
        });
    }, [isOpen, index, ended, close]);
    useEffect(() => {
        if (!isPlaying) return;
        const releases = [claimStorySlot("voice", pause), claimStorySlot("autoplay", pause)];
        return () => releases.forEach((release) => release());
    }, [isPlaying, pause]);

    useEffect(() => {
        const action = actions?.[index];
        if (!isPlaying || !actions || !action) return;
        let done = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const advance = () => {
            if (index >= actions.length - 1) {
                setIsPlaying(false);
                setEnded(true);
                return;
            }
            lineRef.current = -1;
            setProgress(0);
            setEnded(false);
            // closed since (another reader began): it stays closed
            setIndex((at) => (at === index ? index + 1 : at));
        };
        /** Goes on after a breath; once, whichever of a clip's events come. */
        const finish = (after: number) => {
            if (done) return;
            done = true;
            setProgress(100);
            timer = setTimeout(advance, after / speedRef.current);
        };

        const samePlace = lineRef.current === index;
        lineRef.current = index;

        if (action.type === SnippetAction.Talk && action.voice) {
            const voice = voiceRef.current ??= new Audio();
            // a new address clears the element's pending events with it, those of the silence too
            if (!samePlace) voice.src = action.voice;
            voice.defaultPlaybackRate = voice.playbackRate = speedRef.current;
            const onTime = () => {
                if (voice.duration) setProgress((voice.currentTime / voice.duration) * 100);
            };
            const onEnded = () => finish(350);
            const onError = () => finish(500);
            voice.addEventListener("timeupdate", onTime);
            voice.addEventListener("ended", onEnded);
            voice.addEventListener("error", onError);
            const cleanup = () => {
                clearTimeout(timer);
                voice.removeEventListener("timeupdate", onTime);
                voice.removeEventListener("ended", onEnded);
                voice.removeEventListener("error", onError);
                voice.pause();
            };
            if (samePlace && voice.ended) {
                // paused in the breath after the line
                finish(350);
                return cleanup;
            }
            voice.play().catch((error: unknown) => {
                if (done || lineRef.current !== index) return;
                const name = (error as { name?: string } | null)?.name;
                // Refused by the browser: it waits here for a tap on play, instead of running through in silence.
                if (name === "NotAllowedError") setIsPlaying(false);
                else if (name !== "AbortError") finish(500);
            });
            return cleanup;
        }

        if (isStoryLine(action)) {
            if (!samePlace) shareRef.current = 0;
            let last = performance.now();
            const ticker = setInterval(() => {
                const now = performance.now();
                shareRef.current += ((now - last) * speedRef.current) / readingTime(action);
                last = now;
                if (shareRef.current < 1) {
                    setProgress(shareRef.current * 100);
                    return;
                }
                clearInterval(ticker);
                advance();
            }, TICK_MS);
            return () => clearInterval(ticker);
        }

        timer = setTimeout(advance, SKIP_MS);
        return () => clearTimeout(timer);
    }, [isPlaying, index, actions, take]);

    useEffect(() => () => {
        voiceRef.current?.pause();
        voiceRef.current = null;
    }, []);

    return {
        isPlaying,
        index,
        progress,
        speed,
        ended,
        canResume: resumeIndex > 0,
        toggle,
        playFrom,
        stop,
        close,
        cycleSpeed,
        previous: previousLine >= 0 ? () => goTo(previousLine) : null,
        next: nextLine >= 0 ? () => goTo(nextLine) : null,
    };
}
