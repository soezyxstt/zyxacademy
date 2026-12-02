import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import { buildRevisionArtifact, revisionValidationError, type ValidRevisionProductBundle, type RevisionPatchOperation } from "@/lib/authoring/revision-artifact";
import { AUTHORING_DIAGNOSTIC_LIMIT, authoringFailureDiagnostics } from "@/lib/authoring/diagnostics";
import { computeIdeaBundleChecksum, serializeDeterministically, validateIdeaBundle, type ValidatedIdeaBundle } from "@/lib/bundle/idea-bundle-v2";
import { computeProductBundleChecksum, parseProductBundle, productEntitySchema, type ProductEntity, type ProductDependency } from "@/lib/bundle/product-validator";
import { parseAdmittedProductBundle } from "@/lib/bundle/product-staged-worker";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { assessDerivedContent } from "@/lib/authoring/revision-derived";
import { limitChapterUpgrade, limitScene } from "../fixtures/authoring/chapter-article-upgrade";

test("upgrades a V4 chapter pair atomically in the archive and edits its V5 content by stable IDs", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const operations = limitChapterUpgrade(article, diktat);
  const build = (bundle: ValidRevisionProductBundle, edits: RevisionPatchOperation[]) =>
    buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "limit-chapter-edit", operations: edits });
  expect(() => build(original, [operations[0]])).toThrow("REVISION_ARTIFACT_INVALID");
  expect(() => build(original, [...operations, { op: "set", target: { entityType: "article", entityId: article.id }, field: "schemaVersion", value: "article.v5" }])).toThrow("REVISION_MANAGED_FIELD");
  const upgraded = build(original, operations).bundle as ValidRevisionProductBundle;
  const next = upgraded.products.find(product => product.productType === "article")!;
  const print = upgraded.products.find(product => product.productType === "diktat")!;
  expect(upgraded.manifest.schemaVersion).toBe("product-bundle.v5");
  expect(next).toMatchObject({ id: article.id, version: article.version + 1, schemaVersion: "article.v5" });
  expect(print).toMatchObject({ id: diktat.id, version: diktat.version + 1, schemaVersion: "diktat.v4", sourceArticleHash: next.generationHash });
  expect(print.units![0].parts.find(part => part.kind === "visual_ref")).toMatchObject({ visualId: limitScene.id, staticSnapshot: expect.any(Object) });
  expect(upgraded.dependencies).toContainEqual(expect.objectContaining({ upstreamEntityId: article.id, upstreamVersion: next.version, downstreamEntityId: diktat.id, downstreamVersion: print.version, freshness: "UP_TO_DATE" }));
  expect(() => build(upgraded, operations)).toThrow();

  const section = next.sections.find(item => item.kind === "topic")!;
  const nextProse = "Prediksi perubahan keluaran saat masukan naik dua satuan.";
  const edited = build(upgraded, [
    { op: "set", target: { entityType: "article", entityId: next.id, sectionId: section.id }, field: "learningObjective", value: "Jelaskan pengaruh gradien pada perubahan keluaran." },
    { op: "set", target: { entityType: "article", entityId: next.id, sectionId: section.id, blockId: "guided-limit" }, field: "parts[guide-predict].markdown", value: nextProse },
    { op: "set", target: { entityType: "article", entityId: next.id }, field: `visuals[${limitScene.id}]`, value: { ...limitScene, label: "Perubahan koordinat" } },
    { op: "set", target: { entityType: "diktat", entityId: print.id, unitId: print.units![0].id }, field: "parts[summary-graph].staticMarkdown", value: "Gradien dua menggandakan perubahan koordinat masukan." },
  ]);
  const changed = (edited.bundle as ValidRevisionProductBundle).products.find(product => product.productType === "article")!;
  expect(changed.sections.find(item => item.id === section.id)).toMatchObject({ learningObjective: "Jelaskan pengaruh gradien pada perubahan keluaran." });
  expect(changed.sections.flatMap(item => item.blocks).find(item => item.id === "guided-limit")?.contentMarkdown).toContain(nextProse);
  expect(changed.visuals).toContainEqual(expect.objectContaining({ id: limitScene.id, label: "Perubahan koordinat", ui: expect.objectContaining({ blocks: [expect.objectContaining({ type: "scene_3d" })] }) }));
  expect(edited.impact.derivedVisualChanges).toContainEqual(expect.objectContaining({ entityId: diktat.id, visualId: limitScene.id }));
  expect(edited.impact.derivedReviewRequirements).toEqual([]);
});

test("an Article-only V4 chapter can be upgraded without manufacturing a Diktat", () => {
  const fixture = buildLocalVerificationFixture().bundle;
  const article = fixture.products.find(product => product.productType === "article")!;
  const diktat = fixture.products.find(product => product.productType === "diktat")!;
  const original = products("product-bundle.v4", [article], fixture.dependencies.filter(edge => edge.downstreamEntityId === article.id));
  const operations = limitChapterUpgrade(article, diktat).filter(operation => operation.target.entityId === article.id);
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "article-only-upgrade", operations }).bundle as ValidRevisionProductBundle;
  expect(result.manifest.schemaVersion).toBe("product-bundle.v5");
  expect(result.products).toHaveLength(1);
  expect(result.products[0]).toMatchObject({ id: article.id, version: article.version + 1, schemaVersion: "article.v5" });
});

