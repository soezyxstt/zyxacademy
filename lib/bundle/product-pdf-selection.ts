import { buildProductVerificationKey } from "@/lib/storage/keys";
import { createHash } from "node:crypto";
import { EXAM_DIKTAT_MAX_PAGES, PRODUCT_EXAM_DIKTAT_PRINT_PROFILE, PRODUCT_DIKTAT_PRINT_PROFILE, PRODUCT_DIKTAT_ENGLISH_PROFILE, PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE } from "@/lib/materials/diktat-renderer-policy";
import { validatePdfArtifactEvidence, type PdfArtifactEvidence } from "@/lib/materials/pdf-artifact-contract";
import type { DiagnosticIssue } from "@/lib/materials/quality-policy";
import { parseProductV4VerificationReceipt, PRODUCT_V4_ENGLISH_PRINT_STATE, productV4PrintPageLimit, type ProductV4VerificationPlan, type ProductV4VerificationRequirement } from "./product-v4-verification";

/** The legacy PDF columns store the Diktat's own revision when it has no Article. */
export function diktatPdfLineage(diktat: { id: string; version: number; generationHash: string; sourceArticleId?: string; sourceArticleVersion?: number; sourceArticleHash?: string }) {
  return {
    articleId: diktat.sourceArticleId ?? diktat.id,
    articleVersion: diktat.sourceArticleVersion ?? diktat.version,
    articleHash: diktat.sourceArticleHash ?? diktat.generationHash,
  };
}

export interface ProductV4PdfBinding {
  storageKey: string;
  printProfile: string;
  pageCount: number;
  checksum?: string;
  byteLength?: number;
}

/** Retain an immutable canonical key only when its bytes match the current trusted receipt. */
export async function verifyCanonicalProductPdf(input: {
  existingKey: string; binding: ProductV4PdfBinding; read(key: string): Promise<Uint8Array>;
}): Promise<boolean> {
  const { checksum, byteLength } = input.binding;
  if (!checksum || !/^[a-f0-9]{64}$/.test(checksum) || byteLength === undefined || byteLength <= 0 || !Number.isSafeInteger(byteLength) || byteLength > 50 * 1024 * 1024) return false;
  const bytes = await input.read(input.existingKey);
  return bytes.byteLength === byteLength && createHash("sha256").update(bytes).digest("hex") === checksum;
}

type Verification = {
  plan: ProductV4VerificationPlan;
  attemptId?: string;
  stagingAuditId?: string;
  receipt?: unknown;
  evaluation: { ready: boolean };
};

/** The attachment is part of the import snapshot claimed by review and publication. */
export function isCurrentProductV4PdfAttachment(attachment: unknown, planHash: string, attemptId: string, receiptSignature: string): boolean {
  if (!attachment || typeof attachment !== "object" || !/^[a-f0-9]{64}$/.test(receiptSignature)) return false;
  const value = attachment as Record<string, unknown>;
  return value.planHash === planHash && value.attemptId === attemptId && value.receiptSignature === receiptSignature;
}

export function productV4PdfPrintProfile(requirement: Pick<ProductV4VerificationRequirement, "maxPages"> & Partial<Pick<ProductV4VerificationRequirement, "state">>, defaultProfile: string): string {
  if (requirement.state === PRODUCT_V4_ENGLISH_PRINT_STATE) {
    return requirement.maxPages === EXAM_DIKTAT_MAX_PAGES ? PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE : PRODUCT_DIKTAT_ENGLISH_PROFILE;
  }
  return requirement.maxPages === EXAM_DIKTAT_MAX_PAGES ? PRODUCT_EXAM_DIKTAT_PRINT_PROFILE : defaultProfile;
}

/** Resolve this Diktat's PDF from its independent, current signed PDF receipt. */
export function resolveProductV4PdfBinding(input: {
  importId: string;
  diktatId: string;
  validationReport: Record<string, unknown> | null | undefined;
  verification: Verification | null | undefined;
}): ProductV4PdfBinding | null {
  const { verification } = input;
  if (!verification?.evaluation.ready || !verification.attemptId || verification.plan.binding.purpose !== "pdf") return null;
  const { plan, attemptId } = verification;
  const ref = input.validationReport?.productV4PdfGeneration as Record<string, unknown> | undefined;
  if (plan.binding.importId !== input.importId || !verification.stagingAuditId || ref?.stagingAuditId !== verification.stagingAuditId || ref.planHash !== plan.planHash || ref.attemptId !== attemptId || ref.runId !== plan.binding.runId) return null;
  try {
    const receipt = parseProductV4VerificationReceipt(verification.receipt);
    if (receipt.planHash !== plan.planHash || !isCurrentProductV4PdfAttachment(input.validationReport?.productV4PdfEvidence, plan.planHash, attemptId, receipt.signature)) return null;
    const requirements = plan.requirements.filter(check => check.layer === "print" && check.artifactType === "application/pdf" && check.target === input.diktatId && check.state !== PRODUCT_V4_ENGLISH_PRINT_STATE);
    if (requirements.length !== 1) return null;
    const results = receipt.results.filter(result => result.checkId === requirements[0].id);
    const result = results[0];
    const artifacts = result?.artifacts.filter(artifact => artifact.mediaType === "application/pdf") ?? [];
    if (results.length !== 1 || result.status !== "PASS" || !result.pageCount || result.pageCount > productV4PrintPageLimit(requirements[0]) || artifacts.length !== 1 || !artifacts[0].id.startsWith(`artifact-${attemptId}-`) || !plan.binding.printProfile) return null;
    return { storageKey: buildProductVerificationKey(plan.planHash, artifacts[0].id), printProfile: productV4PdfPrintProfile(requirements[0], plan.binding.printProfile), pageCount: result.pageCount, checksum: artifacts[0].checksum, byteLength: artifacts[0].byteLength };
  } catch {
    return null;
  }
}

