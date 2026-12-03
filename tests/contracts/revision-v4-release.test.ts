import "../helpers/server-only-preload";
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { zipSync } from "fflate";
import * as schema from "@/db/schema";
import { readCourseDocumentTranslation, writeCourseDocumentTranslation } from "@/lib/academic/course-text-document";
import { computeIdeaBundleChecksum, serializeDeterministically, validateIdeaBundle, type ValidatedIdeaBundle } from "@/lib/bundle/idea-bundle-v2";
import { computeProductBundleChecksum, parseProductBundle, productEntitySchema, type ProductBundleValidation, type ProductEntity, type ProductDependency } from "@/lib/bundle/product-validator";
import { finalizeProductBundleDraft } from "@/lib/bundle/product-draft";
import { materializeAuthoredDiktat } from "@/lib/materials/diktat-v4";
import { productVersionId } from "@/lib/bundle/product-identity";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import { buildRevisionArtifact } from "@/lib/authoring/revision-artifact";
import { parseAdmittedProductBundle } from "@/lib/bundle/product-staged-worker";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { limitChapterUpgrade } from "../fixtures/authoring/chapter-article-upgrade";
import * as realRuntime from "@/lib/compute/product-v4-runtime-binding";
import { parseProductV4VerificationReceipt, type ProductV4ObservedCheck, type ProductV4VerificationRequirement } from "@/lib/bundle/product-v4-verification";
import { computeProductV4SectionSemanticHash } from "@/lib/bundle/product-v4-review";
import { productPedagogyFingerprint } from "@/lib/bundle/product-review-gate";
import { PEDAGOGIC_CRITERION_IDS, QUALITY_POLICY_VERSION } from "@/lib/materials/quality-policy";
import { PRODUCT_DIKTAT_PRINT_PROFILE } from "@/lib/bundle/product-diktat-pdf";
import { buildProductVerificationKey } from "@/lib/storage/keys";
import { asAppTestTransaction, createPostgresTestDb } from "../helpers/postgres";
import { chapterMigrationArchives } from "../helpers/chapter-migration-writer-archives";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";
import * as canonicalLocks from "@/lib/vectorize/canonical-locks";

// Integration boundary: real PostgreSQL constraints, archive parsing, runtime
// dependency binding, signed receipt machinery, PDF persistence, review gates,
// publication and atomic release coordinator. Only storage, job delivery,
// installed-renderer fingerprint and browser/PDF execution are substituted.
// The synthetic artifacts below are NOT evidence of actual browser/PDF quality.
const { client, testDb } = await createPostgresTestDb();
const objects = new Map<string, Uint8Array>();
const originalDb = { ...await import("@/db") };
const originalStorage = { ...await import("@/lib/storage") };
const originalDispatch = { ...await import("@/lib/vector-sync-dispatch") };
const originalJobs = { ...await import("@/jobs/client") };
const originalRuntime = { ...realRuntime };
const originalLocks = { ...canonicalLocks };
let afterCanonicalLocks: ((tx: Parameters<typeof canonicalLocks.lockCanonicalIdentities>[0]) => Promise<void>) | undefined;
const buildRealBinding = realRuntime.buildProductV4RuntimeBinding;
const previousSecret = process.env.BETTER_AUTH_SECRET;
const previousBrowser = process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
const previousOrigins = { app: process.env.NEXT_PUBLIC_APP_URL, auth: process.env.BETTER_AUTH_URL, environment: process.env.ZYX_ENVIRONMENT };
process.env.BETTER_AUTH_SECRET = "local-test-only-revision-verification-signing-secret";
process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "cloudflare";
process.env.NEXT_PUBLIC_APP_URL = process.env.BETTER_AUTH_URL = "https://staging.zyxacademy.com";
process.env.ZYX_ENVIRONMENT = "staging";
let renders = 0, pdfRenders = 0, deliveries = 0;
const checkpoint = (phase: string) => { if (process.env.ZYX_REVISION_V4_TEST_TRACE === "1") console.info(`[revision-v4-test] ${phase}`); };
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/storage", () => ({ ...originalStorage, storage: {
  download: async (key: string) => {
    const value = objects.get(key);
    if (!value) throw Object.assign(new Error("Fixture object absent"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
    return new Uint8Array(value);
  },
  upload: async (bytes: Uint8Array, _filename: string, _mime: string, input: { key: string }) => { objects.set(input.key, new Uint8Array(bytes)); return { key: input.key, url: "memory", size: bytes.length }; },
} }));
mock.module("@/lib/vector-sync-dispatch", () => ({ dispatchVectorSync: async () => undefined }));
mock.module("@/lib/vectorize/canonical-locks", () => ({ ...originalLocks,
  async lockCanonicalIdentities(...args: Parameters<typeof canonicalLocks.lockCanonicalIdentities>) {
    await originalLocks.lockCanonicalIdentities(...args);
    const change = afterCanonicalLocks;
    afterCanonicalLocks = undefined;
    await change?.(args[0]);
  },
}));
mock.module("@/jobs/client", () => ({ inngest: { send: async () => { deliveries++; return { ids: [] }; } } }));
const fixedHash = "a".repeat(64);
async function fixtureBinding(input: Parameters<typeof buildRealBinding>[0], read?: Parameters<typeof buildRealBinding>[2], connection?: Parameters<typeof buildRealBinding>[3], unstaged = false) {
  // The mocked runtime executes against PGlite even when its public port is
  // typed as the production driver. Keep that adapter local to this fixture.
  const database = (connection ?? testDb) as unknown as typeof testDb;
  return buildRealBinding(input, {
  async course() { return { id: "course-physics", legacyCourseId: "legacy-physics" }; },
  async figure(): Promise<never> { throw new Error("NO_SOURCE_FIGURES_IN_FIXTURE"); },
  async download(): Promise<never> { throw new Error("NO_REMOTE_ASSETS_IN_FIXTURE"); },
  async logicRuntime() { return { logicChecksum: fixedHash, contractChecksum: fixedHash, playbookChecksum: fixedHash }; },
  async runtime() { return { rendererChecksum: fixedHash, fontChecksum: fixedHash, contractChecksum: fixedHash, playbookChecksum: fixedHash, printProfile: PRODUCT_DIKTAT_PRINT_PROFILE }; },
  async dependencies(bundle) {
    const { assertProspectiveReleaseDependencies } = await import("@/lib/authoring/revision-verification-context");
    const [importRow] = await database.select().from(schema.imporBundle).where(eq(schema.imporBundle.id, input.row.id));
    if (!importRow?.validationReport.revisionVerificationContext) {
      const current = await assertProspectiveReleaseDependencies({ productBundle: bundle, ideaDrafts: [], scope: { courseId: "course-physics" }, connection: database as unknown as NonNullable<Parameters<typeof assertProspectiveReleaseDependencies>[0]["connection"]> });
      return current.dependencies;
    }
    // Read the authoritative rows without pretending the candidate is live.
    // A prospective context is resolved by the separate attested port below.
    const ideas = await database.select().from(schema.ide);
    const sources = await database.select().from(schema.sumberMateri);
    const chunks = await database.select().from(schema.potonganSumber);
    const rows: realRuntime.ProductV4LiveDependency[] = [
      ...ideas.map(row => ({ type: "idea" as const, id: row.id, version: row.version, hash: row.semanticHash, status: row.status, courseId: row.mataKuliahId })),
      ...sources.map(row => ({ type: "source_material" as const, id: row.id, version: row.version, hash: row.checksum, status: row.status, courseId: row.mataKuliahId })),
      ...chunks.map(row => ({ type: "source_chunk" as const, id: row.id, version: row.sourceVersion, hash: row.checksum, status: sources.find(source => source.id === row.sumberMateriId)!.status, courseId: "course-physics", sourceId: row.sumberMateriId })),
    ];
    return rows;
  },
  revisionDependencies: unstaged ? undefined : async value => {
    const { resolveRevisionVerificationContext } = await import("@/lib/authoring/revision-verification-context");
    return resolveRevisionVerificationContext(value, database as unknown as NonNullable<Parameters<typeof resolveRevisionVerificationContext>[1]>);
  },
  }, read, connection);
}
mock.module("@/lib/compute/product-v4-runtime-binding", () => ({ ...originalRuntime,
  buildProductV4RuntimeBinding: (input: Parameters<typeof buildRealBinding>[0], _ports?: Parameters<typeof buildRealBinding>[1], read?: Parameters<typeof buildRealBinding>[2], connection?: Parameters<typeof buildRealBinding>[3]) => fixtureBinding(input, read, connection),
  buildProductV4RevisionReuseBinding: (input: Parameters<typeof buildRealBinding>[0]) => fixtureBinding({ ...input, purpose: "pdf" }, undefined, undefined, true),
}));
const revisions = await import("@/lib/authoring/revision-service");
const { provisionPenggunaForNewUser } = await import("@/lib/auth/authorization");
const { getIdeaRevisionReviewContext, reviewIdeaBundleRevision, publishIdeaBundle } = await import("@/lib/bundle/publication");
const { stageProductBundle } = await import("@/lib/bundle/product-staging");
const { publishProductBundle, withdrawProductBundle } = await import("@/lib/bundle/product-publication");
const { createProductV4ApplicationService, getProductV4VerificationReadiness } = await import("@/lib/bundle/product-v4-verification-service");
const { latestProductV4StagingAudit } = await import("@/lib/bundle/product-v4-staging-identity");
const { executePedagogicReview } = await import("@/lib/bundle/product-pedagogic-review");
const { resolveChapterReadingAlias } = await import("@/lib/authoring/chapter-migration-aliases");
const { readChapterReadingHistory } = await import("@/lib/articles/chapter-reading-history");
const { chapterSectionSemanticHashes } = await import("@/lib/authoring/chapter-progress-evidence");
checkpoint("imports ready");
afterAll(async () => {
  mock.module("@/db", () => originalDb);
  mock.module("@/lib/storage", () => originalStorage);
  mock.module("@/lib/vector-sync-dispatch", () => originalDispatch);
  mock.module("@/lib/vectorize/canonical-locks", () => originalLocks);
  mock.module("@/jobs/client", () => originalJobs);
  mock.module("@/lib/compute/product-v4-runtime-binding", () => originalRuntime);
  if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = previousSecret;
  if (previousBrowser === undefined) delete process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER; else process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = previousBrowser;
  for (const [name, value] of [["NEXT_PUBLIC_APP_URL", previousOrigins.app], ["BETTER_AUTH_URL", previousOrigins.auth], ["ZYX_ENVIRONMENT", previousOrigins.environment]] as const) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  await client.close();
});

