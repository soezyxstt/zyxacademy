import {chapterReadingLocks} from "@/lib/bundle/chapter-reading-locks";
import { admittedProductProfile, isLearningImport, isSolutionImport } from "@/lib/materials/article-v5";
import { readExamProductScope } from "@/lib/materials/exam-product-scope";
import { canonicalContentPresentation } from "@/lib/materials/content-translations";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/db";
import { asalIde, artikel, artikelIde, auditMutasi, bab, bagianPembelajaran, bagianPembelajaranIde, diktatMateri, relasiIde, diktatIde, flashcard, flashcardIde, ide, imporBundle, itemImporBundle, kemajuanFlashcardMurid, ketergantunganProduk, mataKuliah, publikasiBundle, reviewBundle, reviewItemBundle, setFlashcard, solutionCollections, vectorSyncQueue } from "@/db/schema";
import { assertAuthoringActor } from "@/lib/auth/authoring-actor";
import { storage } from "@/lib/storage";
import { buildIdeaBundleKey, buildProductBundleKey } from "@/lib/storage/keys";
import { parseIdeaBundle, serializeDeterministically, type ValidatedIdeaBundle } from "@/lib/bundle/idea-bundle-v2";
import { readSecureZip } from "@/lib/bundle/zip-reader";
import { parseAdmittedProductBundle } from "@/lib/bundle/product-staged-worker";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import { productVersionId } from "@/lib/bundle/product-identity";
import type { ProductEntity, ProductBundleValidation } from "@/lib/bundle/product-validator";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import { productInteractiveDocuments } from "@/lib/bundle/product-validator";
import { stageInteractiveDocumentAssets, validateInteractiveDocumentArchive } from "@/lib/materials/interactive-document-assets";
import { getIdeaRevisionReviewContext, publishIdeaBundle, reviewIdeaBundleRevision, withdrawIdeaBundle } from "@/lib/bundle/publication";
import { publishProductBundle, withdrawProductBundle, productPublicationLockIdentities } from "@/lib/bundle/product-publication";
import { currentPublisherProductReadiness } from "@/lib/bundle/product-readiness";
import { executePedagogicReview, type ExecutePedagogicReviewInput } from "@/lib/bundle/product-pedagogic-review";
import { reviewProductBundle } from "@/lib/bundle/product-staging";
import { productPedagogyFingerprint } from "@/lib/bundle/product-review-gate";
import { computeProductV4SectionSemanticHash, normalizeProductSectionDecisions, productSectionReviewKey, type ProductV4SectionDecision } from "@/lib/bundle/product-v4-review";
import { getProductV4VerificationReadiness } from "@/lib/bundle/product-v4-verification-service";
import { computeProductV4VerificationContentHash } from "@/lib/bundle/product-v4-verification";
import { selectProductV4ReusableDiktatVersions } from "@/lib/bundle/product-v4-revision-reuse";
import { getSolutionCollectionReviewContext, reviewSolutionCollection } from "@/lib/solutions/review";
import { solutionItemHash } from "@/lib/solutions/review-contract";
import { ideaReviewTargets, type IdeaReviewItem } from "./idea-review";
import { buildRevisionArtifact, chapterArticleV5UpgradePair, revisionValidationError, type RevisionKind, type RevisionPatchOperation } from "./revision-artifact";
import { hasChapterReadingAliasCollision, installChapterReadingMigrationAliases } from "./chapter-migration-aliases";
import { computeChapterProgressEvidence } from "./chapter-progress-evidence";
import type { DerivedContentReview, DerivedReviewRequirement } from "./revision-derived";
import { V3_LINEAGE_SUPERSEDED, wasV3LineageSuperseded, withRevisionPublication, revisionEntityKey } from "./revision-publication-context";
import { withRevisionReviewGuard } from "./revision-review-context";
import { dispatchVectorSync } from "@/lib/vector-sync-dispatch";
import { lockCanonicalIdentities, type CanonicalLock } from "@/lib/vectorize/canonical-locks";
import { assertProspectiveReleaseDependencies, assertRevisionVerificationReleaseContext } from "./revision-verification-context";
import { selectRevisionContent, type RevisionContextOptions, type RevisionResponseMode } from "./revision-response";
export { prepareRevisionVerification } from "./revision-verification-context";

export type RevisionSelector = { actorId: string; kind: RevisionKind; importId: string; expectedRevision: string };
export type RevisionReleaseEntry = { importId: string; expectedRevision: string };
export type RevisionReleaseInput = { actorId: string; entries: RevisionReleaseEntry[]; replacesImportId?: string };
const MAX_RELEASE_ENTRIES = 16;
export type CreateRevisionInput = { actorId: string; kind: RevisionKind; baseImportId: string; expectedRevision: string; entityIds?: string[]; responseMode?: RevisionResponseMode };
export type RestoreRevisionInput = { actorId: string; kind: RevisionKind; historicalImportId: string; expectedRevision: string; currentImportId: string; currentRevision: string; responseMode?: RevisionResponseMode };
export type RevisionReviewInput = RevisionSelector & { evidence: Record<string, unknown> };
type Row = typeof imporBundle.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ProductBundle = Extract<ProductBundleValidation, { success: true }>["data"];
type Bundle = ProductBundle | ValidatedIdeaBundle;
const readerBrowserReview = z.object({
  desktop: z.string().trim().min(20).max(2000),
  mobile: z.string().trim().min(20).max(2000),
}).strict();
type Lineage = {
  schema: "authoring-revision.v1"; rootImportId: string; baseImportId: string; baseRevision: string;
  previousImportId: string; previousRevision: string; stagingRunId: string; selectedEntityIds: string[];
  restoredFrom?: { importId: string; revision: string }; impact: unknown; requestFingerprint: string;
};
const digest = (value: unknown) => createHash("sha256").update(serializeDeterministically(JSON.parse(JSON.stringify(value)))).digest("hex");
const patchFingerprint = (actorId: string, importId: string, revision: string, operations: readonly RevisionPatchOperation[], derivedContentReviews?: readonly DerivedContentReview[], refreshPrintEvidence?: boolean) => digest({ actorId, importId, revision, operations, ...(derivedContentReviews?.length ? { derivedContentReviews } : {}), ...(refreshPrintEvidence ? { refreshPrintEvidence: true } : {}) });
const checksum = (bundle: Bundle) => "canonicalChecksum" in bundle ? bundle.canonicalChecksum : bundle.checksum;
const kindOf = (row: Row): RevisionKind => { if ((row.bundleType !== "idea" && row.bundleType !== "product") || row.version < (row.bundleType === "idea" ? 2 : 3)) throw new Error("REVISION_V3_OR_LATER_REQUIRED"); return row.bundleType; };
function lineageOf(row: Row): Lineage | null {
  const value = row.validationReport.revisionLineage as Lineage | undefined;
  return value?.schema === "authoring-revision.v1" ? value : null;
}
function priorDerivedRequirements(lineage: Lineage | null): DerivedReviewRequirement[] {
  const impact = lineage?.impact as { derivedReviewRequirements?: unknown } | undefined;
  if (!Array.isArray(impact?.derivedReviewRequirements)) return [];
  return impact.derivedReviewRequirements.filter((value): value is DerivedReviewRequirement => !!value && typeof value === "object"
    && typeof value.entityId === "string" && typeof value.sourceArticleId === "string" && typeof value.sourceArticleHash === "string"
    && /^[a-f0-9]{64}$/.test(value.sourceArticleHash) && Array.isArray(value.unitIds) && value.unitIds.every((id: unknown) => typeof id === "string"));
}
async function authorize(actorId: string, connection: typeof db | Tx = db, lock = false) {
  await assertAuthoringActor(connection, actorId, { roles: ["admin"], error: "REVISION_ADMIN_REQUIRED", requireLegacyAdmin: true, lock });
}
async function rowFor(importId: string, expectedRevision: string, kind?: RevisionKind, connection: typeof db | Tx = db, lock = false) {
  if (!/^[a-f0-9]{64}$/.test(expectedRevision)) throw new Error("REVISION_EXPECTED_CHECKSUM_REQUIRED");
  const query = connection.select().from(imporBundle).where(eq(imporBundle.id, importId)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row || kind && row.bundleType !== kind) throw new Error("REVISION_NOT_FOUND");
  kindOf(row);
  if (row.checksum !== expectedRevision) throw new Error("REVISION_STALE_CONTEXT");
  return row;
}
async function bundleFor(row: Row): Promise<Bundle> {
  if (!storage.download) throw new Error("REVISION_ARTIFACT_UNAVAILABLE");
  const bytes = await storage.download(row.sourceUriOrKey);
  const bundle = row.bundleType === "idea" ? parseIdeaBundle(readSecureZip(bytes)) : parseAdmittedProductBundle(bytes, row);
  if (bundle.manifest.schemaVersion !== `${row.bundleType}-bundle.v${row.version}`) throw new Error("REVISION_SCHEMA_IDENTITY_MISMATCH");
  if (checksum(bundle) !== row.checksum || bundle.manifest.bundleId !== row.bundleId) throw new Error("REVISION_ARTIFACT_MISMATCH");
  return bundle;
}
function productBundle(bundle: Bundle): ProductBundle { if (!("products" in bundle)) throw new Error("REVISION_KIND_MISMATCH"); return bundle; }
function ideaBundle(bundle: Bundle): ValidatedIdeaBundle { if (!("entities" in bundle)) throw new Error("REVISION_KIND_MISMATCH"); return bundle; }
async function scopeFor(bundle: Bundle, connection: typeof db | Tx = db, allowLegacyChapter = false) {
  const courses = await connection.select().from(mataKuliah).where(or(eq(mataKuliah.id, bundle.manifest.courseId), eq(mataKuliah.legacyCourseId, bundle.manifest.courseId))).limit(2);
  if (courses.length !== 1) throw new Error("REVISION_COURSE_SCOPE_AMBIGUOUS");
  const [course] = courses;
  if (!course || !course.legacyCourseId) throw new Error("REVISION_COURSE_NOT_FOUND");
  if ("products" in bundle) {
    const examScope = readExamProductScope(bundle.products, bundle.manifest.schemaVersion);
    if (examScope) {
      const chapters = await connection.select({ id: bab.id }).from(bab).where(and(eq(bab.mataKuliahId, course.id), eq(bab.status, "active"), inArray(bab.id, examScope.chapterIds)));
      if (chapters.length !== examScope.chapterIds.length) throw new Error("REVISION_CHAPTER_SCOPE_MISMATCH");
      return { courseId: course.id, artifactCourseId: bundle.manifest.courseId, legacyCourseId: course.legacyCourseId, chapterId: examScope.chapterIds[0], courseTitle: course.title, chapterTitle: examScope.exam.toUpperCase(), examScope };
    }
  }
  const ids = new Set<string>();
  if ("entities" in bundle) {
    for (const entity of [...bundle.entities.ideas, ...bundle.entities.learningSections, ...bundle.entities.sourceMaterials]) if (entity.chapterId) ids.add(entity.chapterId);
  } else for (const product of bundle.products) {
    if ("chapterId" in product && typeof product.chapterId === "string") ids.add(product.chapterId);
    if ("chapterIds" in product && Array.isArray(product.chapterIds)) for (const id of product.chapterIds) ids.add(id);
  }
  if (ids.size !== 1) throw new Error("REVISION_SINGLE_CHAPTER_SCOPE_REQUIRED");
  const chapterId = [...ids][0];
  const chapters = await connection.select().from(bab).where(and(eq(bab.mataKuliahId, course.id),
    allowLegacyChapter ? or(eq(bab.id, chapterId), eq(bab.legacyChapterId, chapterId)) : eq(bab.id, chapterId))).limit(2);
  if (chapters.length !== 1) throw new Error("REVISION_CHAPTER_SCOPE_MISMATCH");
  const [chapter] = chapters;
  return { courseId: course.id, artifactCourseId: bundle.manifest.courseId, legacyCourseId: course.legacyCourseId, chapterId: chapter.id, courseTitle: course.title, chapterTitle: chapter.title };
}
function inventory(bundle: Bundle) {
  if ("products" in bundle) return [
    ...bundle.products.map(product => ({ entityType: product.productType, entityId: product.id, entityVersion: product.version, entityHash: productEntityHash(product) })),
    ...bundle.dependencies.map(dependency => ({ entityType: "dependency", entityId: dependency.id, entityVersion: dependency.downstreamVersion, entityHash: digest(dependency) })),
  ];
  return [
    ...bundle.entities.sourceMaterials.map(entity => ({ entityType: "source_material", entityId: entity.id, entityVersion: entity.version, entityHash: digest(entity) })),
    ...bundle.entities.sourceChunks.map(entity => ({ entityType: "source_chunk", entityId: entity.id, entityVersion: entity.sourceVersion, entityHash: digest(entity) })),
    ...bundle.entities.ideas.map(entity => ({ entityType: "idea", entityId: entity.id, entityVersion: entity.version, entityHash: digest(entity) })),
    ...bundle.entities.provenance.map(entity => ({ entityType: "provenance", entityId: entity.id, entityVersion: 1, entityHash: digest(entity) })),
    ...bundle.entities.relations.map(entity => ({ entityType: "relation", entityId: entity.id, entityVersion: entity.version, entityHash: digest(entity) })),
    ...bundle.entities.learningSections.map(entity => ({ entityType: "learning_section", entityId: entity.id, entityVersion: 1, entityHash: digest(entity) })),
  ];
}

function ideaPresentationOnlyKeys(before: ValidatedIdeaBundle, after: ValidatedIdeaBundle): Set<string> {
  const keys = new Set<string>();
  const collections = [["idea", before.entities.ideas, after.entities.ideas], ["relation", before.entities.relations, after.entities.relations]] as const;
  for (const [type, previous, current] of collections) {
    const oldById = new Map(previous.map(entity => [entity.id, entity] as const));
    for (const entity of current) {
      const old = oldById.get(entity.id);
      if (old && digest(canonicalContentPresentation(old)) === digest(canonicalContentPresentation(entity))) keys.add(revisionEntityKey(type, entity.id));
    }
  }
  return keys;
}

