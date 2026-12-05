import { admittedProductProfile } from "@/lib/materials/article-v5";
import { createHash } from "node:crypto";
import { issueBoundMcpRunToken } from "../helpers/mcp-run";
import { afterAll, expect, mock, test } from "bun:test";
import { createPostgresTestDb } from "../helpers/postgres";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/db/schema";
import { buildLocalVerificationFixture } from "../../scripts/authoring/local-verification-fixture";
import { buildProductV4RuntimeBinding } from "@/lib/compute/product-v4-runtime-binding";
import { executeProductV4VerificationCheck } from "@/lib/compute/product-v4-verification-executor";
import { productPedagogyFingerprint } from "@/lib/bundle/product-review-gate";
import { deriveProductV4PdfEvidence } from "@/lib/compute/product-v4-pdf-evidence";
import { deriveProductV4VerificationPlan, evaluateProductV4Verification, runProductV4Verification } from "@/lib/bundle/product-v4-verification";
import { computeProductV4SectionSemanticHash } from "@/lib/bundle/product-v4-review";
import { computePedagogyContentFingerprint, PEDAGOGIC_CRITERION_IDS, QUALITY_POLICY_VERSION } from "@/lib/materials/quality-policy";
import { PRODUCT_DIKTAT_PRINT_PROFILE } from "@/lib/bundle/product-diktat-pdf";
import * as originalVerificationService from "@/lib/bundle/product-v4-verification-service";
import { createProductBundleDraft, finalizeProductBundleDraft } from "@/lib/bundle/product-draft";
import { validateProductBundle } from "@/lib/bundle/product-validator";
import { productEntityHash } from "@/lib/bundle/product-bundle-v2";
import { buildProductVerificationKey } from "@/lib/storage/keys";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