const encode = (value: unknown) => new TextEncoder().encode(`${serializeDeterministically(value)}\n`);
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const generationHash = (value: Omit<ProductEntity, "generationHash"> | Record<string, unknown>) => sha(encode(value).subarray(0, encode(value).length - 1));
function ideaFixture() {
  const directory = join(process.cwd(), "tests/fixtures/bundles/idea-v2");
  const paths = ["manifest.json", "sources/kinematika.md", "entities/source-materials.json", "entities/source-chunks.json", "entities/ideas.json", "entities/provenance.json", "entities/relations.json"];
  const files = new Map(paths.map(path => [path, new Uint8Array(readFileSync(join(directory, path)))]));
  const read = (path: string) => JSON.parse(new TextDecoder().decode(files.get(path)!));
  const manifest = read("manifest.json"), idea = read("entities/ideas.json")[0], proof = read("entities/provenance.json")[0];
  const section = { id: "section-motion", courseId: idea.courseId, chapterId: idea.chapterId, stableKey: "section-motion", title: "Gerak", slug: "gerak", orderIndex: 0, learningObjective: "Memahami gerak", primaryIdeaIds: [idea.id], supportingIdeaIds: [], sourceChunkIds: [proof.sourceChunkId] };
  manifest.schemaVersion = "idea-bundle.v3";
  files.set("entities/learning-sections.json", encode([section]));
  manifest.entityFiles.push({ path: "entities/learning-sections.json", entityType: "learning_sections", checksum: sha(files.get("entities/learning-sections.json")!), stableIds: [section.id] });
  manifest.bundleChecksum = computeIdeaBundleChecksum(manifest, files); files.set("manifest.json", encode(manifest));
  const parsed = validateIdeaBundle(files); if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
  return { bundle: parsed.data, bytes: zipSync(Object.fromEntries(files), { level: 0 }) };
}
const ideaArchive = ideaFixture();
function productFixture(ideas: ValidatedIdeaBundle) {
  const original = buildLocalVerificationFixture().bundle;
  const idea = ideas.entities.ideas[0], source = ideas.entities.sourceMaterials[0], chunk = ideas.entities.sourceChunks[0];
  const refs = [{ sourceId: source.id, version: source.version, checksum: source.checksum, excerptIds: [chunk.id] }];
  const rewrite = (value: unknown): any => {
    if (Array.isArray(value)) return value.map(rewrite);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "courseId" ? idea.courseId : key === "chapterId" ? idea.chapterId : key === "ideaIds" ? [idea.id] : key === "sourceRefs" ? refs : key === "sourceHash" ? source.checksum : key === "ideaLinks" ? [{ id: idea.id, version: idea.version, semanticHash: idea.semanticHash, weight: 1, role: "primary" }] : rewrite(item)]));
  };
  const remapped = { ...original, manifest: { ...original.manifest, bundleId: "v4-release-initial", courseId: idea.courseId }, products: original.products.map(product => productEntitySchema.parse(rewrite(product))) };
  const finalized = finalizeProductBundleDraft(remapped, { products: [...remapped.products] });
  const article = finalized.bundle.products.find(product => product.productType === "article")!;
  const common = { courseId: article.courseId, chapterId: article.chapterId, version: 1, status: "draft", ideaLinks: article.ideaLinks, sourceRefs: article.sourceRefs, sourceHash: article.sourceHash, creatorId: article.creatorId, curatorId: article.curatorId };
  const setBody = { ...common, id: "release-cards", productType: "flashcard_set", schemaVersion: "flashcard_set.v1", title: "Limit", cards: ["release-card"] };
  const cardBody = { ...common, id: "release-card", productType: "flashcard", schemaVersion: "flashcard.v1", setId: "release-cards", front: "Apa peran delta?", back: "Delta membatasi jarak masukan.", atomic: true };
  const products = [...finalized.bundle.products, productEntitySchema.parse({ ...setBody, generationHash: generationHash(setBody) }), productEntitySchema.parse({ ...cardBody, generationHash: generationHash(cardBody) })];
  const dependencies: ProductDependency[] = [...finalized.bundle.dependencies,
    ...products.map(product => ({ id: `release-idea-${product.id}`, upstreamEntityType: "idea" as const, upstreamEntityId: idea.id, upstreamVersion: idea.version, upstreamHash: idea.semanticHash, downstreamEntityType: product.productType, downstreamEntityId: product.id, downstreamVersion: product.version, downstreamHash: product.generationHash, freshness: "UP_TO_DATE" as const })),
    { id: "release-card-parent", upstreamEntityType: "product", upstreamEntityId: "release-cards", upstreamVersion: 1, upstreamHash: products.find(product => product.id === "release-cards")!.generationHash, downstreamEntityType: "flashcard", downstreamEntityId: "release-card", downstreamVersion: 1, downstreamHash: products.find(product => product.id === "release-card")!.generationHash, freshness: "UP_TO_DATE" },
  ];
  return productArchive(finalized.bundle, finalized.bundle.manifest.bundleId, products, dependencies);
}
function productArchive(base: Extract<ProductBundleValidation, { success: true }>["data"], bundleId: string, products: readonly ProductEntity[], dependencies: readonly ProductDependency[]) {
  const files = new Map(base.files);
  const entityFiles = base.manifest.entityFiles.map(file => { const values = file.entityType === "products" ? products : dependencies; files.set(file.path, encode(values)); return { ...file, stableIds: values.map(value => value.id), checksum: sha(files.get(file.path)!) }; });
  const manifest = { ...base.manifest, bundleId, entityFiles };
  files.set("manifest.json", encode({ ...manifest, bundleChecksum: computeProductBundleChecksum(manifest, files) }));
  const parsed = parseProductBundle(files); if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
  return { bundle: parsed.data, bytes: zipSync(Object.fromEntries(files), { level: 0 }) };
}
const initialProduct = productFixture(ideaArchive.bundle);
const actorId = "local-verification-reviewer";
const rowFor = async (id: string) => (await testDb.select().from(schema.imporBundle).where(eq(schema.imporBundle.id, id)))[0];
const storedBundle = async (id: string) => { const row = await rowFor(id); return parseAdmittedProductBundle(objects.get(row.sourceUriOrKey)!, row); };
const executeFixture = async ({ requirement }: { requirement: ProductV4VerificationRequirement }) => {
  renders++;
  if (requirement.layer === "print") pdfRenders++;
  expect(requirement.artifactType).not.toBe("image/png");
  const bytes = requirement.artifactType === "application/pdf" ? new TextEncoder().encode(`%PDF-1.7\nSYNTHETIC TEST ONLY ${renders}\n%%EOF`) : new TextEncoder().encode("{}");
  const artifacts: ProductV4ObservedCheck["artifacts"] = [{ id: "fixture", mediaType: requirement.artifactType, bytes }];
  return { checkId: requirement.id, status: "PASS" as const, expected: "Injected integration observation", observed: "Synthetic executor, no browser or PDF renderer", artifacts, ...(requirement.layer === "print" ? { pageCount: 1 } : {}) };
};
async function verifyPurpose(importId: string, purpose: "logic" | "pdf") {
  checkpoint(`${purpose} verification request`);
  const staging = await latestProductV4StagingAudit(testDb, importId);
  if (!staging?.correlationId) throw new Error("FIXTURE_STAGING_RUN_REQUIRED");
  const service = await createProductV4ApplicationService(executeFixture, async () => { deliveries++; }, undefined, purpose);
  const requested = await service.request({ importId, runId: staging.correlationId, purpose });
  const complete = await service.process({ importId, runId: staging.correlationId, purpose, planHash: requested.plan.planHash, attemptId: requested.attemptId! });
  expect(complete.evaluation.ready).toBe(true);
  const receipt = parseProductV4VerificationReceipt(complete.receipt);
  expect(complete.plan.binding.purpose).toBe(purpose);
  expect(receipt.results.flatMap(result => result.artifacts).some(artifact => artifact.mediaType === "image/png")).toBe(false);
  return { ...complete, receipt };
}
async function verify(importId: string) {
  const logic = await verifyPurpose(importId, "logic");
  const pdf = await verifyPurpose(importId, "pdf");
  const artifact = pdf.receipt.results.flatMap(result => result.artifacts).find(artifact => artifact.mediaType === "application/pdf")!;
  const selectedKey = buildProductVerificationKey(pdf.plan.planHash, artifact.id);
  expect(objects.has(selectedKey)).toBe(true);
  return { ...logic, selectedKey, pdf };
}
async function approveProduct(importId: string, verification: Awaited<ReturnType<typeof verifyPurpose>> | null, throughRevision: boolean,
  readerBrowserReview?: { desktop: string; mobile: string }) {
  const row = await rowFor(importId), bundle = await storedBundle(importId);
  const article = bundle.products.find(product => product.productType === "article");
  const anchor = article ? { targetType: "section" as const, targetId: article.sections[0].id } : { targetType: "document" as const, targetId: bundle.products[0].id };
  const evidence = { decision: "approved" as const, policyVersion: QUALITY_POLICY_VERSION, contentFingerprint: productPedagogyFingerprint(bundle.products), verificationPlanHash: verification?.plan.planHash, verificationReceiptSignature: verification?.receipt.signature,
    sectionDecisions: article?.sections.map(section => ({ productId: article.id, sectionId: section.id, semanticHash: computeProductV4SectionSemanticHash(article, section.id), decision: "approved" as const })) ?? [],
    criteria: PEDAGOGIC_CRITERION_IDS.map(criterionId => ({ criterionId, status: "met" as const, contentAnchors: [anchor], reason: "Explicit synthetic-boundary integration review" })),
    ...(readerBrowserReview ? { readerBrowserReview } : {}),
  };
  return throughRevision ? revisions.reviewRevisionDraft({ actorId, kind: "product", importId, expectedRevision: row.checksum, evidence }) : executePedagogicReview({ ...evidence, importId, reviewerId: actorId, expectedRevision: row.checksum });
}
async function approveIdea(importId: string, expectedRevision: string, throughRevision = false) {
  const context = await getIdeaRevisionReviewContext({ importId, reviewerId: actorId, expectedRevision });
  const evidence = { decision: "approved" as const, items: context.ideas.map(idea => ({ ideaId: idea.id, ideaHash: idea.ideaHash!, status: "approved" as const })) };
  return throughRevision ? revisions.reviewRevisionDraft({ actorId, kind: "idea", importId, expectedRevision, evidence }) : reviewIdeaBundleRevision({ importId, reviewerId: actorId, expectedRevision, ...evidence });
}
let liveProductId = "";
beforeEach(async () => {
  checkpoint("seed start");
  objects.clear(); renders = 0; pdfRenders = 0; deliveries = 0;
  await testDb.delete(schema.ketergantunganProduk);
  await client.exec('TRUNCATE TABLE "user", courses, mata_kuliah, peran CASCADE');
  for (const id of new Set([actorId, "local-verification-author", "creator-1", "curator-1"])) {
    await testDb.insert(schema.user).values({ id, name: id, email: `${id}@example.test`, role: "admin" });
    await provisionPenggunaForNewUser({ id, role: "admin" });
  }
  await testDb.insert(schema.courses).values({ id: "legacy-physics", title: "Fisika", category: "Fisika" });
  await testDb.insert(schema.mataKuliah).values({ id: "course-physics", code: "PHY", title: "Fisika", legacyCourseId: "legacy-physics" });
  await testDb.insert(schema.bab).values({ id: "chapter-kinematics", mataKuliahId: "course-physics", code: "KIN", title: "Gerak", orderIndex: 0 });
  objects.set("fixture-idea.zip", ideaArchive.bytes);
  await testDb.insert(schema.imporBundle).values({ id: "v4-idea-live", bundleId: ideaArchive.bundle.manifest.bundleId, bundleType: "idea", version: 3, checksum: ideaArchive.bundle.canonicalChecksum, courseId: "legacy-physics", sourceUriOrKey: "fixture-idea.zip", status: "validated", requestedBy: actorId, validationReport: { valid: true } });
  await approveIdea("v4-idea-live", ideaArchive.bundle.canonicalChecksum);
  await publishIdeaBundle({ importId: "v4-idea-live", publishedBy: actorId, expectedRevision: ideaArchive.bundle.canonicalChecksum });
  checkpoint("Idea baseline published");
}, 30000);

