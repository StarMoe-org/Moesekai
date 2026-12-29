import { useSyncExternalStore } from "react";

let settable: boolean | undefined;

/** On an iPhone only its own buttons set the volume: an element stays at 1 whatever a page writes. */
export function canSetVolume(): boolean {
    if (settable === undefined) {
        const audio = document.createElement("audio");
        audio.volume = 0.5;
        settable = audio.volume === 0.5;
    }
    return settable;
}

const never = () => () => {};

/** Whether a volume slider would do anything here. Muting always works. */
export function useCanSetVolume(): boolean {
    return useSyncExternalStore(never, canSetVolume, () => true);
}
