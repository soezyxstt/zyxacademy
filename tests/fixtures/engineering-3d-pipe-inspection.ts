import type { Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import type { ProductDraftInput } from "@/lib/authoring/product-draft-builder";
import { formativeCheckPayloadSchema } from "@/lib/materials/pedagogy-contract";
import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";
import { PIPE_FLOW_DRAFT, PIPE_FLOW_MODEL, PIPE_FLOW_PROBE_SCENE } from "./engineering-3d-pipe-article";

export const PIPE_INSPECTION_SECTION_ID = "pipe-mounting-inspection";
export const PIPE_INSPECTION_SECTION_SLUG = "periksa-pemasangan";
export const PIPE_INSPECTION_CHECK_ID = "pipe-mounting-decision";
export const PIPE_INSPECTION_MEASURED_SPEED = 0.058;
export const PIPE_INSPECTION_CASES = {
  a: { label: "A", radiusCm: 1 },
  b: { label: "B", radiusCm: 0 },
} as const;

export type PipeInspectionCase = keyof typeof PIPE_INSPECTION_CASES;

export function isPipeInspectionCase(value: unknown): value is PipeInspectionCase {
  return value === "a" || value === "b";
}

const installedRadiusCm = PIPE_FLOW_MODEL.radiusCm;
const velocity = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const rate = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const areaM2 = Math.PI * (installedRadiusCm / 100) ** 2;
const measuredSpeed = velocity.format(PIPE_INSPECTION_MEASURED_SPEED);
const measurements = {
  a: {
    factor: "2/3",
    rate: rate.format(PIPE_INSPECTION_MEASURED_SPEED * (2 / 3) * areaM2 * 60_000),
    decision: "Pompa lolos.",
  },
  b: {
    factor: "1/2",
    rate: rate.format(PIPE_INSPECTION_MEASURED_SPEED / 2 * areaM2 * 60_000),
    decision: "Debit terlalu rendah.",
  },
} as const;

export function pipeInspectionArticleId(inspection: PipeInspectionCase) {
  return `engineering-pipe-inspection-${inspection}`;
}

function inspectionDescription(inspection: PipeInspectionCase) {
  return inspection === "a"
    ? "Dari ujung pipa, ujung probe P berimpit dengan takik tengah yang berjarak 1 cm dari sumbu."
    : "Dari ujung pipa, ujung probe P berimpit dengan sumbu pada takik 0 cm.";
}

export function pipeInspectionCheck(inspection: PipeInspectionCase) {
  const outcome = measurements[inspection];
  const answerText = (value: typeof measurements[PipeInspectionCase]) =>
    `Faktor ${value.factor}, debit ${value.rate} L/menit. ${value.decision}`;
  const reason = inspection === "a"
    ? "Ujung probe berada di setengah jari-jari. Di sana, laju setempat bernilai tiga perempat laju sumbu. Rata-rata penampang bernilai setengah laju sumbu, jadi faktornya 2/3."
    : "Ujung probe berada di sumbu, jadi bacaannya langsung menunjukkan laju sumbu. Rata-rata penampang bernilai setengah laju sumbu, jadi faktornya 1/2.";
  return formativeCheckPayloadSchema.parse({
    checkKind: "multiple_choice",
    answer: answerText(outcome),
    explanation: `${reason} Setelah dikalikan luas penampang dan dikonversi ke liter per menit, debitnya ${outcome.rate} L/menit. ${outcome.decision}`,
    options: [
      {
        id: "raw", text: `Faktor 1, debit ${rate.format(PIPE_INSPECTION_MEASURED_SPEED * areaM2 * 60_000)} L/menit. Debit terlalu tinggi.`,
        isCorrect: false,
      },
      { id: "half-radius", text: answerText(measurements.a), isCorrect: inspection === "a" },
      { id: "centerline", text: answerText(measurements.b), isCorrect: inspection === "b" },
    ],
    evaluation: { mode: "choice" },
    feedbackPolicy: { hints: [], allowRetry: true },
  });
}

function inspectionVisual(inspection: PipeInspectionCase) {
  const { radiusCm } = PIPE_INSPECTION_CASES[inspection];
  const ticks = [0, 1, installedRadiusCm];
  const description = inspectionDescription(inspection);
  const spec: Scene3dSpec = {
    defaultView: "3d",
    showAxes: false,
    summary: "Titik jingga P menandai ujung probe. Cocokkan letaknya dengan skala radial pada ujung pipa.",
    view2d: { plane: "yz", title: "Penampang dari ujung pipa", caption: description },
    segments: [
      ...(PIPE_FLOW_PROBE_SCENE.segments ?? []).filter(segment => segment.color === "muted"),
      { from: [0, 0, 0], to: [0, installedRadiusCm, 0], color: "primary" },
      ...ticks.map((position): NonNullable<Scene3dSpec["segments"]>[number] => ({
        from: [0, position, -0.16], to: [0, position, 0.16], color: "primary",
      })),
      { from: [0, installedRadiusCm, 0], to: [0, radiusCm, 0], color: "secondary" },
    ],
    points: [
      ...ticks.map((position, index): NonNullable<Scene3dSpec["points"]>[number] => ({
        position: [0, position, 0], label: `${position} cm`, color: (["success", "primary", "muted"] as const)[index],
      })),
      { position: [0, radiusCm, 0], label: "$P$", color: "secondary" },
    ],
  };
  return learningUiVisualSpecSchema.parse({
    id: "pipe-mounting-visual",
    kind: "learning_ui",
    label: "Skala radial dan ujung probe",
    description: "Putar pipa sampai penampang di ujungnya terlihat.",
    learningObjective: "Tentukan jarak titik ukur dari sumbu pipa melalui pemeriksaan penampang.",
    ui: { version: 1, blocks: [{ id: "pipe-mounting-scene", type: "scene_3d", spec }] },
    staticFallback: { type: "text", summary: "Posisi ujung probe", content: description },
  });
}

export function pipeInspectionDraft(inspection: PipeInspectionCase): ProductDraftInput {
  const original = PIPE_FLOW_DRAFT.products.find(product => product.productType === "article")!;
  const visual = inspectionVisual(inspection);
  const alternative = inspection === "a" ? "b" : "a";
  const { label } = PIPE_INSPECTION_CASES[inspection];
  const objective = "Tentukan faktor koreksi dari letak probe sebelum menilai debit pompa.";
  return {
    products: [{
      ...original,
      id: pipeInspectionArticleId(inspection),
      visuals: [...original.visuals ?? [], visual],
      sections: [
        ...original.sections,
        {
          id: PIPE_INSPECTION_SECTION_ID,
          kind: "topic",
          title: `Periksa pemasangan ${label}`,
          slug: PIPE_INSPECTION_SECTION_SLUG,
          learningObjective: objective,
          ideaIds: original.ideaIds,
          blocks: [
            {
              id: "pipe-mounting-context",
              blockType: "explanation",
              title: "Bacaan sensor",
              parts: [{
                id: "pipe-mounting-task",
                kind: "markdown",
                markdown: `Kamu menguji pompa lain dengan oli dan pipa yang sama. Aliran sudah berkembang penuh. Probe membaca **${measuredSpeed} m/s**, tetapi lembar ukur tidak mencatat posisinya. Debit harus berada antara 2,8 dan 3,2 L/menit.

Pada **3D**, putar pipa sampai kamu bisa mencocokkan titik P dengan takik pada ujung pipa. Buka **2D** untuk memeriksa penampang dan membaca deskripsi posisi. Pakai jarak yang kamu temukan untuk menentukan faktor koreksi, yaitu pengali bacaan probe untuk mendapat laju rata-rata penampang.`,
              }],
            },
            {
              id: "pipe-mounting-observation",
              blockType: "explanation",
              parts: [{ id: "pipe-mounting-visual-part", kind: "visual_ref", visualId: visual.id }],
            },
            {
              id: PIPE_INSPECTION_CHECK_ID,
              blockType: "retrieval_prompt",
              title: "Tentukan faktor dan keputusan uji",
              parts: [{ id: "pipe-mounting-question", kind: "markdown", markdown: "Berapa faktor koreksinya? Setelah kamu hitung debitnya, apakah pompa lolos?" }],
              formativeCheckPayload: pipeInspectionCheck(inspection),
            },
            {
              id: "pipe-mounting-compare",
              blockType: "explanation",
              parts: [{
                id: "pipe-mounting-other-case",
                kind: "markdown",
                markdown: `[Periksa pemasangan ${PIPE_INSPECTION_CASES[alternative].label}](/visual-fixtures/engineering-3d/pipe-article?inspection=${alternative}&section=${PIPE_INSPECTION_SECTION_SLUG}) dengan bacaan sensor yang sama.`,
              }],
            },
          ],
        },
      ],
    }],
  };
}
