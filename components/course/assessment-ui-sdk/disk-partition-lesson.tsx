"use client";

import { useTranslations, useAppLocale } from "@/lib/i18n/client";

import { useId } from "react";
import { MathText } from "@/components/course/math-text";
import { Checkbox } from "@/components/ui/checkbox";
import {
  SegmentedControl, SegmentedControlIndicator, SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import {
  buildDiskPartition, DISK_SAMPLE_RULES,
  formatDiskNumberLatex, type DiskSampleRule,
} from "@/lib/assessment-ui-sdk/revolution-disk-teaching";

type Partition = NonNullable<ReturnType<typeof buildDiskPartition>>;

export function DiskPartitionLesson({
  partition, rule, selectedSlice, isolated, onRule, onSelectSlice, onIsolate,
}: {
  partition: Partition;
  rule: DiskSampleRule;
  selectedSlice: number;
  isolated: boolean;
  onRule: (rule: DiskSampleRule) => void;
  onSelectSlice: (slice: number) => void;
  onIsolate: (isolated: boolean) => void;
}) {
  const t = useTranslations("learning.scene3d");
  const { locale } = useAppLocale();
  const regionId = useId();
  const active = partition.slices[selectedSlice - 1];
  const N = partition.slices.length;

  return (
    <div className="grid min-w-0 gap-3 pt-1" data-disk-partition-lesson>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p id={regionId} className="text-body-xs font-medium text-foreground">{t("samplePointForEachSlice")}</p>
        <SegmentedControl
          aria-labelledby={regionId} value={rule}
          onValueChange={next => {
            const rule = DISK_SAMPLE_RULES.find(rule => rule === next);
            if (rule) onRule(rule);
          }}
          className="max-w-full items-center gap-0.5 rounded-md border border-border bg-muted/40 p-0.5"
        >
          <SegmentedControlIndicator className="rounded bg-background shadow-2xs" />
          {DISK_SAMPLE_RULES.map(value => (
            <SegmentedControlItem key={value} value={value} className="min-h-8 rounded px-2 py-1 text-body-sm font-medium text-muted-foreground data-checked:text-foreground">
              {t(value)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-[12rem] flex-1 items-center gap-3">
          <span className="shrink-0 text-body-xs font-medium tabular-nums">{t("diskProgress", { current: selectedSlice, total: N })}</span>
          <Slider
            locale={locale} value={selectedSlice} min={1} max={N} step={1} className="flex flex-1 items-center"
            onValueChange={next => {
              const value = Array.isArray(next) ? next[0] : next;
              if (typeof value === "number") onSelectSlice(value);
            }}
          >
            <SliderControl className="flex h-8 w-full cursor-pointer items-center px-2">
              <SliderTrack className="relative h-1.5 w-full rounded-full bg-muted">
                <SliderIndicator className="h-full rounded-full bg-brand-primary" />
                <SliderThumb aria-label={t("selectedDisk")} className="size-4 -translate-y-1/2 top-1/2 rounded-full border border-brand-primary bg-background shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring" />
              </SliderTrack>
            </SliderControl>
          </Slider>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-body-xs text-foreground">
          <Checkbox checked={isolated} onCheckedChange={value => onIsolate(value === true)} />
          {t("isolateDisk")}
        </label>
      </div>
      <div aria-live="polite" aria-atomic="true" className="grid min-w-0 gap-x-4 gap-y-2 text-body-xs sm:grid-cols-3" data-disk-values>
        <div className="min-w-0 space-y-0.5 border-t border-border pt-2">
          <div className="text-body-sm font-semibold">{t("numberedPartition", { number: selectedSlice })}</div>
          <MathText as="span" className="block text-body-xs">{String.raw`Interval $[${formatDiskNumberLatex(active.from)};\,${formatDiskNumberLatex(active.to)}]$`}</MathText>
          <MathText as="span" className="block text-body-xs">{String.raw`${t("width")} $\Delta x\approx${formatDiskNumberLatex(partition.dx)}$`}</MathText>
          <MathText as="span" className="block text-body-xs">{String.raw`${t("sample")} $x_i\approx${formatDiskNumberLatex(active.sample)}$`}</MathText>
        </div>
        <div className="min-w-0 space-y-0.5 border-t border-border pt-2">
          <div className="text-body-sm font-semibold">{t("singleDisk")}</div>
          <MathText as="span" className="block text-body-xs">{String.raw`Radius $r(x_i)\approx${formatDiskNumberLatex(active.radius)}$`}</MathText>
          <MathText as="span" className="block text-body-xs">{String.raw`${t("area")} $\pi r(x_i)^2\approx${formatDiskNumberLatex(active.area)}$`}</MathText>
          <MathText as="span" className="block text-body-xs">{String.raw`Volume $\Delta V_i\approx${formatDiskNumberLatex(active.volume)}$`}</MathText>
        </div>
        <div className="min-w-0 space-y-0.5 border-t border-border pt-2">
          <div className="text-body-sm font-semibold">{t("volumeEstimate")}</div>
          <MathText as="span" className="block text-body-xs">{String.raw`${t("throughDisk", { number: selectedSlice })}: $\approx${formatDiskNumberLatex(active.partialSum)}$`}</MathText>
          <MathText as="span" className="block text-body-xs">{String.raw`${t("allDisks", { count: N })}: $\approx${formatDiskNumberLatex(partition.sum)}$`}</MathText>
        </div>
      </div>
      <MathText as="p" className="text-body-xs text-muted-foreground">
        {t("diskSumHelp")}
      </MathText>
    </div>
  );
}

