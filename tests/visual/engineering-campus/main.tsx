import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Box, ChevronDown, Columns2, FlaskConical, Focus, List, Moon, Orbit, Pause, Play, RotateCcw,
  RotateCw, Sun, Tag,
} from "lucide-react";
import { buildSceneFrame, effectiveScenePlane } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { defaultSceneParameters, resolveScene } from "@/lib/assessment-ui-sdk/scene-3d-model";
import {
  projectScene, SCENE_HEIGHT, SCENE_LABEL_TOP_OFFSET, SCENE_WIDTH, scenePaint, shadeScenePaint,
} from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { splitScientificText } from "@/lib/math/text-segments";
import type { CampusCamera, CampusColorbar, CampusLab, CampusSceneData, LabControl } from "./contract";
import { colormapStops } from "./engine/colormaps";
import { renderLabelTex } from "./engine/labels";
import { campusRendererPool, type CampusRendererLease, type CampusRenderMode } from "./engine/pool";
import type { CampusTheme } from "./engine/primitives";
import { campusLabs } from "./labs/registry";

type LabState = Record<string, number>;
type DebugApp = {
  selectLab(id: string): boolean;
  setState(patch: LabState): void;
  setCompare(enabled: boolean): void;
  setRenderer(renderer: CampusRenderMode): void;
  orbitBy(yaw: number, pitch?: number): void;
  triggerContextLoss(lost: boolean): void;
  getStats(): ReturnType<CampusRendererLease["getStats"]> | undefined;
  getCameraState(): ReturnType<CampusRendererLease["getCameraState"]>;
  getMode(): CampusRenderMode;
};

declare global {
  interface Window { __CAMPUS_APP__?: DebugApp }
}

const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const initialSvg = new URLSearchParams(window.location.search).get("initial") === "svg";
const initialLab = campusLabs.find(lab => lab.id === window.location.hash.slice(1)) ?? campusLabs[0];
const colors = ["primary", "secondary", "success", "warning", "error", "muted"] as const;
const groups: CampusLab["discipline"][] = ["Teknik Mesin", "Teknik Elektro", "Matematika", "Fisika"];
const switcherLabels: Record<string, string> = {
  "ms3104-torsion": "MS3104 Getaran Mekanik",
  "ms3103-hx": "MS3103 Perpindahan Panas",
  "ms2203-sprinkler": "MS2203 Mekanika Fluida",
  "ee-wr90": "ET2202 Pandu Gelombang WR-90",
  "ee-stator": "EP3001 Stator 3 Fasa",
  "math-revolution": "MA1201 Benda Putar",
  "math-curl-div": "MA2021 Curl dan Divergensi",
  "math-double-integral": "MA1201 Integral Lipat Dua",
  "phys-collision": "FI1101 Tumbukan 3D",
  "phys-doppler": "FI1101 Efek Doppler",
  "phys-gauss-dipole": "FI1201 Dipol dan Hukum Gauss",
};
const colorbarNumber = new Intl.NumberFormat("id-ID", { maximumSignificantDigits: 4 });
const controlNumber = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 6 });

function MathLabel({ tex }: { tex: string }) {
  return <span aria-label={tex} dangerouslySetInnerHTML={{ __html: renderLabelTex(tex) }} />;
}

function ScientificText({ value }: { value: string }) {
  return splitScientificText(value).map((segment, index) => {
    if (segment.type === "math") {
      const label = <MathLabel tex={segment.value} />;
      return segment.display ? <span className="math-block" key={index}>{label}</span> : <span key={index}>{label}</span>;
    }
    if (segment.type === "code") return <code key={index}>{segment.value}</code>;
    return segment.value;
  });
}

function IconButton({ id, label, pressed, onClick, children }: {
  id?: string; label: string; pressed?: boolean; onClick: () => void; children: ReactNode;
}) {
  return (
    <button type="button" className="button icon-button" id={id} aria-label={label} aria-pressed={pressed}
      title={label} onClick={onClick}>
      {children}
    </button>
  );
}

