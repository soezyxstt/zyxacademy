import katex from "@/lib/math/katex";
import { splitScientificText } from "@/lib/math/text-segments";
import { scientificNumberToLatex } from "@/lib/math/scientific-format";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas/contracts";
import { distinctVisualTitle } from "@/lib/assessment-ui-sdk/schema";
import { parseSafeLearningUiSpec, scene3dSpecSchema } from "@/lib/assessment-ui-sdk/validated-spec";
import { buildSceneFrame, effectiveScenePlane, thermalProfile, type SceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { defaultSceneParameters, formatSceneValue, resolveScene, type Revolution } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { projectScene, SCENE_HEIGHT, SCENE_LABEL_TOP_OFFSET, SCENE_WIDTH, scenePaint, shadeScenePaint } from "@/lib/assessment-ui-sdk/scene-3d-projection";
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
const label = (x: number, y: number, text: string, width = 140, height = 48) => `<foreignObject x="${x}" y="${y}" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="font-size:16px;line-height:1.05;text-align:center">${prose(text)}</div></foreignObject>`;
const table = (headers: string[], rows: Array<Array<string | number>>) => `<table class="diktat-table"><thead><tr>${headers.map(header => `<th>${prose(header)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${typeof cell === "number" ? number(cell) : prose(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

// Reserve space for glyphs, descenders and the white halo in viewBox units.
const PRINT_LABEL_INSET = 12;
const SCENE_PRINT_LABEL_SIZE = 13;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
function svgText(value: string, x: number, y: number, width: number, height: number, fontSize: number, anchor: "start" | "middle" = "middle") {
  const text = value.replace(/\s+/g, " ").trim();
  const estimatedWidth = [...text].length * fontSize;
  const maxWidth = width - 2 * PRINT_LABEL_INSET;
  const textWidth = Math.min(estimatedWidth, maxWidth);
  const beforeAnchor = anchor === "middle" ? textWidth / 2 : 0;
  const afterAnchor = textWidth - beforeAnchor;
  const safeX = clamp(x, PRINT_LABEL_INSET + beforeAnchor, width - PRINT_LABEL_INSET - afterAnchor);
  const baseline = clamp(y, PRINT_LABEL_INSET + fontSize * 1.3, height - PRINT_LABEL_INSET - fontSize * 0.5);
  const fit = estimatedWidth > maxWidth ? ` textLength="${maxWidth}" lengthAdjust="spacingAndGlyphs"` : "";
  return `<text x="${safeX}" y="${baseline}" text-anchor="${anchor}" font-family="Arial, sans-serif" font-size="${fontSize}" fill="#1f2937" stroke="#fff" stroke-width="2" paint-order="stroke"${fit}>${escape(text)}</text>`;
}

function sceneLabel(item: ReturnType<typeof projectScene>["labels"][number], legend: string[]) {
  const top = item.y - SCENE_LABEL_TOP_OFFSET;
  const baseline = item.axis ? item.y : top + 15;
  const hasMath = splitScientificText(item.label).some(segment => segment.type === "math");
  const maxWidth = SCENE_WIDTH - 2 * PRINT_LABEL_INSET;
  const neededWidth = hasMath ? item.label.length * (SCENE_PRINT_LABEL_SIZE + 1) + 8 : [...item.label].length * SCENE_PRINT_LABEL_SIZE;
  if (neededWidth > maxWidth) {
    const marker = `[${legend.length + 1}]`;
    legend.push(`<li><strong>${marker}</strong> ${prose(item.label)}</li>`);
    return svgText(marker, item.x, baseline, SCENE_WIDTH, SCENE_HEIGHT, SCENE_PRINT_LABEL_SIZE);
  }
  if (!hasMath) {
    return svgText(item.label, item.x, baseline, SCENE_WIDTH, SCENE_HEIGHT, SCENE_PRINT_LABEL_SIZE);
  }

  // Math spans need more room than the interactive label's plain-text estimate.
  const width = Math.max(item.width, neededWidth);
  const height = 44;
  const x = clamp(item.x - width / 2, PRINT_LABEL_INSET, SCENE_WIDTH - PRINT_LABEL_INSET - width);
  const y = clamp(top, PRINT_LABEL_INSET, SCENE_HEIGHT - PRINT_LABEL_INSET - height);
  return `<foreignObject x="${x}" y="${y}" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="font-size:${SCENE_PRINT_LABEL_SIZE}px;line-height:1.1;text-align:center;overflow-wrap:anywhere">${prose(item.label)}</div></foreignObject>`;
}

function renderDiskTeaching(rev: Revolution) {
  const options = rev.diskTeaching!;
  const evaluate = (x: number) => rev.evaluate(x)[1];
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
    ${svgText("x", 333, 91, 438, 104, 9, "start")}
    ${diskSketch}${svgText(`Cakram ke-${active.index}`, 388, 98, 438, 104, 10)}
    </svg>`;
  return diagram
    + `<p>${prose(`Contoh tampilan awal: $${count}$ cakram, sampel ${DISK_SAMPLE_LABEL[options.sampleRule].toLowerCase()}. Arsiran menandai cakram ke-$${active.index}$ pada $[${n(active.from)};\\,${n(active.to)}]$.`)}</p>`
    + `<p>${math(`\\Delta x\\approx${n(partition.dx)},\\quad x_i\\approx${n(active.sample)},\\quad r_i\\approx${n(active.radius)}`)}.</p>`
    + `<p>${prose(`Volume cakram ini $\\approx${n(active.volume)}$; hingga cakram ini $\\approx${n(active.partialSum)}$; jumlah keseluruhan $\\approx${n(partition.sum)}$. Nilai desimal dibulatkan; jumlah berhingga adalah taksiran.`)}</p>`;
}

function renderSceneFigure(projection: ReturnType<typeof projectScene>, summary: string, compact = false) {
  const marks = [...projection.grid, ...projection.drawing].map(mark => {
    const color = scenePaint(mark.paint, true);
    if (mark.kind === "face") {
      return `<polygon points="${mark.points}" fill="${shadeScenePaint(mark.paint, mark.light, true)}" fill-opacity="${mark.opacity ?? 1}" stroke="${color}" stroke-opacity="${mark.wire ? 0.45 : mark.opacity && mark.opacity < 0.5 ? 0 : 0.22}" stroke-width=".5" stroke-linejoin="round"/>`;
    }
    if (mark.kind === "ball") {
      const highlight = mark.shaded ? `<circle cx="${mark.x - mark.radius * 0.25}" cy="${mark.y - mark.radius * 0.27}" r="${mark.radius * 0.39}" fill="${shadeScenePaint(mark.paint, 0.5, true)}" opacity=".55"/>` : "";
      return `<g opacity="${mark.opacity ?? 1}"><circle cx="${mark.x}" cy="${mark.y}" r="${mark.radius}" fill="${color}" stroke="${shadeScenePaint(mark.paint, -0.25, true)}" stroke-width=".8"/>${highlight}</g>`;
    }
    return `<g opacity="${mark.opacity ?? 1}"><polyline points="${mark.points}" fill="none" stroke="${color}" stroke-width="${mark.width}" stroke-linecap="round" stroke-linejoin="round"${mark.dashed ? ' stroke-dasharray="5 4"' : ""}/>${mark.arrow ? `<polygon points="${mark.arrow}" fill="${color}"/>` : ""}</g>`;
  }).join("");
  const legend: string[] = [];
  const annotations = projection.labels.map(item => sceneLabel(item, legend)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}" role="img" aria-label="${escape(summary)}" style="width:100%;max-width:${compact ? 86 : 145}mm;height:auto">${marks}${annotations}</svg>`
    + (legend.length ? `<ul class="diktat-scene-legend" role="list" style="list-style:none;padding:0;overflow-wrap:anywhere">${legend.join("")}</ul>` : "");
}

/** Print the authored initial view with default parameters and the initial simulation time. */
export function renderLearningUiScene3d(input: unknown, options: {
  visibleTitles?: string[];
  renderSummary?: (text: string) => string;
} = {}): string {
  const spec = scene3dSpecSchema.parse(input);
  const parameters = defaultSceneParameters(spec), time = spec.animation?.min ?? 0;
  const model = resolveScene(spec, parameters, time);
  const view = spec.defaultView ?? "3d", plane = effectiveScenePlane(model, spec.view2d?.plane);
  const rev = model.revolutions[0];
  const selectedSlice = rev?.diskTeaching ? getDiskTeachingInitialSlice(rev.slices, rev.diskTeaching) : 1;
  const frame = buildSceneFrame(spec, model, parameters, time, { view, plane, selectedSlice });
  if (model.errors.length || frame.invalidPartition || frame.invalidProfile) throw new Error("LEARNING_UI_PRINT_DOMAIN_INVALID");
  const thermal = model.thermalFields.length > 0;
  const project = (picture: SceneFrame, pictureView = view, picturePlane = plane) =>
    renderSceneFigure(projectScene(picture, pictureView, picturePlane, spec.showAxes !== false), spec.summary, thermal);
  const disk = rev?.diskTeaching ? renderDiskTeaching(rev) : "";
  const diskOnly = disk && !model.points.length && !model.lines.length && !model.boxes.length && !model.cylinders.length &&
    !model.surfaces.length && !model.spheres.length && !model.bonds.length && !model.thermalFields.length && !model.collision && !model.annotations.length;
  const thermalProfileOnly = view === "2d" && plane === "profile" && !model.revolutions.length && model.thermalFields.length > 0;
  const profileOmitsGeometry = view === "2d" && plane === "profile" && Boolean(model.spheres.length || model.bonds.length ||
    model.surfaces.length || model.boxes.length || model.cylinders.length || model.collision ||
    (thermalProfileOnly && (model.points.length || model.lines.length)));
  const supplemental = profileOmitsGeometry ? project(buildSceneFrame(spec, model, parameters, time, { view: "3d", selectedSlice }), "3d") : "";
  const figure = diskOnly ? "" : project(frame);
  const heatProfiles = model.thermalFields.flatMap((field, index) => {
    if (index === 0 && thermalProfileOnly) return [];
    const profile = thermalProfile(field);
    return [`<div><p>${prose(field.label ?? `Profil suhu${model.thermalFields.length > 1 ? " " + (index + 1) : ""}`)}</p>` +
      renderSceneFigure(projectScene(profile, "2d", "profile", spec.showAxes !== false), field.label ?? "Profil suhu", true) + "</div>"];
  });
  const initialValues = [
    ...(spec.parameters ?? []).map(p => [p.symbol ? `${p.label} (${p.symbol})` : p.label, formatSceneValue(p.defaultValue), p.unit ?? ""]),
    ...frame.readouts.map(readout => [readout.label, readout.value === null ? "Tidak terdefinisi" : formatSceneValue(readout.value, readout.format, readout.digits), readout.unit ?? ""]),
  ];
  const title = view === "2d" ? distinctVisualTitle(spec.view2d?.title, ...(options.visibleTitles ?? [])) : undefined;
  const caption = view === "2d" && spec.view2d?.caption ? `<p>${prose(spec.view2d.caption)}</p>` : "";
  const diagrams = thermal
    ? `<div class="diktat-thermal-figures"><div>${figure}${caption}</div>${supplemental ? `<div>${supplemental}</div>` : ""}${heatProfiles.join("")}</div>${disk}`
    : figure + supplemental + disk + caption;
  const content = (title ? `<h4>${prose(title)}</h4>` : "") + diagrams +
    (initialValues.length ? table(["Besaran", "Nilai awal", "Satuan"], initialValues) : "") +
    (options.renderSummary ?? (text => `<p>${prose(text)}</p>`))(spec.summary);
  return thermal ? `<div class="diktat-thermal-scene">${content}</div>` : content;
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
export function renderLearningUiStatic(input: unknown, options: {
  enclosingVisualTitle?: string;
  renderCanvas: (canvas: CanvasSpec, title: string, hideTitle: boolean) => string;
  renderMarkdown?: (markdown: string) => string;
  renderSummary?: (text: string, renderMarkdown?: (markdown: string) => string) => string;
}): string {
  const spec = parseSafeLearningUiSpec(input);
  if (!spec) throw new Error("LEARNING_UI_PRINT_SPEC_INVALID");
  const markdown = options.renderMarkdown ?? ((text: string) => `<p>${prose(text).replaceAll("\n", "<br/>")}</p>`);
  const markdownSummary = (text: string) => options.renderSummary ? options.renderSummary(text, markdown) : markdown(text);
  const render = (block: AssessmentUiBlock): string => {
    const title = "title" in block ? distinctVisualTitle(block.title, options.enclosingVisualTitle) : undefined;
    let heading = title ? `<h4>${prose(title)}</h4>` : "";
    let body: string;
    if (block.type === "markdown" || block.type === "callout") body = markdown(block.content);
    else if (block.type === "formula_card") body = `<div class="formula-display">${math(block.latex)}</div>${block.note ? markdown(block.note) : ""}`;
    else if (block.type === "collapsible") body = block.blocks.map(render).join("");
    else if (block.type === "steps") body = block.steps.map((step, i) => `<section><h4>${i + 1}. ${prose(step.title)}</h4>${step.summary ? markdown(step.summary) : ""}${step.blocks.map(render).join("")}</section>`).join("");
    else if (block.type === "scene_3d") body = renderLearningUiScene3d(block.spec, {
      visibleTitles: [options.enclosingVisualTitle, title].filter((value): value is string => Boolean(value)),
      renderSummary: options.renderSummary,
    });
    else if (block.type === "graph" || (block.type === "interactive_visual" && block.kind === "canvas")) {
      const result = validateCanvasSpec(block.spec);
      if (!result.isValid || !result.spec) throw new Error("LEARNING_UI_PRINT_CANVAS_INVALID");
      // Keep accepted authored units and annotations; the validator's legacy normalizer
      // drops some optional CanvasSpec fields that remain part of the print contract.
      const canvas = CanvasSpecSchema.parse(block.spec);
      const canvasTitle = block.title ?? canvas.title;
      heading = "";
      body = options.renderCanvas(canvas, canvasTitle, !distinctVisualTitle(canvasTitle, options.enclosingVisualTitle));
    } else if (block.type === "interactive_visual") {
      if (block.kind === "kinematics") body = renderInitialKinematics(block.spec);
      else if (block.kind === "vibration") body = renderInitialVibration(block.spec);
      else if (block.kind === "statics") body = renderStatics(block.spec);
      else if (block.kind === "thermo") body = renderThermo(block.spec);
      else if (block.kind === "chart") body = table([String(block.spec.xLabel ?? "Kategori"), String(block.spec.yLabel ?? "Nilai")], block.spec.data as Array<Array<string | number>>) + markdownSummary(String(block.spec.summary));
      else if (block.kind === "flowchart") {
        const nodes = block.spec.nodes as Array<{ id: string; label: string }>;
        const edges = block.spec.edges as Array<{ source: string; target: string; label?: string }>;
        body = table(["Simpul", "Isi"], nodes.map(node => [node.id, node.label]))
          + table(["Dari", "Ke", "Syarat"], edges.map(edge => [nodes.find(node => node.id === edge.source)!.label, nodes.find(node => node.id === edge.target)!.label, edge.label ?? ""])) + markdownSummary(String(block.spec.summary));
      } else throw new Error("LEARNING_UI_PRINT_KIND_UNSUPPORTED");
    } else throw new Error("LEARNING_UI_PRINT_KIND_UNSUPPORTED");
    return `<section data-learning-ui-block="${escape(block.id)}">${heading}${body}${"caption" in block && block.caption ? markdown(block.caption) : ""}</section>`;
  };
  return spec.blocks.map(render).join("");
}
