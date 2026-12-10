"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 400;

export interface ChartSeriesConfig {
  key: string;
  label: string;
  color: string;
  dashed?: boolean;
  stackId?: string;
  yAxis?: "left" | "right";
}

export type ChartDatum = Record<string, string | number | undefined>;

interface NiceScale {
  max: number;
  ticks: number[];
}

function computeNiceScale(maxValue: number, tickCount = 4, allowDecimals = true): NiceScale {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    const fallbackMax = allowDecimals ? 4 : 4;
    return { max: fallbackMax, ticks: [4, 3, 2, 1, 0] };
  }

  const rawStep = maxValue / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;

  let niceNormalized: number;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = allowDecimals || magnitude >= 10 ? 2.5 : 3;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;

  let step = niceNormalized * magnitude;
  if (!allowDecimals) {
    step = Math.max(1, Math.ceil(step));
  }

  const niceMax = Math.max(step, Math.ceil(maxValue / step) * step);
  const steps = Math.max(1, Math.round(niceMax / step));
  const ticks: number[] = [];
  for (let i = steps; i >= 0; i -= 1) {
    ticks.push(Number((i * step).toFixed(6)));
  }

  return { max: niceMax, ticks };
}

function selectTickIndices(count: number, maxTicks: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const target = Math.max(2, Math.min(maxTicks, count));
  if (count <= target) {
    return Array.from({ length: count }, (_, idx) => idx);
  }

  const indices = new Set<number>([0, count - 1]);
  const step = (count - 1) / (target - 1);
  for (let i = 1; i < target - 1; i += 1) {
    indices.add(Math.round(i * step));
  }
  return Array.from(indices).sort((a, b) => a - b);
}

function toNumeric(value: string | number | undefined): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function buildMonotonePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(2)} ${p.y.toFixed(2)} L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  }

  const n = points.length;
  const secants: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    secants[i] = dx === 0 ? 0 : (points[i + 1].y - points[i].y) / dx;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = secants[0];
  tangents[n - 1] = secants[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (secants[i - 1] * secants[i] <= 0) {
      tangents[i] = 0;
    } else {
      const avg = (secants[i - 1] + secants[i]) / 2;
      const limit = Math.min(Math.abs(secants[i - 1]), Math.abs(secants[i])) * 3;
      tangents[i] = Math.sign(avg) * Math.min(Math.abs(avg), limit);
    }
  }

  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = Math.max(0, Math.min(PLOT_HEIGHT, p0.y + tangents[i] * dx));
    const cp2x = p1.x - dx;
    const cp2y = Math.max(0, Math.min(PLOT_HEIGHT, p1.y - tangents[i + 1] * dx));
    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }

  return path;
}

function ChartTooltipCard({
  title,
  items,
  xPercent,
}: {
  title: string;
  items: Array<{ key: string; label: string; color: string; value: string }>;
  xPercent: number;
}) {
  const alignRight = xPercent > 62;
  const alignLeft = xPercent < 38;

  return (
    <output
      aria-live="polite"
      className={cn(
        "pointer-events-none absolute top-2 z-20 block min-w-36 max-w-60 rounded-lg border border-border bg-card px-3 py-2 text-body-xs text-foreground shadow-md",
      )}
      style={
        alignRight
          ? { right: `${Math.max(1, 100 - xPercent + 2)}%` }
          : alignLeft
            ? { left: `${Math.max(1, xPercent + 2)}%` }
            : { left: `${xPercent}%`, transform: "translateX(-50%)" }
      }
    >
      <p className="m-0 mb-1.5 font-semibold text-foreground">{title}</p>
      <ul className="m-0 list-none space-y-1 p-0">
        {items.map((item) => (
          <li key={item.key} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 font-medium tabular-nums text-foreground">{item.value}</span>
          </li>
        ))}
      </ul>
    </output>
  );
}

function ChartLegend({
  series,
  variant,
}: {
  series: ChartSeriesConfig[];
  variant: "line" | "bar";
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-body-xs text-foreground">
      {series.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5">
          {variant === "line" ? (
            <span
              className="inline-block w-3.5 border-t-2"
              style={{
                borderColor: item.color,
                borderTopStyle: item.dashed ? "dashed" : "solid",
              }}
              aria-hidden="true"
            />
          ) : (
            <span
              className="inline-block size-2.5 rounded-xs"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
          )}
          <span className="text-body-xs text-foreground">{item.label}</span>
        </span>
      ))}
    </div>
  );
}