function ideaDependencyChanges(entries: readonly LoadedReleaseEntry[]): string[] {
  const ids = new Set<string>();
  for (const { bundle, baseBundle } of entries) {
    if (!("entities" in bundle) || !("entities" in baseBundle)) continue;
    const old = new Map(baseBundle.entities.ideas.map(idea => [idea.id, idea]));
    const next = new Map(bundle.entities.ideas.map(idea => [idea.id, idea]));
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      if (old.get(id)?.version !== next.get(id)?.version || old.get(id)?.semanticHash !== next.get(id)?.semanticHash) ids.add(id);
    }
  }
  return [...ids];
}
const identitySnapshot = (row: Row) => digest({ id: row.id, checksum: row.checksum, status: row.status, sourceUriOrKey: row.sourceUriOrKey, version: row.version, courseId: row.courseId, validationReport: row.validationReport });
async function audit(tx: Tx, actorId: string, row: Row, action: string, after: Record<string, unknown>, before: Record<string, unknown> | null = null) {
  await tx.insert(auditMutasi).values({ id: `audit-revision-${randomUUID()}`, actorId, entityType: "authoring_revision", entityId: row.id, action, beforeSnapshot: before, afterSnapshot: after, correlationId: lineageOf(row)?.rootImportId ?? row.id, courseId: row.courseId });
}
async function latestLive(rootImportId: string, connection: typeof db | Tx = db) {
  return connection.select().from(imporBundle).where(and(eq(imporBundle.status, "published"), or(eq(imporBundle.id, rootImportId), sql`${imporBundle.validationReport}->'revisionLineage'->>'rootImportId' = ${rootImportId}`))).limit(2);
}

/** Persist a new immutable revision and close only its preceding unpublished draft. */
async function persistDraft(input: { actorId: string; kind: RevisionKind; source: Row; original: Bundle; operations: RevisionPatchOperation[]; derivedContentReviews?: DerivedContentReview[]; refreshPrintEvidence?: boolean; previous?: Row; selectedEntityIds?: string[]; restoreFrom?: Row; base?: Row; versionOverrides?: Record<string, number>; responseMode?: RevisionResponseMode }) {
  if (input.source.status !== "published" && input.source.validationReport.chapterReadingMigration || input.restoreFrom?.validationReport.chapterReadingMigration && input.restoreFrom.status !== "published") throw new Error("CHAPTER_MIGRATION_RESTAGE_REQUIRED");
  const previousLineage = lineageOf(input.previous ?? input.source);
  const base = input.base ?? (input.source.status === "published" ? input.source : previousLineage ? await rowFor(previousLineage.baseImportId, previousLineage.baseRevision, input.kind) : input.source);
  const importId = `impor-${input.kind}-revision-${randomUUID()}`;
  const stagingRunId = input.previous && previousLineage ? previousLineage.stagingRunId : `mcp-run-${randomUUID()}`;
  const bundleId = `revision-${randomUUID()}`;
  const artifactInput = { kind: input.kind, original: input.original, bundleId, operations: input.operations,
    derivedContentReviews: input.derivedContentReviews, priorDerivedReviewRequirements: priorDerivedRequirements(previousLineage),
    incrementVersions: Boolean(input.operations.length || input.derivedContentReviews?.length || input.refreshPrintEvidence), versionOverrides: input.versionOverrides };
  const mayReusePrint = !!input.previous && isLearningImport(input.source) && "products" in input.original;
  const possibleDiktatIds = mayReusePrint ? productBundle(input.original).products.filter(product => product.productType === "diktat").map(product => product.id) : [];
  let built = buildRevisionArtifact({ ...artifactInput, preserveUnchangedDiktatIds: possibleDiktatIds });
  const printContextChanged = possibleDiktatIds.length > 0 && (serializeDeterministically(productBundle(input.original).products) !== serializeDeterministically(productBundle(built.bundle).products)
    || serializeDeterministically(productBundle(input.original).dependencies) !== serializeDeterministically(productBundle(built.bundle).dependencies));
  if (possibleDiktatIds.length && (printContextChanged || input.refreshPrintEvidence)) {
    const selected = previousLineage?.selectedEntityIds ?? [];
    const priorPrintImpact = (previousLineage?.impact as { printVersionReuse?: { preservedEntityIds?: unknown } } | undefined)?.printVersionReuse?.preservedEntityIds;
    const permittedRefresh = possibleDiktatIds.filter(id => !selected.length || selected.includes(id)
      || productBundle(input.original).products.some(product => product.id === id && product.productType === "diktat" && !!product.sourceArticleId && selected.includes(product.sourceArticleId))
      || Array.isArray(priorPrintImpact) && priorPrintImpact.includes(id));
    if (input.refreshPrintEvidence && !permittedRefresh.length) throw new Error("REVISION_PRINT_REFRESH_OUTSIDE_SELECTION");
    const unchangedIds = productBundle(built.bundle).products.filter(product => product.productType === "diktat"
      && (!input.refreshPrintEvidence || permittedRefresh.includes(product.id))
      && productBundle(input.original).products.some(previous => previous.id === product.id && serializeDeterministically(previous) === serializeDeterministically(product))).map(product => product.id);
    if (unchangedIds.length) {
      const reuse = await selectProductV4ReusableDiktatVersions({ source: input.source, original: productBundle(input.original),
        candidate: productBundle(built.bundle), runId: stagingRunId, rootImportId: previousLineage?.rootImportId ?? base.id });
      const preservedEntityIds = unchangedIds.filter(id => reuse.preserveUnchangedDiktatIds.includes(id));
      const advancedEntityIds = unchangedIds.filter(id => !preservedEntityIds.includes(id));
      if (advancedEntityIds.length) built = buildRevisionArtifact({ ...artifactInput,
        preserveUnchangedDiktatIds: [...possibleDiktatIds.filter(id => !unchangedIds.includes(id)), ...preservedEntityIds],
        ...(input.refreshPrintEvidence ? { refreshPrintEvidenceIds: advancedEntityIds } : {}) });
      built.impact.printVersionReuse = { preservedEntityIds, advancedEntityIds, reason: reuse.reason };
    }
  }
  const bundle = built.bundle as Bundle;
  if (input.previous && !built.impact.changed) {
    const current = await rowFor(input.previous.id, input.previous.checksum, input.kind);
    return revisionContextFromArtifact({ actorId: input.actorId, kind: input.kind, responseMode: input.responseMode }, current, input.original);
  }
  const scope = await scopeFor(bundle);
  const chapterArticleUpgrade = input.kind === "product" && base.version === 4 && bundle.manifest.schemaVersion === "product-bundle.v5";
  if (chapterArticleUpgrade) {
    const sourceBundle = base.id === input.source.id ? input.original : await bundleFor(base);
    chapterArticleV5UpgradePair(productBundle(sourceBundle), productBundle(bundle));
  }
  if ("products" in bundle) {
    if (bundle.products.some(product => !["article", "diktat", "flashcard_set", "flashcard", "solution_collection"].includes(product.productType))) throw new Error("REVISION_LEARNING_PRODUCTS_ONLY");
    const admitted = await validateProductBundleAdmission(built.bytes);
    if (!admitted.success) throw revisionValidationError("REVISION_ADMISSION_FAILED", admitted.issues);
    if (admitted.data.checksum !== checksum(bundle)) throw new Error("REVISION_ADMISSION_FAILED");
    const pairs = await validateInteractiveDocumentArchive(productInteractiveDocuments(bundle.products), bundle.manifest.visualAssets ?? [], bundle.files);
    if (pairs.length) await stageInteractiveDocumentAssets(pairs);
  }
  const selectedEntityIds = input.selectedEntityIds ?? (input.previous ? previousLineage?.selectedEntityIds : []) ?? [];
  const available = new Set([...inventory(bundle), ...inventory(input.original)].map(item => item.entityId));
  if (selectedEntityIds.some(id => !available.has(id))) throw new Error("REVISION_ENTITY_SELECTION_INVALID");
  const lineage: Lineage = { schema: "authoring-revision.v1", rootImportId: previousLineage?.rootImportId ?? base.id, baseImportId: base.id, baseRevision: base.checksum, previousImportId: input.previous?.id ?? input.source.id, previousRevision: input.previous?.checksum ?? input.source.checksum, stagingRunId, selectedEntityIds, requestFingerprint: patchFingerprint(input.actorId, input.source.id, input.source.checksum, input.operations, input.derivedContentReviews, input.refreshPrintEvidence), ...(input.restoreFrom ? { restoredFrom: { importId: input.restoreFrom.id, revision: input.restoreFrom.checksum } } : {}), impact: built.impact };
  const artifactKeyInput = { runId: stagingRunId, bundleId, checksum: checksum(bundle) };
  const sourceKey = input.kind === "idea" ? buildIdeaBundleKey(artifactKeyInput) : buildProductBundleKey(artifactKeyInput);
  await storage.upload(built.bytes, `${bundleId}.zip`, "application/zip", { key: sourceKey, metadata: { importId, checksum: checksum(bundle), rootImportId: lineage.rootImportId } });
  await db.transaction(async tx => {
    await authorize(input.actorId, tx, true);
    const source = await rowFor(input.source.id, input.source.checksum, input.kind, tx, true);
    if (identitySnapshot(source) !== identitySnapshot(input.source)) throw new Error("REVISION_STALE_CONTEXT");
    if (input.previous && !["draft", "validated", "approved", "rejected"].includes(source.status)) throw new Error("REVISION_DRAFT_REQUIRED");
    if ("products" in bundle) await lockCanonicalIdentities(tx,chapterReadingLocks(bundle.products));
    const items = inventory(bundle);
    const products = "products" in bundle ? bundle.products : [];
    const article = products.find(product => product.productType === "article");
    const diktat = products.find(product => product.productType === "diktat");
    const titledProduct = products.find((product): product is ProductEntity & { title: string } => "title" in product && typeof product.title === "string");
    const bundleTitle = "title" in (bundle.manifest as object) ? String((bundle.manifest as unknown as { title: string }).title) : titledProduct?.title ?? ("entities" in bundle ? bundle.entities.learningSections[0]?.title : null) ?? scope.chapterTitle;
    const report = { ...("products" in bundle ? admittedProductProfile(bundle) : {}), ...(chapterArticleUpgrade ? { chapterArticleUpgrade: true } : {}), valid: true, chapterId: scope.examScope ? null : scope.chapterId, examScope: scope.examScope, bundleTitle, publicationBlocked: "publicationBlocked" in bundle ? bundle.publicationBlocked : false, issues: "issues" in bundle ? bundle.issues : [], productCount: products.length, dependencyCount: "dependencies" in bundle ? bundle.dependencies.length : 0, articleId: article?.id ?? null, diktatId: diktat?.id ?? null, articleGenerationHash: article?.generationHash ?? null, diktatGenerationHash: diktat?.generationHash ?? null, contentFingerprint: productPedagogyFingerprint(products), revisionLineage: lineage };
    await tx.insert(imporBundle).values({ id: importId, bundleId, bundleType: input.kind, version: chapterArticleUpgrade ? 5 : input.source.version, checksum: checksum(bundle), sourceUriOrKey: sourceKey, courseId: scope.legacyCourseId, requestedBy: input.actorId, status: input.kind === "idea" ? "validated" : "draft", validationReport: report });
    if (items.length) await tx.insert(itemImporBundle).values(items.map(item => ({ ...item, id: `revision-item-${randomUUID()}`, imporBundleId: importId, status: input.kind === "idea" ? "validated" as const : "draft" as const })));
    await tx.insert(auditMutasi).values({ id: `audit-stage-${randomUUID()}`, actorId: input.actorId, entityType: `${input.kind}_bundle`, entityId: importId, action: "draft_created", correlationId: stagingRunId, afterSnapshot: { checksum: checksum(bundle), bundleId, revisionLineage: lineage } });
    const [created] = await tx.select().from(imporBundle).where(eq(imporBundle.id, importId));
    await audit(tx, input.actorId, created, input.restoreFrom ? "revision_restored" : input.previous ? "revision_patched" : "revision_created", { rootImportId: lineage.rootImportId, revision: created.checksum, sourceUriOrKey: sourceKey, lineage, impact: built.impact }, { importId: input.source.id, revision: input.source.checksum, sourceUriOrKey: input.source.sourceUriOrKey });
    if (built.impact.appliedDerivedContentReviews?.length) await audit(tx, input.actorId, created, "derived_content_reviewed", {
      revision: created.checksum, reviews: built.impact.appliedDerivedContentReviews,
    }, { importId: input.source.id, revision: input.source.checksum });
    if (input.previous) {
      await tx.update(imporBundle).set({ status: "withdrawn", updatedAt: new Date() }).where(eq(imporBundle.id, input.previous.id));
      await audit(tx, input.actorId, source, "draft_superseded", { rootImportId: lineage.rootImportId, successorImportId: importId, successorRevision: created.checksum, state: "superseded_draft" });
    }
  });
  // The new archive was built and admitted above. Read the committed identity,
  // but do not download and validate those same immutable bytes again.
  const created = await rowFor(importId, checksum(bundle), input.kind);
  return revisionContextFromArtifact({ actorId: input.actorId, kind: input.kind, responseMode: input.responseMode }, created, bundle, scope);
}

