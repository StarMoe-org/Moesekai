"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** The recording that sounds now: starting another one pauses it. */
let sounding: HTMLAudioElement | null = null;

interface Options {
    /** Seconds of silence at the start of the file, skipped the first time. */
    startAt?: number;
    volume?: number;
}

/** One of a page's recordings (a song's versions, an event's theme), loaded when it is first played. */
export function useExclusiveAudio(url: string, { startAt = 0, volume = 1 }: Options = {}) {
    const [state, setState] = useState({ url, isPlaying: false, progress: 0, duration: 0 });
    // Another server's file: from the start again.
    if (state.url !== url) setState({ url, isPlaying: false, progress: 0, duration: 0 });
    const audioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => () => {
        const audio = audioRef.current;
        audioRef.current = null;
        if (!audio) return;
        audio.pause();
        if (sounding === audio) sounding = null;
    }, [url]);

    const toggle = useCallback(() => {
        let audio = audioRef.current;
        if (!audio) {
            const created = new Audio(url);
            const report = (patch: Partial<typeof state>) => {
                if (audioRef.current === created) setState((current) => ({ ...current, ...patch }));
            };
            created.volume = volume;
            created.onplay = () => report({ isPlaying: true });
            created.onpause = () => report({ isPlaying: false });
            created.onended = () => report({ isPlaying: false });
            created.onloadedmetadata = () => report({ duration: created.duration });
            created.ontimeupdate = () => report({ progress: created.currentTime });
            if (startAt > 0) created.currentTime = startAt;
            audioRef.current = audio = created;
        }
        if (!audio.paused) {
            audio.pause();
            return;
        }
        if (sounding && sounding !== audio) sounding.pause();
        sounding = audio;
        audio.play().catch(console.error);
    }, [startAt, url, volume]);

    const seek = useCallback((progress: number) => {
        if (!audioRef.current) return;
        audioRef.current.currentTime = progress;
        setState((current) => ({ ...current, progress }));
    }, []);

    return { isPlaying: state.isPlaying, progress: state.progress, duration: state.duration, toggle, seek };
}
