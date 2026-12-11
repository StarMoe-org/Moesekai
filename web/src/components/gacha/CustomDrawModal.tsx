"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/common/Modal";
import CharacterFilter from "@/components/common/CharacterFilter";
import SekaiCardThumbnail from "@/components/cards/SekaiCardThumbnail";
import { Button, Icon, IconButton, TextField, cn } from "@/components/md3";
import {
    mdAdd,
    mdChevronLeft,
    mdChevronRight,
    mdClose,
    mdDelete,
    mdRemove,
    mdSearch,
    mdShuffle,
    mdViewInAr,
} from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getFilterChipStateClasses } from "@/components/common/BaseFilters";
import { getCharacterName } from "@/lib/i18n";
import { SEKAI_GACHA_MAX_CARDS, isSekaiGachaCard } from "@/lib/sekaiGacha/protocol";
import {
    getCardDefaultTrainedStatus,
    isTrainableCard,
    type CardRarityType,
    type ICardInfo,
} from "@/types/types";

interface CustomDrawModalProps {
    isOpen: boolean;
    onClose: () => void;
    cards: ICardInfo[];
    slots: Array<number | null>;
    onSave: (slots: Array<number | null>) => void;
    onSaveAndPlay: (slots: Array<number | null>) => void;
}

const RARITY_OPTIONS: Array<{ value: CardRarityType; label: string }> = [
    { value: "rarity_4", label: "4★" },
    { value: "rarity_birthday", label: "BD" },
    { value: "rarity_3", label: "3★" },
    { value: "rarity_2", label: "2★" },
];

const PAGE_SIZE = 48;

