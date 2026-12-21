"use client";
import { useI18n } from "@/contexts/I18nContext";
import { useFilterSummary } from "@/lib/filter-summary";
import { Button } from "@/components/md3";
import { mdRestartAlt } from "@/components/md3/icons";

/** For "no results" messages: the way out when it is the page's own filters that left nothing. */
export default function ResetFiltersButton() {
    const { t } = useI18n();
    const { active, onReset } = useFilterSummary();
    if (!active || !onReset) return null;
    return <Button variant="tonal" size="s" icon={mdRestartAlt} onClick={onReset} className="mt-1">{t("common.filter.reset")}</Button>;
}
