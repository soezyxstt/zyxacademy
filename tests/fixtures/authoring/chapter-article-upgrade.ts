import type { RevisionPatchOperation } from "@/lib/authoring/revision-artifact";
import type { ProductEntity } from "@/lib/bundle/product-validator";
import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";

export const limitScene = learningUiVisualSpecSchema.parse({
  id: "limit-scene", kind: "learning_ui", label: "Jarak dari titik pusat",
  description: "Bandingkan perpindahan dari pusat ke titik di dekatnya.",
  learningObjective: "Hubungkan perubahan masukan dengan perubahan keluaran.",
  ui: { version: 1, blocks: [{
    id: "limit-coordinates", type: "scene_3d", spec: {
      showAxes: true, points: [{ position: [3, 7, 0] }, { position: [4, 9, 0] }],
      summary: "Saat masukan naik satu satuan, keluaran naik dua satuan.",
    },
  }] },
  staticFallback: { type: "text", summary: "Masukan bertambah satu satuan.", content: "Keluaran bertambah dua satuan." },
});

export function limitChapterUpgrade(
  article: Extract<ProductEntity, { productType: "article" }>,
  diktat?: Extract<ProductEntity, { productType: "diktat" }>,
): RevisionPatchOperation[] {
  const topic = article.sections.find(section => section.kind === "topic")!;
  const target = { entityType: "article", entityId: article.id };
  const operations: RevisionPatchOperation[] = [
    { op: "upgrade_article_v5", target },
    { op: "add", target, field: `visuals[${limitScene.id}]`, value: limitScene },
    { op: "add", target: { ...target, sectionId: topic.id, blockId: "guided-limit" }, value: {
      id: "guided-limit", blockType: "guided_investigation", title: "Perkirakan perubahan keluaran",
      orderIndex: topic.blocks.length, ideaIds: topic.ideaIds, sourceRefs: topic.sourceRefs,
      parts: [
        { id: "guide-predict", kind: "markdown", markdown: "Prediksi perubahan keluaran saat masukan naik satu satuan." },
        { id: "guide-visual", kind: "visual_ref", visualId: limitScene.id },
        { id: "guide-explain", kind: "markdown", markdown: "Gradien dua berarti setiap kenaikan masukan satu satuan menaikkan keluaran dua satuan." },
        { id: "guide-work", kind: "worked_example", title: "Bandingkan koordinat", problemMarkdown: "Berapa kenaikan keluaran dari titik pusat ke titik kedua?",
          steps: [{ id: "guide-step", operationMarkdown: "Kurangkan keluaran awal dari keluaran akhir.", reasonMarkdown: "Perbedaan koordinat keluaran menyatakan perubahan.", sourceElementRefs: ["guide-explain"],
            parts: [{ id: "guide-math", kind: "math_unit", latex: "9-7=2", meaningMarkdown: "Keluaran bertambah dua satuan." }],
          }],
          verificationMarkdown: "Kenaikan dua satuan cocok dengan gradien dua dan kenaikan masukan satu satuan." },
      ],
    } },
  ];
  if (!diktat) return operations;
  const unit = diktat.units![0];
  const pin = unit.parts.find(part => part.kind === "visual_ref")!;
  return [...operations,
    { op: "set", target: { entityType: "diktat", entityId: diktat.id, unitId: unit.id }, field: "sourceElementRefs",
      value: [...(unit.sourceElementRefs ?? []), "guide-work", "guide-visual"] },
    { op: "set", target: { entityType: "diktat", entityId: diktat.id, unitId: unit.id }, field: `parts[${pin.id}]`,
      value: { ...pin, visualId: limitScene.id, staticMarkdown: "Keluaran berubah dua kali perubahan masukan." } },
  ];
}
