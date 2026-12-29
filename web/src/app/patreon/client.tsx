"use client";
import React from "react";
import ExternalLink from "@/components/ExternalLink";
import MainLayout from "@/components/MainLayout";
import SponsorWall from "@/components/patreon/SponsorWall";
import { Button, Icon, PageContainer, PageHeader, Surface } from "@/components/md3";
import { mdArrowBack, mdOpenInNew } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { MOESEKAI_AFDIAN_URL, MOESEKAI_KOFI_URL, MOESEKAI_QQ_GROUP_ID } from "@/lib/team-links";

const SECTION = "space-y-4 border-t border-outline-variant pt-4";
const HEADING = "type-headline-s text-on-surface";

const starMoe = (
    <ExternalLink href="https://star.moe" className="focus-ring rounded-md3-xs font-medium underline hover:text-primary">StarMoe</ExternalLink>
);

/** The developer's own letter, word for word: a personal text, so it is not in the message files. */
function LetterZh() {
    return (
        <>
            <section className="space-y-4">
                <p className="type-title-m">欢迎来到 moesekai 的官方赞助页面！</p>
                <p>我是 東雪 (Exmeaning)，{starMoe} 的主要开发者。我希望 moesekai 能够成为你探索《世界计划 (PJSK)》最快、最美、也是最棒的数字枢纽！</p>
            </section>

            <section className={SECTION}>
                <h2 className={HEADING}>关于 moesekai!</h2>
                <p>moesekai（原 Snowy SekaiViewer）最初只是一个出于对 PJSK 的热爱而诞生的个人项目，我致力于打造一个现代化、极速且高颜值的查分与数据浏览平台。</p>
                <p>很快，我们的访问请求量迎来了爆炸式增长，不到一周就达成了数百万次请求的成就。随着越来越多用户的加入，我意识到玩家们需要的是一个统一、高性能的聚合站点，而不是散落各处、加载缓慢的表格或过时的网页。</p>
                <p>因此，moesekai 在不断进化——凭借先进的架构和精心定制的 UI（你甚至可以在设置里切换推色的主题！），将最极致的体验直接带给你。</p>
            </section>

            <section className={SECTION}>
                <h2 className={HEADING}>为什么要成为赞助人？</h2>
                <p>成为赞助者是最直接支持 moesekai 的方式！</p>
                <p>我目前只是一名普通的在校大学生。看着网站如此迅速地成长，感觉就像梦想成真一样，但随之而来的日常运营开销我已经越来越难以独自承担。应我们超棒的社区群友们的要求，我创建了这个页面，让大家可以一起帮忙维持网站的丝滑运转。</p>
                <h3 className="pt-2 type-title-l text-on-surface">支持者的奖励：</h3>
                <ul className="list-inside list-disc space-y-2">
                    <li>在 moesekai 官网主页/赞助者列表的专属致谢</li>
                    <li>在开发者/交流群内的专属身份标识</li>
                    <li>未来还有更多！（随着我们的成长，我会想出更多有趣的方式来感谢大家！）</li>
                </ul>
            </section>

            <section className={SECTION}>
                <h2 className={HEADING}>钱将去哪里？</h2>
                <p>目前，pjsk.moe 的高级域名、服务器（是的，它曾经靠 2G 内存硬抗了巨大的流量！），全都是我自掏腰包支付的。你的赞助将直接用于维持这些核心基础设施。</p>
                <p>随着网站流量向着“破亿请求量”的目标迈进，开销也会成倍增加。你的支持能极大地缓解我的经济压力，让我能把精力专注于开发超酷的新功能，而不是天天盯着服务器账单发愁！</p>
                <p>最后，如果还有剩余的资金，我会用它们去吃一顿好吃的大餐（或者买个新的树莓派当玩具！）:D</p>
            </section>

            <section className={SECTION}>
                <h2 className={HEADING}>关于我的一些碎碎念</h2>
                <ul className="list-inside list-disc space-y-2">
                    <li>没错，我只是个在宿舍里写代码的大学生。(偶尔还要和打呼噜的室友斗智斗勇！)</li>
                    <li>我最推的角色是豆花</li>
                    <li>我最喜欢的团体是25h</li>
                    <li>重度高性能微服务与架构开发上瘾患者</li>
                </ul>
            </section>

            <section className={SECTION}>
                <h2 className={HEADING}>最后...</h2>
                <p>非常感谢你一直读到结尾，以及对 moesekai 的持续支持！</p>
                <p>没有你们每一个人，moesekai 绝不可能成为今天这样一个超凡的平台！</p>
            </section>
        </>
    );
}