async function publishBaseline(archive = initialProduct) {
  const article = archive.bundle.products.find(product => product.productType === "article")!;
  if (article.productType !== "article") throw new Error("FIXTURE_ARTICLE_REQUIRED");
  for (const [index, section] of article.sections.entries()) if (section.learningSectionId) await testDb.insert(schema.bagianPembelajaran).values({ id: section.learningSectionId, mataKuliahId: "course-physics", babId: "chapter-kinematics", stableKey: section.learningSectionId, title: section.title, slug: section.slug, orderIndex: index + 1, learningObjective: section.learningObjective });
  const staged = await stageProductBundle({ runId: "v4-initial-run", bundleId: archive.bundle.manifest.bundleId, courseId: archive.bundle.manifest.courseId, checksum: archive.bundle.checksum, bytes: archive.bytes, bundle: archive.bundle, requestedBy: actorId });
  liveProductId = staged.importId;
  checkpoint("Product baseline staged");
  const verified = await verify(liveProductId);
  await approveProduct(liveProductId, verified, false);
  checkpoint("Product baseline reviewed");
  expect((await publishProductBundle({ importId: liveProductId, publishedBy: actorId, expectedRevision: archive.bundle.checksum })).published).toBe(true);
  checkpoint("Product baseline published");
}

async function forkChapterUpgrade(base: Awaited<ReturnType<typeof storedBundle>>) {
  const article = base.products.find(product => product.productType === "article")!;
  const diktat = base.products.find(product => product.productType === "diktat")!;
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: base.checksum, entityIds: [article.id, diktat.id], responseMode: "compact" });
  const upgraded = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: limitChapterUpgrade(article, diktat), responseMode: "compact" });
  return { article, diktat, upgraded };
}

test("replacing both owners of a shared flashcard in one release carries its study schedule once", async () => {
  const original = initialProduct.bundle.products.find(product => product.productType === "flashcard")!;
  const { setId: _setId, generationHash: _generationHash, ...standalone } = original;
  const card = productEntitySchema.parse({ ...standalone, generationHash: generationHash(standalone) });
  const ideaPin = initialProduct.bundle.dependencies.find(edge => edge.upstreamEntityType === "idea" && edge.downstreamEntityId === card.id)!;
  const dependencies = [{ ...ideaPin, downstreamHash: card.generationHash }];
  const owners = [];
  for (const bundleId of ["shared-card-first", "shared-card-second"]) {
    const { bundle, bytes } = productArchive(initialProduct.bundle, bundleId, [card], dependencies);
    const staged = await stageProductBundle({ runId: bundleId, bundleId, courseId: bundle.manifest.courseId, checksum: bundle.checksum, bytes, bundle, requestedBy: actorId });
    await approveProduct(staged.importId, await verifyPurpose(staged.importId, "logic"), false);
    expect((await publishProductBundle({ importId: staged.importId, publishedBy: actorId, expectedRevision: staged.checksum })).published).toBe(true);
    owners.push(staged);
  }
  const oldId = productVersionId(card.id, card.version);
  const dueAt = new Date("2026-12-15T12:30:00Z");
  await testDb.insert(schema.kemajuanFlashcardMurid).values({ id: "shared-progress", penggunaId: actorId, flashcardId: oldId, dueAt, intervalDays: 6, repetitions: 3 });
  await testDb.insert(schema.reviewFlashcard).values({ id: "shared-review", kemajuanFlashcardMuridId: "shared-progress", grade: 4, previousDueAt: dueAt, nextDueAt: dueAt });

  const entries = [];
  for (const owner of owners) {
    const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: owner.importId, expectedRevision: owner.checksum });
    const patched = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [
      { op: "set", target: { entityType: "flashcard", entityId: card.id }, field: "translations.en.front", value: "What is the role of delta?" },
    ] });
    await approveProduct(patched.importId, await verifyPurpose(patched.importId, "logic"), true);
    entries.push({ importId: patched.importId, expectedRevision: patched.revision });
  }
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  expect(plan.blockers).toEqual([]);
  const result = await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash });
  expect(result.published).toBe(true);

  const newId = productVersionId(card.id, card.version + 1);
  expect((await testDb.select().from(schema.flashcard).where(eq(schema.flashcard.id, oldId)))[0].status).toBe("retired");
  expect((await testDb.select().from(schema.flashcard).where(eq(schema.flashcard.id, newId)))[0].status).toBe("published");
  expect(await testDb.select().from(schema.kemajuanFlashcardMurid)).toEqual([
    expect.objectContaining({ id: "shared-progress", flashcardId: newId, dueAt, intervalDays: 6, repetitions: 3 }),
  ]);
  expect((await testDb.select().from(schema.reviewFlashcard).where(eq(schema.reviewFlashcard.id, "shared-review")))[0].kemajuanFlashcardMuridId).toBe("shared-progress");
  for (const owner of owners) expect((await rowFor(owner.importId)).status).toBe("withdrawn");
  for (const entry of entries) expect((await rowFor(entry.importId)).status).toBe("published");
}, 30000);

describe("V4 release with a linked Diktat", () => {
beforeEach(() => publishBaseline(), 30000);

test("an English presentation revision publishes learning products and preserves the outgoing flashcard schedule", async () => {
  const original = await storedBundle(liveProductId);
  const article = original.products.find(product => product.productType === "article")!;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const originalCard = original.products.find(product => product.productType === "flashcard")!;
  const oldCardId = productVersionId(originalCard.id, originalCard.version);
  const dueAt = new Date("2026-12-15T12:30:00Z");
  await testDb.insert(schema.kemajuanFlashcardMurid).values({ id: "existing-progress", penggunaId: actorId, flashcardId: oldCardId, dueAt, intervalDays: 6, repetitions: 3 });
  await testDb.insert(schema.reviewFlashcard).values({ id: "existing-review", kemajuanFlashcardMuridId: "existing-progress", grade: 4, previousDueAt: dueAt, nextDueAt: dueAt });

  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: original.checksum });
  const patched = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [
    { op: "set", target: { entityType: "article", entityId: article.id }, field: "translations.en.title", value: "Limits" },
    { op: "set", target: { entityType: "article", entityId: article.id, sectionId: article.sections[0].id }, field: "translations.en.title", value: "Overview" },
    { op: "set", target: { entityType: "diktat", entityId: diktat.id }, field: "translations.en.title", value: "Limits review sheet" },
    { op: "set", target: { entityType: "flashcard_set", entityId: "release-cards" }, field: "translations.en.title", value: "Limits flashcards" },
    { op: "set", target: { entityType: "flashcard", entityId: originalCard.id }, field: "translations.en.front", value: "What is the role of delta?" },
  ] });
  const verified = await verify(patched.importId);
  await approveProduct(patched.importId, verified, true);
  const entries = [{ importId: patched.importId, expectedRevision: patched.revision }];
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  expect(plan.blockers).toEqual([]);
  expect((await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).published).toBe(true);

  const next = await storedBundle(patched.importId);
  const versionedId = (id: string) => productVersionId(id, next.products.find(product => product.id === id)!.version);
  const [publishedArticle] = await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, versionedId(article.id)));
  expect(publishedArticle).toMatchObject({ title: article.title, translations: { en: { title: "Limits" } } });
  const sections = await testDb.select().from(schema.bagianArtikel).where(eq(schema.bagianArtikel.artikelId, versionedId(article.id)));
  expect(sections.find(section => section.sectionKey === article.sections[0].id)?.translations).toEqual({ en: { title: "Overview" } });
  const [publishedDiktat] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, versionedId(diktat.id)));
  expect(publishedDiktat).toMatchObject({ title: diktat.title, translations: { en: { title: "Limits review sheet" } } });
  const [publishedCard] = await testDb.select().from(schema.flashcard).where(eq(schema.flashcard.id, versionedId(originalCard.id)));
  expect(publishedCard).toMatchObject({ front: originalCard.front, setFlashcardId: versionedId("release-cards"), translations: { en: { front: "What is the role of delta?" } } });
  expect((await testDb.select().from(schema.kemajuanFlashcardMurid).where(eq(schema.kemajuanFlashcardMurid.id, "existing-progress")))[0]).toMatchObject({ flashcardId: publishedCard.id, dueAt, intervalDays: 6, repetitions: 3 });
  expect((await testDb.select().from(schema.reviewFlashcard).where(eq(schema.reviewFlashcard.id, "existing-review")))[0].kemajuanFlashcardMuridId).toBe("existing-progress");
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
}, 30000);