export async function createRevisionDraft(input: CreateRevisionInput) {
  await authorize(input.actorId);
  if (input.entityIds && (input.entityIds.length > 256 || new Set(input.entityIds).size !== input.entityIds.length)) throw new Error("REVISION_ENTITY_SELECTION_INVALID");
  const source = await rowFor(input.baseImportId, input.expectedRevision, input.kind);
  if (!["published", "draft", "validated", "approved", "rejected"].includes(source.status)) throw new Error("REVISION_LIVE_OR_DRAFT_REQUIRED");
  return persistDraft({ ...input, source, original: await bundleFor(source), operations: [], selectedEntityIds: input.entityIds });
}
export async function patchRevisionDraft(input: RevisionSelector & { operations: RevisionPatchOperation[]; derivedContentReviews?: DerivedContentReview[]; refreshPrintEvidence?: boolean; responseMode?: RevisionResponseMode }) {
  await authorize(input.actorId);
  if ((!input.operations.length && !input.derivedContentReviews?.length && !input.refreshPrintEvidence) || input.operations.length > 128 || (input.derivedContentReviews?.length ?? 0) > 100 || Buffer.byteLength(JSON.stringify({ operations: input.operations, derivedContentReviews: input.derivedContentReviews })) > 512 * 1024) throw new Error("REVISION_PATCH_LIMIT");
  if (input.refreshPrintEvidence && (input.operations.length || input.derivedContentReviews?.length)) throw new Error("REVISION_PRINT_REFRESH_CONTENT_PATCH_NOT_ALLOWED");
  const source = await rowFor(input.importId, input.expectedRevision, input.kind);
  const lineage = lineageOf(source);
  if (input.refreshPrintEvidence && (input.kind !== "product" || !isLearningImport(source))) throw new Error("REVISION_PRINT_REFRESH_V4_REQUIRED");
  if (lineage && source.status === "withdrawn") {
    const fingerprint = patchFingerprint(input.actorId, source.id, source.checksum, input.operations, input.derivedContentReviews, input.refreshPrintEvidence);
    const [successor] = await db.select().from(imporBundle).where(and(sql`${imporBundle.validationReport}->'revisionLineage'->>'previousImportId' = ${source.id}`, sql`${imporBundle.validationReport}->'revisionLineage'->>'requestFingerprint' = ${fingerprint}`)).limit(1);
    if (successor) return getRevisionContext({ actorId: input.actorId, kind: input.kind, importId: successor.id, expectedRevision: successor.checksum, responseMode: input.responseMode });
  }
  if (!lineage || !["draft", "validated", "approved", "rejected"].includes(source.status)) throw new Error("REVISION_DRAFT_REQUIRED");
  if (lineage.selectedEntityIds.length && input.operations.some(operation => !lineage.selectedEntityIds.includes(operation.target.entityId))) throw new Error("REVISION_PATCH_OUTSIDE_SELECTION");
  const original = await bundleFor(source);
  if (input.refreshPrintEvidence && !productBundle(original).products.some(product => product.productType === "diktat")) throw new Error("REVISION_PRINT_REFRESH_DIKTAT_REQUIRED");
  if (lineage.selectedEntityIds.length && input.derivedContentReviews?.some(review => {
    if (lineage.selectedEntityIds.includes(review.entityId)) return false;
    if (!("products" in original) || !lineage.selectedEntityIds.includes(review.sourceArticleId)) return true;
    const diktat = original.products.find(product => product.id === review.entityId && product.productType === "diktat");
    const article = original.products.find(product => product.id === review.sourceArticleId && product.productType === "article");
    if (diktat?.productType !== "diktat" || article?.productType !== "article" || diktat.sourceArticleId !== article.id
      || diktat.sourceArticleHash !== article.generationHash || diktat.sourceArticleVersion !== article.version) return true;
    return !original.dependencies.some(edge => edge.upstreamEntityType === "product" && edge.upstreamEntityId === article.id
      && edge.upstreamVersion === article.version && edge.upstreamHash === article.generationHash
      && edge.downstreamEntityId === diktat.id && edge.downstreamVersion === diktat.version && edge.downstreamHash === diktat.generationHash);
  })) throw new Error("REVISION_PATCH_OUTSIDE_SELECTION");
  return persistDraft({ ...input, source, previous: source, original });
}
export async function restoreRevisionDraft(input: RestoreRevisionInput) {
  await authorize(input.actorId);
  const historical = await rowFor(input.historicalImportId, input.expectedRevision, input.kind);
  const current = await rowFor(input.currentImportId, input.currentRevision, input.kind);
  const root = lineageOf(current)?.rootImportId ?? current.id;
  if ((lineageOf(historical)?.rootImportId ?? historical.id) !== root || current.status !== "published") throw new Error("REVISION_RESTORE_LINEAGE_CONFLICT");
  const original = await bundleFor(historical), live = await bundleFor(current);
  if (original.manifest.schemaVersion !== live.manifest.schemaVersion) throw new Error("REVISION_RESTORE_PROFILE_MISMATCH");
  const floors = new Map(inventory(live).map(item => [item.entityId, item.entityVersion]));
  const historicalVersions = await db.select({ id: itemImporBundle.entityId, version: itemImporBundle.entityVersion }).from(itemImporBundle).where(inArray(itemImporBundle.entityId, inventory(original).map(item => item.entityId)));
  for (const item of historicalVersions) floors.set(item.id, Math.max(floors.get(item.id) ?? 0, item.version));
  const versionOverrides = Object.fromEntries(inventory(original).filter(item => ["idea", "relation", "article", "diktat", "flashcard", "flashcard_set", "solution_collection"].includes(item.entityType)).map(item => [item.entityId, Math.max(item.entityVersion, floors.get(item.entityId) ?? 0) + 1]));
  return persistDraft({ actorId: input.actorId, kind: input.kind, source: current, base: current, original, operations: [], restoreFrom: historical, versionOverrides, responseMode: input.responseMode });
}

function unitContext(product: ProductEntity) {
  const { version: _version, generationHash: _generationHash, ...value } = product;
  if (value.productType === "article") { const { sections: _sections, visuals: _visuals, ...parent } = value; return digest(parent); }
  if (value.productType === "solution_collection") { const { items: _items, ...parent } = value.collection; return digest({ ...value, collection: parent }); }
  return digest(value);
}
async function reusableEvidence(row: Row, bundle: Bundle, actorId: string) {
  const lineage = lineageOf(row);
  const empty = { sourceImportId: null as string | null, sourceRevision: null as string | null, units: [] as string[], ideaItems: [] as IdeaReviewItem[], sectionDecisions: [] as Array<ProductV4SectionDecision & { productId: string }>, solutionItems: [] as Array<Parameters<typeof reviewSolutionCollection>[0]["items"][number]>, token: digest(null) };
  if (!lineage) return empty;
  // Follow only exact predecessor links. One bounded recursive lookup replaces
  // three network round trips per unreviewed ancestor, including fork histories.
  const [source] = await db.select().from(imporBundle).where(eq(imporBundle.id, sql`(
    with recursive revision_ancestors as (
      select i.id, i.validation_report as lineage_report, 0 as depth, array[i.id]::text[] as visited
      from ${imporBundle} i
      where i.id = ${lineage.previousImportId} and i.checksum = ${lineage.previousRevision}
        and i.bundle_type = ${kindOf(row)} and i.version >= ${row.bundleType === "idea" ? 2 : 3}
      union all
      select p.id, p.validation_report, a.depth + 1, a.visited || p.id
      from revision_ancestors a
      join ${imporBundle} p on p.id = a.lineage_report->'revisionLineage'->>'previousImportId'
        and p.checksum = a.lineage_report->'revisionLineage'->>'previousRevision'
        and p.bundle_type = ${kindOf(row)} and p.version >= ${row.bundleType === "idea" ? 2 : 3}
      where a.depth < 99 and not p.id = any(a.visited)
        and a.lineage_report->'revisionLineage'->>'schema' = 'authoring-revision.v1'
        and a.lineage_report->'revisionLineage'->>'rootImportId' = ${lineage.rootImportId}
    )
    select a.id from revision_ancestors a
    where exists (select 1 from ${reviewBundle} where ${reviewBundle.imporBundleId} = a.id and ${reviewBundle.reviewerId} = ${actorId})
       or exists (select 1 from ${reviewItemBundle} where ${reviewItemBundle.imporBundleId} = a.id and ${reviewItemBundle.reviewerId} = ${actorId})
    order by a.depth limit 1
  )`)).limit(1);
  if (!source) return empty;
  const [reviews, items] = await Promise.all([
    db.select().from(reviewBundle).where(and(eq(reviewBundle.imporBundleId, source.id), eq(reviewBundle.reviewerId, actorId))),
    db.select().from(reviewItemBundle).where(and(eq(reviewItemBundle.imporBundleId, source.id), eq(reviewItemBundle.reviewerId, actorId))),
  ]);
  const previous = await bundleFor(source);
  const result = { ...empty, sourceImportId: source.id, sourceRevision: source.checksum };
  if ("entities" in previous && "entities" in bundle) {
    const context = (value: ValidatedIdeaBundle) => digest({ courseId: value.manifest.courseId, sourceMaterials: value.entities.sourceMaterials, sourceChunks: value.entities.sourceChunks, provenance: value.entities.provenance, relations: value.entities.relations, learningSections: value.entities.learningSections });
    if (context(previous) === context(bundle)) {
      const hashes = new Map(ideaReviewTargets(previous).map(target => [target.ideaId, target.ideaHash]));
      const targets = ideaReviewTargets(bundle);
      for (const target of targets) {
        const saved = items.find(item => item.targetType === "idea" && item.targetId === target.ideaId && item.status !== "pending");
        if (saved && hashes.get(target.ideaId) === target.ideaHash) {
          result.ideaItems.push({ ...target, status: saved.status as IdeaReviewItem["status"], notes: saved.notes });
          result.units.push(revisionEntityKey("idea", target.ideaId));
        }
      }
    }
  }
  if ("products" in previous && "products" in bundle) {
    for (const product of bundle.products) {
      const before = previous.products.find(candidate => candidate.id === product.id && candidate.productType === product.productType);
      if (!before || unitContext(before) !== unitContext(product)) continue;
      const dependencyContext = (value: ProductBundle) => value.dependencies.filter(dependency => dependency.downstreamEntityId === product.id).map(({ downstreamHash: _hash, downstreamVersion: _version, ...dependency }) => dependency).sort((a,b)=>a.id.localeCompare(b.id));
      if (digest(dependencyContext(previous)) !== digest(dependencyContext(bundle))) continue;
      if (product.productType === "article" && before.productType === "article") {
        for (const section of product.sections) {
          if (!before.sections.some(candidate => candidate.id === section.id)) continue;
          const currentHash = computeProductV4SectionSemanticHash(product, section.id);
          if (computeProductV4SectionSemanticHash(before, section.id) !== currentHash) continue;
          const saved = items.find(item => item.productId === product.id && item.targetType === "article_section" && item.targetId === section.id && item.status !== "pending");
          if (!saved) continue;
          result.sectionDecisions.push({ productId: product.id, sectionId: section.id, semanticHash: currentHash, decision: saved.status as "approved" | "changes_requested", ...(saved.notes ? { notes: saved.notes } : {}) });
          result.units.push(JSON.stringify([product.id, "section", section.id]));
        }
      }
      if (product.productType === "solution_collection" && before.productType === "solution_collection") {
        const review = reviews[0];
        if (!review?.notes) continue;
        let parsed: { revision?: string; productId?: string; items?: Parameters<typeof reviewSolutionCollection>[0]["items"] };
        try { parsed = JSON.parse(review.notes); } catch { continue; }
        if (parsed.revision !== source.checksum || parsed.productId !== before.id || !Array.isArray(parsed.items)) continue;
        for (const item of product.collection.items) {
          const old = before.collection.items.find(candidate => candidate.id === item.id);
          const saved = parsed.items.find(candidate => candidate.itemId === item.id);
          if (!old || !saved || solutionItemHash(old) !== solutionItemHash(item) || saved.itemHash !== solutionItemHash(item)) continue;
          result.solutionItems.push(saved);
          result.units.push(JSON.stringify([product.id, "item", item.id]));
        }
      }
    }
  }
  result.token = digest({ actorId, source: identitySnapshot(source), current: row.checksum, reviews: [...reviews].sort((a,b)=>a.id.localeCompare(b.id)), items: [...items].sort((a,b)=>a.id.localeCompare(b.id)), units: [...result.units].sort() });
  return result;
}

export async function getRevisionContext(input: RevisionSelector & RevisionContextOptions) {
  await authorize(input.actorId);
  const row = await rowFor(input.importId, input.expectedRevision, input.kind);
  const bundle = await bundleFor(row);
  return revisionContextFromArtifact(input, row, bundle);
}

/** Only accepts a server-loaded or freshly admitted artifact, never caller-provided content. */
async function revisionContextFromArtifact(input: Pick<RevisionSelector, "actorId" | "kind"> & RevisionContextOptions, row: Row, bundle: Bundle, resolvedScope?: Awaited<ReturnType<typeof scopeFor>>) {
  const scope = resolvedScope ?? await scopeFor(bundle);
  const lineage = lineageOf(row);
  const draft = ["draft", "validated", "approved", "rejected"].includes(row.status);
  const selection = input.target ? selectRevisionContent(bundle, input.target) : undefined;
  // Compact edits and targeted reads need identity and scope, not publication readiness.
  // Review and release services still compute and enforce their complete gates.
  const includeReview = input.responseMode !== "compact" && !input.target;
  let reviewContext: unknown = null;
  if (includeReview && draft && input.kind === "idea") reviewContext = await getIdeaRevisionReviewContext({ importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum });
  if (includeReview && draft && input.kind === "product" && isSolutionImport(row)) reviewContext = await getSolutionCollectionReviewContext({ importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum });
  if (includeReview && draft && input.kind === "product" && !isSolutionImport(row)) {
    const admitted = productBundle(bundle);
    reviewContext = { policyVersion: (await import("@/lib/materials/quality-policy")).QUALITY_POLICY_VERSION, contentFingerprint: productPedagogyFingerprint(admitted.products), sections: admitted.products.flatMap(product => product.productType === "article" ? product.sections.map(section => ({ productId: product.id, sectionId: section.id, semanticHash: computeProductV4SectionSemanticHash(product, section.id) })) : []), readiness: await currentPublisherProductReadiness(row.id, input.actorId),
      ...(isLearningImport(row) ? { verificationContentHash: computeProductV4VerificationContentHash(admitted) } : {}) };
  }
  const nextActions = draft
    ? lineage
      ? ["authoring.patch_revision", ...(isLearningImport(row) ? ["authoring.verify_product_bundle"] : []), "authoring.review_revision", "authoring.plan_release"]
      : ["authoring.create_revision", "authoring.list_revisions"]
    : row.status === "published"
      ? ["authoring.create_revision", "authoring.list_revisions", "authoring.restore_revision"]
      : ["authoring.list_revisions", "authoring.restore_revision"];
  return { kind: input.kind, importId: row.id, revision: row.checksum, version: row.version, schemaVersion: bundle.manifest.schemaVersion, status: row.status, scope, stagingRunId: lineage?.stagingRunId ?? null, draftLineage: lineage, bundle: "products" in bundle ? { manifest: bundle.manifest, products: bundle.products, dependencies: bundle.dependencies } : { manifest: bundle.manifest, entities: bundle.entities }, ...(selection ? { selection } : {}), reviewContext, reviewReuse: includeReview && draft ? await reusableEvidence(row, bundle, input.actorId) : null, nextActions };
}

