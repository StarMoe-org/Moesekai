"use client";
import React from "react";
import Link from "@/components/LocalizedLink";
import { useI18n } from "@/contexts/I18nContext";
import ExternalLink from "@/components/ExternalLink";
import { NAV_ITEM_LABEL_KEYS } from "@/lib/navigation";
import { BrandLogo, FantasyBubbleLogo } from "@/components/brand/BrandLogo";
import { MOESEKAI_BILIBILI_SPACE_URL, MOESEKAI_DOUYIN_URL, MOESEKAI_QQ_GROUP_ID, MOESEKAI_QQ_GROUP_URL, MOESEKAI_XIAOHONGSHU_URL, STARMOE_DISCORD_URL } from "@/lib/team-links";
import { Icon } from "@/components/md3";
import { mdBugReport, mdEdit, mdMail } from "@/components/md3/icons";

const LINK_CLS = "inline-flex min-h-8 items-center gap-2 rounded-full type-body-m text-on-surface-variant transition-colors hover:text-primary focus-ring";
const HEADING_CLS = "type-title-s text-on-surface";
const BADGE_CLS = "state-layer focus-ring inline-flex h-8 items-center justify-center gap-2 rounded-md3-sm border border-outline-variant px-3 type-label-l";

const EXPLORE_LINKS = [
    "/",
    "/cards",
    "/music",
    "/character",
    "/events",
];

interface MainFooterProps {
    onOpenReleaseNotes?: () => void;
}

