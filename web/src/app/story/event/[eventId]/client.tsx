"use client";
import { Button, Card, EmptyState, Icon, LoadingState, PageContainer, SectionCard, cardClassName } from "@/components/md3";
import { mdArrowBack, mdChevronRight, mdEventBusy, mdInfo, mdOpenInNew, mdSummarize, mdViewList } from "@/components/md3/icons";
import { StoryBadge } from "@/components/story/StoryReaderChrome";
import React, { useEffect } from "react";
import { useParams } from "next/navigation";
import Image from "next/image";
import MainLayout from "@/components/MainLayout";
import DetailPager from "@/components/common/DetailPager";
import { fetchMasterData, fetchBilibiliEventsData } from "@/lib/fetch";
import {
  IEventInfo,
  IBilibiliEventsResponse,
  IBilibiliEvent,
} from "@/types/events";
import { IEventStory } from "@/types/story";
import { useLoaded } from "@/hooks/useLoaded";
import { getStoryEventDetailUrl, type StoryEventPreview } from "@/lib/story-event-detail";
import {
  getEventLogoUrl,
  getEventBannerUrl,
  getStoryEpisodeImageUrl,
} from "@/lib/assets";
import type { AssetSourceType } from "@/contexts/ThemeContext";
import { useTheme } from "@/contexts/ThemeContext";
import ExternalLink from "@/components/ExternalLink";
import { useI18n } from "@/contexts/I18nContext";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { useTranslation } from "@/contexts/TranslationContext";
import {
  getStoryTranslation,
  loadEventStoryTranslation,
  selectEventStoryLocalizedText,
} from "@/lib/eventStoryTranslation";

interface IHubStoryDetailChapter {
  chapter_no: number;
  title_jp: string;
  title_cn: string;
  summary_cn: string;
}

interface IHubStoryDetailResponse {
  event_id: number;
  title_jp: string;
  title_cn: string;
  outline_jp?: string;
  outline_cn?: string;
  summary_cn?: string;
  chapters?: IHubStoryDetailChapter[];
}

interface StoryMaster {
  /** Null when the chosen server does not have the event. */
  event: IEventInfo | null;
  story: IEventStory | null;
  /** The events that have a story, for the ones before and after this. */
  storyEventIds: ReadonlySet<number>;
}

async function fetchStoryMaster(eventId: number): Promise<StoryMaster> {
  const [events, stories] = await Promise.all([
    fetchMasterData<IEventInfo[]>("events.json"),
    fetchMasterData<IEventStory[]>("eventStories.json"),
  ]);
  return {
    event: events.find((event) => event.id === eventId) ?? null,
    story: stories.find((story) => story.eventId === eventId) ?? null,
    storyEventIds: new Set(stories.map((story) => story.eventId)),
  };
}