export async function listRevisionHistory(input: RevisionSelector) {
  await authorize(input.actorId);
  const row = await rowFor(input.importId, input.expectedRevision, input.kind);
  const root = lineageOf(row)?.rootImportId ?? row.id;
  const rows = await db.select().from(imporBundle).where(and(eq(imporBundle.bundleType, input.kind), or(eq(imporBundle.id, root), sql`${imporBundle.validationReport}->'revisionLineage'->>'rootImportId' = ${root}`))).orderBy(desc(imporBundle.createdAt), desc(imporBundle.id)).limit(100);
  return { kind: input.kind, importId: row.id, revision: row.checksum, rootImportId: root, revisions: rows.map(item => ({ importId: item.id, revision: item.checksum, status: item.status, createdAt: item.createdAt.toISOString(), actorId: item.requestedBy, lineage: lineageOf(item) })), limit: 100, nextActions: ["authoring.get_edit_context", "authoring.restore_revision"] };
}

export async function reviewRevisionDraft(input: RevisionReviewInput) {
  await authorize(input.actorId);
  const row = await rowFor(input.importId, input.expectedRevision, input.kind);
  const bundle = await bundleFor(row);
  if (!["draft", "validated", "approved", "rejected"].includes(row.status)) throw new Error("REVISION_DRAFT_REQUIRED");
  const { readerBrowserReview: readerEvidence, ...evidence } = input.evidence;
  const browserReview = readerEvidence === undefined ? undefined : readerBrowserReview.parse(readerEvidence);
  if (browserReview && (row.bundleType !== "product" || row.version !== 5 || !isLearningImport(row) || evidence.decision !== "approved")) throw new Error("REVISION_V3_PREDECESSOR_BROWSER_REVIEW_INVALID");
  const reuse = await reusableEvidence(row, bundle, input.actorId);
  const reuseRequested = evidence.reuseUnchanged === true;
  if (reuseRequested && evidence.reuseToken !== reuse.token) throw new Error("REVISION_REVIEW_REUSE_STALE");
  const explicitItems = Array.isArray(evidence.items) ? evidence.items as Array<Record<string, unknown>> : [];
  const recordReview = async () => {
    if (input.kind === "idea") {
      const supplied = explicitItems as IdeaReviewItem[];
      const items = reuseRequested ? [...supplied, ...reuse.ideaItems.filter(item => !supplied.some(candidate => candidate.ideaId === item.ideaId))] : supplied;
      return reviewIdeaBundleRevision({ importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum, decision: evidence.decision as "approved" | "rejected", items, notes: typeof evidence.notes === "string" ? evidence.notes : undefined });
    }
    if (isSolutionImport(row)) {
      const supplied = explicitItems as Parameters<typeof reviewSolutionCollection>[0]["items"];
      const items = reuseRequested ? [...supplied, ...reuse.solutionItems.filter(item => !supplied.some(candidate => candidate.itemId === item.itemId))] : supplied;
      return reviewSolutionCollection({ importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum, expectedReviewVersion: String(evidence.expectedReviewVersion ?? ""), decision: evidence.decision as "approved" | "rejected", items });
    }
    if (isLearningImport(row) || productBundle(bundle).products.some(product => product.productType === "article")) {
      const articles = productBundle(bundle).products.filter(product => product.productType === "article");
      const supplied = normalizeProductSectionDecisions(articles, Array.isArray(evidence.sectionDecisions) ? evidence.sectionDecisions as ProductV4SectionDecision[] : []);
      const sectionDecisions = reuseRequested ? [...supplied, ...reuse.sectionDecisions.filter(item => !supplied.some(candidate => productSectionReviewKey(candidate.productId, candidate.sectionId) === productSectionReviewKey(item.productId, item.sectionId)))] : supplied;
      return executePedagogicReview({ ...evidence, sectionDecisions, importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum, strictRevision: true } as ExecutePedagogicReviewInput);
    }
    return reviewProductBundle({ importId: row.id, reviewerId: input.actorId, expectedRevision: row.checksum, decision: evidence.decision as "approved" | "rejected", notes: typeof evidence.notes === "string" ? evidence.notes : undefined });
  };
  const result = reuseRequested ? await withRevisionReviewGuard(async tx => {
    if (!reuse.sourceImportId || !reuse.sourceRevision) throw new Error("REVISION_REVIEW_REUSE_STALE");
    for (const id of [...new Set([row.id,reuse.sourceImportId])].sort()) await tx.select({id:imporBundle.id}).from(imporBundle).where(eq(imporBundle.id,id)).limit(1).for("update");
    const source = await rowFor(reuse.sourceImportId,reuse.sourceRevision,input.kind,tx);
    const reviews = await tx.select().from(reviewBundle).where(and(eq(reviewBundle.imporBundleId,source.id),eq(reviewBundle.reviewerId,input.actorId))).for("share");
    const items = await tx.select().from(reviewItemBundle).where(and(eq(reviewItemBundle.imporBundleId,source.id),eq(reviewItemBundle.reviewerId,input.actorId))).for("share");
    const currentToken = digest({actorId:input.actorId,source:identitySnapshot(source),current:row.checksum,reviews:[...reviews].sort((a,b)=>a.id.localeCompare(b.id)),items:[...items].sort((a,b)=>a.id.localeCompare(b.id)),units:[...reuse.units].sort()});
    if (currentToken !== reuse.token) throw new Error("REVISION_REVIEW_REUSE_STALE");
  },recordReview) : await recordReview();
  await db.transaction(async tx => {
    await authorize(input.actorId, tx, true);
    const current = await rowFor(row.id, row.checksum, input.kind, tx, true);
    await audit(tx, input.actorId, current, "revision_review_recorded", { revision: row.checksum, explicitDecision: evidence.decision, reusedUnits: reuseRequested ? reuse.units : [], sourceImportId: reuseRequested ? reuse.sourceImportId : null, reuseToken: reuseRequested ? reuse.token : null,
      ...(browserReview && result && "createdAt" in result ? { readerBrowserReview: browserReview, reviewedAt: result.createdAt } : {}),
    });
  });
  return { kind: input.kind, importId: row.id, revision: row.checksum, result, reusedUnits: reuseRequested ? reuse.units : [], nextActions: ["authoring.plan_release"] };
}

type LoadedReleaseEntry = { row: Row; bundle: Bundle; base: Row; baseBundle: Bundle; scope: Awaited<ReturnType<typeof scopeFor>>; lineage: Lineage; verification: Awaited<ReturnType<typeof getProductV4VerificationReadiness>> | null; pdfVerification: Awaited<ReturnType<typeof getProductV4VerificationReadiness>> | null; reviewFingerprint?: string; canonicalIdeaFingerprint?: string; canonicalIdeaIds?: string[]; retiredReplacements?: string[]; canonicalAuxiliaryFingerprint?: string; v3Predecessor?: V3Predecessor };
type ReadingProduct = Extract<ProductEntity, { productType: "article" | "diktat" }>;
type ReadingAliasPair = Parameters<typeof installChapterReadingMigrationAliases>[1]["pairs"][number];
type V3Predecessor = { row: Row; bundle: ProductBundle; pairs: ReadingAliasPair[]; withdrawals: string[]; fingerprint: string };
type ReleaseBlocker = { code: string; importId?: string; entityId?: string; action: string };
const readingProducts = (bundle: ProductBundle) => bundle.products.filter((product): product is ReadingProduct => product.productType === "article" || product.productType === "diktat");
const releasedBase = (entry: LoadedReleaseEntry) => entry.v3Predecessor?.row ?? (entry.base.status === "published" ? entry.base : null);

async function cutoverBrowserReview(entry: LoadedReleaseEntry, actorId: string, reviews: (typeof reviewBundle.$inferSelect)[], connection: typeof db | Tx) {
  if (!entry.v3Predecessor) return null;
  const review = reviews.find(review => review.status === "approved");
  if (!review?.reviewedAt) return null;
  const [latest] = await connection.select({ id: auditMutasi.id, evidence: auditMutasi.afterSnapshot }).from(auditMutasi).where(and(
    eq(auditMutasi.entityId, entry.row.id), eq(auditMutasi.entityType, "authoring_revision"), eq(auditMutasi.actorId, actorId),
    eq(auditMutasi.action, "revision_review_recorded"),
  )).orderBy(desc(auditMutasi.createdAt), desc(auditMutasi.id)).limit(1);
  if (latest?.evidence?.revision !== entry.row.checksum || latest.evidence.explicitDecision !== "approved"
    || latest.evidence.reviewedAt !== review.reviewedAt.toISOString() || !readerBrowserReview.safeParse(latest.evidence.readerBrowserReview).success) return null;
  return latest;
}

function v3CutoverCandidate(entry: LoadedReleaseEntry) {
  return entry.row.bundleType === "product" && entry.row.version === 5 && isLearningImport(entry.row)
    && entry.row.validationReport.valid === true && !entry.row.validationReport.chapterReadingMigration
    && entry.base.status !== "published" && !entry.scope.examScope;
}

async function inspectV3Predecessor(entry: LoadedReleaseEntry, row: Row, bundle: ProductBundle, releaseEntries: readonly LoadedReleaseEntry[], connection: typeof db | Tx): Promise<V3Predecessor> {
  const fail = (code: string): never => { throw new Error(code); };
  const live = await latestLive(lineageOf(row)?.rootImportId ?? row.id, connection);
  if (live.length !== 1 || live[0].id !== row.id || live[0].checksum !== row.checksum || row.validationReport.valid !== true) fail("REVISION_V3_PREDECESSOR_NOT_LIVE");
  const items = await connection.select().from(itemImporBundle).where(eq(itemImporBundle.imporBundleId, row.id)).orderBy(itemImporBundle.id);
  const receipts = await connection.select().from(publikasiBundle).where(and(eq(publikasiBundle.imporBundleId, row.id), eq(publikasiBundle.status, "published"))).limit(2);
  const expectedReceipt = digest({ bundleChecksum: bundle.checksum, productIds: bundle.products.map(product => `${product.id}:${product.version}`).sort() });
  const expectedItems = inventory(bundle);
  if (receipts.length !== 1 || receipts[0].publicationHash !== expectedReceipt || items.length !== expectedItems.length
    || items.some(item => item.status !== "published" || !expectedItems.some(expected => expected.entityType === item.entityType
      && expected.entityId === item.entityId && expected.entityVersion === item.entityVersion && expected.entityHash === item.entityHash))) fail("REVISION_V3_PREDECESSOR_INVENTORY_CHANGED");

  const target = productBundle(entry.bundle);
  const retained = new Map(target.products.map(product => [revisionEntityKey(product.productType, product.id), product]));
  const retiring = bundle.products.filter(old => {
    const next = retained.get(revisionEntityKey(old.productType, old.id));
    if (!next || next.version < old.version || (next.version === old.version && productEntityHash(next) !== productEntityHash(old))) fail("REVISION_V3_PREDECESSOR_COVERAGE");
    return next!.version > old.version;
  });
  const isRetiring = (type: string, id: string, version: number) => retiring.some(product => product.productType === type && product.id === id && product.version === version);
  const pins = await connection.select().from(ketergantunganProduk).where(and(eq(ketergantunganProduk.upstreamEntityType, "product"), or(
    ...retiring.map(product => and(eq(ketergantunganProduk.upstreamEntityId, product.id), eq(ketergantunganProduk.upstreamVersion, product.version))),
  ))).orderBy(ketergantunganProduk.id);
  if (pins.some(pin => !isRetiring(pin.downstreamEntityType, pin.downstreamEntityId, pin.downstreamVersion)
    || !bundle.dependencies.some(edge => edge.upstreamEntityType === "product" && edge.upstreamEntityId === pin.upstreamEntityId
      && edge.upstreamVersion === pin.upstreamVersion && edge.upstreamHash === pin.upstreamHash && edge.downstreamEntityType === pin.downstreamEntityType
      && edge.downstreamEntityId === pin.downstreamEntityId && edge.downstreamVersion === pin.downstreamVersion && edge.downstreamHash === pin.downstreamHash))
    || releaseEntries.some(({ bundle }) => "products" in bundle && bundle.dependencies.some(edge => edge.upstreamEntityType === "product"
      && retiring.some(product => product.id === edge.upstreamEntityId && product.version === edge.upstreamVersion)))) fail("REVISION_V3_PREDECESSOR_LIVE_DEPENDENCY");
  const coowners = await connection.select({ type: itemImporBundle.entityType, id: itemImporBundle.entityId, version: itemImporBundle.entityVersion })
    .from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId))
    .where(and(eq(imporBundle.status, "published"), ne(imporBundle.id, row.id), inArray(itemImporBundle.entityId, retiring.map(product => product.id))));
  if (coowners.some(owner => isRetiring(owner.type, owner.id, owner.version))) fail("REVISION_V3_PREDECESSOR_SHARED_EDITION");

  const pairs: ReadingAliasPair[] = [];
  for (const before of readingProducts(bundle).sort((a, b) => a.id.localeCompare(b.id))) {
    const after = retained.get(revisionEntityKey(before.productType, before.id))!;
    const table = before.productType === "article" ? artikel : diktatMateri;
    const oldId = productVersionId(before.id, before.version);
    const [current] = await connection.select({
      id: table.id, version: table.version, status: table.status, courseId: table.mataKuliahId, chapterId: table.babId,
      hash: table.generationHash, examScope: table.examScope, slug: before.productType === "article" ? artikel.slug : sql<null>`null`,
    }).from(table).where(eq(table.id, oldId)).limit(1);
    if (!current || current.status !== "published" || current.version !== before.version || current.hash !== before.generationHash
      || current.courseId !== entry.scope.courseId || current.chapterId !== entry.scope.chapterId || current.examScope !== null) fail("REVISION_V3_PREDECESSOR_CANONICAL_CHANGED");
    pairs.push({ kind: before.productType, logicalId: before.id, oldId, oldVersion: before.version, oldHash: before.generationHash,
      ...(current.slug ? { oldSlug: current.slug } : {}), newId: productVersionId(after.id, after.version), newVersion: after.version, newHash: after.generationHash });
  }
  for (const product of readingProducts(target)) {
    const table = product.productType === "article" ? artikel : diktatMateri;
    const occupied = await connection.select({ id: table.id }).from(table).where(eq(table.id, productVersionId(product.id, product.version))).limit(1);
    if (occupied.length) fail(`PRODUCT_BUNDLE_VERSION_CONFLICT:${product.id}`);
  }
  const withdrawals = retiring.map(product => productVersionId(product.id, product.version)).sort();
  return { row, bundle, pairs, withdrawals, fingerprint: digest({ import: identitySnapshot(row), updatedAt: row.updatedAt, receipts, items, pairs, pins }) };
}

