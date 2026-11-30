"use client";

import { useId } from "react";
import { MathText } from "@/components/course/math-text";
import {
  SegmentedControl, SegmentedControlIndicator, SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import {
  buildDiskPartition, buildDiskPartitionProfile, DISK_SAMPLE_LABEL, DISK_SAMPLE_RULES,
  formatDiskNumber, formatDiskNumberLatex, type DiskSampleRule,
} from "@/lib/assessment-ui-sdk/revolution-disk-teaching";

type Partition = NonNullable<ReturnType<typeof buildDiskPartition>>;

export function DiskPartitionLesson({
  range, evaluateRadius, partition, rule, selectedSlice, isolated, onRule, onSelectSlice, onIsolate,
}: {
  range: [number, number];
  evaluateRadius: (x: number) => number | null;
  partition: Partition;
  rule: DiskSampleRule;
  selectedSlice: number;
  isolated: boolean;
  onRule: (rule: DiskSampleRule) => void;
  onSelectSlice: (slice: number) => void;
  onIsolate: (isolated: boolean) => void;
}) {
  const regionId = useId();
  const active = partition.slices[selectedSlice - 1];
  const N = partition.slices.length;
  const profile = buildDiskPartitionProfile(range, partition.slices, active, evaluateRadius);

  return (
    <div className="grid min-w-0 gap-3 pt-1" data-disk-partition-lesson>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p id={regionId} className="text-body-xs font-medium text-foreground">Titik sampel setiap bagian</p>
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
            <SegmentedControlItem key={value} value={value} className="rounded px-2 py-1 text-body-xs font-medium text-muted-foreground data-checked:text-foreground">
              {DISK_SAMPLE_LABEL[value]}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-[12rem] flex-1 items-center gap-3">
          <span className="shrink-0 text-body-xs font-medium tabular-nums">Cakram {selectedSlice} dari {N}</span>
          <Slider
            value={selectedSlice} min={1} max={N} step={1} className="flex flex-1 items-center"
            onValueChange={next => {
              const value = Array.isArray(next) ? next[0] : next;
              if (typeof value === "number") onSelectSlice(value);
            }}
          >
            <SliderControl className="flex h-6 w-full cursor-pointer items-center">
              <SliderTrack className="relative h-1.5 w-full rounded-full bg-muted">
                <SliderIndicator className="h-full rounded-full bg-brand-primary" />
                <SliderThumb aria-label="Cakram terpilih" className="size-4 -translate-y-1/2 top-1/2 rounded-full border border-brand-primary bg-background shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring" />
              </SliderTrack>
            </SliderControl>
          </Slider>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-body-xs text-foreground">
          <input type="checkbox" checked={isolated} onChange={event => onIsolate(event.currentTarget.checked)} className="size-4 accent-brand-primary" />
          Sorot cakram saja
        </label>
      </div>
      {profile && (
        <figure className="min-w-0 overflow-hidden rounded-md border border-border bg-background">
          <svg viewBox="0 0 348 114" role="img" aria-label="Profil datar: tanda pada sumbu membagi interval, bidang berarsir menandai lebar cakram, dan garis tegak menunjukkan radius sampai kurva."
            className="mx-auto block w-full max-w-[30rem]" data-disk-profile>
            <polygon points={profile.x0 + "," + profile.y + " " + profile.points + " " + profile.x1 + "," + profile.y} className="fill-muted/40" />
            <rect x={profile.widthLeft} y={21} width={profile.widthRight - profile.widthLeft} height={profile.y - 21} className="fill-brand-secondary/15" />
            <line x1={profile.x0} y1={profile.y} x2={profile.x1 + 12} y2={profile.y} className="stroke-foreground" strokeWidth={1.4} />
            <line x1={profile.x0} y1={17} x2={profile.x0} y2={profile.y} className="stroke-muted-foreground" strokeWidth={1.2} />
            {profile.boundaries.map((x, index) => <line key={index} x1={x} y1={profile.y - 3} x2={x} y2={profile.y + 4} className="stroke-foreground" strokeWidth={1} />)}
            <polyline points={profile.points} fill="none" className="stroke-brand-primary" strokeWidth={1.8} />
            <line x1={profile.sampleX} y1={profile.y} x2={profile.sampleX} y2={profile.sampleY} className="stroke-foreground" strokeWidth={2} strokeDasharray="3 2" />
            <circle cx={profile.sampleX} cy={profile.sampleY} r={3.5} className="fill-foreground" />
            <text x={profile.x0} y={105} textAnchor="middle" className="fill-foreground text-[10px]">{formatDiskNumber(range[0])}</text>
            <text x={profile.x1} y={105} textAnchor="middle" className="fill-foreground text-[10px]">{formatDiskNumber(range[1])}</text>
            <text x={18} y={25} className="fill-foreground text-[10px]">y</text>
            <text x={333} y={85} className="fill-foreground text-[10px]">x</text>
          </svg>
          <figcaption className="px-2.5 pb-2 text-body-xs text-muted-foreground"><MathText as="p">
            {"Tanda membagi sumbu $x$ sama lebar. Arsiran menunjukkan interval cakram terpilih; garis tegak dari sumbu ke titik sampel di kurva menunjukkan radiusnya."}
          </MathText></figcaption>
        </figure>
      )}
      <div aria-live="polite" aria-atomic="true" className="grid min-w-0 gap-2 text-body-xs sm:grid-cols-3" data-disk-values>
        <div className="min-w-0 space-y-1 rounded-md border border-border p-2.5">
          <p className="font-semibold">Partisi {selectedSlice}</p>
          <MathText as="p">{String.raw`Interval $[${formatDiskNumberLatex(active.from)};\,${formatDiskNumberLatex(active.to)}]$`}</MathText>
          <MathText as="p">{String.raw`Lebar $\Delta x\approx${formatDiskNumberLatex(partition.dx)}$`}</MathText>
          <MathText as="p">{String.raw`Sampel $x_i\approx${formatDiskNumberLatex(active.sample)}$`}</MathText>
        </div>
        <div className="min-w-0 space-y-1 rounded-md border border-border p-2.5">
          <p className="font-semibold">Satu cakram</p>
          <MathText as="p">{String.raw`Radius $r(x_i)\approx${formatDiskNumberLatex(active.radius)}$`}</MathText>
          <MathText as="p">{String.raw`Luas $\pi r(x_i)^2\approx${formatDiskNumberLatex(active.area)}$`}</MathText>
          <MathText as="p">{String.raw`Volume $\Delta V_i\approx${formatDiskNumberLatex(active.volume)}$`}</MathText>
        </div>
        <div className="min-w-0 space-y-1 rounded-md border border-border p-2.5">
          <p className="font-semibold">Taksiran volume</p>
          <MathText as="p">{String.raw`Sampai cakram ${selectedSlice}: $\approx${formatDiskNumberLatex(active.partialSum)}$`}</MathText>
          <MathText as="p">{String.raw`Seluruh ${N} cakram: $\approx${formatDiskNumberLatex(partition.sum)}$`}</MathText>
        </div>
      </div>
      <MathText as="p" className="text-body-xs text-muted-foreground">
        {"Perbesar $N$ untuk menipiskan cakram. Untuk profil kontinu, jumlah volume cakram mendekati integral. Angka desimal ditampilkan dengan pembulatan; celah di gambar 3D hanya untuk memisahkan cakram."}
      </MathText>
    </div>
  );
}

