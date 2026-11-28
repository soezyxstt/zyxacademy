import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";

export const LEARNING_UI_STATICS = learningUiVisualSpecSchema.parse({
  id: "beam-reactions", kind: "learning_ui", label: "Beban dan reaksi tumpuan",
  description: "Ubah besar beban, lalu bandingkan reaksi di kedua tumpuan.",
  learningObjective: "Menjelaskan pengaruh posisi dan besar beban terhadap reaksi tumpuan.",
  ui: { version: 1, blocks: [
    { id: "beam", type: "interactive_visual", kind: "statics", spec: {
      beamLength: 6, unitLength: "m", unitForce: "kN",
      supports: [{ type: "pin", x: 0, label: "$A$" }, { type: "roller", x: 6, label: "$B$" }],
      loads: [{ type: "point", x: 2, magnitude: 12, label: "$F$" }],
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
  description: "Putar sudut pandang untuk melihat hubungan kurva dan bentuk tiga dimensi.",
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