export interface ProductPdfSelectionInput {
  rows: readonly PdfArtifactEvidence[];
  imporBundleId?: string;
  articleId: string;
  diktatId?: string | null;
  articleVersion?: number | null;
  articleHash?: string | null;
  diktatHash?: string | null;
  /** Undefined is legacy; null means the required V4 receipt binding is absent. */
  v4Binding?: ProductV4PdfBinding | null;
}

/** Select one deterministic diagnostic candidate. The gate decides whether it passes. */
export function selectProductPdfEvidence(input: ProductPdfSelectionInput): PdfArtifactEvidence | null {
  const expectedDiktatHash = input.diktatId ? input.diktatHash : input.articleHash;
  const target = input.diktatId || input.articleId;
  const rows = input.rows.filter(row => row.printProfile !== PRODUCT_DIKTAT_ENGLISH_PROFILE && row.printProfile !== PRODUCT_EXAM_DIKTAT_ENGLISH_PROFILE
    && (!input.imporBundleId || row.imporBundleId === input.imporBundleId));
  const owned = rows.filter(row => row.productId === target);
  // Legacy Article-owned evidence is allowed only if no Diktat-owned row exists.
  let candidates = owned.length || !input.diktatId || input.v4Binding !== undefined
    ? owned
    : rows.filter(row => row.productId === input.articleId);
  if (!input.diktatId) candidates = expectedDiktatHash ? candidates.filter(row => row.diktatHash === expectedDiktatHash) : [];
  if (input.v4Binding === undefined) {
    // Prefer the currently generated legacy profile once it has current-lineage
    // evidence. Its pending or failed retry must not be hidden by an older profile.
    // Imports that have never used this profile keep their legacy fallback.
    const currentProfile = candidates.filter(row => row.printProfile === PRODUCT_DIKTAT_PRINT_PROFILE
      && (!input.articleHash || row.articleHash === input.articleHash)
      && (!expectedDiktatHash || row.diktatHash === expectedDiktatHash)
      && (!input.articleVersion || row.articleVersion === input.articleVersion));
    if (currentProfile.length) candidates = currentProfile;
  }
  const score = (row: PdfArtifactEvidence) => {
    const article = !input.articleHash || row.articleHash === input.articleHash;
    const diktat = !expectedDiktatHash || row.diktatHash === expectedDiktatHash;
    const version = !input.articleVersion || row.articleVersion === input.articleVersion;
    const binding = input.v4Binding && row.storageKey === input.v4Binding.storageKey && row.printProfile === input.v4Binding.printProfile && row.pageCount === input.v4Binding.pageCount;
    return (article && diktat && version ? 32 : 0) + (binding ? 16 : 0) + (row.status === "ready" ? 8 : 0) + (article ? 4 : 0) + (diktat ? 2 : 0) + (version ? 1 : 0);
  };
  return [...candidates].sort((left, right) => score(right) - score(left) || left.printProfile.localeCompare(right.printProfile) || left.id.localeCompare(right.id))[0] ?? null;
}

export interface ProductPdfGateInput {
  imporBundleId: string;
  bundleStatus?: string;
  requiresPdf: boolean;
  articleId: string;
  diktatId?: string | null;
  articleGenerationHash?: string | null;
  articleVersion?: number | null;
  v4PdfBinding?: ProductV4PdfBinding | null;
  diktatGenerationHash?: string | null;
  pdfEvidenceRows?: ReadonlyArray<PdfArtifactEvidence>;
}

export interface ProductPdfGateResult {
  pdfEvidenceStatus: "not_required" | "missing" | "pending" | "ready" | "failed" | "stale" | "published";
  selectedPdfEvidence: PdfArtifactEvidence | null;
  issues: DiagnosticIssue[];
}

