/**
 * Web Audio is an ambient sound to an iPhone: its side switch mutes it, with nothing on the screen to say so.
 * Music that was asked for is playback. Only Safari has the setting; it is set on play, never on opening a page,
 * because it takes over from what another app is playing. As playback it also goes on behind the home screen:
 * a player whose picture stops there has to pause by itself.
 */
export function setAudioSession(type: "playback" | "auto") {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = type;
}
