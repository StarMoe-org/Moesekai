"use client";
import { useMemo } from "react";
import { useI18n } from "@/contexts/I18nContext";
import { getCharacterName } from "@/lib/i18n/characters";
import { buildCharacterSearchNames, foldSearchText, scoreNames, unitOfQuery } from "@/lib/search-match";
import { CHARACTER_NAMES, CHAR_NAMES, getCardUnitField } from "@/types/types";

/** Whether a character goes by what the visitor typed, in Chinese, Japanese, kana, romaji or the UI language, or belongs to the unit they typed. */
export function useCharacterMatcher(): (characterId: number, query: string) => boolean {
    const { t } = useI18n();
    return useMemo(() => {
        const names = buildCharacterSearchNames((id) => [
            getCharacterName(t, id, "full"), getCharacterName(t, id, "short"), CHARACTER_NAMES[id], CHAR_NAMES[id],
        ].filter(Boolean));
        return (characterId, query) => {
            if (scoreNames(names.get(characterId), foldSearchText(query)) !== null) return true;
            const unit = unitOfQuery(query);
            return unit !== null && getCardUnitField({ characterId, supportUnit: "none" }) === unit;
        };
    }, [t]);
}
