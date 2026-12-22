"use client";
import React from "react";
import { LinearProgress } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";

interface RoundScoreboardProps {
    /** Takes the focus as a game or a round begins. */
    headingRef: React.RefObject<HTMLHeadingElement | null>;
    round: number;
    rounds: number;
    seed: string;
    score: number;
    /** What a right answer would give now; null while no answer is awaited. */
    potentialScore: number | null;
    combo: number;
    /** Said in place of the combo, which a wrong answer has just ended. */
    notice: string;
    strikes: number;
    maxStrikes: number;
    timeLeft: number;
    timeLimit: number;
}

/** The state of a running guessing game. Three short rows on a phone, so that question and answers fit below. */
export default function RoundScoreboard({ headingRef, round, rounds, seed, score, potentialScore, combo, notice, strikes, maxStrikes, timeLeft, timeLimit }: RoundScoreboardProps) {
    const { t } = useI18n();
    return (
        <div className="mb-3 shrink-0 rounded-md3-lg bg-surface-container p-3 shadow-elev-1 sm:mb-6 sm:p-4">
            <div className="mb-1 flex items-start justify-between gap-3 sm:mb-4">
                <div className="min-w-0">
                    <h1 ref={headingRef} tabIndex={-1} className="type-title-m font-bold text-on-surface outline-none sm:type-title-l">
                        {t("page.guessWho.single.roundLabel", { round: `${round} / ${rounds}` })}
                    </h1>
                    <div className="truncate font-mono type-label-s text-on-surface-variant sm:mt-1 sm:type-label-m">Seed: {seed}</div>
                </div>
                <div className="flex shrink-0 flex-row-reverse items-baseline gap-2 text-right tabular-nums sm:block">
                    <div className="type-title-l type-emphasized text-on-surface sm:type-headline-s">
                        {score} <span className="type-body-m font-normal text-on-surface-variant">{t("page.guessWho.common.points")}</span>
                    </div>
                    {potentialScore !== null && <div className="type-body-m font-bold text-primary">+{potentialScore}</div>}
                </div>
            </div>

            <div className="mb-1 flex items-center justify-between gap-2 sm:mb-2 sm:px-1">
                <div className="flex h-6 min-w-0 items-center">
                    <div role="status" className="min-w-0">
                        {notice && <div className="truncate rounded-full bg-error px-2.5 py-0.5 type-label-m font-bold text-on-error">{notice}</div>}
                    </div>
                    {!notice && combo > 0 && (
                        <div className="flex items-center gap-1 rounded-full bg-tertiary-container px-2 py-0.5 type-label-m font-bold text-on-tertiary-container">
                            <span>{t("page.guessWho.single.comboLabel", { multiplier: (1 + combo * 0.5).toFixed(1) })}</span>
                            <span className="type-label-s opacity-80">{t("page.guessWho.single.streakLabel", { combo })}</span>
                        </div>
                    )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    {Array.from({ length: maxStrikes }, (_, index) => (
                        <div key={index} className={`h-3 w-3 rounded-full transition-colors ${index < maxStrikes - strikes ? "bg-error" : "bg-surface-container-highest"}`} />
                    ))}
                </div>
            </div>

            <div className="flex items-center gap-3 sm:block sm:space-y-2">
                <div className="w-12 shrink-0 text-center type-label-l text-on-surface tabular-nums sm:w-auto">{Math.max(0, timeLeft).toFixed(1)}s</div>
                <LinearProgress value={timeLeft / timeLimit} tickMs={100} aria-label={t("page.guessWho.common.timeLimit")} />
            </div>
        </div>
    );
}