function cameraOffset(camera: CampusCamera) {
  const [x, y, z] = camera.position;
  const [tx, ty, tz] = camera.target;
  return [x - tx, y - ty, z - tz] as const;
}

function ProductionProjection({ lab, state, phase, camera }: {
  lab: CampusLab; state: LabState; phase: number; camera: CampusCamera;
}) {
  const frame = useMemo(() => {
    const spec = lab.buildBaselineSpec(state, phase);
    const parameters = defaultSceneParameters(spec);
    const time = spec.animation?.min ?? 0;
    const model = resolveScene(spec, parameters, time);
    const plane = effectiveScenePlane(model, spec.view2d?.plane);
    return {
      geometry: buildSceneFrame(spec, model, parameters, time, { view: "3d", plane, display: "sliced" }),
      plane, axes: spec.showAxes !== false,
    };
  }, [lab, state, phase]);
  const scene = useMemo(() => {
    const [x, y, z] = cameraOffset(camera);
    const homeDistance = Math.hypot(...cameraOffset(lab.camera));
    // The SDK measures increasing depth away from the eye. Reversing the
    // offset gives that depth and the same screen up, but reverses screen X.
    return projectScene(frame.geometry, "3d", frame.plane, frame.axes, {
      yaw: Math.atan2(-x, -z),
      pitch: Math.atan2(-y, Math.hypot(x, z)),
      zoom: homeDistance / Math.hypot(x, y, z),
    });
  }, [frame, camera, lab]);
  const draw = (mark: typeof scene.drawing[number], index: number) => {
    const color = scenePaint(mark.paint);
    if (mark.kind === "face") return <polygon key={index} points={mark.points} fill={shadeScenePaint(mark.paint, mark.light)}
      fillOpacity={mark.opacity} stroke={color} strokeOpacity={mark.wire ? 0.45 : mark.opacity && mark.opacity < 0.5 ? 0 : 0.22}
      strokeWidth={mark.wire ? 0.85 : 0.45} strokeLinejoin="round" />;
    if (mark.kind === "ball") return <circle key={index} cx={mark.x} cy={mark.y} r={mark.radius} opacity={mark.opacity}
      fill={mark.shaded ? `url(#production-${mark.paint})` : color} stroke={shadeScenePaint(mark.paint, -0.28)} strokeWidth={0.85} />;
    return (
      <g key={index} opacity={mark.opacity}>
        <polyline points={mark.points} fill="none" stroke={color} strokeWidth={mark.width}
          strokeLinecap="round" strokeLinejoin="round" strokeDasharray={mark.dashed ? "5 4" : undefined} />
        {mark.arrow && <polygon points={mark.arrow} fill={color} />}
      </g>
    );
  };
  return (
    <svg className="production-svg" viewBox={`0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`} role="img" aria-label={`Phase 1 SVG, ${lab.title}`}>
      <defs>
        {colors.map(color => (
          <radialGradient key={color} id={`production-${color}`} cx="35%" cy="28%" r="78%">
            <stop offset="0" stopColor={shadeScenePaint(color, 0.72)} />
            <stop offset="0.46" stopColor={scenePaint(color)} />
            <stop offset="1" stopColor={shadeScenePaint(color, -0.42)} />
          </radialGradient>
        ))}
      </defs>
      <g transform={`translate(${SCENE_WIDTH} 0) scale(-1 1)`}>
        <g>{scene.grid.map(draw)}</g>
        <g>{scene.drawing.map(draw)}</g>
      </g>
      {scene.labels.map((label, index) => label.axis ? (
        <text key={index} x={SCENE_WIDTH - label.x} y={label.y} fill={scenePaint(label.paint)} stroke="var(--background)"
          strokeWidth={3} paintOrder="stroke" textAnchor="middle" fontSize={15} fontWeight={600}>
          {label.label}
        </text>
      ) : (
        <foreignObject key={index} x={SCENE_WIDTH - label.x - label.width / 2} y={label.y - SCENE_LABEL_TOP_OFFSET}
          width={label.width} height={label.height}>
          <div className="production-label"><span><ScientificText value={label.label} /></span></div>
        </foreignObject>
      ))}
    </svg>
  );
}

