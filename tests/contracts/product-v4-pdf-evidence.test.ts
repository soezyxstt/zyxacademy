import { expect, test } from "bun:test";
import { deriveProductV4PdfEvidence } from "@/lib/compute/product-v4-pdf-evidence";
import { deriveProductV4VerificationPlan, PRODUCT_V4_ENGLISH_PRINT_STATE, recordProductV4VerificationReport, runProductV4Verification } from "@/lib/bundle/product-v4-verification";
import { resolveProductV4PdfBinding } from "@/lib/bundle/product-pdf-selection";
import { fixture, hash, authority, attemptId } from "../fixtures/product-learning/pdf-verification-receipt";

test("promotes the exact verified PDF artifact with existing lineage/profile metadata", async () => {
  const input = await fixture();
  const rows = deriveProductV4PdfEvidence(input);
  expect(rows).toHaveLength(1);
  expect(rows[0].productId).toBe("diktat");
  expect(rows[0].articleHash).toBe(hash);
  expect(rows[0].pageCount).toBe(1);
  expect(rows[0].storageKey).toContain(`/artifact-${attemptId}-`);
  expect(rows[0].storageKey!.endsWith(".pdf")).toBe(true);
  expect(input.plan.requirements.every(check => check.artifactType !== "image/png")).toBe(true);
});

test("binds English and Indonesian artifacts separately and keeps the canonical publication key", async () => {
  const input = await fixture(true);
  const rows = deriveProductV4PdfEvidence(input);
  expect(rows.map(row => row.printProfile)).toEqual(["a4-self-study-readable-v3", "a4-self-study-readable-v3-en"]);
  const [canonicalRow, englishRow] = rows;
  if (!canonicalRow.storageKey || !englishRow.storageKey) throw new Error("Expected both localized PDF storage keys");
  expect(canonicalRow.storageKey).not.toBe(englishRow.storageKey);
  const { plan, attemptId, receipt } = input;
  expect(resolveProductV4PdfBinding({
    importId: "import", diktatId: "diktat",
    validationReport: {
      productV4PdfGeneration: { planHash: plan.planHash, attemptId, runId: "run", stagingAuditId: "stage-a" },
      productV4PdfEvidence: { planHash: plan.planHash, attemptId, receiptSignature: receipt.signature },
    },
    verification: { plan, attemptId, receipt, evaluation: { ready: true }, stagingAuditId: "stage-a" },
  })?.storageKey).toBe(canonicalRow.storageKey);
  const english = plan.requirements.find(check => check.state === PRODUCT_V4_ENGLISH_PRINT_STATE)!;
  const englishArtifact = receipt.results.find(result => result.checkId === english.id)!.artifacts[0];
  const canonicalArtifact = receipt.results.find(result => result.checkId !== english.id && result.artifacts.some(artifact => artifact.mediaType === "application/pdf"))!.artifacts[0];
  const swapped = new Map(input.artifactBytes);
  swapped.set(englishArtifact.id, input.artifactBytes.get(canonicalArtifact.id)!);
  expect(() => deriveProductV4PdfEvidence({ ...input, artifactBytes: swapped })).toThrow("ARTIFACT_MISMATCH");
});

test("rejects stale attempts, untrusted reports, failed checks, wrong targets and changed bytes", async () => {
  const input = await fixture();
  expect(() => deriveProductV4PdfEvidence({ ...input, attemptId: "00000000-0000-4000-8000-000000000002" })).toThrow("STALE");
  const local = recordProductV4VerificationReport(input.plan, input.checks, authority);
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt: local })).toThrow("VERIFICATION_REQUIRED");
  const failed = await runProductV4Verification(input.plan, authority, async (required) => ({ ...input.checks.find((check) => check.checkId === required.id)!, status: "FAIL" }));
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt: failed })).toThrow("VERIFICATION_REQUIRED");
  const wrongTarget = structuredClone(input.plan);
  wrongTarget.requirements.find((check) => check.artifactType === "application/pdf")!.target = "other-diktat";
  expect(() => deriveProductV4PdfEvidence({ ...input, plan: wrongTarget })).toThrow();
  const changed = new Map(input.artifactBytes);
  const pdfId = input.receipt.results.flatMap((result) => result.artifacts).find((artifact) => artifact.mediaType === "application/pdf")!.id;
  changed.set(pdfId, Buffer.from("%PDF-1.7 changed"));
  expect(() => deriveProductV4PdfEvidence({ ...input, artifactBytes: changed })).toThrow("ARTIFACT_MISMATCH");
});

test("accepts PDF-only evidence without screenshots but rejects missing page counts", async () => {
  const input = await fixture();
  const receipt = await runProductV4Verification(input.plan, authority, async (required) => {
    const original = input.checks.find((check) => check.checkId === required.id)!;
    return { ...original, ...(required.artifactType === "application/pdf" ? { pageCount: undefined } : {}) };
  });
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt })).toThrow("VERIFICATION_REQUIRED");
});

test("logic receipts never attach PDF evidence", async () => {
  const input = await fixture();
  const binding = { ...input.plan.binding, purpose: "logic" as const, logicChecksum: hash };
  const plan = deriveProductV4VerificationPlan({ bundle: input.snapshot.bundle, binding });
  const receipt = await runProductV4Verification(plan, authority, async required => ({ ...input.checks.find(check => check.checkId === required.id)!, checkId: required.id }));
  expect(() => deriveProductV4PdfEvidence({ ...input, plan, receipt, snapshot: { ...input.snapshot, binding, verificationPlanHash: plan.planHash } })).toThrow("EVIDENCE_STALE");
});

test("exam evidence persists a distinct trusted profile at fifteen pages", async () => {
  const input = await fixture();
  const bundle = { ...input.snapshot.bundle, products: input.snapshot.bundle.products.map(product =>
    product.productType === "diktat" ? { ...product, examScope: { exam: "uts" as const, chapterIds: ["a", "b"] } } : product) };
  const plan = deriveProductV4VerificationPlan({ bundle, binding: input.snapshot.binding });
  const artifactBytes = new Map<string, Uint8Array>();
  const receipt = await runProductV4Verification(plan, authority, async requirement => {
    const print = requirement.artifactType === "application/pdf";
    const id = `artifact-${attemptId}-${requirement.id}-0.${print ? "pdf" : "json"}`;
    const bytes = Buffer.from(print ? "%PDF-1.7\n%%EOF" : "{}");
    artifactBytes.set(id, bytes);
    return { checkId: requirement.id, status: "PASS" as const, expected: "rendered pages", observed: "counted pages",
      artifacts: [{ id, bytes, mediaType: requirement.artifactType }], ...(print ? { pageCount: 15 } : {}) };
  });
  const rows = deriveProductV4PdfEvidence({ ...input, receipt, plan, artifactBytes, snapshot: { ...input.snapshot, bundle, verificationPlanHash: plan.planHash } });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ printProfile: "a4-exam-review-v1", pageCount: 15 });
});
