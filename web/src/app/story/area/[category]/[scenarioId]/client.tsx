"use client";
import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { PageContainer } from "@/components/md3";
import { ServerSourceBadge, StoryBackButton, StoryEpisodeNav, StoryReaderHeader } from "@/components/story/StoryReaderChrome";
import { useParams } from "next/navigation";
import MainLayout from "@/components/MainLayout";
import { StoryReader } from "@/components/story/StoryReader";
import { StoryTranslationSourceBadge } from "@/components/story/StoryTranslationSourceBadge";
import { fetchMasterData } from "@/lib/fetch";
import { useTheme, type ServerSourceType } from "@/contexts/ThemeContext";
import { useI18n } from "@/contexts/I18nContext";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { fetchStoryAssetFromMirror, StoryAssetMissingError } from "@/lib/storyAsset";
import { mergeTranslations, processScenarioForDisplay } from "@/lib/storyLoader";
import {
    areaTalkTranslationGroup,
    IEventStoryTranslation,
    loadStoryTranslation,
    sideStoryTranslationEnabled,
    storyEpisodeTranslationSource,
} from "@/lib/eventStoryTranslation";
import { IProcessedScenarioData } from "@/types/story";
import type { UiLocale } from "@/lib/i18n";
import { sanitizeCommunityTargetId } from "@/types/community";
import { getAreaCategory, urlParamToCategory, type IActionSet } from "../../areaCategory";

const EntityCommunitySection = dynamic(
    () => import("@/components/community/EntityCommunitySection"),
    { ssr: false },
);

interface IArea { id: number; name: string; subName?: string; }
interface AreaTalkLink { href: string; title: string }

