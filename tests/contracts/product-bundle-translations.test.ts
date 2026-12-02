import { expect, test } from "bun:test";
import { buildProductDraft, type ProductDraftContext } from "@/lib/authoring/product-draft-builder";
import { buildRevisionArtifact, type ValidRevisionProductBundle } from "@/lib/authoring/revision-artifact";
import { productEnglishCoverage } from "@/lib/authoring/quality/product-bundle";
import { createProductBundleDraft, finalizeProductBundleDraft } from "@/lib/bundle/product-draft";
import { validateProductBundle } from "@/lib/bundle/product-validator";
import { localizeContentPresentation } from "@/lib/materials/content-translations";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { solutionCollectionDraft } from "../helpers/product-draft-formats";

const context: ProductDraftContext = {
  bundleId: "bilingual", courseId: "course", chapterId: "chapter", courseTitle: "Mata kuliah", chapterTitle: "Bab",
  creatorId: "author", createdAt: "2026-11-25T12:00:00Z", ideas: [{ id: "idea", version: 3, semanticHash: "a".repeat(64) }],
  sources: [{ sourceId: "source", version: 2, checksum: "b".repeat(64), excerptIds: ["excerpt"] }],
};
const refs = { ideaIds: ["idea"], sourceRefs: [{ sourceId: "source", excerptIds: ["excerpt"] }] };

function build(input: unknown) {
  const result = buildProductDraft(input, context);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  return result;
}

test("admits bilingual typed flashcards, round-trips the archive and accepts unchanged Indonesian clients", () => {
  const baseCard = { ...refs, id: "card", productType: "flashcard", front: "Berapa 1 + 1?", back: "Dua" };
  const legacy = build({ products: [baseCard] });
  const bilingual = build({ products: [{ ...baseCard, translations: { en: { front: "What is 1 + 1?", back: "Two" } } }] });
  expect(productEnglishCoverage(legacy.bundle.products).missingCount).toBe(2);
  expect(productEnglishCoverage(bilingual.bundle.products).missingCount).toBe(0);
  expect(bilingual.bundle.products[0]).toMatchObject({ id: "card", front: baseCard.front, back: baseCard.back });
  const imported = validateProductBundle(bilingual.bytes);
  expect(imported.success).toBe(true);
  if (!imported.success) throw new Error("Round trip failed");
  expect(localizeContentPresentation(imported.data.products[0], "en")).toMatchObject({ id: "card", front: "What is 1 + 1?", back: "Two" });
  expect(localizeContentPresentation(imported.data.products[0], "id")).toMatchObject({ id: "card", front: baseCard.front, back: baseCard.back });
  const olderDraft = createProductBundleDraft(imported.data);
  delete olderDraft.products[0].translations;
  expect(finalizeProductBundleDraft(imported.data, olderDraft).bundle.products[0].translations).toEqual(imported.data.products[0].translations);
  expect(buildProductDraft({ products: [{ ...baseCard, translations: { en: { front: "Question?", atomic: false } } }] }, context).success).toBe(false);
  expect(buildProductDraft({ products: [{ ...baseCard, translations: { en: { front: "![Asset](/hidden.png)" } } }] }, context).success).toBe(false);
});

test("revises a flashcard set title and advances the same member IDs to its new version", () => {
  const original = build({ products: [
    { ...refs, id: "set", productType: "flashcard_set", title: "Penjumlahan" },
    { ...refs, id: "card", setId: "set", productType: "flashcard", front: "Berapa 1 + 1?", back: "Dua" },
  ] }).bundle;
  const revised = buildRevisionArtifact({ kind: "product", original, bundleId: "bilingual-revised", operations: [
    { op: "set", target: { entityType: "flashcard_set", entityId: "set" }, field: "translations.en.title", value: "Addition" },
  ] }).bundle as ValidRevisionProductBundle;
  expect(revised.products).toEqual([
    expect.objectContaining({ id: "set", title: "Penjumlahan", cards: ["card"], version: 2, translations: { en: { title: "Addition" } } }),
    expect.objectContaining({ id: "card", setId: "set", front: "Berapa 1 + 1?", back: "Dua", version: 2 }),
  ]);
});

test("adds English to a released Article and linked Diktat while retaining canonical derivation and visual pins", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const section = article.sections.find(candidate => candidate.blocks.some(block => block.parts?.some(part => part.kind === "markdown")))!;
  const block = section.blocks.find(candidate => candidate.parts?.some(part => part.kind === "markdown"))!;
  const part = block.parts!.find(candidate => candidate.kind === "markdown")!;
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "bilingual-reading", operations: [
    { op: "set", target: { entityType: "article", entityId: article.id, sectionId: section.id, blockId: block.id }, field: `parts[${part.id}].translations.en.markdown`, value: "Use the slope to compare changes." },
    { op: "set", target: { entityType: "diktat", entityId: diktat.id }, field: "translations.en.title", value: "Review sheet" },
  ] });
  const revised = result.bundle as ValidRevisionProductBundle;
  const translatedArticle = revised.products.find(product => product.productType === "article")!;
  const translatedDiktat = revised.products.find(product => product.productType === "diktat")!;
  expect(translatedArticle).toMatchObject({ id: article.id, version: article.version + 1 });
  expect(translatedArticle.sections.find(candidate => candidate.id === section.id)?.blocks.find(candidate => candidate.id === block.id)?.contentMarkdown).toBe(block.contentMarkdown);
  expect(translatedDiktat).toMatchObject({ id: diktat.id, version: diktat.version + 1, contentMarkdown: diktat.contentMarkdown, units: diktat.units, sourceArticleHash: translatedArticle.generationHash, translations: { en: { title: "Review sheet" } } });
  expect(result.impact.derivedReviewRequirements).toEqual([]);
  expect(revised.dependencies.find(edge => edge.upstreamEntityId === article.id)).toMatchObject({ freshness: "UP_TO_DATE", upstreamHash: translatedArticle.generationHash });
});

test("revises one standalone solution prompt and retains source and answer identities", () => {
  const original = build(solutionCollectionDraft()).bundle;
  const collection = original.products.find(product => product.productType === "solution_collection")!;
  const item = collection.collection.items[0];
  const revised = buildRevisionArtifact({ kind: "product", original, bundleId: "bilingual-solution", operations: [
    { op: "set", target: { entityType: "solution_collection", entityId: collection.id, itemId: item.id }, field: `prompt[${item.prompt[0].id}].translations.en.markdown`, value: "Calculate 1 + 1." },
  ] }).bundle as ValidRevisionProductBundle;
  const nextCollection = revised.products.find(product => product.productType === "solution_collection")!;
  const nextItem = nextCollection.collection.items[0];
  expect(nextItem).toMatchObject({ id: item.id, provenance: item.provenance, answer: item.answer });
  expect(localizeContentPresentation(nextItem, "en").prompt[0]).toMatchObject({ id: item.prompt[0].id, markdown: "Calculate 1 + 1." });
});

test("projection ignores unsafe historical overlays and preserves typed grading fields", () => {
  const incoming = { id: "option", text: "Benar", isCorrect: true, answer: { optionIds: ["option"] }, prompt: [{ id: "part" }],
    translations: { en: { id: "foreign", text: "Correct", isCorrect: "false", answer: "fake", prompt: "wrong shape", content: "<!--__ZYX_V4_FAKE-->" } },
  };
  expect(localizeContentPresentation(incoming, "en")).toEqual({ id: "option", text: "Correct", isCorrect: true, answer: { optionIds: ["option"] }, prompt: [{ id: "part" }] });
});