test("stored V5 scene pins survive a renderer upgrade and new revisions regenerate them", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const { bundle } = buildRevisionArtifact({
    kind: "product", original, bundleId: "historical-v5", operations: limitChapterUpgrade(article, diktat),
  });
  const upgraded = bundle as ValidRevisionProductBundle;
  const entities = structuredClone(upgraded.products);
  const print = entities.find(product => product.productType === "diktat")!;
  const pin = print.units![0].parts.find(part => part.kind === "visual_ref")!;
  const currentPin = { ...pin.staticSnapshot! };
  pin.staticSnapshot!.rendererVersion = "zyx-learning-ui-static-v1";
  print.generationHash = contentHash(print);
  const dependencies = upgraded.dependencies.map(edge => edge.downstreamEntityId === print.id
    ? { ...edge, downstreamHash: print.generationHash } : edge);
  const { files, manifest } = productFiles("product-bundle.v5", entities, dependencies);
  const issue = {
    code: "DIKTAT_VISUAL_SNAPSHOT_STALE",
    path: `products.json[${entities.indexOf(print)}].units[0].parts[${print.units![0].parts.indexOf(pin)}].staticSnapshot`,
  };
  expect(parseProductBundle(files)).toMatchObject({ success: false, issues: [issue] });

  const readStored = (archive: ReturnType<typeof productFiles>) => parseAdmittedProductBundle(zipSync(Object.fromEntries(archive.files)), {
    bundleId: archive.manifest.bundleId, checksum: archive.manifest.bundleChecksum,
  });
  const stored = readStored({ files, manifest });
  expect(stored.checksum).toBe(manifest.bundleChecksum);
  expect(stored.products.find(product => product.id === print.id)).toMatchObject(print);
  const { bundle: successor } = buildRevisionArtifact({ kind: "product", original: stored, bundleId: "current-v5", operations: [] });
  const revised = (successor as ValidRevisionProductBundle).products.find(product => product.productType === "diktat")!;
  expect(revised.units![0].parts.find(part => part.kind === "visual_ref")).toMatchObject({ staticSnapshot: currentPin });
  expect(revised.version).toBeGreaterThan(print.version);
  expect(revised.generationHash).not.toBe(print.generationHash);

  for (const field of ["rendererVersion", "visualHash", "stateHash"] as const) {
    pin.staticSnapshot![field] = "e".repeat(64);
    const invalid = productFiles("product-bundle.v5", entities, dependencies);
    try {
      readStored(invalid);
      throw new Error("Expected a rejected pin");
    } catch (error) {
      const diagnostics = authoringFailureDiagnostics(error);
      expect(error).toMatchObject({ message: "PRODUCT_BUNDLE_VALIDATION_FAILED:DIKTAT_VISUAL_SNAPSHOT_STALE", issues: [issue] });
      expect(diagnostics).toMatchObject({
        diagnosticCount: 1, diagnostics: [{ ...issue, reason: expect.stringContaining("initial state") }],
      });
    } finally {
      pin.staticSnapshot![field] = field === "rendererVersion" ? "zyx-learning-ui-static-v1" : currentPin[field];
    }
  }
});

const encode = (value: unknown) => new TextEncoder().encode(`${serializeDeterministically(value)}\n`);
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const contentHash = (product: ProductEntity) => {
  const { generationHash: _hash, ...content } = product;
  return sha(new TextEncoder().encode(serializeDeterministically(content)));
};

function ideas(version: 2 | 3 = 3): ValidatedIdeaBundle {
  const root = join(process.cwd(), "tests/fixtures/bundles/idea-v2");
  const paths = ["manifest.json", "sources/kinematika.md", "entities/source-materials.json", "entities/source-chunks.json", "entities/ideas.json", "entities/provenance.json", "entities/relations.json"];
  const files = new Map(paths.map(path => [path, new Uint8Array(readFileSync(join(root, path)))]));
  const manifest = JSON.parse(new TextDecoder().decode(files.get("manifest.json")!));
  if (version === 2) {
    const parsed = validateIdeaBundle(files);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
    return parsed.data;
  }
  const first = JSON.parse(new TextDecoder().decode(files.get("entities/ideas.json")!))[0];
  const proof = JSON.parse(new TextDecoder().decode(files.get("entities/provenance.json")!))[0];
  const section = { id: "section-motion", courseId: first.courseId, chapterId: first.chapterId, stableKey: "section-motion", title: "Gerak", slug: "gerak", orderIndex: 0, learningObjective: "Memahami gerak", primaryIdeaIds: [first.id], supportingIdeaIds: [], sourceChunkIds: [proof.sourceChunkId] };
  manifest.schemaVersion = "idea-bundle.v3";
  files.set("entities/learning-sections.json", encode([section]));
  manifest.entityFiles.push({ path: "entities/learning-sections.json", entityType: "learning_sections", checksum: sha(files.get("entities/learning-sections.json")!), stableIds: [section.id] });
  manifest.bundleChecksum = computeIdeaBundleChecksum(manifest, files);
  files.set("manifest.json", encode(manifest));
  const parsed = validateIdeaBundle(files);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
  return parsed.data;
}

function productFiles(profile: "product-bundle.v3" | "product-bundle.v4" | "product-bundle.v5", entities: readonly ProductEntity[], dependencies: readonly ProductDependency[]) {
  const files = new Map([["products.json", encode(entities)], ["dependencies.json", encode(dependencies)]]);
  const base = { bundleId: "revision-fixture", bundleType: "product" as const, schemaVersion: profile, courseId: entities[0]?.courseId ?? "course", creatorId: entities[0]?.creatorId ?? "author", createdAt: "2026-11-01T00:00:00.000Z", conflicts: [], entityFiles: [
    { path: "products.json", entityType: "products" as const, checksum: sha(files.get("products.json")!), stableIds: entities.map(value => value.id) },
    { path: "dependencies.json", entityType: "dependencies" as const, checksum: sha(files.get("dependencies.json")!), stableIds: dependencies.map(value => value.id) },
  ] };
  const manifest = { ...base, bundleChecksum: computeProductBundleChecksum(base, files) };
  files.set("manifest.json", encode(manifest));
  return { files, manifest };
}

function products(profile: "product-bundle.v3" | "product-bundle.v4" | "product-bundle.v5", entities: ProductEntity[], dependencies: ProductDependency[] = []): ValidRevisionProductBundle {
  const { files } = productFiles(profile, entities, dependencies);
  const parsed = parseProductBundle(files);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
  return parsed.data;
}

const common = { courseId: "course", chapterId: "chapter", version: 1, status: "draft", schemaVersion: "1.0", sourceHash: "a".repeat(64), generationHash: "b".repeat(64), creatorId: "author", ideaLinks: [{ id: "idea", version: 1, semanticHash: "a".repeat(64), weight: 1, role: "primary" }], sourceRefs: [{ sourceId: "source", version: 1, checksum: "a".repeat(64), excerptIds: ["chunk"] }] };
function cards() {
  return products("product-bundle.v3", [
    productEntitySchema.parse({ ...common, id: "set", productType: "flashcard_set", title: "Kartu", cards: ["card"] }),
    productEntitySchema.parse({ ...common, id: "card", productType: "flashcard", setId: "set", front: "Satu", back: "Dua", atomic: true }),
  ]);
}

