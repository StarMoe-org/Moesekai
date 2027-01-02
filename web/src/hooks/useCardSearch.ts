"use client";
import { useMemo } from "react";
import { useI18n } from "@/contexts/I18nContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { useCharacterMatcher } from "@/hooks/useCharacterMatcher";
import { matchesSearch, unitOfQuery } from "@/lib/search-match";
import { getCardUnitField, type ICardInfo } from "@/types/types";

type SearchableCard = Pick<ICardInfo, "id" | "characterId" | "prefix" | "supportUnit" | "cardSkillName" | "specialTrainingSkillName"> & { cardSupplyType?: string };

/**
 * Whether a card answers what the visitor typed: its title, either of its skill names, its translations, how it is
 * obtained, its character or its unit. Shared by every list and picker of cards.
 */
export function useCardSearch(): (card: SearchableCard, query: string) => boolean {
    const { t } = useI18n();
    const { translations } = useTranslation();
    const matchesCharacter = useCharacterMatcher();
    return useMemo(() => {
        const { prefix, skillName } = translations?.cards ?? {};
        return (card, query) => matchesSearch(query, [
            card.prefix, prefix?.[card.prefix],
            card.cardSkillName, skillName?.[card.cardSkillName],
            card.specialTrainingSkillName, card.specialTrainingSkillName && skillName?.[card.specialTrainingSkillName],
            card.cardSupplyType && card.cardSupplyType !== "normal" ? t(`common.cardSupplyTypes.${card.cardSupplyType}`) : null,
        ], {
            id: card.id,
            also: (word) => matchesCharacter(card.characterId, word) || (card.characterId > 20 && getCardUnitField(card) === unitOfQuery(word)),
        });
    }, [matchesCharacter, t, translations]);
}