function LetterEn() {
    return (
        <>
            <section lang="en" className="space-y-4">
                <p className="type-title-m">Welcome to the official support page of moesekai!</p>
                <p>I&apos;m Exmeaning, the lead developer of {starMoe}. I hope moesekai will be your fastest, most beautiful, and ultimate hub for everything Project SEKAI!</p>
            </section>

            <section lang="en" className={SECTION}>
                <h2 className={HEADING}>About moesekai!</h2>
                <p>moesekai (formerly Snowy SekaiViewer) started as a personal project born out of love for PJSK and a desire for a modern, blazing-fast, and aesthetically pleasing data viewer.</p>
                <p>Soon, our request volume exploded, reaching millions of requests in less than a week. As more users joined us, I realized players needed a unified, high-performance site rather than scattered, slow-loading spreadsheets or outdated web pages.</p>
                <p>Thus, moesekai is constantly evolving—with a advanced architecture and a carefully crafted custom UI (you can even choose your favorite unit&apos;s theme color!), bringing the ultimate experience directly to you.</p>
            </section>

            <section lang="en" className={SECTION}>
                <h2 className={HEADING}>Why Become a Patron?</h2>
                <p>Becoming a patron is the most direct way to support moesekai!</p>
                <p>I am currently just a college student. Seeing the site grow so rapidly is a dream come true, but the reality of operational costs is becoming too heavy to bear alone. I&apos;ve set up this page due to popular demand from our amazing community who wants to help keep the server running smoothly.</p>
                <h3 className="pt-2 type-title-l text-on-surface">Rewards for patrons:</h3>
                <ul className="list-inside list-disc space-y-2">
                    <li>Monthly shoutout on moesekai&apos;s homepage / sponsor list</li>
                    <li>Special role in our community group</li>
                    <li>And more to come! (As we grow, I&apos;ll think of more fun ways to thank you!)</li>
                </ul>
            </section>

            <section lang="en" className={SECTION}>
                <h2 className={HEADING}>Where will the Money Go?</h2>
                <p>Currently, the premium domain (pjsk.moe), the lightweight server (yes, it survived on 2G memory for a while!) are all paid out of my own pocket. Your pledge will go directly to these critical infrastructures.</p>
                <p>As our traffic grows towards the goal of 100M+ requests, the expenses will multiply. Your support relieves this financial pressure immensely, allowing me to focus on adding crazy new features instead of worrying about server bills!</p>
                <p>And lastly, if there are any leftovers, I&apos;ll treat myself to a nice meal (or maybe a new Raspberry Pi to play with!) :D</p>
            </section>

            <section lang="en" className={SECTION}>
                <h2 className={HEADING}>Some Random Facts about Me</h2>
                <ul className="list-inside list-disc space-y-2">
                    <li>Yes, I&apos;m just a college student coding in my dorm.</li>
                    <li>My favorite character are kohane and minori</li>
                    <li>My favorite unit is 25n</li>
                    <li>I&apos;m completely addicted to building fast microservices.</li>
                </ul>
            </section>

            <section lang="en" className={SECTION}>
                <h2 className={HEADING}>Lastly...</h2>
                <p>Thank you so much for reading all the way, and for your continuous support!</p>
                <p>moesekai would not be the amazing platform it is today without every single one of you!</p>
            </section>
        </>
    );
}

