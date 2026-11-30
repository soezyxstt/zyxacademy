import katex from "@/lib/math/katex";
import { splitScientificText } from "@/lib/math/text-segments";
import { scientificNumberToLatex } from "@/lib/math/scientific-format";
import { compileSafeExpression, safeExpressionToLatex } from "@/lib/zyra/canvas/expression";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas/contracts";
import { parseSafeLearningUiSpec, scene3dSpecSchema } from "@/lib/assessment-ui-sdk/validated-spec";
import {
  buildDiskPartition, buildDiskPartitionProfile, DISK_SAMPLE_LABEL, formatDiskNumberLatex, getDiskTeachingInitialSlice,
} from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import type { AssessmentUiBlock } from "@/lib/assessment-ui-sdk/schema";
import { kinematicsSimSpecSchema, staticsSimSpecSchema, thermoSimSpecSchema, vibrationSimSpecSchema } from "@/lib/assessment-ui-sdk/engineering-sim-schema";
import { solveStaticsBeam, solveThermoCycle } from "@/lib/assessment-ui-sdk/statics-thermo-solver";

const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const math = (latex: string) => katex.renderToString(latex, { throwOnError: true, trust: false, output: "htmlAndMathml" });
const prose = (value: string) => splitScientificText(value).map(segment => segment.type === "math" ? math(segment.value) : escape(segment.value)).join("");
const number = (value: number) => {
  if (!Number.isFinite(value)) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
  return math(scientificNumberToLatex(value));
};
const svg = (content: string, height = 250) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 ${height}" role="img" style="width:100%;height:auto">${content}</svg>`;
const label = (x: number, y: number, text: string, width = 140) => `<foreignObject x="${x}" y="${y}" width="${width}" height="48"><div xmlns="http://www.w3.org/1999/xhtml" style="font-size:17px;line-height:1.4;text-align:center">${prose(text)}</div></foreignObject>`;
const table = (headers: string[], rows: Array<Array<string | number>>) => `<table class="diktat-table"><thead><tr>${headers.map(header => `<th>${prose(header)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${typeof cell === "number" ? number(cell) : prose(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

type Vec3 = [number, number, number];
type Line3 = { from: Vec3; to: Vec3; arrow?: boolean; label?: string };
const ring = (axis: "x" | "y" | "z", center: Vec3, axial: number, radius: number, angle: number): Vec3 => {
  const a = radius * Math.cos(angle), b = radius * Math.sin(angle);
  return axis === "x" ? [center[0] + axial, center[1] + a, center[2] + b]
    : axis === "y" ? [center[0] + a, center[1] + axial, center[2] + b]
      : [center[0] + a, center[1] + b, center[2] + axial];
};

/** Bounded wireframe at the same default viewing angles, without browser/GPU state. */
export function renderLearningUiScene3d(input: unknown): string {
  const spec = scene3dSpecSchema.parse(input);
  if (spec.revolution?.diskTeaching) {
    const rev = spec.revolution, options = spec.revolution.diskTeaching;
    const fn = compileSafeExpression(rev.fn, { variables: ["x", "y", "t"] });
    const evaluate = (x: number) => fn.evaluate({ x, y: x, t: x });
    const count = rev.slices ?? 8;
    const partition = buildDiskPartition(rev.range, count, options.sampleRule, evaluate);
    if (!partition) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
    const active = partition.slices[getDiskTeachingInitialSlice(count, options) - 1];
    const profile = buildDiskPartitionProfile(rev.range, partition.slices, active, evaluate);
    if (!profile) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
    const { x0, x1, y, widthLeft, widthRight, sampleX, sampleY, boundaries, points } = profile;
    const n = formatDiskNumberLatex;
    const ticks = boundaries.map(x => `<path d="M${x} ${y - 2}V${y + 4}" stroke="#334155"/>`).join("");
    const r = Math.max(2, (y - sampleY) * 0.49);
    const diskSketch = active.radius > 0 ? `<g fill="#e7ca98" stroke="#755024" stroke-width="1.35">
      <path d="M374 ${56 - r}H399V${56 + r}H374Z"/>
      <ellipse cx="374" cy="56" rx="8" ry="${r}"/>
      <ellipse cx="399" cy="56" rx="8" ry="${r}" fill="#fbefd9"/>
      <path d="M399 56V${56 - r}" stroke-dasharray="3 2"/><circle cx="399" cy="56" r="1.7"/>
      </g>` : `<path d="M374 56H399" stroke="#755024" stroke-dasharray="3 2"/>`;
    const diagram = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 438 104" role="img" aria-label="Profil, partisi dan radius cakram terpilih" style="width:100%;max-width:135mm;height:auto">
      <polygon points="${x0},${y} ${points} ${x1},${y}" fill="#edf4fc"/>
      <rect x="${widthLeft}" y="22" width="${widthRight - widthLeft}" height="${y - 22}" fill="#e7ca98" fill-opacity=".42"/>
      <path d="M${x0} 17V${y}H${x1 + 12}" fill="none" stroke="#334155" stroke-width="1.3"/>
      ${ticks}<polyline points="${points}" fill="none" stroke="#164e87" stroke-width="1.6"/>
      <path d="M${sampleX} ${y}V${sampleY}" stroke="#202938" stroke-width="1.4" stroke-dasharray="3 2"/>
      <circle cx="${sampleX}" cy="${sampleY}" r="3" fill="#202938"/>
      <text x="333" y="91" fill="#202938" font-size="9">x</text>
      ${diskSketch}<text x="388" y="98" text-anchor="middle" fill="#202938" font-size="10">Cakram ke-${active.index}</text>
      </svg>`;
    return diagram
      + `<p>${prose(`Contoh tampilan awal: $${count}$ cakram, sampel ${DISK_SAMPLE_LABEL[options.sampleRule].toLowerCase()}. Arsiran menandai cakram ke-$${active.index}$ pada $[${n(active.from)};\\,${n(active.to)}]$.`)}</p>`
      + `<p>${math(`\\Delta x\\approx${n(partition.dx)},\\quad x_i\\approx${n(active.sample)},\\quad r_i\\approx${n(active.radius)}`)}.</p>`
      + `<p>${prose(`Volume cakram ini $\\approx${n(active.volume)}$; hingga cakram ini $\\approx${n(active.partialSum)}$; jumlah keseluruhan $\\approx${n(partition.sum)}$. Nilai desimal dibulatkan; jumlah berhingga adalah taksiran.`)}</p>`;
  }
  const lines: Line3[] = [...spec.segments ?? [], ...(spec.vectors ?? []).map(vector => ({ ...vector, arrow: true }))];
  const points = spec.points ?? [];
  const annotations: string[] = [];
  const addRing = (axis: "x" | "y" | "z", center: Vec3, axial: number, radius: number) => {
    for (let i = 0; i < 28; i++) lines.push({ from: ring(axis, center, axial, radius, i / 28 * 2 * Math.PI), to: ring(axis, center, axial, radius, (i + 1) / 28 * 2 * Math.PI) });
  };
  const objects = [...(spec.revolution ? [{ ...spec.revolution, type: "revolution" as const }] : []), ...spec.objects ?? [], ...(spec.surface ? [{ ...spec.surface, type: "surface" as const }] : [])];
  const initialSlices = objects.find(object => object.type === "revolution")?.slices ?? 8;
  const planar = !objects.length && [...lines.flatMap(line => [line.from, line.to]), ...points.map(point => point.position)].every(([, , z]) => Math.abs(z) < 1e-6);
  for (const object of objects) {
    if (object.label) annotations.push(object.label);
    if (object.type === "box") {
      const corners: Vec3[] = Array.from({ length: 8 }, (_, i) => object.center.map((c, axis) => c + ((i >> axis) & 1 ? 1 : -1) * object.size[axis] / 2) as Vec3);
      for (let i = 0; i < 8; i++) for (let axis = 0; axis < 3; axis++) if (!(i & (1 << axis))) lines.push({ from: corners[i], to: corners[i | (1 << axis)] });
      annotations.push(`$(${object.size.map(scientificNumberToLatex).join(",")})$`);
    } else if (object.type === "cylinder") {
      const axis = object.axis ?? "y", r2 = object.topRadius ?? object.radius;
      addRing(axis, object.center, -object.height / 2, object.radius);
      addRing(axis, object.center, object.height / 2, r2);
      for (let i = 0; i < 8; i++) lines.push({ from: ring(axis, object.center, -object.height / 2, object.radius, i * Math.PI / 4), to: ring(axis, object.center, object.height / 2, r2, i * Math.PI / 4) });
      annotations.push(`$r=${scientificNumberToLatex(object.radius)},\\ h=${scientificNumberToLatex(object.height)}$`);
    } else if (object.type === "revolution") {
      const fn = compileSafeExpression(object.fn, { variables: ["x", "y", "t"] });
      const inner = object.innerFn ? compileSafeExpression(object.innerFn, { variables: ["x", "y", "t"] }) : null;
      const slices = initialSlices;
      annotations.push(`$f(${object.axis})=${safeExpressionToLatex(object.fn, ["x", "y", "t"])}$`);
      if (object.innerFn) annotations.push(`$g(${object.axis})=${safeExpressionToLatex(object.innerFn, ["x", "y", "t"])}$`);
      annotations.push(`$n=${slices}$`);
      if (object.method === "shell") {
        for (let i = 0; i < slices; i++) {
          const r = object.range[0] + (object.range[1] - object.range[0]) * (i + 0.5) / slices;
          const outer = Math.abs(fn.evaluate({ x: r, y: r, t: r }));
          const hole = inner ? Math.abs(inner.evaluate({ x: r, y: r, t: r })) : 0;
          if (!Number.isFinite(outer) || !Number.isFinite(hole) || hole > outer) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
          addRing(object.axis, [0, 0, 0], hole, Math.abs(r));
          addRing(object.axis, [0, 0, 0], outer, Math.abs(r));
          for (let side = 0; side < 8; side++) lines.push({ from: ring(object.axis, [0, 0, 0], hole, Math.abs(r), side * Math.PI / 4), to: ring(object.axis, [0, 0, 0], outer, Math.abs(r), side * Math.PI / 4) });
        }
        annotations.push(`$${scientificNumberToLatex(object.range[0])}\\le r\\le ${scientificNumberToLatex(object.range[1])}$`);
        continue;
      }
      // Match the live viewer's initial sliced model, including midpoint radii.
      const span = (object.range[1] - object.range[0]) / slices;
      for (let i = 0; i < slices; i++) {
        const x = object.range[0] + span * (i + 0.5);
        const x0 = object.range[0] + span * (i + 0.06), x1 = object.range[0] + span * (i + 0.94);
        const outer = Math.abs(fn.evaluate({ x, y: x, t: x }));
        const hole = inner ? Math.abs(inner.evaluate({ x, y: x, t: x })) : 0;
        if (!Number.isFinite(outer) || !Number.isFinite(hole) || hole > outer) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
        for (const radius of hole ? [outer, hole] : [outer]) {
          addRing(object.axis, [0, 0, 0], x0, radius);
          addRing(object.axis, [0, 0, 0], x1, radius);
          for (let side = 0; side < 8; side++) lines.push({ from: ring(object.axis, [0, 0, 0], x0, radius, side * Math.PI / 4), to: ring(object.axis, [0, 0, 0], x1, radius, side * Math.PI / 4) });
        }
      }
      annotations.push(`$${scientificNumberToLatex(object.range[0])}\\le ${object.axis}\\le ${scientificNumberToLatex(object.range[1])}$`);
    } else {
      const fn = compileSafeExpression(object.fn, { variables: ["x", "y"] }), steps = object.steps ?? 10;
      const point = (i: number, j: number): Vec3 => {
        const x = object.xRange[0] + (object.xRange[1] - object.xRange[0]) * i / steps;
        const y = object.yRange[0] + (object.yRange[1] - object.yRange[0]) * j / steps;
        return [x, y, fn.evaluate({ x, y })];
      };
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
        if (i < steps) lines.push({ from: point(i, j), to: point(i + 1, j) });
        if (j < steps) lines.push({ from: point(i, j), to: point(i, j + 1) });
      }
      annotations.push(`$z=${safeExpressionToLatex(object.fn, ["x", "y"])}$`);
      annotations.push(`$${scientificNumberToLatex(object.xRange[0])}\\le x\\le ${scientificNumberToLatex(object.xRange[1])},\\quad ${scientificNumberToLatex(object.yRange[0])}\\le y\\le ${scientificNumberToLatex(object.yRange[1])}$`);
    }
  }
  if (spec.showAxes !== false) {
    lines.push({ from: [0, 0, 0], to: [1, 0, 0], label: "$x$", arrow: true }, { from: [0, 0, 0], to: [0, 1, 0], label: "$y$", arrow: true }, { from: [0, 0, 0], to: [0, 0, 1], label: "$z$", arrow: true });
  }
  const coordinates = [...lines.flatMap(line => [line.from, line.to]), ...points.map(point => point.position)];
  const maxExtent = Math.max(1, ...coordinates.flatMap(point => point.map(Math.abs)));
  const yaw = planar ? 0 : 0.62, pitch = planar ? 0 : 0.38;
  const project = ([x, y, z]: Vec3) => {
    const horizontal = x * Math.cos(yaw) - z * Math.sin(yaw);
    const depth = x * Math.sin(yaw) + z * Math.cos(yaw);
    const vertical = y * Math.cos(pitch) - depth * Math.sin(pitch);
    const perspective = 1 / (1 + (y * Math.sin(pitch) + depth * Math.cos(pitch)) / (maxExtent * 6));
    return { x: horizontal * perspective, y: vertical * perspective };
  };
  const projected = coordinates.map(project);
  if (!projected.length || projected.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
  const xmin = Math.min(...projected.map(point => point.x)), xmax = Math.max(...projected.map(point => point.x));
  const ymin = Math.min(...projected.map(point => point.y)), ymax = Math.max(...projected.map(point => point.y));
  const scale = Math.min(390 / Math.max(1, xmax - xmin), 210 / Math.max(1, ymax - ymin));
  const position = (v: Vec3) => { const p = project(v); return { x: 280 + (p.x - (xmin + xmax) / 2) * scale, y: 135 - (p.y - (ymin + ymax) / 2) * scale }; };
  const drawing = lines.map(line => {
    const a = position(line.from), b = position(line.to);
    let markup = `<path d="M${a.x} ${a.y}L${b.x} ${b.y}" fill="none" stroke="#164e87" stroke-width="1.2"/>`;
    if (line.arrow) {
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      markup += `<path d="M${b.x - 7 * Math.cos(angle - 0.4)} ${b.y - 7 * Math.sin(angle - 0.4)}L${b.x} ${b.y}L${b.x - 7 * Math.cos(angle + 0.4)} ${b.y - 7 * Math.sin(angle + 0.4)}" fill="none" stroke="#164e87"/>`;
    }
    return markup + (line.label ? label(Math.min(420, Math.max(0, b.x - 70)), Math.min(265, b.y + 4), line.label) : "");
  }).join("") + points.map(point => { const p = position(point.position); return `<circle cx="${p.x}" cy="${p.y}" r="3" fill="#164e87"/>${point.label ? label(Math.min(420, Math.max(0, p.x - 70)), Math.min(265, p.y + 4), point.label) : ""}`; }).join("");
  return svg(drawing, 310) + annotations.map(text => `<p>${prose(text)}</p>`).join("") + `<p>${prose(spec.summary)}</p>`;
}

function renderInitialKinematics(input: unknown) {
  const spec = kinematicsSimSpecSchema.parse(input);
  const extent = Math.max(1, ...spec.bodies.flatMap(body => [Math.abs(body.x) + Math.max(body.radius, body.width ?? 0), Math.abs(body.y) + Math.max(body.radius, body.height ?? 0)]));
  const scale = 90 / extent;
  const positions = new Map(spec.bodies.map(body => [body.id, { x: 280 + body.x * scale, y: 120 - body.y * scale }]));
  const joints = (spec.joints ?? []).map(joint => { const a = positions.get(joint.bodyA)!, b = positions.get(joint.bodyB)!; return `<path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#64748b" stroke-dasharray="4 3"/>`; }).join("");
  const bodies = spec.bodies.map(body => {
    const p = positions.get(body.id)!;
    const shape = body.shape === "box" ? `<rect x="${p.x - (body.width ?? 1) * scale / 2}" y="${p.y - (body.height ?? 1) * scale / 2}" width="${(body.width ?? 1) * scale}" height="${(body.height ?? 1) * scale}" fill="#e2e8f0" stroke="#164e87"/>` : `<circle cx="${p.x}" cy="${p.y}" r="${body.radius * scale}" fill="#e2e8f0" stroke="#164e87"/>`;
    return shape + label(Math.min(420, Math.max(0, p.x - 70)), Math.min(195, p.y + body.radius * scale + 3), body.label ?? body.id);
  }).join("");
  const bodyDetails = spec.bodies.map(body => `<p>${prose(body.label ?? body.id)}: ${body.shape === "box" ? math(`w=${scientificNumberToLatex(body.width ?? 1)},\\ h=${scientificNumberToLatex(body.height ?? 1)}\\,\\mathrm{m}`) : math(`r=${scientificNumberToLatex(body.radius)}\\,\\mathrm{m}`)}; ${math(`e=${scientificNumberToLatex(body.restitution)}`)}${body.vxAfter !== undefined || body.vyAfter !== undefined ? `; ${math(`(v_{x,\\mathrm{after}},v_{y,\\mathrm{after}})=(${scientificNumberToLatex(body.vxAfter ?? body.vx)},${scientificNumberToLatex(body.vyAfter ?? body.vy)})\\,\\mathrm{m/s}`)}` : ""}.</p>`).join("");
  const jointDetails = (spec.joints ?? []).map(joint => {
    const a = spec.bodies.find(body => body.id === joint.bodyA)!, b = spec.bodies.find(body => body.id === joint.bodyB)!;
    const data = joint.type === "distance"
      ? `$L=${scientificNumberToLatex(joint.length ?? Math.hypot(a.x - b.x, a.y - b.y))}\\,\\mathrm{m},\\quad f=${scientificNumberToLatex(joint.frequencyHz ?? 0)}\\,\\mathrm{Hz},\\quad\\zeta=${scientificNumberToLatex(joint.dampingRatio ?? 0)}$`
      : `$(x_a,y_a)=(${scientificNumberToLatex(joint.anchorX ?? a.x)},${scientificNumberToLatex(joint.anchorY ?? a.y)})\\,\\mathrm{m}$`;
    return `<p>${prose(`${joint.type}: ${a.label ?? a.id} ke ${b.label ?? b.id}. ${data}`)}</p>`;
  }).join("");
  return svg(joints + bodies) + `<p>${prose("Keadaan awal $t=0$.")} ${prose(spec.summary ?? "")}</p>`
    + table(["Benda", "$m$ (kg)", "$x_0$ (m)", "$y_0$ (m)", "$v_{x0}$ (m/s)", "$v_{y0}$ (m/s)"], spec.bodies.map(body => [body.label ?? body.id, body.mass, body.x, body.y, body.vx, body.vy]))
    + `<p>${math(`(g_x,g_y)=(${spec.gravity.map(scientificNumberToLatex).join(",")})\\,\\mathrm{m/s^2}`)}</p>` + bodyDetails + jointDetails;
}

function renderInitialVibration(input: unknown) {
  const spec = vibrationSimSpecSchema.parse(input);
  const spring = (x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy) || 1;
    const path = Array.from({ length: 13 }, (_, i) => {
      const offset = i === 0 || i === 12 ? 0 : i % 2 ? 5 : -5;
      return `${i ? "L" : "M"}${x1 + dx * i / 12 - dy / length * offset} ${y1 + dy * i / 12 + dx / length * offset}`;
    }).join(" ");
    return `<path d="${path}" fill="none" stroke="#164e87" stroke-width="1.5"/>`;
  };
  const damper = (x1: number, y1: number, x2: number, y2: number) => {
    const length = Math.hypot(x2 - x1, y2 - y1), mid = length / 2;
    return `<g transform="translate(${x1} ${y1}) rotate(${Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI})"><path d="M0 0H${mid - 10}m10 0H${length}M${mid - 10} -8h20v16h-20zM${mid} -6v12" fill="none" stroke="#334155"/></g>`;
  };
  const attachmentRatio = (position: number) => Math.max(0, Math.min(1, position <= 1.0001 ? position : position / spec.length));
  let diagram: string;
  if (spec.model === "swinging_bar") {
    const ratio = attachmentRatio(spec.pivotPosition);
    const theta = Math.max(-0.55, Math.min(0.55, spec.initialDisplacement));
    const py = 220 - ratio * 180;
    const point = (r: number) => ({ x: 280 + (r - ratio) * 180 * Math.sin(theta), y: py - (r - ratio) * 180 * Math.cos(theta) });
    const a = point(0), b = point(1);
    diagram = `<path d="M280 30V230" stroke="#cbd5e1" stroke-dasharray="4 4"/><path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#164e87" stroke-width="7"/><path d="M280 ${py}l-10 18h20z" fill="#e2e8f0" stroke="#164e87"/>`;
    for (const [i, item] of (spec.springs?.length ? spec.springs : [{ position: 1, k: spec.stiffness, side: "right", label: "$k$" }]).entries()) {
      const attachment = attachmentRatio(item.position), p = point(attachment), wallY = 220 - attachment * 180;
      const wall = item.side === "left" ? 90 : 470;
      diagram += `<path d="M${wall} ${wallY - 15}v30" stroke="#334155" stroke-width="3"/>` + spring(wall, wallY, p.x, p.y) + label((wall + p.x) / 2 - 70, wallY - 32, item.label ?? `$k_${i + 1}$`);
    }
    for (const [i, item] of (spec.dampers?.length ? spec.dampers : spec.damping > 0 ? [{ position: 1, c: spec.damping, side: "left", label: "$c$" }] : []).entries()) {
      const attachment = attachmentRatio(item.position), p = point(attachment), wallY = 220 - attachment * 180;
      const wall = item.side === "left" ? 90 : 470;
      diagram += `<path d="M${wall} ${wallY - 15}v30" stroke="#334155" stroke-width="3"/>` + damper(wall, wallY, p.x, p.y) + label((wall + p.x) / 2 - 70, wallY + 10, item.label ?? `$c_${i + 1}$`);
    }
    diagram += label(210, 230, `$\\theta_0=${scientificNumberToLatex(spec.initialDisplacement)}$`);
  } else {
    const two = spec.model === "two_dof_mass", x1 = (two ? 220 : 320) + Math.max(-45, Math.min(45, spec.initialDisplacement * 60)), x2 = 390 + Math.max(-45, Math.min(45, (spec.initialDisplacement2 ?? 0) * 60));
    diagram = `<path d="M70 50V180H500" fill="none" stroke="#64748b" stroke-width="3"/>` + spring(70, 100, x1 - 30, 100) + label(90, 60, two ? "$k_1$" : "$k$") + `<rect x="${x1 - 30}" y="80" width="60" height="60" fill="#e2e8f0" stroke="#164e87"/>` + label(x1 - 70, 95, two ? "$m_1$" : "$m$");
    if (two) diagram += spring(x1 + 30, 100, x2 - 30, 100) + label(235, 60, "$k_2$") + `<rect x="${x2 - 30}" y="80" width="60" height="60" fill="#e2e8f0" stroke="#164e87"/>` + label(x2 - 70, 95, "$m_2$");
    if (two && spec.stiffness3) diagram += spring(x2 + 30, 100, 510, 100) + `<path d="M510 50V180" stroke="#64748b" stroke-width="3"/>` + label(420, 60, "$k_3$");
    if (spec.damping > 0) diagram += damper(70, 130, x1 - 30, 130) + label(80, 145, two ? "$c_1$" : "$c$");
    if (two && (spec.damping2 ?? spec.damping * 0.5) > 0) diagram += damper(x1 + 30, 130, x2 - 30, 130) + label((x1 + x2) / 2 - 70, 145, "$c_2$");
    if (two && (spec.damping3 ?? 0) > 0) diagram += damper(x2 + 30, 130, 510, 130) + label(420, 145, "$c_3$");
  }
  const bar = spec.model === "swinging_bar", two = spec.model === "two_dof_mass";
  const rows: Array<Array<string | number>> = [[two ? "$m_1$" : "$m$", spec.mass, "kg"], ["$q_0$", spec.initialDisplacement, bar ? "rad" : "m"], ["$\\dot q_0$", spec.initialVelocity, bar ? "rad/s" : "m/s"], ["$F_0$", spec.forcingAmplitude, bar ? "N m" : "N"], ["$\\omega_F$", spec.forcingFrequency, "rad/s"]];
  if (!bar) rows.push([two ? "$k_1$" : "$k$", spec.stiffness, "N/m"], [two ? "$c_1$" : "$c$", spec.damping, "N s/m"]);
  if (two) rows.push(["$m_2$", spec.mass2 ?? spec.mass, "kg"], ["$k_2$", spec.stiffness2 ?? spec.stiffness, "N/m"], ["$k_3$", spec.stiffness3 ?? 0, "N/m"], ["$c_2$", spec.damping2 ?? spec.damping * 0.5, "N s/m"], ["$c_3$", spec.damping3 ?? 0, "N s/m"], ["$q_{20}$", spec.initialDisplacement2 ?? 0, "m"], ["$\\dot q_{20}$", spec.initialVelocity2 ?? 0, "m/s"]);
  let attachments = "";
  if (bar) {
    rows.push(["$L$", spec.length, "m"], ["Posisi poros", attachmentRatio(spec.pivotPosition) * spec.length, "m"], ["$g$", spec.includeGravity ? spec.gravity : 0, "m/s²"]);
    const springs = spec.springs?.length ? spec.springs : [{ position: 1, k: spec.stiffness, label: "$k$", side: "right" }];
    const dampers = spec.dampers?.length ? spec.dampers : spec.damping > 0 ? [{ position: 1, c: spec.damping, label: "$c$", side: "left" }] : [];
    attachments = table(["Elemen", "Posisi (m)", "Sisi", "Nilai", "Satuan"], [...springs.map((item, index) => [item.label ?? `$k_${index + 1}$`, attachmentRatio(item.position) * spec.length, item.side === "left" ? "kiri" : "kanan", item.k, "N/m"]), ...dampers.map((item, index) => [item.label ?? `$c_${index + 1}$`, attachmentRatio(item.position) * spec.length, item.side === "left" ? "kiri" : "kanan", item.c, "N s/m"])]);
  }
  return svg(diagram, 280) + `<p>${prose("Skema sistem dan keadaan awal $t=0$.")} ${prose(spec.summary ?? "")}</p>` + table(["Besaran", "Nilai awal", "Satuan"], rows) + attachments;
}

function renderStatics(input: unknown) {
  const spec = staticsSimSpecSchema.parse(input), result = solveStaticsBeam(spec);
  const x = (value: number) => 50 + value / spec.beamLength * 460;
  const arrow = (position: number, magnitude: number) => `<path d="M${position} ${magnitude >= 0 ? 40 : 90}V${magnitude >= 0 ? 90 : 40}l-5 ${magnitude >= 0 ? -8 : 8}m5 ${magnitude >= 0 ? 8 : -8} 5 ${magnitude >= 0 ? -8 : 8}" stroke="#af4510" fill="none"/>`;
  const loads = spec.loads.map(load => {
    const position = x(load.x);
    const drawing = load.type === "moment" ? `<path d="M${position - 20} 82a25 25 0 1 ${load.magnitude >= 0 ? 1 : 0} 40 0" stroke="#af4510" fill="none"/>` + label(position - 70, 40, load.magnitude >= 0 ? "$\\circlearrowleft$" : "$\\circlearrowright$")
      : load.type === "distributed" ? Array.from({ length: 7 }, (_, i) => arrow(position + (x(load.xEnd!) - position) * i / 6, load.magnitude)).join("") + `<path d="M${position} 40H${x(load.xEnd!)}" stroke="#af4510"/>` : arrow(position, load.magnitude);
    return drawing + label(Math.max(0, Math.min(420, position - 70)), 0, load.label ?? `$${scientificNumberToLatex(load.magnitude)}$`);
  }).join("");
  const supports = result.reactions.map(reaction => (reaction.type === "fixed" ? `<path d="M${x(reaction.x)} 80v60" stroke="#334155" stroke-width="6"/>` : `<path d="M${x(reaction.x)} 100l-12 20h24z" fill="#e2e8f0" stroke="#164e87"/>${reaction.type === "roller" ? `<circle cx="${x(reaction.x) - 7}" cy="124" r="3" fill="none" stroke="#164e87"/><circle cx="${x(reaction.x) + 7}" cy="124" r="3" fill="none" stroke="#164e87"/>` : ""}`) + label(Math.max(0, Math.min(420, x(reaction.x) - 70)), 130, reaction.label)).join("");
  return svg(`<path d="M50 100H510" stroke="#164e87" stroke-width="4"/>${loads}${supports}`, 190)
    + `<p>${prose(`$L=${scientificNumberToLatex(spec.beamLength)}$ ${spec.unitLength}. ${spec.summary ?? ""}`)}</p>`
    + table(["Beban", `$x$ (${spec.unitLength})`, `$x_{\\mathrm{akhir}}$ (${spec.unitLength})`, "Nilai", "Satuan"], spec.loads.map(load => [load.label ?? load.type, load.x, load.type === "distributed" ? load.xEnd! : "", load.magnitude, load.type === "distributed" ? `${spec.unitForce}/${spec.unitLength}` : load.type === "moment" ? `${spec.unitForce} ${spec.unitLength}` : spec.unitForce]))
    + table(["Tumpuan", `$x$ (${spec.unitLength})`, `$R_y$ (${spec.unitForce})`, `$M$ (${spec.unitForce} ${spec.unitLength})`], result.reactions.map(reaction => [reaction.label, reaction.x, reaction.ry, reaction.ma ?? 0]));
}

function renderThermo(input: unknown) {
  const spec = thermoSimSpecSchema.parse(input), result = solveThermoCycle(spec);
  const dx = Math.max(1e-6, result.maxV - result.minV), dy = Math.max(1e-6, result.maxP - result.minP);
  const px = (v: number) => 80 + (v - result.minV) / dx * 390, py = (p: number) => 210 - (p - result.minP) / dy * 170;
  if (result.curve.some(point => !Number.isFinite(point.P) || !Number.isFinite(point.V)) || !Number.isFinite(result.workNet)) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
  const path = result.curve.map((p, i) => `${i && result.curve[i - 1].processIndex === p.processIndex ? "L" : "M"}${px(p.V)} ${py(p.P)}`).join(" ");
  return svg(`<path d="M80 30V210H490" stroke="#64748b" fill="none"/><path d="${path}" stroke="#164e87" stroke-width="2" fill="none"/>${label(200, 220, `$V$ (${spec.unitV})`)}${label(0, 0, `$P$ (${spec.unitP})`)}${spec.states.map(state => label(Math.max(0, Math.min(420, px(state.V) - 70)), Math.max(5, py(state.P) - 25), state.label ?? state.id)).join("")}`, 275)
    + table(["Keadaan", `$P$ (${spec.unitP})`, `$V$ (${spec.unitV})`, "$T$ (K)"], spec.states.map(state => [state.label ?? state.id, state.P, state.V, state.T ?? ""]))
    + table(["Dari", "Ke", "Proses", "$\\gamma$", "Kalor"], spec.processes.map(process => [spec.states.find(state => state.id === process.from)!.label ?? process.from, spec.states.find(state => state.id === process.to)!.label ?? process.to, process.label ?? process.type, process.type === "adiabatic" ? process.gamma : "", process.qDirection]))
    + `<p>${prose(`$W=${scientificNumberToLatex(result.workNet)}$ ${spec.unitP} ${spec.unitV}. ${spec.summary ?? ""}`)}</p>`;
}

/** No interactive controls or network assets enter the canonical PDF. All disclosures expand. */
export function renderLearningUiStatic(input: unknown, options: { renderCanvas: (canvas: CanvasSpec, title: string) => string; renderMarkdown?: (markdown: string) => string }): string {
  const spec = parseSafeLearningUiSpec(input);
  if (!spec) throw new Error("LEARNING_UI_PRINT_SPEC_INVALID");
  const markdown = options.renderMarkdown ?? ((text: string) => `<p>${prose(text).replaceAll("\n", "<br/>")}</p>`);
  const render = (block: AssessmentUiBlock): string => {
    const heading = "title" in block && block.title ? `<h4>${prose(block.title)}</h4>` : "";
    let body: string;
    if (block.type === "markdown" || block.type === "callout") body = markdown(block.content);
    else if (block.type === "formula_card") body = `<div class="formula-display">${math(block.latex)}</div>${block.note ? markdown(block.note) : ""}`;
    else if (block.type === "collapsible") body = block.blocks.map(render).join("");
    else if (block.type === "steps") body = block.steps.map((step, i) => `<section><h4>${i + 1}. ${prose(step.title)}</h4>${step.summary ? markdown(step.summary) : ""}${step.blocks.map(render).join("")}</section>`).join("");
    else if (block.type === "scene_3d") body = renderLearningUiScene3d(block.spec);
    else if (block.type === "graph" || (block.type === "interactive_visual" && block.kind === "canvas")) {
      const result = validateCanvasSpec(block.spec);
      if (!result.isValid || !result.spec) throw new Error("LEARNING_UI_PRINT_CANVAS_INVALID");
      // Keep accepted authored units and annotations; the validator's legacy normalizer
      // drops some optional CanvasSpec fields that remain part of the print contract.
      const canvas = CanvasSpecSchema.parse(block.spec);
      body = options.renderCanvas(canvas, block.title ?? canvas.title);
    } else if (block.type === "interactive_visual") {
      if (block.kind === "kinematics") body = renderInitialKinematics(block.spec);
      else if (block.kind === "vibration") body = renderInitialVibration(block.spec);
      else if (block.kind === "statics") body = renderStatics(block.spec);
      else if (block.kind === "thermo") body = renderThermo(block.spec);
      else if (block.kind === "chart") body = table([String(block.spec.xLabel ?? "Kategori"), String(block.spec.yLabel ?? "Nilai")], block.spec.data as Array<Array<string | number>>) + markdown(String(block.spec.summary));
      else if (block.kind === "flowchart") {
        const nodes = block.spec.nodes as Array<{ id: string; label: string }>;
        const edges = block.spec.edges as Array<{ source: string; target: string; label?: string }>;
        body = table(["Simpul", "Isi"], nodes.map(node => [node.id, node.label]))
          + table(["Dari", "Ke", "Syarat"], edges.map(edge => [nodes.find(node => node.id === edge.source)!.label, nodes.find(node => node.id === edge.target)!.label, edge.label ?? ""])) + markdown(String(block.spec.summary));
      } else throw new Error("LEARNING_UI_PRINT_KIND_UNSUPPORTED");
    } else throw new Error("LEARNING_UI_PRINT_KIND_UNSUPPORTED");
    return `<section data-learning-ui-block="${escape(block.id)}">${heading}${body}${"caption" in block && block.caption ? markdown(block.caption) : ""}</section>`;
  };
  return spec.blocks.map(render).join("");
}
