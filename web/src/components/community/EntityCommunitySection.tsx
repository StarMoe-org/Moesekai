"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/contexts/I18nContext";
import { signIn } from "@/lib/moesekai-account";
import {
    fetchCommunityPosts,
    getCommunityErrorMessage,
    likeTarget,
    unlikeTarget,
} from "@/lib/community-api";
import { useCommunitySession } from "@/lib/community-session";
import {
    Button,
    EmptyState,
    ErrorState,
    LoadingState,
    SectionCard,
    Tabs,
    cn,
} from "@/components/md3";
import { mdChatBubble, mdEdit, mdForum } from "@/components/md3/icons";
import EntityCommentSection from "./EntityCommentSection";
import PostCard from "./PostCard";
import type { EntityLinkType, PostItem } from "@/types/community";

export type DetailCommunityTargetType =
    | "card"
    | "music"
    | "event"
    | "gacha"
    | "costume"
    | "character"
    | "live"
    | "ranking"
    | "story";

const ENTITY_LINKABLE_TYPES = new Set<string>([
    "card",
    "music",
    "event",
    "gacha",
    "costume",
    "character",
    "live",
]);

function isEntityLinkable(type: DetailCommunityTargetType): type is EntityLinkType {
    return ENTITY_LINKABLE_TYPES.has(type);
}

export interface EntityCommunitySectionProps {
    targetType: DetailCommunityTargetType;
    targetId: string | number;
    /** Show Related Posts tab and deep-link composer button. Defaults to true for entity-linkable types. */
    showRelatedPosts?: boolean;
    className?: string;
}

