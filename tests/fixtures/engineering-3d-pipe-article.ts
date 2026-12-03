import type { Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import type { Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import type { ProductDraftInput } from "@/lib/authoring/product-draft-builder";
import { articlePartsSchema } from "@/lib/materials/article-parts";
import { formativeCheckPayloadSchema } from "@/lib/materials/pedagogy-contract";
import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";

export const PIPE_FLOW_ARTICLE_ID = "engineering-pipe-flow";
export const PIPE_FLOW_SECTION_ID = "pipe-calibration";
export const PIPE_FLOW_CHECK_ID = "pipe-decision-check";
export const PIPE_FLOW_ARTICLE_TITLE = "Uji debit pompa oli dengan satu probe";
export const PIPE_FLOW_SOURCE = "Munson dkk., Fundamentals of Fluid Mechanics, edisi ke-7, §8.2.1, hlm. 409.";
export const PIPE_FLOW_MODEL = {
  radiusCm: 2, sensorRadiusCm: 1, peakSpeed: 0.08, density: 900, dynamicViscosity: 0.045,
  targetMin: 2.8, targetMax: 3.2,
};
export const PIPE_FLOW_CONTROL = "Jarak probe dari pusat";
export const PIPE_FLOW_READOUTS = {
  probeSpeed: "Laju di ujung probe",
  averageSpeed: "Laju rata-rata penampang",
  modelRate: "Debit dari profil",
  uncheckedRate: "Debit dari bacaan langsung",
};

const { radiusCm, sensorRadiusCm, peakSpeed } = PIPE_FLOW_MODEL;
const radiusM = radiusCm / 100;
const speed = (distance: number | "probe") => `${peakSpeed}*(1-(${distance}/${radiusCm})^2)`;
const flowRate = (velocity: string) => `60000*pi*${radiusM}^2*(${velocity})`;
const meanSpeed = `${peakSpeed}/2`;
const exitX = 0;
const entranceX = -4;
const profileScale = 50;

function pipeRing(x: number) {
  const point = (i: number): Vec3 => [x, radiusCm * Math.cos(i * Math.PI / 6), radiusCm * Math.sin(i * Math.PI / 6)];
  return Array.from({ length: 12 }, (_, i) => ({ from: point(i), to: point(i + 1), color: "muted" as const }));
}

const profilePoint = (r: number): [string, number, number] => [`${profileScale}*(${speed(r)})`, r, 0];
const profile = Array.from({ length: 8 }, (_, i) => ({
  from: profilePoint(-radiusCm + i / 2), to: profilePoint(-radiusCm + (i + 1) / 2), color: "primary" as const,
}));

export const PIPE_FLOW_PROBE_SCENE: Scene3dSpec = {
  summary: "Titik P menandai ujung probe. Panjang panah mengikuti laju oli searah pipa.",
  defaultView: "3d",
  showAxes: false,
  view2d: {
    plane: "xy",
    title: "Irisan melalui sumbu dan probe",
    caption: "Kurva biru menghubungkan ujung panah pada setiap jarak dari sumbu pipa.",
  },
  parameters: [{ id: "probe", label: PIPE_FLOW_CONTROL, unit: "cm", min: 0, max: radiusCm, step: 0.1, defaultValue: sensorRadiusCm }],
  segments: [
    ...pipeRing(entranceX), ...pipeRing(exitX), ...profile,
    { from: [entranceX, radiusCm, 0], to: [exitX, radiusCm, 0], color: "muted" },
    { from: [entranceX, -radiusCm, 0], to: [exitX, -radiusCm, 0], color: "muted" },
    { from: [entranceX, 0, 0], to: [exitX, 0, 0], color: "muted" },
    { from: [exitX, radiusCm, 0], to: [exitX, "probe", 0], color: "secondary" },
  ],
  vectors: [
    ...[-1.5, -1, 0, 1, 1.5].map(r => ({ from: [exitX, r, 0], to: profilePoint(r), color: "primary" } satisfies NonNullable<Scene3dSpec["vectors"]>[number])),
    { from: [exitX, "probe", 0], to: [`${profileScale}*(${speed("probe")})`, "probe", 0], color: "secondary" },
  ],
  points: [{ position: [exitX, "probe", 0], label: "$P$", color: "secondary" }],
  readouts: [
    { label: PIPE_FLOW_READOUTS.probeSpeed, expression: speed("probe"), format: "decimal", digits: 3, unit: "m/s" },
    { label: PIPE_FLOW_READOUTS.averageSpeed, expression: meanSpeed, format: "decimal", digits: 3, unit: "m/s" },
    { label: PIPE_FLOW_READOUTS.modelRate, expression: flowRate(meanSpeed), format: "decimal", digits: 2, unit: "L/menit" },
    { label: PIPE_FLOW_READOUTS.uncheckedRate, expression: flowRate(speed("probe")), format: "decimal", digits: 2, unit: "L/menit" },
  ],
};

export const PIPE_FLOW_VISUAL = learningUiVisualSpecSchema.parse({
  id: "pipe-probe", kind: "learning_ui", label: "Posisi probe dan laju oli",
  description: "Geser ujung probe dari sumbu ke dinding pipa.",
  learningObjective: "Bedakan laju setempat dan laju rata-rata penampang saat menaksir debit.",
  ui: { version: 1, blocks: [{ id: "pipe-probe-scene", type: "scene_3d", spec: PIPE_FLOW_PROBE_SCENE }] },
  staticFallback: {
    type: "table", summary: "Debit dari profil tetap 3,02 L/menit saat probe bergeser.",
    headers: ["Jarak dari pusat (cm)", "Laju setempat (m/s)", "Debit dari bacaan langsung (L/menit)"],
    rows: [[0, "0,080", "6,03"], [1, "0,060", "4,52"], [2, "0,000", "0,00"]],
  },
});

export const PIPE_FLOW_CONTEXT = String.raw`Kamu sedang memeriksa pompa oli di bangku uji. Pompa lolos jika debitnya antara **2,8 dan 3,2 L/menit**. **Debit** menyatakan volume oli yang melewati penampang pipa setiap menit.

Pipa bundar berdiameter dalam 4 cm. Oli punya massa jenis $900,\mathrm{kg/m^3}$ dan viskositas dinamis $0{,}045,\mathrm{Pa\,s}$. Pompa berputar tetap dan aliran sudah berkembang penuh di bagian pipa lurus sebelum titik ukur. Probe dianggap cukup kecil sehingga tidak mengubah profil aliran.`;

export const PIPE_FLOW_GUIDED_PARTS = articlePartsSchema.parse([
  { id: "pipe-prediction", kind: "markdown", markdown: `Mula-mula ujung probe berada 1 cm dari sumbu dan membaca 0,060 m/s. Bayangkan kamu geser probe ke sumbu tanpa mengubah putaran pompa. Mana yang kamu perkirakan naik, bacaan probe atau debit pompa?

Putar gambar **3D** untuk melihat posisi ujung probe. Buka **2D**, lalu ubah **Jarak probe dari pusat** ke 0 cm dan ke 2 cm. Bandingkan **Laju di ujung probe** dengan **Debit dari profil**.` },
  { id: "pipe-probe-part", kind: "visual_ref", visualId: PIPE_FLOW_VISUAL.id },
  { id: "pipe-interpretation", kind: "markdown", markdown: `Di sumbu, probe membaca 0,080 m/s. Di dinding, bacaannya nol. Oli menyentuh dinding yang diam, sehingga lapisan fluida di dinding ikut diam. Itu yang disebut **kondisi tanpa selip**.

Saat kamu menggeser probe, yang berubah adalah titik ukur. Debit dari profil tetap 3,02 L/menit. **Debit dari bacaan langsung** memperlihatkan hasil jika kita memakai bacaan satu titik sebagai rata-rata seluruh penampang.` },
  {
    id: "pipe-worked", kind: "worked_example", title: "Putuskan apakah pompa lolos",
    problemMarkdown: "Gunakan bacaan pertama, 0,060 m/s pada jarak 1 cm, untuk menaksir debit pompa.",
    steps: [
      { id: "pipe-find-center", operationMarkdown: "Hitung laju di sumbu dari bacaan probe.",
        reasonMarkdown: "Pada aliran laminar yang berkembang penuh, laju mengikuti profil parabola. Di setengah jari-jari, laju setempat adalah tiga perempat laju sumbu.",
        sourceElementRefs: ["pipe-interpretation"],
        parts: [{ id: "pipe-center-formula", kind: "math_unit", latex: String.raw`\begin{aligned}
u_{\max}&=\frac{u(r)}{1-(r/R)^2}\\
&=\frac{0{,}060}{1-(1/2)^2}\\
&=0{,}080\,\mathrm{m/s}
\end{aligned}`,
          meaningMarkdown: String.raw`$r$ adalah jarak probe dari sumbu. $R$ adalah jari-jari dalam pipa.` }] },
      { id: "pipe-average", operationMarkdown: "Gunakan rata-rata penampang untuk menghitung debit.",
        reasonMarkdown: "Kita merata-ratakan laju berdasarkan luas penampang. Cincin yang lebih jauh dari pusat punya luas lebih besar untuk lebar radial yang sama.",
        sourceElementRefs: ["pipe-interpretation"],
        parts: [
          { id: "pipe-average-formula", kind: "math_unit", latex: String.raw`\begin{aligned}
\bar u&=\frac{2}{R^2}\int_0^R u(r)r\,\mathrm dr\\
&=\frac{u_{\max}}{2}=0{,}040\,\mathrm{m/s}
\end{aligned}`,
            meaningMarkdown: "Rata-rata luas penampang bernilai setengah laju sumbu untuk profil ini." },
          { id: "pipe-discharge-formula", kind: "math_unit", latex: String.raw`\begin{aligned}
Q&=\pi(0{,}02)^2(0{,}040)\\
&\approx 5{,}03\times 10^{-5}\,\mathrm{m^3/s}
\end{aligned}`,
            meaningMarkdown: "Kalikan dengan 60.000 untuk mengubah meter kubik per detik ke liter per menit. Hasilnya sekitar 3,02 L/menit." },
        ] },
      { id: "pipe-regime", operationMarkdown: "Periksa apakah alirannya cocok dengan model laminar.",
        reasonMarkdown: "Kita pakai laju rata-rata dan diameter dalam. Nilai 32 jauh di bawah ambang sekitar 2.300 untuk aliran laminar di pipa.",
        sourceElementRefs: ["pipe-context-part"],
        parts: [{ id: "pipe-reynolds-formula", kind: "math_unit", latex: String.raw`\begin{aligned}
\mathrm{Re}&=\frac{\rho\bar u D}{\mu}\\
&=\frac{900(0{,}040)(0{,}040)}{0{,}045}=32
\end{aligned}`,
          meaningMarkdown: "Bilangan Reynolds membandingkan pengaruh inersia dan viskositas. Nilainya tidak bersatuan." }] },
    ],
    verificationMarkdown: "**Pompa lolos uji.** Debit 3,02 L/menit masuk rentang 2,8 sampai 3,2 L/menit. Kalau laju sumbu dipakai sebagai rata-rata, hasilnya 6,03 L/menit. Itu dua kali debit dari profil, dengan galat +100% sebelum pembulatan.",
  },
]);

export const PIPE_FLOW_FOLLOW_UP = "Probe dipindah ke dinding sementara putaran pompa tetap. Bacaan turun ke 0 m/s. Apa keputusan uji debit?";
export const PIPE_FLOW_CHECK = formativeCheckPayloadSchema.parse({
  checkKind: "multiple_choice",
  answer: "Pompa tetap lolos karena debit dari profil sekitar 3,02 L/menit.",
  explanation: "Di dinding, laju setempat nol. Debit menjumlahkan aliran melalui seluruh penampang. Pergeseran probe tidak mengubah debit pompa pada model ini.",
  options: [
    { id: "zero", text: "Pompa gagal karena debitnya menjadi nol.", isCorrect: false },
    { id: "passes", text: "Pompa tetap lolos karena debit dari profil sekitar 3,02 L/menit.", isCorrect: true },
    { id: "fast", text: "Pompa gagal karena debitnya menjadi 6,03 L/menit.", isCorrect: false },
  ],
  evaluation: { mode: "choice" }, feedbackPolicy: { hints: [], allowRetry: true },
});

export const PIPE_FLOW_DRAFT: ProductDraftInput = {
  products: [{
    id: PIPE_FLOW_ARTICLE_ID,
    productType: "article",
    schemaVersion: "article.v5",
    title: PIPE_FLOW_ARTICLE_TITLE,
    slug: "uji-debit-pompa-oli",
    ideaIds: ["debit-profil-laminar"],
    sourceRefs: [{ sourceId: "viscous-flow-chapter-8", excerptIds: ["fully-developed-laminar-flow"] }],
    visuals: [PIPE_FLOW_VISUAL],
    sections: [{
      id: PIPE_FLOW_SECTION_ID,
      kind: "topic",
      title: "Dari laju setempat ke debit",
      slug: "dari-laju-ke-debit",
      learningObjective: "Gunakan satu bacaan laju untuk menaksir debit dan mengambil keputusan uji.",
      ideaIds: ["debit-profil-laminar"],
      blocks: [
        { id: "pipe-context", blockType: "explanation", title: "Data bangku uji",
          parts: [{ id: "pipe-context-part", kind: "markdown", markdown: PIPE_FLOW_CONTEXT }] },
        { id: "pipe-investigation", blockType: "guided_investigation", title: "Geser probe, amati debit",
          parts: PIPE_FLOW_GUIDED_PARTS },
        { id: PIPE_FLOW_CHECK_ID, blockType: "retrieval_prompt", title: "Keputusan setelah probe digeser",
          parts: [{ id: "pipe-check-prompt", kind: "markdown", markdown: PIPE_FLOW_FOLLOW_UP }],
          formativeCheckPayload: PIPE_FLOW_CHECK },
        { id: "pipe-source-note", blockType: "explanation", title: "Rujukan profil aliran",
          parts: [{ id: "pipe-source-note-part", kind: "markdown", markdown: PIPE_FLOW_SOURCE }] },
      ],
    }],
  }],
};