test("a released V4 chapter upgrade preserves routes, prior progress and independent cards", async () => {
  const base = await storedBundle(liveProductId);
  const article = base.products.find(product => product.productType === "article")!;
  const diktat = base.products.find(product => product.productType === "diktat")!;
  const oldArticleId = productVersionId(article.id, article.version);
  const oldDiktatId = productVersionId(diktat.id, diktat.version);
  const [oldArticle] = await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, oldArticleId));
  const sections = await testDb.select().from(schema.bagianArtikel).where(eq(schema.bagianArtikel.artikelId, oldArticleId));
  const unchanged = sections.find(section => chapterSectionSemanticHashes(article).has(section.sectionKey))!;
  const topic = sections.find(section => section.sectionKind === "topic")!;
  for (const [index, section] of [unchanged, topic].entries()) {
    await testDb.insert(schema.kemajuanBacaArtikel).values({ id: `progress-${index}`, penggunaId: actorId,
      artikelId: oldArticleId, artikelVersion: article.version, bagianArtikelId: section.id,
      maxReadPercent: 100, completedAt: new Date("2026-10-01"), timeSpentSeconds: 120 });
  }
  const progress = await testDb.select().from(schema.kemajuanBacaArtikel).orderBy(schema.kemajuanBacaArtikel.id);
  const cards = await testDb.select().from(schema.flashcard);
  const { upgraded } = await forkChapterUpgrade(base);
  expect(upgraded).toMatchObject({ version: 5, schemaVersion: "product-bundle.v5", draftLineage: { rootImportId: liveProductId, baseImportId: liveProductId } });
  expect((await rowFor(upgraded.importId)).validationReport).toMatchObject({ productProfile: "article-learning.v5", chapterArticleUpgrade: true });
  const release = { actorId, entries: [{ importId: upgraded.importId, expectedRevision: upgraded.revision }] };
  const context = await revisions.getRevisionContext({ actorId, kind: "product", ...release.entries[0] });
  expect(context.reviewContext).toMatchObject({ verificationContentHash: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(context.nextActions).toContain("authoring.verify_product_bundle");
  expect((await revisions.planRevisionRelease(release)).publicationReady).toBe(false);
  expect((await rowFor(liveProductId)).status).toBe("published");
  await expect(publishProductBundle({ importId: upgraded.importId, publishedBy: actorId, expectedRevision: upgraded.revision })).rejects.toThrow("REVISION_ARTICLE_UPGRADE_RELEASE_REQUIRED");
  const verified = await verify(upgraded.importId);
  await approveProduct(upgraded.importId, verified, true);
  await testDb.insert(schema.ketergantunganProduk).values({ id: "unsafe-external-pin", upstreamEntityType: "product", upstreamEntityId: article.id,
    upstreamVersion: article.version, upstreamHash: article.generationHash, downstreamEntityType: "flashcard", downstreamEntityId: "release-card",
    downstreamVersion: cards[0].version, downstreamHash: cards[0].generationHash, freshness: "UP_TO_DATE" });
  expect((await revisions.planRevisionRelease(release)).blockers).toContainEqual(expect.objectContaining({ code: "REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY" }));
  expect((await rowFor(liveProductId)).status).toBe("published");
  await testDb.delete(schema.ketergantunganProduk).where(eq(schema.ketergantunganProduk.id, "unsafe-external-pin"));
  const plan = await revisions.planRevisionRelease(release);
  expect(plan.blockers).toEqual([]);
  expect((await revisions.publishRevisionRelease({ ...release, expectedPlanHash: plan.planHash })).published).toBe(true);
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  const newArticleId = productVersionId(article.id, article.version + 1);
  const newDiktatId = productVersionId(diktat.id, diktat.version + 1);
  for (const [route, target] of [[oldArticleId, newArticleId], [oldArticle.slug, newArticleId], [oldDiktatId, newDiktatId]]) {
    expect(await resolveChapterReadingAlias(article.courseId, route, () => true)).toBe(target);
  }
  const history = await readChapterReadingHistory(actorId,
    { id: newArticleId, version: article.version + 1, courseId: article.courseId, chapterId: article.chapterId! }, async () => true);
  expect(history).toMatchObject({ sourceVersion: article.version, completedSections: 2, unchangedCompletedSections: 1 });
  expect(await testDb.select().from(schema.kemajuanBacaArtikel).orderBy(schema.kemajuanBacaArtikel.id)).toEqual(progress);
  expect(await testDb.select().from(schema.flashcard)).toEqual(cards);
  await expect(revisions.restoreRevisionDraft({ actorId, kind: "product", historicalImportId: liveProductId, expectedRevision: base.checksum, currentImportId: upgraded.importId, currentRevision: upgraded.revision })).rejects.toThrow("REVISION_RESTORE_PROFILE_MISMATCH");
}, 30000);

test.each(["article", "diktat"] as const)("a release blocks an incoming Product revision pinning the retiring %s", async (kind) => {
  const { article, diktat, upgraded } = await forkChapterUpgrade(await storedBundle(liveProductId));
  await approveProduct(upgraded.importId, await verify(upgraded.importId), true);

  const original = initialProduct.bundle.products.find(product => product.productType === "flashcard")!;
  const { setId: _setId, generationHash: _generationHash, ...standalone } = original;
  const body = { ...standalone, id: "independent-card" };
  const card = productEntitySchema.parse({ ...body, generationHash: generationHash(body) });
  const idea = initialProduct.bundle.dependencies.find(edge => edge.upstreamEntityType === "idea" && edge.downstreamEntityId === original.id)!;
  const independent = productArchive(initialProduct.bundle, "independent-product", [card], [
    { ...idea, id: "independent-card-idea", downstreamEntityId: card.id, downstreamHash: card.generationHash },
  ]);
  const staged = await stageProductBundle({ runId: "independent-run", bundleId: independent.bundle.manifest.bundleId, courseId: independent.bundle.manifest.courseId, checksum: independent.bundle.checksum, bytes: independent.bytes, bundle: independent.bundle, requestedBy: actorId });
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: staged.importId, expectedRevision: staged.checksum, responseMode: "compact" });
  const upstream = kind === "article" ? article : diktat;
  const pin: ProductDependency = { id: "incoming-retiring-pin", upstreamEntityType: "product", upstreamEntityId: upstream.id,
    upstreamVersion: upstream.version, upstreamHash: upstream.generationHash, downstreamEntityType: "flashcard", downstreamEntityId: card.id,
    downstreamVersion: card.version, downstreamHash: card.generationHash, freshness: "UP_TO_DATE" };
  const candidate = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision,
    operations: [{ op: "add", target: { entityType: "dependency", entityId: pin.id }, value: pin }], responseMode: "compact" });
  await approveProduct(candidate.importId, await verifyPurpose(candidate.importId, "logic"), true);

  const upgradeEntry = { importId: upgraded.importId, expectedRevision: upgraded.revision };
  const candidateEntry = { importId: candidate.importId, expectedRevision: candidate.revision };
  expect((await revisions.planRevisionRelease({ actorId, entries: [upgradeEntry] })).publicationReady).toBe(true);
  expect((await revisions.planRevisionRelease({ actorId, entries: [candidateEntry] })).publicationReady).toBe(true);
  const release = { actorId, entries: [upgradeEntry, candidateEntry] };
  const plan = await revisions.planRevisionRelease(release);
  expect(plan.publicationReady).toBe(false);
  expect(plan.blockers).toEqual([expect.objectContaining({ code: "REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY", importId: upgraded.importId })]);
  await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: plan.planHash })).rejects.toThrow("REVISION_RELEASE_BLOCKED:REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY");
  expect((await rowFor(liveProductId)).status).toBe("published");
  const [oldArticle] = await testDb.select({ status: schema.artikel.status }).from(schema.artikel).where(eq(schema.artikel.id, productVersionId(article.id, article.version)));
  const [oldDiktat] = await testDb.select({ status: schema.diktatMateri.status }).from(schema.diktatMateri).where(eq(schema.diktatMateri.id, productVersionId(diktat.id, diktat.version)));
  expect(oldArticle?.status).toBe("published");
  expect(oldDiktat?.status).toBe("published");
  expect((await rowFor(upgraded.importId)).status).toBe("draft");
  expect((await rowFor(candidate.importId)).status).toBe("draft");
}, 30000);

test("a forked V4 chapter upgrade cannot be replanned or published after its base is withdrawn", async () => {
  const { upgraded } = await forkChapterUpgrade(await storedBundle(liveProductId));
  await approveProduct(upgraded.importId, await verify(upgraded.importId), true);
  const release = { actorId, entries: [{ importId: upgraded.importId, expectedRevision: upgraded.revision }] };
  const initialPlan = await revisions.planRevisionRelease(release);
  expect(initialPlan.publicationReady).toBe(true);

  const base = await rowFor(liveProductId);
  expect((await withdrawProductBundle({ importId: liveProductId, withdrawnBy: actorId, expectedRevision: base.checksum })).withdrawn).toBe(true);
  await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: initialPlan.planHash })).rejects.toThrow("REVISION_RELEASE_PLAN_STALE");
  const plan = await revisions.planRevisionRelease(release);
  expect(plan.publicationReady).toBe(false);
  expect(plan.blockers).toEqual([expect.objectContaining({ code: "REVISION_ARTICLE_UPGRADE_BASE_NOT_LIVE", importId: upgraded.importId })]);
  await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: plan.planHash })).rejects.toThrow("REVISION_RELEASE_BLOCKED:REVISION_ARTICLE_UPGRADE_BASE_NOT_LIVE");
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  expect((await rowFor(upgraded.importId)).status).toBe("draft");
}, 30000);