async function resolveV3Predecessor(entry: LoadedReleaseEntry, replaceId: string | undefined, releaseEntries: readonly LoadedReleaseEntry[], connection: typeof db | Tx) {
  const target = productBundle(entry.bundle);
  const targetReading = readingProducts(target);
  const eligibleSource = and(eq(imporBundle.bundleType, "product"), eq(imporBundle.version, 3), eq(imporBundle.status, "published"));
  const matchingCourse = inArray(imporBundle.courseId, [entry.scope.courseId, entry.scope.legacyCourseId]);
  const candidates = replaceId
    ? await connection.select().from(imporBundle).where(and(eq(imporBundle.id, replaceId), eligibleSource))
    : (await connection.selectDistinct({ row: imporBundle }).from(imporBundle).innerJoin(itemImporBundle, eq(itemImporBundle.imporBundleId, imporBundle.id))
      .where(and(eligibleSource, matchingCourse, inArray(itemImporBundle.entityId, targetReading.map(product => product.id)),
        inArray(itemImporBundle.entityType, ["article", "diktat"])))).map(candidate => candidate.row);
  if (replaceId && !candidates.length) throw new Error("REVISION_V3_PREDECESSOR_NOT_LIVE");
  const matches = [];
  let incomplete = false;
  for (const row of candidates) {
    if (row.courseId !== entry.scope.courseId && row.courseId !== entry.scope.legacyCourseId) throw new Error("REVISION_V3_PREDECESSOR_SCOPE");
    const bundle = productBundle(await bundleFor(row));
    const scope = await scopeFor(bundle, connection, true);
    if (scope.courseId !== entry.scope.courseId || scope.chapterId !== entry.scope.chapterId || scope.examScope) {
      if (replaceId) throw new Error("REVISION_V3_PREDECESSOR_SCOPE");
      continue;
    }
    if ((lineageOf(row)?.rootImportId ?? row.id) === entry.lineage.rootImportId) throw new Error("REVISION_LIVE_HEAD_CHANGED");
    const oldReading = readingProducts(bundle);
    if (oldReading.length && oldReading.every(before => targetReading.some(after => after.productType === before.productType && after.id === before.id && after.version > before.version))) {
      matches.push({ row, bundle });
    } else incomplete = true;
  }
  if (matches.length > 1) throw new Error("REVISION_V3_PREDECESSOR_AMBIGUOUS");
  if (!matches.length && incomplete) throw new Error("REVISION_V3_PREDECESSOR_COVERAGE");
  const match = matches[0];
  return match && inspectV3Predecessor(entry, match.row, match.bundle, releaseEntries, connection);
}

async function checkChapterUpgrade(entry: LoadedReleaseEntry, releaseEntries: readonly LoadedReleaseEntry[], connection: typeof db | Tx) {
  const upgrade = entry.row.bundleType === "product" && entry.base.version === 4 && entry.row.version === 5;
  if (!upgrade && !entry.row.validationReport.chapterArticleUpgrade) return;
  if (!upgrade || entry.row.validationReport.chapterArticleUpgrade !== true) throw new Error("REVISION_ARTICLE_UPGRADE_PROFILE_REQUIRED");
  const pair = chapterArticleV5UpgradePair(productBundle(entry.baseBundle), productBundle(entry.bundle));
  if (!pair.after || entry.scope.examScope) throw new Error("REVISION_ARTICLE_UPGRADE_PAIR_REQUIRED");
  if (entry.base.status === "draft") return;
  if (entry.base.status !== "published") throw new Error("REVISION_ARTICLE_UPGRADE_BASE_NOT_LIVE");
  const { article, diktat } = pair.before;
  const successorDiktats = new Map(pair.after.standaloneDiktats.map(product => [product.id, product]));
  const supersededStandalone = pair.before.standaloneDiktats.flatMap(before => {
    const after = successorDiktats.get(before.id);
    return after && after.version > before.version ? [{ before, after }] : [];
  });
  const retiring = [article, ...(diktat ? [diktat] : []), ...supersededStandalone.map(({ before }) => before)];
  if (releaseEntries.some(({ bundle }) => "products" in bundle && bundle.dependencies.some(edge =>
    edge.upstreamEntityType === "product" && retiring.some(product => product.id === edge.upstreamEntityId && product.version === edge.upstreamVersion),
  ))) throw new Error("REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY");
  const dependents = await connection.select().from(ketergantunganProduk).where(and(eq(ketergantunganProduk.upstreamEntityType, "product"), or(
    ...retiring.map(product => and(eq(ketergantunganProduk.upstreamEntityId, product.id), eq(ketergantunganProduk.upstreamVersion, product.version))),
  )));
  if (dependents.some(edge => !diktat || edge.upstreamEntityId !== article.id || edge.upstreamHash !== article.generationHash
    || edge.downstreamEntityType !== "diktat" || edge.downstreamEntityId !== diktat.id
    || edge.downstreamVersion !== diktat.version || edge.downstreamHash !== diktat.generationHash)) {
    throw new Error("REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY");
  }
  return { before: pair.before, after: pair.after, supersededStandalone };
}

async function installChapterUpgradeAliases(tx: Tx, entry: LoadedReleaseEntry, upgrade: NonNullable<Awaited<ReturnType<typeof checkChapterUpgrade>>>, actorId: string) {
  const oldArticle = upgrade.before.article;
  const [old] = await tx.select({ slug: artikel.slug }).from(artikel).where(eq(artikel.id, productVersionId(oldArticle.id, oldArticle.version))).limit(1);
  await installChapterReadingMigrationAliases(tx, {
    actorId, rootId: entry.lineage.rootImportId, courseId: entry.scope.courseId, chapterId: entry.scope.chapterId,
    sourceImportId: entry.base.id, sourceChecksum: entry.base.checksum, sourceBundleVersion: 4,
    targetImportId: entry.row.id, targetChecksum: entry.row.checksum,
    pairs: [
      { kind: "article" as const, before: oldArticle, after: upgrade.after.article },
      ...(upgrade.before.diktat && upgrade.after.diktat
        ? [{ kind: "diktat" as const, before: upgrade.before.diktat, after: upgrade.after.diktat }]
        : []),
      ...upgrade.supersededStandalone.map(pair => ({ kind: "diktat" as const, ...pair })),
    ].map(({ kind, before, after }) => ({
      kind, logicalId: before.id, oldId: productVersionId(before.id, before.version), oldVersion: before.version, oldHash: before.generationHash,
      ...(kind === "article" ? { oldSlug: old?.slug } : {}),
      newId: productVersionId(after.id, after.version), newVersion: after.version, newHash: after.generationHash,
    })),
    progressEvidence: computeChapterProgressEvidence(productBundle(entry.baseBundle), productBundle(entry.bundle)),
  });
}
async function auxiliarySnapshot(entry: LoadedReleaseEntry, connection: typeof db | Tx = db, lock = false) {
  const bundles = [ideaBundle(entry.baseBundle),ideaBundle(entry.bundle)];
  const relationIds = [...new Set(bundles.flatMap(bundle=>bundle.entities.relations.map(value=>value.id)))];
  const sectionIds = [...new Set(bundles.flatMap(bundle=>bundle.entities.learningSections.map(value=>value.id)))];
  const relationQuery = connection.select().from(relasiIde).where(inArray(relasiIde.id,relationIds)).orderBy(relasiIde.id);
  const sectionQuery = connection.select().from(bagianPembelajaran).where(inArray(bagianPembelajaran.id,sectionIds)).orderBy(bagianPembelajaran.id);
  const membershipQuery = connection.select().from(bagianPembelajaranIde).where(inArray(bagianPembelajaranIde.bagianPembelajaranId,sectionIds)).orderBy(bagianPembelajaranIde.id);
  const relations = relationIds.length ? await (lock ? relationQuery.for("share") : relationQuery) : [];
  const sections = sectionIds.length ? await (lock ? sectionQuery.for("share") : sectionQuery) : [];
  const memberships = sectionIds.length ? await (lock ? membershipQuery.for("share") : membershipQuery) : [];
  return {relations,sections,memberships};
}
async function attestRetiredAuxiliary(entry: LoadedReleaseEntry, blockers: ReleaseBlocker[]) {
  const snapshot = await auxiliarySnapshot(entry);
  entry.canonicalAuxiliaryFingerprint = digest(snapshot);
  const before = ideaBundle(entry.baseBundle), incoming = ideaBundle(entry.bundle);
  const added = [
    ...incoming.entities.relations.filter(value=>!before.entities.relations.some(old=>old.id===value.id)).map(value=>({type:"relation",id:value.id,version:value.version})),
    ...incoming.entities.learningSections.filter(value=>!before.entities.learningSections.some(old=>old.id===value.id)).map(value=>({type:"learning_section",id:value.id,version:1})),
  ];
  for (const value of added) {
    const canonical = value.type === "relation" ? snapshot.relations.find(row=>row.id===value.id) : snapshot.sections.find(row=>row.id===value.id);
    if (!canonical) continue;
    let attested = false;
    if (entry.lineage.restoredFrom && canonical.status === "withdrawn" && (value.type !== "relation" || value.version > canonical.version)) {
      const owners = await db.select({ row:imporBundle }).from(itemImporBundle).innerJoin(imporBundle,eq(imporBundle.id,itemImporBundle.imporBundleId)).where(and(eq(itemImporBundle.entityType,value.type),eq(itemImporBundle.entityId,value.id),eq(itemImporBundle.entityVersion,canonical.version),eq(imporBundle.bundleType,"idea"),or(eq(imporBundle.id,entry.lineage.rootImportId),sql`${imporBundle.validationReport}->'revisionLineage'->>'rootImportId' = ${entry.lineage.rootImportId}`))).limit(100);
      for (const owner of owners) {
        const historical = ideaBundle(await bundleFor(owner.row));
        if (value.type === "relation") {
          const row = snapshot.relations.find(row=>row.id===value.id)!;
          const proof = historical.entities.relations.find(item=>item.id===row.id && item.version===row.version);
          if (proof && digest({sourceIdeaId:proof.sourceIdeaId,targetIdeaId:proof.targetIdeaId,relationType:proof.relationType,explanation:proof.explanation??null})===digest({sourceIdeaId:row.sourceIdeaId,targetIdeaId:row.targetIdeaId,relationType:row.relationType,explanation:row.explanation})) attested=true;
        } else {
          const row = snapshot.sections.find(row=>row.id===value.id)!;
          const proof = historical.entities.learningSections.find(item=>item.id===row.id);
          const membership = snapshot.memberships.filter(item=>item.bagianPembelajaranId===row.id).map(item=>[item.ideId,item.role]).sort();
          if (proof && row.mataKuliahId===entry.scope.courseId && row.babId===entry.scope.chapterId && digest({stableKey:proof.stableKey,parent:proof.parentSectionId??null,title:proof.title,slug:proof.slug,objective:proof.learningObjective,sources:proof.sourceChunkIds,membership:[...proof.primaryIdeaIds.map(id=>[id,"primary"]),...proof.supportingIdeaIds.map(id=>[id,"supporting"])].sort()})===digest({stableKey:row.stableKey,parent:row.parentSectionId,title:row.title,slug:row.slug,objective:row.learningObjective,sources:row.sourceChunkIds,membership})) attested=true;
        }
        if (attested) break;
      }
    }
    if (attested) entry.retiredReplacements!.push(revisionEntityKey(value.type,value.id));
    else blockers.push({code:"REVISION_RESTORE_CANONICAL_CONFLICT",importId:entry.row.id,entityId:value.id,action:"Restore only retired canonical identities attested by this lineage's immutable history."});
  }
}