async function fetchStorySummary(eventId: number): Promise<IHubStoryDetailResponse> {
  const response = await fetch(getStoryEventDetailUrl(eventId));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function fetchBilibiliEvent(eventId: number): Promise<IBilibiliEvent | null> {
  const { events } = await fetchBilibiliEventsData<IBilibiliEventsResponse>();
  return events.find((event) => event.event_id === eventId && event.bilibili_url) ?? null;
}

/** About as long as these usually are, in characters. */
const CHAPTER_SUMMARY_LENGTH = 175;
const EVENT_SUMMARY_LENGTH = 200;
const OUTLINE_LENGTH = 70;
const NAME_LENGTH = 8;

/**
 * Stands in for a text on its way, as long as such a text usually is and wrapped like it, so that
 * little moves when it comes. The letters are generated content: not part of the page's text.
 */
function PendingText({ length }: { length: number }) {
  return (
    <span
      aria-hidden
      data-fill={"\uff4d".repeat(length)}
      className="animate-pulse select-none rounded-md3-xs bg-surface-container-highest box-decoration-clone text-transparent before:content-[attr(data-fill)]"
    />
  );
}

function ChapterItem({
  eventId,
  chapterNo,
  title,
  summary,
  isSummaryPending,
  imageUrl,
}: {
  eventId: number;
  chapterNo: number;
  title: string;
  summary: string;
  isSummaryPending: boolean;
  imageUrl: string;
}) {
  const { t } = useI18n();

  return (
    <Card
      href={`/story/event/${eventId}/${chapterNo}`}
      variant="filled"
      radius="lg"
      className="group mb-4 p-4 last:mb-0"
    >
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative aspect-video w-full shrink-0 self-center overflow-hidden rounded-md3-md bg-surface-container-high sm:aspect-[16/9] sm:w-64 sm:self-start">
          <Image
            src={imageUrl}
            alt={`Episode ${chapterNo}`}
            fill
            className="object-contain"
            unoptimized
          />
          <div className="absolute left-1.5 top-1.5 rounded-md3-xs bg-surface-container-highest/90 px-1.5 py-0.5 type-label-s text-on-surface">
            #{chapterNo}
          </div>
        </div>
        <div className="min-w-0 flex-1 py-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="line-clamp-1 type-title-m text-on-surface transition-colors group-hover:text-primary">
              {title || <PendingText length={NAME_LENGTH} />}
            </h3>
            <Icon path={mdChevronRight} size={20} className="text-on-surface-variant sm:hidden" />
          </div>
          {summary || isSummaryPending ? (
            <p className="mt-2 type-body-m text-on-surface-variant">{summary || <PendingText length={CHAPTER_SUMMARY_LENGTH} />}</p>
          ) : (
            <p className="mt-1 type-body-m italic text-on-surface-variant">{t("page.story.event.noChapterSummary")}</p>
          )}
        </div>
        <Icon path={mdChevronRight} size={20} className="hidden self-center text-on-surface-variant sm:block" />
      </div>
    </Card>
  );
}

export default function StoryEventDetailClient({
  preview,
  previewAssetSource,
}: {
  /** From the server the page's language starts with; null for what it did not know yet. */
  preview: StoryEventPreview | null;
  previewAssetSource: AssetSourceType;
}) {
  const params = useParams();
  const { assetSource: chosenAssetSource, serverSource, useLLMTranslation, hasHydratedThemeSettings } = useTheme();
  const { locale, t } = useI18n();
  const { t: translateMasterText, pending: isMasterTextPending } = useTranslation();
  const eventId = Number(params.eventId);
  // Until the reader's own choice is known, what most have: the pictures are then asked for only once.
  const assetSource = hasHydratedThemeSettings ? chosenAssetSource : previewAssetSource;

  // Each is shown when it is there: none waits for another, least of all for one it can do without.
  const master = useLoaded(eventId && hasHydratedThemeSettings ? `${serverSource}|${eventId}` : null, () => fetchStoryMaster(eventId));
  const summaryState = useLoaded(eventId ? String(eventId) : null, () => fetchStorySummary(eventId));
  const bilibiliEvent = useLoaded(eventId ? String(eventId) : null, () => fetchBilibiliEvent(eventId)).value;
  const isSummaryPending = Boolean(eventId) && !summaryState.value && !summaryState.error;
  const summary = summaryState.value;

  // The names as the lists and the reader show them: the CN server's own, else the site's translation.
  const readsServerText = serverSource === "cn" && locale === "zh-CN";
  const isTranslated = locale === "zh-CN" || locale === "en-US";
  const wantsStoryTranslation = Boolean(eventId) && hasHydratedThemeSettings && !readsServerText && isTranslated && useLLMTranslation;
  const translationState = useLoaded(
    wantsStoryTranslation ? `${locale}|${eventId}` : null,
    async () => ({ translation: await loadEventStoryTranslation(eventId, locale) }),
  );
  const isTranslationPending = wantsStoryTranslation && !translationState.value && !translationState.error;

  const event = master.value?.event ?? null;
  const story = master.value?.story ?? null;
  const source = event
    ? {
        name: event.name,
        asset: event.assetbundleName,
        episodes: story?.eventStoryEpisodes.map((episode) => ({ no: episode.episodeNo, title: episode.title })) ?? [],
      }
    : master.value ? null : preview;

  // A name that may still change is left as the preview has it, or out, until the last word is in.
  // Where the site has no translation, that is the summary's.
  const isSummaryNamePending = locale === "zh-CN" && isSummaryPending;
  const translatedName = event ? translateMasterText("events", "name", event.name) ?? undefined : undefined;
  const finalName = !event ? "" : readsServerText
    ? event.name
    : selectEventStoryLocalizedText(locale, event.name, translatedName || summary?.title_cn, translatedName);
  const isNameFinal = Boolean(event) && (readsServerText || (!isMasterTextPending && Boolean(translatedName || !isSummaryNamePending)));
  // Nothing is named when the chosen server turns out not to have the event.
  const displayName = isNameFinal ? finalName : (source && preview?.name) || "";

  const { setDetailName } = useBreadcrumb();
  useEffect(() => {
    setDetailName(displayName || null);
  }, [displayName, setDetailName]);

  const eventName = event?.name;
  useEffect(() => {
    if (eventName) document.title = t("page.story.event.documentTitle", { name: eventName });
  }, [eventName, t]);

  if (!source && eventId && !master.value && !master.error) {
    return (
      <MainLayout>
        <LoadingState label={t("common.state.loading")} reserveViewport />
      </MainLayout>
    );
  }

  if (!source) {
    return (
      <MainLayout>
        <PageContainer>
          <EmptyState
            icon={mdEventBusy}
            title={t("page.events.notFoundTitle", { id: eventId })}
            description={master.error ? t("common.state.loadingFailed") : t("page.story.event.eventNotFound")}
            action={
              <Button variant="filled" icon={mdArrowBack} href="/story/event">
                {t("page.events.backToList")}
              </Button>
            }
          />
        </PageContainer>
      </MainLayout>
    );
  }

  const originalName = summary?.title_jp || preview?.originalName || event?.name;
  const translatedChapterTitle = (chapterNo: number) => getStoryTranslation(translationState.value?.translation ?? null, chapterNo)?.title;
  // The summary lists the chapters too, in case the server does not.
  const chapterNos = summary?.chapters?.length ? summary.chapters.map((chapter) => chapter.chapter_no) : source.episodes.map((episode) => episode.no);
  const chapters = chapterNos.map((no) => {
    const own = source.episodes.find((episode) => episode.no === no)?.title;
    const summarized = summary?.chapters?.find((chapter) => chapter.chapter_no === no);
    const translated = translatedChapterTitle(no);
    // The same order as the chapter's own page has; the summary's title is for what has neither.
    const finalTitle = (readsServerText && own) || selectEventStoryLocalizedText(
      locale,
      own || summarized?.title_jp,
      translated || summarized?.title_cn,
      translated,
    );
    const isTitleFinal = Boolean(event) && (readsServerText || (!isTranslationPending && Boolean(translated || !isSummaryNamePending)));
    return {
      no,
      title: isTitleFinal ? finalTitle : preview?.episodes.find((episode) => episode.no === no)?.title ?? "",
      summary: selectEventStoryLocalizedText(locale, undefined, summarized?.summary_cn),
    };
  });
  // Summaries are in Chinese only.
  const isSummaryTextPending = locale === "zh-CN" && isSummaryPending;
  const displaySummary = selectEventStoryLocalizedText(locale, undefined, summary?.summary_cn);
  const isOutlineKnown = Boolean(event || master.error || (locale === "zh-CN" && summary?.outline_cn));
  const isOutlinePending = isSummaryTextPending || !isOutlineKnown;
  const displayOutline = isOutlinePending ? "" : selectEventStoryLocalizedText(
    locale,
    story?.outline || summary?.outline_jp,
    summary?.outline_cn,
  );
  const showSummaryCredit = locale === "zh-CN"
    && Boolean(summary?.summary_cn || summary?.outline_cn);

  return (
    <MainLayout>
      <PageContainer>
        {/* Banner */}
        <div className="relative mb-8 flex min-h-[200px] items-center overflow-hidden rounded-md3-xl bg-surface-card border border-outline-variant/70 sm:min-h-[250px]">
          <div className="absolute inset-0 z-0">
            <Image
              src={getEventBannerUrl(source.asset, assetSource)}
              alt={displayName}
              fill
              className="scale-105 object-cover opacity-40 blur-sm"
              unoptimized
            />
            <div className="absolute inset-0 bg-surface-container-low/70" />
          </div>
          <div className="relative z-10 flex w-full flex-col items-center gap-6 p-6 sm:flex-row sm:gap-10 sm:p-10">
            <div className="relative aspect-[2/1] w-48 shrink-0 sm:w-64">
              <Image
                src={getEventLogoUrl(source.asset, assetSource)}
                alt={displayName}
                fill
                className="object-contain"
                unoptimized
              />
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <h1 className="mb-2 type-headline-m text-on-surface sm:type-headline-l">{displayName || <PendingText length={NAME_LENGTH} />}</h1>
              {originalName && displayName && originalName !== displayName && (
                <p className="max-w-2xl type-body-m text-on-surface-variant">{originalName}</p>
              )}
            </div>
          </div>
        </div>

        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 lg:grid-cols-3">
          {/* Left: Summary */}
          <div className="space-y-4 lg:col-span-1">
            <Card href={`/events/${eventId}`} variant="filled" radius="lg" className="group">
              <div className="flex items-center gap-4 p-5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md3-md bg-primary-container text-on-primary-container">
                  <Icon path={mdInfo} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="type-title-m text-on-surface transition-colors group-hover:text-primary">
                    {t("page.story.event.eventDetailTitle")}
                  </h3>
                  <p className="mt-0.5 truncate type-body-s text-on-surface-variant">
                    {t("page.story.event.eventDetailDescription")}
                  </p>
                </div>
                <Icon path={mdChevronRight} size={20} className="text-on-surface-variant" />
              </div>
            </Card>

            {bilibiliEvent && (
              <ExternalLink
                href={bilibiliEvent.bilibili_url!}
                className={cardClassName({ variant: "filled", radius: "lg", interactive: true }) + " group"}
              >
                <div className="flex items-center gap-4 p-5">
                  {/* Bilibili brand mark keeps its official color */}
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md3-md bg-[#fb7299]/10">
                    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path
                        fillRule="evenodd"
                        clipRule="evenodd"
                        d="M4.977 3.561a1.31 1.31 0 111.818-1.884l2.828 2.728c.08.078.149.163.205.254h4.277a1.32 1.32 0 01.205-.254l2.828-2.728a1.31 1.31 0 011.818 1.884L17.82 4.66h.848A5.333 5.333 0 0124 9.992v7.34a5.333 5.333 0 01-5.333 5.334H5.333A5.333 5.333 0 010 17.333V9.992a5.333 5.333 0 015.333-5.333h.781L4.977 3.56zm.356 3.67a2.667 2.667 0 00-2.666 2.667v7.529a2.667 2.667 0 002.666 2.666h13.334a2.667 2.667 0 002.666-2.666v-7.53a2.667 2.667 0 00-2.666-2.666H5.333zm1.334 5.192a1.333 1.333 0 112.666 0v1.192a1.333 1.333 0 11-2.666 0v-1.192zM16 11.09c-.736 0-1.333.597-1.333 1.333v1.192a1.333 1.333 0 102.666 0v-1.192c0-.736-.597-1.333-1.333-1.333z"
                        fill="#FB7299"
                      />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="type-title-m text-on-surface transition-colors group-hover:text-primary">
                      {t("page.story.event.bilibiliTranslationTitle")}
                    </h3>
                    <p className="mt-0.5 truncate type-body-s text-on-surface-variant">
                      {t("page.story.event.bilibiliTranslationDescription")}
                    </p>
                  </div>
                  <Icon path={mdOpenInNew} size={20} className="text-on-surface-variant" />
                </div>
              </ExternalLink>
            )}

            <SectionCard title={t("page.story.event.summaryTitle")} icon={mdSummarize}>
              {displaySummary || isSummaryTextPending ? (
                <p className="type-body-m text-on-surface-variant">{displaySummary || <PendingText length={EVENT_SUMMARY_LENGTH} />}</p>
              ) : (
                <p className="type-body-m italic text-on-surface-variant">{t("page.story.event.noEventSummary")}</p>
              )}
              {(displayOutline || isOutlinePending) && (
                <div className="mt-6 border-t border-outline-variant pt-6">
                  <h3 className="mb-2 type-title-s text-on-surface">{t("page.story.event.outlineTitle")}</h3>
                  <p className="type-body-m text-on-surface-variant">{displayOutline || <PendingText length={OUTLINE_LENGTH} />}</p>
                </div>
              )}
              {showSummaryCredit && (
                <div className="mt-6 border-t border-outline-variant pt-4">
                  <p className="text-right type-body-s italic text-on-surface-variant">{t("page.story.event.summaryCredit")}</p>
                </div>
              )}
            </SectionCard>
          </div>

          {/* Right: Chapters */}
          <div className="lg:col-span-2">
            <div className="mb-6 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 type-title-l text-on-surface">
                <Icon path={mdViewList} className="text-primary" />
                {t("page.story.event.chapterListTitle")}
              </h2>
              <StoryBadge tone="neutral">{t("page.story.event.chapterCount", { count: chapters.length })}</StoryBadge>
            </div>

            <div className="space-y-4">
              {chapters.length > 0 ? (
                chapters.map((chapter) => (
                  <ChapterItem
                    key={chapter.no}
                    eventId={eventId}
                    chapterNo={chapter.no}
                    title={chapter.title}
                    summary={chapter.summary}
                    isSummaryPending={isSummaryTextPending}
                    imageUrl={getStoryEpisodeImageUrl(source.asset, chapter.no, assetSource)}
                  />
                ))
              ) : (
                <div className="rounded-md3-lg border border-dashed border-outline-variant bg-surface-container-low">
                  <EmptyState icon={mdViewList} title={t("page.story.event.noChapters")} className="py-12" />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* It reads a list that this page has asked for as well: not at the same time. */}
        {master.value && <DetailPager kind="story/event" id={eventId} among={master.value.storyEventIds} />}
        <div className="mt-12 text-center">
          <Button variant="tonal" icon={mdArrowBack} href="/story/event">
            {t("page.story.unit.backToList")}
          </Button>
        </div>
      </PageContainer>
    </MainLayout>
  );
}
