// Shared look of the site's time charts (trend, PGAI, player curve). Their arithmetic is in lib/time-series.ts.
import type { Md3ChartColors } from "./useMd3ChartColors";

/** Data colours, the same as in the prediction table's sparklines. */
export const ACTUAL_COLOR = "#33CCBB";
export const PREDICTED_COLOR = "#f59e0b";

const SLIDER_HEIGHT = 20;
/** Room under the plot for the zoom slider; the axis labels sit above it (grid.containLabel). */
export const SLIDER_ROOM = SLIDER_HEIGHT + 14;

const two = (n: number) => String(n).padStart(2, "0");

/** "12/21 14:05", in the reader's time zone. */
export function formatChartTime(ms: number): string {
    const d = new Date(ms);
    return `${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Ticks name the day where it changes and the time everywhere else, so they stay short enough not to be turned. */
export function formatTickTime(ms: number): string {
    const d = new Date(ms);
    return d.getHours() === 0 && d.getMinutes() === 0
        ? `${two(d.getMonth() + 1)}/${two(d.getDate())}`
        : `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function formatAxisScore(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
    if (value >= 1_000) return `${(value / 1_000).toFixed(0)}K`;
    return String(value);
}

/** Player names end up in the tooltip's HTML. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export interface TooltipRow {
    name: string;
    value: string;
    color?: string;
    dashed?: boolean;
    /** Third column, e.g. the gap to the player. */
    note?: string;
}

/** One title and one row per series: line key, name, and the value right-aligned. Names are escaped. */
export function tooltipHtml(colors: Md3ChartColors, title: string, rows: readonly TooltipRow[]): string {
    const hasNotes = rows.some((row) => row.note);
    const cells = rows.map((row) => {
        const key = row.color
            ? `<span style="width:12px;border-top:2px ${row.dashed ? "dashed" : "solid"} ${row.color}"></span>`
            : "<span></span>";
        const note = hasNotes ? `<span style="text-align:right;color:${colors.onSurfaceVariant}">${escapeHtml(row.note ?? "")}</span>` : "";
        return `${key}<span style="max-width:9em;overflow:hidden;text-overflow:ellipsis;color:${colors.onSurfaceVariant}">${escapeHtml(row.name)}</span>`
            + `<span style="text-align:right;font-weight:600">${escapeHtml(row.value)}</span>${note}`;
    });
    return `<div style="font-variant-numeric:tabular-nums"><div style="font-weight:600;margin-bottom:4px">${escapeHtml(title)}</div>`
        + `<div style="display:grid;grid-template-columns:auto auto auto${hasNotes ? " auto" : ""};align-items:center;gap:2px 8px">${cells.join("")}</div></div>`;
}

export function tooltipBase(colors: Md3ChartColors) {
    return {
        trigger: "axis",
        // Stays inside the card: a phone's plot is narrower than the tooltip plus the finger.
        confine: true,
        backgroundColor: colors.surfaceContainerHigh,
        borderColor: colors.outlineVariant,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: colors.onSurface, fontSize: 12 },
        axisPointer: { type: "line", lineStyle: { color: colors.outline, type: [3, 3], width: 1 } },
    };
}

export function timeAxis(colors: Md3ChartColors) {
    return {
        type: "time",
        min: "dataMin",
        max: "dataMax",
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { color: colors.onSurfaceVariant, fontSize: 11, rotate: 0, hideOverlap: true, formatter: formatTickTime },
    };
}

export function valueAxis(colors: Md3ChartColors, { scale = false, formatter = formatAxisScore }: {
    /** Start the axis near the lowest value instead of at zero. */
    scale?: boolean;
    formatter?: (value: number) => string;
} = {}) {
    return {
        type: "value",
        scale,
        splitNumber: 4,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: colors.outlineVariant, type: "dashed" } },
        axisLabel: { color: colors.onSurfaceVariant, fontSize: 11, hideOverlap: true, formatter },
    };
}

/**
 * Zooming: the slider, Ctrl/Cmd + wheel, and a drag once zoomed in. The plain wheel and a vertical finger belong to
 * the page (TimeChart keeps them from the chart). Without `start` a redraw keeps the range the reader has chosen.
 */
export function timeZoom(colors: Md3ChartColors, start?: number) {
    const range = start == null ? {} : { start, end: 100 };
    return [
        // The page's touch handling decides what a finger does, so the chart must not cancel its moves.
        { type: "inside", preventDefaultMouseMove: false, ...range },
        {
            type: "slider",
            ...range,
            height: SLIDER_HEIGHT,
            bottom: 2,
            showDetail: false,
            showDataShadow: false,
            brushSelect: false,
            moveHandleSize: 0,
            borderColor: colors.outlineVariant,
            borderRadius: 6,
            backgroundColor: colors.surfaceContainer,
            fillerColor: `${ACTUAL_COLOR}26`,
            handleStyle: { color: ACTUAL_COLOR, borderColor: ACTUAL_COLOR },
            emphasis: { handleStyle: { color: ACTUAL_COLOR, borderColor: ACTUAL_COLOR } },
        },
    ];
}

export function fadeFill(color: string, opacity: number) {
    const alpha = Math.round(opacity * 255).toString(16).padStart(2, "0");
    return {
        color: {
            type: "linear",
            x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [
                { offset: 0, color: `${color}${alpha}` },
                { offset: 1, color: `${color}00` },
            ],
        },
    };
}