async function liveIdeaDependents(ideaIds: string[], connection: typeof db | Tx = db) {
  if (!ideaIds.length) return [] as Array<{ importId: string; entityId: string; reason: string }>;
  const edges = await connection.select().from(ketergantunganProduk).where(and(eq(ketergantunganProduk.upstreamEntityType, "idea"), inArray(ketergantunganProduk.upstreamEntityId, ideaIds)));
  const articles = await connection.select({ id: artikelIde.artikelId }).from(artikelIde).where(inArray(artikelIde.ideId, ideaIds));
  const diktats = await connection.select({ id: diktatIde.diktatMateriId }).from(diktatIde).where(inArray(diktatIde.ideId, ideaIds));
  const cards = await connection.select({ id: flashcardIde.flashcardId }).from(flashcardIde).where(inArray(flashcardIde.ideId, ideaIds));
  const collections = await connection.select({ id: solutionCollections.id }).from(solutionCollections).where(and(eq(solutionCollections.status, "published"), sql`exists (select 1 from jsonb_array_elements(${solutionCollections.trace}->'ideaLinks') link where link->>'id' in (${sql.join(ideaIds.map(id => sql`${id}`), sql`, `)}))`));
  const versioned = sql<string>`case when ${itemImporBundle.entityVersion} = 1 then ${itemImporBundle.entityId} else ${itemImporBundle.entityId} || ':v' || ${itemImporBundle.entityVersion}::text end`;
  const conditions = edges.map(edge=>and(eq(itemImporBundle.entityType,edge.downstreamEntityType),eq(itemImporBundle.entityId,edge.downstreamEntityId),eq(itemImporBundle.entityVersion,edge.downstreamVersion)));
  for (const [type, linked] of [["article",articles],["diktat",diktats],["flashcard",cards],["solution_collection",collections]] as const) if (linked.length) conditions.push(and(eq(itemImporBundle.entityType,type),inArray(versioned,linked.map(value=>value.id))));
  if (!conditions.length) return [];
  const owners = await connection.select({ importId: imporBundle.id, entityId: itemImporBundle.entityId }).from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId)).where(and(eq(imporBundle.bundleType, "product"), eq(imporBundle.status, "published"), or(...conditions)));
  return owners.map(owner => ({ ...owner, reason: "IDEA_REVISION_CHANGED" })).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
async function prepareRelease(input: RevisionReleaseInput) {
  await authorize(input.actorId);
  if (!input.entries.length || input.entries.length > MAX_RELEASE_ENTRIES || new Set(input.entries.map(entry => entry.importId)).size !== input.entries.length) throw new Error("REVISION_RELEASE_ENTRY_LIMIT");
  const entries: LoadedReleaseEntry[] = [];
  for (const entry of [...input.entries].sort((a, b) => a.importId.localeCompare(b.importId))) {
    const row = await rowFor(entry.importId, entry.expectedRevision);
    const lineage = lineageOf(row);
    if (!lineage || !["draft", "validated", "approved", "rejected"].includes(row.status)) throw new Error("REVISION_DRAFT_REQUIRED");
    const bundle = await bundleFor(row), scope = await scopeFor(bundle);
    const base = await rowFor(lineage.baseImportId, lineage.baseRevision, kindOf(row));
    const baseBundle = await bundleFor(base);
    let verification: LoadedReleaseEntry["verification"] = null;
    let pdfVerification: LoadedReleaseEntry["pdfVerification"] = null;
    if (isLearningImport(row)) {
      const ref = row.validationReport.productV4Verification as { runId?: string } | undefined;
      if (ref?.runId) verification = await getProductV4VerificationReadiness(row.id, ref.runId).catch(() => null);
      const pdfRef = row.validationReport.productV4PdfGeneration as { runId?: string } | undefined;
      if (pdfRef?.runId && "products" in bundle && bundle.products.some(product => product.productType === "diktat")) pdfVerification = await getProductV4VerificationReadiness(row.id, pdfRef.runId, "pdf").catch(() => null);
    }
    entries.push({ row, bundle, base, baseBundle, scope, lineage, verification, pdfVerification });
  }
  if (new Set(entries.map(entry => entry.scope.courseId)).size !== 1) throw new Error("REVISION_RELEASE_COURSE_MISMATCH");
  if (new Set(entries.map(entry => entry.lineage.rootImportId)).size !== entries.length) throw new Error("REVISION_RELEASE_DUPLICATE_LINEAGE");
  const blockers: ReleaseBlocker[] = [], deferredChecks: ReleaseBlocker[] = [];
  const cutoverCandidates = entries.filter(v3CutoverCandidate);
  if (input.replacesImportId && cutoverCandidates.length !== 1) {
    blockers.push({ code: "REVISION_V3_PREDECESSOR_TARGET_REQUIRED", action: "Select exactly one eligible chapter V5 Product candidate when specifying replacesImportId." });
  } else for (const entry of cutoverCandidates) {
    if ((await latestLive(entry.lineage.rootImportId)).length) continue;
    try {
      entry.v3Predecessor = await resolveV3Predecessor(entry, input.replacesImportId, entries, db);
      if (entry.v3Predecessor && await hasChapterReadingAliasCollision(db, entry.scope.courseId, entry.v3Predecessor.pairs)) {
        blockers.push({ code: "CHAPTER_ALIAS_ROUTE_COLLISION", importId: entry.row.id, action: "Resolve the existing reader alias collision before requesting a fresh release plan." });
      }
    } catch (error) {
      if (!(error instanceof Error) || !/^(REVISION_V3_PREDECESSOR_|PRODUCT_BUNDLE_VERSION_CONFLICT:)/.test(error.message)) throw error;
      const [code, entityId] = error.message.split(":", 2);
      const action = code === "REVISION_V3_PREDECESSOR_AMBIGUOUS"
        ? "Pass replacesImportId for the exact published V3 predecessor, then inspect the replacement plan."
        : code === "PRODUCT_BUNDLE_VERSION_CONFLICT"
          ? "Build the candidate with unoccupied reading edition versions and verify the new draft."
          : "Confirm the exact live V3 predecessor, course, chapter, full product coverage and current dependency pins.";
      blockers.push({ code, importId: entry.row.id, ...(entityId ? { entityId } : {}), action });
    }
  }
  const replacementIds = entries.flatMap(entry => releasedBase(entry)?.id ?? []);
  if (new Set(replacementIds).size !== replacementIds.length) blockers.push({ code: "REVISION_RELEASE_DUPLICATE_PREDECESSOR", action: "Select one successor per published import." });
  const superseded = new Set(replacementIds);
  const missingOwnerImports = new Set<string>();
  const selectedKeys = new Map<string, string>();
  const changes: Array<{ importId: string; kind: RevisionKind; changed: ReturnType<typeof inventory>; removed: ReturnType<typeof inventory>; unchanged: string[]; reviewReuse: Awaited<ReturnType<typeof reusableEvidence>> }> = [];
  const reviewsForHash: unknown[] = [];
  const canonicalForHash: unknown[] = [];
  for (const entry of entries) {
    if (entry.row.validationReport.chapterReadingMigration) blockers.push({ code:"CHAPTER_MIGRATION_RELEASE_NOT_ENABLED", importId:entry.row.id, action:"This staged migration is quarantined pending route, learner progress, and exact verification proof." });
    const { row, base, bundle, baseBundle, lineage } = entry;
    if (row.bundleType === "product" && await wasV3LineageSuperseded(db, lineage.rootImportId)) {
      blockers.push({ code: V3_LINEAGE_SUPERSEDED, importId: row.id, action: "Create a revision from the current V5 publication. This draft belongs to the retired V3 lineage." });
      continue;
    }
    const live = await latestLive(lineage.rootImportId);
    if (base.status === "published" ? live.length !== 1 || live[0].id !== base.id || live[0].checksum !== base.checksum : live.length > 0) blockers.push({ code: "REVISION_LIVE_HEAD_CHANGED", importId: row.id, action: "Refresh the live revision and create or restore a draft against that exact head." });
    try { await checkChapterUpgrade(entry, entries, db); } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("REVISION_ARTICLE_UPGRADE_")) throw error;
      const action = error.message === "REVISION_ARTICLE_UPGRADE_BASE_NOT_LIVE"
        ? "Create the upgrade from the current published V4 head or an eligible V4 draft."
        : error.message === "REVISION_ARTICLE_UPGRADE_LIVE_DEPENDENCY"
          ? "Resolve published and incoming dependency pins to the retiring Article or Diktat before upgrading."
          : "Retain the chapter Article and paired Diktat identities when upgrading.";
      blockers.push({ code: error.message, importId: row.id, action });
    }
    const before = new Map(inventory(entry.v3Predecessor?.bundle ?? baseBundle).map(item => [revisionEntityKey(item.entityType, item.entityId), item]));
    const current = inventory(bundle);
    const presentationOnly = "entities" in baseBundle && "entities" in bundle ? ideaPresentationOnlyKeys(baseBundle, bundle) : new Set<string>();
    const changed = current.filter(item => before.get(revisionEntityKey(item.entityType, item.entityId))?.entityHash !== item.entityHash);
    const currentKeys = new Set(current.map(item => revisionEntityKey(item.entityType, item.entityId)));
    const removed = [...before].filter(([key]) => !currentKeys.has(key)).map(([, item]) => item);
    if (!changed.length && !removed.length) blockers.push({ code: "REVISION_NO_CONTENT_CHANGE", importId: row.id, action: "Patch the intended entity before releasing; an unchanged fork does not replace live content." });
    for (const item of current) {
      const key = revisionEntityKey(item.entityType, item.entityId);
      if (selectedKeys.has(key) && selectedKeys.get(key) !== item.entityHash) blockers.push({ code: "REVISION_RELEASE_CONFLICTING_ENTITY", importId: row.id, entityId: item.entityId, action: "Provide the same exact entity revision in each shared owner, or remove the conflicting release entry." });
      selectedKeys.set(key, item.entityHash);
    }
    for (const item of changed) {
      const key = revisionEntityKey(item.entityType, item.entityId);
      const old = before.get(key);
      if (old && !presentationOnly.has(key) && ["idea", "relation", "article", "diktat", "flashcard", "flashcard_set", "solution_collection"].includes(item.entityType) && item.entityVersion <= old.entityVersion) blockers.push({ code: "REVISION_ENTITY_VERSION_REQUIRED", importId: row.id, entityId: item.entityId, action: "Rebuild this changed entity with a version newer than the live entity." });
      if (row.bundleType === "idea" && old) {
        const owners = await db.select({ id: imporBundle.id }).from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId)).where(and(eq(imporBundle.status, "published"), eq(itemImporBundle.entityType, item.entityType), eq(itemImporBundle.entityId, item.entityId)));
        for (const owner of owners) if (!superseded.has(owner.id)) {
          missingOwnerImports.add(owner.id);
          blockers.push({ code: "REVISION_SHARED_IDEA_OWNER", importId: row.id, entityId: item.entityId, action: `Include an exact successor for published owner ${owner.id}, or keep the shared entity unchanged.` });
        }
      }
    }
    if (row.bundleType === "idea") for (const item of removed) {
      const owners = await db.select({ id: imporBundle.id }).from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId)).where(and(eq(imporBundle.status, "published"), eq(itemImporBundle.entityType, item.entityType), eq(itemImporBundle.entityId, item.entityId)));
      for (const owner of owners) if (!superseded.has(owner.id)) {
        missingOwnerImports.add(owner.id);
        blockers.push({ code: "REVISION_SHARED_IDEA_OWNER", importId: row.id, entityId: item.entityId, action: `Include an exact successor for published owner ${owner.id}, or retain this shared entity.` });
      }
    }
    const reviews = await db.select().from(reviewBundle).where(and(eq(reviewBundle.imporBundleId, row.id), eq(reviewBundle.reviewerId, input.actorId)));
    const itemReviews = await db.select().from(reviewItemBundle).where(and(eq(reviewItemBundle.imporBundleId, row.id), eq(reviewItemBundle.reviewerId, input.actorId)));
    const browserReview = await cutoverBrowserReview(entry, input.actorId, reviews, db);
    if (entry.v3Predecessor && !browserReview) blockers.push({ code: "REVISION_V3_PREDECESSOR_BROWSER_REVIEW_REQUIRED", importId: row.id,
      action: "Verify the exact Article revision in desktop and mobile browsers, then record both observations with authoring.review_revision." });
    if (entry.v3Predecessor && readingProducts(productBundle(bundle)).some(product => product.productType === "diktat")
      && (!entry.pdfVerification?.evaluation.ready || entry.pdfVerification.plan.binding.browserProvider !== "fly")) {
      blockers.push({ code: "REVISION_V3_PREDECESSOR_FLY_PDF_REQUIRED", importId: row.id, action: "Complete trusted Fly PDF verification for this exact Diktat revision." });
    }
    entry.reviewFingerprint = digest({ reviews: [...reviews].sort((a,b)=>a.id.localeCompare(b.id)), itemReviews: [...itemReviews].sort((a,b)=>a.id.localeCompare(b.id)),
      ...(entry.v3Predecessor ? { browserReview } : {}) });
    reviewsForHash.push({ importId: row.id, fingerprint: entry.reviewFingerprint });
    if (row.bundleType === "idea") {
      const own = reviews.find(review => review.status === "approved");
      const targets = ideaReviewTargets(ideaBundle(bundle));
      if (!own || !targets.every(target => itemReviews.some(item => item.targetId === target.ideaId && item.targetType === "idea" && item.status === "approved"))) blockers.push({ code: "REVISION_EXPLICIT_REVIEW_REQUIRED", importId: row.id, action: "Review the exact current Idea revision, explicitly approving all changed or reusable item decisions." });
      const approvals = await db.select({ after: auditMutasi.afterSnapshot }).from(auditMutasi).where(and(eq(auditMutasi.entityId, row.id), eq(auditMutasi.actorId, input.actorId), eq(auditMutasi.action, "revision_reviewed")));
      if (!approvals.some(approval => approval.after?.revision === row.checksum && approval.after?.decision === "approved")) blockers.push({ code: "REVISION_BOUND_APPROVAL_REQUIRED", importId: row.id, action: "Record the publishing actor's exact-revision approval." });
      const ideas = ideaBundle(baseBundle).entities.ideas;
      entry.canonicalIdeaIds = [...new Set([...ideas, ...ideaBundle(bundle).entities.ideas].map(value => value.id))];
      const canonical = entry.canonicalIdeaIds.length ? await db.select().from(ide).where(inArray(ide.id, entry.canonicalIdeaIds)) : [];
      entry.canonicalIdeaFingerprint = digest([...canonical].sort((a,b)=>a.id.localeCompare(b.id)));
      canonicalForHash.push(entry.canonicalIdeaFingerprint);
      if (base.status === "published") for (const old of ideas) {
        const current = canonical.find(idea => idea.id === old.id);
        if (!current || current.version !== old.version || current.generationHash !== old.generationHash || current.status !== "published"
          || digest(current.translations ?? null) !== digest(old.translations ?? null)
          || digest(current.difficultyMetadata) !== digest(old.difficultyMetadata ?? {})) blockers.push({ code: "REVISION_CANONICAL_HEAD_CHANGED", importId: row.id, entityId: old.id, action: "Read the current canonical Idea and rebase explicitly before release." });
      }
      entry.retiredReplacements = [];
      for (const incoming of ideaBundle(bundle).entities.ideas.filter(value => !ideas.some(old=>old.id === value.id))) {
        const current = canonical.find(value=>value.id === incoming.id);
        if (!current) continue;
        let attested = false;
        if (lineage.restoredFrom && current.status === "withdrawn" && current.mataKuliahId === entry.scope.courseId && incoming.version > current.version) {
          const historicalOwners = await db.select({ row: imporBundle }).from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId)).where(and(eq(itemImporBundle.entityType,"idea"),eq(itemImporBundle.entityId,current.id),eq(itemImporBundle.entityVersion,current.version),eq(imporBundle.bundleType,"idea"),or(eq(imporBundle.id,lineage.rootImportId),sql`${imporBundle.validationReport}->'revisionLineage'->>'rootImportId' = ${lineage.rootImportId}`))).limit(100);
          for (const owner of historicalOwners) {
            const historical = ideaBundle(await bundleFor(owner.row)).entities.ideas.find(value=>value.id === current.id && value.version === current.version);
            if (historical?.generationHash === current.generationHash && historical.semanticHash === current.semanticHash) { attested = true; break; }
          }
        }
        if (attested) entry.retiredReplacements.push(revisionEntityKey("idea",incoming.id));
        else blockers.push({ code:"REVISION_RESTORE_CANONICAL_CONFLICT",importId:row.id,entityId:incoming.id,action:"Restore only a retired canonical identity attested by this lineage's immutable history, with a fresh higher version." });
      }
      await attestRetiredAuxiliary(entry,blockers);
      canonicalForHash.push(entry.canonicalAuxiliaryFingerprint);
    } else {
      const readiness = await currentPublisherProductReadiness(row.id, input.actorId, { v4Verification: entry.verification, v4PdfVerification: entry.pdfVerification });
      for (const code of new Set(readiness.blockingIssueCodes)) {
        const incomingIdeas = entries.filter(candidate => candidate.row.bundleType === "idea").map(candidate => ideaBundle(candidate.bundle));
        if (incomingIdeas.length && ["PRODUCT_BUNDLE_DEPENDENCY_NEEDS_REVIEW", "PRODUCT_TRACEABILITY_INVALID", "PRODUCT_V5_LIVE_DEPENDENCY_MISMATCH"].includes(code)) {
          try {
            await assertProspectiveReleaseDependencies({ productBundle: productBundle(bundle), ideaDrafts: incomingIdeas, scope: entry.scope });
            deferredChecks.push({ code, importId: row.id, action: "The exact release candidate graph is validated; recheck it under release locks before promotion." });
          } catch {
            blockers.push({ code, importId: row.id, action: "Update every Idea, source, excerpt and dependency reference to match the exact incoming release graph, then request a fresh plan." });
          }
        } else blockers.push({ code, importId: row.id, action: "Resolve the current profile-specific readiness blocker, then request a fresh release plan." });
      }
    }
    const reuse = await reusableEvidence(row, bundle, input.actorId);
    changes.push({ importId: row.id, kind: kindOf(row), changed, removed, unchanged: current.filter(item => before.get(revisionEntityKey(item.entityType, item.entityId))?.entityHash === item.entityHash).map(item => item.entityId), reviewReuse: reuse });
  }
  const dependentProducts = await liveIdeaDependents(ideaDependencyChanges(entries));
  for (const owner of dependentProducts) if (!superseded.has(owner.importId)) {
    missingOwnerImports.add(owner.importId);
    blockers.push({ code: "REVISION_LIVE_DEPENDENT_REQUIRES_UPDATE", importId: owner.importId, entityId: owner.entityId, action: "Create a Product revision, explicitly update its Idea references, review it, and include it in this release." });
  }
  const capacity = { maxEntries: MAX_RELEASE_ENTRIES, selectedEntryCount: entries.length, requiredEntryCount: entries.length + missingOwnerImports.size,
    missingOwnerCount: missingOwnerImports.size, fits: entries.length + missingOwnerImports.size <= MAX_RELEASE_ENTRIES };
  if (!capacity.fits) blockers.push({ code: "REVISION_RELEASE_CAPACITY_EXCEEDED", importId: entries[0].row.id,
    action: `This change needs at least ${capacity.requiredEntryCount} exact import successors; the atomic release limit is ${MAX_RELEASE_ENTRIES}. Keep the drafts and live versions unchanged, stop automatic retries, and request support for a larger bounded release job. Do not split this Idea update into partial releases.` });
  const manifest = { schemaVersion: "authoring-release.v1", scopes: entries.map(entry => entry.scope), entries: entries.map(entry => ({
    importId: entry.row.id, revision: entry.row.checksum, kind: kindOf(entry.row), schemaVersion: entry.bundle.manifest.schemaVersion, rootImportId: entry.lineage.rootImportId,
    replaces: entry.v3Predecessor ? {
      importId: entry.v3Predecessor.row.id, revision: entry.v3Predecessor.row.checksum, sha256: entry.v3Predecessor.row.checksum,
      schemaVersion: "product-bundle.v3",
      withdrawals: entry.v3Predecessor.withdrawals,
      aliases: entry.v3Predecessor.pairs.map(pair => ({ from: pair.oldId, to: pair.newId, kind: pair.kind, ...(pair.oldSlug ? { oldSlug: pair.oldSlug } : {}) })),
    } : entry.base.status === "published" ? { importId: entry.base.id, revision: entry.base.checksum } : null,
  })), changes, dependentProducts, capacity, blockers, deferredChecks };
  const planHash = digest({ manifest, snapshots: entries.map(entry => ({ incoming: identitySnapshot(entry.row), base: identitySnapshot(entry.base),
    ...(entry.v3Predecessor ? { v3Predecessor: entry.v3Predecessor.fingerprint } : {}),
  })), reviewsForHash, canonicalForHash, ...(input.replacesImportId ? { replacesImportId: input.replacesImportId } : {}) });
  return { entries, manifest, planHash };
}

