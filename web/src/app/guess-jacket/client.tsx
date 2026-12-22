"use client";

import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "@/components/LocalizedLink";
import { usePathname, useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import { Button, Icon, IconButton, SegmentedButton, TextField, LoadingIndicator, LoadingState, ErrorState } from "@/components/md3";
import ShareQrCode from "@/components/common/ShareQrCode";
import NumberField from "@/components/common/NumberField";
import AnswerReveal from "@/components/games/AnswerReveal";
import RoundScoreboard from "@/components/games/RoundScoreboard";
import { getAssetSourceFallbackOrder, getMusicJacketUrl } from "@/lib/assets";
import { replaceAssetSourceRegion, useTheme } from "@/contexts/ThemeContext";
import { fetchMasterDataForServer } from "@/lib/fetch";
import { loadTranslations, type TranslationData } from "@/lib/translations";
import { ServerRegionLabel } from "@/components/common/ServerRegion";
import { mdShare, mdRefresh, mdArrowForward } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useNotice } from "@/hooks/useNotice";
import { useOpenAtTop } from "@/hooks/useOpenAtTop";
import { finishedGameStore } from "@/lib/finished-game";
import {
    DISTORTION_LABEL_KEYS,
    SeededRandom,
    drawDistortions,
    drawRoundPicture,
    loadFirstPicture,
    type ActiveDistortion,
    type PictureCrop,
} from "@/lib/guess-game";
import type { IMusicInfo } from "@/types/music";

const ROUNDS_PER_GAME = 10;
const OPTIONS_PER_ROUND_DEFAULT = 10;
const OPTIONS_CHOICES = [4, 6, 8, 10] as const;
const BASE_SCORE_PER_ROUND = 1000;
const FEEDBACK_DURATION = 3000;
const NOTICE_DURATION = 1500;
const MAX_STRIKES_PER_ROUND = 3;
const MIN_TIME = 5;
const MAX_TIME = 120;
const PICTURE_SIZE = 320;

type GameState = "setup" | "playing" | "result";
type Difficulty = "easy" | "normal" | "hard" | "extreme";
type ServerScope = "jp" | "cn";

interface GameSettings {
    server: ServerScope;
    seed: string;
    difficulty: Difficulty;
    timeLimit: number;
    optionsCount: number;
}

interface RoundQuestion {
    music: IMusicInfo;
    options: IMusicInfo[];
}

interface RoundResult {
    round: number;
    music: IMusicInfo;
    /** The picture that was shown; null when none could be loaded. */
    imageUrl: string | null;
    guess: IMusicInfo | null;
    isCorrect: boolean;
    score: number;
    timeTaken: number;
    multiplier: number;
    distortions?: ActiveDistortion[];
}

function getDifficultyMultiplier(difficulty: Difficulty): number {
    if (difficulty === "easy") return 0.8;
    if (difficulty === "hard") return 1.5;
    if (difficulty === "extreme") return 2.2;
    return 1.0;
}

function getCropSize(difficulty: Difficulty): number {
    if (difficulty === "easy") return 380;
    if (difficulty === "hard") return 200;
    if (difficulty === "extreme") return 150;
    return 280;
}

const finishedGame = finishedGameStore<{ settings: GameSettings; results: RoundResult[] }>("guess_jacket");
const newSeed = () => Math.random().toString(36).substring(7);

