"use client";

import { TranslatedText } from "@/components/i18n/translated-text";
import { useTranslations, useAppLocale } from "@/lib/i18n/client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Pause, Play, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import { Button } from "@/components/ui-sdk/button";
import { Checkbox } from "@/components/ui/checkbox";
import { MathText } from "@/components/course/math-text";
import { DiskPartitionLesson } from "./disk-partition-lesson";
import { scene3dSpecSchema, type Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import { clamp, defaultSceneParameters, formatSceneValue, resolveScene, revolutionSlices } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { buildSceneFrame, effectiveScenePlane, sceneCollisionTimeline, type RevolutionDisplay, type ScenePlane, type SceneView } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { distinctVisualTitle } from "@/lib/assessment-ui-sdk/schema";
import { DEFAULT_SCENE_CAMERA, projectScene, SCENE_HEIGHT, SCENE_LABEL_TOP_OFFSET, SCENE_WIDTH, scenePaint, shadeScenePaint } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { parseLegacyScene3d } from "./legacy-scene-3d";
import {
  buildDiskPartition, DISK_SAMPLE_RULES, getDiskTeachingInitialSlice, type DiskSampleRule,
} from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import { interactiveSceneSchema } from "@/lib/materials/interactive-scene";

const LazyInteractiveSceneRenderer = dynamic(
  () =>
    import("@/components/course/interactive-scene-renderer").then(
      (module) => module.InteractiveSceneRenderer,
    ),
  {
    ssr: false,
    loading: () => (
      <p role="status" className="py-6 text-center text-body-xs text-muted-foreground">
        <TranslatedText namespace="learning" messageKey="scene3d.loading" />
      </p>
    ),
  },
);

const viewOptions = [{ value: "3d", label: "3D" }, { value: "2d", label: "2D" }] as const;
const projectionOptions = (["xy", "xz", "yz"] as const).map(value => ({ value, label: value.toUpperCase() }));
const sliceCountKeys = { disk: "diskSlices", washer: "washerSlices", shell: "shellSlices" } as const;

function Choices<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (value: T) => void;
}) {
  return (
    <SegmentedControl aria-label={label} value={value} onValueChange={next => {
      const choice = options.find(option => option.value === next);
      if (choice) onChange(choice.value);
    }} className="inline-flex max-w-full items-center gap-0.5 rounded-md border border-border bg-muted/50 p-0.5">
      <SegmentedControlIndicator className="rounded-md border border-border bg-background shadow-xs" />
      {options.map(option => (
        <SegmentedControlItem key={option.value} value={option.value}
          className="min-h-8 min-w-0 rounded-md px-2.5 text-body-sm [overflow-wrap:anywhere] font-medium text-muted-foreground data-checked:text-foreground focus-visible:outline-2 focus-visible:outline-ring">
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function SceneSlider({ label, value, min, max, step, onChange, valueText }: {
  label: string; value: number; min: number; max: number; step: number;
  onChange: (value: number) => void; valueText?: string;
}) {
  const { locale } = useAppLocale();
  return (
    <Slider value={value} min={min} max={max} step={step} locale={locale} format={valueText ? () => valueText : undefined} data-slot="slider" className="flex min-w-0 flex-1 items-center"
      onValueChange={next => {
        const updated = Array.isArray(next) ? next[0] : next;
        if (typeof updated === "number") onChange(updated);
      }}>
      <SliderControl className="flex h-8 w-full touch-none items-center px-2">
        <SliderTrack className="relative h-1.5 w-full rounded-md bg-muted">
          <SliderIndicator className="h-full rounded-md bg-primary" />
          <SliderThumb aria-label={label}
            className="absolute top-1/2 size-4 -translate-y-1/2 rounded-full border border-primary bg-background shadow-sm focus-visible:ring-2 focus-visible:ring-ring has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring" />
        </SliderTrack>
      </SliderControl>
    </Slider>
  );
}

function SceneDrawing({ drawing, gradientPrefix }: { drawing: ReturnType<typeof projectScene>; gradientPrefix: string }) {
  const draw = (mark: ReturnType<typeof projectScene>["drawing"][number], key: number) => {
    const color = scenePaint(mark.paint);
    if (mark.kind === "face") return <polygon key={key} points={mark.points} fill={shadeScenePaint(mark.paint, mark.light)}
      fillOpacity={mark.opacity} stroke={color} strokeOpacity={mark.wire ? 0.45 : mark.opacity && mark.opacity < 0.5 ? 0 : 0.22}
      strokeWidth={mark.wire ? 0.85 : 0.45} strokeLinejoin="round" />;
    if (mark.kind === "ball") return <circle key={key} cx={mark.x} cy={mark.y} r={mark.radius} opacity={mark.opacity}
      fill={mark.shaded ? `url(#${gradientPrefix}-${mark.paint})` : color} stroke={shadeScenePaint(mark.paint, -0.28)} strokeWidth={0.85} />;
    return (
      <g key={key} opacity={mark.opacity}>
        <polyline points={mark.points} fill="none" stroke={color} strokeWidth={mark.width}
          strokeLinecap="round" strokeLinejoin="round" strokeDasharray={mark.dashed ? "5 4" : undefined} />
        {mark.arrow && <polygon points={mark.arrow} fill={color} />}
      </g>
    );
  };
  return (
    <>
      <defs>
        {["primary", "secondary", "success", "warning", "error", "muted"].map(paint => {
          const color = paint as Parameters<typeof scenePaint>[0];
          return (
            <radialGradient key={paint} id={`${gradientPrefix}-${paint}`} cx="35%" cy="28%" r="78%">
              <stop offset="0" stopColor={shadeScenePaint(color, 0.72)} />
              <stop offset="0.46" stopColor={scenePaint(color)} />
              <stop offset="1" stopColor={shadeScenePaint(color, -0.42)} />
            </radialGradient>
          );
        })}
      </defs>
      {drawing.grid.map(draw)}
      {drawing.drawing.map(draw)}
      {drawing.labels.map((label, i) => label.axis ? (
        <text key={i} x={label.x} y={label.y} fill={scenePaint(label.paint)} stroke="var(--background)" strokeWidth={3} paintOrder="stroke" textAnchor="middle" fontSize={15} fontWeight={600}>{label.label}</text>
      ) : (
        <foreignObject key={i} x={label.x - label.width / 2} y={label.y - SCENE_LABEL_TOP_OFFSET} width={label.width} height={label.height} className="pointer-events-none">
          <div className="flex justify-center text-center text-body-xs leading-snug text-foreground">
            <span className="rounded-sm bg-background/90 px-1.5 [overflow-wrap:anywhere]"><MathText>{label.label}</MathText></span>
          </div>
        </foreignObject>
      ))}
    </>
  );
}

function ValidSceneViewer({ spec, title, enclosingVisualTitle }: { spec: Scene3dSpec; title?: string; enclosingVisualTitle?: string }) {
  const t = useTranslations("learning.scene3d");
  const region = useRef<HTMLDivElement>(null);
  const gradientPrefix = `scene-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [view, setView] = useState<SceneView>(spec.defaultView ?? "3d");
  const [planeChoice, setPlaneChoice] = useState<ScenePlane | undefined>(spec.view2d?.plane);
  const [display, setDisplay] = useState<RevolutionDisplay>("sliced");
  const [parameterOverrides, setParameterOverrides] = useState<Record<string, number>>({});
  const [countOverride, setCountOverride] = useState<number>();
  const [ruleOverride, setRuleOverride] = useState<DiskSampleRule>();
  const [sliceOverride, setSliceOverride] = useState<number>();
  const [isolated, setIsolated] = useState(false);
  const [thermalIndex, setThermalIndex] = useState(0);
  const animation = spec.animation;
  const [time, setTime] = useState(animation?.min ?? 0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(true);
  const [camera, setCamera] = useState(DEFAULT_SCENE_CAMERA);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const parameters = useMemo(() => ({ ...defaultSceneParameters(spec), ...parameterOverrides }), [spec, parameterOverrides]);
  const model = useMemo(() => resolveScene(spec, parameters, time), [spec, parameters, time]);
  const collisionModel = useMemo(() => spec.collision ? resolveScene({ ...spec, objects: undefined, revolution: undefined,
    surface: undefined, spheres: undefined, bonds: undefined, thermalFields: undefined }, parameters, animation?.min ?? 0) : null,
    [spec, parameters, animation?.min]);
  const timeline = useMemo(() => collisionModel ? sceneCollisionTimeline(spec, collisionModel) : null, [spec, collisionModel]);
  const rev = model.revolutions[0];
  const count = countOverride ?? rev?.slices ?? 8;
  const rule = ruleOverride ?? rev?.sampleRule ?? "midpoint";
  const selected = Math.min(count, sliceOverride ?? (rev?.diskTeaching ? getDiskTeachingInitialSlice(count, rev.diskTeaching) : 1));
  const diskPartition = useMemo(() => {
    if (!rev?.diskTeaching) return null;
    try { return buildDiskPartition(rev.range, count, rule, x => rev.evaluate(x)[1]); }
    catch { return null; }
  }, [rev, count, rule]);
  const plane = effectiveScenePlane(model, planeChoice);
  const showRevolutionControls = Boolean(rev && (view === "3d" || spec.view2d?.showSliceControl !== false));
  const frame = useMemo(() => buildSceneFrame(spec, model, parameters, time, { view, plane, display, sliceCount: count,
    selectedSlice: showRevolutionControls ? selected : undefined, sampleRule: rule, isolated: isolated && showRevolutionControls && (view === "2d" || display === "sliced"),
    thermalIndex, timeline }), [spec, model, parameters, time, view, plane, display, count, selected, rule, isolated, showRevolutionControls, thermalIndex, timeline]);
  const projection = useMemo(() => projectScene(frame, view, plane, spec.showAxes !== false, view === "3d" ? camera : undefined),
    [frame, view, plane, spec.showAxes, camera]);

  useEffect(() => {
    if (!animation || !region.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(region.current);
    return () => observer.disconnect();
  }, [animation]);

  useEffect(() => {
    if (!playing || !visible || !animation) return;
    let last = performance.now();
    // Update at 30 frames per second and suspend work when this scene leaves the viewport.
    const timer = window.setInterval(() => {
      const now = performance.now(), dt = Math.min(100, now - last) / (animation.durationSec * 1000);
      last = now;
      setTime(current => {
        const span = animation.max - animation.min;
        const next = current + span * dt;
        return next < animation.max ? next : animation.loop ? animation.min + (next - animation.min) % span : animation.max;
      });
    }, 1000 / 30);
    return () => window.clearInterval(timer);
  }, [playing, visible, animation]);
  useEffect(() => {
    if (playing && animation && !animation.loop && time >= animation.max) setPlaying(false);
  }, [playing, animation, time]);

  const changeZoom = (delta: number) => setCamera(current => ({ ...current, zoom: clamp(Number((current.zoom + delta).toFixed(2)), 0.5, 2.4) }));
  const chooseView = (next: SceneView) => {
    pointers.current.clear();
    setView(next);
  };
  const twoDOptions = rev || model.thermalFields.length
    ? [{ value: "profile" as const, label: t("profile") }, ...projectionOptions]
    : projectionOptions;
  const boundaryLegend = view === "3d" || plane !== "profile";
  const viewportTitle = view === "2d" ? spec.view2d?.title : undefined;
  const visibleViewportTitle = distinctVisualTitle(viewportTitle, title, enclosingVisualTitle);
  const accessibleTitle = viewportTitle ?? title ?? enclosingVisualTitle;
  const sampleStart = rev ? t(sliceCountKeys[rev.method], { count }) : null;
  const currentSlice = useMemo(() => {
    if (!rev || frame.invalidPartition || diskPartition) return undefined;
    return revolutionSlices(rev, count, rule)[selected - 1];
  }, [rev, count, rule, selected, frame.invalidPartition, diskPartition]);
  const hasGeometry = frame.marks.length > 0;
  const readouts = diskPartition && showRevolutionControls ? frame.readouts.slice(1) : frame.readouts;

  return (
    <div ref={region} className="@container isolate min-w-0 space-y-3" data-assessment-scene-3d="" data-scene-view={view}>
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <Choices label={t("displayMode")} value={view} options={viewOptions} onChange={chooseView} />
        {view === "2d" ? (
          <Choices label={t("projectionPlane")} value={plane} options={twoDOptions} onChange={setPlaneChoice} />
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" size="sm" aria-label={t("zoomOut3d")} title={t("zoomOut")} disabled={!hasGeometry} onClick={() => changeZoom(-0.2)}><ZoomOut className="size-4" aria-hidden /></Button>
            <Button type="button" variant="outline" size="sm" aria-label={t("zoomIn3d")} title={t("zoomIn")} disabled={!hasGeometry} onClick={() => changeZoom(0.2)}><ZoomIn className="size-4" aria-hidden /></Button>
            <Button type="button" variant="outline" size="sm" aria-label={t("reset3dCamera")} title={t("resetCamera")} onClick={() => setCamera(DEFAULT_SCENE_CAMERA)}><RotateCcw className="size-4" aria-hidden /></Button>
          </div>
        )}
      </div>
      {visibleViewportTitle && <p className="font-heading text-body-sm font-semibold"><MathText>{visibleViewportTitle}</MathText></p>}
      {view === "2d" && plane === "profile" && !rev && model.thermalFields.length > 1 && (
        <Choices label={t("thermalPlane")} value={String(thermalIndex)}
          options={model.thermalFields.map((item, i) => ({ value: String(i), label: item.label ?? t("numberedPlane", { number: i + 1 }) }))}
          onChange={value => setThermalIndex(Number(value))} />
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        {hasGeometry ? (
          <svg viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`} role="img" tabIndex={view === "3d" ? 0 : undefined}
            aria-label={accessibleTitle
              ? t("namedVisual", { dimension: view.toUpperCase(), title: accessibleTitle })
              : t("interactiveVisual", { dimension: view.toUpperCase() })}
            aria-describedby={view === "3d" ? `${gradientPrefix}-orbit` : undefined}
            data-scene-profile={view === "2d" && plane === "profile" ? "" : undefined}
            className={`mx-auto block w-full max-w-[44rem] select-none ${view === "3d" ? "cursor-grab touch-none active:cursor-grabbing focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring" : ""}`}
            onPointerDown={event => {
              if (view !== "3d" || (event.pointerType === "mouse" && event.button !== 0)) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
            }}
            onPointerMove={event => {
              const previous = pointers.current.get(event.pointerId);
              if (!previous) return;
              const next = { x: event.clientX, y: event.clientY };
              const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
              pointers.current.set(event.pointerId, next);
              if (other) {
                const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
                const newDistance = Math.hypot(next.x - other.x, next.y - other.y);
                if (oldDistance > 0) setCamera(current => ({ ...current, zoom: clamp(current.zoom * newDistance / oldDistance, 0.5, 2.4) }));
              } else {
                setCamera(current => ({ ...current, yaw: current.yaw + (next.x - previous.x) * 0.012,
                  pitch: clamp(current.pitch + (next.y - previous.y) * 0.012, -1.4, 1.4) }));
              }
            }}
            onLostPointerCapture={event => pointers.current.delete(event.pointerId)}
            onPointerUp={event => pointers.current.delete(event.pointerId)}
            onPointerCancel={event => pointers.current.delete(event.pointerId)}
            onKeyDown={event => {
              if (view !== "3d") return;
              const keys: Record<string, [number, number]> = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
              const delta = keys[event.key];
              if (!delta) return;
              event.preventDefault();
              event.stopPropagation();
              setCamera(current => ({ ...current, yaw: current.yaw + delta[0], pitch: clamp(current.pitch + delta[1], -1.4, 1.4) }));
            }}>
            <SceneDrawing drawing={projection} gradientPrefix={gradientPrefix} />
          </svg>
        ) : <p role="status" className="p-6 text-center text-body-sm text-muted-foreground">{t("needsParameters")}</p>}
      </div>
      <span id={`${gradientPrefix}-orbit`} className="sr-only">{t("orbitHelp")}</span>
      {boundaryLegend && model.thermalFields.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-xs text-muted-foreground" aria-label={t("temperatureScale")}>
          {model.thermalFields.map((field, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              {model.thermalFields.length > 1 && <MathText>{field.label ?? t("numberedPlane", { number: i + 1 })}</MathText>}
              <span>{formatSceneValue(Math.min(field.hot, field.cold))} {field.temperatureUnit}</span>
              <span className="h-2 w-20 rounded-sm border border-border" aria-hidden
                style={{ background: field.hot === field.cold ? scenePaint({ temperature: 0.5 }) : `linear-gradient(to right, ${scenePaint({ temperature: 0 })}, ${scenePaint({ temperature: 0.5 })}, ${scenePaint({ temperature: 1 })})` }} />
              <span>{formatSceneValue(Math.max(field.hot, field.cold))} {field.temperatureUnit}</span>
            </div>
          ))}
        </div>
      )}
      {view === "2d" && spec.view2d?.caption && <MathText as="p" className="text-body-xs text-muted-foreground">{spec.view2d.caption}</MathText>}
      {model.collision && model.collision.vectors === "both" && <p className="text-body-xs text-muted-foreground">{t("collisionLegend")}</p>}
      {showRevolutionControls && rev && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-[min(100%,11rem)] flex-1 items-center gap-2">
              <span className="shrink-0 text-body-sm tabular-nums">{sampleStart}</span>
              {!rev.dynamicSlices && <SceneSlider label={t("sliceCount")} value={count} min={3} max={24} step={1} onChange={setCountOverride} />}
            </div>
            {view === "3d" && <Choices label={t("revolutionShape")} value={display} options={[{ value: "sliced", label: t("sliced") }, { value: "smooth", label: t("smooth") }]} onChange={setDisplay} />}
          </div>
          {diskPartition && rev.diskTeaching ? (
            <DiskPartitionLesson partition={diskPartition} rule={rule} selectedSlice={selected} isolated={isolated}
              onRule={setRuleOverride} onSelectSlice={setSliceOverride} onIsolate={isolate => {
                setIsolated(isolate);
                if (isolate) setDisplay("sliced");
              }} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-[min(100%,11rem)] flex-1 items-center gap-2">
                <span className="shrink-0 text-body-sm tabular-nums">{t("sliceProgress", { current: selected, total: count })}</span>
                <SceneSlider label={t("selectedSlice")} value={selected} min={1} max={count} step={1} onChange={setSliceOverride} />
              </div>
              <Choices label={t("samplePoint")} value={rule} options={DISK_SAMPLE_RULES.map(value => ({ value, label: t(value) }))} onChange={setRuleOverride} />
              <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-body-sm">
                <Checkbox checked={isolated} onCheckedChange={value => {
                  setIsolated(value === true);
                  if (value) setDisplay("sliced");
                }} />
                {t("isolateSlice")}
              </label>
              {currentSlice && <p className="basis-full text-body-xs text-muted-foreground">
                {t("sliceSummary", { sample: formatSceneValue(currentSlice.sample), volume: formatSceneValue(currentSlice.volume) })}
              </p>}
            </div>
          )}
        </div>
      )}
      {animation && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <Button type="button" size="sm" variant="outline" aria-label={playing ? t("pauseAnimation") : t("playAnimation")}
            onClick={() => {
              if (!playing && time >= animation.max) setTime(animation.min);
              setPlaying(!playing);
            }}>
            {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
          </Button>
          <Button type="button" size="sm" variant="outline" aria-label={t("resetTime")} onClick={() => { setPlaying(false); setTime(animation.min); }}>
            <RotateCcw className="size-4" aria-hidden />
          </Button>
          <SceneSlider label={t("animationTime")} min={animation.min} max={animation.max} step={(animation.max - animation.min) / 1000}
            value={time} onChange={value => { setPlaying(false); setTime(value); }} valueText={t("seconds", { value: formatSceneValue(time) })} />
          <span className="text-body-sm tabular-nums">{formatSceneValue(time)} s</span>
        </div>
      )}
      {Boolean(spec.parameters?.length) && (
        <div className="grid min-w-0 gap-x-4 gap-y-1 border-t border-border pt-2 @sm:grid-cols-2">
          {spec.parameters?.map(parameter => {
            const value = parameters[parameter.id], displayValue = `${formatSceneValue(value)}${parameter.unit ? " " + parameter.unit : ""}`;
            return (
              <div key={parameter.id} className="min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-x-2 text-body-sm [overflow-wrap:anywhere]">
                  <MathText>{`${parameter.label}${parameter.symbol ? ` (${parameter.symbol})` : ""}`}</MathText>
                  <span className="tabular-nums">{displayValue}</span>
                </div>
                <SceneSlider label={parameter.label} value={value} valueText={displayValue} min={parameter.min} max={parameter.max} step={parameter.step}
                  onChange={next => setParameterOverrides(previous => ({ ...previous, [parameter.id]: next }))} />
              </div>
            );
          })}
        </div>
      )}
      {readouts.length > 0 && (
        <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-2" aria-label={t("readouts")}>
          {readouts.map((readout, i) => (
            <div key={i} className="min-w-0 max-w-full [overflow-wrap:anywhere]">
              <dt className="text-body-xs text-muted-foreground"><MathText>{readout.label}</MathText></dt>
              <dd className="text-body-sm font-semibold tabular-nums">
                {readout.value === null ? t("undefined") : `${formatSceneValue(readout.value, readout.format, readout.digits)}${readout.unit ? " " + readout.unit : ""}`}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {(model.errors.length > 0 || frame.invalidPartition || frame.invalidProfile || frame.limited) && (
        <p role="status" className="text-body-xs text-muted-foreground">
          {frame.limited ? t("collisionLimit") : t("partialVisual")}
        </p>
      )}
      <MathText as="p" className="text-body-xs text-muted-foreground">{spec.summary}</MathText>
    </div>
  );
}

export function Scene3dViewer({ spec, title, enclosingVisualTitle }: { spec: Record<string, unknown>; title?: string; enclosingVisualTitle?: string }) {
  const t = useTranslations("learning.scene3d");
  const parsed = useMemo(() => {
    const scene = scene3dSpecSchema.safeParse(spec);
    return scene.success ? scene.data : parseLegacyScene3d(spec);
  }, [spec]);
  const interactive = useMemo(() => parsed ? null : interactiveSceneSchema.safeParse(spec), [parsed, spec]);
  if (parsed) return <ValidSceneViewer spec={parsed} title={title} enclosingVisualTitle={enclosingVisualTitle} />;
  if (interactive?.success) return <LazyInteractiveSceneRenderer spec={interactive.data} />;
  return (
    <div role="status" data-assessment-visual-fallback="scene_3d" className="border-l-2 border-border py-1 pl-3 text-body-xs text-muted-foreground">
      <MathText as="p">{typeof spec.summary === "string" ? spec.summary : t("incomplete")}</MathText>
    </div>
  );
}