function collection(): ValidRevisionProductBundle {
  const part = (id: string, markdown: string) => [{ id, kind: "markdown", markdown }];
  const entity = productEntitySchema.parse({ ...common, id: "collection", productType: "solution_collection", schemaVersion: "solution_collection.v1", title: "Pembahasan", collection: {
    schemaVersion: "solution_collection.v1", productType: "solution_collection", release: "released_learning_content", id: "collection", title: "Pembahasan", course: { id: "course", title: "Mata kuliah" }, chapter: { id: "chapter", title: "Bab" }, items: [{
      id: "item", title: "Jumlah", questionType: "numeric", discipline: "mathematics", template: "calculation", prompt: part("prompt", "Hitung 1 + 1."), options: [], answer: { parts: part("answer", "2"), optionIds: [] }, strategy: part("strategy", "Gunakan penjumlahan."), steps: [{ id: "step", operationMarkdown: "1 + 1 = 2", reasonMarkdown: "Gabungkan kedua satuan." }], verification: part("verification", "2 - 1 = 1"), visuals: [], provenance: { problem: { kind: "original", attribution: "Penulis", sources: [] }, solution: { kind: "original", attribution: "Penulis", sources: [] } },
    }],
  } });
  entity.generationHash = contentHash(entity);
  const dependencies: ProductDependency[] = [
    { id: "idea-edge", upstreamEntityType: "idea", upstreamEntityId: "idea", upstreamVersion: 1, upstreamHash: "a".repeat(64), downstreamEntityType: "solution_collection", downstreamEntityId: entity.id, downstreamVersion: 1, downstreamHash: entity.generationHash, freshness: "UP_TO_DATE" },
    { id: "source-edge", upstreamEntityType: "source_material", upstreamEntityId: "source", upstreamVersion: 1, upstreamHash: "a".repeat(64), downstreamEntityType: "solution_collection", downstreamEntityId: entity.id, downstreamVersion: 1, downstreamHash: entity.generationHash, freshness: "UP_TO_DATE" },
  ];
  return products("product-bundle.v5", [entity], dependencies);
}

test("metadata-only forks preserve all entity bytes, versions and hashes", () => {
  for (const original of [cards(), collection(), buildLocalVerificationFixture().bundle]) {
    const result = buildRevisionArtifact({ kind: "product", original, bundleId: "fork", operations: [] });
    const bundle = result.bundle as ValidRevisionProductBundle;
    expect(bundle.products).toEqual(original.products);
    expect(bundle.files.get(original.manifest.entityFiles[0].path)).toEqual(original.files.get(original.manifest.entityFiles[0].path));
    expect(result.impact.changed).toBe(false);
    expect(bundle.checksum).not.toBe(original.checksum);
  }
  const original = ideas();
  const result = buildRevisionArtifact({ kind: "idea", original, bundleId: "fork", operations: [] });
  expect((result.bundle as ValidatedIdeaBundle).entities).toEqual(original.entities);
  expect(result.impact.changed).toBe(false);
});

test("Diktat unit patches rebuild projections and invalidate evidence for the changed unit", () => {
  const original = buildLocalVerificationFixture().bundle;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  if (diktat.productType !== "diktat" || !diktat.units) throw new Error("FIXTURE_DIKTAT_REQUIRED");
  const unit = diktat.units[0];
  const part = unit.parts.find(part => part.kind === "markdown")!;
  const target = { entityType: "diktat", entityId: diktat.id, unitId: unit.id };
  const markdown = "## Menentukan toleransi input untuk limit linear";
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "unit-edit", operations: [
    { op: "set", target, field: `parts[${part.id}].markdown`, value: markdown },
  ] });
  const revised = (result.bundle as ValidRevisionProductBundle).products.find(product => product.id === diktat.id)!;
  if (revised.productType !== "diktat") throw new Error("FIXTURE_DIKTAT_REQUIRED");
  expect(revised.contentMarkdown).toContain(markdown);
  expect(revised.version).toBe(diktat.version + 1);
  expect(revised.generationHash).not.toBe(diktat.generationHash);
  expect(diktat.contentMarkdown).not.toContain(markdown);
  expect(result.impact.changedUnits).toContainEqual({ entityId: diktat.id, unitType: "unit", unitId: unit.id, change: "changed" });
  expect(result.impact.evidenceInvalidations).toContainEqual({ entityId: diktat.id, reason: "PRINT_SOURCE_CHANGED" });
  expect((result.bundle as ValidRevisionProductBundle).products.find(product => product.productType === "article")).toEqual(original.products.find(product => product.productType === "article"));
  for (const invalid of [
    { ...target, unitId: "missing" }, { ...target, sectionId: "section-a" },
    { ...target, itemId: "item-a" }, { ...target, entityId: original.products.find(product => product.productType === "article")!.id, entityType: "article" },
  ]) expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid-unit", operations: [
    { op: "set", target: invalid, field: `parts[${part.id}].markdown`, value: markdown },
  ] })).toThrow();
});

test("Diktat unit add, reorder and remove use stable IDs and retain canonical validation", () => {
  const original = buildLocalVerificationFixture().bundle;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  if (diktat.productType !== "diktat" || !diktat.units) throw new Error("FIXTURE_DIKTAT_REQUIRED");
  const target = { entityType: "diktat", entityId: diktat.id, unitId: "extra-unit" };
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "unit-add", operations: [
    { op: "add", target, value: { id: "extra-unit", ideaIds: diktat.units[0].ideaIds, sourceElementRefs: diktat.units[0].sourceElementRefs, parts: diktat.units[0].parts.map(part => ({ ...part, id: `extra-${part.id}` })) } },
    { op: "move", target, beforeId: diktat.units[0].id },
  ] });
  const revised = (result.bundle as ValidRevisionProductBundle).products.find(product => product.id === diktat.id)!;
  if (revised.productType !== "diktat") throw new Error("FIXTURE_DIKTAT_REQUIRED");
  expect(revised.units?.[0].id).toBe("extra-unit");
  expect(result.impact.structureChanged).toBe(true);
  const removed = buildRevisionArtifact({ kind: "product", original: result.bundle, bundleId: "unit-remove", operations: [{ op: "remove", target }] });
  expect((removed.bundle as ValidRevisionProductBundle).products.find(product => product.id === diktat.id)).toHaveProperty("units", diktat.units);
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "empty-units", operations: [{ op: "remove", target: { ...target, unitId: diktat.units![0].id } }] })).toThrow();
});

