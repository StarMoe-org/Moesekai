"use client";
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, Suspense } from "react";
import Image from "next/image";
import Link from "@/components/LocalizedLink";
import { usePathname, useSearchParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import { Button, Icon, IconButton, SegmentedButton, TextField, LoadingIndicator, LoadingState, ErrorState } from "@/components/md3";
import { FilterButton } from "@/components/common/BaseFilters";
import ShareQrCode from "@/components/common/ShareQrCode";
import NumberField from "@/components/common/NumberField";
import AnswerReveal from "@/components/games/AnswerReveal";
import RoundScoreboard from "@/components/games/RoundScoreboard";
import { fetchMasterDataForServer } from "@/lib/fetch";
import { ICardInfo, UNIT_DATA, CHAR_COLORS, UNIT_ICON_FILES, UNIT_ID_LABEL_KEYS } from "@/types/types";
import { getAssetSourceFallbackOrder, getCardFullUrl, getCharacterIconUrl } from "@/lib/assets";
import { ServerRegionLabel } from "@/components/common/ServerRegion";
import { mdShare, mdRefresh, mdArrowForward } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { replaceAssetSourceRegion, useTheme } from "@/contexts/ThemeContext";
import { useNotice } from "@/hooks/useNotice";
import { useOpenAtTop } from "@/hooks/useOpenAtTop";
import { finishedGameStore } from "@/lib/finished-game";
import {
    DISTORTION_LABEL_KEYS,
    SeededRandom,
    drawDeck,
    drawDistortions,
    drawRoundPicture,
    drawTrainedArt,
    loadFirstPicture,
    type ActiveDistortion,
    type PictureCrop,
} from "@/lib/guess-game";
import { getCharacterName } from "@/lib/i18n";

// Game Constants
const ROUNDS_PER_GAME = 10;
const BASE_SCORE_PER_ROUND = 1000;
const FEEDBACK_DURATION = 3000; // Reduced to 3s for snappier feel
const NOTICE_DURATION = 1500;
const MAX_STRIKES_PER_ROUND = 3;
const MIN_TIME = 3;
const MAX_TIME = 120;
const PICTURE_SIZE = 300;


// Rarity Definitions
const RARITY_OPTIONS = [
    { id: "rarity_1", num: 1 },
    { id: "rarity_2", num: 2 },
    { id: "rarity_3", num: 3 },
    { id: "rarity_4", num: 4 },
    { id: "rarity_birthday", num: 5 },
];

const DEFAULT_RARITIES = ["rarity_3", "rarity_4"];

// Types
type GameState = "setup" | "playing" | "result";
type ServerScope = "jp" | "cn";
type Difficulty = "easy" | "normal" | "hard" | "extreme";

const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard", "extreme"];
const SCORE_MULTIPLIER: Record<Difficulty, number> = { easy: 0.8, normal: 1, hard: 1.5, extreme: 2.5 };
const CROP_SIZE: Record<Difficulty, number> = { easy: 400, normal: 250, hard: 150, extreme: 150 };

interface GameSettings {
    server: ServerScope;
    timeLimit: number;
    seed: string;
    difficulty: Difficulty;
    selectedUnitIds: string[];
    selectedRarities: string[];
}

interface RoundResult {
    round: number;
    card: ICardInfo;
    /** The picture that was shown; null when none could be loaded. */
    imageUrl: string | null;
    userGuess: number | null;
    isCorrect: boolean;
    score: number;
    timeTaken: number;
    distortions?: ActiveDistortion[]; // For extreme mode
    multiplier: number;
}

const finishedGame = finishedGameStore<{ settings: GameSettings; results: RoundResult[] }>("guess_who");
const newSeed = () => Math.random().toString(36).substring(7);

function GuessWhoContent() {
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { t } = useI18n();
    const { assetSource } = useTheme();
    const { notify, copyLink, notice: snackbar } = useNotice();
    const { headingRef, openAtTop } = useOpenAtTop<HTMLHeadingElement>();

    // Game State
    const [gameState, setGameState] = useState<GameState>("setup");
    const [cards, setCards] = useState<ICardInfo[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string>("");

    // Settings
    const [settings, setSettings] = useState<GameSettings>({
        server: "jp",
        timeLimit: 60,
        seed: newSeed(),
        difficulty: "normal",
        selectedUnitIds: [],
        selectedRarities: DEFAULT_RARITIES,
    });

    // Gameplay State
    const [gameDeck, setGameDeck] = useState<ICardInfo[]>([]);
    const [currentRound, setCurrentRound] = useState(0);
    const [currentResults, setCurrentResults] = useState<RoundResult[]>([]);
    const [timeLeft, setTimeLeft] = useState(0);
    const [isRoundActive, setIsRoundActive] = useState(false);

    /** The picture of the round on show; without one it is still loading, or could not be loaded. */
    const [picture, setPicture] = useState<{ image: HTMLImageElement; url: string; crop: PictureCrop; distortions: ActiveDistortion[] } | null>(null);

    // New Logic State
    const [strikes, setStrikes] = useState(0);
    const [combo, setCombo] = useState(0);
    const [wrongCharacterIds, setWrongCharacterIds] = useState<number[]>([]);
    const [roundNotice, setRoundNotice] = useState("");

    // Feedback State
    const [feedbackResult, setFeedbackResult] = useState<RoundResult | null>(null);

    // Refs
    const randomRef = useRef<SeededRandom | null>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Set as a round begins and cleared as it ends: a late picture or a second click counts for nothing. */
    const openRoundRef = useRef<number | null>(null);
    const initializedRef = useRef(false);

    // Initialize
    useLayoutEffect(() => {
        if (initializedRef.current) return;
        initializedRef.current = true;

        const finished = finishedGame.restore(pathname);
        if (finished) {
            setSettings(finished.settings);
            setCurrentResults(finished.results);
            setGameState("result");
            return;
        }

        const seedParam = searchParams.get("seed");
        const difficultyParam = searchParams.get("difficulty");
        const timeParam = searchParams.get("time");
        const serverParam = searchParams.get("server");
        const unitsParam = searchParams.get("units");
        const raritiesParam = searchParams.get("rarities");
        const time = timeParam ? Math.round(Number(timeParam)) : NaN;

        setSettings(prev => ({
            ...prev,
            seed: seedParam || newSeed(),
            difficulty: DIFFICULTIES.find(d => d === difficultyParam) ?? "normal",
            timeLimit: Number.isFinite(time) ? Math.max(MIN_TIME, Math.min(MAX_TIME, time)) : 60,
            server: serverParam === "cn" ? "cn" : "jp",
            selectedUnitIds: unitsParam ? unitsParam.split(",") : [],
            selectedRarities: raritiesParam ? raritiesParam.split(",") : DEFAULT_RARITIES,
        }));
    }, [pathname, searchParams]);

    // The faces are the answers: have them ready before the clock runs.
    useEffect(() => {
        if (isLoading) return;
        for (const id of UNIT_DATA.flatMap((unit) => unit.charIds)) new window.Image().src = getCharacterIconUrl(id);
    }, [isLoading]);

    useEffect(() => {
        if (gameState === "result") finishedGame.save({ settings, results: currentResults });
    }, [gameState, settings, currentResults]);

    useEffect(() => () => {
        openRoundRef.current = null;
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    }, []);

    // Load Data
    const loadRequestRef = useRef(0);
    const loadCards = useCallback(async () => {
        const request = ++loadRequestRef.current;
        setIsLoading(true);
        setLoadError("");
        try {
            const data = await fetchMasterDataForServer<ICardInfo[]>(settings.server, "cards.json");
            if (request !== loadRequestRef.current) return;
            setCards(data.filter(c => c.characterId > 0 && c.characterId <= 26));
        } catch (e) {
            if (request !== loadRequestRef.current) return;
            console.error("Failed to load cards", e);
            setLoadError(t("page.guessWho.common.errors.cardLoadFailed"));
        }
        setIsLoading(false);
    }, [settings.server, t]);

    useEffect(() => {
        loadCards();
    }, [loadCards]);


    // Share URL
    const getShareUrl = () => {
        if (typeof window === "undefined") return "";
        const params = new URLSearchParams();
        params.set("seed", settings.seed);
        params.set("difficulty", settings.difficulty);
        params.set("time", settings.timeLimit.toString());
        params.set("server", settings.server);
        if (settings.selectedUnitIds.length > 0) {
            params.set("units", settings.selectedUnitIds.join(","));
        }
        if (settings.selectedRarities.length > 0 && settings.selectedRarities.length !== RARITY_OPTIONS.length) {
            params.set("rarities", settings.selectedRarities.join(","));
        }
        return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
    };

    const copyShareLink = () => copyLink(getShareUrl(), t("page.guessWho.single.shareCopied"));

    // Filter Handlers
    const handleUnitToggle = (unitId: string) => {
        setSettings(prev => {
            const newUnits = prev.selectedUnitIds.includes(unitId)
                ? prev.selectedUnitIds.filter(id => id !== unitId)
                : [...prev.selectedUnitIds, unitId];
            return { ...prev, selectedUnitIds: newUnits };
        });
    };

    const handleRarityToggle = (rarityId: string) => {
        setSettings(prev => {
            const newRarities = prev.selectedRarities.includes(rarityId)
                ? prev.selectedRarities.filter(id => id !== rarityId)
                : [...prev.selectedRarities, rarityId];
            return { ...prev, selectedRarities: newRarities };
        });
    };

    // Available Characters
    const availableCharacters = useMemo(() => {
        if (settings.selectedUnitIds.length === 0) return UNIT_DATA.flatMap((unit) => unit.charIds);
        const chars: number[] = [];
        UNIT_DATA.forEach(unit => {
            if (settings.selectedUnitIds.includes(unit.id)) {
                chars.push(...unit.charIds);
            }
        });
        return Array.from(new Set(chars));
    }, [settings.selectedUnitIds]);

    // Start Game logic

    // Start Game logic
    const startGame = () => {
        if (isLoading) return;

        const pool = cards.filter(card => {
            if (settings.selectedUnitIds.length > 0 && !availableCharacters.includes(card.characterId)) return false;
            return settings.selectedRarities.includes(card.cardRarityType) && Boolean(card.assetbundleName);
        });

        if (pool.length < ROUNDS_PER_GAME) {
            notify(t("page.guessWho.common.errors.deckInsufficient", { count: pool.length }));
            return;
        }

        const random = new SeededRandom(settings.seed);
        randomRef.current = random;
        const deck = drawDeck(pool, random, ROUNDS_PER_GAME);
        setGameDeck(deck);
        setCurrentRound(0);
        setCurrentResults([]);
        setCombo(0);
        finishedGame.clear();

        setGameState("playing");
        openAtTop();
        startRound(deck[0], 0);
    };

    const showRoundNotice = (message: string) => {
        setRoundNotice(message);
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = setTimeout(() => setRoundNotice(""), NOTICE_DURATION);
    };

    const startRound = async (card: ICardInfo, roundIndex: number) => {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        openRoundRef.current = roundIndex;
        setIsRoundActive(false);
        setFeedbackResult(null);
        setPicture(null);
        setTimeLeft(settings.timeLimit);
        setStrikes(0);
        setWrongCharacterIds([]);
        setRoundNotice("");

        // The seed decides everything about the round before the picture arrives.
        const random = randomRef.current!;
        const trained = drawTrainedArt(card, random);
        const [across, down] = [random.next(), random.next()];
        const distortions = settings.difficulty === "extreme" ? drawDistortions(random) : [];

        // A card that the chosen server has no picture for is shown with the Japanese one.
        const regions: ServerScope[] = settings.server === "cn" ? ["cn", "jp"] : ["jp"];
        const loaded = await loadFirstPicture(regions
            .flatMap(region => getAssetSourceFallbackOrder(replaceAssetSourceRegion(assetSource, region)))
            .map(source => getCardFullUrl(card.characterId, card.assetbundleName, trained, source)));
        if (openRoundRef.current !== roundIndex) return;

        if (loaded) {
            const { image, url } = loaded;
            const size = CROP_SIZE[settings.difficulty];
            const crop = {
                x: Math.floor(across * Math.max(0, image.width - size)),
                y: Math.floor(down * Math.max(0, image.height - size)),
                size,
            };
            setPicture({ image, url, crop, distortions });
        } else {
            setTimeLeft(0); // The timer ends the round.
        }
        setIsRoundActive(true);
    };

    // Draw Canvas
    useEffect(() => {
        if (!canvasRef.current || !picture) return;
        drawRoundPicture(canvasRef.current, picture.image, picture.crop, PICTURE_SIZE, { distortions: picture.distortions });
    }, [picture]);

    // Timer
    useEffect(() => {
        if (!isRoundActive) return;
        if (timeLeft <= 0) {
            handleGuess(null);
            return;
        }
        const interval = setInterval(() => {
            setTimeLeft(prev => Math.max(0, prev - 0.1));
        }, 100);
        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isRoundActive, timeLeft]);

    const roundScore = (multiplier: number) =>
        Math.floor(BASE_SCORE_PER_ROUND * Math.max(0.1, timeLeft / settings.timeLimit) * SCORE_MULTIPLIER[settings.difficulty] * multiplier);

    const handleGuess = (charId: number | null) => {
        const card = gameDeck[currentRound];
        if (openRoundRef.current !== currentRound || !card) return;
        const isCorrect = charId === card.characterId;

        // A wrong answer costs a life and half of the time left; the last life ends the round below.
        if (!isCorrect && charId !== null && strikes < MAX_STRIKES_PER_ROUND - 1) {
            setStrikes(prev => prev + 1);
            setTimeLeft(prev => prev * 0.5);
            setCombo(0);
            setWrongCharacterIds(prev => [...prev, charId]);
            showRoundNotice(t("page.guessWho.single.wrongTimePenalty"));
            return;
        }

        openRoundRef.current = null;
        setIsRoundActive(false);

        // Right at the first try carries the combo on: 1 → x1.0, 2 → x1.5, 3 → x2.0 …
        const newCombo = isCorrect && strikes === 0 ? combo + 1 : 0;
        setCombo(newCombo);
        const multiplier = 1 + Math.max(0, newCombo - 1) * 0.5;

        const result: RoundResult = {
            round: currentRound,
            card,
            imageUrl: picture?.url ?? null,
            userGuess: charId,
            isCorrect,
            score: isCorrect ? roundScore(multiplier) : 0,
            timeTaken: settings.timeLimit - timeLeft,
            distortions: picture?.distortions,
            multiplier,
        };
        setCurrentResults(prev => [...prev, result]);
        setFeedbackResult(result);
        feedbackTimerRef.current = setTimeout(handleNextRound, FEEDBACK_DURATION);
    };

    const handleNextRound = () => {
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        if (currentRound < ROUNDS_PER_GAME - 1) {
            const nextRound = currentRound + 1;
            setCurrentRound(nextRound);
            startRound(gameDeck[nextRound], nextRound);
        } else {
            setFeedbackResult(null);
            setGameState("result");
            openAtTop();
        }
    };

    const playAgain = () => {
        finishedGame.clear();
        setSettings(prev => ({ ...prev, seed: newSeed() }));
        setGameState("setup");
        openAtTop();
    };

    const currentTotalScore = currentResults.reduce((acc, r) => acc + r.score, 0);

    // ==================== RESULT SCREEN ====================
    if (gameState === "result") {
        const shareUrl = getShareUrl();

        // Helper for displaying server
        const getServerLabel = (s: ServerScope) => t(`page.guessWho.common.serverLabels.${s}`);
        const getDifficultyLabel = (d: Difficulty) => t(`page.guessWho.common.difficultyLabels.${d}`);

        return (
            <MainLayout>
                <div className="min-h-screen">
                    <div className="container mx-auto px-4 py-8 pb-20">
                        <div className="max-w-4xl mx-auto rounded-md3-xl overflow-hidden bg-surface-container-low text-on-surface">
                            <div className="p-8 text-center border-b border-outline-variant">
                                {/* Header */}
                                <div className="inline-flex items-center gap-2 px-4 py-2 border border-outline-variant bg-primary-container rounded-full mb-4">
                                    <span className="text-on-primary-container type-label-m type-emphasized">{t("page.guessWho.single.gameOverBadge")}</span>
                                </div>
                                <h1 ref={headingRef} tabIndex={-1} className="type-headline-l type-emphasized text-on-surface mb-2 outline-none">{t("page.guessWho.single.challengeComplete")}</h1>
                                <p className="type-title-l text-on-surface-variant mb-6">{t("page.guessWho.single.finalScore")}</p>
                                <div className="type-display-l type-emphasized text-primary mb-8 tabular-nums">{currentTotalScore}</div>

                                <div className="flex flex-col md:flex-row items-center justify-center gap-8 bg-surface-container-high rounded-md3-lg p-6 mb-8">
                                    <div className="text-left space-y-2 type-body-m text-on-surface-variant">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessWho.common.seed")}</span>
                                            <code className="bg-surface-container-high px-2 py-1 rounded-md3-xs border border-outline-variant font-mono text-on-surface ">{settings.seed}</code>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessWho.common.server")}</span>
                                            <span className="font-bold text-on-surface "><ServerRegionLabel server={settings.server} label={getServerLabel(settings.server)} /></span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessWho.common.difficulty")}</span>
                                            <span className="capitalize font-bold text-primary">{getDifficultyLabel(settings.difficulty)}</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-on-surface w-16">{t("page.guessWho.common.timeLimit")}</span>
                                            <span className="text-on-surface ">{settings.timeLimit}{t("page.guessWho.common.secondsSuffix")}</span>
                                        </div>
                                        {settings.selectedUnitIds.length > 0 && (
                                            <div className="flex items-start gap-2">
                                                <span className="font-bold text-on-surface w-16 shrink-0">{t("page.guessWho.common.selectedUnits")}</span>
                                                <div className="flex flex-wrap gap-1">
                                                    {settings.selectedUnitIds.map(uid => (
                                                        <Image key={uid} src={`/data/icon/${UNIT_ICON_FILES[uid]}`} width={20} height={20} alt={uid} className="w-5 h-5 object-contain" unoptimized />
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {settings.difficulty === "extreme" && (
                                            <div className="type-label-m text-error font-bold mt-2 pt-2 border-t border-outline-variant">
                                                {t("page.guessWho.common.distortions.extremeSummary")}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex flex-col items-center gap-2">
                                        <ShareQrCode url={shareUrl} alt={t("page.guessMusic.results.qrAlt")} className="h-[120px] w-[120px] shadow-elev-1 border border-outline-variant" />
                                        <span className="type-label-m text-on-surface-variant type-emphasized">{t("page.guessWho.single.scanToChallenge")}</span>
                                    </div>
                                </div>

                                <div className="flex flex-wrap justify-center gap-4">
                                    <Button onClick={copyShareLink} variant="tonal" size="m" className="max-w-full">
                                        <Icon path={mdShare} size={20} />
                                        {t("page.guessWho.single.copyLink")}
                                    </Button>
                                    <Button onClick={playAgain} variant="filled" size="m">
                                        {t("page.guessWho.single.playAgainNewSeed")}
                                    </Button>
                                </div>
                            </div>

                            {/* Results Grid */}
                            <div className="p-4 sm:p-8 bg-surface-container">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
                                    {currentResults.map((res) => (
                                        <Link href={`/cards/${res.card.id}`} key={res.round} className={`state-layer focus-ring relative block p-4 rounded-md3-md border flex gap-4 overflow-hidden transition-shadow hover:shadow-elev-2 ${res.isCorrect ? "bg-primary-container text-on-primary-container border-primary/30" : "bg-error-container text-on-error-container border-error/30"}`}>
                                            {res.imageUrl && (
                                                <div className="absolute inset-0 z-0 opacity-20 pointer-events-none">
                                                    <img src={res.imageUrl} crossOrigin="anonymous" alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                                </div>
                                            )}
                                            <div className="relative z-10 flex flex-col gap-2 w-full">
                                                <div className="flex gap-4 w-full">
                                                    <div className="w-16 h-16 relative shrink-0">
                                                        <div className="absolute inset-0 rounded-md3-sm overflow-hidden shadow-elev-1 ring-1 ring-outline-variant">
                                                            <Image src={getCharacterIconUrl(res.card.characterId)} alt="" fill className="object-cover" />
                                                        </div>
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="type-label-m type-emphasized mb-0.5">{t("page.guessWho.single.roundLabel", { round: res.round + 1 })}</div>
                                                        <div className="type-emphasized type-title-m leading-tight mb-1">
                                                            {res.isCorrect ? t("page.guessWho.common.correct") : t("page.guessWho.common.wrong")}
                                                        </div>
                                                        {!res.isCorrect && <div className="type-label-m text-error font-bold bg-surface-container-lowest px-1 rounded-md3-xs w-fit mb-1">{t("page.guessWho.common.selectedGuess", { name: res.userGuess ? getCharacterName(t, res.userGuess) : t("page.guessWho.common.timeout") })}</div>}
                                                        <div className="type-label-m truncate flex items-center gap-1">
                                                            <span className="font-bold shrink-0">{getCharacterName(t, res.card.characterId)}</span>
                                                            <span className="w-1 h-1 rounded-full bg-current opacity-60 shrink-0"></span>
                                                            <span className="truncate">{res.card.prefix}</span>
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-col items-end shrink-0">
                                                        <div className="type-title-m font-bold tabular-nums">+{res.score}</div>
                                                        {res.multiplier > 1 && (
                                                            <div className="type-label-m font-bold bg-primary text-on-primary px-1.5 rounded-md3-xs">
                                                                x{res.multiplier.toFixed(1)} Combo
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                {res.distortions && res.distortions.length > 0 && (
                                                    <div className="flex flex-wrap justify-end gap-1 px-1">
                                                        {res.distortions.map((d, i) => (
                                                            <span key={i} className="type-label-s px-1.5 py-0.5 bg-inverse-surface text-inverse-on-surface rounded-md3-xs font-bold shadow-elev-1 whitespace-nowrap">
                                                                {t(`page.guessWho.common.distortions.${DISTORTION_LABEL_KEYS[d.type]}`)}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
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

    if (gameState === "playing") {
        return (
            <MainLayout>
                <div className="min-h-screen">
                    <div className="container mx-auto px-3 py-2 sm:px-4 sm:py-4 flex flex-col min-h-screen relative">
                        {feedbackResult && (
                            <AnswerReveal
                                correct={feedbackResult.isCorrect}
                                verdict={feedbackResult.isCorrect ? t("page.guessWho.single.feedbackCorrect") : t("page.guessWho.single.feedbackWrong")}
                                imageUrl={feedbackResult.imageUrl}
                                imageClassName="aspect-[8/5]"
                                hint={t("page.guessWho.single.clickContinue", { seconds: FEEDBACK_DURATION / 1000 })}
                                onContinue={handleNextRound}
                                returnFocusRef={headingRef}
                            >
                                <span className="block type-headline-s font-bold mb-1">{getCharacterName(t, feedbackResult.card.characterId)}</span>
                                <span className="block type-body-l">{feedbackResult.card.prefix}</span>
                                {!feedbackResult.isCorrect && (
                                    <span className="mt-1 block type-body-m">
                                        {feedbackResult.imageUrl === null
                                            ? t("page.guessWho.common.errors.cardImageLoadFailed")
                                            : t("page.guessWho.common.answer", { name: feedbackResult.userGuess ? getCharacterName(t, feedbackResult.userGuess) : t("page.guessWho.common.timeout") })}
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
                            potentialScore={isRoundActive ? roundScore(1 + combo * 0.5) : null}
                            combo={combo}
                            notice={roundNotice}
                            strikes={strikes}
                            maxStrikes={MAX_STRIKES_PER_ROUND}
                            timeLeft={timeLeft}
                            timeLimit={settings.timeLimit}
                        />

                        <div className="flex-1 flex flex-col items-center justify-start gap-4 sm:gap-8">
                            <div className="relative size-[min(56vw,220px,30dvh)] sm:size-[300px] rounded-md3-lg overflow-hidden shadow-elev-3 ring-4 ring-outline-variant bg-surface-container-high shrink-0">
                                {picture && <canvas ref={canvasRef} width={PICTURE_SIZE} height={PICTURE_SIZE} className="w-full h-full" />}
                                {isRoundActive && picture && picture.distortions.length > 0 && (
                                    <div className="absolute top-2 right-2 flex flex-col gap-1 items-end pointer-events-none">
                                        {picture.distortions.map((d) => (
                                            <span key={d.type} className="px-2 py-1 bg-error text-on-error type-label-m font-bold rounded-md3-xs shadow-elev-1 opacity-90">
                                                {t(`page.guessWho.common.distortions.${DISTORTION_LABEL_KEYS[d.type]}`)}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                {!isRoundActive && !feedbackResult && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-scrim/60">
                                        <LoadingIndicator contained aria-label={t("page.guessWho.single.loadingImage")} />
                                    </div>
                                )}
                            </div>

                            <div className="w-full max-w-5xl grid grid-cols-7 justify-items-center gap-1.5 p-2 sm:flex sm:flex-wrap sm:justify-center sm:gap-3 sm:p-4 bg-surface-container rounded-md3-xl shadow-elev-1">
                                {availableCharacters.map((id) => {
                                    const name = getCharacterName(t, id);
                                    const wrong = wrongCharacterIds.includes(id);
                                    return (
                                        <button key={id} type="button" onClick={() => handleGuess(id)} disabled={!isRoundActive || wrong} className={`state-layer focus-ring w-full max-w-12 aspect-square sm:w-16 sm:max-w-none rounded-md3-md overflow-hidden relative group transition-[opacity,filter] ring-2 ring-transparent hover:ring-primary disabled:ring-transparent shadow-elev-1 ${wrong ? "opacity-35 grayscale" : "disabled:opacity-50"}`} title={name}>
                                            <Image src={getCharacterIconUrl(id)} alt={name} fill className="object-cover" unoptimized />
                                            <div className="absolute inset-0 opacity-0 group-enabled:group-hover:opacity-20 transition-opacity" style={{ backgroundColor: CHAR_COLORS[String(id)] }} />
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </MainLayout>
        );
    }

    // SETUP SCREEN
    return (
        <MainLayout>
            <div className="min-h-screen pt-8 pb-20">
                <div className="container mx-auto px-4 max-w-2xl">
                    <div className="text-center mb-10">
                        <div className="inline-flex items-center gap-2 px-4 py-2 border border-outline-variant bg-primary-container rounded-full mb-4 shadow-elev-1">
                            <span className="text-on-primary-container type-label-m type-emphasized">{t("page.guessWho.badge")}</span>
                        </div>
                        <h1 ref={headingRef} tabIndex={-1} className="outline-none type-headline-l type-emphasized text-on-surface mb-2 ">{t("page.guessWho.title")} <span className="text-primary">?</span></h1>
                        <p className="text-on-surface-variant font-medium">{t("page.guessWho.description")}</p>
                        <Link
                            href="/guess-who/multiplayer/"
                            className="state-layer focus-ring inline-flex items-center gap-2 mt-4 px-6 py-2.5 bg-primary text-on-primary rounded-full font-bold type-body-m shadow-elev-2 hover:shadow-elev-3 transition-all "
                        >
                            <span>{t("page.guessWho.single.multiplayerMode")}</span>
                            <Icon path={mdArrowForward} size={20} />
                        </Link>
                    </div>

                    {/* Every setting is a title-s label over its control: segmented buttons for single choices, filter chips for multiple. */}
                    <div className="bg-surface-container-low text-on-surface p-4 sm:p-8 rounded-md3-xl space-y-6">
                        <div>
                            <label htmlFor="guess-who-seed" className="mb-2 block type-title-s text-on-surface">{t("page.guessWho.single.seedSetting")}</label>
                            <div className="flex gap-2">
                                <TextField
                                    id="guess-who-seed"
                                    type="text"
                                    value={settings.seed}
                                    onChange={(e) => setSettings({ ...settings, seed: e.target.value })}
                                    containerClassName="min-w-0 flex-1" className="font-mono"
                                    trailing={
                                        <IconButton
                                            onClick={() => setSettings({ ...settings, seed: newSeed() })}
                                            icon={mdRefresh}
                                            size="xs"
                                            className="mr-1"
                                            label={t("page.guessWho.single.regenerateSeed")}
                                        />
                                    }
                                />
                                <Button onClick={copyShareLink} variant="tonal" icon={mdShare}>
                                    {t("page.guessWho.single.share")}
                                </Button>
                            </div>
                        </div>

                        <div>
                            <span className="mb-2 block type-title-s text-on-surface">{t("page.guessWho.single.difficultySetting")}</span>
                            <SegmentedButton
                                aria-label={t("page.guessWho.single.difficultySetting")}
                                value={settings.difficulty}
                                onValueChange={(difficulty) => setSettings({ ...settings, difficulty })}
                                options={DIFFICULTIES.map((d) => ({ value: d, label: t(`page.guessWho.common.difficultyLabels.${d}`) }))}
                            />
                        </div>

                        <div>
                            <span className="mb-2 block type-title-s text-on-surface">{t("page.guessWho.single.raritySetting")}</span>
                            <div className="flex flex-wrap gap-2">
                                {RARITY_OPTIONS.map(({ id, num }) => (
                                    <FilterButton key={id} selected={settings.selectedRarities.includes(id)} onClick={() => handleRarityToggle(id)} className="h-10 gap-0.5">
                                        {id === "rarity_birthday" ? (<span className="relative h-5 w-5"><Image src="/data/icon/birthday.webp" alt="Birthday" fill className="object-contain" unoptimized /></span>) : (Array.from({ length: num }).map((_, i) => (<span key={i} className="relative h-4 w-4"><Image src="/data/icon/star.webp" alt="Star" fill className="object-contain" unoptimized /></span>)))}
                                    </FilterButton>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                            <div>
                                <span className="mb-2 block type-title-s text-on-surface">{t("page.guessWho.single.serverScope")}</span>
                                <SegmentedButton
                                    aria-label={t("page.guessWho.single.serverScope")}
                                    value={settings.server}
                                    onValueChange={(server) => setSettings({ ...settings, server })}
                                    options={(["jp", "cn"] as ServerScope[]).map((s) => ({ value: s, label: <ServerRegionLabel server={s} label={t(`page.guessWho.common.serverLabels.${s}`)} /> }))}
                                />
                            </div>
                            <div>
                                <label htmlFor="guess-who-time" className="mb-2 block type-title-s text-on-surface">{t("page.guessWho.single.guessTime")}</label>
                                <NumberField id="guess-who-time" value={settings.timeLimit} min={MIN_TIME} max={MAX_TIME} onCommit={(timeLimit) => setSettings(prev => ({ ...prev, timeLimit }))} containerClassName="w-full" className="font-mono" />
                            </div>
                        </div>

                        <div>
                            <div className="mb-2 flex items-center justify-between">
                                <span className="type-title-s text-on-surface">{t("page.guessWho.single.characterFilter")}</span>
                                <Button onClick={() => setSettings({ ...settings, selectedUnitIds: [] })} variant="text" size="xs">{t("page.guessWho.single.resetFilter")}</Button>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {UNIT_DATA.map(unit => {
                                    const unitLabel = t(UNIT_ID_LABEL_KEYS[unit.id] ?? `common.units.${unit.id}`);
                                    const picked = settings.selectedUnitIds.includes(unit.id);
                                    // No unit picked means every unit plays, so none is greyed out.
                                    const muted = settings.selectedUnitIds.length > 0 && !picked;
                                    return (
                                        <button aria-pressed={picked} key={unit.id} onClick={() => handleUnitToggle(unit.id)} className={`state-layer focus-ring transition-[opacity,filter,background-color] p-1 rounded-full ${picked ? "bg-secondary-container ring-2 ring-primary" : muted ? "opacity-60 hover:opacity-100 grayscale hover:grayscale-0" : "bg-surface-container-high"}`}>
                                            <Image src={`/data/icon/${UNIT_ICON_FILES[unit.id]}`} alt={unitLabel} width={40} height={40} className="w-10 h-10 object-contain" unoptimized />
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="mt-2 type-body-s text-on-surface-variant">{settings.selectedUnitIds.length > 0 ? t("page.guessWho.single.selectedCharacters", { count: availableCharacters.length }) : t("page.guessWho.single.selectedAllCharacters")}</div>
                        </div>
                    </div>

                    {loadError && (
                        <ErrorState className="mt-4" title={loadError} retryLabel={t("page.guessWho.common.reload")} onRetry={loadCards} />
                    )}

                    <Button onClick={startGame} disabled={isLoading || !!loadError} variant="filled" size="m" className="mt-6 w-full">
                        {isLoading ? t("page.guessWho.common.loading") : t("page.guessWho.single.startChallenge")}
                    </Button>

                    <Link href="/guess-jacket" className="state-layer focus-ring mt-3 block text-center type-body-m text-on-surface-variant hover:text-primary transition-colors">
                        {t("page.guessWho.single.goGuessJacket")}
                    </Link>
                </div>
            </div>
            {snackbar}
        </MainLayout>
    );
}

export default function GuessWhoClient() {
    return (
        <Suspense fallback={<LoadingState />}>
            <GuessWhoContent />
        </Suspense>
    );
}
