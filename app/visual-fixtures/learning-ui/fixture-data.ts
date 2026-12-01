import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";
import { materializeAuthoredDiktat, type AuthoredDiktatUnits } from "@/lib/materials/diktat-v4";

export const LEARNING_UI_STATICS = learningUiVisualSpecSchema.parse({
  id: "beam-reactions", kind: "learning_ui", label: "Beban dan reaksi tumpuan",
  description: "Ubah besar beban, lalu bandingkan reaksi di kedua tumpuan.",
  learningObjective: "Menjelaskan pengaruh posisi dan besar beban terhadap reaksi tumpuan.",
  ui: { version: 1, blocks: [
    { id: "beam", type: "interactive_visual", kind: "statics", spec: {
      beamLength: 6, unitLength: "m", unitForce: "kN",
      supports: [{ type: "pin", x: 0, label: "A" }, { type: "roller", x: 6, label: "B" }],
      loads: [{ type: "point", x: 2, magnitude: 12, label: "F" }],
      summary: "Pada keadaan awal, beban $12\\,\\mathrm{kN}$ terletak $2\\,\\mathrm{m}$ dari tumpuan $A$.",
    } },
    { id: "beam-check", type: "collapsible", title: "Periksa keseimbangan", variant: "derivation", blocks: [
      { id: "beam-formula", type: "formula_card", latex: "R_A+R_B=F", note: "Jumlah gaya vertikal harus nol." },
      { id: "beam-answer", type: "markdown", content: "$R_A=8\\,\\mathrm{kN}$ dan $R_B=4\\,\\mathrm{kN}$." },
    ] },
  ] },
  staticFallback: { type: "table", summary: "Reaksi tumpuan pada beban awal.", headers: ["Tumpuan", "$R_y$ (kN)"], rows: [["$A$", 8], ["$B$", 4]] },
});

export const LEARNING_UI_3D = learningUiVisualSpecSchema.parse({
  id: "revolution-volume", kind: "learning_ui", label: "Benda putar",
  description: "Kurva pembentuk menentukan jari-jari setiap penampang benda putar.",
  learningObjective: "Menghubungkan jari-jari penampang dengan kurva pembentuk benda putar.",
  ui: { version: 1, blocks: [
    { id: "solid", type: "scene_3d", spec: { revolution: { fn: "sqrt(x)", range: [0, 4], axis: "x", method: "disk", slices: 8 }, showAxes: true, summary: "Kurva $y=\\sqrt{x}$ berputar terhadap sumbu $x$." } },
    { id: "solid-steps", type: "steps", title: "Hubungan bentuk dan rumus", collapsible: true, steps: [
      { id: "radius", title: "Tentukan jari-jari penampang", blocks: [{ id: "radius-note", type: "markdown", content: "Pada posisi $x$, jari-jari cakram adalah $r=\\sqrt{x}$." }] },
      { id: "area", title: "Hitung luas penampang", blocks: [{ id: "area-formula", type: "formula_card", latex: "A(x)=\\pi r^2=\\pi x" }] },
    ] },
  ] },
  staticFallback: { type: "text", summary: "Penampang tegak lurus sumbu putar berupa cakram.", content: "Pada $0\\le x\\le4$, jari-jari bertambah dari $0$ ke $2$ dan luas penampang memenuhi $A(x)=\\pi x$." },
});

export const LEARNING_UI_DISK = learningUiVisualSpecSchema.parse({
  ...LEARNING_UI_3D,
  id: "disk-partition-visual",
  ui: { version: 1, blocks: [
    { id: "disk-partition-scene", type: "scene_3d", spec: {
      revolution: { fn: "sqrt(x)", range: [0, 4], axis: "x", method: "disk", slices: 4, diskTeaching: { sampleRule: "right", activeSlice: 3 } },
      showAxes: true,
      summary: "Cakram bersumber dari kurva $y=\\sqrt{x}$.",
    } },
  ] },
});

export const LEARNING_UI_DIKTAT_VISUALS = [LEARNING_UI_STATICS, LEARNING_UI_3D].map(visual => ({ ...visual, id: `diktat-${visual.id}` }));

export const LEARNING_UI_DIKTAT_UNITS: AuthoredDiktatUnits = [{
  id: "learning-ui-unit", ideaIds: ["learning-ui-idea"], parts: [
    { id: "diktat-intro", kind: "markdown", markdown: "## Keseimbangan dan bentuk\n\nPeriksa reaksi tumpuan, lalu hubungkan penampang dengan bentuk benda putar." },
    { id: "diktat-beam", kind: "visual_ref", visualId: LEARNING_UI_DIKTAT_VISUALS[0].id, staticMarkdown: "Reaksi tumpuan memenuhi $R_A+R_B=12\\,\\mathrm{kN}$." },
    { id: "diktat-solid", kind: "visual_ref", visualId: LEARNING_UI_DIKTAT_VISUALS[1].id, staticMarkdown: "Luas penampang pada posisi $x$ adalah $A(x)=\\pi x$." },
  ],
}];

export const LEARNING_UI_DIKTAT_SOURCE = {
  id: "learning-ui-diktat", productType: "diktat", schemaVersion: "diktat.v4", version: 1,
  generationHash: "a".repeat(64), sourceHash: "b".repeat(64),
  contentMarkdown: materializeAuthoredDiktat(LEARNING_UI_DIKTAT_UNITS),
  units: LEARNING_UI_DIKTAT_UNITS, visuals: LEARNING_UI_DIKTAT_VISUALS,
};

export const LEARNING_UI_DIKTAT_CANONICAL = {
  id: LEARNING_UI_DIKTAT_SOURCE.id, mataKuliahId: "learning-ui-course", version: 1,
  generationHash: LEARNING_UI_DIKTAT_SOURCE.generationHash, sourceHash: LEARNING_UI_DIKTAT_SOURCE.sourceHash,
  contentMarkdown: LEARNING_UI_DIKTAT_SOURCE.contentMarkdown,
};