export default function CustomDrawModal({
    isOpen,
    onClose,
    cards,
    slots,
    onSave,
    onSaveAndPlay,
}: CustomDrawModalProps) {
    const { t } = useI18n();
    const { useTrainedThumbnail, isShowSpoiler } = useTheme();
    const [now] = useState(() => Date.now());
    const [draft, setDraft] = useState<Array<number | null>>(() => (slots.length ? [...slots] : Array(10).fill(null)));
    const [activeSlot, setActiveSlot] = useState(0);
    const [search, setSearch] = useState("");
    const [selectedChars, setSelectedChars] = useState<number[]>([]);
    const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
    const [selectedRarities, setSelectedRarities] = useState<CardRarityType[]>([]);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    // Sync draft whenever modal opens with updated external slots.
    const [prevOpen, setPrevOpen] = useState(isOpen);
    if (isOpen !== prevOpen) {
        setPrevOpen(isOpen);
        if (isOpen) {
            const next = slots.length ? [...slots] : Array<number | null>(10).fill(null);
            setDraft(next);
            const firstEmpty = next.findIndex(v => v === null);
            setActiveSlot(firstEmpty >= 0 ? firstEmpty : 0);
            setVisibleCount(PAGE_SIZE);
        }
    }

    const playableCards = useMemo(
        () => cards
            .filter(c => isSekaiGachaCard(c) && (isShowSpoiler || (c.releaseAt || c.archivePublishedAt || 0) <= now))
            .sort((a, b) => b.id - a.id),
        [cards, isShowSpoiler, now],
    );

    const cardMap = useMemo(() => new Map(playableCards.map(c => [c.id, c])), [playableCards]);

    const filteredCards = useMemo(() => {
        const q = search.trim().toLowerCase();
        return playableCards.filter(card => {
            if (selectedChars.length > 0 && !selectedChars.includes(card.characterId)) return false;
            if (selectedRarities.length > 0 && !selectedRarities.includes(card.cardRarityType)) return false;
            if (!q) return true;
            const charName = getCharacterName(t, card.characterId).toLowerCase();
            return (
                String(card.id).includes(q)
                || card.prefix.toLowerCase().includes(q)
                || charName.includes(q)
            );
        });
    }, [playableCards, selectedChars, selectedRarities, search, t]);

    const filledCount = draft.filter(id => id !== null && cardMap.has(id)).length;

    const resizeSlots = (targetLen: number) => {
        const clamped = Math.max(1, Math.min(SEKAI_GACHA_MAX_CARDS, targetLen));
        setDraft(prev => {
            if (clamped === prev.length) return prev;
            if (clamped < prev.length) return prev.slice(0, clamped);
            return [...prev, ...Array<number | null>(clamped - prev.length).fill(null)];
        });
        setActiveSlot(prev => Math.min(prev, clamped - 1));
    };

    const assignCard = (cardId: number) => {
        setDraft(prev => {
            const next = [...prev];
            const idx = Math.min(activeSlot, next.length - 1);
            next[idx] = cardId;
            // Auto-advance to the next empty slot, or next index.
            const nextEmpty = next.findIndex((v, i) => i > idx && v === null);
            const anyEmpty = nextEmpty >= 0 ? nextEmpty : next.findIndex(v => v === null);
            setActiveSlot(anyEmpty >= 0 ? anyEmpty : Math.min(idx + 1, next.length - 1));
            return next;
        });
    };

    const clearSlot = (idx: number) => {
        setDraft(prev => {
            const next = [...prev];
            next[idx] = null;
            return next;
        });
        setActiveSlot(idx);
    };

    const moveSlot = (idx: number, delta: -1 | 1) => {
        const target = idx + delta;
        if (target < 0 || target >= draft.length) return;
        setDraft(prev => {
            const next = [...prev];
            const tmp = next[idx];
            next[idx] = next[target];
            next[target] = tmp;
            return next;
        });
        setActiveSlot(target);
    };

    const fillEmptyRandomly = () => {
        const source = filteredCards.length > 0 ? filteredCards : playableCards;
        if (source.length === 0) return;
        setDraft(prev => prev.map(v => (v !== null ? v : source[Math.floor(Math.random() * source.length)].id)));
    };

    const clearAll = () => {
        setDraft(prev => Array<number | null>(prev.length).fill(null));
        setActiveSlot(0);
    };

    const toggleRarity = (rarity: CardRarityType) => {
        setSelectedRarities(prev => (prev.includes(rarity) ? prev.filter(r => r !== rarity) : [...prev, rarity]));
        setVisibleCount(PAGE_SIZE);
    };

    const showTrainedOf = (card: ICardInfo) =>
        getCardDefaultTrainedStatus(card)
        || (useTrainedThumbnail && isTrainableCard(card) && card.cardRarityType !== "rarity_birthday");

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={t("page.gachaSimulator.customDraw.modalTitle")}
            size="xl"
            syncHistory={false}
            actions={
                <>
                    <Button variant="tonal" size="m" onClick={() => { onSave(draft); onClose(); }}>
                        {t("page.gachaSimulator.customDraw.saveOnly")}
                    </Button>
                    <Button
                        variant="filled"
                        size="m"
                        icon={mdViewInAr}
                        disabled={filledCount === 0}
                        onClick={() => { onSaveAndPlay(draft); onClose(); }}
                    >
                        {t("page.gachaSimulator.customDraw.saveAndPlay", { count: filledCount })}
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                {/* Slot count presets & utility actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                            variant={draft.length === 10 ? "filled" : "tonal"}
                            size="xs"
                            onClick={() => resizeSlots(10)}
                        >
                            {t("page.gachaSimulator.customDraw.preset10")}
                        </Button>
                        <Button
                            variant={draft.length === 1 ? "filled" : "tonal"}
                            size="xs"
                            onClick={() => resizeSlots(1)}
                        >
                            {t("page.gachaSimulator.customDraw.preset1")}
                        </Button>
                        <div className="flex items-center gap-0.5 rounded-full bg-surface-container-high px-1">
                            <IconButton
                                icon={mdRemove}
                                label={t("page.gachaSimulator.customDraw.removeSlot")}
                                disabled={draft.length <= 1}
                                onClick={() => resizeSlots(draft.length - 1)}
                            />
                            <span className="px-1.5 type-label-l tabular-nums text-on-surface">{draft.length}</span>
                            <IconButton
                                icon={mdAdd}
                                label={t("page.gachaSimulator.customDraw.addSlot")}
                                disabled={draft.length >= SEKAI_GACHA_MAX_CARDS}
                                onClick={() => resizeSlots(draft.length + 1)}
                            />
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <Button variant="tonal" size="xs" icon={mdShuffle} onClick={fillEmptyRandomly}>
                            {t("page.gachaSimulator.customDraw.fillRandom")}
                        </Button>
                        <Button variant="text" size="xs" icon={mdDelete} onClick={clearAll}>
                            {t("page.gachaSimulator.customDraw.clearAll")}
                        </Button>
                    </div>
                </div>

                {/* Per-slot ordered lineup */}
                <div className="grid grid-cols-5 gap-2 rounded-md3-lg bg-surface-container p-3 sm:grid-cols-10">
                    {draft.map((cardId, idx) => {
                        const card = cardId != null ? cardMap.get(cardId) : undefined;
                        const isActive = idx === activeSlot;
                        return (
                            <div key={idx} className="flex flex-col items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setActiveSlot(idx)}
                                    className={cn(
                                        "state-layer focus-ring relative aspect-square w-full overflow-hidden rounded-md3-sm bg-surface-container-lowest outline outline-2 -outline-offset-2 transition-colors",
                                        isActive ? "outline-primary" : "outline-outline-variant",
                                    )}
                                >
                                    {card ? (
                                        <SekaiCardThumbnail card={card} trained={showTrainedOf(card)} className="w-full" />
                                    ) : (
                                        <span className="grid h-full w-full place-items-center text-on-surface-variant">
                                            <Icon path={mdAdd} size={20} />
                                        </span>
                                    )}
                                    <span className="absolute left-0.5 top-0.5 rounded-md3-xs bg-surface-container-lowest/90 px-1 type-label-s tabular-nums text-on-surface">
                                        {idx + 1}
                                    </span>
                                </button>
                                <div className="flex items-center gap-0.5">
                                    <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => moveSlot(idx, -1)}
                                        aria-label={t("page.gachaSimulator.customDraw.moveLeft")}
                                        className="rounded-full p-0.5 text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-30"
                                    >
                                        <Icon path={mdChevronLeft} size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!card}
                                        onClick={() => clearSlot(idx)}
                                        aria-label={t("common.md3.clear")}
                                        className="rounded-full p-0.5 text-error hover:bg-error-container disabled:opacity-30"
                                    >
                                        <Icon path={mdClose} size={14} />
                                    </button>
                                    <button
                                        type="button"
                                        disabled={idx === draft.length - 1}
                                        onClick={() => moveSlot(idx, 1)}
                                        aria-label={t("page.gachaSimulator.customDraw.moveRight")}
                                        className="rounded-full p-0.5 text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-30"
                                    >
                                        <Icon path={mdChevronRight} size={14} />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Filters */}
                <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <TextField
                            className="min-w-0 flex-1"
                            icon={mdSearch}
                            value={search}
                            onValueChange={v => { setSearch(v); setVisibleCount(PAGE_SIZE); }}
                            clearable
                            clearLabel={t("common.md3.clear")}
                            placeholder={t("page.gachaSimulator.customDraw.searchPlaceholder")}
                            aria-label={t("page.gachaSimulator.customDraw.searchPlaceholder")}
                        />
                        <div className="flex flex-wrap gap-1.5">
                            {RARITY_OPTIONS.map(opt => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => toggleRarity(opt.value)}
                                    className={getFilterChipStateClasses(selectedRarities.includes(opt.value))}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <CharacterFilter
                        selectedCharacters={selectedChars}
                        onCharacterChange={chars => { setSelectedChars(chars); setVisibleCount(PAGE_SIZE); }}
                        selectedUnitIds={selectedUnits}
                        onUnitIdsChange={setSelectedUnits}
                    />
                </div>

                {/* Candidate Card Grid */}
                <div className="max-h-[38dvh] overflow-y-auto pr-1">
                    <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10">
                        {filteredCards.slice(0, visibleCount).map(card => (
                            <button
                                key={card.id}
                                type="button"
                                onClick={() => assignCard(card.id)}
                                title={`${getCharacterName(t, card.characterId)} · ${card.prefix}`}
                                className="focus-ring overflow-hidden rounded-md3-sm bg-surface-container-lowest ring-1 ring-outline-variant transition-transform hover:-translate-y-0.5 hover:ring-2 hover:ring-primary"
                            >
                                <SekaiCardThumbnail card={card} trained={showTrainedOf(card)} className="w-full" />
                            </button>
                        ))}
                    </div>
                    {visibleCount < filteredCards.length && (
                        <div className="mt-3 flex justify-center">
                            <Button variant="tonal" size="s" onClick={() => setVisibleCount(n => n + PAGE_SIZE)}>
                                {t("common.action.loadMore")}
                            </Button>
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    );
}
