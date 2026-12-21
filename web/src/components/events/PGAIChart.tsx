"use client";
import React, { useMemo } from 'react';
import { useI18n } from '@/contexts/I18nContext';
import { KLinePoint } from '@/types/prediction';
import { SLIDER_ROOM, formatChartTime, timeZoom, tooltipBase, tooltipHtml, valueAxis } from './chartOptions';
import TimeChart from './TimeChart';
import { useMd3ChartColors } from './useMd3ChartColors';

interface PGAIChartProps {
    globalKline: KLinePoint[];
    height?: number;
}

interface TooltipParam {
    dataIndex: number;
}

export default function PGAIChart({ globalKline, height: _height = 300 }: PGAIChartProps) {
    const { t, formatNumber } = useI18n();
    const hasData = globalKline.length > 0;
    const c = useMd3ChartColors();
    const latestPoint = globalKline[globalKline.length - 1];
    const prevPoint = globalKline[globalKline.length - 2];

    const currentIndex = latestPoint?.c || 0;
    // Calculate change % based on previous close, or open if no previous data
    const prevClose = prevPoint?.c || latestPoint?.o || 1;
    const changePct = ((currentIndex - prevClose) / prevClose) * 100;

    const option = useMemo(() => {
        const times = globalKline.map(p => Date.parse(p.t));
        // Opens on the last 48 candles (hourly).
        const candlesToShow = 48;
        const startPct = globalKline.length > candlesToShow ? ((globalKline.length - candlesToShow) / globalKline.length) * 100 : 0;

        return {
            tooltip: {
                ...tooltipBase(c),
                formatter: (params: TooltipParam[]) => {
                    const index = params[0]?.dataIndex;
                    const item = index == null ? undefined : globalKline[index];
                    if (!item) return "";
                    return tooltipHtml(c, formatChartTime(times[index]), [
                        { name: t("page.prediction.pgai.tooltipOpen"), value: formatNumber(item.o) },
                        { name: t("page.prediction.pgai.tooltipClose"), value: formatNumber(item.c) },
                        { name: t("page.prediction.pgai.tooltipHigh"), value: formatNumber(item.h) },
                        { name: t("page.prediction.pgai.tooltipLow"), value: formatNumber(item.l) },
                    ]);
                },
            },
            grid: { left: 8, right: 8, top: 8, bottom: SLIDER_ROOM, containLabel: true },
            xAxis: {
                // One slot per candle; the time and the date sit under each other, so the labels need no turning.
                type: 'category',
                data: times.map(time => formatChartTime(time).split(" ").reverse().join("\n")),
                axisLine: { lineStyle: { color: c.outlineVariant } },
                axisTick: { show: false },
                axisLabel: { color: c.onSurfaceVariant, fontSize: 11, lineHeight: 14, hideOverlap: true },
            },
            yAxis: valueAxis(c, { scale: true, formatter: value => formatNumber(value) }),
            dataZoom: timeZoom(c, startPct),
            series: [
                {
                    type: 'candlestick',
                    // [open, close, lowest, highest]
                    data: globalKline.map(p => [p.o, p.c, p.l, p.h]),
                    // Red rises and green falls, as everywhere on the prediction pages.
                    itemStyle: {
                        color: '#ef4444',
                        color0: '#22c55e',
                        borderColor: '#ef4444',
                        borderColor0: '#22c55e',
                    },
                    barWidth: '60%',
                },
            ],
        };
    }, [c, formatNumber, globalKline, t]);

    return (
        <div className="bg-surface-card border border-outline-variant/70 text-on-surface rounded-md3-xl p-6 h-full flex flex-col">
            <div className="flex justify-between items-start gap-4 mb-6">
                <div>
                    <h3 className="type-title-l text-on-surface flex items-center gap-2">
                        {t("page.prediction.pgai.title")}
                        <span className="bg-tertiary-container text-on-tertiary-container type-label-s px-1.5 py-0.5 rounded-md3-xs uppercase">beta</span>
                    </h3>
                    <p className="type-body-s text-on-surface-variant mt-1">{t("page.prediction.pgai.subtitle")}</p>
                </div>
                {hasData ? (
                    <div className="text-right">
                        <div className={`type-display-s tabular-nums ${changePct >= 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                            {formatNumber(currentIndex)}
                        </div>
                        <div className={`type-label-l flex items-center justify-end gap-1 ${changePct >= 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                            <span>{changePct >= 0 ? '▲' : '▼'}</span>
                            {Math.abs(changePct).toFixed(2)}%
                        </div>
                    </div>
                ) : (
                    <div className="type-display-s text-on-surface-variant">—</div>
                )}
            </div>

            <div className="flex-1 min-h-0">
                {hasData ? (
                    <TimeChart option={option} label={t("page.prediction.pgai.title")} className="h-full min-h-[200px] w-full" />
                ) : (
                    <p className="flex h-full min-h-[200px] items-center justify-center type-body-m text-on-surface-variant">
                        {t("page.prediction.pgai.noKlineData")}
                    </p>
                )}
            </div>
        </div>
    );
}