test("an exact semantic no-op retains the existing checksum and version", () => {
  const original = cards();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: original.manifest.bundleId, operations: [{ op: "set", target: { entityType: "flashcard", entityId: "card" }, field: "front", value: "Satu" }] });
  expect((result.bundle as ValidRevisionProductBundle).checksum).toBe(original.checksum);
  expect(result.impact.changed).toBe(false);
});

test("remove-and-add of an existing identity cannot rewrite managed attribution or stable keys", () => {
  const original = ideas();
  const first = original.entities.ideas[0];
  for (const replacement of [{ ...first, stableKey: `${first.stableKey}-forged` }, { ...first, creatorId: "another-admin" }]) {
    expect(() => buildRevisionArtifact({ kind: "idea", original, bundleId: "revision", operations: [
      { op: "remove", target: { entityType: "idea", entityId: first.id } },
      { op: "add", target: { entityType: "idea", entityId: first.id }, value: replacement },
    ] })).toThrow("REVISION_MANAGED_FIELD");
  }
  const productOriginal = cards();
  const product = productOriginal.products[1];
  expect(() => buildRevisionArtifact({ kind: "product", original: productOriginal, bundleId: "revision", operations: [
    { op: "remove", target: { entityType: "flashcard", entityId: product.id } },
    { op: "add", target: { entityType: "flashcard", entityId: product.id }, value: { ...product, curatorId: "another-admin" } },
  ] })).toThrow("REVISION_MANAGED_FIELD");
});

test("dependency-only changes create a downstream revision while preserving its authored content", () => {
  const original = collection();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "dependency", entityId: "idea-edge" }, field: "freshness", value: "STALE" }] });
  expect(result.impact.changed).toBe(true);
  expect(result.impact.changedEntities.some(value => value.entityId === "collection")).toBe(true);
  expect(result.impact.dependentEntityIds).toContain("collection");
  expect(result.impact.reviewInvalidations).toContainEqual({ entityId: "collection", unitIds: [], reason: "DEPENDENCY_CONTEXT_CHANGED" });
  expect((result.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "idea-edge")?.freshness).toBe("STALE");
  const product = (result.bundle as ValidRevisionProductBundle).products[0];
  expect(product.version).toBe(original.products[0].version + 1);
  if (product.productType !== "solution_collection" || original.products[0].productType !== "solution_collection") throw new Error("FIXTURE_TYPE");
  expect(product.collection).toEqual(original.products[0].collection);
});

test("a V3 product patch changes only its own independent version and leaves the original immutable", () => {
  const original = cards();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "flashcard", entityId: "card" }, field: "front", value: "Berapa satu tambah satu?" }] });
  const revised = result.bundle as ValidRevisionProductBundle;
  expect(revised.products[0]).toEqual(original.products[0]);
  expect(revised.products[1].version).toBe(2);
  expect(original.products[1].version).toBe(1);
  expect(result.impact.unchangedEntityIds).toContain("set");
  expect(result.impact.structureChanged).toBe(false);
});

test("stable-ID fields edit an individual worked step and bind V5 dependencies to the new version", () => {
  const original = collection();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "solution_collection", entityId: "collection", itemId: "item" }, field: "steps[step].reasonMarkdown", value: "Setiap kelompok menyumbang satu satuan." }] });
  const revised = result.bundle as ValidRevisionProductBundle;
  const product = revised.products[0];
  if (product.productType !== "solution_collection") throw new Error("FIXTURE_TYPE");
  expect(product.collection.items[0].steps[0].reasonMarkdown).toBe("Setiap kelompok menyumbang satu satuan.");
  expect(product.version).toBe(2);
  expect(revised.dependencies.every(edge => edge.downstreamHash === product.generationHash && edge.downstreamVersion === 2)).toBe(true);
  expect(result.impact.changedUnits).toContainEqual({ entityId: "collection", unitType: "item", unitId: "item", change: "changed" });
  expect(result.impact.structureChanged).toBe(false);
  expect(result.impact.evidenceInvalidations).toEqual([]);
});

test("collection steps can be added, reordered and removed by stable ID", () => {
  const original = collection();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [
    { op: "add", target: { entityType: "solution_collection", entityId: "collection", itemId: "item" }, field: "steps[new-step]", value: { id: "new-step", operationMarkdown: "Periksa hasil.", reasonMarkdown: "Gunakan operasi invers." } },
    { op: "move", target: { entityType: "solution_collection", entityId: "collection", itemId: "item" }, field: "steps[new-step]", beforeId: "step" },
    { op: "remove", target: { entityType: "solution_collection", entityId: "collection", itemId: "item" }, field: "steps[step]" },
  ] });
  const product = (result.bundle as ValidRevisionProductBundle).products[0];
  if (product.productType !== "solution_collection") throw new Error("FIXTURE_TYPE");
  expect(product.collection.items[0].steps.map(step => step.id)).toEqual(["new-step"]);
});

test("collection title changes synchronize the enclosing identity instead of silently disappearing", () => {
  const result = buildRevisionArtifact({ kind: "product", original: collection(), bundleId: "revision", operations: [{ op: "set", target: { entityType: "solution_collection", entityId: "collection" }, field: "title", value: "Pembahasan baru" }] });
  const product = (result.bundle as ValidRevisionProductBundle).products[0];
  if (product.productType !== "solution_collection") throw new Error("FIXTURE_TYPE");
  expect(product.title).toBe("Pembahasan baru");
  expect(product.collection.title).toBe("Pembahasan baru");
});

