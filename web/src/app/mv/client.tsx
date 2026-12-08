"use client";

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import MusicSelector from "@/components/deck-recommend/MusicSelector";
import { MvViewport } from "@/components/mv/MvViewport";
import { Banner, Button, Chip, EmptyState, LoadingState, PageContainer, Surface, isModalHistoryRoundTrip } from "@/components/md3";
import { mdSmartDisplay } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { replaceAssetSourceRegion, useTheme, type ServerSourceType } from "@/contexts/ThemeContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { getCharacterIconUrl, getMusicVocalAudioUrl } from "@/lib/assets";
import { COSTUME3D_REGIONS, costume3dRegions, type Costume3dRegion } from "@/lib/costume3d/config";
import { Costume3dUnavailableError, openClientOutput, openOutput, type Costume3dPublication } from "@/lib/costume3d/publication";
import { fetchMasterData } from "@/lib/fetch";
import { getCharacterName } from "@/lib/i18n";
import { replaceCurrentUrlSearchParams } from "@/lib/localized-path";
import { MV_REGIONS } from "@/lib/mv/core/config";
import type { MvStageLoad, MvStageNotes } from "@/lib/mv/stage";
import { normalizeMusicsData, type IMusicCategoryInfo, type IMusicInfo, type IMusicVocalInfo, type IOutsideCharacter } from "@/types/music";
import type { IGameChara } from "@/types/types";

const subscribeNever = () => () => {};

type Loaded<T> = { key: string; value: T } | { key: string; error: unknown };