test("a cold card-only V4 revision advances its evidence version and publishes a fresh immutable PDF", async () => {
  checkpoint("card revision start");
  // Predeployment imports have signed exact-plan checkpoints, but no new target
  // scope proof. Never promote those old descriptors into cross-revision proof.
  for (const key of objects.keys()) if (key.includes("product-verification-reuse")) objects.delete(key);
  const original = await storedBundle(liveProductId);
  const article = original.products.find(product => product.productType === "article")!;
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const articleId = productVersionId(article.id, article.version);
  const translationTarget = { id: articleId, source: "canonical-article", courseIds: ["course-physics"] };
  const edit = await readCourseDocumentTranslation(testDb, translationTarget);
  const english = { en: { title: "Limits" } };
  expect(edit?.canTranslateBody).toBe(false);
  expect(await testDb.transaction(tx => writeCourseDocumentTranslation(asAppTestTransaction(tx), translationTarget, english, edit!.revision))).toBe(true);
  if (diktat.productType !== "diktat") throw new Error("FIXTURE_DIKTAT_REQUIRED");
  const [oldCanonicalDiktat] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, productVersionId(diktat.id, diktat.version)));
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: original.checksum, entityIds: ["release-card"] });
  await expect(revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [{ op: "set", target: { entityType: "article", entityId: article.id }, field: "title", value: "Outside selection" }] })).rejects.toThrow("REVISION_PATCH_OUTSIDE_SELECTION");
  const patched = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [{ op: "set", target: { entityType: "flashcard", entityId: "release-card" }, field: "back", value: "Delta membatasi jarak masukan untuk menjamin toleransi keluaran epsilon." }] });
  const changed = await storedBundle(patched.importId);
  const nextDiktat = changed.products.find(product => product.productType === "diktat")!;
  if (nextDiktat.productType !== "diktat") throw new Error("FIXTURE_DIKTAT_REQUIRED");
  expect(changed.products.find(product => product.id === article.id)).toEqual(article);
  expect(nextDiktat.units).toEqual(diktat.units);
  expect(nextDiktat.contentMarkdown).toBe(diktat.contentMarkdown);
  expect(nextDiktat.version).toBe(diktat.version + 1);
  expect(nextDiktat.generationHash).not.toBe(diktat.generationHash);
  expect((await rowFor(liveProductId)).status).toBe("published");
  const entries = [{ importId: patched.importId, expectedRevision: patched.revision }];
  expect((await revisions.planRevisionRelease({ actorId, entries })).publicationReady).toBe(false);
  const fresh = await verify(patched.importId);
  expect(fresh.selectedKey).not.toBe(oldCanonicalDiktat.fileKey);
  await approveProduct(patched.importId, fresh, true);
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  checkpoint("card release planned");
  expect(plan.blockers).toEqual([]);
  expect(plan.publicationReady).toBe(true);
  expect((await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).published).toBe(true);
  checkpoint("card release published");
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  expect((await rowFor(patched.importId)).status).toBe("published");
  expect((await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, articleId)))[0]).toMatchObject({ version: article.version, status: "published", generationHash: article.generationHash, translations: english });
  expect((await storedBundle(liveProductId)).products.find(product => product.id === article.id)).toEqual(article);
  const [canonical] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, productVersionId(nextDiktat.id, nextDiktat.version)));
  expect(canonical).toMatchObject({ fileKey: fresh.selectedKey, generationHash: nextDiktat.generationHash, version: nextDiktat.version, status: "published" });
  const [historical] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, productVersionId(diktat.id, diktat.version)));
  expect(historical.fileKey).toBe(oldCanonicalDiktat.fileKey);
  expect(historical.status).toBe("withdrawn");
  const rows = await testDb.select().from(schema.ketergantunganProduk);
  for (const edge of changed.dependencies) expect(rows.find(row => row.upstreamEntityType === edge.upstreamEntityType && row.upstreamEntityId === edge.upstreamEntityId && row.upstreamVersion === edge.upstreamVersion && row.downstreamEntityType === edge.downstreamEntityType && row.downstreamEntityId === edge.downstreamEntityId && row.downstreamVersion === edge.downstreamVersion)).toMatchObject({ upstreamHash: edge.upstreamHash, downstreamHash: edge.downstreamHash, freshness: "UP_TO_DATE" });
  expect(rows.some(row => row.downstreamEntityType === "diktat" && row.downstreamEntityId === diktat.id && row.downstreamVersion === diktat.version)).toBe(false);
  expect(renders).toBeGreaterThan(0);
  expect(deliveries).toBeGreaterThanOrEqual(2);
}, 30000);

test("a warm card-only revision reuses trusted print bytes and preserves the immutable canonical PDF", async () => {
  const original = await storedBundle(liveProductId);
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const id = productVersionId(diktat.id, diktat.version);
  const [canonicalBefore] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, id));
  if (!canonicalBefore.fileKey) throw new Error("CANONICAL_FIXTURE_PDF_REQUIRED");
  const originalPdf = new Uint8Array(objects.get(canonicalBefore.fileKey)!);
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: original.checksum, entityIds: ["release-card"] });
  const patched = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [{ op: "set", target: { entityType: "flashcard", entityId: "release-card" }, field: "back", value: "Delta membatasi jarak masukan untuk setiap epsilon." }] });
  const changed = await storedBundle(patched.importId);
  expect(changed.products.find(product => product.productType === "diktat")).toEqual(diktat);
  const lineage = (await rowFor(patched.importId)).validationReport.revisionLineage as { impact: { printVersionReuse?: unknown } };
  expect(lineage.impact.printVersionReuse).toEqual({ preservedEntityIds: [diktat.id], advancedEntityIds: [], reason: "verified" });
  const beforeRenders = renders;
  const beforePdfRenders = pdfRenders;
  const fresh = await verify(patched.importId);
  expect(renders).toBeGreaterThan(beforeRenders);
  expect(pdfRenders).toBe(beforePdfRenders);
  expect(fresh.selectedKey).not.toBe(canonicalBefore.fileKey);
  expect(objects.get(fresh.selectedKey)).toEqual(originalPdf);
  await approveProduct(patched.importId, fresh, true);
  const entries = [{ importId: patched.importId, expectedRevision: patched.revision }];
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  expect(plan.publicationReady).toBe(true);

  objects.set(canonicalBefore.fileKey, new TextEncoder().encode("%PDF-changed-canonical-bytes"));
  await expect(revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).rejects.toThrow("PRODUCT_BUNDLE_VERSION_CONFLICT");
  expect((await rowFor(liveProductId)).status).toBe("published");
  expect((await rowFor(patched.importId)).status).toBe("draft");
  objects.set(canonicalBefore.fileKey, originalPdf);

  await testDb.update(schema.diktatMateri).set({ title: "Changed canonical printed metadata" }).where(eq(schema.diktatMateri.id, id));
  await expect(revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).rejects.toThrow();
  expect((await rowFor(liveProductId)).status).toBe("published");
  await testDb.update(schema.diktatMateri).set({ title: canonicalBefore.title }).where(eq(schema.diktatMateri.id, id));

  expect((await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).published).toBe(true);
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  expect((await rowFor(patched.importId)).status).toBe("published");
  const [canonical] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, id));
  expect(canonical).toMatchObject({ version: diktat.version, generationHash: diktat.generationHash, fileKey: canonicalBefore.fileKey, status: "published" });
  const verification = await getProductV4VerificationReadiness(patched.importId, fresh.plan.binding.runId);
  expect(verification.evaluation.ready).toBe(true);
  expect(verification.receipt).toEqual(fresh.receipt);
}, 30000);

test("lost warm proof refreshes an immutable evidence revision without changing authored text", async () => {
  const original = await storedBundle(liveProductId);
  const diktat = original.products.find(product => product.productType === "diktat")!;
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: original.checksum, entityIds: ["release-card"] });
  const patched = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision, operations: [{ op: "set", target: { entityType: "flashcard", entityId: "release-card" }, field: "back", value: "Jarak masukan harus menjamin batas keluaran." }] });
  const preserved = await storedBundle(patched.importId);
  expect(preserved.products.find(product => product.productType === "diktat")).toEqual(diktat);
  for (const key of objects.keys()) if (key.includes("product-verification-reuse")) objects.delete(key);
  const before = pdfRenders;
  expect((await verifyPurpose(patched.importId, "logic")).evaluation.ready).toBe(true);
  await expect(verifyPurpose(patched.importId, "pdf")).rejects.toThrow("PRODUCT_V4_PRINT_REUSE_CHANGED");
  expect(pdfRenders).toBe(before);
  const refreshed = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: patched.importId, expectedRevision: patched.revision, operations: [], refreshPrintEvidence: true });
  expect(refreshed.importId).not.toBe(patched.importId);
  const refreshedBundle = await storedBundle(refreshed.importId);
  const next = refreshedBundle.products.find(product => product.productType === "diktat")!;
  if (next.productType !== "diktat" || diktat.productType !== "diktat") throw new Error("DIKTAT_FIXTURE_REQUIRED");
  expect(next.version).toBe(diktat.version + 1);
  expect(next.contentMarkdown).toBe(diktat.contentMarkdown);
  expect(next.units).toEqual(diktat.units);
  expect(refreshedBundle.products.find(product => product.id === "release-card")).toEqual(preserved.products.find(product => product.id === "release-card"));
  expect((await rowFor(patched.importId)).status).toBe("withdrawn");
  const verification = await verify(refreshed.importId);
  await approveProduct(refreshed.importId, verification, true);
  const entries = [{ importId: refreshed.importId, expectedRevision: refreshed.revision }];
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  expect(plan.publicationReady).toBe(true);
  expect((await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash })).published).toBe(true);
}, 30000);

test("a mixed Idea and V4 release verifies the exact prospective graph before atomic promotion", async () => {
  checkpoint("mixed revision start");
  const idea = ideaArchive.bundle.entities.ideas[0];
  const ideaFork = await revisions.createRevisionDraft({ actorId, kind: "idea", baseImportId: "v4-idea-live", expectedRevision: ideaArchive.bundle.canonicalChecksum });
  const ideaPatch = await revisions.patchRevisionDraft({ actorId, kind: "idea", importId: ideaFork.importId, expectedRevision: ideaFork.revision, operations: [{ op: "set", target: { entityType: "idea", entityId: idea.id }, field: "conciseExplanation", value: "Kecepatan rata-rata membandingkan perubahan posisi dengan selang waktu yang bersesuaian." }] });
  const incoming = (ideaPatch.bundle as { entities: ValidatedIdeaBundle["entities"] }).entities.ideas.find(value => value.id === idea.id)!;
  const original = await storedBundle(liveProductId);
  const productFork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: original.checksum });
  const productPatch = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: productFork.importId, expectedRevision: productFork.revision, operations: [
    ...original.products.map(product => ({ op: "set" as const, target: { entityType: product.productType, entityId: product.id }, field: "ideaLinks", value: product.ideaLinks.map(link => link.id === incoming.id ? { ...link, version: incoming.version, semanticHash: incoming.semanticHash } : link) })),
    ...original.dependencies.filter(edge => edge.upstreamEntityType === "idea" && edge.upstreamEntityId === incoming.id).flatMap(edge => [{ op: "set" as const, target: { entityType: "dependency", entityId: edge.id }, field: "upstreamVersion", value: incoming.version }, { op: "set" as const, target: { entityType: "dependency", entityId: edge.id }, field: "upstreamHash", value: incoming.semanticHash }]),
    { op: "set", target: { entityType: "diktat", entityId: "local-diktat" }, field: "units[local-summary].parts[summary-heading].markdown", value: "## Menghubungkan toleransi input dan keluaran secara bertahap" },
  ] });
  const entries = [{ importId: ideaPatch.importId, expectedRevision: ideaPatch.revision }, { importId: productPatch.importId, expectedRevision: productPatch.revision }];
  await expect(verify(productPatch.importId)).rejects.toThrow("DEPENDENCY_CHANGED");
  const prepared = await revisions.prepareRevisionVerification({ actorId, entries });
  checkpoint("mixed verification context prepared");
  expect(prepared.invalidated).toBe(true);
  const verified = await verify(productPatch.importId);
  expect((await testDb.select().from(schema.ide).where(eq(schema.ide.id, idea.id)))[0].version).toBe(idea.version);
  await approveIdea(ideaPatch.importId, ideaPatch.revision, true);
  await approveProduct(productPatch.importId, verified, true);
  const plan = await revisions.planRevisionRelease({ actorId, entries });
  checkpoint("mixed release planned");
  expect(plan.blockers).toEqual([]);
  expect(plan.publicationReady).toBe(true);
  await revisions.publishRevisionRelease({ actorId, entries, expectedPlanHash: plan.planHash });
  checkpoint("mixed release published");
  expect((await testDb.select().from(schema.ide).where(eq(schema.ide.id, idea.id)))[0]).toMatchObject({ version: incoming.version, semanticHash: incoming.semanticHash, generationHash: incoming.generationHash, status: "published" });
  expect((await rowFor("v4-idea-live")).status).toBe("withdrawn");
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  expect((await rowFor(productPatch.importId)).status).toBe("published");
  const current = await getProductV4VerificationReadiness(productPatch.importId, verified.plan.binding.runId);
  expect(current.evaluation.ready).toBe(true);
  expect(current.plan.planHash).toBe(verified.plan.planHash);
  const next = await storedBundle(productPatch.importId), diktat = next.products.find(product => product.productType === "diktat")!;
  expect((await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, productVersionId(diktat.id, diktat.version))))[0].fileKey).toBe(verified.selectedKey);
}, 30000);

});