export interface LightweightLineChartProps {
  data: ChartDatum[];
  xKey: string;
  series: ChartSeriesConfig[];
  ariaLabel: string;
  maxXTicks?: number;
  allowDecimals?: boolean;
  formatXTick?: (value: string) => string;
  formatYTick?: (value: number) => string;
  formatTooltipLabel?: (value: string) => string;
  formatTooltipValue?: (value: number, seriesKey: string) => string;
  className?: string;
}

export function LightweightLineChart({
  data,
  xKey,
  series,
  ariaLabel,
  maxXTicks = 7,
  allowDecimals = true,
  formatXTick,
  formatYTick,
  formatTooltipLabel,
  formatTooltipValue,
  className,
}: LightweightLineChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const chartId = useId();

  const scale = useMemo(() => {
    let maxVal = 0;
    for (const row of data) {
      for (const s of series) {
        const v = toNumeric(row[s.key]);
        if (v > maxVal) maxVal = v;
      }
    }
    return computeNiceScale(maxVal, 4, allowDecimals);
  }, [data, series, allowDecimals]);

  const xTickIndices = useMemo(
    () => selectTickIndices(data.length, maxXTicks),
    [data.length, maxXTicks],
  );

  const getXPercent = useCallback(
    (index: number) => {
      if (data.length <= 1) return 50;
      return (index / (data.length - 1)) * 100;
    },
    [data.length],
  );

  const paths = useMemo(() => {
    return series.map((s) => {
      const points = data.map((row, index) => {
        const x = data.length <= 1 ? PLOT_WIDTH / 2 : (index / (data.length - 1)) * PLOT_WIDTH;
        const val = Math.max(0, toNumeric(row[s.key]));
        const y = PLOT_HEIGHT - (val / scale.max) * PLOT_HEIGHT;
        return { x, y };
      });
      return {
        series: s,
        d: buildMonotonePath(points),
      };
    });
  }, [data, series, scale.max]);

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = Math.min(data.length - 1, index + 1);
      setActiveIndex(next);
      buttonRefs.current[next]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = Math.max(0, index - 1);
      setActiveIndex(prev);
      buttonRefs.current[prev]?.focus();
    } else if (event.key === "Escape") {
      setActiveIndex(null);
      event.currentTarget.blur();
    }
  };

  const formatY = formatYTick ?? ((v: number) => String(v));
  const formatX = formatXTick ?? ((v: string) => v);
  const formatTipTitle = formatTooltipLabel ?? formatX;
  const formatTipVal = formatTooltipValue ?? ((v: number) => v.toLocaleString());

  const activeRow = activeIndex !== null ? data[activeIndex] : null;
  const activeXPct = activeIndex !== null ? getXPercent(activeIndex) : 0;

  return (
    <figure
      id={chartId}
      aria-label={ariaLabel}
      className={cn("m-0 flex h-full w-full flex-col select-none", className)}
    >
      <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto] gap-x-2">
        <div
          className="flex min-w-9 flex-col justify-between py-0.5 text-right text-body-xs tabular-nums text-muted-foreground"
          aria-hidden="true"
        >
          {scale.ticks.map((tick) => (
            <span key={tick} className="leading-none">
              {formatY(tick)}
            </span>
          ))}
        </div>

        <div
          className="relative min-h-0 min-w-0"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <svg
            viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
            aria-hidden="true"
          >
            {scale.ticks.map((tick, idx) => {
              const y =
                scale.ticks.length <= 1
                  ? PLOT_HEIGHT
                  : (idx / (scale.ticks.length - 1)) * PLOT_HEIGHT;
              return (
                <line
                  key={tick}
                  x1={0}
                  x2={PLOT_WIDTH}
                  y1={y}
                  y2={y}
                  stroke="var(--color-border)"
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}

            {paths.map(({ series: s, d }) => (
              <path
                key={s.key}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={2.5}
                strokeDasharray={s.dashed ? "4 4" : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                className="recharts-line-curve"
              />
            ))}
          </svg>

          {activeIndex !== null && activeRow && (
            <>
              <div
                className="pointer-events-none absolute inset-y-0 border-l border-dashed border-border"
                style={{ left: `${activeXPct}%` }}
                aria-hidden="true"
              />
              {series.map((s) => {
                const val = toNumeric(activeRow[s.key]);
                const topPct = 100 - (val / scale.max) * 100;
                return (
                  <span
                    key={s.key}
                    className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
                    style={{
                      left: `${activeXPct}%`,
                      top: `${Math.max(0, Math.min(100, topPct))}%`,
                      backgroundColor: s.color,
                    }}
                    aria-hidden="true"
                  />
                );
              })}
              <ChartTooltipCard
                title={formatTipTitle(String(activeRow[xKey] ?? ""))}
                xPercent={activeXPct}
                items={series.map((s) => ({
                  key: s.key,
                  label: s.label,
                  color: s.color,
                  value: formatTipVal(toNumeric(activeRow[s.key]), s.key),
                }))}
              />
            </>
          )}

          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
          >
            {data.map((row, index) => {
              const rawLabel = String(row[xKey] ?? "");
              const pointSummary = series
                .map((s) => `${s.label}: ${formatTipVal(toNumeric(row[s.key]), s.key)}`)
                .join(", ");
              return (
                <button
                  key={`${rawLabel}-${index}`}
                  ref={(el) => {
                    buttonRefs.current[index] = el;
                  }}
                  type="button"
                  aria-label={`${formatTipTitle(rawLabel)}, ${pointSummary}`}
                  className="h-full w-full cursor-pointer border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  onMouseEnter={() => setActiveIndex(index)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex((curr) => (curr === index ? null : curr))}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                />
              );
            })}
          </div>
        </div>

        <div aria-hidden="true" />

        <div className="relative mt-1.5 h-4 text-body-xs text-muted-foreground" aria-hidden="true">
          {xTickIndices.map((idx) => {
            const xPct = getXPercent(idx);
            const raw = String(data[idx]?.[xKey] ?? "");
            const alignClass =
              idx === 0
                ? "translate-x-0"
                : idx === data.length - 1
                  ? "-translate-x-full"
                  : "-translate-x-1/2";
            return (
              <span
                key={`${raw}-${idx}`}
                className={cn("absolute top-0 whitespace-nowrap leading-none", alignClass)}
                style={{ left: `${xPct}%` }}
              >
                {formatX(raw)}
              </span>
            );
          })}
        </div>
      </div>

      <ChartLegend series={series} variant="line" />
    </figure>
  );
}

export interface LightweightStackedBarChartProps {
  data: ChartDatum[];
  xKey: string;
  series: ChartSeriesConfig[];
  ariaLabel: string;
  maxXTicks?: number;
  allowDecimals?: boolean;
  formatXTick?: (value: string) => string;
  formatYTick?: (value: number) => string;
  formatTooltipLabel?: (value: string) => string;
  formatTooltipValue?: (value: number, seriesKey: string) => string;
  className?: string;
}

export function LightweightStackedBarChart({
  data,
  xKey,
  series,
  ariaLabel,
  maxXTicks = 7,
  allowDecimals = false,
  formatXTick,
  formatYTick,
  formatTooltipLabel,
  formatTooltipValue,
  className,
}: LightweightStackedBarChartProps) {
  const stackedSeries = useMemo(
    () => series.map((s) => ({ ...s, stackId: s.stackId ?? "default", yAxis: "left" as const })),
    [series],
  );

  return (
    <LightweightGroupedBarChart
      data={data}
      xKey={xKey}
      series={stackedSeries}
      ariaLabel={ariaLabel}
      maxXTicks={maxXTicks}
      allowLeftDecimals={allowDecimals}
      formatXTick={formatXTick}
      formatLeftYTick={formatYTick}
      formatTooltipLabel={formatTooltipLabel}
      formatTooltipValue={formatTooltipValue}
      className={className}
    />
  );
}

export interface LightweightGroupedBarChartProps {
  data: ChartDatum[];
  xKey: string;
  series: ChartSeriesConfig[];
  ariaLabel: string;
  maxXTicks?: number;
  allowLeftDecimals?: boolean;
  allowRightDecimals?: boolean;
  formatXTick?: (value: string) => string;
  formatLeftYTick?: (value: number) => string;
  formatRightYTick?: (value: number) => string;
  formatTooltipLabel?: (value: string) => string;
  formatTooltipValue?: (value: number, seriesKey: string) => string;
  className?: string;
}

interface BarColumnGroup {
  id: string;
  yAxis: "left" | "right";
  items: ChartSeriesConfig[];
}

export function LightweightGroupedBarChart({
  data,
  xKey,
  series,
  ariaLabel,
  maxXTicks = 7,
  allowLeftDecimals = false,
  allowRightDecimals = false,
  formatXTick,
  formatLeftYTick,
  formatRightYTick,
  formatTooltipLabel,
  formatTooltipValue,
  className,
}: LightweightGroupedBarChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const chartId = useId();

  const groups = useMemo<BarColumnGroup[]>(() => {
    const result: BarColumnGroup[] = [];
    const stackIndex = new Map<string, number>();

    for (const s of series) {
      const axis = s.yAxis ?? "left";
      if (s.stackId) {
        const key = `${axis}:${s.stackId}`;
        const existing = stackIndex.get(key);
        if (existing !== undefined) {
          result[existing].items.push(s);
        } else {
          stackIndex.set(key, result.length);
          result.push({ id: key, yAxis: axis, items: [s] });
        }
      } else {
        result.push({ id: `${axis}:${s.key}`, yAxis: axis, items: [s] });
      }
    }
    return result;
  }, [series]);

  const hasRightAxis = useMemo(() => groups.some((g) => g.yAxis === "right"), [groups]);

  const { leftScale, rightScale } = useMemo(() => {
    let maxLeft = 0;
    let maxRight = 0;

    for (const row of data) {
      for (const group of groups) {
        let sum = 0;
        for (const item of group.items) {
          sum += Math.max(0, toNumeric(row[item.key]));
        }
        if (group.yAxis === "right") {
          if (sum > maxRight) maxRight = sum;
        } else if (sum > maxLeft) {
          maxLeft = sum;
        }
      }
    }

    return {
      leftScale: computeNiceScale(maxLeft, 4, allowLeftDecimals),
      rightScale: hasRightAxis ? computeNiceScale(maxRight, 4, allowRightDecimals) : null,
    };
  }, [data, groups, allowLeftDecimals, allowRightDecimals, hasRightAxis]);

  const xTickIndices = useMemo(
    () => selectTickIndices(data.length, maxXTicks),
    [data.length, maxXTicks],
  );

  const getSlotCenterPercent = useCallback(
    (index: number) => {
      if (data.length <= 0) return 50;
      return ((index + 0.5) / data.length) * 100;
    },
    [data.length],
  );

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      const next = Math.min(data.length - 1, index + 1);
      setActiveIndex(next);
      buttonRefs.current[next]?.focus();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      const prev = Math.max(0, index - 1);
      setActiveIndex(prev);
      buttonRefs.current[prev]?.focus();
    } else if (event.key === "Escape") {
      setActiveIndex(null);
      event.currentTarget.blur();
    }
  };

  const formatLeftY = formatLeftYTick ?? ((v: number) => String(v));
  const formatRightY = formatRightYTick ?? ((v: number) => String(v));
  const formatX = formatXTick ?? ((v: string) => v);
  const formatTipTitle = formatTooltipLabel ?? formatX;
  const formatTipVal = formatTooltipValue ?? ((v: number) => v.toLocaleString());

  const slotWidth = PLOT_WIDTH / Math.max(1, data.length);
  const slotInnerPadding = slotWidth * 0.16;
  const usableSlotWidth = Math.max(2, slotWidth - slotInnerPadding * 2);
  const groupGap = groups.length > 1 ? Math.min(8, usableSlotWidth * 0.12) : 0;
  const rawBarWidth = (usableSlotWidth - groupGap * Math.max(0, groups.length - 1)) / Math.max(1, groups.length);
  const maxBarWidth = Math.min(rawBarWidth, 44);
  const totalBarsWidth = maxBarWidth * groups.length + groupGap * Math.max(0, groups.length - 1);

  const activeRow = activeIndex !== null ? data[activeIndex] : null;
  const activeXPct = activeIndex !== null ? getSlotCenterPercent(activeIndex) : 0;

  return (
    <figure
      id={chartId}
      aria-label={ariaLabel}
      className={cn("m-0 flex h-full w-full flex-col select-none", className)}
    >
      <div
        className={cn(
          "grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-x-2",
          hasRightAxis
            ? "grid-cols-[auto_minmax(0,1fr)_auto]"
            : "grid-cols-[auto_minmax(0,1fr)]",
        )}
      >
        <div
          className="flex min-w-9 flex-col justify-between py-0.5 text-right text-body-xs tabular-nums text-muted-foreground"
          aria-hidden="true"
        >
          {leftScale.ticks.map((tick) => (
            <span key={tick} className="leading-none">
              {formatLeftY(tick)}
            </span>
          ))}
        </div>

        <div
          className="relative min-h-0 min-w-0"
          onMouseLeave={() => setActiveIndex(null)}
        >
          <svg
            viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
            aria-hidden="true"
          >
            {leftScale.ticks.map((tick, idx) => {
              const y =
                leftScale.ticks.length <= 1
                  ? PLOT_HEIGHT
                  : (idx / (leftScale.ticks.length - 1)) * PLOT_HEIGHT;
              return (
                <line
                  key={tick}
                  x1={0}
                  x2={PLOT_WIDTH}
                  y1={y}
                  y2={y}
                  stroke="var(--color-border)"
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}

            {data.map((row, rowIndex) => {
              const slotStartX = rowIndex * slotWidth + (slotWidth - totalBarsWidth) / 2;
              return (
                <g key={rowIndex}>
                  {groups.map((group, groupIndex) => {
                    const scaleMax =
                      group.yAxis === "right" && rightScale ? rightScale.max : leftScale.max;
                    const x = slotStartX + groupIndex * (maxBarWidth + groupGap);
                    let cumulative = 0;

                    return group.items.map((item) => {
                      const val = Math.max(0, toNumeric(row[item.key]));
                      if (val <= 0) return null;
                      const prevHeight = (cumulative / scaleMax) * PLOT_HEIGHT;
                      cumulative += val;
                      const nextHeight = (cumulative / scaleMax) * PLOT_HEIGHT;
                      const rectHeight = Math.max(1.5, nextHeight - prevHeight);
                      const y = PLOT_HEIGHT - nextHeight;

                      return (
                        <rect
                          key={`${rowIndex}-${group.id}-${item.key}`}
                          x={x}
                          y={y}
                          width={maxBarWidth}
                          height={rectHeight}
                          fill={item.color}
                          className="recharts-bar-rectangle"
                        />
                      );
                    });
                  })}
                </g>
              );
            })}
          </svg>

          {activeIndex !== null && activeRow && (
            <ChartTooltipCard
              title={formatTipTitle(String(activeRow[xKey] ?? ""))}
              xPercent={activeXPct}
              items={series.map((s) => ({
                key: s.key,
                label: s.label,
                color: s.color,
                value: formatTipVal(toNumeric(activeRow[s.key]), s.key),
              }))}
            />
          )}

          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
          >
            {data.map((row, index) => {
              const rawLabel = String(row[xKey] ?? "");
              const isActive = activeIndex === index;
              const pointSummary = series
                .map((s) => `${s.label}: ${formatTipVal(toNumeric(row[s.key]), s.key)}`)
                .join(", ");

              return (
                <button
                  key={`${rawLabel}-${index}`}
                  ref={(el) => {
                    buttonRefs.current[index] = el;
                  }}
                  type="button"
                  aria-label={`${formatTipTitle(rawLabel)}, ${pointSummary}`}
                  className={cn(
                    "h-full w-full cursor-pointer border-0 p-0 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    isActive ? "bg-muted/35" : "bg-transparent",
                  )}
                  onMouseEnter={() => setActiveIndex(index)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex((curr) => (curr === index ? null : curr))}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                />
              );
            })}
          </div>
        </div>

        {hasRightAxis && rightScale && (
          <div
            className="flex min-w-7 flex-col justify-between py-0.5 text-left text-body-xs tabular-nums text-muted-foreground"
            aria-hidden="true"
          >
            {rightScale.ticks.map((tick) => (
              <span key={tick} className="leading-none">
                {formatRightY(tick)}
              </span>
            ))}
          </div>
        )}

        <div aria-hidden="true" />

        <div className="relative mt-1.5 h-4 text-body-xs text-muted-foreground" aria-hidden="true">
          {xTickIndices.map((idx) => {
            const xPct = getSlotCenterPercent(idx);
            const raw = String(data[idx]?.[xKey] ?? "");
            const alignClass =
              idx === 0
                ? "translate-x-0"
                : idx === data.length - 1
                  ? "-translate-x-full"
                  : "-translate-x-1/2";
            return (
              <span
                key={`${raw}-${idx}`}
                className={cn("absolute top-0 whitespace-nowrap leading-none", alignClass)}
                style={{ left: idx === 0 ? "0%" : idx === data.length - 1 ? "100%" : `${xPct}%` }}
              >
                {formatX(raw)}
              </span>
            );
          })}
        </div>

        {hasRightAxis && <div aria-hidden="true" />}
      </div>

      <ChartLegend series={series} variant="bar" />
    </figure>
  );
}
