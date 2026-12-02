import { diktatPdfLineage, productV4PdfPrintProfile } from "@/lib/bundle/product-pdf-selection";
import { createHash } from "node:crypto";
import { assertProductV4VerificationCurrent, deriveProductV4VerificationPlan, evaluateProductV4Verification, parseProductV4VerificationReceipt, productV4PrintPageLimit, type ProductV4VerificationAuthority, type ProductV4VerificationPlan } from "@/lib/bundle/product-v4-verification";
import type { ProductV4VerificationSnapshot } from "@/lib/bundle/product-v4-verification-core";
import { buildProductVerificationKey } from "@/lib/storage/keys";
import { PRODUCT_DIKTAT_PRINT_PROFILE, PRODUCT_DIKTAT_RENDERER_VERSION } from "@/lib/bundle/product-diktat-pdf";
import type { buktiPdfBundle } from "@/db/schema";
import { currentProductV4VerificationRef, latestProductV4StagingAudit, matchesProductV4StagingSnapshot } from "@/lib/bundle/product-v4-staging-identity";

export function deriveProductV4PdfEvidence(input: {
  snapshot: ProductV4VerificationSnapshot; plan: ProductV4VerificationPlan; attemptId: string;
  receipt: unknown; authority: ProductV4VerificationAuthority; artifactBytes: ReadonlyMap<string, Uint8Array>;
}) {
  const { snapshot, plan, attemptId, authority } = input;
  if (plan.binding.purpose !== "pdf" || snapshot.binding.purpose !== "pdf" || snapshot.verificationAttemptId !== attemptId || snapshot.verificationPlanHash !== plan.planHash || plan.binding.importId !== snapshot.importId || plan.binding.runId !== snapshot.stagingRunId || plan.binding.printProfile !== PRODUCT_DIKTAT_PRINT_PROFILE) throw new Error("PRODUCT_V4_PDF_EVIDENCE_STALE");
  assertProductV4VerificationCurrent(plan, deriveProductV4VerificationPlan({ bundle: snapshot.bundle, binding: snapshot.binding }));
  const receipt = parseProductV4VerificationReceipt(input.receipt);
  if (!evaluateProductV4Verification(plan, [receipt], authority).ready) throw new Error("PRODUCT_V4_PDF_VERIFICATION_REQUIRED");
  const rows: Array<typeof buktiPdfBundle.$inferInsert> = [];
  for (const diktat of snapshot.bundle.products) {
    if (diktat.productType !== "diktat") continue;
    const { articleId, articleVersion, articleHash } = diktatPdfLineage(diktat);
    if (diktat.sourceArticleId && !snapshot.bundle.products.some(product => product.productType === "article" && product.id === articleId && product.version === articleVersion && product.generationHash === articleHash)) {
      throw new Error("PRODUCT_V4_PDF_LINEAGE_MISMATCH");
    }
    const requirements = plan.requirements.filter(check => check.layer === "print" && check.artifactType === "application/pdf" && check.target === diktat.id);
    if (!requirements.length) throw new Error("PRODUCT_V4_PDF_ARTIFACT_REQUIRED");
    for (const requirement of requirements) {
      const check = receipt.results.find(result => result.checkId === requirement.id);
      const printProfile = productV4PdfPrintProfile(requirement, plan.binding.printProfile);
      const artifacts = check?.artifacts.filter(artifact => artifact.mediaType === "application/pdf") ?? [];
      if (!check || check.status !== "PASS" || !check.pageCount || check.pageCount < 1 || check.pageCount > productV4PrintPageLimit(requirement) || artifacts.length !== 1) throw new Error("PRODUCT_V4_PDF_ARTIFACT_REQUIRED");
      const artifact = artifacts[0];
      const bytes = input.artifactBytes.get(artifact.id);
      if (!artifact.id.startsWith(`artifact-${attemptId}-`) || !bytes || bytes.length !== artifact.byteLength || Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-" || createHash("sha256").update(bytes).digest("hex") !== artifact.checksum) throw new Error("PRODUCT_V4_PDF_ARTIFACT_MISMATCH");
      rows.push({ id: `pdf-v4-${createHash("sha256").update(`${snapshot.importId}:${diktat.id}:${diktat.generationHash}:${printProfile}`).digest("hex").slice(0, 32)}`,
        imporBundleId: snapshot.importId, productId: diktat.id, articleVersion, articleHash, diktatHash: diktat.generationHash,
        rendererVersion: PRODUCT_DIKTAT_RENDERER_VERSION, printProfile,
        storageKey: buildProductVerificationKey(plan.planHash, artifact.id), pageCount: check.pageCount, status: "ready" as const, failureCode: null });
    }
  }
  if (!rows.length) throw new Error("PRODUCT_V4_PDF_ARTIFACT_REQUIRED");
  return rows;
}

export async function persistProductV4PdfEvidence(input: { snapshot: ProductV4VerificationSnapshot; plan: ProductV4VerificationPlan; attemptId: string; receipt: unknown }, buildProductV4RuntimeBinding: typeof import("./product-v4-runtime-binding").buildProductV4RuntimeBinding) {
  const [{ db }, { imporBundle, buktiPdfBundle }, { and, eq }, { storage }, { resolveAuthSecret }] = await Promise.all([
    import("@/db"), import("@/db/schema"), import("drizzle-orm"), import("@/lib/storage"), import("@/lib/auth-secret"),
  ]);
  if (!process.env.BETTER_AUTH_SECRET || !storage.download) throw new Error("PRODUCT_V4_PDF_EVIDENCE_UNAVAILABLE");
  const receipt = parseProductV4VerificationReceipt(input.receipt);
  const artifactBytes = new Map<string, Uint8Array>();
  for (const result of receipt.results) for (const artifact of result.artifacts) if (artifact.mediaType === "application/pdf") artifactBytes.set(artifact.id, await storage.download(buildProductVerificationKey(input.plan.planHash, artifact.id)));
  const rows = deriveProductV4PdfEvidence({ ...input, receipt, artifactBytes, authority: { signingKey: resolveAuthSecret(), executorId: "zyx-product-v4-server-runner.v1" } });
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(imporBundle).where(eq(imporBundle.id, input.snapshot.importId)).limit(1).for("update");
    const staging = await latestProductV4StagingAudit(tx, input.snapshot.importId);
    if (!matchesProductV4StagingSnapshot(row, staging, input.snapshot, "pdf") || !row || row.status !== "draft") throw new Error("PRODUCT_V4_PDF_EVIDENCE_CONFLICT");
    const current = currentProductV4VerificationRef(row.validationReport, input.snapshot.stagingAuditId, input.snapshot.stagingRunId, "pdf");
    if (current?.attemptId !== input.attemptId || current.planHash !== input.plan.planHash || input.snapshot.stagingRunId !== input.plan.binding.runId) throw new Error("PRODUCT_V4_PDF_EVIDENCE_CONFLICT");
    if (!row.courseId) throw new Error("PRODUCT_V4_COURSE_MISMATCH");
    const binding = await buildProductV4RuntimeBinding({ row: { ...row, courseId: row.courseId }, bundle: input.snapshot.bundle, runId: input.plan.binding.runId, purpose: "pdf" }, undefined, undefined, tx);
    assertProductV4VerificationCurrent(input.plan, deriveProductV4VerificationPlan({ bundle: input.snapshot.bundle, binding }));
    const claimed = await tx.update(imporBundle).set({ validationReport: { ...row.validationReport, productV4PdfEvidence: { planHash: input.plan.planHash, attemptId: input.attemptId, receiptSignature: receipt.signature } }, updatedAt: new Date() }).where(and(eq(imporBundle.id, row.id), eq(imporBundle.status, "draft"), eq(imporBundle.checksum, row.checksum), eq(imporBundle.sourceUriOrKey, row.sourceUriOrKey), eq(imporBundle.validationReport, row.validationReport))).returning({ id: imporBundle.id });
    if (claimed.length !== 1) throw new Error("PRODUCT_V4_PDF_EVIDENCE_CONFLICT");
    for (const evidence of rows) await tx.insert(buktiPdfBundle).values(evidence).onConflictDoUpdate({ target: [buktiPdfBundle.imporBundleId, buktiPdfBundle.productId, buktiPdfBundle.diktatHash, buktiPdfBundle.printProfile], set: { ...evidence, updatedAt: new Date() } });
  });
  return { productIds: rows.map((row) => row.productId) };
}