test.each([false, true])("published chapter upgrade preserves two standalone Diktats (linked Diktat: %s)", async (keepLinked) => {
  const bundle = initialProduct.bundle;
  const article = bundle.products.find(product => product.productType === "article")!;
  const linked = bundle.products.find(product => product.productType === "diktat")!;
  const { sourceArticleId, sourceArticleVersion, sourceArticleHash, generationHash: _hash, ...unlinked } = linked;
  expect(sourceArticleId).toBe(article.id);
  expect(sourceArticleVersion).toBe(article.version);
  expect(sourceArticleHash).toBe(article.generationHash);
  const standalone = ["notes-a", "notes-b"].map(id => {
    const units = [{ id: `${id}-unit`, ideaIds: linked.ideaLinks.map(link => link.id),
      parts: [{ id: `${id}-text`, kind: "markdown" as const, markdown: "Bandingkan hubungan kedua besaran pada grafik." }] }];
    const body = { ...unlinked, id, units, contentMarkdown: materializeAuthoredDiktat(units) };
    return productEntitySchema.parse({ ...body, generationHash: generationHash(body) });
  });
  const dependencies = bundle.dependencies.filter(edge => keepLinked || edge.downstreamEntityId !== linked.id);
  const ideaPin = bundle.dependencies.find(edge => edge.downstreamEntityId === linked.id && edge.upstreamEntityType === "idea")!;
  const archive = productArchive(bundle, "v4-release-multi-diktat",
    [...bundle.products.filter(product => keepLinked || product.id !== linked.id), ...standalone],
    [...dependencies, ...standalone.map(product => ({ ...ideaPin, id: `idea-${product.id}`, downstreamEntityId: product.id, downstreamHash: product.generationHash }))]);
  await publishBaseline(archive);
  const base = await storedBundle(liveProductId);
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: liveProductId, expectedRevision: base.checksum,
    entityIds: [article.id, ...(keepLinked ? [linked.id] : [])], responseMode: "compact" });
  const upgraded = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision,
    operations: limitChapterUpgrade(article, keepLinked ? linked : undefined), responseMode: "compact" });
  const candidate = await storedBundle(upgraded.importId);
  expect(candidate.products.filter(product => product.productType === "diktat")).toHaveLength(keepLinked ? 3 : 2);
  await approveProduct(upgraded.importId, await verify(upgraded.importId), true);
  const release = { actorId, entries: [{ importId: upgraded.importId, expectedRevision: upgraded.revision }] };
  const plan = await revisions.planRevisionRelease(release);
  expect(plan.blockers).toEqual([]);
  expect((await revisions.publishRevisionRelease({ ...release, expectedPlanHash: plan.planHash })).published).toBe(true);
  expect((await rowFor(liveProductId)).status).toBe("withdrawn");
  for (const previous of standalone) {
    const current = candidate.products.find(product => product.id === previous.id);
    expect(current).toMatchObject({ productType: "diktat", version: previous.version + 1 });
    expect(current).not.toHaveProperty("sourceArticleId");
    if (previous.productType !== "diktat" || !current) throw new Error("FIXTURE_DIKTAT_REQUIRED");
    expect(current).toMatchObject({ units: previous.units, contentMarkdown: previous.contentMarkdown });
    const oldId = productVersionId(previous.id, previous.version), newId = productVersionId(current.id, current.version);
    expect(await resolveChapterReadingAlias(article.courseId, oldId, () => true)).toBe(newId);
    const [row] = await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, newId));
    expect(row).toMatchObject({ status: "published", fileKey: expect.any(String) });
  }
  expect(await resolveChapterReadingAlias(article.courseId, productVersionId(article.id, article.version), () => true))
    .toBe(productVersionId(article.id, article.version + 1));
}, 30000);

function v3Archive(importId: string, { version = 3, courseId = "course-physics", chapterId = "chapter-kinematics", extraDiktat = false, articleOnly = false } = {}) {
  const { old } = chapterMigrationArchives({ structuredLegacy: true });
  const v4 = initialProduct.bundle;
  const oldArticle = old.bundle.products.find(product => product.productType === "article")!;
  const oldDiktat = old.bundle.products.find(product => product.productType === "diktat")!;
  const nextArticle = v4.products.find(product => product.productType === "article")!;
  const nextDiktat = v4.products.find(product => product.productType === "diktat")!;
  const rehash = (product: Record<string, unknown>) => {
    const { generationHash: _hash, ...body } = product;
    return productEntitySchema.parse({ ...body, generationHash: generationHash(body) });
  };
  const references = { ideaLinks: nextArticle.ideaLinks, sourceRefs: nextArticle.sourceRefs, sourceHash: nextArticle.sourceHash };
  const sections = oldArticle.sections.map(section => ({ ...section, ideaIds: references.ideaLinks.map(link => link.id), sourceRefs: references.sourceRefs, blocks: section.blocks.map(block => ({
    ...block, ideaIds: references.ideaLinks.map(link => link.id), sourceRefs: references.sourceRefs,
  })) }));
  const article = rehash({ ...oldArticle, ...references, sections, id: nextArticle.id, courseId, chapterId, version });
  const diktat = rehash({ ...oldDiktat, ...references, id: nextDiktat.id, courseId, chapterId, version,
    sourceArticleId: article.id, sourceArticleVersion: article.version, sourceArticleHash: article.generationHash });
  const more = extraDiktat ? [rehash({ ...diktat, id: "uncovered-diktat" })] : [];
  const products = articleOnly ? [article] : [article, diktat, ...more];
  const dependencies = products.flatMap(product => {
    const fixtureId = product.productType === "article" ? nextArticle.id : nextDiktat.id;
    return v4.dependencies.filter(edge => edge.downstreamEntityId === fixtureId).map(edge => ({
      ...edge, id: `${product.id}-${edge.id}`, downstreamEntityId: product.id, downstreamVersion: product.version, downstreamHash: product.generationHash,
      ...(edge.upstreamEntityType === "product" ? { upstreamEntityId: article.id, upstreamVersion: article.version, upstreamHash: article.generationHash } : {}),
    }));
  });
  return productArchive({ ...old.bundle, manifest: { ...old.bundle.manifest, courseId } }, importId, products, dependencies);
}

async function seedPublishedV3(importId = "old-v3", options: Parameters<typeof v3Archive>[1] & { legacyCourseId?: string; status?: "published" | "withdrawn" } = {}) {
  const { bytes, bundle } = v3Archive(importId, options);
  const { legacyCourseId = "legacy-physics", status = "published" } = options;
  const key = `${importId}.zip`;
  objects.set(key, bytes);
  await testDb.insert(schema.imporBundle).values({ id: importId, bundleId: bundle.manifest.bundleId, version: 3, bundleType: "product",
    courseId: legacyCourseId, sourceUriOrKey: key, status, requestedBy: actorId, checksum: bundle.checksum, validationReport: { valid: true } });
  await testDb.insert(schema.itemImporBundle).values([
    ...bundle.products.map(product => ({ id: `${importId}-${product.id}`, imporBundleId: importId, entityType: product.productType,
      entityId: product.id, entityVersion: product.version, entityHash: productEntityHash(product), status })),
    ...bundle.dependencies.map(edge => ({ id: `${importId}-${edge.id}`, imporBundleId: importId, entityType: "dependency",
      entityId: edge.id, entityVersion: edge.downstreamVersion, entityHash: generationHash(edge), status })),
  ]);
  await testDb.insert(schema.reviewBundle).values({ id: `${importId}-review`, imporBundleId: importId, reviewerId: actorId, status: "approved" });
  await testDb.insert(schema.publikasiBundle).values({ id: `${importId}-publication`, imporBundleId: importId, approvedReviewId: `${importId}-review`,
    version: 1, status, publishedBy: actorId, publishedAt: new Date(), publicationHash: generationHash({
      bundleChecksum: bundle.checksum, productIds: bundle.products.map(product => `${product.id}:${product.version}`).sort(),
    }) });
  for (const product of bundle.products) {
    const common = { id: productVersionId(product.id, product.version), title: importId,
      mataKuliahId: product.courseId, babId: product.chapterId, status, version: product.version,
      creatorId: actorId, contentMarkdown: "Materi historis", generationHash: product.generationHash, sourceHash: product.sourceHash };
    if (product.productType === "article") await testDb.insert(schema.artikel).values({ ...common, slug: `${product.slug}-${importId}` });
    if (product.productType === "diktat") await testDb.insert(schema.diktatMateri).values({ ...common, fileKey: `historical/${common.id}.pdf` });
  }
  for (const pin of bundle.dependencies.filter(edge => edge.upstreamEntityType === "product")) {
    await testDb.insert(schema.ketergantunganProduk).values({ ...pin, id: `${importId}-live-${pin.id}` });
  }
  return bundle;
}

async function stageSeparateV5Upgrade(articleOnly = false) {
  const initial = initialProduct.bundle;
  const bundle = articleOnly ? productArchive(initial, "fixture-article-only",
    initial.products.filter(product => product.productType !== "diktat"),
    initial.dependencies.filter(edge => edge.downstreamEntityType !== "diktat")).bundle : initial;
  const article = bundle.products.find(product => product.productType === "article")!;
  const diktat = initial.products.find(product => product.productType === "diktat")!;
  const built = buildRevisionArtifact({ kind: "product", original: bundle, bundleId: "separate-v4-start", operations: [],
    versionOverrides: { [article.id]: 3, ...(articleOnly ? {} : { [diktat.id]: 3 }) } });
  if (!("products" in built.bundle)) throw new Error("FIXTURE_PRODUCT_REQUIRED");
  for (const section of article.sections) if (section.learningSectionId) {
    await testDb.insert(schema.bagianPembelajaran).values({ id: section.learningSectionId, mataKuliahId: article.courseId,
      babId: article.chapterId!, stableKey: section.learningSectionId, title: section.title, slug: section.slug, orderIndex: section.orderIndex, learningObjective: section.learningObjective });
  }
  const base = await stageProductBundle({ runId: "v4-separate-run", bundleId: built.bundle.manifest.bundleId,
    courseId: article.courseId, checksum: built.bundle.checksum, bytes: built.bytes, bundle: built.bundle, requestedBy: actorId });
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: base.importId, expectedRevision: base.checksum,
    entityIds: articleOnly ? [article.id] : [article.id, diktat.id], responseMode: "compact" });
  const stored = await storedBundle(fork.importId);
  const upgrade = await revisions.patchRevisionDraft({ actorId, kind: "product", importId: fork.importId, expectedRevision: fork.revision,
    operations: limitChapterUpgrade(stored.products.find(product => product.productType === "article")!, stored.products.find(product => product.productType === "diktat")),
    responseMode: "compact" });
  return { release: { actorId, entries: [{ importId: upgrade.importId, expectedRevision: upgrade.revision }] }, base,
    article, diktat, importId: upgrade.importId };
}