test("relevant V4 Article edits stale a derived Diktat, and authored regeneration closes the recovery loop", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  if (article.productType !== "article") throw new Error("FIXTURE_TYPE");
  const section = article.sections.find(value => value.blocks.some(block => block.id === "block-ed-exp-def"))!;
  const block = section.blocks.find(value => value.id === "block-ed-exp-def")!;
  const changed = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "article", entityId: article.id, sectionId: section.id, blockId: block.id }, field: `parts[${block.id}-prose].markdown`, value: "Penjelasan revisi tentang limit dan toleransi." }] });
  const changedBundle = changed.bundle as ValidRevisionProductBundle;
  expect(changedBundle.dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("STALE");
  expect(changed.impact.blockers.some(blocker => blocker.entityId === "local-diktat")).toBe(true);
  const derived = changedBundle.products.find(product => product.productType === "diktat")!;
  if (derived.productType !== "diktat") throw new Error("FIXTURE_TYPE");
  const originalDerived = original.products.find(product => product.productType === "diktat")!;
  expect(derived.contentMarkdown).toBe(originalDerived.productType === "diktat" ? originalDerived.contentMarkdown : "");
  expect(() => buildRevisionArtifact({ kind: "product", original: changedBundle, bundleId: "revision", operations: [{ op: "set", target: { entityType: "dependency", entityId: "local-lineage" }, field: "freshness", value: "UP_TO_DATE" }] })).toThrow("REVISION_DERIVED_CONTENT_UPDATE_REQUIRED");
  const recovered = buildRevisionArtifact({ kind: "product", original: changedBundle, bundleId: "revision", operations: [{ op: "set", target: { entityType: "diktat", entityId: "local-diktat" }, field: "units[local-summary].parts[summary-heading].markdown", value: "## Ringkasan limit yang ditinjau ulang" }] });
  const recoveredBundle = recovered.bundle as ValidRevisionProductBundle;
  expect(recoveredBundle.dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("UP_TO_DATE");
  expect(recovered.impact.evidenceInvalidations).toContainEqual({ entityId: "local-diktat", reason: "PRINT_SOURCE_CHANGED" });
  expect(recovered.impact.reviewInvalidations.some(value => value.entityId === "local-diktat")).toBe(true);
});

function derivedFixture(twoUnits = false) {
  let bundle = buildLocalVerificationFixture().bundle as ValidRevisionProductBundle;
  const initial = bundle.products.find(product => product.productType === "diktat")!;
  if (initial.productType !== "diktat" || !initial.units) throw new Error("FIXTURE_DIKTAT_REQUIRED");
  if (twoUnits) bundle = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "two-units", operations: [{
    op: "add", target: { entityType: "diktat", entityId: initial.id, unitId: "second-summary" }, value: {
      ...initial.units[0], id: "second-summary", parts: initial.units[0].parts.map(part => ({ ...part, id: `second-${part.id}` })),
    },
  }] }).bundle as ValidRevisionProductBundle;
  const article = bundle.products.find(product => product.productType === "article")!;
  const diktat = bundle.products.find(product => product.productType === "diktat")!;
  if (article.productType !== "article" || diktat.productType !== "diktat" || !diktat.units) throw new Error("FIXTURE_TYPE");
  const section = article.sections.find(value => value.blocks.some(block => block.id === "block-ed-exp-def"))!;
  const change = { op: "set" as const, target: { entityType: "article", entityId: article.id, sectionId: section.id, blockId: "block-ed-exp-def" }, field: "parts[block-ed-exp-def-prose].markdown", value: "Penjelasan baru menjaga urutan toleransi keluaran lalu batas jarak masukan." };
  const changed = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "changed-source", operations: [change] });
  const current = changed.bundle as ValidRevisionProductBundle;
  const source = current.products.find(product => product.id === article.id)!;
  const review = { entityId: diktat.id, sourceArticleId: article.id, expectedArticleHash: source.generationHash,
    unitIds: [diktat.units[0].id], notes: "Saya memeriksa rumus, syarat, arti, dan rujukan; isi ringkasan tetap tepat untuk artikel ini." };
  return { bundle, article, diktat, changed, current, review };
}

test("unreferenced Article sections and document titles do not require a fake Diktat edit", () => {
  const { bundle, article } = derivedFixture();
  const overview = article.sections.find(section => section.kind === "overview")!;
  for (const operation of [
    { op: "set" as const, target: { entityType: "article", entityId: article.id }, field: "title", value: "Judul artikel yang lebih jelas" },
    { op: "set" as const, target: { entityType: "article", entityId: article.id, sectionId: overview.id, blockId: overview.blocks[0].id }, field: `parts[${overview.blocks[0].id}-prose].markdown`, value: "Pengantar baru sebelum pembahasan limit." },
  ]) {
    const result = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "unrelated-source", operations: [operation] });
    expect((result.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("UP_TO_DATE");
    expect(result.impact.derivedReviewRequirements).toEqual([]);
  }
});

