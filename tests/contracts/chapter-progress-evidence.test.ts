import { hasDisplayedSectionCompletion } from "@/lib/articles/progress-contract";
import { expect, test } from "bun:test";
import {
  computeChapterProgressEvidence,
  chapterSectionSemanticHashes,
} from "@/lib/authoring/chapter-progress-evidence";
import { productEntitySchema } from "@/lib/bundle/product-validator";
import { ma3 } from "../helpers/ma3-chapter-migration";

test("credit requires an exact reviewed semantic fingerprint; matching keys, titles and slugs are not sufficient", () => {
  const { b } = ma3(),
    a = b.products.find((p) => p.productType === "article")!;
  const block = {
    id: "block-1",
    blockType: "markdown",
    orderIndex: 0,
    contentMarkdown: "Laju berubah dengan waktu. $x=1$.",
    ideaIds: [a.ideaLinks[0].id],
    sourceRefs: a.sourceRefs,
  };
  const section = {
    id: "same-key",
    kind: "topic",
    title: "Asal",
    slug: "asal",
    orderIndex: 0,
    learningObjective: "Laju",
    ideaIds: block.ideaIds,
    sourceRefs: block.sourceRefs,
    blocks: [block],
  };
  const original = productEntitySchema.parse({ ...a, sections: [section] });
  if (original.productType !== "article") throw new Error("fixture");
  const work = (copy: typeof original) =>
    computeChapterProgressEvidence(
      { ...b, products: [original] },
      {
        ...b,
        manifest: { ...b.manifest, schemaVersion: "product-bundle.v5" },
        checksum: "2".repeat(64),
        products: [
          {
            ...copy,
            schemaVersion: "article.v5",
            version: 2,
            sections: copy.sections.map((section) => ({
              ...section,
              blocks: section.blocks.map((block) => ({
                ...block,
                parts: [{ id: block.id + "-prose", kind: "markdown" as const, markdown: block.contentMarkdown }],
              })),
            })),
          },
        ],
      },
    );
  expect(work(original).sections).toHaveLength(1);
  const altered = structuredClone(original);
  altered.sections[0].blocks[0].contentMarkdown = "Laju berubah dengan waktu. $x=2$.";
  expect(work(altered).sections).toEqual([]);
  altered.sections[0].blocks[0].contentMarkdown = "![Mutable](https://example.test/image)";
  expect(chapterSectionSemanticHashes(altered).size).toBe(0);
  expect(() => work({ ...original, id: "different" })).toThrow("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
});

test("historical display credit never applies to changed sections or writes into current state", () => {
  const earlier = { relation: "unchanged" as const, maxReadPercent: 100, timeSpentSeconds: 180, completed: true };
  const current = { maxReadPercent: 0, timeSpentSeconds: 2, completed: false };
  expect(hasDisplayedSectionCompletion(current, earlier)).toBeTrue();
  expect(hasDisplayedSectionCompletion(current, { ...earlier, relation: "historic" })).toBeFalse();
  expect(
    hasDisplayedSectionCompletion({ ...current, completed: true }, { ...earlier, relation: "historic" }),
  ).toBeTrue();
  expect(current).toEqual({ maxReadPercent: 0, timeSpentSeconds: 2, completed: false });
});

test("an unrelated added visual leaves other exact sections eligible; a changed referenced figure does not", async () => {
  const { LIMIT_EPSILON_DELTA_GRAPH: graphic } = await import("../fixtures/product-learning/limit-epsilon-delta");
  const { b } = ma3();
  const a = b.products.find((p) => p.productType === "article")!;
  const block = {
    id: "one",
    blockType: "markdown",
    orderIndex: 0,
    contentMarkdown: "Penjelasan.",
    ideaIds: [a.ideaLinks[0].id],
    sourceRefs: a.sourceRefs,
  };
  const section = {
    id: "a",
    kind: "topic",
    title: "A",
    slug: "a",
    orderIndex: 0,
    learningObjective: "Tujuan",
    ideaIds: block.ideaIds,
    sourceRefs: block.sourceRefs,
    blocks: [block],
  };
  const original = productEntitySchema.parse({
    ...a,
    visuals: [graphic],
    sections: [
      section,
      { ...section, id: "b", slug: "b", orderIndex: 1, blocks: [{ ...block, id: "two", visualIds: [graphic.id] }] },
    ],
  });
  if (original.productType !== "article") throw new Error("fixture");
  const changed = {
    ...original,
    visuals: [
      { ...graphic, description: "Makna visual berubah." },
      { ...graphic, id: "added" },
    ],
  };
  const prior = chapterSectionSemanticHashes(original),
    current = chapterSectionSemanticHashes(changed);
  expect(current.get("a")).toBe(prior.get("a"));
  expect(prior.get("b")).toBeUndefined();
  expect(current.get("b")).toBeUndefined();
});
