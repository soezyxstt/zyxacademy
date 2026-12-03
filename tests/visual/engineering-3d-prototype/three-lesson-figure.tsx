"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MathText } from "@/components/course/math-text";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import type { SceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { clamp } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { projectScene, SCENE_HEIGHT, SCENE_WIDTH, scenePaint, shadeScenePaint } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { lessonCameras, lessons } from "./lessons";

type FigureId = "pipe" | "wire";
type Renderer = ReturnType<typeof import("./webgl").activateScene>;
type Session = { canvas: HTMLCanvasElement; renderer?: Renderer; release: () => void };
type ViewLabel = { label: string; x: number; y: number };
type Mode = "svg" | "loading" | "webgl" | "lost" | "unavailable";

const COPY = {
  id: {
    pipe: { title: "Profil laju di dalam pipa", distance: "Jarak dari pusat pipa", flat: "Profil kecepatan" },
    wire: { title: "Medan magnet di sekitar kawat", distance: "Jarak dari sumbu kawat", flat: "Penampang" },
    turn: "Putar ke kanan", reset: "Atur ulang sudut", reverse: "Balik arah arus",
    help: "Geser gambar atau gunakan tombol panah untuk memutar.",
    enable: "Aktifkan WebGL", retry: "Coba lagi WebGL", enabled: "WebGL aktif",
    status: { svg: "Proyeksi SVG", webgl: "Gambar 3D WebGL", loading: "Memulai WebGL…", lost: "Koneksi WebGL terputus. Gambar beralih ke SVG.", unavailable: "WebGL tidak tersedia. Gambar beralih ke SVG.", flat: "Tampilan 2D terhubung" },
  },
  en: {
    pipe: { title: "Velocity profile inside the pipe", distance: "Distance from pipe center", flat: "Velocity profile" },
    wire: { title: "Magnetic field around the wire", distance: "Distance from wire axis", flat: "Cross-section" },
    turn: "Orbit right", reset: "Reset view", reverse: "Reverse current",
    help: "Drag or use the arrow keys to orbit.",
    enable: "Enable WebGL", retry: "Retry WebGL", enabled: "WebGL enabled",
    status: { svg: "SVG projection", webgl: "WebGL depth rendering", loading: "Starting WebGL…", lost: "WebGL context lost. Showing SVG.", unavailable: "WebGL2 unavailable. Showing SVG.", flat: "Linked 2D view" },
  },
};

