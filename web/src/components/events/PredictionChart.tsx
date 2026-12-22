"use client";
import React, { useMemo } from 'react';
import { useI18n } from '@/contexts/I18nContext';
import { toTimePairs, valueAt, type TimePair } from '@/lib/time-series';
import { RankChart } from '@/types/prediction';
import {
    ACTUAL_COLOR,
    PREDICTED_COLOR,
    SLIDER_ROOM,
    fadeFill,
    formatChartTime,
    timeAxis,
    timeZoom,
    tooltipBase,
    tooltipHtml,
    valueAxis,
    type TooltipRow,
} from './chartOptions';
import TimeChart from './TimeChart';
import { useMd3ChartColors } from './useMd3ChartColors';

interface PredictionChartProps {
    data: RankChart;
    height?: number;
    className?: string;
    /** Show the prediction at every rank; by default only up to T10000 (the /prediction page's range). */
    showPredictionAtAllRanks?: boolean;
}

export default function PredictionChart({ data, height, className, showPredictionAtAllRanks = false }: PredictionChartProps) {
    const { t, formatNumber } = useI18n();
    const c = useMd3ChartColors();
    const showPrediction = showPredictionAtAllRanks || data.Rank <= 10000;
    const actualScoreLabel = t("page.prediction.chart.actualScore");
    const predictedScoreLabel = t("page.prediction.chart.predictedScore");
    const nowLabel = t("page.prediction.chart.now");
    const { HistoryPoints, PredictPoints, PredictedScoreP10: p10, PredictedScoreP90: p90 } = data;

    const option = useMemo(() => {
        const history = toTimePairs(HistoryPoints);
        const last = history[history.length - 1] as TimePair | undefined;
        // The forecast continues the actual line from its last sample.
        const forecast = showPrediction ? toTimePairs(PredictPoints).filter(([time]) => !last || time > last[0]) : [];
        const predicted = last && forecast.length > 0 ? [last, ...forecast] : forecast;
        const end = predicted[predicted.length - 1] as TimePair | undefined;

        return {
            tooltip: {
                ...tooltipBase(c),
                formatter: (params: { axisValue: number }[]) => {
                    const time = params[0]?.axisValue;
                    if (time == null) return "";
                    const rows: TooltipRow[] = [];
                    const actual = valueAt(history, time);
                    const expected = actual == null ? valueAt(predicted, time) : null;
                    if (actual != null) {
                        rows.push({ name: actualScoreLabel, value: formatNumber(Math.round(actual)), color: ACTUAL_COLOR });
                    } else if (expected != null) {
                        rows.push({ name: predictedScoreLabel, value: formatNumber(Math.round(expected)), color: PREDICTED_COLOR, dashed: true });
                    }
                    return tooltipHtml(c, formatChartTime(time), rows);
                },
            },
            legend: {
                data: showPrediction ? [actualScoreLabel, predictedScoreLabel] : [actualScoreLabel],
                top: 0,
                itemWidth: 18,
                textStyle: { color: c.onSurfaceVariant },
            },
            grid: { left: 8, right: 12, top: 48, bottom: SLIDER_ROOM, containLabel: true },
            xAxis: timeAxis(c),
            yAxis: valueAxis(c),
            dataZoom: timeZoom(c),
            series: [
                {
                    name: actualScoreLabel,
                    type: 'line',
                    data: history,
                    symbol: 'none',
                    lineStyle: { color: ACTUAL_COLOR, width: 2 },
                    itemStyle: { color: ACTUAL_COLOR },
                    areaStyle: fadeFill(ACTUAL_COLOR, 0.3),
                    // Where the actual scores stop and the forecast begins.
                    markLine: last && forecast.length > 0 ? {
                        silent: true,
                        symbol: 'none',
                        animation: false,
                        lineStyle: { color: c.outline, type: [3, 3], width: 1 },
                        label: { formatter: nowLabel, position: 'end', color: c.onSurfaceVariant, fontSize: 11 },
                        data: [{ xAxis: last[0] }],
                    } : undefined,
                },
                ...(showPrediction ? [{
                    name: predictedScoreLabel,
                    type: 'line',
                    data: predicted,
                    symbol: 'none',
                    lineStyle: { color: PREDICTED_COLOR, width: 2, type: 'dashed' },
                    itemStyle: { color: PREDICTED_COLOR },
                    areaStyle: fadeFill(PREDICTED_COLOR, 0.15),
                }] : []),
                // The 80% range is known for the final score only, so it is one upright bar at the end point. A line of
                // its own rather than a mark, so that the value axis reaches its upper end.
                ...(end && p10 != null && p90 != null && p90 > p10 ? [{
                    type: 'line',
                    data: [[end[0], p10], [end[0], p90]],
                    symbol: 'none',
                    silent: true,
                    lineStyle: { color: PREDICTED_COLOR, width: 6, opacity: 0.45, cap: 'round' },
                    itemStyle: { color: PREDICTED_COLOR },
                }] : []),
            ],
        };
    }, [HistoryPoints, PredictPoints, actualScoreLabel, c, formatNumber, nowLabel, p10, p90, predictedScoreLabel, showPrediction]);

    return (
        <div
            className={`w-full bg-surface-container-low text-on-surface rounded-md3-xl p-4 flex flex-col ${className || ''}`}
            style={height ? { height: `${height}px` } : undefined}
        >
            <div className="flex-none flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-4">
                <div className="flex items-center gap-3">
                    <span className="type-headline-s text-primary">T{data.Rank}</span>
                    <div className="type-body-m">
                        <div className="text-on-surface-variant">{t("page.prediction.table.currentScore")}</div>
                        <div className="type-title-s text-on-surface tabular-nums">{formatNumber(data.CurrentScore)}</div>
                    </div>
                </div>
                {showPrediction && (
                    <div className="text-right">
                        <div className="type-body-m text-on-surface-variant">{t("page.prediction.table.predictedScore")}</div>
                        <div className="type-title-m tabular-nums text-amber-500">
                            {data.PredictedScore > 0 ? formatNumber(data.PredictedScore) : '-'}
                        </div>
                    </div>
                )}
                {showPrediction && p10 != null && p90 != null && (
                    <div className="basis-full text-right type-label-s tabular-nums text-on-surface-variant">
                        80% CI: {formatNumber(p10)} ~ {formatNumber(p90)}
                    </div>
                )}
            </div>
            <div className="flex-1 min-h-0">
                <TimeChart option={option} label={t("page.prediction.chart.detailTitle", { rank: data.Rank })} />
            </div>
        </div>
    );
}
