"use client";
import { useCallback, useState, useEffect, useMemo } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useParams, useRouter } from "next/navigation";
import Link from "@/components/LocalizedLink";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { useI18n } from "@/contexts/I18nContext";
import MainLayout from "@/components/MainLayout";
import DetailPageAdCard from "@/components/DetailPageAdCard";
import ExternalLink from "@/components/ExternalLink";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { setMangaView, useMangaView, type MangaView } from "@/hooks/useMangaView";
import type { MangaEntry, MangaLanguage } from "@/types/manga";
import { getMangaImageUrl } from "@/lib/assets";
import { fetchMangaCatalog, mangaEpisodeLabel, pickMangaLanguage } from "@/lib/manga-catalog";
import { localizePathForBrowser } from "@/lib/localized-path";
import { isEditableEventTarget } from "@/lib/shortcuts";
import { md3EffectsFast, md3SpatialFast } from "@/lib/motion";
import { Button, Card, EmptyState, Fab, Icon, IconButton, LoadingState, PageContainer, SectionCard, SegmentedButton, SideSheet, Surface, buttonClassName } from "@/components/md3";
import { isModalOpen } from "@/components/md3/useOverlay";
import { mdArrowBack, mdArrowForward, mdAutoStories, mdChevronLeft, mdChevronRight, mdClose, mdInfo, mdMenu, mdMenuBook, mdOpenInNew } from "@/components/md3/icons";

const EDITION_LANG = { cn: "zh-CN", jp: "ja" } as const;

// ==================== Component ====================