/** Canonical PDF gate shared by readiness/publication and locked legacy queue reuse. */
export function evaluateProductPdfGate(input: ProductPdfGateInput): ProductPdfGateResult {
  const issues: DiagnosticIssue[] = [];
  if (!input.requiresPdf) return { pdfEvidenceStatus: "not_required", selectedPdfEvidence: null, issues };
  const targetPdfProductId = input.diktatId || input.articleId;
  const pdfRecovery = input.v4PdfBinding !== undefined
    ? "Request authoring.verify_product_bundle with purpose:'pdf' for this exact revision before publication."
    : "Generate the PDF for this exact revision before publication.";
  const expectedArticleHash = input.articleGenerationHash ?? undefined;
  const expectedDiktatHash = input.diktatId ? input.diktatGenerationHash ?? undefined : expectedArticleHash;
  const evidence = selectProductPdfEvidence({
    rows: input.pdfEvidenceRows ?? [], imporBundleId: input.imporBundleId,
    articleId: input.articleId, diktatId: input.diktatId, articleVersion: input.articleVersion,
    articleHash: expectedArticleHash, diktatHash: expectedDiktatHash, v4Binding: input.v4PdfBinding,
  });

  let pdfEvidenceStatus: ProductPdfGateResult["pdfEvidenceStatus"] = "missing";
  if (!evidence) {
    if (input.bundleStatus === "published") {
      pdfEvidenceStatus = "published";
    } else {
      pdfEvidenceStatus = "missing";
      issues.push({
        code: "PDF_EVIDENCE_MISSING",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: input.diktatId
          ? `PDF artifact evidence is missing for diktat ${input.diktatId}`
          : "PDF artifact evidence is missing for this article",
        remediation: pdfRecovery,
      });
    }
  } else {
    pdfEvidenceStatus = evidence.status;
    if (evidence.status === "pending") {
      issues.push({
        code: "PDF_EVIDENCE_PENDING",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: "PDF artifact rendering is still pending",
        remediation: "Wait for PDF generation to complete before publication",
      });
    } else if (evidence.status === "failed") {
      issues.push({
        code: "PDF_EVIDENCE_FAILED",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: `PDF rendering failed: ${evidence.failureCode ?? "unknown"}`,
        remediation: `Resolve the reported PDF error. ${pdfRecovery}`,
      });
    } else if (evidence.status === "stale") {
      issues.push({
        code: "PDF_EVIDENCE_STALE",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: "PDF artifact is stale because article or diktat lineage changed",
        remediation: pdfRecovery,
      });
    } else if (evidence.status !== "ready") {
      issues.push({
        code: "PDF_EVIDENCE_NOT_READY",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: `PDF evidence status is '${evidence.status}'`,
        remediation: "PDF evidence must be in 'ready' status before publication",
      });
    }

    if (expectedArticleHash && evidence.articleHash !== expectedArticleHash) {
      pdfEvidenceStatus = "stale";
      issues.push({
        code: "PDF_LINEAGE_HASH_MISMATCH",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: `PDF evidence articleHash '${evidence.articleHash}' does not match article '${expectedArticleHash}'`,
        remediation: pdfRecovery,
      });
    }

    if (expectedDiktatHash && evidence.diktatHash !== expectedDiktatHash) {
      pdfEvidenceStatus = "stale";
      issues.push({
        code: "PDF_LINEAGE_HASH_MISMATCH",
        severity: "blocking",
        target: { targetType: "pdf", targetId: targetPdfProductId },
        reason: `PDF evidence diktatHash '${evidence.diktatHash}' does not match diktat '${expectedDiktatHash}'`,
        remediation: pdfRecovery,
      });
    }

    if (input.articleVersion && evidence.articleVersion !== input.articleVersion) {
      pdfEvidenceStatus = "stale";
      issues.push({ code: "PDF_LINEAGE_VERSION_MISMATCH", severity: "blocking", target: { targetType: "pdf", targetId: targetPdfProductId }, reason: "PDF evidence does not match the current Article version.", remediation: pdfRecovery });
    }

    const pdfResult = validatePdfArtifactEvidence(evidence);
    if (evidence.printProfile === PRODUCT_EXAM_DIKTAT_PRINT_PROFILE && input.v4PdfBinding?.printProfile !== PRODUCT_EXAM_DIKTAT_PRINT_PROFILE) {
      issues.push({ code: "PDF_EXAM_PROFILE_REQUIRES_V4_RECEIPT", severity: "blocking", target: { targetType: "pdf", targetId: targetPdfProductId }, reason: "An exam print profile requires its current verified V4 receipt.", remediation: pdfRecovery });
    }
    if (!pdfResult.valid) {
      issues.push(...pdfResult.issues);
    }
  }

  if (input.v4PdfBinding !== undefined && evidence && (!input.v4PdfBinding || evidence.storageKey !== input.v4PdfBinding.storageKey || evidence.printProfile !== input.v4PdfBinding.printProfile || evidence.pageCount !== input.v4PdfBinding.pageCount)) {
    pdfEvidenceStatus = "stale";
    issues.push({ code: "PDF_V4_RECEIPT_MISMATCH", severity: "blocking", target: { targetType: "pdf", targetId: targetPdfProductId }, reason: "PDF evidence is not attached to the current PDF receipt.", remediation: pdfRecovery });
  }

  return {
    pdfEvidenceStatus,
    selectedPdfEvidence: evidence?.status === "ready" && !issues.some(issue => issue.severity === "blocking") ? evidence : null,
    issues,
  };
}
