import { notFound } from "next/navigation";
import { ArticleParts } from "@/components/course/article-parts";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { FunctionPlotCanvasSchema } from "@/lib/zyra/canvas/contracts";
import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";
import { materializeAuthoredDiktat, type AuthoredDiktatUnits } from "@/lib/materials/diktat-v4";
import { projectDiktatWebMarkdown } from "@/lib/materials/diktat-web-projection";
import { renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { parseCanonicalDiktatMarkdownToHtml } from "@/lib/bundle/product-diktat-pdf";

const motion = FunctionPlotCanvasSchema.parse({
  version: "zyra-learning-canvas-v1", type: "function_plot", title: "Jarak terhadap waktu",
  purpose: "Bandingkan jarak untuk dua kecepatan tetap.",
  altText: "Garis acuan putus-putus dan garis jarak penuh terhadap waktu.",
  domain: { min: 0, max: 4, sampleCount: 48, unit: "s" },
  series: [
    { id: "reference", label: "Acuan", expression: "x", unit: "m", lineStyle: "dashed", role: "reference" },
    { id: "distance", label: "Jarak", expression: "2*x", unit: "m", lineStyle: "solid", role: "primary" },
  ],
  fallback: { summary: "Jarak bertambah sebanding dengan waktu.", columns: [{ id: "time", label: "Waktu", unit: "s" }, { id: "reference", label: "Acuan", unit: "m" }, { id: "distance", label: "Jarak", unit: "m" }], rows: [["0", "0", "0"], ["2", "2", "4"], ["4", "4", "8"]] },
});
const visual = learningUiVisualSpecSchema.parse({
  id: "motion-graph", kind: "learning_ui", label: "Jarak terhadap waktu",
  description: "Bandingkan kemiringan garis dengan satuan yang sama.",
  learningObjective: "Menghubungkan kemiringan grafik jarak dengan kecepatan.",
  ui: { version: 1, blocks: [{ type: "graph", spec: motion }] },
  staticFallback: { type: "table", summary: "Jarak pada waktu tertentu.", headers: ["Waktu (s)", "Acuan (m)", "Jarak (m)"], rows: [[0, 0, 0], [2, 2, 4], [4, 4, 8]] },
});
const diktatVisual = learningUiVisualSpecSchema.parse({ ...visual, id: "motion-canvas", ui: { version: 1, blocks: [{ type: "interactive_visual", kind: "canvas", spec: motion }] } });
const units: AuthoredDiktatUnits = [{ id: "motion-unit", ideaIds: ["motion-idea"], parts: [{ id: "motion-visual", kind: "visual_ref", visualId: diktatVisual.id, staticMarkdown: "Garis penuh memiliki kecepatan $2\\,\\mathrm{m/s}$, dua kali kecepatan garis acuan." }] }];
const source = { id: "motion-diktat", productType: "diktat", schemaVersion: "diktat.v4", version: 1, generationHash: "a".repeat(64), sourceHash: "b".repeat(64), contentMarkdown: materializeAuthoredDiktat(units), units, visuals: [diktatVisual] };
const canonical = { id: source.id, mataKuliahId: "learning-ui-course", version: 1, generationHash: source.generationHash, sourceHash: source.sourceHash, contentMarkdown: source.contentMarkdown };

export default function LearningUiGraphMetadataFixture() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <main id="main-content" className="mx-auto w-full max-w-3xl space-y-12 p-4">
    <section id="article" className="min-w-0 space-y-4" aria-labelledby="article-heading">
      <h1 id="article-heading" className="font-heading text-h6">Artikel</h1>
      <ArticleParts visuals={[visual]} parts={[{ id: "motion-part", kind: "visual_ref", visualId: visual.id }]} />
    </section>
    <section id="diktat-web" className="min-w-0 space-y-4" aria-labelledby="diktat-heading">
      <h2 id="diktat-heading" className="font-heading text-h6">Diktat</h2>
      <MarkdownRenderer content={projectDiktatWebMarkdown(canonical, source)} />
    </section>
    <section id="diktat-print" className="min-w-0 space-y-4" aria-labelledby="print-heading">
      <h2 id="print-heading" className="font-heading text-h6">Diktat cetak</h2>
      <div style={{ background: "#fff", color: "#172b37" }} className="min-w-0 max-w-full overflow-x-auto rounded-lg p-4 text-body-sm [&_svg]:max-w-full [&_figcaption]:mb-4 [&_figcaption]:font-semibold [&_p]:my-3 [&_table]:my-4 [&_table]:w-full [&_table]:text-left [&_td]:border-b [&_td]:border-border [&_td]:px-2 [&_td]:py-1.5 [&_th]:border-b [&_th]:border-border [&_th]:px-2 [&_th]:py-1.5" dangerouslySetInnerHTML={{ __html: renderDiktatStaticVisual(diktatVisual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "")) }} />
    </section>
  </main>;
}
