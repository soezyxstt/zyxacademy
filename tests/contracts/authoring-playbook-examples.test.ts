import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { zipSync } from "fflate";
import { referenceQuestionDraftSchema, validateReferenceQuestionDraft } from "@/lib/authoring/reference-question-draft";
import { sourcePackManifestSchema, validateSourcePack } from "@/lib/authoring/source-pack";
import { evaluateSourcePackQuality } from "@/lib/authoring/quality/source-pack";
import { buildProductDraft } from "@/lib/authoring/product-draft-builder";
import { buildRevisionArtifact } from "@/lib/authoring/revision-artifact";
import { revisionPatchOperationSchema } from "@/lib/authoring/revision-mcp";
import { z } from "zod";

const playbooks = "../../lib/authoring/playbooks";
const revisionSkill = "../../plugins/zyx-authoring-mcp/skills/zyx-content-revisions/SKILL.md";

function fences(filename: string, language: string, directory = playbooks): string[] {
  const markdown = readFileSync(resolve(import.meta.dir, directory, filename), "utf8");
  return [...markdown.matchAll(new RegExp("^```" + language + "\\n([\\s\\S]*?)^```\\s*$", "gm"))].map(match => match[1]);
}

test("the complete Source Pack playbook example validates with its exact original and Markdown bytes", () => {
  const examples = fences("source-workflow.md", "json");
  expect(examples).toHaveLength(2);
  const manifest = sourcePackManifestSchema.parse(JSON.parse(examples[0]));
  const markdown = fences("source-workflow.md", "markdown");
  const originals = fences("source-workflow.md", "text");
  expect(manifest.documents).toHaveLength(1);
  expect(markdown).toHaveLength(1);
  expect(originals).toHaveLength(1);
  const document = manifest.documents[0];
  const parsed = validateSourcePack(zipSync({
    "manifest.json": Buffer.from(examples[0]),
    [document.markdownPath]: Buffer.from(markdown[0]),
    [document.coveragePath]: Buffer.from(examples[1]),
  }));
  const quality = evaluateSourcePackQuality(parsed, new Map([[document.id, Buffer.from(originals[0])]]));
  expect(quality.valid).toBe(true);
  expect(quality.issues).toEqual([]);
  expect(parsed.documents[0].expectedUnits).toBe(1);
});

test("the historical-reference playbook example passes the actual strict schema and eligibility validator", () => {
  const examples = fences("reference-workflow.md", "json");
  expect(examples).toHaveLength(1);
  const draft = referenceQuestionDraftSchema.parse(JSON.parse(examples[0]));
  const result = validateReferenceQuestionDraft(draft, {
    courseId: "synthetic-course",
    source: {
      category: "soal", title: "Synthetic source title", subcategory: "exercise", year: null,
      checksum: "a".repeat(64), pageCount: 1, fileKey: "synthetic-question-file-key",
    },
    solution: null,
    ideas: new Map([["synthetic-published-idea", {
      id: "synthetic-published-idea", courseId: "synthetic-course", chapterId: "synthetic-chapter", status: "published",
    }]]),
  });
  expect(result.issues).toEqual([]);
  expect(result).toMatchObject({ valid: true, questionCount: 1, eligibleCount: 1 });
});

function chapterBlueprint() {
  const [example] = fences("product-editorial.md", "json");
  return JSON.parse(example);
}

function buildChapter(input = chapterBlueprint()) {
  const built = buildProductDraft(input, {
    bundleId: "gradien", courseId: "course-gradien", chapterId: "chapter-gradien",
    creatorId: "creator", createdAt: "2026-01-01T00:00:00Z",
    ideas: [{ id: "idea-gradien", version: 1, semanticHash: "b".repeat(64) }],
    sources: [{ sourceId: "sumber-garis", version: 1, checksum: "c".repeat(64), excerptIds: ["kutipan-gradien"] }],
    learningSectionIds: ["ls-gradien"],
  });
  if (!built.success) throw new Error(JSON.stringify(built.issues));
  return built.bundle;
}