export function EntityCommunitySection({
    targetType,
    targetId,
    showRelatedPosts,
    className,
}: EntityCommunitySectionProps) {
    const { t } = useI18n();
    const session = useCommunitySession({ eager: false });
    const containerRef = useRef<HTMLDivElement>(null);

    const normalizedTargetId = String(targetId);
    const targetKey = `${targetType}:${normalizedTargetId}`;
    const linkableEntityType = isEntityLinkable(targetType) ? targetType : null;
    const hasRelatedPosts = Boolean(linkableEntityType) && (showRelatedPosts ?? true);

    const [visible, setVisible] = useState(false);
    const [activeTab, setActiveTab] = useState<"comments" | "posts">("comments");
    const [commentCount, setCommentCount] = useState<number | null>(null);
    const [posts, setPosts] = useState<PostItem[]>([]);
    const [postsLoaded, setPostsLoaded] = useState(false);
    const [postsLoading, setPostsLoading] = useState(false);
    const [postsError, setPostsError] = useState<string | null>(null);
    const [prevTargetKey, setPrevTargetKey] = useState(targetKey);

    // Reset per-entity state cleanly on client-side route transitions between detail items.
    if (prevTargetKey !== targetKey) {
        setPrevTargetKey(targetKey);
        setActiveTab("comments");
        setCommentCount(null);
        setPosts([]);
        setPostsLoaded(false);
        setPostsLoading(false);
        setPostsError(null);
    }

    // Defer network work until the user approaches the bottom of the detail page,
    // unless a notification/comment hash asks to jump straight to comments.
    useEffect(() => {
        if (typeof window === "undefined") return;
        const checkHash = () => {
            const hash = window.location.hash;
            if (hash === "#community-comments" || /^#comment-\d+$/.test(hash)) {
                setActiveTab("comments");
                setVisible(true);
                if (hash === "#community-comments") {
                    requestAnimationFrame(() => {
                        containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    });
                }
            }
        };
        checkHash();
        window.addEventListener("hashchange", checkHash);
        return () => window.removeEventListener("hashchange", checkHash);
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el || visible) return;
        if (typeof IntersectionObserver === "undefined") {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "320px 0px" },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [visible]);

    const tRef = useRef(t);
    const postsRequestSeqRef = useRef(0);

    useEffect(() => {
        tRef.current = t;
    }, [t]);

    useEffect(() => {
        return () => {
            postsRequestSeqRef.current += 1;
        };
    }, [targetKey]);

    const loadRelatedPosts = useCallback(async () => {
        if (!linkableEntityType) return;
        const seq = ++postsRequestSeqRef.current;
        setPostsLoading(true);
        setPostsError(null);
        try {
            const res = await fetchCommunityPosts({
                entity_type: linkableEntityType,
                entity_id: normalizedTargetId,
                sort: "hot",
                limit: 10,
            });
            if (seq !== postsRequestSeqRef.current) return;
            setPosts(res.items);
            setPostsLoaded(true);
        } catch (err) {
            if (seq !== postsRequestSeqRef.current) return;
            setPostsError(getCommunityErrorMessage(err, tRef.current));
        } finally {
            if (seq === postsRequestSeqRef.current) {
                setPostsLoading(false);
            }
        }
    }, [linkableEntityType, normalizedTargetId]);

    useEffect(() => {
        if (
            hasRelatedPosts &&
            visible &&
            activeTab === "posts" &&
            !postsLoaded &&
            !postsLoading &&
            !postsError
        ) {
            void loadRelatedPosts();
        }
    }, [hasRelatedPosts, visible, activeTab, postsLoaded, postsLoading, postsError, loadRelatedPosts]);

    const handlePostLike = async (post: PostItem) => {
        if (!session.authenticated) {
            signIn();
            return;
        }
        try {
            const res = post.liked_by_me
                ? await unlikeTarget("post", post.id)
                : await likeTarget("post", post.id);
            setPosts((prev) =>
                prev.map((item) =>
                    item.id === post.id
                        ? { ...item, liked_by_me: res.liked, like_count: res.like_count }
                        : item,
                ),
            );
        } catch {
            // Keep state unchanged
        }
    };

    const entityLabel = linkableEntityType
        ? t(`page.community.entities.${linkableEntityType}`)
        : "";
    const sectionTitle = hasRelatedPosts
        ? t("page.community.entityDiscussion.title", { entity: entityLabel })
        : targetType === "ranking"
          ? t("page.community.entityDiscussion.rankingTitle")
          : targetType === "story"
            ? t("page.community.entityDiscussion.storyTitle")
            : t("common.comments.heading");
    const composeHref = linkableEntityType
        ? `/community/new?entityType=${linkableEntityType}&entityId=${encodeURIComponent(normalizedTargetId)}`
        : "/community/new";
    const writeButtonLabel = t("page.community.relatedPosts.writeAboutEntity", {
        entity: entityLabel,
    });

    const tabItems = [
        {
            value: "comments" as const,
            label:
                commentCount !== null
                    ? `${t("common.comments.heading")} (${commentCount})`
                    : t("common.comments.heading"),
            icon: mdChatBubble,
        },
        {
            value: "posts" as const,
            label:
                postsLoaded && posts.length > 0
                    ? `${t("page.community.relatedPosts.tab")} (${posts.length})`
                    : t("page.community.relatedPosts.tab"),
            icon: mdForum,
        },
    ];

    return (
        <div id="community-comments" ref={containerRef} className={cn("mt-8 scroll-mt-20", className)}>
            <SectionCard
                title={sectionTitle}
                icon={hasRelatedPosts ? mdForum : mdChatBubble}
                actions={
                    hasRelatedPosts ? (
                        <Button
                            variant="tonal"
                            size="xs"
                            icon={mdEdit}
                            href={composeHref}
                        >
                            {writeButtonLabel}
                        </Button>
                    ) : undefined
                }
            >
                {hasRelatedPosts && (
                    <Tabs
                        items={tabItems}
                        value={activeTab}
                        onValueChange={setActiveTab}
                        variant="secondary"
                        className="mb-4"
                    />
                )}

                {!visible ? (
                    <LoadingState label={t("common.state.loading")} />
                ) : !hasRelatedPosts || activeTab === "comments" ? (
                    <EntityCommentSection
                        key={targetKey}
                        targetType={targetType}
                        targetId={normalizedTargetId}
                        hideHeading={hasRelatedPosts}
                        onCommentCountChange={setCommentCount}
                    />
                ) : postsLoading ? (
                    <LoadingState label={t("common.state.loading")} />
                ) : postsError ? (
                    <ErrorState
                        title={t("common.state.loadingFailed")}
                        message={postsError}
                        onRetry={() => void loadRelatedPosts()}
                    />
                ) : posts.length === 0 ? (
                    <EmptyState
                        title={t("page.community.relatedPosts.emptyEntityTitle", {
                            entity: entityLabel,
                        })}
                        description={t("page.community.relatedPosts.emptyEntityDesc", {
                            entity: entityLabel,
                        })}
                        action={
                            <Button
                                variant="filled"
                                size="s"
                                icon={mdEdit}
                                href={composeHref}
                            >
                                {writeButtonLabel}
                            </Button>
                        }
                    />
                ) : (
                    <div className="space-y-3">
                        {posts.map((post) => (
                            <PostCard key={post.id} post={post} onLikeToggle={handlePostLike} />
                        ))}
                    </div>
                )}
            </SectionCard>
        </div>
    );
}

export default EntityCommunitySection;
