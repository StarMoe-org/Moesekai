"use client";
import { Banner, Button, ErrorState, Icon, IconButton, LinearProgress, LoadingState, Surface } from "@/components/md3";
import { mdClose, mdGraphicEq, mdLandscape, mdMyLocation, mdPauseFill, mdPlayArrowFill, mdSkipNext, mdSkipPrevious } from "@/components/md3/icons";
import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { LIVE2D_STORY_PLAYER_ID, Live2DStoryPlayer, live2dStoryPlayerTop, type Live2DStoryPlayerHandle } from "@/components/story/Live2DStoryPlayer";
import { StorySnippet } from "@/components/story/StorySnippet";
import { live2dActiveRow, live2dRows as mapLive2dRows } from "@/components/story/live2dRows";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { isStoryLine, useStoryAutoplay } from "@/hooks/useStoryAutoplay";
import { useStoryTarget } from "@/hooks/useStoryTarget";
import { claimStorySlot, isStorySlotTaken, stopStoryAudio } from "@/lib/story-exclusive";
import { IProcessedScenarioData, SnippetAction, type StoryTranslationSource } from "@/types/story";
import type { SsePlayerNode } from "@/lib/sseWeb/player";

/** The bar that --bottom-bar-height was set for: with two readers one opens before the other has closed. */
let reservedFor: HTMLElement | null = null;

// How many actions ahead of the active line we preload assets for in autoplay mode.
const PRELOAD_AHEAD = 6;

interface StoryReaderProps {
    scenarioData: IProcessedScenarioData | null;
    isLoading: boolean;
    error: string | null;
    missingPaths?: string[];
    endLabel?: string;
    translationSource?: StoryTranslationSource;
    storyType?: "event" | "unit" | "card" | "area" | "self" | "special";
    storyId?: number;
    /**
     * The episode in the Live2D story library (e.g. `event:219/1`, `card:1/former`), when it
     * has one: offers the Live2D mode, whose picture and this list follow each other. It is
     * read from the library of the server the reader chose.
     */
    live2dSelector?: string;
    /** The next episode's page, offered in the autoplay bar when this one has ended. */
    nextHref?: string;
    /** What it is called where it is not an episode. */
    nextLabel?: string;
}

