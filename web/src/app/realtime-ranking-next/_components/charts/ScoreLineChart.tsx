"use client";

import { useMemo } from "react";
import {
    SLIDER_ROOM,
    fadeFill,
    formatChartTime,
    timeAxis,
    timeZoom,
    tooltipBase,
    tooltipHtml,
    valueAxis,
    type TooltipRow,
} from "@/components/events/chartOptions";
import TimeChart from "@/components/events/TimeChart";
import { useMd3ChartColors } from "@/components/events/useMd3ChartColors";
import { useI18n } from "@/contexts/I18nContext";
import { valueAt, type TimePair } from "@/lib/time-series";
import { SeriesPoint } from "@/types/realtime-ranking-next";

export interface ScoreSeries {
    name: string;
    color: string;
    points: SeriesPoint[];
    /** Render as a dashed reference line (e.g. tier lines). */
    dashed?: boolean;
}

interface ScoreLineChartProps {
    series: ScoreSeries[];
    height?: number;
    className?: string;
}

export default function ScoreLineChart({ series, height = 280, className }: ScoreLineChartProps) {
    const { t, formatNumber } = useI18n();
    const c = useMd3ChartColors();

    const option = useMemo(() => {
        const lines = series.map((s) => ({ ...s, data: s.points.map((p): TimePair => [p.t, p.s]) }));
        const player = lines.find((line) => !line.dashed);

        return {
            tooltip: {
                ...tooltipBase(c),
                // Every line is polled at its own moments, so each value is read off its line at the crosshair's time.
                formatter: (params: { axisValue: number }[]) => {
                    const time = params[0]?.axisValue;
                    if (time == null) return "";
                    const playerScore = player ? valueAt(player.data, time) : null;
                    const rows = lines.flatMap((line): TooltipRow[] => {
                        const score = valueAt(line.data, time);
                        if (score == null) return [];
                        const gap = line.dashed && playerScore != null ? Math.round(score - playerScore) : null;
                        return [{
                            name: line.name,
                            value: formatNumber(Math.round(score)),
                            color: line.color,
                            dashed: line.dashed,
                            note: gap == null ? undefined : `${gap > 0 ? "+" : ""}${formatNumber(gap)}`,
                        }];
                    });
                    return tooltipHtml(c, formatChartTime(time), rows);
                },
            },
            legend: {
                data: lines.map((line) => line.name),
                top: 0,
                itemWidth: 18,
                textStyle: { color: c.onSurfaceVariant, fontSize: 12, width: 140, overflow: "truncate" },
            },
            // Room on the right for the tier names at the line ends.
            grid: { left: 8, right: lines.some((line) => line.dashed) ? 40 : 12, top: 40, bottom: SLIDER_ROOM, containLabel: true },
            xAxis: timeAxis(c),
            yAxis: valueAxis(c, { scale: true }),
            dataZoom: timeZoom(c),
            series: lines.map((line) => {
                const last = line.data[line.data.length - 1] as TimePair | undefined;
                return {
                    name: line.name,
                    type: "line",
                    showSymbol: false,
                    lineStyle: { width: line.dashed ? 1.5 : 2.5, type: line.dashed ? "dashed" : "solid", color: line.color },
                    itemStyle: { color: line.color },
                    areaStyle: line.dashed ? undefined : fadeFill(line.color, 0.2),
                    endLabel: { show: Boolean(line.dashed), formatter: line.name, color: c.onSurfaceVariant, fontSize: 11 },
                    labelLayout: { moveOverlap: "shiftY" },
                    // The player's latest score.
                    markPoint: !line.dashed && last ? {
                        silent: true,
                        animation: false,
                        symbol: "circle",
                        symbolSize: 8,
                        label: { show: false },
                        itemStyle: { color: line.color, borderColor: c.surfaceContainer, borderWidth: 2 },
                        data: [{ coord: last }],
                    } : undefined,
                    data: line.data,
                };
            }),
        };
    }, [series, c, formatNumber]);

    const hasData = series.some((s) => s.points.length > 0);
    if (!hasData) {
        return (
            <div className={`flex items-center justify-center rounded-md3-md border border-dashed border-outline-variant text-xs text-on-surface-variant ${className ?? ""}`} style={{ height }}>
                {t("page.realtimeRankingNext.detail.noSeriesData")}
            </div>
        );
    }

    return (
        <div className={className} style={{ height }}>
            <TimeChart option={option} label={t("page.realtimeRankingNext.detail.curveTitle")} />
        </div>
    );
}