export async function planRevisionRelease(input: RevisionReleaseInput) {
  const prepared = await prepareRelease(input);
  return { ...prepared.manifest, planHash: prepared.planHash, publicationReady: prepared.manifest.blockers.length === 0, atomic: true, nextActions: !prepared.manifest.capacity.fits ? [] : prepared.manifest.blockers.length ? ["authoring.get_edit_context", "authoring.review_revision", "authoring.plan_release"] : ["authoring.publish_release"] };
}

async function carryFlashcardSchedules(tx: Tx, entries: readonly LoadedReleaseEntry[]) {
  type Card = Extract<ProductEntity, { productType: "flashcard" }>;
  const transitions = new Map<string, { old: Card; successors: Map<string, Card> }>();
  for (const entry of entries) {
    const { bundle } = entry;
    const baseBundle = entry.v3Predecessor?.bundle ?? entry.baseBundle;
    if (!releasedBase(entry) || !("products" in baseBundle) || !("products" in bundle)) continue;
    const oldCards = new Map(baseBundle.products.flatMap(product => product.productType === "flashcard" ? [[product.id, product] as const] : []));
    for (const card of bundle.products) {
      if (card.productType !== "flashcard") continue;
      const old = oldCards.get(card.id);
      if (!old || old.version === card.version) continue;
      const oldId = productVersionId(old.id, old.version);
      const transition = transitions.get(oldId) ?? { old, successors: new Map<string, Card>() };
      transition.successors.set(productVersionId(card.id, card.version), card);
      transitions.set(oldId, transition);
    }
  }

  const successorProgress = alias(kemajuanFlashcardMurid, "successor_progress");
  for (const [oldId, { old, successors }] of [...transitions].sort((a, b) => b[1].old.version - a[1].old.version)) {
    if (successors.size !== 1) continue;
    const [[newId, card]] = successors;
    if (old.front !== card.front || old.back !== card.back || old.explanation !== card.explanation) continue;
    const [previous] = await tx.select({
      front: flashcard.front, back: flashcard.back, explanation: flashcard.explanation, status: flashcard.status,
      courseId: setFlashcard.mataKuliahId, chapterId: setFlashcard.babId,
    }).from(flashcard).innerJoin(setFlashcard, eq(flashcard.setFlashcardId, setFlashcard.id))
      .where(eq(flashcard.id, oldId)).limit(1);
    if (!previous) throw new Error("REVISION_FLASHCARD_HEAD_CHANGED");
    // Withdrawal checks every published owner. Keep serving the old schedule
    // if any owner, including an incoming release entry, still uses this version.
    if (previous.status !== "retired") continue;
    if (previous.front !== card.front || previous.back !== card.back || previous.explanation !== (card.explanation ?? null)) continue;
    // Withdrawal already locked the retired card. Lock the successor against
    // study writes, and keep any existing successor schedule and both histories.
    const [next] = await tx.select({ courseId: setFlashcard.mataKuliahId, chapterId: setFlashcard.babId, setStatus: setFlashcard.status })
      .from(flashcard).innerJoin(setFlashcard, eq(flashcard.setFlashcardId, setFlashcard.id))
      .where(and(eq(flashcard.id, newId), eq(flashcard.status, "published"))).limit(1).for("update", { of: flashcard });
    if (!next) throw new Error("REVISION_FLASHCARD_HEAD_CHANGED");
    if (next.setStatus !== "published" || next.courseId !== previous.courseId || next.chapterId !== previous.chapterId) continue;
    await tx.update(kemajuanFlashcardMurid).set({ flashcardId: newId }).where(and(
      eq(kemajuanFlashcardMurid.flashcardId, oldId),
      notExists(tx.select({ id: successorProgress.id }).from(successorProgress).where(and(
        eq(successorProgress.flashcardId, newId),
        eq(successorProgress.penggunaId, kemajuanFlashcardMurid.penggunaId),
      ))),
    ));
  }
}