function SvgGeometry({ drawing }: Pick<ReturnType<typeof projectScene>, "drawing">) {
  return <svg aria-hidden="true" className="absolute inset-0 size-full" viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`}>
    {drawing.map((mark, index) => {
      const color = scenePaint(mark.paint);
      if (mark.kind === "face") return <polygon key={index} points={mark.points} fill={shadeScenePaint(mark.paint, mark.light)} fillOpacity={mark.opacity} />;
      if (mark.kind === "ball") return <circle key={index} cx={mark.x} cy={mark.y} r={mark.radius} fill={color} opacity={mark.opacity} />;
      return <g key={index} opacity={mark.opacity}>
        <polyline points={mark.points} fill="none" stroke={color} strokeWidth={mark.width} strokeLinecap="round" strokeLinejoin="round" />
        {mark.arrow && <polygon points={mark.arrow} fill={color} />}
      </g>;
    })}
  </svg>;
}

export function ThreeLessonFigure({
  id, locale = "id", title, control, displayReading, onSampleChange, onReverse, reverseLabel,
  frameAt, distanceLabel, viewLabel, readouts, description, flatDescription, geometryOnly = false,
}: {
  id: FigureId;
  locale?: "id" | "en";
  title?: string;
  control?: { sample: number; reversed: boolean };
  displayReading?: (sample: number, reversed: boolean, flat: boolean) => string;
  onSampleChange?: (value: number) => void;
  onReverse?: () => void;
  reverseLabel?: string;
  frameAt?: (sample: number, reversed: boolean, flat: boolean) => SceneFrame;
  distanceLabel?: string;
  viewLabel?: string;
  readouts?: ReactNode;
  description?: string;
  flatDescription?: string;
  geometryOnly?: boolean;
}) {
  const copy = COPY[locale];
  const labels = copy[id];
  const lesson = lessons[id];
  const range = lesson.control;
  const [localSample, setLocalSample] = useState(range.initial);
  const [localReverse, setLocalReverse] = useState(false);
  const sample = control?.sample ?? localSample;
  const reversed = control?.reversed ?? localReverse;
  const [camera, setCamera] = useState(lessonCameras[id]);
  const [flat, setFlat] = useState(false);
  const [mode, setMode] = useState<Mode>("svg");
  const [webglLabels, setWebglLabels] = useState<ViewLabel[]>([]);
  const session = useRef<Session | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const drawnFrame = useRef<SceneFrame | null>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const instructions = useId();
  const captionId = useId();
  const heading = useId();
  const isAccelerated = !flat && mode === "webgl";
  const buildFrame = frameAt ?? lesson.frame;
  const frame = useMemo(() => buildFrame(sample, reversed, flat), [buildFrame, sample, reversed, flat]);
  const svg = useMemo(() => isAccelerated ? null : projectScene(frame, flat ? "2d" : "3d", lesson.flatView.plane, false, camera),
    [camera, flat, frame, isAccelerated, lesson.flatView.plane]);

  useEffect(() => () => {
    const current = session.current;
    session.current = null;
    current?.release();
  }, []);

  useLayoutEffect(() => {
    const current = session.current;
    if (!isAccelerated || !current?.renderer || !host.current) return;
    if (current.canvas.parentElement !== host.current) host.current.replaceChildren(current.canvas);
    current.renderer.draw(frame, camera, frame !== drawnFrame.current);
    drawnFrame.current = frame;
    const renderer = current.renderer;
    setWebglLabels(frame.marks.flatMap(mark => mark.kind === "text"
      ? [{ ...renderer.project(mark.position), label: mark.label }]
      : []));
  }, [camera, frame, isAccelerated]);

  async function enableWebGL() {
    if (session.current || flat) return;
    setMode("loading");
    const canvas = document.createElement("canvas");
    canvas.className = "size-full";
    canvas.setAttribute("aria-hidden", "true");
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!context) {
      setMode("unavailable");
      return;
    }
    const current: Session = { canvas, release() {
      canvas.removeEventListener("webglcontextlost", lost);
      current.renderer?.dispose();
      context.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    } };
    function lost() {
      if (session.current !== current) return;
      current.release();
      session.current = null;
      setMode("lost");
    }
    canvas.addEventListener("webglcontextlost", lost);
    session.current = current;
    try {
      const { activateScene } = await import("./webgl");
      if (session.current !== current) return;
      current.renderer = activateScene(canvas, context);
      drawnFrame.current = null;
      setMode("webgl");
    } catch {
      if (session.current !== current) return;
      current.release();
      session.current = null;
      setMode("unavailable");
    }
  }

  function orbit(yaw: number, pitch: number) {
    if (flat) return;
    setCamera(previous => ({ ...previous, yaw: previous.yaw + yaw, pitch: clamp(previous.pitch + pitch, -1.25, 1.25) }));
  }

  function sampleAt(value: number) {
    if (!control) setLocalSample(value);
    onSampleChange?.(value);
  }

  function reverse() {
    if (!control) setLocalReverse(!reversed);
    onReverse?.();
  }

  const reading = displayReading?.(sample, reversed, flat) ?? lesson.readout(sample, reversed, flat);
  const caption = flat ? flatDescription ?? description : description;

  return <figure className="min-w-0 space-y-3" aria-labelledby={heading} data-engineering-figure={id}>
    <figcaption id={heading} className="font-heading text-body-base font-bold">{title ?? labels.title}</figcaption>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" onClick={() => void enableWebGL()} disabled={flat || mode === "webgl" || mode === "loading"}>
          {mode === "webgl" ? copy.enabled : mode === "lost" || mode === "unavailable" ? copy.retry : copy.enable}
        </Button>
        {!geometryOnly && <Button size="sm" type="button" variant="outline" aria-pressed={flat} onClick={() => setFlat(!flat)}>{viewLabel ?? labels.flat}</Button>}
      </div>
      <span className="text-body-xs text-muted-foreground" role="status">{copy.status[flat ? "flat" : mode]}</span>
    </div>
    <div className="relative aspect-[520/330] overflow-hidden rounded-md border border-border bg-muted/35 focus-visible:outline-2 focus-visible:outline-ring"
      data-assessment-scene-3d data-renderer={isAccelerated ? "webgl" : "svg"} data-scene-view={flat ? "2d" : "3d"}
      role="img" aria-label={flat ? labels.flat : title ?? labels.title}
      aria-describedby={[flat ? null : instructions, caption ? captionId : null].filter(Boolean).join(" ") || undefined}
      tabIndex={flat ? -1 : 0}
      style={{ touchAction: flat ? "auto" : "none" }}
      onKeyDown={event => {
        const directions: Record<string, [number, number]> = { ArrowLeft: [-0.18, 0], ArrowRight: [0.18, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
        const delta = directions[event.key];
        if (flat || !delta) return;
        event.preventDefault();
        orbit(...delta);
      }}
      onPointerDown={event => {
        if (flat || !event.isPrimary || event.button !== 0) return;
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        const pointer = drag.current;
        if (pointer?.id !== event.pointerId) return;
        orbit((event.clientX - pointer.x) * 0.007, (event.clientY - pointer.y) * 0.007);
        drag.current = { id: pointer.id, x: event.clientX, y: event.clientY };
      }}
      onLostPointerCapture={() => { drag.current = null; }}>
      <div ref={host} className="absolute inset-0" hidden={!isAccelerated} />
      {svg && <SvgGeometry drawing={svg.drawing} />}
      {(isAccelerated ? webglLabels : svg?.labels)?.map(({ x, y, label }) =>
        <span key={label} className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-sm bg-background px-1 text-body-xs"
          style={{ left: `${x / SCENE_WIDTH * 100}%`, top: `${y / SCENE_HEIGHT * 100}%` }}>
          <MathText>{`$${label.replace(/^\$+|\$+$/g, "")}$`}</MathText>
        </span>,
      )}
    </div>
    {caption && <p id={captionId} className="text-body-xs text-muted-foreground">{caption}</p>}
    {!flat && <div className="flex flex-wrap items-center justify-between gap-2">
      <span id={instructions} className="text-body-xs text-muted-foreground">{copy.help}</span>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" variant="ghost" onClick={() => orbit(0.26, 0)}>{copy.turn}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setCamera(lessonCameras[id])}>{copy.reset}</Button>
      </div>
    </div>}
    {!geometryOnly && <div className="grid items-end gap-3 border-t border-border pt-3 sm:grid-cols-[1fr_auto]">
      <div className="min-w-0 space-y-2">
        {readouts ?? <output className="block text-body-sm font-semibold tabular-nums" data-engineering-reading>{reading}</output>}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
          <span>{distanceLabel ?? labels.distance}</span><span className="tabular-nums">{sample.toLocaleString(locale)} {range.unit}</span>
        </div>
        <Slider className="min-h-6" aria-label={distanceLabel ?? labels.distance} min={range.min} max={range.max} step={range.step} value={[sample]} onValueChange={([value]) => sampleAt(value)} />
      </div>
      {id === "wire" && <Button size="sm" type="button" variant="outline" aria-pressed={reversed} onClick={reverse}>{reverseLabel ?? copy.reverse}</Button>}
    </div>}
  </figure>;
}