export default function SupportClient() {
    const { locale, t } = useI18n();
    return (
        <MainLayout>
            <PageContainer className="z-10 max-w-3xl flex-grow">
                <PageHeader title={t("page.patreon.heading")} />

                <Surface tone="card" className="space-y-8 p-6 type-body-l text-on-surface sm:p-8">
                    <section className="space-y-4 border-b border-outline-variant pb-8">
                        <h2 className={`mb-2 ${HEADING}`}>{t("page.patreon.donate.title")}</h2>

                        <p className="mb-6 rounded-md3-md bg-secondary-container p-4 text-on-secondary-container">
                            <strong className="font-medium">{t("page.patreon.donate.noteLabel")}</strong>
                            {t("page.patreon.donate.note")}
                        </p>

                        <p className="mb-6 text-center type-body-m text-on-surface-variant">{t("page.patreon.donate.upgraded")}</p>

                        <div className="grid gap-4 sm:grid-cols-2">
                            {/* Afdian （爱发电） */}
                            <div className="flex flex-col items-center gap-3 rounded-md3-lg border border-outline-variant bg-surface-container p-6 text-center">
                                <p className="type-title-l text-on-surface">爱发电 / Afdian</p>
                                <p className="type-body-m text-on-surface-variant">{t("page.patreon.donate.afdian")}</p>
                                <ExternalLink
                                    href={MOESEKAI_AFDIAN_URL}
                                    className="state-layer focus-ring inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 type-label-l text-on-primary transition-opacity hover:opacity-90"
                                >
                                    {t("page.patreon.donate.afdianAction")}
                                    <Icon path={mdOpenInNew} size={18} />
                                </ExternalLink>
                            </div>

                            {/* Ko-fi */}
                            <div className="flex flex-col items-center gap-3 rounded-md3-lg border border-outline-variant bg-surface-container p-6 text-center">
                                <p className="type-title-l text-on-surface">Ko-fi</p>
                                <p className="type-body-m text-on-surface-variant">{t("page.patreon.donate.kofi")}</p>
                                <ExternalLink
                                    href={MOESEKAI_KOFI_URL}
                                    className="rounded-md3-sm focus-ring"
                                >
                                    <img
                                        src="https://storage.ko-fi.com/cdn/brandasset/v2/support_me_on_kofi_dark.png"
                                        alt="Support me on Ko-fi"
                                        className="h-11 transition-opacity hover:opacity-80"
                                    />
                                </ExternalLink>
                            </div>
                        </div>

                        <div className="mt-10 border-t border-outline-variant pt-8">
                            <SponsorWall />
                        </div>

                        <div className="mt-10 border-t border-outline-variant pt-8">
                            <h3 className="mb-4 type-title-l text-on-surface">{t("page.patreon.donate.otherTitle")}</h3>
                            <p className="rounded-md3-md bg-secondary-container p-4 text-on-secondary-container">
                                <strong className="font-medium">{t("page.patreon.donate.serverLabel")}</strong>
                                {t("page.patreon.donate.server")}
                                <span className="mt-1 block type-body-m">{t("page.patreon.donate.serverNeeds")}</span>
                            </p>
                        </div>
                    </section>

                    {locale === "zh-CN" || locale === "zh-TW" ? <LetterZh /> : <LetterEn />}

                    <p className="rounded-md3-md bg-surface-container-high p-4">{t("page.patreon.donate.group", { id: MOESEKAI_QQ_GROUP_ID })}</p>
                </Surface>

                <div className="mt-8 flex justify-center">
                    <Button href="/" variant="text" icon={mdArrowBack}>
                        {t("common.errorBoundary.backHome")}
                    </Button>
                </div>
            </PageContainer>
        </MainLayout>
    );
}