function GuessJacketContent() {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const { notify, copyLink, notice: snackbar } = useNotice();
    const { headingRef, openAtTop } = useOpenAtTop<HTMLHeadingElement>();

    const [gameState, setGameState] = useState<GameState>("setup");
    const [musics, setMusics] = useState<IMusicInfo[]>([]);
    const [translations, setTranslations] = useState<TranslationData | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [settings, setSettings] = useState<GameSettings>({
        server: "jp",
        seed: newSeed(),
        difficulty: "normal",
        timeLimit: 30,
        optionsCount: OPTIONS_PER_ROUND_DEFAULT,
    });

    const [rounds, setRounds] = useState<RoundQuestion[]>([]);
    const [currentRound, setCurrentRound] = useState(0);
    const [currentResults, setCurrentResults] = useState<RoundResult[]>([]);
    const [timeLeft, setTimeLeft] = useState(0);
    const [isRoundActive, setIsRoundActive] = useState(false);
    /** The picture of the round on show; without one it is still loading, or could not be loaded. */
    const [picture, setPicture] = useState<{ image: HTMLImageElement; url: string; crop: PictureCrop; distortions: ActiveDistortion[] } | null>(null);
    const [strikes, setStrikes] = useState(0);
    const [combo, setCombo] = useState(0);
    const [feedbackResult, setFeedbackResult] = useState<RoundResult | null>(null);
    const [disabledOptionIds, setDisabledOptionIds] = useState<number[]>([]);
    const [roundNotice, setRoundNotice] = useState("");

    /** Set as a round begins and cleared as it ends: a late picture or a second click counts for nothing. */
    const openRoundRef = useRef<number | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const feedbackTimerRef = useRef<NodeJS.Timeout | null>(null);
    const noticeTimerRef = useRef<NodeJS.Timeout | null>(null);
    const initializedRef = useRef(false);

    useLayoutEffect(() => {
        if (initializedRef.current) return;
        initializedRef.current = true;

        const finished = finishedGame.restore(pathname);
        if (finished) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- known only in the browser
            setSettings(finished.settings);
            setCurrentResults(finished.results);
            setGameState("result");
            return;
        }

        const seedParam = searchParams.get("seed");
        const difficultyParam = searchParams.get("difficulty");
        const timeParam = searchParams.get("time");
        const optionsParam = searchParams.get("options");
        const serverParam = searchParams.get("server");

        const safeDifficulty: Difficulty =
            difficultyParam === "easy" || difficultyParam === "normal" || difficultyParam === "hard" || difficultyParam === "extreme"
                ? difficultyParam
                : "normal";

        const timeFromQuery = timeParam === null ? NaN : Number(timeParam);
        const safeTime = Number.isFinite(timeFromQuery)
            ? Math.max(MIN_TIME, Math.min(MAX_TIME, Math.round(timeFromQuery)))
            : 30;

        const optionsFromQuery = optionsParam === null ? NaN : Number(optionsParam);
        const safeOptions = Number.isFinite(optionsFromQuery) && (OPTIONS_CHOICES as readonly number[]).includes(optionsFromQuery)
            ? optionsFromQuery
            : OPTIONS_PER_ROUND_DEFAULT;

        const safeServer: ServerScope = serverParam === "cn" ? "cn" : "jp";

        setSettings((prev) => ({
            ...prev,
            seed: seedParam || prev.seed,
            difficulty: safeDifficulty,
            timeLimit: safeTime,
            optionsCount: safeOptions,
            server: safeServer,
        }));
    }, [pathname, searchParams]);

    useEffect(() => {
        if (gameState === "result") finishedGame.save({ settings, results: currentResults });
    }, [gameState, settings, currentResults]);

    const loadRequestRef = useRef(0);
    const loadMusics = useCallback(async () => {
        const request = ++loadRequestRef.current;
        setIsLoading(true);
        setLoadError("");
        try {
            const [data, translationsData] = await Promise.all([
                fetchMasterDataForServer<IMusicInfo[]>(settings.server, "musics.json"),
                loadTranslations(),
            ]);
            if (request !== loadRequestRef.current) return;
            const validMusics = data.filter((music) =>
                Boolean(music.assetbundleName && music.title && music.id > 0)
            );
            setMusics(validMusics);
            setTranslations(translationsData);
        } catch (error) {
            if (request !== loadRequestRef.current) return;
            console.error("Failed to load musics", error);
            setLoadError(t("page.guessJacket.common.errors.musicLoadFailed"));
        }
        setIsLoading(false);
    }, [settings.server, t]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- shows that it is loading
        loadMusics();
    }, [loadMusics]);

    useEffect(() => {
        return () => {
            openRoundRef.current = null;
            if (feedbackTimerRef.current) {
                clearTimeout(feedbackTimerRef.current);
            }
            if (noticeTimerRef.current) {
                clearTimeout(noticeTimerRef.current);
            }
        };
    }, []);

    const getCnTitle = useCallback((jpTitle: string) => {
        return translations?.music?.title?.[jpTitle] ?? "";
    }, [translations]);

    const getDisplayTitle = useCallback((music: IMusicInfo) => {
        const jp = music.title;
        const cn = getCnTitle(jp);
        return {
            jp,
            cn,
        };
    }, [getCnTitle]);

    const currentQuestion = rounds[currentRound];
    const currentTotalScore = currentResults.reduce((total, result) => total + result.score, 0);

    const getShareUrl = useCallback(() => {
        if (typeof window === "undefined") return "";

        const params = new URLSearchParams();
        params.set("seed", settings.seed);
        params.set("difficulty", settings.difficulty);
        params.set("time", settings.timeLimit.toString());
        params.set("options", settings.optionsCount.toString());
        params.set("server", settings.server);
        return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    }, [settings]);

    const copyShareLink = () => copyLink(getShareUrl(), t("page.guessJacket.single.shareCopied"));

    const buildRounds = useCallback((pool: IMusicInfo[], seed: string, optionsCount: number): RoundQuestion[] => {
        const deckRandom = new SeededRandom(`${seed}-deck`);
        const selectedSongs = deckRandom.pickMultiple(pool, ROUNDS_PER_GAME);

        return selectedSongs.map((music, roundIndex) => {
            const optionRandom = new SeededRandom(`${seed}-options-${roundIndex}-${music.id}`);
            const distractors = optionRandom.pickMultiple(
                pool.filter((candidate) => candidate.id !== music.id),
                optionsCount - 1
            );
            const mixed = optionRandom.pickMultiple([...distractors, music], optionsCount);
            return {
                music,
                options: mixed,
            };
        });
    }, []);

    const showTransientNotice = useCallback((message: string) => {
        setRoundNotice(message);
        if (noticeTimerRef.current) {
            clearTimeout(noticeTimerRef.current);
        }
        noticeTimerRef.current = setTimeout(() => {
            setRoundNotice("");
        }, NOTICE_DURATION);
    }, []);

    const startRound = useCallback(async (question: RoundQuestion, roundIndex: number) => {
        if (feedbackTimerRef.current) {
            clearTimeout(feedbackTimerRef.current);
        }

        openRoundRef.current = roundIndex;
        setFeedbackResult(null);
        setPicture(null);
        setTimeLeft(settings.timeLimit);
        setStrikes(0);
        setDisabledOptionIds([]);
        setRoundNotice("");
        setIsRoundActive(false);

        // A song that the chosen server has no jacket for is shown with the Japanese one.
        const regions: ServerScope[] = settings.server === "cn" ? ["cn", "jp"] : ["jp"];
        const loaded = await loadFirstPicture(regions
            .flatMap((region) => getAssetSourceFallbackOrder(replaceAssetSourceRegion(assetSource, region)))
            .map((source) => getMusicJacketUrl(question.music.assetbundleName, source)));
        if (openRoundRef.current !== roundIndex) return;

        if (loaded) {
            const { image, url } = loaded;
            const size = getCropSize(settings.difficulty);
            const cropRandom = new SeededRandom(`${settings.seed}-crop-${roundIndex}-${question.music.id}`);
            const crop = {
                x: Math.floor(cropRandom.next() * (Math.max(0, image.width - size) + 1)),
                y: Math.floor(cropRandom.next() * (Math.max(0, image.height - size) + 1)),
                size,
            };
            const distortions = settings.difficulty === "extreme"
                ? drawDistortions(new SeededRandom(`${settings.seed}-dist-${roundIndex}`))
                : [];
            setPicture({ image, url, crop, distortions });
        } else {
            setTimeLeft(0); // The timer ends the round.
        }
        setIsRoundActive(true);
    }, [assetSource, settings.difficulty, settings.seed, settings.timeLimit, settings.server]);

    useEffect(() => {
        if (!canvasRef.current || !picture) return;
        drawRoundPicture(canvasRef.current, picture.image, picture.crop, PICTURE_SIZE, {
            distortions: picture.distortions,
            vivid: settings.difficulty === "hard",
        });
    }, [picture, settings.difficulty]);

    const finishRound = useCallback((guessMusicId: number | null) => {
        if (openRoundRef.current !== currentRound || !currentQuestion) return;
        openRoundRef.current = null;
        setIsRoundActive(false);

        const isCorrect = guessMusicId === currentQuestion.music.id;
        const timeTaken = settings.timeLimit - timeLeft;

        let roundScore = 0;
        let multiplier = 1;

        if (isCorrect) {
            const timeFactor = Math.max(0.1, timeLeft / settings.timeLimit);
            const diffMultiplier = getDifficultyMultiplier(settings.difficulty);
            const newCombo = strikes === 0 ? combo + 1 : 0;
            setCombo(newCombo);

            multiplier = 1 + Math.max(0, newCombo - 1) * 0.5;
            roundScore = Math.floor(BASE_SCORE_PER_ROUND * timeFactor * diffMultiplier * multiplier);
        } else {
            setCombo(0);
        }

        const result: RoundResult = {
            round: currentRound,
            music: currentQuestion.music,
            imageUrl: picture?.url ?? null,
            guess: currentQuestion.options.find((option) => option.id === guessMusicId) ?? null,
            isCorrect,
            score: roundScore,
            timeTaken,
            multiplier,
            distortions: picture?.distortions,
        };

        setCurrentResults((prev) => [...prev, result]);
        setFeedbackResult(result);

        feedbackTimerRef.current = setTimeout(() => {
            if (currentRound < ROUNDS_PER_GAME - 1) {
                const nextRound = currentRound + 1;
                setCurrentRound(nextRound);
                const nextQuestion = rounds[nextRound];
                if (nextQuestion) {
                    startRound(nextQuestion, nextRound);
                }
            } else {
                setFeedbackResult(null);
                setGameState("result");
                openAtTop();
            }
        }, FEEDBACK_DURATION);
    }, [combo, picture, currentQuestion, currentRound, rounds, openAtTop, settings.difficulty, settings.timeLimit, startRound, strikes, timeLeft]);

    const handleGuess = useCallback((musicId: number | null) => {
        if (!isRoundActive || !currentQuestion) return;

        const isCorrect = musicId === currentQuestion.music.id;

        if (!isCorrect && musicId !== null && strikes < MAX_STRIKES_PER_ROUND - 1) {
            setStrikes((prev) => prev + 1);
            setTimeLeft((prev) => prev * 0.5);
            setCombo(0);
            setDisabledOptionIds((prev) => (prev.includes(musicId) ? prev : [...prev, musicId]));
            showTransientNotice(t("page.guessJacket.single.wrongTimePenalty"));
            return;
        }

        finishRound(musicId);
    }, [currentQuestion, finishRound, isRoundActive, showTransientNotice, strikes, t]);

    useEffect(() => {
        if (!isRoundActive) return;
        if (timeLeft <= 0) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock below has run out
            finishRound(null);
            return;
        }

        const timer = setInterval(() => {
            setTimeLeft((prev) => Math.max(0, prev - 0.1));
        }, 100);

        return () => clearInterval(timer);
    }, [finishRound, isRoundActive, timeLeft]);

    const startGame = useCallback(() => {
        if (isLoading) return;

        const validPool = musics.filter((music) => music.assetbundleName && music.title);
        const requiredPoolSize = Math.max(ROUNDS_PER_GAME, settings.optionsCount);

        if (validPool.length < requiredPoolSize) {
            notify(t("page.guessJacket.common.errors.deckInsufficient", { count: validPool.length }));
            return;
        }

        const builtRounds = buildRounds(validPool, settings.seed, settings.optionsCount);
        setRounds(builtRounds);
        setCurrentRound(0);
        setCurrentResults([]);
        setCombo(0);
        finishedGame.clear();
        setGameState("playing");
        openAtTop();
        startRound(builtRounds[0], 0);
    }, [buildRounds, isLoading, musics, notify, openAtTop, settings.optionsCount, settings.seed, startRound, t]);

    const handleNextRound = useCallback(() => {
        if (feedbackTimerRef.current) {
            clearTimeout(feedbackTimerRef.current);
        }

        if (currentRound < ROUNDS_PER_GAME - 1) {
            const nextRound = currentRound + 1;
            setCurrentRound(nextRound);
            const nextQuestion = rounds[nextRound];
            if (nextQuestion) {
                startRound(nextQuestion, nextRound);
            }
        } else {
            setFeedbackResult(null);
            setGameState("result");
            openAtTop();
        }
    }, [currentRound, openAtTop, rounds, startRound]);

    const playAgain = () => {
        finishedGame.clear();
        setSettings((prev) => ({ ...prev, seed: newSeed() }));
        setGameState("setup");
        openAtTop();
    };

    const formatTime = (seconds: number) => `${Math.max(0, seconds).toFixed(1)}s`;
    const getServerLabel = useCallback((server: ServerScope) => t(`page.guessJacket.common.serverLabels.${server}`), [t]);
    const getServerShortLabel = useCallback((server: ServerScope) => t(`page.guessJacket.common.serverLabels.${server}Short`), [t]);
    const getDifficultyLabel = useCallback((difficulty: Difficulty) => t(`page.guessJacket.common.difficultyLabels.${difficulty}`), [t]);
    const getDistortionLabel = useCallback((distortion: ActiveDistortion) => t(`page.guessJacket.common.distortions.${DISTORTION_LABEL_KEYS[distortion.type]}`), [t]);
    const getLocalizedMusicTitle = useCallback((title: ReturnType<typeof getDisplayTitle> | null) => {
        if (!title) return t("page.guessJacket.common.noTranslation");
        return title.cn || t("page.guessJacket.common.noTranslation");
    }, [t]);
    const formatGuessedTitle = useCallback((guess: IMusicInfo | null) => {
        if (!guess) return t("page.guessJacket.common.timeout");
        const guessed = getDisplayTitle(guess);
        return `${guessed.jp} / ${getLocalizedMusicTitle(guessed)}`;
    }, [getDisplayTitle, getLocalizedMusicTitle, t]);

    const potentialScore = useMemo(() => {
        if (!isRoundActive) return 0;

        const timeFactor = Math.max(0.1, timeLeft / settings.timeLimit);
        const difficultyFactor = getDifficultyMultiplier(settings.difficulty);
        const previewComboMultiplier = combo > 0 ? 1 + combo * 0.5 : 1;

        return Math.floor(BASE_SCORE_PER_ROUND * timeFactor * difficultyFactor * previewComboMultiplier);
    }, [combo, isRoundActive, settings.difficulty, settings.timeLimit, timeLeft]);

    if (gameState === "result") {
        const shareUrl = getShareUrl();

        return (
            <MainLayout>
                <div className="min-h-screen">
                    <div className="container mx-auto px-4 py-8 pb-20">
                        <div className="max-w-4xl mx-auto rounded-md3-xl overflow-hidden bg-surface-container-low text-on-surface">
                            <div className="p-8 text-center border-b border-outline-variant">
                                <div className="inline-flex items-center gap-2 px-4 py-2 border border-outline-variant bg-primary-container rounded-full mb-4">
                                    <span className="text-on-primary-container type-label-m type-emphasized">{t("page.guessWho.single.gameOverBadge")}</span>
                                </div>
                                <h1 ref={headingRef} tabIndex={-1} className="type-headline-l type-emphasized text-on-surface mb-2 outline-none">{t("page.guessJacket.single.challengeComplete")}</h1>
                                <p className="type-title-l text-on-surface-variant mb-6">{t("page.guessJacket.single.finalScore")}</p>
                                <div className="type-display-l type-emphasized text-primary mb-8 tabular-nums">{currentTotalScore}</div>

                                <div className="flex flex-col md:flex-row items-center justify-center gap-8 bg-surface-container-high rounded-md3-lg p-6 mb-8">
                                    <div className="text-left space-y-2 type-body-m text-on-surface-variant">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessJacket.common.seed")}</span>
                                            <code className="bg-surface-container-high px-2 py-1 rounded-md3-xs border border-outline-variant font-mono text-on-surface ">{settings.seed}</code>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessJacket.common.server")}</span>
                                            <span className="font-bold text-on-surface "><ServerRegionLabel server={settings.server} label={getServerLabel(settings.server)} /></span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessJacket.common.difficulty")}</span>
                                            <span className="font-bold text-primary">{getDifficultyLabel(settings.difficulty)}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessJacket.common.timeLimit")}</span>
                                            <span className="text-on-surface ">{settings.timeLimit}{t("page.guessJacket.common.secondsSuffix")}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessJacket.common.questionCount")}</span>
                                            <span className="text-on-surface ">{t("page.guessJacket.common.questionCountValue", { rounds: ROUNDS_PER_GAME, options: settings.optionsCount })}</span>
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-center gap-2">
                                        <ShareQrCode url={shareUrl} alt={t("page.guessMusic.results.qrAlt")} className="h-[120px] w-[120px] shadow-elev-1 border border-outline-variant" />
                                        <span className="type-label-m text-on-surface-variant type-emphasized">{t("page.guessJacket.single.scanToChallenge")}</span>
                                    </div>
                                </div>

                                <div className="flex flex-wrap justify-center gap-4">
                                    <Button
                                        onClick={copyShareLink}
                                        variant="tonal" size="m" className="max-w-full"
                                    >
                                        {t("page.guessJacket.single.copyLink")}
                                    </Button>
                                    <Button
                                        onClick={playAgain}
                                        variant="filled" size="m"
                                    >
                                        {t("page.guessJacket.single.playAgainNewSeed")}
                                    </Button>
                                </div>
                            </div>

                            <div className="p-4 sm:p-8 bg-surface-container">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
                                    {currentResults.map((result) => (
                                        <Link
                                            href={`/music/${result.music.id}`}
                                            key={result.round}
                                            className={`state-layer focus-ring block p-4 rounded-md3-md border transition-shadow hover:shadow-elev-2 ${result.isCorrect ? "bg-primary-container text-on-primary-container border-primary/30" : "bg-error-container text-on-error-container border-error/30"}`}
                                        >
                                            <div className="flex gap-4">
                                                <div className="w-16 h-16 relative rounded-md3-sm overflow-hidden shadow-elev-1 ring-1 ring-outline-variant shrink-0">
                                                    <Image
                                                        src={result.imageUrl ?? getMusicJacketUrl(result.music.assetbundleName, replaceAssetSourceRegion(assetSource, settings.server))}
                                                        alt={result.music.title}
                                                        fill
                                                        className="object-cover"
                                                        unoptimized
                                                    />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <div className="type-label-m type-emphasized mb-0.5">
                                                        {t("page.guessWho.single.roundLabel", { round: result.round + 1 })}
                                                    </div>
                                                    <div className="type-emphasized type-title-m leading-tight mb-1">
                                                        {result.isCorrect ? t("page.guessJacket.common.correct") : t("page.guessJacket.common.wrong")}
                                                    </div>
                                                    {!result.isCorrect && (
                                                        <div className="type-label-m text-error font-bold bg-surface-container-lowest inline-block px-1 rounded-md3-xs mb-1">
                                                            {t("page.guessJacket.common.selectedGuess", { name: formatGuessedTitle(result.guess) })}
                                                        </div>
                                                    )}
                                                    <div className="type-body-m truncate font-bold">{getDisplayTitle(result.music).jp}</div>
                                                    <div className="type-label-m truncate">{getLocalizedMusicTitle(getDisplayTitle(result.music))}</div>
                                                    <div className="type-label-m tabular-nums">{t("page.guessJacket.common.usedTime", { time: formatTime(result.timeTaken) })}</div>
                                                </div>
                                                <div className="flex flex-col items-end shrink-0">
                                                    <div className="type-title-m font-bold tabular-nums">+{result.score}</div>
                                                    {result.multiplier > 1 && (
                                                        <div className="type-label-m font-bold bg-primary text-on-primary px-1.5 rounded-md3-xs">
                                                            x{result.multiplier.toFixed(1)} Combo
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            {result.distortions && result.distortions.length > 0 && (
                                                <div className="flex flex-wrap justify-end gap-1 px-1 mt-1">
                                                    {result.distortions.map((d, i) => (
                                                        <span key={i} className="type-label-s px-1.5 py-0.5 bg-inverse-surface text-inverse-on-surface rounded-md3-xs font-bold shadow-elev-1 whitespace-nowrap">
                                                            {getDistortionLabel(d)}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </Link>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                {snackbar}
            </MainLayout>
        );
    }

    if (gameState === "playing" && currentQuestion) {
        return (
            <MainLayout>
                <div className="min-h-screen">
                    <div className="container mx-auto px-3 py-2 sm:px-4 sm:py-4 flex flex-col relative">
                        {feedbackResult && (
                            <AnswerReveal
                                correct={feedbackResult.isCorrect}
                                verdict={feedbackResult.isCorrect ? t("page.guessJacket.single.feedbackCorrect") : t("page.guessJacket.single.feedbackWrong")}
                                imageUrl={feedbackResult.imageUrl}
                                imageClassName="aspect-square"
                                hint={t("page.guessJacket.single.clickContinue", { seconds: FEEDBACK_DURATION / 1000 })}
                                onContinue={handleNextRound}
                                returnFocusRef={headingRef}
                            >
                                <span className="block type-headline-s font-bold mb-1">{getDisplayTitle(feedbackResult.music).jp}</span>
                                <span className="block type-body-l mb-1">{getLocalizedMusicTitle(getDisplayTitle(feedbackResult.music))}</span>
                                {!feedbackResult.isCorrect && (
                                    <span className="block type-body-m">
                                        {feedbackResult.imageUrl === null
                                            ? t("page.guessJacket.common.errors.jacketLoadFailed")
                                            : t("page.guessJacket.common.answer", { name: formatGuessedTitle(feedbackResult.guess) })}
                                    </span>
                                )}
                            </AnswerReveal>
                        )}

                        <RoundScoreboard
                            headingRef={headingRef}
                            round={currentRound + 1}
                            rounds={ROUNDS_PER_GAME}
                            seed={settings.seed}
                            score={currentTotalScore}
                            potentialScore={isRoundActive ? potentialScore : null}
                            combo={combo}
                            notice={roundNotice}
                            strikes={strikes}
                            maxStrikes={MAX_STRIKES_PER_ROUND}
                            timeLeft={timeLeft}
                            timeLimit={settings.timeLimit}
                        />

                        <div className="flex flex-col lg:flex-row items-center lg:items-start justify-start lg:justify-center gap-3 sm:gap-6 pb-3 sm:pb-8">
                            <div className="flex flex-col items-center gap-2 sm:gap-4 shrink-0">
                                <div className="relative size-[min(44vw,176px,24dvh)] sm:size-[320px] rounded-md3-lg overflow-hidden shadow-elev-3 ring-4 ring-outline-variant bg-surface-container-high shrink-0">
                                    {picture && <canvas ref={canvasRef} width={PICTURE_SIZE} height={PICTURE_SIZE} className="w-full h-full" />}
                                    {isRoundActive && picture && picture.distortions.length > 0 && (
                                        <div className="absolute top-2 right-2 flex flex-col gap-1 items-end pointer-events-none">
                                            {picture.distortions.map((d) => (
                                                <span key={d.type} className="px-2 py-1 bg-error text-on-error type-label-m font-bold rounded-md3-xs shadow-elev-1 opacity-90">
                                                    {getDistortionLabel(d)}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {!isRoundActive && !feedbackResult && (
                                        <div className="absolute inset-0 flex items-center justify-center bg-scrim/60">
                                            <LoadingIndicator contained aria-label={t("page.guessJacket.single.loadingImage")} />
                                        </div>
                                    )}
                                </div>

                                <div className="type-label-s sm:type-label-m text-on-surface-variant text-center px-4 lg:max-w-[320px]">
                                    {t("page.guessJacket.single.chooseHint", { count: settings.optionsCount })}
                                </div>
                            </div>

                            <div className="w-full lg:flex-1 max-w-4xl p-2.5 sm:p-4 bg-surface-container rounded-md3-xl shadow-elev-1">
                                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                    {currentQuestion.options.map((option, index) => {
                                        const isDisabled = !isRoundActive || disabledOptionIds.includes(option.id);
                                        return (
                                            <button
                                                key={`${currentRound}-${option.id}`}
                                                onClick={() => handleGuess(option.id)}
                                                disabled={isDisabled}
                                                className={`state-layer focus-ring text-left px-2.5 sm:px-4 py-2.5 sm:py-3 rounded-md3-md border transition-all ${isDisabled
                                                    ? "bg-surface-container-high text-on-surface-variant border-outline-variant cursor-not-allowed"
                                                    : "bg-surface-container-lowest hover:border-primary hover:bg-primary-container text-on-surface border-outline-variant "
                                                    }`}
                                            >
                                                <span className="flex items-baseline gap-1.5 sm:block">
                                                    <span className="shrink-0 type-label-s sm:type-label-m font-mono text-on-surface-variant sm:mr-2">{String(index + 1).padStart(2, "0")}</span>
                                                    <span className="min-w-0 font-bold type-label-m sm:type-body-l block truncate">{getDisplayTitle(option).jp}</span>
                                                </span>
                                                <span className="type-label-s sm:type-label-m text-on-surface-variant mt-0.5 sm:mt-1 block truncate">{getLocalizedMusicTitle(getDisplayTitle(option))}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </MainLayout>
        );
    }

    return (
        <MainLayout>
            <div className="min-h-screen pt-8 pb-20">
                <div className="container mx-auto px-4 max-w-2xl">
                    <div className="text-center mb-10">
                        <div className="inline-flex items-center gap-2 px-4 py-2 border border-outline-variant bg-primary-container rounded-full mb-4 shadow-elev-1">
                            <span className="text-on-primary-container type-label-m type-emphasized">{t("page.guessJacket.badge")}</span>
                        </div>
                        <h1 ref={headingRef} tabIndex={-1} className="outline-none type-headline-l type-emphasized text-on-surface mb-2 ">{t("page.guessJacket.title")} <span className="text-primary">?</span></h1>
                        <p className="text-on-surface-variant font-medium">{t("page.guessJacket.description")}</p>
                        <Link
                            href="/guess-jacket/multiplayer/"
                            className="state-layer focus-ring inline-flex items-center gap-2 mt-4 px-6 py-2.5 bg-primary text-on-primary rounded-full font-bold type-body-m shadow-elev-2 hover:shadow-elev-3 transition-all "
                        >
                            <span>{t("page.guessJacket.single.multiplayerMode")}</span>
                            <Icon path={mdArrowForward} size={20} />
                        </Link>
                    </div>

                    {/* Every setting is a title-s label over a 40px control; single choices are segmented buttons. */}
                    <div className="bg-surface-container-low text-on-surface p-4 sm:p-8 rounded-md3-xl space-y-6">
                        <div>
                            <label htmlFor="guess-jacket-seed" className="mb-2 block type-title-s text-on-surface">{t("page.guessJacket.single.seedSetting")}</label>
                            <div className="flex gap-2">
                                <TextField
                                    id="guess-jacket-seed"
                                    type="text"
                                    value={settings.seed}
                                    onChange={(event) => setSettings((prev) => ({ ...prev, seed: event.target.value }))}
                                    containerClassName="min-w-0 flex-1" className="font-mono"
                                    trailing={
                                        <IconButton
                                            onClick={() => setSettings((prev) => ({ ...prev, seed: newSeed() }))}
                                            icon={mdRefresh}
                                            size="xs"
                                            className="mr-1"
                                            label={t("page.guessJacket.single.regenerateSeed")}
                                        />
                                    }
                                />
                                <Button onClick={copyShareLink} variant="tonal" icon={mdShare}>
                                    {t("page.guessJacket.single.share")}
                                </Button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div>
                                <span className="mb-2 block type-title-s text-on-surface">{t("page.guessJacket.single.serverScope")}</span>
                                <SegmentedButton
                                    aria-label={t("page.guessJacket.single.serverScope")}
                                    value={settings.server}
                                    onValueChange={(server) => setSettings((prev) => ({ ...prev, server }))}
                                    options={(["jp", "cn"] as ServerScope[]).map((s) => ({ value: s, label: <ServerRegionLabel server={s} label={getServerShortLabel(s)} /> }))}
                                />
                            </div>
                            <div>
                                <label htmlFor="guess-jacket-time" className="mb-2 block type-title-s text-on-surface">{t("page.guessJacket.single.roundTime")}</label>
                                <NumberField
                                    id="guess-jacket-time"
                                    value={settings.timeLimit}
                                    min={MIN_TIME}
                                    max={MAX_TIME}
                                    onCommit={(timeLimit) => setSettings((prev) => ({ ...prev, timeLimit }))}
                                    containerClassName="w-full" className="font-mono"
                                />
                            </div>
                        </div>

                        <div>
                            <span className="mb-2 block type-title-s text-on-surface">{t("page.guessJacket.single.difficultySetting")}</span>
                            <SegmentedButton
                                aria-label={t("page.guessJacket.single.difficultySetting")}
                                value={settings.difficulty}
                                onValueChange={(difficulty) => setSettings((prev) => ({ ...prev, difficulty }))}
                                options={(["easy", "normal", "hard", "extreme"] as Difficulty[]).map((difficulty) => ({ value: difficulty, label: getDifficultyLabel(difficulty) }))}
                            />
                        </div>

                        <div>
                            <span className="mb-2 block type-title-s text-on-surface">{t("page.guessJacket.single.optionsCount")}</span>
                            <SegmentedButton
                                aria-label={t("page.guessJacket.single.optionsCount")}
                                value={String(settings.optionsCount)}
                                onValueChange={(count) => setSettings((prev) => ({ ...prev, optionsCount: Number(count) }))}
                                options={OPTIONS_CHOICES.map((count) => ({ value: String(count), label: t("page.guessJacket.common.optionCountLabel", { count }) }))}
                            />
                        </div>

                        <ul className="list-disc space-y-1 rounded-md3-lg bg-surface-container p-4 pl-8 type-body-m text-on-surface-variant marker:text-primary">
                            <li>{t("page.guessJacket.single.rules.roundCount", { rounds: ROUNDS_PER_GAME, options: settings.optionsCount })}</li>
                            <li>{t("page.guessJacket.single.rules.strikes", { strikes: MAX_STRIKES_PER_ROUND })}</li>
                            <li>{t("page.guessJacket.single.rules.combo")}</li>
                            <li>{t("page.guessJacket.single.rules.seed")}</li>
                        </ul>
                    </div>

                    {loadError && (
                        <ErrorState className="mt-4" title={loadError} retryLabel={t("page.guessJacket.common.reload")} onRetry={loadMusics} />
                    )}

                    <Button
                        onClick={startGame}
                        disabled={isLoading || !!loadError}
                        variant="filled" size="m" className="mt-6 w-full"
                    >
                        {isLoading ? t("page.guessJacket.common.loading") : t("page.guessJacket.single.startChallenge")}
                    </Button>

                    <Link
                        href="/guess-who"
                        className="state-layer focus-ring mt-3 block text-center type-body-m text-on-surface-variant hover:text-primary transition-colors"
                    >
                        {t("page.guessJacket.single.goGuessWho")}
                    </Link>
                </div>
            </div>
            {snackbar}
        </MainLayout>
    );
}

export default function GuessJacketClient() {
    return (
        <Suspense fallback={<LoadingState />}>
            <GuessJacketContent />
        </Suspense>
    );
}