test("an exact explicit review rebinds unchanged summary prose and retains source hash audit evidence", () => {
  const { article, diktat, changed, current, review } = derivedFixture();
  const reviewed = buildRevisionArtifact({ kind: "product", original: current, bundleId: "reviewed-source", operations: [],
    priorDerivedReviewRequirements: changed.impact.derivedReviewRequirements, derivedContentReviews: [review] });
  const bundle = reviewed.bundle as ValidRevisionProductBundle;
  const summary = bundle.products.find(product => product.id === diktat.id)!;
  expect(summary).toHaveProperty("units", diktat.units);
  expect(summary).toHaveProperty("contentMarkdown", diktat.contentMarkdown);
  expect(bundle.dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("UP_TO_DATE");
  expect(reviewed.impact.appliedDerivedContentReviews).toEqual([{ ...review, previousArticleHash: article.generationHash }]);
  expect(reviewed.impact.derivedReviewRequirements).toEqual([]);
  expect(summary.version).toBeGreaterThan(current.products.find(product => product.id === summary.id)!.version);
  for (const [invalid, error] of [
    [{ ...review, expectedArticleHash: article.generationHash }, "REVISION_DERIVED_REVIEW_STALE"],
    [{ ...review, unitIds: ["unknown-unit"] }, "REVISION_DERIVED_REVIEW_UNIT_NOT_FOUND"],
    [{ ...review, notes: "ok" }, "REVISION_DERIVED_REVIEW_INVALID"],
    [{ ...review, sourceArticleId: "wrong-article" }, "REVISION_DERIVED_REVIEW_STALE"],
  ] as Array<[typeof review, string]>) expect(() => buildRevisionArtifact({ kind: "product", original: current, bundleId: "invalid-review", operations: [], derivedContentReviews: [invalid] })).toThrow(error);
});

test("partial review or a one-unit edit never clears other pending derived units", () => {
  const { current, changed, review } = derivedFixture(true);
  const partial = buildRevisionArtifact({ kind: "product", original: current, bundleId: "partial-review", operations: [],
    priorDerivedReviewRequirements: changed.impact.derivedReviewRequirements, derivedContentReviews: [review] });
  expect(partial.impact.changed).toBe(true);
  expect((partial.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("STALE");
  expect(partial.impact.derivedReviewRequirements?.[0].unitIds).toEqual(["second-summary"]);
  const finished = buildRevisionArtifact({ kind: "product", original: partial.bundle, bundleId: "finished-review", operations: [],
    priorDerivedReviewRequirements: partial.impact.derivedReviewRequirements, derivedContentReviews: [{ ...review, unitIds: ["second-summary"] }] });
  expect((finished.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("UP_TO_DATE");
  const edited = buildRevisionArtifact({ kind: "product", original: current, bundleId: "one-unit-edit", operations: [{
    op: "set", target: { entityType: "diktat", entityId: review.entityId, unitId: review.unitIds[0] }, field: "parts[summary-heading].markdown", value: "## Ringkasan yang saya perbarui",
  }], priorDerivedReviewRequirements: changed.impact.derivedReviewRequirements });
  expect(edited.impact.derivedReviewRequirements?.[0].unitIds).toEqual(["second-summary"]);
  expect((edited.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("STALE");
});

test("relevant Idea and source pin changes require explicit derived review", () => {
  const { bundle, article } = derivedFixture();
  for (const operation of [
    { op: "set" as const, target: { entityType: "article", entityId: article.id }, field: "ideaLinks", value: article.ideaLinks.map(link => ({ ...link, semanticHash: "e".repeat(64) })) },
    { op: "set" as const, target: { entityType: "article", entityId: article.id }, field: "sourceRefs", value: article.sourceRefs.map(ref => ({ ...ref, excerptIds: [...ref.excerptIds, "new-source-excerpt"] })) },
  ]) {
    const result = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "new-source-pin", operations: [operation] });
    expect((result.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("STALE");
    expect(result.impact.derivedReviewRequirements?.[0].unitIds).toEqual(["local-summary"]);
  }
});

test("a changed source visual refreshes its generated snapshot but still requires derived review", () => {
  const { bundle, article, diktat } = derivedFixture();
  const changed = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "visual-revision", operations: [{
    op: "set", target: { entityType: "article", entityId: article.id }, field: `visuals[${article.visuals![0].id}].label`, value: "Hubungan batas jarak masukan dan keluaran",
  }] });
  const current = changed.bundle as ValidRevisionProductBundle;
  const summary = current.products.find(product => product.id === diktat.id)!;
  expect(current.dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("STALE");
  expect(changed.impact.derivedReviewRequirements?.[0].unitIds).toEqual(["local-summary"]);
  if (summary.productType !== "diktat") throw new Error("FIXTURE_TYPE");
  expect(summary.units![0].parts.find(part => part.kind === "visual_ref")).not.toEqual(diktat.units![0].parts.find(part => part.kind === "visual_ref"));
  expect(changed.impact.derivedVisualChanges).toEqual([expect.objectContaining({ entityId: diktat.id, unitId: "local-summary", visualId: article.visuals![0].id, previousVisualHash: expect.stringMatching(/^[a-f0-9]{64}$/), visualHash: expect.stringMatching(/^[a-f0-9]{64}$/) })]);
  expect(changed.impact.derivedVisualChanges![0].previousVisualHash).not.toBe(changed.impact.derivedVisualChanges![0].visualHash);
  const reviewed = buildRevisionArtifact({ kind: "product", original: current, bundleId: "visual-reviewed", operations: [], priorDerivedReviewRequirements: changed.impact.derivedReviewRequirements,
    derivedContentReviews: [{ entityId: diktat.id, sourceArticleId: article.id, expectedArticleHash: current.products.find(product => product.id === article.id)!.generationHash, unitIds: ["local-summary"], notes: "Grafik kini memakai label baru; rumus, arti dan syarat ringkasan tetap tepat." }] });
  expect((reviewed.bundle as ValidRevisionProductBundle).dependencies.find(edge => edge.id === "local-lineage")?.freshness).toBe("UP_TO_DATE");
});

test("missing or ambiguous source element references cannot be cleared with an explicit review", () => {
  const { article, diktat } = derivedFixture();
  const review = { entityId: diktat.id, sourceArticleId: article.id, expectedArticleHash: article.generationHash, unitIds: ["local-summary"], notes: "Isi ringkasan telah saya baca ulang untuk sumber saat ini." };
  const noRefs = { ...diktat, units: diktat.units!.map(unit => ({ ...unit, sourceElementRefs: [] })) };
  expect(() => assessDerivedContent({ previous: noRefs, current: noRefs, previousArticle: article, article, wasStale: true, review })).toThrow("REVISION_DERIVED_REVIEW_SOURCE_REQUIRED");
  const ambiguous = structuredClone(article);
  ambiguous.sections[0].blocks[0].parts!.push({ id: "local-epsilon-distance", kind: "markdown", markdown: "Ambiguous source" });
  expect(() => assessDerivedContent({ previous: diktat, current: diktat, previousArticle: ambiguous, article: ambiguous, wasStale: true, review })).toThrow("REVISION_DERIVED_REVIEW_SOURCE_REQUIRED");
});

test("an unrelated card edit advances only the Diktat evidence identity needed for its new PDF", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  const shared = { ...common, courseId: article.courseId, chapterId: article.chapterId, ideaLinks: article.ideaLinks, sourceRefs: article.sourceRefs };
  const withCards = buildRevisionArtifact({ kind: "product", original, bundleId: "with-cards", operations: [
    { op: "add", target: { entityType: "flashcard_set", entityId: "set" }, value: { ...shared, id: "set", productType: "flashcard_set", title: "Kartu", cards: ["card"] } },
    { op: "add", target: { entityType: "flashcard", entityId: "card" }, value: { ...shared, id: "card", productType: "flashcard", setId: "set", front: "Satu", back: "Dua", atomic: true } },
  ] }).bundle as ValidRevisionProductBundle;
  const before = withCards.products.find(product => product.productType === "diktat")!;
  const revised = buildRevisionArtifact({ kind: "product", original: withCards, bundleId: "card-edit", operations: [{ op: "set", target: { entityType: "flashcard", entityId: "card" }, field: "back", value: "Penjelasan jawaban diperbaiki." }] });
  const bundle = revised.bundle as ValidRevisionProductBundle;
  const after = bundle.products.find(product => product.productType === "diktat")!;
  expect(after.version).toBe(before.version + 1);
  if (before.productType !== "diktat" || after.productType !== "diktat") throw new Error("FIXTURE_TYPE");
  expect(after.contentMarkdown).toBe(before.contentMarkdown);
  expect(after.units).toEqual(before.units);
  expect(bundle.products.find(product => product.id === article.id)).toEqual(article);
  expect(bundle.dependencies.find(edge => edge.downstreamEntityId === after.id)?.downstreamVersion).toBe(after.version);
  expect(revised.impact.evidenceInvalidations).toContainEqual({ entityId: after.id, reason: "PRINT_CONTEXT_CHANGED" });
  const reused = buildRevisionArtifact({ kind: "product", original: withCards, bundleId: "verified-card-edit",
    preserveUnchangedDiktatIds: [before.id], operations: [{ op: "set", target: { entityType: "flashcard", entityId: "card" }, field: "back", value: "Penjelasan jawaban diperbaiki." }] });
  expect((reused.bundle as ValidRevisionProductBundle).products.find(product => product.id === before.id)).toEqual(before);
  expect(reused.impact.evidenceInvalidations.some(value => value.entityId === before.id)).toBe(false);
  const changed = buildRevisionArtifact({ kind: "product", original: withCards, bundleId: "changed-summary",
    preserveUnchangedDiktatIds: [before.id], operations: [{ op: "set", target: { entityType: "diktat", entityId: before.id }, field: "title", value: "Ringkasan dengan judul baru" }] });
  expect((changed.bundle as ValidRevisionProductBundle).products.find(product => product.id === before.id)!.version).toBeGreaterThan(before.version);
});

test("a V4 block can be added structurally without dropping the archive or original asset bytes", () => {
  const original = buildLocalVerificationFixture().bundle;
  const article = original.products.find(product => product.productType === "article")!;
  if (article.productType !== "article") throw new Error("FIXTURE_TYPE");
  const section = article.sections[0];
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "revision", operations: [{ op: "add", target: { entityType: "article", entityId: article.id, sectionId: section.id, blockId: "extra-block" }, value: { ...section.blocks[0], id: "extra-block", blockType: "explanation", parts: [{ id: "extra-part", kind: "markdown", markdown: "Penjelasan tambahan." }], contentMarkdown: "", visualIds: [] } }] });
  const revised = (result.bundle as ValidRevisionProductBundle).products.find(product => product.productType === "article")!;
  if (revised.productType !== "article") throw new Error("FIXTURE_TYPE");
  expect(revised.sections[0].blocks.at(-1)?.id).toBe("extra-block");
  expect(result.impact.structureChanged).toBe(true);
  for (const [path, bytes] of original.files) if (!original.manifest.entityFiles.some(file => file.path === path) && path !== "manifest.json") expect(result.bundle.files.get(path)).toEqual(bytes);
});

test("Idea revisions update meaning and retain valid source provenance without changing the source", () => {
  const original = ideas();
  const result = buildRevisionArtifact({ kind: "idea", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "idea", entityId: original.entities.ideas[0].id }, field: "conciseExplanation", value: "Kecepatan menyatakan perubahan posisi per satuan waktu." }] });
  const revised = result.bundle as ValidatedIdeaBundle;
  expect(revised.entities.ideas[0].version).toBe(2);
  expect(revised.entities.ideas[0].semanticHash).not.toBe(original.entities.ideas[0].semanticHash);
  expect(revised.entities.provenance).toEqual(original.entities.provenance);
  expect(revised.entities.sourceMaterials).toEqual(original.entities.sourceMaterials);
  expect(original.entities.ideas[0].version).toBe(1);
});