export default function MangaDetailClient() {
    const params = useParams();
    const router = useRouter();
    const mangaId = String(params.id ?? "");
    const { setDetailName } = useBreadcrumb();
    const { t, formatDate, locale } = useI18n();
    const preferredView = useMangaView(locale);
    // Side by side needs room for two strips.
    const canCompare = useMediaQuery("(min-width: 768px)");

    const [allMangas, setAllMangas] = useState<MangaEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [jumpInput, setJumpInput] = useState("");
    const [isBilingualOpen, setIsBilingualOpen] = useState(false);
    const [isFloatMenuOpen, setIsFloatMenuOpen] = useState(false);
    const reduceMotion = useReducedMotion();

    // Fetch all mangas
    useEffect(() => {
        async function fetchMangas() {
            try {
                setIsLoading(true);
                setAllMangas(await fetchMangaCatalog());
                setError(null);
            } catch (err) {
                console.error("Error fetching mangas:", err);
                setError(err instanceof Error ? err.message : t("page.manga.unknownError"));
            } finally {
                setIsLoading(false);
            }
        }
        fetchMangas();
    }, [t]);

    // Current manga
    const currentManga = useMemo(() => {
        return allMangas.find((m) => m.id === mangaId) || null;
    }, [allMangas, mangaId]);

    // Prev / Next based on sorted list
    const { prevManga, nextManga } = useMemo(() => {
        const idx = allMangas.findIndex((m) => m.id === mangaId);
        return {
            prevManga: idx > 0 ? allMangas[idx - 1] : null,
            nextManga: idx >= 0 && idx < allMangas.length - 1 ? allMangas[idx + 1] : null,
        };
    }, [allMangas, mangaId]);

    // What is on the page: both editions, or the preferred one, or the only one there is.
    const preferredLanguage: MangaLanguage = preferredView === "jp" ? "jp" : "cn";
    const hasBoth = Boolean(currentManga?.editions.cn && currentManga.editions.jp);
    const view: MangaView = hasBoth && canCompare && preferredView === "both" ? "both" : currentManga ? pickMangaLanguage(currentManga, preferredLanguage) : preferredLanguage;
    const shownLanguages: MangaLanguage[] = view === "both" ? ["cn", "jp"] : [view];
    const titleOf = useCallback((manga: MangaEntry) => {
        const { title } = manga.editions[pickMangaLanguage(manga, preferredLanguage)]!;
        return t("page.manga.labelWithTitle", { label: mangaEpisodeLabel(manga, t), title });
    }, [preferredLanguage, t]);

    // Update page title
    useEffect(() => {
        if (currentManga) {
            document.title = `Moesekai - ${titleOf(currentManga)}`;
        }
    }, [currentManga, titleOf]);

    // Set breadcrumb detail name
    useEffect(() => {
        if (currentManga) setDetailName(titleOf(currentManga));
    }, [currentManga, setDetailName, titleOf]);

    // Keyboard navigation: ← prev, → next
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Alt + an arrow is the browser's own Back; a field or a sheet on top has its own use for them.
            if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isEditableEventTarget(e.target) || isModalOpen()) return;
            const target = e.key === "ArrowLeft" ? prevManga : e.key === "ArrowRight" ? nextManga : null;
            if (!target) return;
            e.preventDefault();
            router.push(localizePathForBrowser(`/manga/${target.id}`));
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [prevManga, nextManga, router]);

    // The switch keeps its focus after a click, and with it the arrow keys that turn the pages here.
    const chooseView = (next: MangaView) => {
        setMangaView(next);
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && !focused.matches(":focus-visible")) focused.blur();
    };

    // Handle jump to episode
    const handleJump = () => {
        const num = parseInt(jumpInput.trim(), 10);
        if (!isNaN(num) && num > 0) {
            router.push(localizePathForBrowser(`/manga/${num}`));
        }
    };

    // The back-to-top button goes above the group of buttons, however tall it is at the moment.
    const floatRef = useCallback((group: HTMLDivElement | null) => {
        if (!group) return;
        const { style } = document.documentElement;
        const observer = new ResizeObserver(() => style.setProperty("--bottom-bar-height", `${group.offsetHeight + 16}px`));
        observer.observe(group);
        return () => {
            observer.disconnect();
            style.removeProperty("--bottom-bar-height");
        };
    }, []);

    if (isLoading) {
        return (
            <MainLayout>
                <LoadingState className="min-h-[50vh]" label={t("page.manga.loading")} />
            </MainLayout>
        );
    }

    if (error || !currentManga) {
        return (
            <MainLayout>
                <PageContainer>
                    <EmptyState
                        icon={mdMenuBook}
                        title={t("page.manga.notFoundTitle", { id: mangaId })}
                        description={t("page.manga.notFoundDesc")}
                        action={
                            <Button variant="filled" icon={mdArrowBack} href="/manga">
                                {t("page.manga.backToList")}
                            </Button>
                        }
                    />
                </PageContainer>
            </MainLayout>
        );
    }

    const mainEdition = currentManga.editions[shownLanguages[0]]!;
    const otherLanguage: MangaLanguage = shownLanguages[0] === "cn" ? "jp" : "cn";
    const otherEdition = currentManga.editions[otherLanguage];
    const currentLabel = mangaEpisodeLabel(currentManga, t);
    const contributors = Object.entries(currentManga.editions.cn?.contributors ?? {});
    const languageNames: Record<MangaLanguage, string> = { cn: t("page.manga.chineseVersion"), jp: t("page.manga.japaneseOriginal") };
    const sources = (["cn", "jp"] as const).flatMap((language) => {
        const url = currentManga.editions[language]?.url;
        return url ? [{ language, url }] : [];
    });

    return (
        <MainLayout>
            <PageContainer className={`relative ${view === "both" ? "max-w-6xl" : "max-w-4xl"}`}>
                {/* Top Navigation Bar: Prev / Jump / Next */}
                <Surface tone="card" className="mb-6 flex items-center justify-between gap-2 px-3 py-3 sm:px-4">
                    {/* Prev */}
                    {prevManga ? (
                        <Button variant="text" icon={mdChevronLeft} href={`/manga/${prevManga.id}`} className="pl-2">
                            <span className="hidden sm:inline">{mangaEpisodeLabel(prevManga, t)}</span>
                            <span className="sm:hidden">{t("page.manga.previousEpisode")}</span>
                        </Button>
                    ) : (
                        <div className="px-2 type-body-m text-on-surface-variant">{t("page.manga.firstEpisodeReached")}</div>
                    )}

                    {/* Jump to */}
                    <div className="flex items-center gap-2">
                        <span className="hidden type-label-l text-on-surface-variant sm:inline">{t("page.manga.jumpLabel")}</span>
                        <input
                            type="number"
                            min={1}
                            value={jumpInput}
                            onChange={(e) => setJumpInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleJump(); }}
                            placeholder={currentManga.series ? "" : `${currentManga.number}`}
                            aria-label={t("page.manga.jumpLabel")}
                            className="h-10 w-16 rounded-md3-md border border-outline bg-transparent px-2 text-center type-body-m text-on-surface caret-primary outline-none placeholder:text-on-surface-variant focus:border-2 focus:border-primary"
                        />
                        <IconButton variant="tonal" icon={mdArrowForward} label={t("page.manga.jumpLabel")} onClick={handleJump} />
                    </div>

                    {/* Next */}
                    {nextManga ? (
                        <Button variant="text" trailingIcon={mdChevronRight} href={`/manga/${nextManga.id}`} className="pr-2">
                            <span className="hidden sm:inline">{mangaEpisodeLabel(nextManga, t)}</span>
                            <span className="sm:hidden">{t("page.manga.nextEpisode")}</span>
                        </Button>
                    ) : (
                        <div className="px-2 type-body-m text-on-surface-variant">{t("page.manga.latestEpisodeReached")}</div>
                    )}
                </Surface>

                {/* Header */}
                <header className="mb-6">
                    <div className="mb-2 flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center rounded-md3-sm bg-primary-container px-3 py-1 type-label-l text-on-primary-container">
                            {currentLabel}
                        </span>
                        {mainEdition.date !== null && (
                            <span className="type-label-m text-on-surface-variant">
                                {formatDate(mainEdition.date * 1000, {
                                    year: "numeric",
                                    month: "long",
                                    day: "numeric",
                                })}
                            </span>
                        )}
                    </div>
                    <h1 lang={EDITION_LANG[shownLanguages[0]]} className="mt-2 type-headline-m text-on-surface sm:type-headline-l">
                        {mainEdition.title}
                    </h1>
                    {otherEdition && (
                        <p lang={EDITION_LANG[otherLanguage]} className="mt-1 type-body-l text-on-surface-variant">
                            {otherEdition.title}
                        </p>
                    )}
                </header>

                {/* Edition switch */}
                {hasBoth ? (
                    <SegmentedButton
                        aria-label={t("page.manga.editionLabel")}
                        className={`mb-4 w-full ${canCompare ? "sm:max-w-md" : "sm:max-w-xs"}`}
                        value={view}
                        onValueChange={chooseView}
                        options={[
                            { value: "cn", label: languageNames.cn },
                            { value: "jp", label: languageNames.jp },
                            ...(canCompare ? [{ value: "both" as const, label: t("page.manga.compareEditions") }] : []),
                        ]}
                    />
                ) : (
                    !currentManga.editions.cn && <p className="mb-4 type-body-m text-on-surface-variant">{t("page.manga.noChineseVersion")}</p>
                )}

                {/* Full Manga Image */}
                <div className={view === "both" ? "mb-6 grid grid-cols-2 gap-4" : "mb-6"}>
                    {shownLanguages.map((language) => {
                        const edition = currentManga.editions[language]!;
                        return (
                            <Surface key={edition.image} tone="lowest" className="overflow-hidden p-1 shadow-elev-1">
                                {/* The size of nearly every strip: it holds the place, so switching editions keeps the scroll position. */}
                                <img
                                    src={getMangaImageUrl(edition.image)}
                                    alt={t("page.manga.labelWithTitle", { label: currentLabel, title: edition.title })}
                                    width={1244}
                                    height={4096}
                                    className="h-auto w-full rounded-md3-lg"
                                    loading="eager"
                                />
                            </Surface>
                        );
                    })}
                </div>

                {/* Info Card: Contributors + Source Link */}
                <SectionCard title={t("page.manga.mangaInfo")} icon={mdInfo} className="mb-8" bodyClassName="p-0">
                    <div className="divide-y divide-outline-variant">
                        {/* Contributors */}
                        {contributors.length > 0 && (
                            <div className="px-5 py-4">
                                <p className="mb-3 type-title-s text-on-surface-variant">{t("page.manga.contributors")}</p>
                                <div className="flex flex-wrap gap-2">
                                    {contributors.map(([role, name]) => (
                                        <span
                                            key={role}
                                            className="inline-flex items-center gap-1.5 rounded-md3-sm bg-surface-container px-3 py-1.5 type-label-l"
                                        >
                                            <span className="text-on-surface-variant">{role}</span>
                                            <span className="text-on-surface">{name}</span>
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Source link */}
                        {sources.map(({ language, url }) => (
                            <div key={language} className="flex items-center justify-between gap-3 px-5 py-4">
                                <span className="type-body-m text-on-surface-variant">{languageNames[language]}</span>
                                <ExternalLink
                                    href={url}
                                    className={buttonClassName({ variant: "outlined", size: "s" })}
                                >
                                    <Icon path={mdOpenInNew} size={18} />
                                    {t("page.manga.viewOriginalPost")}
                                </ExternalLink>
                            </div>
                        ))}
                    </div>
                </SectionCard>

                <div className="mx-auto mb-8 max-w-xl">
                    <DetailPageAdCard />
                </div>

                {/* Bottom Navigation: Prev / Next (large) */}
                <div className="mb-8 grid grid-cols-2 gap-4">
                    {prevManga ? (
                        <Card
                            variant="filled"
                            href={`/manga/${prevManga.id}`}
                            className="flex flex-col items-start gap-1.5 p-5"
                        >
                            <span className="flex items-center gap-1 type-label-l text-primary">
                                <Icon path={mdChevronLeft} size={18} />
                                {t("page.manga.previousEpisode")}
                            </span>
                            <span className="w-full truncate type-title-s text-on-surface">
                                {titleOf(prevManga)}
                            </span>
                        </Card>
                    ) : (
                        <div />
                    )}

                    {nextManga ? (
                        <Card
                            variant="filled"
                            href={`/manga/${nextManga.id}`}
                            className="flex flex-col items-end gap-1.5 p-5 text-right"
                        >
                            <span className="flex items-center gap-1 type-label-l text-primary">
                                {t("page.manga.nextEpisode")}
                                <Icon path={mdChevronRight} size={18} />
                            </span>
                            <span className="w-full truncate type-title-s text-on-surface">
                                {titleOf(nextManga)}
                            </span>
                        </Card>
                    ) : (
                        <div />
                    )}
                </div>
            </PageContainer>

            {/* Floating actions: bilingual panel + flip navigation */}
            <div ref={floatRef} className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
                {/* Expanded Quick Navigation Card */}
                <AnimatePresence>
                    {isFloatMenuOpen && (
                        <motion.div
                            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
                            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.96 }}
                            transition={reduceMotion ? md3EffectsFast : md3SpatialFast}
                            style={{ transformOrigin: "bottom right" }}
                            className="w-64 rounded-md3-lg bg-surface-container text-on-surface shadow-elev-3"
                        >
                            <div className="flex items-center justify-between py-1 pl-4 pr-1">
                                <span className="type-title-s text-on-surface-variant">
                                    {t("page.story.reader.floatBallMenu")}
                                </span>
                                <IconButton size="s" icon={mdClose} label={t("common.md3.close")} onClick={() => setIsFloatMenuOpen(false)} />
                            </div>

                            {/* Prev & Next Quick Buttons */}
                            <div className="mb-3 grid grid-cols-2 gap-2 px-3">
                                {prevManga ? (
                                    <Button variant="tonal" size="xs" icon={mdChevronLeft} href={`/manga/${prevManga.id}`}>
                                        {t("page.manga.previousEpisode")}
                                    </Button>
                                ) : (
                                    <Button variant="tonal" size="xs" disabled>
                                        {t("page.manga.previousEpisode")}
                                    </Button>
                                )}

                                {nextManga ? (
                                    <Button variant="tonal" size="xs" trailingIcon={mdChevronRight} href={`/manga/${nextManga.id}`}>
                                        {t("page.manga.nextEpisode")}
                                    </Button>
                                ) : (
                                    <Button variant="tonal" size="xs" disabled>
                                        {t("page.manga.nextEpisode")}
                                    </Button>
                                )}
                            </div>

                            {/* Fast chapters jump list */}
                            <div className="custom-scrollbar mx-3 mb-3 max-h-40 overflow-y-auto rounded-md3-sm bg-surface-container-high p-1">
                                {allMangas.map((m) => (
                                    <Link
                                        key={m.id}
                                        href={`/manga/${m.id}`}
                                        aria-current={m.id === currentManga.id ? "page" : undefined}
                                        className={`state-layer focus-ring my-0.5 flex items-center justify-between rounded-md3-xs px-2.5 py-1.5 type-label-m ${
                                            m.id === currentManga.id
                                                ? "bg-secondary-container text-on-secondary-container"
                                                : "text-on-surface-variant"
                                        }`}
                                    >
                                        <span className="shrink-0">{m.series ? mangaEpisodeLabel(m, t) : `#${m.number}`}</span>
                                        <span className="ml-2 truncate text-right">{m.editions[pickMangaLanguage(m, preferredLanguage)]!.title}</span>
                                    </Link>
                                ))}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* Bilingual panel trigger */}
                <Fab
                    color="surface"
                    icon={mdAutoStories}
                    label={t("page.story.reader.mangaPanel")}
                    onClick={() => setIsBilingualOpen(true)}
                />

                {/* Flip navigation trigger */}
                <Fab
                    color="primary-container"
                    icon={isFloatMenuOpen ? mdClose : mdMenu}
                    label={t("page.story.reader.floatBallMenu")}
                    aria-expanded={isFloatMenuOpen}
                    onClick={() => setIsFloatMenuOpen(!isFloatMenuOpen)}
                />
            </div>

            {/* Bilingual split comparison & Translation notes */}
            <SideSheet
                isOpen={isBilingualOpen}
                onClose={() => setIsBilingualOpen(false)}
                title={t("page.story.reader.mangaPanel")}
                widthClassName="w-[min(384px,calc(100vw-3.5rem))]"
                bodyClassName="space-y-6"
            >
                {/* Bilingual Metadata */}
                <section className="space-y-3">
                    <h4 className="type-title-s text-on-surface-variant">
                        {t("page.story.reader.bilingualTitle")}
                    </h4>
                    <div className="space-y-2 rounded-md3-md bg-surface-container p-4">
                        {(["cn", "jp"] as const).map((language) => currentManga.editions[language] && (
                            <div key={language}>
                                <span className="mb-0.5 block type-label-s text-on-surface-variant">{languageNames[language]}</span>
                                <span lang={EDITION_LANG[language]} className="type-title-s text-on-surface">{currentManga.editions[language].title}</span>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Contributors & Translation credits */}
                {contributors.length > 0 && <section className="space-y-3">
                    <h4 className="type-title-s text-on-surface-variant">
                        {t("page.manga.contributors")}
                    </h4>
                    <div className="grid grid-cols-1 gap-2">
                        {contributors.map(([role, name]) => (
                            <div
                                key={role}
                                className="flex items-center justify-between rounded-md3-md bg-surface-container p-3"
                            >
                                <span className="type-label-l text-on-surface-variant">{role}</span>
                                <span className="type-label-l text-primary">{name}</span>
                            </div>
                        ))}
                    </div>
                </section>}

                {/* Translator Essay / Commentary */}
                {currentManga.editions.cn && <section className="space-y-3">
                    <h4 className="type-title-s text-on-surface-variant">
                        {t("page.story.reader.mangaEssayTitle")}
                    </h4>
                    <div className="space-y-3 rounded-md3-md bg-surface-container p-4 type-body-s text-on-surface-variant">
                        <p>
                            <span className="type-label-l text-on-surface">{t("page.manga.contributors")}：</span>
                            {t("page.story.reader.mangaEssay1")}
                        </p>
                        <p>
                            <span className="type-label-l text-on-surface">{t("page.manga.mangaInfo")}：</span>
                            {t("page.story.reader.mangaEssay2")}
                        </p>
                        <p className="border-t border-outline-variant pt-2 text-center type-label-s italic">
                            {t("page.story.reader.mangaEssayFooter")}
                        </p>
                    </div>
                </section>}

                {/* Source Post */}
                {sources.length > 0 && <section className="space-y-3">
                    <h4 className="type-title-s text-on-surface-variant">
                        {t("page.manga.source")}
                    </h4>
                    {sources.map(({ language, url }) => (
                        <ExternalLink
                            key={language}
                            href={url}
                            className={buttonClassName({ variant: "outlined", size: "s", fullWidth: true })}
                        >
                            <Icon path={mdOpenInNew} size={18} />
                            {languageNames[language]}
                        </ExternalLink>
                    ))}
                </section>}
            </SideSheet>
        </MainLayout>
    );
}