test("separate-lineage V3 cutover plans exact aliases and rejects unsafe predecessor selection", async () => {
  const { release, article, diktat } = await stageSeparateV5Upgrade();
  const previous = await seedPublishedV3();
  const plan = await revisions.planRevisionRelease(release);
  expect(plan.entries[0].replaces).toMatchObject({
    importId: "old-v3", sha256: previous.checksum, withdrawals: expect.arrayContaining([`${article.id}:v3`, `${diktat.id}:v3`]),
    aliases: expect.arrayContaining([{ from: `${diktat.id}:v3`, to: `${diktat.id}:v4`, kind: "diktat" },
      expect.objectContaining({ from: `${article.id}:v3`, to: `${article.id}:v4`, kind: "article" })]),
  });
  expect(plan.blockers).toContainEqual(expect.objectContaining({ code: "REVISION_V3_PREDECESSOR_BROWSER_REVIEW_REQUIRED" }));
  expect(plan.blockers).toContainEqual(expect.objectContaining({ code: "REVISION_V3_PREDECESSOR_FLY_PDF_REQUIRED" }));
  const explicit = await revisions.planRevisionRelease({ ...release, replacesImportId: "old-v3" });
  expect(explicit.entries[0].replaces).toEqual(plan.entries[0].replaces);
  expect(explicit.planHash).not.toBe(plan.planHash);

  await testDb.insert(schema.bab).values({ id: "other-chapter", mataKuliahId: article.courseId, code: "OTHER", title: "Bab lain", orderIndex: 2 });
  await testDb.insert(schema.courses).values({ id: "legacy-other", title: "Lain", category: "Fisika" });
  await testDb.insert(schema.mataKuliah).values({ id: "course-other", code: "OTHER", title: "Lain", legacyCourseId: "legacy-other" });
  await testDb.insert(schema.bab).values({ id: "other-course-chapter", mataKuliahId: "course-other", code: "OTHER", title: "Bab lain", orderIndex: 0 });
  await seedPublishedV3("wrong-chapter", { chapterId: "other-chapter", version: 5 });
  await seedPublishedV3("wrong-course", { courseId: "course-other", chapterId: "other-course-chapter", legacyCourseId: "legacy-other", version: 6 });
  await seedPublishedV3("withdrawn-v3", { status: "withdrawn", version: 7 });
  await seedPublishedV3("uncovered-v3", { extraDiktat: true, version: 1 });
  for (const [id, code] of [["wrong-chapter", "SCOPE"], ["wrong-course", "SCOPE"], ["withdrawn-v3", "NOT_LIVE"], ["uncovered-v3", "COVERAGE"]]) {
    const invalid = await revisions.planRevisionRelease({ ...release, replacesImportId: id });
    expect(invalid.entries[0].replaces).toBeNull();
    expect(invalid.blockers).toContainEqual(expect.objectContaining({ code: `REVISION_V3_PREDECESSOR_${code}` }));
  }
  await seedPublishedV3("another-v3", { version: 2 });
  const ambiguous = await revisions.planRevisionRelease(release);
  expect(ambiguous.entries[0].replaces).toBeNull();
  expect(ambiguous.blockers).toContainEqual(expect.objectContaining({ code: "REVISION_V3_PREDECESSOR_AMBIGUOUS", action: expect.stringContaining("replacesImportId") }));
  expect((await revisions.planRevisionRelease({ ...release, replacesImportId: "old-v3" })).entries[0].replaces).toMatchObject({ importId: "old-v3" });

  await testDb.insert(schema.diktatMateri).values({ id: `${diktat.id}:v4`, mataKuliahId: article.courseId, babId: article.chapterId,
    title: "Occupied edition", contentMarkdown: "Occupied", status: "withdrawn", version: 4, creatorId: actorId,
    sourceHash: diktat.sourceHash, generationHash: diktat.generationHash });
  const collision = await revisions.planRevisionRelease({ ...release, replacesImportId: "old-v3" });
  expect(collision.blockers).toContainEqual(expect.objectContaining({ code: "PRODUCT_BUNDLE_VERSION_CONFLICT", entityId: diktat.id }));
}, 30000);

test("direct publication detects a canonical V3 predecessor through the candidate's legacy chapter ID", async () => {
  const { article, importId } = await stageSeparateV5Upgrade(true);
  await seedPublishedV3("article-only-v3", { articleOnly: true });
  const legacyChapterId = "legacy-kinematics";
  await testDb.insert(schema.chapters).values({ id: legacyChapterId, courseId: "legacy-physics", title: "Gerak", orderIndex: 0 });
  await testDb.update(schema.bab).set({ legacyChapterId }).where(eq(schema.bab.id, article.chapterId!));
  const candidate = await storedBundle(importId);
  const products = candidate.products.map(({ generationHash: _hash, ...product }) => {
    const body = { ...product, chapterId: legacyChapterId };
    return productEntitySchema.parse({ ...body, generationHash: generationHash(body) });
  });
  const hashes = new Map(products.map(product => [product.id, product.generationHash]));
  const dependencies = candidate.dependencies.map(edge => ({ ...edge, downstreamHash: hashes.get(edge.downstreamEntityId)!,
    ...(edge.upstreamEntityType === "product" ? { upstreamHash: hashes.get(edge.upstreamEntityId)! } : {}) }));
  const direct = productArchive(candidate, "direct-v5-draft", products, dependencies);
  const staged = await stageProductBundle({ runId: "direct-v5-run", bundleId: direct.bundle.manifest.bundleId,
    courseId: article.courseId, checksum: direct.bundle.checksum, bytes: direct.bytes, bundle: direct.bundle, requestedBy: actorId });
  await approveProduct(staged.importId, await verifyPurpose(staged.importId, "logic"), false);
  await expect(publishProductBundle({ importId: staged.importId, expectedRevision: staged.checksum, publishedBy: actorId }))
    .rejects.toThrow("REVISION_V3_PREDECESSOR_RELEASE_REQUIRED");
  expect((await rowFor("article-only-v3")).status).toBe("published");
  expect((await rowFor(staged.importId)).status).toBe("draft");
  expect(await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, `${article.id}:v4`))).toEqual([]);
}, 30000);

test("an explicit Article-only cutover permanently closes the V3 lineage to an approved draft", async () => {
  const { release, article, importId } = await stageSeparateV5Upgrade(true);
  const previous = await seedPublishedV3("article-only-v3", { articleOnly: true });
  const fork = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: "article-only-v3", expectedRevision: previous.checksum, responseMode: "compact" });
  const patchTitle = (draft: { importId: string; revision: string }, title: string) => revisions.patchRevisionDraft({
    actorId, kind: "product", importId: draft.importId, expectedRevision: draft.revision, responseMode: "compact",
    operations: [{ op: "set", target: { entityType: "article", entityId: article.id }, field: "title", value: title }],
  });
  const obsolete = await patchTitle(await patchTitle(fork, "Versi awal pembaruan"), "Edisi lama yang tertunda");
  const [obsoleteArticle] = (await storedBundle(obsolete.importId)).products;
  expect(obsoleteArticle.version).toBe(5);
  await approveProduct(obsolete.importId, null, true);
  await testDb.insert(schema.buktiPdfBundle).values({
    id: "obsolete-article-pdf", imporBundleId: obsolete.importId, productId: article.id,
    articleVersion: obsoleteArticle.version, articleHash: obsoleteArticle.generationHash, diktatHash: obsoleteArticle.generationHash,
    rendererVersion: "legacy", printProfile: PRODUCT_DIKTAT_PRINT_PROFILE, storageKey: "fixture/obsolete.pdf", pageCount: 1, status: "ready",
  });
  const obsoleteRelease = { actorId, entries: [{ importId: obsolete.importId, expectedRevision: obsolete.revision }] };
  const beforeCutover = await revisions.planRevisionRelease(obsoleteRelease);
  expect(beforeCutover.blockers).toEqual([]);
  // Expose the retirement record after planning and under the release locks.
  afterCanonicalLocks = async tx => {
    await tx.insert(schema.auditMutasi).values({ id: "fixture-racing-cutover", entityType: "authoring_revision",
      entityId: "article-only-v3", action: "v3_lineage_superseded" });
  };
  await expect(revisions.publishRevisionRelease({ ...obsoleteRelease, expectedPlanHash: beforeCutover.planHash }))
    .rejects.toThrow("REVISION_V3_LINEAGE_SUPERSEDED");
  expect(afterCanonicalLocks).toBeUndefined();
  expect((await rowFor("article-only-v3")).status).toBe("published");

  const pinned = { ...release, replacesImportId: "article-only-v3" };
  const logic = await verifyPurpose(importId, "logic");
  await approveProduct(importId, logic, true, { desktop: "Synthetic desktop observation of the exact fixture", mobile: "Synthetic mobile observation of the exact fixture" });
  const plan = await revisions.planRevisionRelease(pinned);
  expect(plan.blockers).toEqual([]);
  expect(plan.entries[0].replaces).toMatchObject({ importId: "article-only-v3", withdrawals: [`${article.id}:v3`] });
  await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: plan.planHash })).rejects.toThrow("REVISION_RELEASE_PLAN_STALE");
  expect((await revisions.publishRevisionRelease({ ...pinned, expectedPlanHash: plan.planHash })).published).toBe(true);
  expect((await rowFor("article-only-v3")).status).toBe("withdrawn");
  expect(await resolveChapterReadingAlias(article.courseId, `${article.id}:v3`, () => true)).toBe(`${article.id}:v4`);
  const afterCutover = await revisions.planRevisionRelease(obsoleteRelease);
  expect(afterCutover.publicationReady).toBe(false);
  expect(afterCutover.blockers).toContainEqual(expect.objectContaining({ code: "REVISION_V3_LINEAGE_SUPERSEDED", importId: obsolete.importId }));
  for (const expectedPlanHash of [beforeCutover.planHash, afterCutover.planHash]) {
    await expect(revisions.publishRevisionRelease({ ...obsoleteRelease, expectedPlanHash })).rejects.toThrow("REVISION_V3_LINEAGE_SUPERSEDED");
  }
  await expect(publishProductBundle({ importId: obsolete.importId, expectedRevision: obsolete.revision, publishedBy: actorId }))
    .rejects.toThrow("REVISION_V3_LINEAGE_SUPERSEDED");
  expect((await rowFor(obsolete.importId)).status).toBe("draft");
  expect(await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, `${article.id}:v5`))).toEqual([]);
}, 30000);

