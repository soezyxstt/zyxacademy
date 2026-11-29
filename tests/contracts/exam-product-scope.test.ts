import { expect, test } from "bun:test";
import { buildProductDraft, type ProductDraftContext, type ProductDraftInput } from "@/lib/authoring/product-draft-builder";
import { validateProductBundle } from "@/lib/bundle/product-validator";
import { examWorkflowSelectionSchema, readExamProductScope, sameExamProductScope } from "@/lib/materials/exam-product-scope";

const scope = { exam: "uas", chapterIds: ["integral", "transenden"] } as const;
const selected = { exam: scope.exam, chapterIds: [...scope.chapterIds] };
const refs = { ideaIds: ["area", "log"], sourceRefs: [{ sourceId: "source", excerptIds: ["excerpt"] }] };
const context: ProductDraftContext = {
  examScope: selected,
  bundleId: "exam-review", courseId: "ma1101", creatorId: "author", createdAt: "2026-11-29T10:00:00Z",
  ideas: refs.ideaIds.map(id => ({ id, version: 1, semanticHash: "a".repeat(64) })),
  sources: [{ sourceId: "source", version: 1, checksum: "b".repeat(64), excerptIds: ["excerpt"] }],
};
const diktat: ProductDraftInput = { products: [{ ...refs, productType: "diktat", title: "Diktat UAS",
  units: [{ ideaIds: ["area"], parts: [{ kind: "markdown", markdown: "Bedakan luas dari integral bertanda." }] },
    { ideaIds: ["log"], parts: [{ kind: "markdown", markdown: "Periksa domain fungsi logaritma." }] }],
}] };

test("stages a standalone cross-chapter V4 Diktat without Article, chapter placement or flashcards", () => {
  const result = buildProductDraft(diktat, context);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  expect(result.bundle.manifest.schemaVersion).toBe("product-bundle.v4");
  expect(result.bundle.products).toHaveLength(1);
  expect(result.bundle.products[0]).toMatchObject({ productType: "diktat", examScope: selected });
  expect(result.bundle.products[0].chapterId).toBeUndefined();
  expect(validateProductBundle(result.bytes).success).toBe(true);
});

test("uses authoring-bound exam scope and rejects the wrong product types or mismatched coverage envelopes", () => {
  const invalid = buildProductDraft({ products: [...diktat.products, { ...refs, productType: "flashcard_set", title: "Not cross chapter" }] }, context);
  expect(invalid.success).toBe(false);
  const a = { productType: "article", examScope: selected };
  const b = { productType: "diktat", examScope: selected };
  expect(readExamProductScope([a, b], "product-bundle.v4")).toEqual(selected);
  expect(() => readExamProductScope([a, { ...b, chapterId: "integral" }], "product-bundle.v4")).toThrow("PRODUCT_EXAM_SCOPE_INVALID");
  expect(() => readExamProductScope([a, { productType: "flashcard_set" }], "product-bundle.v4")).toThrow("PRODUCT_EXAM_SCOPE_INVALID");
  expect(() => readExamProductScope([a], "product-bundle.v3")).toThrow("PRODUCT_EXAM_SCOPE_INVALID");
  expect(() => readExamProductScope([a, { ...b, examScope: { ...selected, exam: "uts" } }], "product-bundle.v4")).toThrow("PRODUCT_EXAM_SCOPE_INVALID");
  expect(sameExamProductScope(selected, { ...selected, chapterIds: [...selected.chapterIds].reverse() })).toBe(false);
  expect(examWorkflowSelectionSchema.safeParse({ exam: "uas", chapterKeys: ["a", "a"] }).success).toBe(false);
  expect(examWorkflowSelectionSchema.safeParse({ exam: "uas", chapterKeys: ["a"] }).success).toBe(false);
});

test("ordinary Diktat stays on its original chapter with no exam metadata", () => {
  const { examScope: _exam, ...normal } = context;
  const result = buildProductDraft(diktat, { ...normal, chapterId: "integral" });
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  expect(result.bundle.products[0].chapterId).toBe("integral");
  expect(readExamProductScope(result.bundle.products, "product-bundle.v4")).toBeUndefined();
});