test("provenance-only changes invalidate the associated Idea while preserving its meaning hash", () => {
  const original = ideas();
  const result = buildRevisionArtifact({ kind: "idea", original, bundleId: "revision", operations: [{ op: "set", target: { entityType: "provenance", entityId: original.entities.provenance[0].id }, field: "note", value: "Rentang sumber ditinjau kembali." }] });
  const revised = result.bundle as ValidatedIdeaBundle;
  expect(revised.entities.ideas[0].version).toBe(2);
  expect(revised.entities.ideas[0].semanticHash).toBe(original.entities.ideas[0].semanticHash);
  expect(result.impact.provenanceChanged).toBe(true);
});

test("V2 and V3 Idea English overlays keep dependency pins and exact source evidence", () => {
  for (const version of [2, 3] as const) {
    const original = ideas(version);
    const first = original.entities.ideas[0];
    const target = { entityType: "idea", entityId: first.id };
    const translations = { en: { canonicalStatement: "Velocity is displacement per unit of time." } };
    const build = (operations: RevisionPatchOperation[]) =>
      buildRevisionArtifact({ kind: "idea", original, bundleId: original.manifest.bundleId, operations });
    const result = build([{ op: "set", target, field: "translations", value: translations }]);
    const revised = result.bundle as ValidatedIdeaBundle;
    expect(revised.manifest.schemaVersion).toBe(original.manifest.schemaVersion);
    expect(revised.canonicalChecksum).not.toBe(original.canonicalChecksum);
    expect(revised.entities.ideas[0]).toEqual({ ...first, translations });
    expect(revised.entities.provenance).toEqual(original.entities.provenance);
    expect(revised.files.get("sources/kinematika.md")).toEqual(original.files.get("sources/kinematika.md"));
    expect(result.impact.changedEntities).toContainEqual(expect.objectContaining({ entityId: first.id, version: first.version }));
    expect(() => build([{ op: "set", target, field: "translations", value: { en: { latex: "x" } } }])).toThrow("REVISION_ARTIFACT_INVALID");
    if (version === 2) expect(() => build([{ op: "set", target, field: "canonicalStatement", value: "Makna baru." }])).toThrow("REVISION_IDEA_V2_TRANSLATIONS_ONLY");
  }
});