function Colorbar({ bar }: { bar: CampusColorbar }) {
  const ticks = bar.ticks?.length ? bar.ticks : [bar.min, bar.max];
  const gradient = colormapStops(bar.colormap).map(({ color, offset }) => `${color} ${offset * 100}%`).join(", ");
  return (
    <figure className="colorbar" aria-label={bar.label}>
      <figcaption>{bar.label}{bar.unit && <span> · {bar.unit}</span>}</figcaption>
      <div className="color-rail" style={{ backgroundImage: `linear-gradient(to right, ${gradient})` }} aria-hidden="true" />
      <div className="color-ticks">
        {ticks.map(tick => <span key={tick}>{colorbarNumber.format(tick)}</span>)}
      </div>
    </figure>
  );
}

function Control({ control, value, disabled, update }: {
  control: LabControl; value: number; disabled: boolean; update: (value: number) => void;
}) {
  const id = `control-${control.id}`;
  if (control.kind === "slider") {
    const formatted = control.format?.(value) ?? controlNumber.format(value);
    const output = control.unit && !formatted.endsWith(control.unit)
      ? `${formatted}${control.unit === "°" ? "" : " "}${control.unit}`
      : formatted;
    const range = control.max - control.min;
    const pct = range > 0 ? Math.min(100, Math.max(0, 100 * (value - control.min) / range)) : 0;
    return (
      <div className="control slider-control" data-disabled={disabled || undefined}>
        <div className="control-heading">
          <label htmlFor={id}>{control.label}</label>
          <output htmlFor={id}>{output}</output>
        </div>
        <input id={id} type="range" value={value} min={control.min} max={control.max} step={control.step}
          disabled={disabled} aria-valuetext={output} style={{ "--pct": `${pct}%` } as CSSProperties}
          onChange={event => update(event.currentTarget.valueAsNumber)} />
      </div>
    );
  }
  if (control.kind === "select") return (
    <div className="control" data-disabled={disabled || undefined}>
      <label htmlFor={id}>{control.label}</label>
      <div className="select-wrap">
        <select id={id} value={value} disabled={disabled} onChange={event => update(Number(event.currentTarget.value))}>
          {control.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </div>
    </div>
  );
  return (
    <label className="control toggle-chip" data-disabled={disabled || undefined}>
      <input id={id} type="checkbox" role="switch" checked={Boolean(value)} disabled={disabled}
        onChange={event => update(Number(event.currentTarget.checked))} />
      <span>{control.label}</span>
    </label>
  );
}

function WorkPanel({ lab, state, data, update }: {
  lab: CampusLab; state: LabState; data: CampusSceneData; update: (patch: LabState) => void;
}) {
  const toggles = lab.controls.filter(control => control.kind === "toggle");
  const renderControl = (control: LabControl) => (
    <Control key={control.id}
      control={lab.id === "math-revolution" && control.kind === "slider" && control.id === "activeSlice"
        ? { ...control, max: state.partitions }
        : control}
      value={state[control.id]}
      disabled={Boolean(control.disabledWhen?.(state))}
      update={value => update({ [control.id]: value })} />
  );
  return (
    <aside className="work-panel" aria-label="Kontrol dan pembacaan">
      <section aria-labelledby="controls-title">
        <h2 id="controls-title"><Orbit aria-hidden="true" /> Parameter</h2>
        <div className="controls">
          {lab.controls.filter(control => control.kind !== "toggle").map(renderControl)}
          {toggles.length > 0 && <div className="toggle-chips">{toggles.map(renderControl)}</div>}
        </div>
      </section>
      <section aria-labelledby="readouts-title">
        <h2 id="readouts-title">Pembacaan</h2>
        <dl id="readouts" className="readouts">
          {data.readouts.map(readout => (
            <div className="readout" key={readout.label} data-label={readout.label} data-tex={readout.tex} data-emphasis={readout.emphasis}>
              <dt>
                <ScientificText value={readout.label} />
                {readout.tex && <span className="readout-symbol"><MathLabel tex={readout.tex} /></span>}
              </dt>
              <dd><span data-value>{readout.value}</span>{readout.unit && <span className="readout-unit"> {readout.unit}</span>}</dd>
            </div>
          ))}
        </dl>
      </section>
      <figure className="linked-diagram">
        <h2>{data.linked2d.title}</h2>
        <div id="linked-2d" className="linked-figure" role="img" aria-label={data.linked2d.ariaLabel}
          dangerouslySetInnerHTML={{ __html: data.linked2d.svg }} />
        {data.linked2d.caption && <figcaption><ScientificText value={data.linked2d.caption} /></figcaption>}
      </figure>
    </aside>
  );
}

function Challenge({ lab }: { lab: CampusLab }) {
  const [selected, setSelected] = useState("");
  const [checked, setChecked] = useState(false);
  const correct = selected === lab.challenge.correctId;
  return (
    <section className="challenge" aria-labelledby="challenge-title">
      <div className="challenge-heading">
        <h2 id="challenge-title">Tantangan</h2>
        <span>{lab.sourceRef}</span>
      </div>
      <p className="authored"><ScientificText value={lab.prompt} /></p>
      <form onSubmit={event => { event.preventDefault(); if (selected) setChecked(true); }}>
        <fieldset>
          <legend><ScientificText value={lab.challenge.question} /></legend>
          <div className="choices">
            {lab.challenge.choices.map(choice => (
              <label key={choice.id}>
                <input type="radio" name="answer" value={choice.id} checked={selected === choice.id}
                  onChange={() => { setSelected(choice.id); setChecked(false); }} />
                <span><ScientificText value={choice.label} /></span>
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="button primary" disabled={!selected}>Periksa jawaban</button>
        <div className="feedback" role="status">
          {checked && (
            <div className="solution" data-correct={correct}>
              <strong>{correct ? "Jawaban benar" : "Jawaban belum tepat"}</strong>
              <p className="authored"><ScientificText value={lab.challenge.explanation} /></p>
            </div>
          )}
        </div>
      </form>
      <details>
        <summary>Model dan asumsi</summary>
        <p className="authored"><ScientificText value={lab.modelNotes} /></p>
      </details>
    </section>
  );
}

// The pool reads its SVG override on lease, retry, and data updates. Scope the
// manual preference to those calls so the independent failure hook still works.
function withRendererPreference<T>(useWebGL: boolean, action: () => T): T {
  if (useWebGL) return action();
  const forcedFailure = window.__CAMPUS_3D_FORCE_WEBGL_FAIL__;
  window.__CAMPUS_3D_FORCE_WEBGL_FAIL__ = true;
  try {
    return action();
  } finally {
    if (forcedFailure === undefined) delete window.__CAMPUS_3D_FORCE_WEBGL_FAIL__;
    else window.__CAMPUS_3D_FORCE_WEBGL_FAIL__ = forcedFailure;
  }
}

function LabWorkspace({
  lab, compare, theme, useWebGL, changeRenderer, showLegend, showLabels, toggleLegend, toggleLabels, attachDebug,
}: {
  lab: CampusLab; compare: boolean; theme: CampusTheme; useWebGL: boolean;
  changeRenderer: (next: CampusRenderMode) => void;
  showLegend: boolean; showLabels: boolean; toggleLegend: () => void; toggleLabels: () => void;
  attachDebug: (actions: Pick<DebugApp, "setState" | "orbitBy" | "getMode" | "getStats" | "getCameraState">) => void;
}) {
  const [state, setState] = useState(() => ({ ...lab.defaults }));
  const [phaseRad, setPhaseRad] = useState(0);
  const [playing, setPlaying] = useState(() => Boolean(lab.animation?.defaultPlaying && !prefersReducedMotion.matches));
  const [mode, setMode] = useState<CampusRenderMode>("svg");
  const [visible, setVisible] = useState(true);
  const [productionCamera, setProductionCamera] = useState(lab.camera);
  const stage = useRef<HTMLDivElement>(null);
  const lease = useRef<CampusRendererLease | null>(null);
  const renderedData = useRef<CampusSceneData | undefined>(undefined);
  const previousCamera = useRef<CampusCamera | undefined>(undefined);
  const data = useMemo(() => lab.sample(state, phaseRad), [lab, state, phaseRad]);
  const latest = useRef({ data, theme });

  useLayoutEffect(() => {
    latest.current = { data, theme };
  }, [data, theme]);

  useLayoutEffect(() => {
    // Hidden labels have no layout boxes. Reproject their measured sizes when they return.
    const current = lease.current;
    const camera = showLabels ? current?.getCameraState() : undefined;
    if (camera) current?.setCameraState(camera);
  }, [showLabels]);

  useLayoutEffect(() => {
    const current = withRendererPreference(useWebGL, () => campusRendererPool.lease(stage.current!, {
      ...latest.current, camera: lab.camera, ariaLabel: lab.title, onModeChange: setMode,
      onCameraChange: setProductionCamera,
    }));
    lease.current = current;
    renderedData.current = latest.current.data;
    if (previousCamera.current) current.setCameraState(previousCamera.current);
    return () => {
      previousCamera.current = current.getCameraState();
      current.release();
      lease.current = null;
    };
  }, [lab, useWebGL]);

  useLayoutEffect(() => {
    if (renderedData.current === data) return;
    withRendererPreference(useWebGL, () => lease.current?.update(data));
    renderedData.current = data;
  }, [data, useWebGL]);

  useLayoutEffect(() => {
    lease.current?.setTheme(theme);
  }, [theme]);

  useLayoutEffect(() => {
    lease.current?.setPanEnabled(!compare);
  }, [compare, lab, useWebGL]);

  useEffect(() => {
    if (!stage.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(stage.current);
    const stopForReducedMotion = (event: MediaQueryListEvent) => { if (event.matches) setPlaying(false); };
    prefersReducedMotion.addEventListener("change", stopForReducedMotion);
    return () => {
      observer.disconnect();
      prefersReducedMotion.removeEventListener("change", stopForReducedMotion);
    };
  }, []);

  useEffect(() => {
    if (!playing || !visible || !lab.animation) return;
    const { speedRadPerSec } = lab.animation;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min(now - previous, 120) / 1000;
      previous = now;
      if (!document.hidden) setPhaseRad(current => current + elapsed * speedRadPerSec);
    }, mode === "webgl" ? 1000 / 24 : 1000 / 12);
    return () => window.clearInterval(timer);
  }, [lab, mode, playing, visible]);

  function update(patch: LabState) {
    const values: LabState = {};
    let shouldResetPhase = false;
    for (const control of lab.controls) {
      if (Object.hasOwn(patch, control.id)) {
        if (control.resetsPhase) shouldResetPhase = true;
        if (control.kind === "select") {
          Object.assign(values, control.options.find(option => option.value === patch[control.id])?.values);
        }
      }
    }
    if (shouldResetPhase) setPhaseRad(0);
    setState(current => {
      const next = { ...current, ...values, ...patch };
      if (lab.id === "math-revolution") next.activeSlice = Math.min(next.activeSlice, next.partitions);
      return next;
    });
  }

  function orbitBy(yaw: number, pitch = 0) {
    lease.current?.orbitBy(yaw, pitch);
  }

  function orbitOnKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = 0.15;
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    orbitBy(...offset);
  }

  function reset() {
    lease.current?.reset();
    setPhaseRad(0);
  }

  function toggleRenderer() {
    if (mode === "webgl") changeRenderer("svg");
    else if (useWebGL) lease.current?.retryWebGL();
    else changeRenderer("webgl");
  }

  useLayoutEffect(() => {
    attachDebug({
      setState: update, orbitBy,
      getStats: () => lease.current?.getStats(),
      getCameraState: () => lease.current?.getCameraState(),
      getMode: () => lease.current?.getMode() ?? "svg",
    });
  });

  return (
    <main className="shell main" data-lab={lab.id}>
      <header className="intro">
        <div className="metadata">
          <span className="course-badge">{lab.courseCode}</span>
          <span>{lab.courseName}</span>
          <span className="discipline">{lab.discipline}</span>
        </div>
        <h1><ScientificText value={lab.title} /></h1>
        {lab.subtitle && <p><ScientificText value={lab.subtitle} /></p>}
      </header>
      <div className="workspace">
        <section className="viewer" aria-label="Visualisasi 3D">
          <div className="toolbar">
            <div className="transport">
              {lab.animation && (
                <IconButton label={playing ? "Jeda animasi" : "Putar animasi"} onClick={() => setPlaying(current => !current)}>
                  {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                </IconButton>
              )}
              <IconButton label="Orbit kiri" onClick={() => orbitBy(-0.24)}><RotateCcw aria-hidden="true" /></IconButton>
              <IconButton label="Orbit kanan" onClick={() => orbitBy(0.24)}><RotateCw aria-hidden="true" /></IconButton>
              <IconButton label="Atur ulang tampilan" onClick={reset}><Focus aria-hidden="true" /></IconButton>
              <IconButton id="legend-toggle" label={showLegend ? "Sembunyikan legenda" : "Tampilkan legenda"}
                pressed={showLegend} onClick={toggleLegend}><List aria-hidden="true" /></IconButton>
              <IconButton id="labels-toggle" label={showLabels ? "Sembunyikan label 3D" : "Tampilkan label 3D"}
                pressed={showLabels} onClick={toggleLabels}><Tag aria-hidden="true" /></IconButton>
            </div>
            <div className="renderer-actions">
              <span className="mode" id="renderer-mode" data-mode={mode} role="status">
                <span aria-hidden="true" />{mode === "webgl" ? "WebGL2 PBR" : "SVG Fallback"}
              </span>
              <button type="button" className="button renderer-button" id="renderer-toggle" onClick={toggleRenderer}>
                {mode === "webgl" ? "Gunakan SVG" : "Aktifkan WebGL"}
              </button>
            </div>
          </div>
          <div className="stages" data-compare={compare}>
            {compare && (
              <section className="stage-panel baseline" aria-labelledby="phase-one">
                <h2 id="phase-one">Phase 1 <span>SVG produksi</span></h2>
                <div className="viewport">
                  <ProductionProjection lab={lab} state={state} phase={phaseRad} camera={productionCamera} />
                </div>
              </section>
            )}
            <div className="stage-panel upgrade">
              {compare && <h2 id="phase-two">Phase 2 <span>{mode === "webgl" ? "Three.js PBR" : "SVG Fallback"}</span></h2>}
              <div className="viewport">
                <div id="stage" ref={stage} tabIndex={0} role="group" aria-label={`Model 3D, ${lab.title}`}
                  aria-describedby="orbit-help" data-hide-labels={!showLabels || undefined} onKeyDown={orbitOnKey} />
                {showLegend && data.colorbar && <Colorbar bar={data.colorbar} />}
              </div>
            </div>
          </div>
          <p className="sr-only" id="orbit-help">Gunakan tombol panah untuk mengorbit model 3D.</p>
          {showLegend && lab.legend.length > 0 && (
            <ul className="legend" aria-label="Legenda">
              {lab.legend.map(item => (
                <li key={item.label}><span style={{ backgroundColor: item.color }} aria-hidden="true" />
                  <ScientificText value={item.label} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <WorkPanel lab={lab} state={state} data={data} update={update} />
        <Challenge lab={lab} />
      </div>
    </main>
  );
}

function App() {
  const [lab, setLab] = useState(initialLab);
  const [theme, setTheme] = useState<CampusTheme>(() => prefersDark.matches ? "dark" : "light");
  const [compare, setCompare] = useState(new URLSearchParams(window.location.search).get("compare") === "1");
  const [useWebGL, setUseWebGL] = useState(!initialSvg);
  const [showLegend, setShowLegend] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const debug = useRef<Pick<DebugApp, "setState" | "orbitBy" | "getMode" | "getStats" | "getCameraState"> | null>(null);

  function selectLab(id: string) {
    const selected = campusLabs.find(entry => entry.id === id);
    if (!selected) return false;
    setLab(selected);
    return true;
  }

  function changeRenderer(next: CampusRenderMode) {
    setUseWebGL(next === "webgl");
  }

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useLayoutEffect(() => {
    window.__CAMPUS_APP__ = {
      selectLab: id => flushSync(() => selectLab(id)),
      setState: patch => flushSync(() => debug.current?.setState(patch)),
      setCompare: enabled => flushSync(() => setCompare(enabled)),
      setRenderer: renderer => flushSync(() => changeRenderer(renderer)),
      orbitBy: (yaw, pitch) => flushSync(() => debug.current?.orbitBy(yaw, pitch)),
      getMode: () => debug.current?.getMode() ?? "svg",
      getStats: () => debug.current?.getStats(),
      getCameraState: () => debug.current?.getCameraState(),
      triggerContextLoss: lost => window.__CAMPUS_3D_SIMULATE_CONTEXT_LOSS__?.(lost),
    };
    return () => { delete window.__CAMPUS_APP__; };
  }, []);

  return (
    <>
      <header className="site-header">
        <div className="shell header-content">
          <div className="brand">
            <span className="brand-mark"><Box aria-hidden="true" /></span>
            <strong>Zyx Campus <span>3D Lab</span></strong>
          </div>
          <div className="select-wrap lab-switcher">
            <label className="sr-only" htmlFor="lab-switcher">Pilih laboratorium</label>
            <FlaskConical aria-hidden="true" className="select-icon" />
            <select id="lab-switcher" value={lab.id} onChange={event => selectLab(event.currentTarget.value)}>
              {groups.map(discipline => (
                <optgroup key={discipline} label={discipline}>
                  {campusLabs.filter(entry => entry.discipline === discipline).map(entry => (
                    <option key={entry.id} value={entry.id}>{switcherLabels[entry.id] ?? `${entry.courseCode} ${entry.courseName}`}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <div className="header-actions">
            <button className="button compare-button" type="button" id="compare-toggle" aria-pressed={compare}
              aria-label="Bandingkan SVG" title="Bandingkan SVG"
              onClick={() => setCompare(current => !current)}>
              <Columns2 aria-hidden="true" /> <span>Bandingkan SVG</span>
            </button>
            <IconButton label={theme === "light" ? "Gunakan tema gelap" : "Gunakan tema terang"}
              onClick={() => setTheme(current => current === "light" ? "dark" : "light")}>
              {theme === "light" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </IconButton>
          </div>
        </div>
      </header>
      <LabWorkspace key={lab.id} {...{ lab, compare, theme, useWebGL, changeRenderer, showLegend, showLabels }}
        toggleLegend={() => setShowLegend(current => !current)}
        toggleLabels={() => setShowLabels(current => !current)}
        attachDebug={actions => { debug.current = actions; }} />
    </>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