export default function MainFooter({ onOpenReleaseNotes }: MainFooterProps) {
    const { t } = useI18n();
    return (
        <footer className="relative z-[5] mt-auto w-full px-3 pb-4 sm:px-4 sm:pb-6">
            <div className="rounded-md3-xl bg-surface-card border border-outline-variant/70 px-6 py-10 text-on-surface sm:px-8">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-12">
                    {/* Column 1: Brand & Description */}
                    <div className="lg:col-span-4 space-y-3">
                        <Link href="/" className="focus-ring inline-block rounded-md3-sm" title="MoeSekai">
                            <BrandLogo variant="full" className="h-11 sm:h-12" />
                        </Link>
                        <p className="type-label-s uppercase tracking-widest text-on-surface-variant">
                            PROJECT SEKAI VIEWER
                        </p>
                        <p className="max-w-sm type-body-m text-on-surface-variant">
                            {t("layout.footer.brandDescription")}
                        </p>

                        {/* Social & Community Badges */}
                        <div className="pt-1 inline-grid grid-cols-2 gap-2">
                            <ExternalLink
                                href={MOESEKAI_BILIBILI_SPACE_URL}
                                className={`${BADGE_CLS} text-[#fb7299]`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path
                                        fillRule="evenodd"
                                        clipRule="evenodd"
                                        d="M4.977 3.561a1.31 1.31 0 111.818-1.884l2.828 2.728c.08.078.149.163.205.254h4.277a1.32 1.32 0 01.205-.254l2.828-2.728a1.31 1.31 0 011.818 1.884L17.82 4.66h.848A5.333 5.333 0 0124 9.992v7.34a5.333 5.333 0 01-5.333 5.334H5.333A5.333 5.333 0 010 17.333V9.992a5.333 5.333 0 015.333-5.333h.781L4.977 3.56zm.356 3.67a2.667 2.667 0 00-2.666 2.667v7.529a2.667 2.667 0 002.666 2.666h13.334a2.667 2.667 0 002.666-2.666v-7.53a2.667 2.667 0 00-2.666-2.666H5.333zm1.334 5.192a1.333 1.333 0 112.666 0v1.192a1.333 1.333 0 11-2.666 0v-1.192zM16 11.09c-.736 0-1.333.597-1.333 1.333v1.192a1.333 1.333 0 102.666 0v-1.192c0-.736-.597-1.333-1.333-1.333z"
                                    />
                                </svg>
                                <span>{t("layout.footer.bilibiliAccount")}</span>
                            </ExternalLink>
                            <ExternalLink
                                href="https://github.com/StarMoe-org/Moesekai"
                                className={`${BADGE_CLS} text-on-surface-variant`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
                                </svg>
                                <span>GitHub</span>
                            </ExternalLink>
                            <ExternalLink
                                href={MOESEKAI_QQ_GROUP_URL}
                                className={`${BADGE_CLS} text-[#0099FF]`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673" />
                                </svg>
                                <span>{t("layout.footer.qqCommunity")}</span>
                            </ExternalLink>
                            <ExternalLink
                                href={STARMOE_DISCORD_URL}
                                className={`${BADGE_CLS} text-[#5865F2]`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
                                </svg>
                                <span>Discord</span>
                            </ExternalLink>
                            <ExternalLink
                                href={MOESEKAI_XIAOHONGSHU_URL}
                                className={`${BADGE_CLS} text-[#ff2442]`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path d="M22.405 9.879c.002.016.01.02.07.019h.725a.797.797 0 0 0 .78-.972.794.794 0 0 0-.884-.618.795.795 0 0 0-.692.794c0 .101-.002.666.001.777zm-11.509 4.808c-.203.001-1.353.004-1.685.003a2.528 2.528 0 0 1-.766-.126.025.025 0 0 0-.03.014L7.7 16.127a.025.025 0 0 0 .01.032c.111.06.336.124.495.124.66.01 1.32.002 1.981 0 .01 0 .02-.006.023-.015l.712-1.545a.025.025 0 0 0-.024-.036zM.477 9.91c-.071 0-.076.002-.076.01a.834.834 0 0 0-.01.08c-.027.397-.038.495-.234 3.06-.012.24-.034.389-.135.607-.026.057-.033.042.003.112.046.092.681 1.523.787 1.74.008.015.011.02.017.02.008 0 .033-.026.047-.044.147-.187.268-.391.371-.606.306-.635.44-1.325.486-1.706.014-.11.021-.22.03-.33l.204-2.616.022-.293c.003-.029 0-.033-.03-.034zm7.203 3.757a1.427 1.427 0 0 1-.135-.607c-.004-.084-.031-.39-.235-3.06a.443.443 0 0 0-.01-.082c-.004-.011-.052-.008-.076-.008h-1.48c-.03.001-.034.005-.03.034l.021.293c.076.982.153 1.964.233 2.946.05.4.186 1.085.487 1.706.103.215.223.419.37.606.015.018.037.051.048.049.02-.003.742-1.642.804-1.765.036-.07.03-.055.003-.112zm3.861-.913h-.872a.126.126 0 0 1-.116-.178l1.178-2.625a.025.025 0 0 0-.023-.035l-1.318-.003a.148.148 0 0 1-.135-.21l.876-1.954a.025.025 0 0 0-.023-.035h-1.56c-.01 0-.02.006-.024.015l-.926 2.068c-.085.169-.314.634-.399.938a.534.534 0 0 0-.02.191.46.46 0 0 0 .23.378.981.981 0 0 0 .46.119h.59c.041 0-.688 1.482-.834 1.972a.53.53 0 0 0-.023.172.465.465 0 0 0 .23.398c.15.092.342.12.475.12l1.66-.001c.01 0 .02-.006.023-.015l.575-1.28a.025.025 0 0 0-.024-.035zm-6.93-4.937H3.1a.032.032 0 0 0-.034.033c0 1.048-.01 2.795-.01 6.829 0 .288-.269.262-.28.262h-.74c-.04.001-.044.004-.04.047.001.037.465 1.064.555 1.263.01.02.03.033.051.033.157.003.767.009.938-.014.153-.02.3-.06.438-.132.3-.156.49-.419.595-.765.052-.172.075-.353.075-.533.002-2.33 0-4.66-.007-6.991a.032.032 0 0 0-.032-.032zm11.784 6.896c0-.014-.01-.021-.024-.022h-1.465c-.048-.001-.049-.002-.05-.049v-4.66c0-.072-.005-.07.07-.07h.863c.08 0 .075.004.075-.074V8.393c0-.082.006-.076-.08-.076h-3.5c-.064 0-.075-.006-.075.073v1.445c0 .083-.006.077.08.077h.854c.075 0 .07-.004.07.07v4.624c0 .095.008.084-.085.084-.37 0-1.11-.002-1.304 0-.048.001-.06.03-.06.03l-.697 1.519s-.014.025-.008.036c.006.01.013.008.058.008 1.748.003 3.495.002 5.243.002.03-.001.034-.006.035-.033v-1.539zm4.177-3.43c0 .013-.007.023-.02.024-.346.006-.692.004-1.037.004-.014-.002-.022-.01-.022-.024-.005-.434-.007-.869-.01-1.303 0-.072-.006-.071.07-.07l.733-.003c.041 0 .081.002.12.015.093.025.16.107.165.204.006.431.002 1.153.001 1.153zm2.67.244a1.953 1.953 0 0 0-.883-.222h-.18c-.04-.001-.04-.003-.042-.04V10.21c0-.132-.007-.263-.025-.394a1.823 1.823 0 0 0-.153-.53 1.533 1.533 0 0 0-.677-.71 2.167 2.167 0 0 0-1-.258c-.153-.003-.567 0-.72 0-.07 0-.068.004-.068-.065V7.76c0-.031-.01-.041-.046-.039H17.93s-.016 0-.023.007c-.006.006-.008.012-.008.023v.546c-.008.036-.057.015-.082.022h-.95c-.022.002-.028.008-.03.032v1.481c0 .09-.004.082.082.082h.913c.082 0 .072.128.072.128V11.19s.003.117-.06.117h-1.482c-.068 0-.06.082-.06.082v1.445s-.01.068.064.068h1.457c.082 0 .076-.006.076.079v3.225c0 .088-.007.081.082.081h1.43c.09 0 .082.007.082-.08v-3.27c0-.029.006-.035.033-.035l2.323-.003c.098 0 .191.02.28.061a.46.46 0 0 1 .274.407c.008.395.003.79.003 1.185 0 .259-.107.367-.33.367h-1.218c-.023.002-.029.008-.028.033.184.437.374.871.57 1.303a.045.045 0 0 0 .04.026c.17.005.34.002.51.003.15-.002.517.004.666-.01a2.03 2.03 0 0 0 .408-.075c.59-.18.975-.698.976-1.313v-1.981c0-.128-.01-.254-.034-.38 0 .078-.029-.641-.724-.998z" />
                                </svg>
                                <span>{t("layout.footer.xiaohongshuAccount")}</span>
                            </ExternalLink>
                            <ExternalLink
                                href={MOESEKAI_DOUYIN_URL}
                                className={`${BADGE_CLS} text-on-surface-variant`}
                            >
                                <svg className="h-[18px] w-[18px] fill-current" viewBox="0 0 24 24">
                                    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
                                </svg>
                                <span>{t("layout.footer.douyinAccount")}</span>
                            </ExternalLink>
                        </div>
                    </div>

                    {/* Column 2: Explore */}
                    <div className="lg:col-span-2 space-y-3">
                        <h3 className={HEADING_CLS}>
                            {t("layout.footer.explore")}
                        </h3>
                        <ul className="space-y-1">
                            {EXPLORE_LINKS.map(href => (
                                <li key={href}>
                                    <Link href={href} className={LINK_CLS}>
                                        {t(NAV_ITEM_LABEL_KEYS[href])}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>

                    {/* Column 3: Sister Sites & Community */}
                    <div className="lg:col-span-3 space-y-3">
                        <h3 className={HEADING_CLS}>
                            {t("layout.footer.sisterSites")}
                        </h3>
                        <ul className="space-y-1">
                            <li>
                                <ExternalLink href="https://bdon.moe" className={LINK_CLS}>
                                    bdon.moe <span className="type-body-s text-outline">(Moenotes)</span>
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href={MOESEKAI_BILIBILI_SPACE_URL} className={LINK_CLS}>
                                    {t("page.home.friends.bilibiliTitle")}
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href={MOESEKAI_XIAOHONGSHU_URL} className={LINK_CLS}>
                                    {t("layout.footer.xiaohongshuAccount")}
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href={MOESEKAI_DOUYIN_URL} className={LINK_CLS}>
                                    {t("layout.footer.douyinAccount")}
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href={MOESEKAI_QQ_GROUP_URL} className={LINK_CLS}>
                                    {t("layout.footer.qqCommunity")} <span className="type-body-s text-outline">({MOESEKAI_QQ_GROUP_ID})</span>
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href={STARMOE_DISCORD_URL} className={LINK_CLS}>
                                    {t("layout.footer.discordCommunity")} <span className="type-body-s text-outline">(StarMoe)</span>
                                </ExternalLink>
                            </li>
                        </ul>
                    </div>

                    {/* Column 4: Contact & Legal */}
                    <div className="lg:col-span-3 space-y-3">
                        <h3 className={HEADING_CLS}>
                            {t("layout.footer.contact")}
                        </h3>
                        <ul className="space-y-1">
                            <li>
                                <ExternalLink href="https://github.com/moe-sekai/Moesekai/issues/new?template=feature_request.md" className={LINK_CLS}>
                                    <Icon path={mdEdit} size={20} />
                                    {t("layout.footer.feedback")}
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href="https://github.com/moe-sekai/Moesekai/issues/new?template=bug_report.md" className={LINK_CLS}>
                                    <Icon path={mdBugReport} size={20} />
                                    {t("layout.footer.bugReport")}
                                </ExternalLink>
                            </li>
                            <li>
                                <ExternalLink href="mailto:mail@exmeaning.com" className={LINK_CLS}>
                                    <Icon path={mdMail} size={20} />
                                    mail@exmeaning.com
                                </ExternalLink>
                            </li>
                            <li className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 type-body-s text-on-surface-variant">
                                <Link href="/privacy" className="focus-ring rounded-full hover:text-primary">
                                    {t("layout.footer.privacyPolicy")}
                                </Link>
                                <span className="text-outline-variant">·</span>
                                <Link href="/terms" className="focus-ring rounded-full hover:text-primary">
                                    {t("layout.footer.termsOfService")}
                                </Link>
                                {onOpenReleaseNotes && (
                                    <>
                                        <span className="text-outline-variant">·</span>
                                        <button
                                            type="button"
                                            onClick={onOpenReleaseNotes}
                                            className="focus-ring cursor-pointer rounded-full hover:text-primary"
                                        >
                                            {t("common.releaseNotes.v2_2.reopenTrigger")}
                                        </button>
                                    </>
                                )}
                            </li>
                        </ul>
                    </div>
                </div>

                {/* Divider */}
                <div className="my-8 h-px w-full bg-outline-variant" />

                {/* Bottom Section: Copyright & Disclaimer */}
                <div className="flex flex-col items-start justify-between gap-4 type-body-s text-on-surface-variant md:flex-row md:items-center">
                    <div className="space-y-1">
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                            <span>© {new Date().getFullYear()} MoeSekai.</span>
                            <span>{t("layout.footer.developedBy")}</span>
                            <FantasyBubbleLogo className="h-3.5" />
                            <span>{t("layout.footer.by")}</span>
                            <ExternalLink href="https://star.moe" className="inline-flex items-center gap-1 type-label-m text-on-surface-variant transition-colors hover:text-primary">
                                <span
                                    className="h-3.5 w-12 bg-current"
                                    style={{
                                        maskImage: "url(/starmoe.svg)",
                                        maskSize: "contain",
                                        maskPosition: "center",
                                        maskRepeat: "no-repeat",
                                        WebkitMaskImage: "url(/starmoe.svg)",
                                        WebkitMaskSize: "contain",
                                        WebkitMaskPosition: "center",
                                        WebkitMaskRepeat: "no-repeat",
                                    }}
                                />
                                StarMoe
                            </ExternalLink>
                        </p>
                        <p className="type-label-s uppercase tracking-wider text-outline">
                            {t("layout.footer.nonProfit")}
                        </p>
                    </div>
                    <div className="max-w-md text-left md:text-right">
                        <p>
                            {t("layout.footer.copyrightNotice")}
                        </p>
                        <p>
                            {t("layout.footer.fanNotice")}
                        </p>
                    </div>
                </div>
            </div>
        </footer>
    );
}