function revisionExample(language: string): string {
  const [example] = fences(revisionSkill, language, ".");
  return example;
}

test("the chapter blueprint builds a canonical Article V5 and linked Diktat V4", () => {
  const bundle = buildChapter();
  expect(bundle.manifest.schemaVersion).toBe("product-bundle.v5");
  const [article, diktat] = bundle.products;
  if (article.productType !== "article" || diktat.productType !== "diktat") throw new Error("Expected paired learning products");
  expect(article.sections.map(section => [section.kind, section.learningSectionId])).toEqual([
    ["overview", undefined], ["topic", "ls-gradien"], ["summary", undefined],
  ]);
  expect(article.sections.at(-1)?.blocks.at(-1)?.blockType).toBe("retrieval_close");
  expect(diktat.sourceArticleHash).toBe(article.generationHash);
  expect(diktat.units?.[0].sourceElementRefs).toContain("rumus-gradien");
});

test("the documented flashcard patch builds a card with exact Idea and source pins", () => {
  const { operations } = JSON.parse(revisionExample("json"));
  const result = buildRevisionArtifact({
    kind: "product", original: buildChapter(), bundleId: "add-gradien-card",
    operations: z.array(revisionPatchOperationSchema).parse(operations),
  });
  if (!("products" in result.bundle)) throw new Error("Expected Product bundle");
  const card = result.bundle.products.find(product => product.id === "kartu-gradien");
  if (!card) throw new Error("Expected the kartu-gradien flashcard");
  expect(card.productType).toBe("flashcard");
  const pins = result.bundle.dependencies.filter(pin => pin.downstreamEntityId === card.id);
  expect(pins.map(pin => [pin.upstreamEntityType, pin.upstreamHash, pin.downstreamHash])).toEqual([
    ["idea", "b".repeat(64), card.generationHash],
    ["source_material", "c".repeat(64), card.generationHash],
  ]);
});

for (const linkedDiktat of [false, true]) {
  test(`the documented upgrade patch works with ${linkedDiktat ? "a linked Diktat" : "an Article-only import"}`, () => {
    const initial = chapterBlueprint();
    const [article, diktat] = initial.products;
    article.schemaVersion = "article.v4";
    delete article.visuals;
    const topic = article.sections[1];
    topic.blocks.splice(1, 1);
    topic.pedagogy.visualRequirement = { status: "not_required", reason: "Pada versi ini, latihan memakai angka." };
    if (linkedDiktat) {
      diktat.units[0].sourceElementRefs = ["rumus-gradien"];
      diktat.units[0].parts.splice(1);
    } else {
      initial.products.pop();
    }

    const original = buildChapter(initial);
    const makePatch = new Function("blueprint", "draft", "bootstrapToken", revisionExample("js") + "\nreturn patch;");
    const patch = makePatch(chapterBlueprint(), { bundle: original, importId: "upgrade", revision: original.checksum }, "bootstrap");
    const { bundle } = buildRevisionArtifact({
      kind: "product", original, bundleId: "upgrade-gradien",
      operations: z.array(revisionPatchOperationSchema).parse(patch.operations),
    });
    if (!("products" in bundle)) throw new Error("Expected Product bundle");
    expect(bundle.manifest.schemaVersion).toBe("product-bundle.v5");
    expect(bundle.products.map(product => product.id)).toEqual(original.products.map(product => product.id));
    const upgraded = bundle.products[0];
    if (upgraded.productType !== "article") throw new Error("Expected Article");
    expect(upgraded.sections[1].blocks.map(block => block.blockType)).toEqual([
      "explanation", "guided_investigation", "retrieval_prompt",
    ]);
    if (linkedDiktat) {
      const updatedDiktat = bundle.products[1];
      if (updatedDiktat.productType !== "diktat") throw new Error("Expected Diktat");
      expect(updatedDiktat.sourceArticleHash).toBe(upgraded.generationHash);
      expect(updatedDiktat.units?.[0].sourceElementRefs).toContain("lihat-gradien");
    }
  });
}