/** Loads `load()` whenever `key` changes; null while it is on its way, or without a key. */
function useLoaded<T>(key: string | null, load: () => Promise<T>): { value: T | null; error: unknown } {
    const [state, setState] = useState<Loaded<T> | null>(null);
    useEffect(() => {
        if (!key) return;
        let cancelled = false;
        load().then(
            value => { if (!cancelled) setState({ key, value }); },
            (error: unknown) => { if (!cancelled) setState({ key, error }); },
        );
        return () => { cancelled = true; };
        // the key names everything `load` reads
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    if (!key || state?.key !== key) return { value: null, error: null };
    return "value" in state ? { value: state.value, error: null } : { value: null, error: state.error };
}

/** What the page reads of a server's game data: its songs, their vocals and who sings them, and how tall the characters are. */
interface GameData {
    musics: Map<number, IMusicInfo>;
    vocals: IMusicVocalInfo[];
    /** The names of the singers that are not characters of the game, by their id. */
    guests: Map<number, string>;
    /** The heights of the game's characters in metres, by character id. */
    heights: Map<number, number>;
}

async function loadGameData(server: ServerSourceType): Promise<GameData> {
    const [musics, categories, vocals, guests, characters] = await Promise.all([
        fetchMasterData<IMusicInfo[]>("musics.json", false, server),
        fetchMasterData<IMusicCategoryInfo[]>("musicCategories.json", false, server).catch(() => [] as IMusicCategoryInfo[]),
        fetchMasterData<IMusicVocalInfo[]>("musicVocals.json", false, server),
        fetchMasterData<IOutsideCharacter[]>("outsideCharacters.json", false, server).catch(() => [] as IOutsideCharacter[]),
        fetchMasterData<IGameChara[]>("gameCharacters.json", false, server),
    ]);
    return {
        musics: new Map(normalizeMusicsData(musics, categories).map(music => [music.id, music])),
        vocals,
        guests: new Map(guests.map(guest => [guest.id, guest.name])),
        // The table has the heights in centimetres.
        heights: new Map(characters.map(character => [character.id, character.height / 100])),
    };
}

/** The characters of the game the site has a portrait of. */
const PORTRAYED_CHARACTERS = 26;

/** One of those who sing a vocal: the name, and the portrait where the site has one. */
interface Singer {
    key: number;
    name: string;
    portrait: string | null;
}

/** Whether a song has a 3D music video. The video has the id of the song. */
function hasMv(music: IMusicInfo): boolean {
    return music.categories?.includes("mv") === true;
}

function MvContent() {
    const { t } = useI18n();
    const { t: translate } = useTranslation();
    const params = useSearchParams();
    const { serverSource, assetSource, hasHydratedThemeSettings } = useTheme();
    const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
    // The servers with a published output the player plays.
    const regions = useMemo(() => costume3dRegions().filter(region => MV_REGIONS.includes(region)), []);

    // What the reader asked for: the address first, then their choices on the page.
    const [initial] = useState(() => ({ musicId: params.get("musicId") ?? "", vocalId: Number(params.get("vocalId")) || null, server: params.get("server") }));
    const [musicId, setMusicId] = useState(initial.musicId);
    const [vocalId, setVocalId] = useState<number | null>(initial.vocalId);
    const [chosenRegion, setChosenRegion] = useState<Costume3dRegion | null>(null);
    const [notes, setNotes] = useState<MvStageNotes | null>(null);
    // Whether the frames on the stage are post-processed, or can be: null where they cannot be.
    const [postProcessing, setPostProcessing] = useState<boolean | null>(null);
    // How the frames go is asked for only while the panel that shows it is open.
    const [timed, setTimed] = useState(false);
    const [frameTimes, setFrameTimes] = useState<string | null>(null);
    // The server asked for: chosen on the page, named by the address, or the site's. One the player
    // does not play is not swapped for another; the page says so and offers those it plays.
    const addressRegion = COSTUME3D_REGIONS.find(region => region === initial.server) ?? null;
    const siteRegion = hydrated && hasHydratedThemeSettings ? serverSource as Costume3dRegion : null;
    const askedRegion = chosenRegion ?? addressRegion ?? siteRegion;
    const region: Costume3dRegion | null = askedRegion && regions.includes(askedRegion) ? askedRegion : null;
    const regionMissing = !region && askedRegion !== null;

    // A listing or game data that failed to load is asked for again on each try.
    const [attempt, setAttempt] = useState(0);
    const loadKey = region ? `${region} ${attempt}` : null;
    const output = useLoaded<Costume3dPublication>(loadKey, () => openOutput(region as string));
    const game = useLoaded<GameData>(loadKey, () => loadGameData(region as ServerSourceType));

    const music = game.value?.musics.get(Number(musicId)) ?? null;
    const vocals = useMemo(
        () => (music ? (game.value?.vocals ?? []).filter(vocal => vocal.musicId === music.id).sort((a, b) => a.seq - b.seq) : []),
        [game.value, music],
    );
    const vocal = vocals.find(entry => entry.id === vocalId) ?? vocals[0] ?? null;
    const playable = music !== null && hasMv(music);
    const regionAssets = region ? replaceAssetSourceRegion(assetSource, region as ServerSourceType) : assetSource;
    const audio = vocal ? getMusicVocalAudioUrl(vocal.assetbundleName, regionAssets) : null;

    // The address follows the choices, so that it can be shared and reloaded.
    const shownRegion = chosenRegion ?? addressRegion;
    const namedVocal = vocalId !== null && vocal?.id === vocalId ? vocalId : null;
    useEffect(() => {
        if (!hydrated) return;
        const write = () => {
            const next = new URLSearchParams();
            if (musicId) next.set("musicId", musicId);
            if (namedVocal !== null) next.set("vocalId", String(namedVocal));
            if (shownRegion) next.set("server", shownRegion);
            replaceCurrentUrlSearchParams(next);
        };
        write();
        // A song is chosen in a dialog, which has a history entry of its own while it is open and
        // goes back from it when it closes. What was written meanwhile went to that entry: the
        // one the page returns to is written again.
        const returned = () => {
            if (isModalHistoryRoundTrip()) write();
        };
        window.addEventListener("popstate", returned);
        return () => window.removeEventListener("popstate", returned);
    }, [hydrated, musicId, namedVocal, shownRegion]);

    const publication = output.value;
    const heights = game.value?.heights ?? null;
    const mvId = playable ? music.id : null;
    const stageLoad = useMemo<MvStageLoad | null>(
        () => (publication && heights && mvId !== null && region
            ? { models: publication, client: (directory: string) => openClientOutput(region, directory), mvId, audio, height: id => heights.get(id) }
            : null),
        [publication, region, heights, mvId, audio],
    );

    const header = (
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="type-headline-s text-on-surface">{t("page.mv.title")}</h1>
            <p className="type-body-m text-on-surface-variant">{t("page.mv.subtitle")}</p>
        </div>
    );

    // ---------------------------------------------------------------- what keeps the page from showing
    if (!hydrated || (!region && !regionMissing)) return <PageContainer wide>{header}<LoadingState /></PageContainer>;
    if (regionMissing || output.error || game.error) {
        const reason = regionMissing ? "region" : output.error instanceof Costume3dUnavailableError ? output.error.reason : "network";
        const status = reason === "region" ? "regionUnavailable" : reason === "format" ? "incompatible" : "loadFailed";
        return (
            <PageContainer wide>
                {header}
                <EmptyState
                    icon={mdSmartDisplay}
                    title={t(`page.mv.status.${status}`)}
                    description={reason === "region" ? t("page.mv.status.regionUnavailableMessage") : undefined}
                    action={reason === "region" ? (
                        <div className="flex flex-wrap justify-center gap-2">
                            {regions.map((entry, index) => (
                                <Button key={entry} variant={index === 0 ? "filled" : "tonal"} onClick={() => setChosenRegion(entry)}>
                                    {t("page.mv.status.useRegion", { region: entry.toUpperCase() })}
                                </Button>
                            ))}
                        </div>
                    ) : status === "loadFailed" ? (
                        <Button variant="tonal" onClick={() => setAttempt(n => n + 1)}>{t("page.mv.status.retry")}</Button>
                    ) : undefined}
                />
            </PageContainer>
        );
    }
    if (!publication || !game.value) return <PageContainer wide>{header}<LoadingState /></PageContainer>;

    const title = music ? translate("music", "title", music.title) || music.title : "";
    const guests = game.value.guests;
    // Two vocals of a song may share their caption; who sings tells them apart.
    const singersOf = (entry: IMusicVocalInfo): Singer[] => (entry.characters ?? []).map(singer => {
        const ofGame = singer.characterType === "game_character";
        return {
            key: singer.id,
            name: ofGame ? getCharacterName(t, singer.characterId) : guests.get(singer.characterId) ?? "",
            portrait: ofGame && singer.characterId <= PORTRAYED_CHARACTERS ? getCharacterIconUrl(singer.characterId) : null,
        };
    }).filter(singer => singer.name !== "");
    const noteKinds = notes ? Object.entries(notes).filter(([, details]) => Object.keys(details).length > 0) : [];

    return (
        <PageContainer wide className="sm:py-5">
            {header}
            <Banner tone="info" className="mb-4">{t(postProcessing === null ? "page.mv.experimentalNotice" : "page.mv.experimentalNoticeWithPost")}</Banner>
            {/* Laid out by the width the page has beside the site's navigation, not the window's. */}
            <div className="@container">
                <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
                    <div className="min-w-0">
                        {playable ? (
                            <MvViewport load={stageLoad} label={t("page.mv.stageLabel", { title })} onNotes={setNotes} onPostProcessing={setPostProcessing} onFrameTimes={timed ? setFrameTimes : undefined} />
                        ) : (
                            <div className="grid aspect-video place-items-center rounded-md3-lg bg-surface-container">
                                <EmptyState icon={mdSmartDisplay} title={music ? t("page.mv.status.noMv") : t("page.mv.selectMusicHint")} />
                            </div>
                        )}
                    </div>
                    <Surface tone="card" radius="xl" className="flex flex-col gap-4 self-start p-4">
                        <h2 className="type-title-m text-on-surface">{t("page.mv.selectMusic")}</h2>
                        <MusicSelector
                            selectedMusicId={musicId}
                            onSelect={id => {
                                setMusicId(id);
                                setVocalId(null);
                            }}
                            showRecommendations={false}
                            server={region as ServerSourceType}
                            filter={hasMv}
                        />
                        {vocals.length > 1 && (
                            <div className="flex flex-col gap-2">
                                <h2 className="type-title-m text-on-surface">{t("page.mv.vocal")}</h2>
                                <div className="flex flex-wrap gap-2">
                                    {vocals.map(entry => (
                                        <Chip key={entry.id} selected={vocal?.id === entry.id} onClick={() => setVocalId(entry.id)}>
                                            <span className="inline-flex items-center gap-1.5 align-middle">
                                                {translate("music", "vocalCaption", entry.caption) || entry.caption}
                                                <span className="flex items-center -space-x-1">
                                                    {singersOf(entry).map(singer => (singer.portrait ? (
                                                        <Image
                                                            key={singer.key}
                                                            src={singer.portrait}
                                                            alt={singer.name}
                                                            title={singer.name}
                                                            width={20}
                                                            height={20}
                                                            unoptimized
                                                            className="h-5 w-5 rounded-full bg-surface-container-high object-cover ring-1 ring-surface"
                                                        />
                                                    ) : (
                                                        <span key={singer.key} className="pl-2 type-label-s">{singer.name}</span>
                                                    )))}
                                                </span>
                                            </span>
                                        </Chip>
                                    ))}
                                </div>
                            </div>
                        )}
                    </Surface>
                </div>
            </div>
            {/* What this version of the player leaves out of the video, for those who look into it. */}
            {playable && noteKinds.length > 0 && (
                <details className="mt-6 rounded-md3-lg bg-surface-container-low px-4 py-3 type-body-s text-on-surface-variant" onToggle={event => setTimed(event.currentTarget.open)}>
                    <summary className="cursor-pointer type-label-l text-on-surface">{t("page.mv.notes.title")}</summary>
                    <p className="mt-2">{t("page.mv.notes.description")}</p>
                    {/* How the last frames went on this device, in milliseconds: what a report of a slow video should quote. */}
                    {timed && frameTimes && <p className="mt-2 font-mono" data-mv-frame-times>{frameTimes}</p>}
                    {noteKinds.map(([kind, details]) => (
                        <div key={kind} className="mt-3">
                            <h3 className="font-mono type-label-m text-on-surface">{kind} · {Object.keys(details).length}</h3>
                            <ul className="mt-1 max-h-48 overflow-y-auto font-mono">
                                {Object.entries(details).map(([detail, count]) => (
                                    <li key={detail} className="break-all">{detail}{count > 1 ? ` × ${count}` : ""}</li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </details>
            )}
        </PageContainer>
    );
}

export default function MvClient() {
    return (
        <MainLayout>
            <Suspense fallback={<LoadingState />}>
                <MvContent />
            </Suspense>
        </MainLayout>
    );
}
