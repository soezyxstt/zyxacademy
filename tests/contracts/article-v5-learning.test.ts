import { expect, test } from "bun:test";
import { buildProductDraft } from "@/lib/authoring/product-draft-builder";
import { prepareProductDraftPreview } from "@/lib/authoring/product-draft-preview";
import { admittedProductProfile, assertProductImportProfile, isLearningBundle, isLearningImport, isSolutionImport, isStandaloneSolutionBundle } from "@/lib/materials/article-v5";
import { validateProductBundle, hasProductBundleDependencyBlock } from "@/lib/bundle/product-validator";
import { createDraftPreviewExample } from "../../scripts/authoring/preview-example";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";

function example() {
  const draft = createDraftPreviewExample(), article = draft.products.find(p => p.productType === "article")!;
  const source = buildLocalVerificationFixture().bundle.products.find(p => p.productType === "article")!;
  const context = { bundleId: "article-test", courseId: source.courseId, chapterId: source.chapterId, creatorId: source.creatorId, createdAt: "2026-11-25T12:00:00Z",
    ideas: source.ideaLinks.map(({id, version, semanticHash}) => ({id, version, semanticHash})), sources: source.sourceRefs };
  article.schemaVersion = "article.v5";
  const topic = article.sections.find(s => s.kind === "topic")!;
  const visualId = article.visuals![0].id;
  const block = { id: "guided-limit", blockType: "guided_investigation", title: "Mempersempit pita toleransi", parts: [
    { kind: "markdown" as const, id: "guide-predict", markdown: "Prediksi apa yang terjadi pada rentang masukan saat pita keluaran dipersempit." },
    { kind: "visual_ref" as const, id: "guide-visual", visualId },
    { kind: "markdown" as const, id: "guide-explain", markdown: "Untuk garis yang menanjak, mempersempit pita keluaran juga mempersempit interval masukan yang memenuhi toleransi." },
    { kind: "worked_example" as const, id: "guide-work", title: "Pilih toleransi masukan", problemMarkdown: "Tentukan batas masukan pada garis bergradien dua.", steps: [
      { id: "guide-step", operationMarkdown: "Bandingkan selisih keluaran dengan gradien.", reasonMarkdown: "Kemiringan dua menggandakan selisih masukan.", sourceElementRefs: ["guide-explain"], parts: [
        { kind: "math_unit" as const, id: "guide-math", latex: "\\delta=\\epsilon/2", meaningMarkdown: "Syarat ini membatasi galat keluaran." },
      ] },
    ], verificationMarkdown: "Saat rentang masukan dibagi dua, selisih keluaran maksimum juga terbagi dua." },
  ] };
  topic.blocks.push(block);
  const diktat = draft.products.find(p => p.productType === "diktat")!;
  diktat.units[0].sourceElementRefs!.push("guide-math");
  return { draft, article, block, context };
}
test("authors real article.v5, preserves public investigation, paired V4 Diktat and dependency verification", () => {
  const { draft, context } = example();
  const built = buildProductDraft(draft, context);
  if (!built.success) throw new Error(JSON.stringify(built.issues));
  expect(built.bundle.manifest.schemaVersion).toBe("product-bundle.v5");
  expect(built.bundle.products.map(p => p.schemaVersion)).toContain("diktat.v4");
  expect(built.bundle.products.map(p => p.schemaVersion)).toContain("article.v5");
  expect(validateProductBundle(built.bytes).success).toBe(true);
  expect(isLearningBundle(built.bundle)).toBe(true);
  expect(isStandaloneSolutionBundle(built.bundle)).toBe(false);
  expect(built.bundle.publicationBlocked).toBe(true);
  expect(hasProductBundleDependencyBlock(built.bundle)).toBe(false);
  const preview = prepareProductDraftPreview(draft).products.find(p => p.productType === "article")!;
  const investigation = preview.article.sections.flatMap(s => s.blocks).find(b => b.blockType === "guided_investigation");
  expect(investigation?.parts?.map(p => p.kind)).toEqual(["markdown", "visual_ref", "markdown", "worked_example"]);
});
test("will not accept relabelled bytes, a reordered investigation, or unresolved visual", () => {
  for (const invalid of ["legacy", "reorder", "missing", "visual"]) {
    const { draft, article, block, context } = example();
    if (invalid === "legacy") article.schemaVersion = "article.v4";
    if (invalid === "reorder") block.parts.reverse();
    if (invalid === "missing") block.blockType = "explanation";
    if (invalid === "visual") Object.assign(block.parts[1], { visualId: "missing" });
    expect(buildProductDraft(draft, context).success).toBe(false);
  }
});

test("admitted V5 learning and standalone collection use disjoint review/verify profiles including historical V5 rows", () => {
  const {draft,context}=example(), built=buildProductDraft(draft,context);
  if (!built.success) throw new Error(JSON.stringify(built.issues));
  const learning={version:5, validationReport:admittedProductProfile(built.bundle)};
  const collection={manifest:{schemaVersion:"product-bundle.v5"},products:[{productType:"solution_collection"}]};
  const historical={version:5,validationReport:{}}, current={version:5,validationReport:admittedProductProfile(collection)};
  expect(isLearningImport(learning)).toBe(true); expect(isSolutionImport(learning)).toBe(false);
  for (const solution of [current,historical]) {
    expect(isLearningImport(solution)).toBe(false); expect(isSolutionImport(solution)).toBe(true);
    expect(()=>assertProductImportProfile(solution,built.bundle)).toThrow("PRODUCT_V5_PROFILE_MISMATCH");
    expect(()=>assertProductImportProfile(solution,collection)).not.toThrow();
  }
  expect(()=>assertProductImportProfile(learning,collection)).toThrow("PRODUCT_V5_PROFILE_MISMATCH");
  expect(()=>assertProductImportProfile(learning,built.bundle)).not.toThrow();
});
