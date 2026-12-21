"use client";
import React from 'react';
import { toTimePairs, type TimePair } from '@/lib/time-series';
import type { TimePoint } from '@/types/prediction';
import { ACTUAL_COLOR, PREDICTED_COLOR } from './chartOptions';

interface SparklineProps {
    history: TimePoint[];
    prediction?: TimePoint[];
    color?: string;
    predColor?: string;
    /** Sets the drawn size; the line fills it. */
    className?: string;
}

// The viewBox is stretched to the drawn size; the strokes keep their width (non-scaling-stroke).
const WIDTH = 100;
const HEIGHT = 30;

/** A trend in a table cell: the scores so far and the forecast after them, both on the event's own time scale. */
export default function Sparkline({
    history,
    prediction,
    color = ACTUAL_COLOR,
    predColor = PREDICTED_COLOR,
    className = 'h-[30px] w-[100px]',
}: SparklineProps) {
    const actual = toTimePairs(history);
    if (actual.length === 0) return null;

    const last = actual[actual.length - 1];
    const ahead = toTimePairs(prediction).filter(([t]) => t > last[0]);
    const forecast = ahead.length > 0 ? [last, ...ahead] : [];

    const start = actual[0][0];
    const span = (forecast[forecast.length - 1] ?? last)[0] - start || 1;
    const values = [...actual, ...forecast].map(([, y]) => y);
    const min = Math.min(...values);
    const range = Math.max(...values) - min || 1;

    const path = (points: readonly TimePair[]) => points
        .map(([t, y], i) => `${i === 0 ? 'M' : 'L'}${(((t - start) / span) * WIDTH).toFixed(1)},${(HEIGHT - ((y - min) / range) * HEIGHT).toFixed(1)}`)
        .join(' ');

    return (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden className={`overflow-visible ${className}`}>
            {forecast.length > 0 && (
                <path
                    d={path(forecast)}
                    fill="none"
                    stroke={predColor}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="3 2"
                    vectorEffect="non-scaling-stroke"
                />
            )}
            <path
                d={path(actual)}
                fill="none"
                stroke={color}
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}
