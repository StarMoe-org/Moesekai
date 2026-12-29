"use client";
import { useEffect, useMemo, useState } from "react";
import { StoryEpisodeNav } from "@/components/story/StoryReaderChrome";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { fetchSharedMasterData } from "@/lib/fetch";
import { getCharacterName } from "@/lib/i18n";
import type { TranslationData } from "@/lib/translations";

interface Entry {
    id: number;
    name: string;
    /** When the game shows it: before that it is a spoiler. */
    releasedAt: number;
}

interface Source {
    file: string;
    /** Where the site's translations of the names are. */
    translation: [keyof TranslationData, string];
    /** By date and not by number, where special ones are numbered in a range of their own. */
    byDate?: boolean;
    read: (row: Record<string, unknown>) => Entry;
}

const time = (...values: unknown[]) => values.find((value): value is number => typeof value === "number" && value > 0) ?? 0;

const SOURCES = {
    cards: { file: "cards.json", translation: ["cards", "prefix"], read: (row) => ({ id: Number(row.id), name: String(row.prefix), releasedAt: time(row.releaseAt, row.archivePublishedAt) }) },
    music: { file: "musics.json", translation: ["music", "title"], read: (row) => ({ id: Number(row.id), name: String(row.title), releasedAt: time(row.publishedAt) }) },
    events: { file: "events.json", translation: ["events", "name"], read: (row) => ({ id: Number(row.id), name: String(row.name), releasedAt: time(row.startAt) }) },
    gacha: { file: "gachas.json", translation: ["gacha", "name"], byDate: true, read: (row) => ({ id: Number(row.id), name: String(row.name), releasedAt: time(row.startAt) }) },
    live: { file: "virtualLives.json", translation: ["virtualLive", "name"], byDate: true, read: (row) => ({ id: Number(row.id), name: String(row.name), releasedAt: time(row.startAt) }) },
} satisfies Record<string, Source>;

type Kind = keyof typeof SOURCES | "character" | "story/event";

interface DetailPagerProps {
    kind: Kind;
    id: number;
    /** Only these have a page of their own. */
    among?: ReadonlySet<number>;
}

/** The entries before and after this one. The list is one the page has already loaded. */
export default function DetailPager({ kind, id, among }: DetailPagerProps) {
    const { t } = useI18n();
    const { t: translate } = useTranslation();
    const { isShowSpoiler } = useTheme();
    const [now] = useState(() => Date.now());
    const source: Source | null = kind === "character" ? null : SOURCES[kind === "story/event" ? "events" : kind];
    const [entries, setEntries] = useState<Entry[]>([]);

    useEffect(() => {
        if (!source) return;
        let cancelled = false;
        fetchSharedMasterData<Record<string, unknown>[]>(source.file).then(
            (rows) => { if (!cancelled) setEntries(rows.map(source.read)); },
            () => {}, // the page itself says so
        );
        return () => { cancelled = true; };
    }, [source]);

    const { prev, next } = useMemo(() => {
        const list = source ? entries : Array.from({ length: 26 }, (_, index) => ({ id: index + 1, name: getCharacterName(t, index + 1), releasedAt: 0 }));
        const compare = (a: Entry, b: Entry) => (source?.byDate ? a.releasedAt - b.releasedAt : 0) || a.id - b.id;
        // One that this server does not have still has its place among the numbers, but no date.
        const own = list.find((entry) => entry.id === id) ?? (source?.byDate ? null : { id, name: "", releasedAt: 0 });
        let before: Entry | null = null;
        let after: Entry | null = null;
        if (!own) return { prev: before, next: after };
        for (const entry of list) {
            if ((!isShowSpoiler && entry.releasedAt > now) || (among && !among.has(entry.id))) continue;
            const side = compare(entry, own);
            if (side < 0 && (!before || compare(entry, before) > 0)) before = entry;
            if (side > 0 && (!after || compare(entry, after) < 0)) after = entry;
        }
        return { prev: before, next: after };
    }, [among, entries, id, isShowSpoiler, now, source, t]);

    if (!prev && !next) return null;
    const link = (entry: Entry | null) => entry && {
        href: `/${kind}/${entry.id}`,
        title: (source && translate(source.translation[0], source.translation[1], entry.name)) || entry.name,
    };
    return <StoryEpisodeNav prev={link(prev)} next={link(next)} prevLabel={t("common.action.previousItem")} nextLabel={t("common.action.nextItem")} />;
}