export async function publishRevisionRelease(input: RevisionReleaseInput & { expectedPlanHash: string }) {
  await authorize(input.actorId);
  if (!/^[a-f0-9]{64}$/.test(input.expectedPlanHash)) throw new Error("REVISION_RELEASE_PLAN_REQUIRED");
  const [committed] = await db.select().from(auditMutasi).where(and(eq(auditMutasi.entityType, "authoring_release"), eq(auditMutasi.entityId, input.expectedPlanHash), eq(auditMutasi.actorId, input.actorId), eq(auditMutasi.action, "release_published"))).limit(1);
  const requested = [...input.entries].sort((a, b) => a.importId.localeCompare(b.importId));
  if (committed) {
    if (digest(committed.afterSnapshot?.entries) !== digest(requested) || committed.afterSnapshot?.replacesImportId !== input.replacesImportId) throw new Error("REVISION_RELEASE_PLAN_MISMATCH");
    return { releaseId: input.expectedPlanHash, published: false, entries: requested, nextActions: ["authoring.list_revisions"] };
  }
  const prepared = await prepareRelease(input);
  const cutoverConflict = prepared.manifest.blockers.find(blocker => blocker.code === V3_LINEAGE_SUPERSEDED || blocker.code === "CHAPTER_ALIAS_ROUTE_COLLISION");
  if (cutoverConflict) throw new Error(cutoverConflict.code);
  if (prepared.planHash !== input.expectedPlanHash) throw new Error("REVISION_RELEASE_PLAN_STALE");
  if (prepared.manifest.blockers.length) throw new Error(`REVISION_RELEASE_BLOCKED:${prepared.manifest.blockers.map(blocker => blocker.code).join(",")}`);
  const dispatchCourses = new Set<string>();
  const afterCommit: Array<() => Promise<void>> = [];
  const verifications = new Map(prepared.entries.filter(entry => entry.verification).map(entry => [entry.row.id, entry.verification]));
  const pdfVerifications = new Map(prepared.entries.map(entry => [entry.row.id, entry.pdfVerification]));
  const replacements = new Set(prepared.entries.filter(entry => entry.row.bundleType === "idea" && entry.base.status === "published").flatMap(entry => {
    const before = new Map(inventory(entry.baseBundle).map(item => [revisionEntityKey(item.entityType, item.entityId), item.entityHash]));
    return [...inventory(entry.bundle).filter(item => before.has(revisionEntityKey(item.entityType, item.entityId)) && before.get(revisionEntityKey(item.entityType, item.entityId)) !== item.entityHash).map(item => revisionEntityKey(item.entityType, item.entityId)), ...(entry.retiredReplacements??[])];
  }));
  const previouslyPublishedProducts = new Set(prepared.entries
    .filter(entry => entry.row.bundleType === "product" && releasedBase(entry))
    .flatMap(entry => inventory(entry.v3Predecessor?.bundle ?? entry.baseBundle).map(item => revisionEntityKey(item.entityType, item.entityId))));
  const unchangedProducts = new Set(prepared.entries.filter(entry => entry.row.bundleType === "product" && releasedBase(entry)).flatMap(entry => {
    const before = new Map(inventory(entry.v3Predecessor?.bundle ?? entry.baseBundle).map(item => [revisionEntityKey(item.entityType, item.entityId), item.entityHash]));
    return inventory(entry.bundle).filter(item => before.get(revisionEntityKey(item.entityType, item.entityId)) === item.entityHash).map(item => JSON.stringify([item.entityType, item.entityId, item.entityVersion]));
  }));
  const results = await db.transaction(async tx => {
    await authorize(input.actorId, tx, true);
    const importIds = [...new Set(prepared.entries.flatMap(entry => {
      const predecessor = entry.v3Predecessor?.row;
      return [entry.row.id, entry.base.id, ...(entry.row.bundleType === "product" ? [entry.lineage.rootImportId] : []),
        ...(predecessor ? [predecessor.id, lineageOf(predecessor)?.rootImportId ?? predecessor.id] : [])];
    }))].sort();
    for (const importId of importIds) await tx.select({ id: imporBundle.id }).from(imporBundle).where(eq(imporBundle.id, importId)).limit(1).for("update");
    const locks: CanonicalLock[] = [];
    for (const entry of prepared.entries) for (const bundle of [entry.bundle, entry.baseBundle, ...(entry.v3Predecessor ? [entry.v3Predecessor.bundle] : [])]) {
      if ("products" in bundle) locks.push(...await productPublicationLockIdentities(tx, bundle.products, bundle.dependencies));
      else {
        for (const item of inventory(bundle)) locks.push({ domain: "idea", entityType: item.entityType, entityId: item.entityId });
        for (const section of bundle.entities.learningSections) locks.push({domain:"idea",entityType:"learning_section_layout",entityId:section.chapterId});
      }
    }
    await lockCanonicalIdentities(tx, locks);
    const chapterUpgrades = new Map<string, NonNullable<Awaited<ReturnType<typeof checkChapterUpgrade>>>>();
    const superseded = new Set(prepared.entries.flatMap(entry => releasedBase(entry)?.id ?? []));
    for (const owner of await liveIdeaDependents(ideaDependencyChanges(prepared.entries), tx)) if (!superseded.has(owner.importId)) throw new Error("REVISION_LIVE_DEPENDENT_REQUIRES_UPDATE");
    for (const change of prepared.manifest.changes.filter(change=>change.kind === "idea")) for (const item of [...change.changed, ...change.removed]) {
      const owners = await tx.select({ id: imporBundle.id }).from(itemImporBundle).innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId)).where(and(eq(imporBundle.status, "published"), eq(itemImporBundle.entityType, item.entityType), eq(itemImporBundle.entityId, item.entityId)));
      if (owners.some(owner => !superseded.has(owner.id))) throw new Error("REVISION_SHARED_IDEA_OWNER");
    }
    for (const entry of [...prepared.entries].sort((a, b) => a.row.id.localeCompare(b.row.id))) {
      const row = await rowFor(entry.row.id, entry.row.checksum, kindOf(entry.row), tx, true);
      const base = await rowFor(entry.base.id, entry.base.checksum, kindOf(entry.base), tx, true);
      if (row.bundleType === "product" && await wasV3LineageSuperseded(tx, entry.lineage.rootImportId)) throw new Error(V3_LINEAGE_SUPERSEDED);
      if (identitySnapshot(row) !== identitySnapshot(entry.row) || identitySnapshot(base) !== identitySnapshot(entry.base)) throw new Error("REVISION_RELEASE_PLAN_STALE");
      const live = await latestLive(entry.lineage.rootImportId, tx);
      if (base.status === "published" ? live.length !== 1 || live[0].id !== base.id : live.length > 0) throw new Error("REVISION_LIVE_HEAD_CHANGED");
      if (v3CutoverCandidate(entry)) {
        // Re-resolve even an absent auto-match. Publication must use the same
        // predecessor decision under the canonical edition and import locks.
        const predecessor = await resolveV3Predecessor(entry, input.replacesImportId, prepared.entries, tx);
        if (predecessor?.fingerprint !== entry.v3Predecessor?.fingerprint) throw new Error("REVISION_RELEASE_PLAN_STALE");
      }
      const upgrade = await checkChapterUpgrade({ ...entry, row, base }, prepared.entries, tx);
      if (upgrade) chapterUpgrades.set(row.id, upgrade);
      const currentReviews = await tx.select().from(reviewBundle).where(and(eq(reviewBundle.imporBundleId, row.id), eq(reviewBundle.reviewerId, input.actorId))).for("share");
      const currentItemReviews = await tx.select().from(reviewItemBundle).where(and(eq(reviewItemBundle.imporBundleId, row.id), eq(reviewItemBundle.reviewerId, input.actorId))).for("share");
      const browserReview = await cutoverBrowserReview(entry, input.actorId, currentReviews, tx);
      if (digest({ reviews: [...currentReviews].sort((a,b)=>a.id.localeCompare(b.id)), itemReviews: [...currentItemReviews].sort((a,b)=>a.id.localeCompare(b.id)),
        ...(entry.v3Predecessor ? { browserReview } : {}) }) !== entry.reviewFingerprint) throw new Error("REVISION_RELEASE_PLAN_STALE");
      if (entry.canonicalIdeaFingerprint) {
        const ids = entry.canonicalIdeaIds ?? ideaBundle(entry.baseBundle).entities.ideas.map(item => item.id);
        const current = ids.length ? await tx.select().from(ide).where(inArray(ide.id, ids)).for("share") : [];
        if (digest([...current].sort((a,b)=>a.id.localeCompare(b.id))) !== entry.canonicalIdeaFingerprint) throw new Error("REVISION_CANONICAL_HEAD_CHANGED");
      }
      if (entry.canonicalAuxiliaryFingerprint && digest(await auxiliarySnapshot(entry,tx,true)) !== entry.canonicalAuxiliaryFingerprint) throw new Error("REVISION_CANONICAL_HEAD_CHANGED");
      if (!currentReviews.some(review => review.status === "approved")) throw new Error("REVISION_EXPLICIT_REVIEW_REQUIRED");
    }
    const ideaDrafts = prepared.entries.filter(entry => entry.row.bundleType === "idea").map(entry => ideaBundle(entry.bundle));
    for (const entry of prepared.entries.filter(entry => entry.row.bundleType === "product")) {
      await assertProspectiveReleaseDependencies({ productBundle: productBundle(entry.bundle), ideaDrafts, scope: entry.scope, connection: tx });
    }
    await assertRevisionVerificationReleaseContext({ entries: prepared.entries.map(({ row, bundle }) => ({ row, bundle })), connection: tx });
    return withRevisionPublication({ tx, replacements, unchangedProducts, verifications, pdfVerifications, dispatchCourses, afterCommit, previouslyPublishedProducts }, async () => {
      // Provenance has no retired status and its semantic span is unique. Remove
      // only superseded, unshared rows before inserting replacement spans. The
      // immutable predecessor archive and its inventory retain the old evidence.
      const incomingProvenanceIds = new Set(prepared.entries.filter(entry => entry.row.bundleType === "idea").flatMap(entry => ideaBundle(entry.bundle).entities.provenance.map(value => value.id)));
      const removedProvenanceIds = [...new Set(prepared.entries.filter(entry => entry.row.bundleType === "idea" && entry.base.status === "published").flatMap(entry => ideaBundle(entry.baseBundle).entities.provenance.filter(value => !incomingProvenanceIds.has(value.id)).map(value => value.id)))];
      if (removedProvenanceIds.length) await tx.delete(asalIde).where(inArray(asalIde.id, removedProvenanceIds));
      const movingSectionIds = [...new Set(prepared.manifest.changes.filter(change=>change.kind==="idea").flatMap(change=>[...change.changed,...change.removed].filter(value=>value.entityType==="learning_section").map(value=>value.entityId)))];
      if (movingSectionIds.length) {
        const moving = await tx.select().from(bagianPembelajaran).where(inArray(bagianPembelajaran.id,movingSectionIds)).orderBy(bagianPembelajaran.id).for("update");
        for (const chapterId of [...new Set(moving.map(value=>value.babId))].sort()) {
          const layout = await tx.select({order:bagianPembelajaran.orderIndex}).from(bagianPembelajaran).where(eq(bagianPembelajaran.babId,chapterId));
          let next = Math.max(0,...layout.map(value=>value.order))+1;
          for (const section of moving.filter(value=>value.babId===chapterId)) await tx.update(bagianPembelajaran).set({orderIndex:next++}).where(eq(bagianPembelajaran.id,section.id));
        }
      }

      const published: unknown[] = [];
      for (const entry of [...prepared.entries].sort((a, b) => (a.row.bundleType === "idea" ? 0 : 1) - (b.row.bundleType === "idea" ? 0 : 1))) {
        if (isSolutionImport(entry.row) && entry.base.status === "published") {
          await tx.update(solutionCollections).set({ status: "withdrawn", updatedAt: new Date() }).where(and(eq(solutionCollections.importId, entry.base.id), eq(solutionCollections.status, "published")));
        }
        published.push(entry.row.bundleType === "idea" ? await publishIdeaBundle({ importId: entry.row.id, expectedRevision: entry.row.checksum, publishedBy: input.actorId }) : await publishProductBundle({ importId: entry.row.id, expectedRevision: entry.row.checksum, publishedBy: input.actorId }));
      }
      const withdrawals = prepared.entries.flatMap(entry => releasedBase(entry) ?? []);
      for (const base of withdrawals.sort((a, b) => (a.bundleType === "product" ? 0 : 1) - (b.bundleType === "product" ? 0 : 1))) {
        if (base.bundleType === "idea") await withdrawIdeaBundle({ importId: base.id, expectedRevision: base.checksum, withdrawnBy: input.actorId });
        else await withdrawProductBundle({ importId: base.id, expectedRevision: base.checksum, withdrawnBy: input.actorId });
      }
      await carryFlashcardSchedules(tx, prepared.entries);
      for (const entry of prepared.entries) {
        const upgrade = chapterUpgrades.get(entry.row.id);
        if (upgrade) await installChapterUpgradeAliases(tx, entry, upgrade, input.actorId);
        if (entry.row.validationReport.chapterArticleUpgrade && entry.base.status === "draft") {
          await tx.update(imporBundle).set({ status: "withdrawn", updatedAt: new Date() }).where(eq(imporBundle.id, entry.base.id));
          await tx.update(itemImporBundle).set({ status: "withdrawn" }).where(eq(itemImporBundle.imporBundleId, entry.base.id));
          await audit(tx, input.actorId, entry.base, "draft_superseded", { rootImportId: entry.lineage.rootImportId, successorImportId: entry.row.id, successorRevision: entry.row.checksum, state: "superseded_draft" });
        }
      }
      // Logical Idea and chunk rows advance in place. Their previous version's
      // vector identity must be retired even though the new import owns the ID.
      for (const entry of prepared.entries.filter(entry => entry.row.bundleType === "idea" && entry.base.status === "published")) {
        const before = ideaBundle(entry.baseBundle), next = ideaBundle(entry.bundle);
        const retired = [
          ...before.entities.ideas.filter(old => next.entities.ideas.some(value => value.id === old.id && value.version !== old.version)).map(old => ({ namespace: "canonical_ideas", entityType: "idea", entityId: old.id, version: old.version })),
          ...before.entities.sourceChunks.filter(old => old.embeddingEligible && next.entities.sourceChunks.some(value => value.id === old.id && value.sourceVersion !== old.sourceVersion)).map(old => ({ namespace: "source_materials", entityType: "source_material", entityId: old.id, version: old.sourceVersion })),
        ];
        for (const identity of retired) await tx.insert(vectorSyncQueue).values({ id: `revision-retire-${digest([input.expectedPlanHash, identity])}`, courseId: entry.scope.legacyCourseId, koId: null, action: "delete", namespace: identity.namespace, payload: { entityType: identity.entityType, entityId: identity.entityId, version: identity.version } }).onConflictDoNothing();
      }
      await tx.insert(auditMutasi).values({ id: `audit-release-${input.expectedPlanHash}`, actorId: input.actorId, entityType: "authoring_release", entityId: input.expectedPlanHash, action: "release_published", afterSnapshot: { entries: requested, ...(input.replacesImportId ? { replacesImportId: input.replacesImportId } : {}), manifest: prepared.manifest, published, verificationContexts: prepared.entries.map(entry => ({ importId: entry.row.id, context: entry.row.validationReport.revisionVerificationContext ?? null })) }, correlationId: input.expectedPlanHash, courseId: prepared.entries[0].scope.legacyCourseId });
      for (const entry of prepared.entries) {
        const predecessor = entry.v3Predecessor;
        if (!predecessor) continue;
        await installChapterReadingMigrationAliases(tx, {
          actorId: input.actorId, rootId: entry.lineage.rootImportId, courseId: entry.scope.courseId, chapterId: entry.scope.chapterId,
          sourceImportId: predecessor.row.id, sourceChecksum: predecessor.row.checksum, releasePlanHash: input.expectedPlanHash,
          targetImportId: entry.row.id, targetChecksum: entry.row.checksum, pairs: predecessor.pairs,
        });
        const retiredRoot = lineageOf(predecessor.row)?.rootImportId ?? predecessor.row.id;
        await tx.insert(auditMutasi).values({
          id: `audit-v3-lineage-superseded-${retiredRoot}`, actorId: input.actorId,
          entityType: "authoring_revision", entityId: retiredRoot, action: "v3_lineage_superseded",
          courseId: entry.scope.legacyCourseId, correlationId: input.expectedPlanHash,
          afterSnapshot: { predecessorImportId: predecessor.row.id, predecessorRevision: predecessor.row.checksum,
            successorImportId: entry.row.id, successorRevision: entry.row.checksum, releasePlanHash: input.expectedPlanHash },
        });
      }
      return published;
    });
  });
  for (const task of afterCommit) await task();
  for (const courseId of dispatchCourses) await dispatchVectorSync(courseId);
  return { releaseId: input.expectedPlanHash, published: true, entries: requested, results, nextActions: ["authoring.list_revisions"] };
}
