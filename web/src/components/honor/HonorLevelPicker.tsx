"use client";

import React, { useId, useState } from "react";
import { Button, TextField } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";

export function useHonorLevelPreview<T extends { level: number }>(levels?: readonly T[], initialLevel?: number) {
    const [previewLevel, setPreviewLevel] = useState(initialLevel);
    const [levelInput, setLevelInput] = useState<string>();
    const levelIndex = Math.max(0, levels?.findIndex((entry) => entry.level === previewLevel) ?? 0);
    const level = levels?.[levelIndex];
    const previous = levels?.[levelIndex - 1];
    const next = levels?.[levelIndex + 1];

    function resetLevelInput() {
        setLevelInput(undefined);
    }

    function selectLevel(value: number) {
        setPreviewLevel(value);
        resetLevelInput();
    }

    function changeLevelInput(value: string) {
        setLevelInput(value);
        if (/^\d+$/.test(value) && levels?.some((entry) => entry.level === Number(value))) {
            setPreviewLevel(Number(value));
        }
    }

    function stepLevel(step: -1 | 1) {
        const target = step === -1 ? previous : next;
        if (target) selectLevel(target.level);
    }

    return {
        level,
        levelIndex,
        selectLevel,
        pickerProps: {
            value: level ? levelInput ?? String(level.level) : undefined,
            canDecrease: !!previous,
            canIncrease: !!next,
            changeLevelInput,
            resetLevelInput,
            stepLevel,
        },
    };
}

type HonorLevelPickerProps = ReturnType<typeof useHonorLevelPreview>["pickerProps"];

export default function HonorLevelPicker({
    value, canDecrease, canIncrease, changeLevelInput, resetLevelInput, stepLevel,
}: HonorLevelPickerProps) {
    const { t } = useI18n();
    const levelInputId = useId();
    if (value === undefined) return null;

    return (
        <div className="flex items-center justify-between gap-3">
            <label htmlFor={levelInputId} className="shrink-0 type-title-s text-on-surface">
                {t("page.honors.levelPreview.label")}
            </label>
            <div className="flex min-w-0 items-center gap-2">
                <Button
                    variant="outlined"
                    className="shrink-0"
                    aria-label={t("page.honors.levelPreview.decrease")}
                    disabled={!canDecrease}
                    onClick={() => stepLevel(-1)}
                >
                    −1
                </Button>
                <TextField
                    id={levelInputId}
                    className="min-w-0 max-w-28"
                    type="text"
                    inputMode="numeric"
                    prefixText="Lv."
                    value={value}
                    onValueChange={changeLevelInput}
                    onBlur={resetLevelInput}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            resetLevelInput();
                        } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                            event.preventDefault();
                            stepLevel(event.key === "ArrowUp" ? 1 : -1);
                        }
                    }}
                />
                <Button
                    variant="outlined"
                    className="shrink-0"
                    aria-label={t("page.honors.levelPreview.increase")}
                    disabled={!canIncrease}
                    onClick={() => stepLevel(1)}
                >
                    +1
                </Button>
            </div>
        </div>
    );
}