test("a new Idea, its provenance and section membership are validated as one structural patch", () => {
  const original = ideas(), first = original.entities.ideas[0], proof = original.entities.provenance[0];
  const result = buildRevisionArtifact({ kind: "idea", original, bundleId: "revision", operations: [
    { op: "add", target: { entityType: "idea", entityId: "idea-position" }, value: { ...first, id: "idea-position", stableKey: "position", code: "KIN-POSITION", canonicalStatement: "Posisi menunjukkan letak benda." } },
    { op: "add", target: { entityType: "provenance", entityId: "proof-position" }, value: { ...proof, id: "proof-position", ideaId: "idea-position" } },
    { op: "set", target: { entityType: "learning_section", entityId: "section-motion" }, field: "primaryIdeaIds", value: [first.id, "idea-position"] },
  ] });
  expect((result.bundle as ValidatedIdeaBundle).entities.ideas).toHaveLength(2);
  expect(result.impact.addedEntities.some(value => value.entityId === "idea-position")).toBe(true);
  expect(result.impact.structureChanged).toBe(true);
  expect(() => buildRevisionArtifact({ kind: "idea", original, bundleId: "invalid", operations: [{ op: "remove", target: { entityType: "idea", entityId: first.id } }] })).toThrow("REVISION_ARTIFACT_INVALID");
});

test("restoration rebases content versions without changing a stable identity or old artifact", () => {
  const original = cards();
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "restored", operations: [], versionOverrides: { card: 8 } });
  const revised = result.bundle as ValidRevisionProductBundle;
  expect(revised.products[1].id).toBe("card");
  expect(revised.products[1].version).toBe(8);
  expect(revised.products[1].generationHash).not.toBe(original.products[1].generationHash);
  expect(original.products[1].version).toBe(1);
  expect(() => buildRevisionArtifact({ kind: "product", original: revised, bundleId: "bad", operations: [], versionOverrides: { card: 1 } })).toThrow("REVISION_VERSION_OVERRIDE_INVALID");
});

test("protected fields, array positions, unsafe objects, invalid references and V2 fail closed", () => {
  const original = collection();
  for (const field of ["generationHash", "collection.course.id", "collection.items.0.title", "collection.items[0].title", "constructor.prototype", "collection.__proto__"]) {
    expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid", operations: [{ op: "set", target: { entityType: "solution_collection", entityId: "collection" }, field, value: "changed" }] })).toThrow("REVISION_MANAGED_FIELD");
  }
  const unsafe = JSON.parse('{"__proto__":{"polluted":true}}');
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid", operations: [{ op: "set", target: { entityType: "solution_collection", entityId: "collection" }, field: "title", value: unsafe }] })).toThrow("REVISION_UNSAFE_FIELD");
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid", operations: [{ op: "remove", target: { entityType: "solution_collection", entityId: "collection", itemId: "item" } }] })).toThrow("REVISION_ARTIFACT_INVALID");
  const v2 = { ...cards(), manifest: { ...cards().manifest, schemaVersion: "product-bundle.v2" as const } };
  expect(() => buildRevisionArtifact({ kind: "product", original: v2, bundleId: "invalid", operations: [] })).toThrow("REVISION_PROFILE_UNSUPPORTED");
});

test("invalid canonical references retain structured findings instead of an opaque error", () => {
  const original = ideas();
  let error: unknown;
  try {
    buildRevisionArtifact({ kind: "idea", original, bundleId: "invalid-reference", operations: [
      { op: "remove", target: { entityType: "idea", entityId: original.entities.ideas[0].id } },
    ] });
  } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe("REVISION_ARTIFACT_INVALID");
  const failure = authoringFailureDiagnostics(error);
  expect(failure.category).toBe("content");
  expect(failure.diagnosticCount).toBeGreaterThan(0);
  expect(failure.diagnostics.every(issue => issue.code && issue.reason)).toBe(true);
  const bounded = revisionValidationError("REVISION_ARTIFACT_INVALID", Array.from({ length: AUTHORING_DIAGNOSTIC_LIMIT + 5 }, () => ({ code: "ARTICLE_PART_ID_DUPLICATE", message: "Duplicate part" })));
  expect((bounded as Error & { issues: unknown[] }).issues).toHaveLength(AUTHORING_DIAGNOSTIC_LIMIT);
  expect(bounded).toHaveProperty("issueCount", AUTHORING_DIAGNOSTIC_LIMIT + 5);
});

test("unknown target IDs and conflicting insertion identities are rejected instead of silently ignored", () => {
  const original = cards();
  const operations: RevisionPatchOperation[] = [{ op: "set", target: { entityType: "flashcard", entityId: "missing" }, field: "front", value: "Changed" }];
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid", operations })).toThrow("REVISION_TARGET_NOT_FOUND");
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "invalid", operations: [{ op: "add", target: { entityType: "flashcard", entityId: "different-id" }, value: original.products[1] }] })).toThrow("REVISION_ID_CONFLICT");
});


test("artifact operation bounds match the advertised 128-operation MCP contract", () => {
  const original = cards();
  const operation: RevisionPatchOperation = { op: "set", target: { entityType: "flashcard", entityId: "card" }, field: "front", value: "Updated front" };
  const operations = Array.from({ length: 128 }, () => operation);
  const result = buildRevisionArtifact({ kind: "product", original, bundleId: "bounded", operations });
  expect(result.impact.changedEntities.map(item => item.entityId)).toEqual(["card"]);
  expect(() => buildRevisionArtifact({ kind: "product", original, bundleId: "too-many", operations: [...operations, operation] })).toThrow("REVISION_INPUT_INVALID");
});

test("an ambiguous logical Product identity cannot be silently rebased", () => {
  const original = cards();
  const card = original.products.find(product => product.productType === "flashcard")!;
  const ambiguous = { ...original, products: [...original.products, { ...card, version: 2 }] };
  expect(() => buildRevisionArtifact({ kind: "product", original: ambiguous, bundleId: "ambiguous", operations: [] })).toThrow("REVISION_AMBIGUOUS_ENTITY_ID");
});