export default function StoryAreaTalkClient() {
    const params = useParams();
    const { setDetailName } = useBreadcrumb();
    const { serverSource, assetSource, useLLMTranslation } = useTheme();
    const { locale, t } = useI18n();
    const areaIdParam = decodeURIComponent(params.category as string);
    const scenarioId = decodeURIComponent(params.scenarioId as string);
    const lang: "jp" | "cn" = serverSource === "cn" ? "cn" : "jp";

    const [areaName, setAreaName] = useState<string>("");
    /** The talks before and after this one in the category's list. */
    const [neighbours, setNeighbours] = useState<{ prev: AreaTalkLink | null; next: AreaTalkLink | null }>({ prev: null, next: null });
    const [actionSet, setActionSet] = useState<{ id: number; areaId: number; serverSource: ServerSourceType } | null>(null);
    const [scenarioData, setScenarioData] = useState<IProcessedScenarioData | null>(null);
    const [missingPaths, setMissingPaths] = useState<string[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [translationState, setTranslationState] = useState<{
        group: number;
        locale: UiLocale;
        translation: IEventStoryTranslation | null;
    } | null>(null);

    useEffect(() => {
        if (!scenarioId) return;
        // serverSource hydrates from localStorage one frame after mount; drop the stale run.
        let cancelled = false;
        async function load() {
            setIsLoading(true);
            setError(null);
            setMissingPaths(null);
            setScenarioData(null);
            try {
                const [actionSetsData, areasData] = await Promise.all([
                    fetchMasterData<IActionSet[]>("actionSets.json"),
                    fetchMasterData<IArea[]>("areas.json"),
                ]);
                if (cancelled) return;
                const action = actionSetsData.find(a => a.scenarioId === scenarioId);
                if (!action?.scenarioId) throw new Error(t("page.story.area.dialogueNotFound"));

                setActionSet({ id: action.id, areaId: action.areaId, serverSource });
                const nameOf = (areaId: number) => {
                    const area = areasData.find(a => a.id === areaId);
                    return area ? (area.subName ? `${area.name} - ${area.subName}` : area.name) : t("page.story.area.areaFallback", { id: areaId });
                };
                const name = nameOf(action.areaId);
                setAreaName(name);
                const category = urlParamToCategory(areaIdParam);
                const siblings = actionSetsData.filter(a => a.scenarioId && getAreaCategory(a) === category);
                const at = siblings.findIndex(a => a.id === action.id);
                const linkTo = (talk: IActionSet | undefined): AreaTalkLink | null => talk?.scenarioId ? {
                    href: `/story/area/${encodeURIComponent(areaIdParam)}/${encodeURIComponent(talk.scenarioId)}`,
                    title: nameOf(talk.areaId),
                } : null;
                setNeighbours(at < 0 ? { prev: null, next: null } : { prev: linkTo(siblings[at - 1]), next: linkTo(siblings[at + 1]) });
                document.title = t("page.story.area.documentTitle", { name });
                setDetailName(name);

                const group = Math.floor(action.id / 100);
                const raw = await fetchStoryAssetFromMirror("talk", assetSource, {
                    scenarioId: action.scenarioId,
                    group,
                });
                if (cancelled) return;
                const processed = await processScenarioForDisplay(raw, "talk", assetSource, serverSource);
                if (!cancelled) setScenarioData(processed);
            } catch (err) {
                if (cancelled) return;
                if (err instanceof StoryAssetMissingError) setMissingPaths(err.missingPaths);
                else setError(err instanceof Error ? err.message : t("common.state.loadingFailed"));
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }
        load();
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scenarioId, lang, serverSource, t]);

    // The translation file is grouped by the JP actionSet id.
    const translationGroup = actionSet?.serverSource === "jp" ? areaTalkTranslationGroup(actionSet.id) : null;
    const translationEnabled = translationGroup !== null && sideStoryTranslationEnabled(serverSource, locale, useLLMTranslation);
    useEffect(() => {
        if (translationGroup === null || !translationEnabled) return;
        let cancelled = false;
        loadStoryTranslation("area", translationGroup, locale).then((translation) => {
            if (!cancelled) setTranslationState({ group: translationGroup, locale, translation });
        });
        return () => { cancelled = true; };
    }, [translationGroup, locale, translationEnabled]);

    const activeTranslation = translationState?.group === translationGroup && translationState.locale === locale
        ? translationState
        : null;
    // The original script shows as soon as it loads; a translation merges in when its file arrives.
    const translation = translationEnabled ? activeTranslation?.translation ?? null : null;
    const translationSource = storyEpisodeTranslationSource(translation, scenarioId);
    const displayedScenario = useMemo(() => (
        scenarioData && translationSource
            ? { ...scenarioData, actions: mergeTranslations(scenarioData.actions, translation, scenarioId, locale) }
            : scenarioData
    ), [scenarioData, translation, translationSource, scenarioId, locale]);

    return (
        <MainLayout>
            <PageContainer>
                <StoryBackButton href={`/story/area/${encodeURIComponent(areaIdParam)}`}>{t("page.story.area.backToDialogueList")}</StoryBackButton>

                <StoryReaderHeader
                    title={areaName || t("page.story.area.dialogueFallback", { id: scenarioId })}
                    badges={
                        <>
                            <span className="type-label-m text-on-surface-variant">
                                ID: {actionSet?.id}:{scenarioId}
                            </span>
                            {translationSource && <StoryTranslationSourceBadge source={translationSource} />}
                            <ServerSourceBadge serverSource={serverSource} />
                        </>
                    }
                />

                <StoryReader
                    scenarioData={displayedScenario}
                    isLoading={isLoading}
                    error={error}
                    missingPaths={missingPaths ?? undefined}
                    endLabel={t("page.story.area.endLabel")}
                    translationSource={translationSource}
                    storyType="area"
                    // the story library names an area talk by its area and action set, of the server they were read from
                    live2dSelector={actionSet && actionSet.serverSource === serverSource ? `area:${actionSet.areaId}/${actionSet.id}` : undefined}
                    nextHref={neighbours.next?.href}
                    nextLabel={t("page.story.area.nextTalk")}
                />

                {!isLoading && (neighbours.prev || neighbours.next) && (
                    <StoryEpisodeNav
                        prev={neighbours.prev}
                        next={neighbours.next}
                        prevLabel={t("page.story.area.previousTalk")}
                        nextLabel={t("page.story.area.nextTalk")}
                    />
                )}

                {scenarioId && (
                    <EntityCommunitySection
                        targetType="story"
                        targetId={sanitizeCommunityTargetId(`area_${scenarioId}`)}
                        showRelatedPosts={false}
                    />
                )}
            </PageContainer>
        </MainLayout>
    );
}