export function StoryReader({
    scenarioData,
    isLoading,
    error,
    missingPaths,
    endLabel,
    translationSource,
    storyType,
    storyId,
    live2dSelector,
    nextHref,
    nextLabel,
}: StoryReaderProps) {
    const { useLLMTranslation, serverSource } = useTheme();
    const { t } = useI18n();

    const autoplay = useStoryAutoplay(scenarioData?.actions);
    const { isPlaying, index: activeIndex } = autoplay;
    const isBarOpen = activeIndex >= 0;
    const [isScrollLocked, setIsScrollLocked] = useState(true);

    // Background Immersion States
    const [activeBgUrl, setActiveBgUrl] = useState<string | null>(null);
    const [immersionMode, setImmersionMode] = useState(true);
    // Mirror of activeBgUrl for the background-sync effect to compare without
    // adding activeBgUrl to its dependency array (which would cause a loop).
    const activeBgUrlRef = useRef<string | null>(null);

    // The scene behind the page is one reader's at a time, the one being read.
    const dropBackdrop = useCallback(() => {
        activeBgUrlRef.current = null;
        setActiveBgUrl(null);
    }, []);
    const releaseBackdropRef = useRef<(() => void) | null>(null);
    const showBackdrop = useCallback((url: string) => {
        if (activeBgUrlRef.current === url) return;
        activeBgUrlRef.current = url;
        setActiveBgUrl(url);
        releaseBackdropRef.current = claimStorySlot("backdrop", dropBackdrop);
    }, [dropBackdrop]);
    useEffect(() => () => {
        releaseBackdropRef.current?.();
        releaseBackdropRef.current = null;
        activeBgUrlRef.current = null;
    }, []);

    // Tracks asset URLs already preloaded during autoplay, to avoid duplicate fetches.
    const preloadedUrlsRef = useRef<Set<string>>(new Set());

    // Live2D mode: the player moves between nodes, the snippets a tap acts on (talks, telops,
    // full-screen texts, choices). A node's row is the one made from the same snippet.
    const live2dRef = useRef<Live2DStoryPlayerHandle | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const [live2dActive, setLive2dActive] = useState(false);
    const [live2dNode, setLive2dNode] = useState(0);
    const [live2dNodes, setLive2dNodes] = useState<readonly SsePlayerNode[] | null>(null);
    const live2dRows = useMemo(() => mapLive2dRows(scenarioData?.actions, live2dNodes), [scenarioData, live2dNodes]);
    const live2dIndex = live2dActive ? live2dActiveRow(live2dRows, live2dNode) : -1;

    // A page may hold several readers (a card's two parts), whose rows share their ids.
    const rowElement = useCallback((row: number) => rootRef.current?.querySelector<HTMLElement>(`#snippet-${row}`) ?? null, []);
    /** The line a link asked for (a search hit), marked for a moment. */
    const targetIndex = useStoryTarget(rootRef, scenarioData);
    const markedIndex = live2dActive ? live2dIndex : isBarOpen ? activeIndex : targetIndex;

    // Keep the current talk's row in view: below the site's header, and clear of the player's
    // window where that lies over the list.
    useEffect(() => {
        if (live2dIndex < 0 || !isScrollLocked) return;
        const row = rowElement(live2dIndex);
        if (!row) return;
        const box = row.getBoundingClientRect();
        let [top, bottom] = [live2dStoryPlayerTop() + 12, window.innerHeight - 12];
        const over = document.getElementById(LIVE2D_STORY_PLAYER_ID)?.getBoundingClientRect();
        if (over && over.width > 0 && over.left < box.right && over.right > box.left) {
            if (over.top + over.bottom < window.innerHeight) top = over.bottom + 12;
            else bottom = over.top - 12;
        }
        if (box.top < top || box.bottom > bottom) {
            window.scrollBy({ top: box.top - top, behavior: "smooth" });
        }
    }, [live2dIndex, isScrollLocked, rowElement]);

    // Extract all backgrounds and their indices
    const bgList = useMemo(() => {
        if (!scenarioData) return [];
        return scenarioData.actions
            .map((act, idx) => {
                if (act.type === SnippetAction.SpecialEffect && act.seType === "ChangeBackground" && act.resource) {
                    return { index: idx, url: act.resource };
                }
                return null;
            })
            .filter(Boolean) as { index: number; url: string }[];
    }, [scenarioData]);

    // Autoplay keeps its line in the middle: each new one, and again when a pause ends.
    const centredRef = useRef(-1);
    useEffect(() => {
        if (!isBarOpen) centredRef.current = -1;
        if (!isBarOpen || !isScrollLocked || (!isPlaying && centredRef.current === activeIndex)) return;
        if (!isStoryLine(scenarioData?.actions[activeIndex])) return;
        centredRef.current = activeIndex;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        rowElement(activeIndex)?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    }, [isBarOpen, isPlaying, activeIndex, isScrollLocked, scenarioData, rowElement]);

    // The scene follows autoplay.
    useEffect(() => {
        if (!isPlaying || !immersionMode) return;
        const scene = bgList.findLast(bg => bg.index <= activeIndex);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the scene is shared by the page's readers
        if (scene) showBackdrop(scene.url);
    }, [isPlaying, activeIndex, immersionMode, bgList, showBackdrop]);

    // Preload assets for upcoming lines while autoplay is active, so that voiced
    // dialogue and background changes start without a download stall.
    useEffect(() => {
        if (!isPlaying || !scenarioData || activeIndex < 0) return;
        const actions = scenarioData.actions;
        const end = Math.min(actions.length, activeIndex + 1 + PRELOAD_AHEAD);
        const preloaded = preloadedUrlsRef.current;
        for (let i = activeIndex + 1; i < end; i++) {
            const act = actions[i];
            if (!act) continue;
            if (act.type === SnippetAction.Talk && act.voice && !preloaded.has(act.voice)) {
                preloaded.add(act.voice);
                const a = new Audio();
                a.preload = "auto";
                a.src = act.voice;
                // Some browsers won't fetch without load() when not in the DOM.
                a.load();
            } else if (
                act.type === SnippetAction.SpecialEffect &&
                act.seType === "ChangeBackground" &&
                act.resource &&
                !preloaded.has(act.resource)
            ) {
                preloaded.add(act.resource);
                const img = new Image();
                img.src = act.resource;
            }
        }
    }, [isPlaying, activeIndex, scenarioData]);

    // Manual scroll listener to sync background slides
    useEffect(() => {
        if (isPlaying || !immersionMode || bgList.length === 0) return;

        const handleScroll = () => {
            // another reader is playing: the page shows its scene
            if (isStorySlotTaken("autoplay")) return;
            const viewportMiddle = window.innerHeight / 2;
            const box = rootRef.current?.getBoundingClientRect();
            if (!box || box.top > viewportMiddle || box.bottom < viewportMiddle) return;
            let currentBg: string | null = null;

            for (const bg of bgList) {
                const el = rowElement(bg.index);
                if (el && el.getBoundingClientRect().top < viewportMiddle) currentBg = bg.url;
            }

            if (currentBg) showBackdrop(currentBg);
        };

        window.addEventListener("scroll", handleScroll, { passive: true });
        handleScroll();

        return () => window.removeEventListener("scroll", handleScroll);
    }, [isPlaying, immersionMode, bgList, rowElement, showBackdrop]);

    // On a narrow page the bar lies across the bottom: the page's back-to-top button goes above it.
    const barRef = useRef<HTMLDivElement | null>(null);
    const isBarShown = isBarOpen && !live2dActive;
    useLayoutEffect(() => {
        const bar = barRef.current;
        if (!isBarShown || !bar) return;
        const root = document.documentElement;
        const reserve = () => {
            reservedFor = bar;
            const inTheWay = bar.getBoundingClientRect().right > window.innerWidth - 80;
            root.style.setProperty("--bottom-bar-height", inTheWay ? `${bar.offsetHeight + 8}px` : "0px");
        };
        reserve();
        const observer = new ResizeObserver(reserve);
        observer.observe(bar);
        window.addEventListener("resize", reserve);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", reserve);
            if (reservedFor !== bar) return;
            reservedFor = null;
            root.style.removeProperty("--bottom-bar-height");
        };
    }, [isBarShown]);

    if (isLoading) {
        return <LoadingState label={t("page.story.reader.loading")} className="min-h-[30vh]" />;
    }

    if (missingPaths && missingPaths.length > 0) {
        return (
            <Banner tone="warning" title={t("page.story.reader.assetMissingTitle")}>
                <p className="mb-3">{t("page.story.reader.assetMissingDescription")}</p>
                <ul className="space-y-1">
                    {missingPaths.map((p) => (
                        <li key={p} className="break-all rounded-md3-xs bg-surface-container-highest px-3 py-1.5 font-mono type-body-s text-on-surface">
                            {p}
                        </li>
                    ))}
                </ul>
            </Banner>
        );
    }

    if (error) {
        return <ErrorState title={t("common.state.loadingFailed")} message={error} retryLabel={t("common.action.retry")} />;
    }

    if (!scenarioData) return null;

    return (
        <div ref={rootRef} className="relative mx-auto max-w-4xl pb-24">
            {/* Ambient immersion background layer */}
            {activeBgUrl && immersionMode && (
                <div className="pointer-events-none fixed inset-0 z-0 opacity-25 transition-opacity duration-1000 ease-in-out">
                    <img src={activeBgUrl} alt="" className="h-full w-full scale-[1.03] object-cover blur-md" />
                    <div className="absolute inset-0 bg-gradient-to-b from-transparent via-surface/40 to-surface/90" />
                </div>
            )}

            {live2dSelector && (
                <Live2DStoryPlayer
                    ref={live2dRef}
                    selector={live2dSelector}
                    region={serverSource}
                    onActiveChange={(active) => {
                        setLive2dActive(active);
                        if (active) {
                            autoplay.stop();
                            stopStoryAudio();
                        } else {
                            setLive2dNodes(null);
                        }
                    }}
                    onNode={(node, nodes) => {
                        setLive2dNode(node);
                        setLive2dNodes(nodes);
                    }}
                    extraControls={(
                        <IconButton
                            icon={mdMyLocation}
                            label={t("page.story.reader.autoScroll")}
                            variant="standard"
                            selected={isScrollLocked}
                            onClick={() => setIsScrollLocked(prev => !prev)}
                        />
                    )}
                />
            )}

            {/* Autoplay onboarding banner: one row on a phone, so that the story begins on the first screen */}
            {!isBarOpen && !live2dActive && (
                <Surface tone="default" radius="xl" className="relative z-10 mb-3 flex animate-fade-in items-center justify-between gap-3 p-3 pl-4 sm:mb-6 sm:gap-4 sm:p-5">
                    <div className="min-w-0">
                        <h3 className="flex items-center gap-2 type-title-m text-on-surface">
                            <Icon path={mdGraphicEq} size={20} className="text-primary" />
                            {t("page.story.reader.autoplay")}
                        </h3>
                        <p className="mt-1 hidden type-body-s text-on-surface-variant sm:block">{t("page.story.reader.autoplayHint")}</p>
                    </div>
                    <Button variant="filled" icon={mdPlayArrowFill} onClick={autoplay.toggle} className="shrink-0">
                        {autoplay.canResume ? t("page.story.reader.resumeAutoplay") : t("page.story.reader.autoplay")}
                    </Button>
                </Surface>
            )}

            {scenarioData.characters.length > 0 && (
                <Surface tone="card" radius="lg" className="relative z-10 mb-3 flex flex-wrap items-center gap-1.5 p-3 pl-4 sm:mb-6 sm:gap-2 sm:p-4">
                    <h3 className="mr-1 type-title-s text-on-surface-variant sm:mb-1 sm:mr-0 sm:basis-full">{t("page.story.reader.charactersTitle")}</h3>
                    {scenarioData.characters.map((char) => (
                        <span
                            key={char.id}
                            className="inline-flex h-7 items-center rounded-md3-sm bg-secondary-container px-2.5 type-label-l text-on-secondary-container sm:h-8 sm:px-3"
                        >
                            {char.name}
                        </span>
                    ))}
                </Surface>
            )}

            {/* Dialogue list with IDs to anchor scroll tracking */}
            <div className="relative z-10 space-y-2">
                {scenarioData.actions.map((action, index) => {
                    // While something plays, a line's row takes it there: the Live2D player to its node, autoplay to the row.
                    const node = live2dActive ? live2dRows.nodeOfRow.get(index) : undefined;
                    const plays = node !== undefined || (isBarShown && isStoryLine(action));
                    const active = index === markedIndex;
                    return (
                        <div
                            key={index}
                            id={`snippet-${index}`}
                            className={plays ? "cursor-pointer" : undefined}
                            onClick={plays ? (event) => {
                                // the row's own controls (its voice button) keep their meaning, and so does selecting its text
                                if ((event.target as HTMLElement).closest("button, a, audio")) return;
                                if (window.getSelection()?.isCollapsed === false) return;
                                if (node !== undefined) live2dRef.current?.seek(node);
                                else autoplay.playFrom(index);
                            } : undefined}
                        >
                            {/* only the active row changes while a line plays: the others are not drawn again */}
                            <StorySnippet
                                action={action}
                                index={index}
                                activeIndex={active ? index : -1}
                                playbackProgress={active && isBarShown ? autoplay.progress : 0}
                            />
                        </div>
                    );
                })}
            </div>

            {scenarioData.actions.length > 0 && (
                <div className="relative z-10 py-10 text-center text-on-surface-variant">
                    <p className="type-title-s">— {endLabel ?? t("page.story.reader.defaultEndLabel")} —</p>
                    {useLLMTranslation && (translationSource === "llm" || translationSource === "human") && (
                        <p className="mt-2.5 type-body-s italic">
                            {t("page.story.reader.translationCredit", {
                                source: translationSource === "human"
                                    ? (storyType === "event" && storyId !== undefined && storyId <= 198
                                        ? t("page.story.reader.translationSources.aiPolished")
                                        : t("page.story.reader.translationSources.human"))
                                    : t("page.story.reader.translationSources.ai"),
                            })}
                        </p>
                    )}
                </div>
            )}

            {/* Floating autoplay control bar */}
            {isBarShown && (
                <div
                    ref={barRef}
                    className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 animate-fade-in sm:bottom-6 sm:left-1/2 sm:right-auto sm:w-[520px] sm:-translate-x-1/2"
                >
                    <Surface tone="default" radius="xl" elevation={3} className="overflow-hidden">
                        <LinearProgress
                            value={(activeIndex + 1) / scenarioData.actions.length}
                            aria-label={t("page.story.reader.lineProgress", { current: activeIndex + 1, total: scenarioData.actions.length })}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-x-2 px-2 py-2 sm:flex-nowrap sm:px-3">
                            {/* Line position: a line of its own on a phone, between the buttons on a wider page */}
                            <div className="flex min-w-0 basis-full items-baseline justify-between gap-2 px-2 pb-1 sm:order-2 sm:block sm:flex-1 sm:basis-0 sm:px-1 sm:pb-0 sm:text-center">
                                <span className="block truncate type-label-s text-primary">
                                    {autoplay.ended ? t("page.story.live2d.ended") : t("page.story.reader.autoplay")}
                                </span>
                                <span className="block truncate type-label-m tabular-nums text-on-surface sm:mt-0.5">
                                    {t("page.story.reader.lineProgress", { current: activeIndex + 1, total: scenarioData.actions.length })}
                                </span>
                            </div>

                            <div className="flex items-center sm:order-1 sm:gap-1">
                                <IconButton
                                    icon={mdSkipPrevious}
                                    label={t("common.md3.previous")}
                                    onClick={autoplay.previous ?? undefined}
                                    disabled={!autoplay.previous}
                                />
                                <IconButton
                                    icon={isPlaying ? mdPauseFill : mdPlayArrowFill}
                                    label={isPlaying ? t("page.story.reader.pause") : t("page.story.reader.play")}
                                    variant="filled"
                                    onClick={autoplay.toggle}
                                />
                                {autoplay.ended && nextHref ? (
                                    <IconButton icon={mdSkipNext} label={nextLabel ?? t("page.story.navigation.nextEpisode")} variant="tonal" href={nextHref} />
                                ) : (
                                    <IconButton
                                        icon={mdSkipNext}
                                        label={t("common.md3.next")}
                                        onClick={autoplay.next ?? undefined}
                                        disabled={!autoplay.next}
                                    />
                                )}
                            </div>

                            <div className="flex shrink-0 items-center sm:order-3 sm:gap-1">
                                <Button
                                    variant="text"
                                    size="xs"
                                    onClick={autoplay.cycleSpeed}
                                    title={t("page.story.reader.speed")}
                                    aria-label={`${t("page.story.reader.speed")} ${autoplay.speed}x`}
                                    className="min-w-12 px-2"
                                >
                                    {autoplay.speed}x
                                </Button>
                                <IconButton
                                    icon={mdMyLocation}
                                    label={t("page.story.reader.autoScroll")}
                                    variant="standard"
                                    selected={isScrollLocked}
                                    onClick={() => setIsScrollLocked(prev => !prev)}
                                />
                                <IconButton
                                    icon={mdLandscape}
                                    label={t("page.story.reader.immersionMode")}
                                    variant="standard"
                                    selected={immersionMode}
                                    onClick={() => setImmersionMode(prev => !prev)}
                                />
                                <IconButton icon={mdClose} label={t("page.story.reader.close")} onClick={autoplay.stop} />
                            </div>
                        </div>
                    </Surface>
                </div>
            )}
        </div>
    );
}

export default StoryReader;