const originalVerificationExports = { ...originalVerificationService };
const { client } = await createPostgresTestDb();
const publicationQueries: { sql: string; params: unknown[] }[] = [];
const testDb = drizzle(client, { schema, logger: { logQuery(sql, params) { publicationQueries.push({ sql, params }); } } });
const base = buildLocalVerificationFixture();
const a0 = base.bundle.products.find(p=>p.productType==="article")!;
const seed = await Bun.file(new URL("../fixtures/authoring/article-v5-mixed.json",import.meta.url)).json();
const fixture = (await import("@/lib/authoring/product-draft-builder")).buildProductDraft(seed,{bundleId:"qa",courseId:a0.courseId,chapterId:a0.chapterId,creatorId:a0.creatorId,createdAt:"2026-11-25T12:00:00Z",ideas:a0.ideaLinks.map(({id,version,semanticHash})=>({id,version,semanticHash})),sources:a0.sourceRefs});
if (!fixture.success) throw Error("BAD FIXTURE");
const parsed = validateProductBundle(fixture.bytes);
if (!parsed.success) throw new Error("V4_TEST_BUNDLE_INVALID");
const readyBundle = parsed.data;
let bundle = readyBundle;
const article = bundle.products.find(product => product.productType === "article")!;
const diktat = bundle.products.find(product => product.productType === "diktat")!;
if (article.productType !== "article" || diktat.productType !== "diktat") throw new Error("V4_TEST_PRODUCTS_REQUIRED");
const publisherId = "local-verification-reviewer";
const importId = "v4-publication-fixture";
const authority = { signingKey: "postgres-only-verification-fixture-signing-key", executorId: "zyx-product-v4-server-runner.v1" };
const previousSecret = process.env.BETTER_AUTH_SECRET;
process.env.BETTER_AUTH_SECRET = authority.signingKey;
const originalStorage = { ...await import("@/lib/storage") };
const historicalObjects = new Map<string, Uint8Array>();
mock.module("@/lib/storage", () => ({ storage: { download: async (key: string) => {
  const bytes = historicalObjects.get(key);
  if (!bytes) throw Object.assign(new Error("Fixture object absent"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
  return bytes;
} } }));
const hash = "a".repeat(64);
const attemptId = "11111111-1111-4111-8111-111111111111";
const bindingPorts = {
  async course() { return { id: bundle.manifest.courseId, legacyCourseId: "postgres-legacy-course" }; },
  async figure(): Promise<never> { throw new Error("No source figures in fixture"); },
  async download(): Promise<Uint8Array> { throw new Error("No external storage in fixture"); },
  async logicRuntime() { return { logicChecksum: hash, contractChecksum: hash, playbookChecksum: hash }; },
  async runtime() { return { rendererChecksum: hash, fontChecksum: hash, contractChecksum: hash, playbookChecksum: hash, printProfile: PRODUCT_DIKTAT_PRINT_PROFILE }; },
  async dependencies() {
    const ideas = await testDb.select().from(schema.ide);
    const sources = await testDb.select().from(schema.sumberMateri);
    const chunks = await testDb.select().from(schema.potonganSumber);
    return [
      ...ideas.map(row => ({ type: "idea" as const, id: row.id, version: row.version, hash: row.semanticHash, status: row.status, courseId: row.mataKuliahId })),
      ...sources.map(row => ({ type: "source_material" as const, id: row.id, version: row.version, hash: row.checksum, status: row.status, courseId: row.mataKuliahId })),
      ...chunks.map(row => ({ type: "source_chunk" as const, id: row.id, version: row.sourceVersion, hash: row.checksum, status: "active", courseId: bundle.manifest.courseId, sourceId: row.sumberMateriId })),
    ];
  },
};
const getRow = async () => (await testDb.select().from(schema.imporBundle).where(eq(schema.imporBundle.id, importId)))[0];
async function currentPlan(purpose: "logic" | "pdf" = "logic") {
  const row = await getRow();
  if (!row.courseId) throw new Error("FIXTURE_COURSE_REQUIRED");
  const binding = await buildProductV4RuntimeBinding({ row: { ...row, courseId: row.courseId }, bundle, runId: "postgres-run", purpose }, bindingPorts);
  return deriveProductV4VerificationPlan({ bundle, binding });
}
let trustedReceipt: Awaited<ReturnType<typeof runProductV4Verification>>;
let trustedPdfReceipt: Awaited<ReturnType<typeof runProductV4Verification>>;
let logicChecks = 0;
let printChecks = 0;
let verificationUnavailable = false;
let verificationReads = 0;
let afterLogicRead: (() => Promise<void>) | null = null;
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/db", () => ({ db: testDb }));
mock.module("@/lib/bundle/product-staging", () => ({
  getProductBundleImport: async () => ({ ...await getRow(), items: await testDb.select().from(schema.itemImporBundle).where(eq(schema.itemImporBundle.imporBundleId, importId)), reviews: await testDb.select().from(schema.reviewBundle).where(eq(schema.reviewBundle.imporBundleId, importId)) }),
  parseStagedProductBundle: async () => bundle,
  productBundleLifecycleStatus: (status: string) => status,
  listProductBlockReviews: async () => testDb.select().from(schema.reviewItemBundle).where(eq(schema.reviewItemBundle.imporBundleId, importId)),
  listProductItemReviews: async () => testDb.select().from(schema.reviewItemBundle).where(eq(schema.reviewItemBundle.imporBundleId, importId)),
  listProductBundleImports: async () => [],
  reviewProductBundle: async () => { throw new Error("Readiness must not review a bundle"); },
  adoptProductDraftRun: async () => { throw new Error("Readiness must not adopt a bundle"); },
  stageProductBundle: async () => { throw new Error("GET must not stage a bundle"); },
  discardProductBundleDraft: async () => { throw new Error("GET must not discard a bundle"); },
}));
mock.module("@/lib/vector-sync-dispatch", () => ({ dispatchVectorSync: () => undefined }));
mock.module("@/lib/bundle/product-v4-verification-service", () => ({ ...originalVerificationExports, async getProductV4VerificationReadiness(_importId: string, _runId: string, purpose: "logic" | "pdf" = "logic") {
  verificationReads++;
  if (verificationUnavailable) throw new Error("Fixture verification unavailable");
  const plan = await currentPlan(purpose);
  const receipt = purpose === "pdf" ? trustedPdfReceipt : trustedReceipt;
  if (purpose === "logic" && afterLogicRead) {
    const completePdf = afterLogicRead;
    afterLogicRead = null;
    await completePdf();
  }
  return { jobId: plan.planHash, attemptId, stagingAuditId: "fixture-stage", plan, receipt, state: { status: "complete" }, evaluation: evaluateProductV4Verification(plan, receipt ? [receipt] : [], authority) };
} }));
const { publishProductBundle } = await import("@/lib/bundle/product-publication");
const { provisionPenggunaForNewUser } = await import("@/lib/auth/authorization");

afterAll(async () => { mock.module("@/lib/bundle/product-v4-verification-service", () => originalVerificationExports); mock.module("@/lib/storage", () => originalStorage); if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET; else process.env.BETTER_AUTH_SECRET = previousSecret; await client.close(); });

async function seedReady(options: { pdf?: boolean; articleOnly?: boolean } = {}) {
  bundle = readyBundle;
  if (options.articleOnly) {
    const products = readyBundle.products.filter(product => product.productType === "article");
    const dependencies = readyBundle.dependencies.filter(edge => edge.downstreamEntityType === "article");
    const only = { ...readyBundle, products, dependencies, manifest: { ...readyBundle.manifest, entityFiles: readyBundle.manifest.entityFiles.map(file => ({ ...file, stableIds: (file.entityType === "products" ? products : dependencies).map(entity => entity.id) })) } };
    bundle = finalizeProductBundleDraft(only, createProductBundleDraft(only)).bundle;
  }
  logicChecks = 0;
  printChecks = 0;
  historicalObjects.clear();
  verificationUnavailable = false;
  verificationReads = 0;
  afterLogicRead = null;
  await client.exec('TRUNCATE TABLE "user", courses, mata_kuliah, peran CASCADE');
  await testDb.delete(schema.auditMutasi).where(eq(schema.auditMutasi.id, "fixture-stage"));
  for (const id of new Set([publisherId, bundle.manifest.creatorId, bundle.manifest.curatorId!].filter(Boolean))) {
    await testDb.insert(schema.user).values({ id, name: "Fixture admin", email: `${id}@example.test`, emailVerified: true, role: "admin", createdAt: new Date(0), updatedAt: new Date(0) });
    await provisionPenggunaForNewUser({ id, role: "admin" });
  }
  await testDb.insert(schema.courses).values({ id: "postgres-legacy-course", title: "Local V4", category: "Matematika", description: "Local publication test" });
  await testDb.insert(schema.mataKuliah).values({ id: bundle.manifest.courseId, code: "V4SQL", title: "Local V4", legacyCourseId: "postgres-legacy-course" });
  await testDb.insert(schema.bab).values({ id: "chapter-limit", mataKuliahId: bundle.manifest.courseId, code: "V4", title: "Limit", orderIndex: 1 });
  for (const idea of article.ideaLinks) await testDb.insert(schema.ide).values({ id: idea.id, mataKuliahId: bundle.manifest.courseId, babId: "chapter-limit", stableKey: idea.id, code: idea.id, canonicalStatement: "Limit statement", conciseExplanation: "Limit explanation", semanticHash: idea.semanticHash, generationHash: hash, version: idea.version, status: "published", creatorId: publisherId });
  for (const source of article.sourceRefs) {
    await testDb.insert(schema.sumberMateri).values({ id: source.sourceId, mataKuliahId: bundle.manifest.courseId, title: "Fixture source", canonicalUriOrR2Key: `fixture/${source.sourceId}`, checksum: source.checksum, version: source.version, status: "active", creatorId: publisherId });
    for (const [index, id] of source.excerptIds.entries()) await testDb.insert(schema.potonganSumber).values({ id, sumberMateriId: source.sourceId, sourceVersion: source.version, content: "Fixture source", startOffset: index * 20, endOffset: index * 20 + 14, checksum: source.checksum });
  }
  for (const [index, section] of article.sections.entries()) if (section.learningSectionId) await testDb.insert(schema.bagianPembelajaran).values({ id: section.learningSectionId, mataKuliahId: bundle.manifest.courseId, babId: "chapter-limit", stableKey: section.learningSectionId, title: section.title, slug: section.slug, orderIndex: index, learningObjective: section.learningObjective });
  await testDb.insert(schema.imporBundle).values({ id: importId, bundleId: bundle.manifest.bundleId, checksum: bundle.checksum, bundleType: "product", courseId: "postgres-legacy-course", sourceUriOrKey: "fixture-v4.zip", version: 5, status: "draft", requestedBy: publisherId, validationReport: { valid: true, ...admittedProductProfile(bundle) } });
  await testDb.insert(schema.auditMutasi).values({ id: "fixture-stage", entityType: "product_bundle", entityId: importId, action: "draft_created", correlationId: "postgres-run", afterSnapshot: { checksum: bundle.checksum } });
  await testDb.insert(schema.reviewBundle).values({ id: "v4-bundle-review", imporBundleId: importId, reviewerId: publisherId, status: "approved" });
  const plan = await currentPlan();
  trustedReceipt = await observe(plan);
  const validationReport = { valid: true, ...admittedProductProfile(bundle), productV4Verification: { runId: "postgres-run", stagingAuditId: "fixture-stage", planHash: plan.planHash, attemptId } };
  await testDb.update(schema.imporBundle).set({ validationReport }).where(eq(schema.imporBundle.id, importId));
  const fingerprint = productPedagogyFingerprint(bundle.products);
  await testDb.insert(schema.reviewPedagogiBundle).values({ id: "v4-pedagogic-review", imporBundleId: importId, reviewerId: publisherId, contentFingerprint: fingerprint, policyVersion: QUALITY_POLICY_VERSION, status: "approved", exceptions: [], rubric: { verificationPlanHash: plan.planHash, verificationReceiptSignature: trustedReceipt.signature, sectionDecisions: article.sections.map(section => ({ sectionId: section.id, semanticHash: computeProductV4SectionSemanticHash(article, section.id), decision: "approved" })), criteria: PEDAGOGIC_CRITERION_IDS.map(criterionId => ({ criterionId, status: "met", contentAnchors: [{ targetType: "section", targetId: article.sections[0].id }], reason: "Explicit fixture section review" })) } });
  for (const section of article.sections) await testDb.insert(schema.reviewItemBundle).values({ id: `v4-section-${section.id}`, imporBundleId: importId, productId: article.id, reviewerId: publisherId, targetType: "article_section", targetId: section.id, status: "approved" });
  if (options.pdf !== false && bundle.products.some(product => product.productType === "diktat")) await generatePdfEvidence();
}

const pdfBytes = new TextEncoder().encode("%PDF-1.7\nfixture\n%%EOF");
async function observe(plan: Awaited<ReturnType<typeof currentPlan>>) {
  return runProductV4Verification(plan, authority, async requirement => {
    if (requirement.layer === "structure" || requirement.layer === "model") {
      logicChecks++;
      const observed = await executeProductV4VerificationCheck({ bundle, plan, requirement });
      return { ...observed, artifacts: observed.artifacts.map((artifact, index) => ({ ...artifact, id: `artifact-${attemptId}-${requirement.id}-${index}.json` })) };
    }
    expect(plan.binding.purpose).toBe("pdf");
    expect(requirement.layer).toBe("print");
    expect(requirement.artifactType).toBe("application/pdf");
    printChecks++;
    // Only PDF bytes are synthetic. Logic uses the real browser-free executor.
    return { checkId: requirement.id, status: "PASS", expected: "Fixture PDF", observed: "Synthetic PDF for publication boundary", pageCount: 1, artifacts: [{ id: `artifact-${attemptId}-${requirement.id}-0.pdf`, mediaType: "application/pdf", bytes: pdfBytes }] };
  });
}

async function generatePdfEvidence() {
  const plan = await currentPlan("pdf");
  trustedPdfReceipt = await observe(plan);
  const row = await getRow();
  const validationReport = { ...row.validationReport, productV4PdfGeneration: { runId: "postgres-run", stagingAuditId: "fixture-stage", planHash: plan.planHash, attemptId }, productV4PdfEvidence: { planHash: plan.planHash, attemptId, receiptSignature: trustedPdfReceipt.signature } };
  await testDb.update(schema.imporBundle).set({ validationReport }).where(eq(schema.imporBundle.id, importId));
  const snapshot = { importId, checksum: bundle.checksum, sourceUriOrKey: "fixture-v4.zip", stagingAuditId: "fixture-stage", stagingRunId: "postgres-run", importState: { bundleType: "product" as const, bundleId: bundle.manifest.bundleId, courseId: "postgres-legacy-course", version: 5, status: "draft" as const, validationReport }, bundle, binding: plan.binding, verificationAttemptId: attemptId, verificationPlanHash: plan.planHash };
  const artifactBytes = new Map(trustedPdfReceipt.results.flatMap(result => result.artifacts.filter(artifact => artifact.mediaType === "application/pdf").map(artifact => [artifact.id, pdfBytes] as const)));
  for (const evidence of deriveProductV4PdfEvidence({ snapshot, plan, attemptId, receipt: trustedPdfReceipt, authority, artifactBytes })) await testDb.insert(schema.buktiPdfBundle).values(evidence);
}

async function reviewCurrentLogic() {
  const { executePedagogicReview } = await import("@/lib/bundle/product-pedagogic-review");
  return executePedagogicReview({ importId, reviewerId: publisherId, expectedRevision: bundle.checksum, decision: "approved", policyVersion: QUALITY_POLICY_VERSION, contentFingerprint: productPedagogyFingerprint(bundle.products), verificationPlanHash: trustedReceipt.planHash, verificationReceiptSignature: trustedReceipt.signature,
    sectionDecisions: article.sections.map(section => ({ productId: article.id, sectionId: section.id, semanticHash: computeProductV4SectionSemanticHash(article, section.id), decision: "approved" })),
    criteria: PEDAGOGIC_CRITERION_IDS.map(criterionId => ({ criterionId, status: "met", contentAnchors: [{ targetType: "section", targetId: article.sections[0].id }], reason: "Reviewed this exact logic-verified content" })),
  });
}

test("mixed Article V5 does not publish without verified exact Diktat; real projections and offline assertions", async()=>{
 await seedReady({pdf:false});
 expect((await reviewCurrentLogic()).ok).toBe(true);
 const mod=await import("@/lib/bundle/product-readiness");
 const no=await mod.currentPublisherProductReadiness(importId,publisherId);
 expect(no.publicationReady).toBe(false);
 expect(no.pdfEvidenceStatus).toBe("missing");
 await expect(publishProductBundle({importId,publishedBy:publisherId,expectedRevision:bundle.checksum})).rejects.toThrow("PDF_");
 expect(await testDb.select().from(schema.artikel)).toHaveLength(0);
 await generatePdfEvidence();
 const yes=await mod.currentPublisherProductReadiness(importId,publisherId);
 expect(yes.publicationReady).toBe(true);
 expect((await publishProductBundle({importId,publishedBy:publisherId,expectedRevision:bundle.checksum})).published).toBe(true);
 const blocks=await testDb.select().from(schema.blokArtikel);const guide=blocks.find(b=>b.blockType==="guided_investigation")!;
 expect(guide).toBeDefined();
 const encoded=guide.content.match(/<!--__ZYX_V4_BLOCK_PAYLOAD__:(.*?)-->/)![1];const payload=JSON.parse(Buffer.from(encoded,"base64url").toString("utf8"));
 expect(payload.schemaVersion).toBe("article.v5");expect(payload.parts.map((p:any)=>p.kind)).toEqual(["markdown","visual_ref","markdown","worked_example"]);
 expect((await testDb.select().from(schema.diktatMateri)).length).toBe(1);
 const actual = (await testDb.select().from(schema.artikel))[0];
 const offline = await testDb.select().from(schema.offlineContentChanges);
 expect(offline.some(e=>e.kind==="article" && e.resourceId===actual.id && e.action==="upsert")).toBe(true);
 const got = await (await import("@/lib/articles/structured-repository")).getCanonicalPublishedArticle(bundle.manifest.courseId, actual.id);
 expect(got?.sections.flatMap(s=>s.blocks).find(b=>b.blockType==="guided_investigation")?.parts?.map(p=>p.kind)).toEqual(["markdown","visual_ref","markdown","worked_example"]);
 const dropped=await (await import("@/lib/bundle/product-publication")).withdrawProductBundle({importId,withdrawnBy:publisherId,expectedRevision:bundle.checksum});
 expect(dropped.withdrawn).toBe(true);
 expect((await testDb.select().from(schema.offlineContentChanges)).some(e=>e.kind==="article" && e.resourceId===actual.id && e.action==="delete")).toBe(true);
},60000);
