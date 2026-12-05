"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { List, Pause, Play, RotateCcw } from "lucide-react";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MathText } from "@/components/course/math-text";
import { SceneSvg } from "@/components/course/interactive-scene-svg";
import { useTranslations } from "@/lib/i18n/client";
import { initialSceneState, sceneValue, setSceneParameter, type InteractiveSceneSpec, type SceneShape } from "@/lib/materials/interactive-scene";

export function stopSceneKey(event: React.KeyboardEvent) {
  if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault();
  event.stopPropagation();
}

export function InteractiveSceneRenderer({ spec, heading }: { spec: InteractiveSceneSpec; heading?: React.ReactNode }) {
  const t = useTranslations("learning.visualControls");
  const [state, setState] = useState(() => initialSceneState(spec));
  const [playing, setPlaying] = useState(false);
  const reduced = useAppReducedMotion();
  const [showFallback, setShowFallback] = useState(false);
  const prefix = useId();
  const root = useRef<HTMLDivElement>(null);
  const rawProgressRef = useRef<number | null>(null);
  const playbackTarget = useMemo(() => {
    if (spec.time) {
      const parameter = spec.parameters.find(item => item.id === spec.time!.parameter);
      return parameter ? { parameter, rate: spec.time.rate, loop: Boolean(spec.time.loop), explicit: true } : null;
    }
    const firstRange = spec.parameters.find(item => item.control === "range");
    return firstRange ? { parameter: firstRange, rate: (firstRange.max - firstRange.min) / 4, loop: true, explicit: false } : null;
  }, [spec]);
  useEffect(() => { setState(initialSceneState(spec)); setPlaying(false); rawProgressRef.current = null; }, [spec]);
  useEffect(() => {
    const hidden = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", hidden);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => { if (!entry?.isIntersecting) setPlaying(false); });
    if (root.current) observer?.observe(root.current);
    return () => { document.removeEventListener("visibilitychange", hidden); observer?.disconnect(); };
  }, []);
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  useEffect(() => {
    if (reduced || !playing || !playbackTarget) return;
    const { parameter: p, rate, loop } = playbackTarget;
    const span = p.max - p.min;
    if (span <= 0) { setPlaying(false); return; }
    if (rawProgressRef.current === null) rawProgressRef.current = state[p.id];
    let frame = 0, last: number | null = null;
    const tick = (now: number) => {
      if (last !== null) {
        const elapsed = (now - last) / 1000 * rate;
        let nextRaw = (rawProgressRef.current ?? p.min) + elapsed;
        let finished = false;
        if (nextRaw >= p.max) {
          if (loop) {
            nextRaw = p.min + ((nextRaw - p.min) % span);
          } else {
            nextRaw = p.max;
            finished = true;
          }
        }
        rawProgressRef.current = nextRaw;
        setState(current => (
          playbackTarget.explicit && p.step < 1
            ? { ...current, [p.id]: Math.min(p.max, Math.max(p.min, nextRaw)) }
            : setSceneParameter(spec, current, p.id, nextRaw)
        ));
        if (finished) { setPlaying(false); return; }
      }
      last = now; frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, spec, reduced, playbackTarget]);
  const change = (id: string, value: number) => {
    if (playbackTarget?.parameter.id === id) rawProgressRef.current = value;
    setState(current => setSceneParameter(spec, current, id, value));
  };
  const action = (shape: SceneShape, direction?: string) => {
    const a = shape.action;
    if (!a) return;
    if (a.type === "set") change(a.parameter, a.value);
    else if (a.type === "cycle") {
      const options = spec.parameters.find(p => p.id === a.parameter)!.options!;
      setState(current => setSceneParameter(spec, current, a.parameter, options[(options.findIndex(o => o.value === current[a.parameter]) + 1) % options.length].value));
    } else if (direction) {
      const axis = direction === "ArrowLeft" || direction === "ArrowRight" ? a.xParameter : a.yParameter;
      const step = spec.parameters.find(p => p.id === axis)!.step;
      setState(current => setSceneParameter(spec, current, axis, current[axis] + (direction === "ArrowLeft" || direction === "ArrowUp" ? -step : step)));
    }
  };
  const drag = (shape: SceneShape, event: React.PointerEvent<SVGGElement>) => {
    if (shape.action?.type !== "drag") return;
    const svg = event.currentTarget.ownerSVGElement, transform = svg?.getScreenCTM();
    if (!svg || !transform) return;
    try {
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
      const { xParameter, yParameter } = shape.action;
      setState(current => setSceneParameter(spec, setSceneParameter(spec, current, xParameter, point.x), yParameter, point.y));
    } catch { /* A detached or singular SVG cannot map pointer coordinates. */ }
  };
  const alternativeLabel = t(showFallback ? "hideAlternative" : "showAlternative");
  const resetLabel = t("reset");
  const playbackLabel = t(playing ? "pause" : "play");
  const togglePlayback = () => {
    if (!playbackTarget) return;
    const p = playbackTarget.parameter;
    if (!playing && state[p.id] >= p.max) {
      rawProgressRef.current = p.min;
      setState(current => ({ ...current, [p.id]: p.min }));
    } else if (!playing) {
      rawProgressRef.current = state[p.id];
    }
    setPlaying(value => !value);
  };
  const canReset = playing || spec.parameters.some(parameter => state[parameter.id] !== parameter.initial);
  const description = spec.description.trim();
  return <div ref={root} data-interactive-scene className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4" onClick={event => event.stopPropagation()} onKeyDown={stopSceneKey}>
    <div className="flex min-h-8 items-center justify-between gap-2">
      <div className="min-w-0 break-words">{heading ?? <MathText className="font-heading text-body-base font-bold">{spec.label}</MathText>}</div>
      <TooltipProvider>
        <div className="flex shrink-0 items-center gap-1">
          {playbackTarget ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" size="icon-sm" variant={playing ? "secondary" : "ghost"} data-scene-action="playback" aria-label={playbackLabel} aria-pressed={playing} disabled={reduced || showFallback} onClick={togglePlayback}>
                  {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{playbackLabel}</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" data-scene-action="alternative" aria-label={alternativeLabel} aria-pressed={showFallback} onClick={() => { setPlaying(false); setShowFallback(value => !value); }}>
                <List aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{alternativeLabel}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" data-scene-action="reset" aria-label={resetLabel} disabled={!canReset} onClick={() => { setPlaying(false); rawProgressRef.current = null; setState(initialSceneState(spec)); }}>
                <RotateCcw aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{resetLabel}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </div>
    {description && description !== spec.label.trim() ? <MathText as="p" labelOnly className="break-words text-body-xs text-muted-foreground">{description}</MathText> : null}
    {showFallback ? <div data-visual-fallback className="space-y-1 text-body-sm"><MathText as="p">{spec.staticFallback.summary}</MathText><MathText as="p">{spec.staticFallback.content}</MathText></div> : <>
    <div className="flex flex-wrap items-end gap-2">
      {spec.parameters.map(p => {
        const labelId = `${prefix}-${p.id}`;
        const value = state[p.id];
        return <div key={p.id} className={p.control === "range" ? "w-full max-w-full space-y-1 sm:w-52" : "min-w-[min(8rem,100%)] max-w-full space-y-1 sm:max-w-64"}>
          <span id={labelId} className="block wrap-break-word text-body-sm font-semibold"><MathText>{p.label}</MathText>{p.control === "range" ? `: ${Number(value.toPrecision(6))}${p.unit ? ` ${p.unit}` : ""}` : ""}</span>
          {p.control === "range" ? (
            <Slider aria-labelledby={labelId} min={p.min} max={p.max} step={p.step} value={[value]} onValueChange={([next]) => { if (playbackTarget?.parameter.id === p.id) setPlaying(false); change(p.id, next); }} className="h-10" />
          ) : p.control === "toggle" ? (
            <Button data-scene-control type="button" variant="outline" aria-labelledby={labelId} aria-pressed={value === p.options![1].value} onClick={() => change(p.id, value === p.options![0].value ? p.options![1].value : p.options![0].value)} className="h-auto min-h-10 max-w-full wrap-anywhere whitespace-normal">{p.options!.find(o => o.value === value)?.label}</Button>
          ) : (
            <Select value={String(value)} onValueChange={next => change(p.id, Number(next))}>
              <SelectTrigger variant="outline" data-scene-control aria-labelledby={labelId} className="h-auto min-h-10 [&>span]:wrap-anywhere [&>span]:whitespace-normal"><SelectValue /></SelectTrigger>
              <SelectContent>{p.options!.map(option => <SelectItem key={option.value} value={String(option.value)}>{option.label}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>;
      })}
    </div>
    {reduced && spec.time ? <p className="text-body-xs text-muted-foreground">{t("motionPaused")}</p> : null}
    <SceneSvg spec={spec} state={state} onAction={action} onDrag={drag} labels={{
      dragWithKeys: t("dragWithKeys"),
      geometryUnavailable: t("geometryUnavailable"),
      resetGeometry: t("resetGeometry"),
    }} />
    {spec.outputs.length > 0 ? <div className="flex flex-wrap items-center gap-2">
      {spec.outputs.map((output, index) => {
        let result: string;
        try { result = String(Number(sceneValue(output.value, state).toPrecision(6))); }
        catch { result = t("valueUnavailable"); }
        return <span key={index} className="min-w-0 rounded-md bg-muted/50 px-2.5 py-1 wrap-break-word text-body-xs font-medium tabular-nums"><MathText>{output.label}</MathText>: {result}{output.unit ? ` ${output.unit}` : ""}</span>;
      })}
    </div> : null}
    </>}
  </div>;
}