test("V3 cutover commits publication, withdrawal and both reader aliases together", async () => {
  const { release, base, article, diktat, importId } = await stageSeparateV5Upgrade();
  const previous = await seedPublishedV3();
  const oldArticle = `${article.id}:v3`, oldDiktat = `${diktat.id}:v3`;
  const newArticle = `${article.id}:v4`, newDiktat = `${diktat.id}:v4`;
  const [old] = await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, oldArticle));
  await testDb.insert(schema.bagianArtikel).values({ id: "previous-v3-section", artikelId: oldArticle, version: 3, sectionKey: "previous-key",
    sectionKind: "overview", slug: "previous", title: "Sebelumnya", learningObjective: "Materi awal", orderIndex: 0, estimatedReadingMinutes: 1 });
  await testDb.insert(schema.kemajuanBacaArtikel).values({ id: "previous-v3-progress", penggunaId: actorId, artikelId: oldArticle,
    artikelVersion: 3, bagianArtikelId: "previous-v3-section", maxReadPercent: 100, completedAt: new Date(), timeSpentSeconds: 60 });
  const browser = process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
  process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "fly";
  try {
    const verified = await verify(importId);
    await approveProduct(importId, verified, true, { desktop: "Synthetic desktop observation of the exact fixture", mobile: "Synthetic mobile observation of the exact fixture" });
    const plan = await revisions.planRevisionRelease(release);
    expect(plan.entries[0].replaces).toMatchObject({ importId: "old-v3", sha256: previous.checksum });
    expect(plan.blockers).toEqual([]);
    const cas = { ...release, expectedPlanHash: plan.planHash };
    const oldRow = await rowFor("old-v3");
    afterCanonicalLocks = async tx => {
      await tx.update(schema.imporBundle).set({ validationReport: { ...oldRow.validationReport, fixtureLockedChange: true } }).where(eq(schema.imporBundle.id, "old-v3"));
    };
    await expect(revisions.publishRevisionRelease(cas)).rejects.toThrow("REVISION_RELEASE_PLAN_STALE");
    expect(afterCanonicalLocks).toBeUndefined();
    expect((await rowFor("old-v3")).validationReport).toEqual(oldRow.validationReport);

    await testDb.update(schema.imporBundle).set({ validationReport: { ...oldRow.validationReport, fixtureConcurrentChange: true } }).where(eq(schema.imporBundle.id, "old-v3"));
    await expect(revisions.publishRevisionRelease(cas)).rejects.toThrow("REVISION_RELEASE_PLAN_STALE");
    expect((await rowFor(importId)).status).toBe("draft");
    expect((await rowFor("old-v3")).status).toBe("published");

    const [latest] = await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, oldArticle));
    const aliasKey = "chapter-route-" + createHash("sha256").update(JSON.stringify([article.courseId, latest.slug])).digest("hex");
    const collision = { id: aliasKey, entityType: "fixture_collision", entityId: latest.slug, action: "fixture" };
    await testDb.insert(schema.auditMutasi).values(collision);
    const blocked = await revisions.planRevisionRelease(release);
    expect(blocked.publicationReady).toBe(false);
    expect(blocked.blockers).toContainEqual(expect.objectContaining({ code: "CHAPTER_ALIAS_ROUTE_COLLISION" }));
    await testDb.delete(schema.auditMutasi).where(eq(schema.auditMutasi.id, aliasKey));

    const beforeRollback = await revisions.planRevisionRelease(release);
    expect(beforeRollback.publicationReady).toBe(true);
    await testDb.insert(schema.auditMutasi).values(collision);
    await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: beforeRollback.planHash })).rejects.toThrow("CHAPTER_ALIAS_ROUTE_COLLISION");
    await testDb.delete(schema.auditMutasi).where(eq(schema.auditMutasi.id, aliasKey));
    afterCanonicalLocks = async tx => { await tx.insert(schema.auditMutasi).values(collision); };
    await expect(revisions.publishRevisionRelease({ ...release, expectedPlanHash: beforeRollback.planHash })).rejects.toThrow("CHAPTER_ALIAS_ROUTE_COLLISION");
    expect(afterCanonicalLocks).toBeUndefined();
    expect((await rowFor(importId)).status).toBe("draft");
    expect((await rowFor("old-v3")).status).toBe("published");
    expect(await testDb.select().from(schema.artikel).where(eq(schema.artikel.id, newArticle))).toEqual([]);
    expect(await testDb.select().from(schema.diktatMateri).where(eq(schema.diktatMateri.id, newDiktat))).toEqual([]);
    expect(await resolveChapterReadingAlias(article.courseId, oldArticle, () => true)).toBeNull();
    expect(await testDb.select().from(schema.auditMutasi).where(eq(schema.auditMutasi.id, aliasKey))).toEqual([]);

    expect((await revisions.publishRevisionRelease({ ...release, expectedPlanHash: beforeRollback.planHash })).published).toBe(true);
    expect((await revisions.publishRevisionRelease({ ...release, expectedPlanHash: beforeRollback.planHash })).published).toBe(false);
    expect((await rowFor(importId)).status).toBe("published");
    expect((await rowFor(base.importId)).status).toBe("withdrawn");
    expect((await rowFor("old-v3")).status).toBe("withdrawn");
    const live = await testDb.select({ id: schema.imporBundle.id }).from(schema.imporBundle)
      .where(and(eq(schema.imporBundle.bundleType, "product"), eq(schema.imporBundle.status, "published")));
    expect(live).toEqual([{ id: importId }]);
    expect((await testDb.select().from(schema.publikasiBundle).where(eq(schema.publikasiBundle.imporBundleId, "old-v3")))[0].status).toBe("withdrawn");
    for (const [route, target, kind] of [[oldArticle, newArticle, "article"], [old.slug, newArticle, "article"], [oldDiktat, newDiktat, "diktat"]]) {
      expect(await resolveChapterReadingAlias(article.courseId, route, context => context.kind === kind && context.chapterId === article.chapterId)).toBe(target);
      expect(await resolveChapterReadingAlias(article.courseId, route, () => false)).toBeNull();
    }
    const { getCanonicalPublishedArticle } = await import("@/lib/articles/structured-repository");
    expect(await getCanonicalPublishedArticle(article.courseId, oldArticle)).toBeNull();
    const articleTarget = await resolveChapterReadingAlias(article.courseId, oldArticle, context => context.kind === "article");
    expect(await getCanonicalPublishedArticle(article.courseId, articleTarget!)).toMatchObject({ id: newArticle, version: 4 });
    expect(await readChapterReadingHistory(actorId, { id: newArticle, version: 4, courseId: article.courseId, chapterId: article.chapterId! }, async () => true))
      .toMatchObject({ sourceVersion: 3, completedSections: 1, unchangedCompletedSections: 0 });
    const articles = await testDb.select({ id: schema.artikel.id }).from(schema.artikel)
      .where(and(eq(schema.artikel.status, "published"), currentCanonicalChapterEdition("article")));
    const diktats = await testDb.select({ id: schema.diktatMateri.id, fileKey: schema.diktatMateri.fileKey }).from(schema.diktatMateri)
      .where(and(eq(schema.diktatMateri.status, "published"), currentCanonicalChapterEdition("diktat")));
    expect(articles).toEqual([{ id: newArticle }]);
    expect(diktats).toEqual([{ id: newDiktat, fileKey: expect.any(String) }]);
    const [aliasedPdf] = diktats;
    expect(objects.has(aliasedPdf.fileKey!)).toBe(true);
    const originalHeaders = { ...await import("next/headers") };
    const originalAuth = { ...await import("@/lib/auth") };
    const originalCourse = { ...await import("@/lib/course-utils") };
    const originalAccess = { ...await import("@/lib/student/course-access") };
    const access = { hasCourseAccess: true, hasFullContentAccess: true, tier: "enrolled", scopedChapterIds: [article.chapterId],
      capabilities: { canDownloadDiktat: true, canReadDiktat: true }, freeChapterIds: [] };
    mock.module("next/headers", () => ({ ...originalHeaders, headers: async () => new Headers() }));
    mock.module("@/lib/auth", () => ({ ...originalAuth, auth: { api: { getSession: async () => ({ user: { id: actorId } }) } } }));
    mock.module("@/lib/course-utils", () => ({ ...originalCourse, getCourse: async () => ({ id: "legacy-physics", canonicalId: article.courseId }) }));
    mock.module("@/lib/student/course-access", () => ({ ...originalAccess, resolveCourseAccess: async () => access }));
    try {
      const { GET } = await import("@/app/api/courses/[id]/diktats/[diktatId]/pdf/route");
      const pdf = (edition: string) => GET(new Request("https://example.test/api/pdf?download=1"), { params: Promise.resolve({ id: "legacy-physics", diktatId: edition }) });
      const redirected = await pdf(oldDiktat);
      expect(redirected.status).toBe(307);
      expect(redirected.headers.get("location")).toBe(`/api/courses/legacy-physics/diktats/${encodeURIComponent(newDiktat)}/pdf?download=1`);
      const served = await pdf(newDiktat);
      expect(served.status).toBe(200);
      expect(sha(new Uint8Array(await served.arrayBuffer()))).toBe(sha(objects.get(aliasedPdf.fileKey!)!));
      access.capabilities.canDownloadDiktat = false;
      expect((await pdf(oldDiktat)).status).toBe(404);
    } finally {
      mock.module("next/headers", () => originalHeaders);
      mock.module("@/lib/auth", () => originalAuth);
      mock.module("@/lib/course-utils", () => originalCourse);
      mock.module("@/lib/student/course-access", () => originalAccess);
    }

    const next = await revisions.createRevisionDraft({ actorId, kind: "product", baseImportId: importId, expectedRevision: release.entries[0].expectedRevision });
    expect(next.draftLineage).toMatchObject({ baseImportId: importId, rootImportId: base.importId });
    expect(await resolveChapterReadingAlias(article.courseId, oldDiktat, () => true)).toBe(newDiktat);
  } finally {
    afterCanonicalLocks = undefined;
    if (browser === undefined) delete process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
    else process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = browser;
  }
}, 30000);
