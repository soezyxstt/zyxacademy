import { isLearningImport } from "@/lib/materials/article-v5";
import { db } from "@/db";
import { assertAuthoringActor } from "@/lib/auth/authoring-actor";
import {
  failLegacyDiktatPdfEnqueue,
  registerLegacyPdfRequest,
  rejectLegacyPdfRequest,
  reserveLegacyDiktatPdfAttempt,
  type LegacyPdfRequest,
  type LegacyPdfRequestOutcome,
} from "./product-diktat-queue";
import { getDiktatPdfContext } from "./product-diktat-evidence";

type Attempt = Pick<LegacyPdfRequest, "importId" | "requestedBy" | "productId" | "expectedRevision"> & { attemptId: string };
type Accepted = Extract<LegacyPdfRequestOutcome, { outcome: "accepted" }>;
export type LegacyDiktatPdfDispatchResult = LegacyPdfRequestOutcome | (Accepted & { queueUnavailable: true });

const terminalErrors = new Set(["PRODUCT_BUNDLE_NOT_FOUND", "PRODUCT_BUNDLE_STALE_CONTEXT", "PRODUCT_BUNDLE_CHECKSUM_MISMATCH", "PRODUCT_DIKTAT_NOT_FOUND", "PRODUCT_DIKTAT_SOURCE_MISSING", "PRODUCT_DIKTAT_SNAPSHOT_CONFLICT", "PRODUCT_DIKTAT_REQUEST_TIMEOUT", "PRODUCT_DIKTAT_RENDER_DRAFT_REQUIRED", "PRODUCT_V4_TRUSTED_VERIFICATION_REQUIRED"]);

async function loadLegacyContext(scope: LegacyPdfRequest) {
  const current = await getDiktatPdfContext(scope.importId, scope.productId, scope.expectedRevision);
  if (isLearningImport(current.row)) throw new Error("PRODUCT_V4_TRUSTED_VERIFICATION_REQUIRED");
  if (![2, 3].includes(current.row.version) || current.row.status !== "draft") throw new Error("PRODUCT_DIKTAT_RENDER_DRAFT_REQUIRED");
  return current;
}

async function dispatch(data: Attempt) {
  const { queueClient } = await import("@/jobs/client");
  await queueClient.send({ id: data.attemptId, name: "product.diktat.pdf.requested", data });
}

/** The Admin web route and MCP both use the existing actor/revision/attempt-bound queue. */
export async function requestLegacyDiktatPdf(
  scope: LegacyPdfRequest,
  options: { preserveReady?: boolean; requireLegacyAdmin?: boolean; expectedStagingRunId?: string; expectedRootImportId?: string; send?: (data: Attempt) => Promise<void> } = {},
): Promise<LegacyDiktatPdfDispatchResult> {
  // Resolve exact scope before registration on MCP so a ready fallback and its
  // terminal outcome can be committed together under the existing import lock.
  const preflight = options.preserveReady ? await (async () => {
    await assertAuthoringActor(db, scope.requestedBy, { roles: ["admin"], requireLegacyAdmin: options.requireLegacyAdmin, error: "PRODUCT_DIKTAT_REQUEST_FORBIDDEN" });
    return loadLegacyContext(scope);
  })() : undefined;
  try {
    const registration = await registerLegacyPdfRequest(scope, undefined, {
      requireLegacyAdmin: options.requireLegacyAdmin, expectedStagingRunId: options.expectedStagingRunId, expectedRootImportId: options.expectedRootImportId,
      ...(preflight ? { preserveReadyFrom: { snapshot: preflight.row, bundle: preflight.bundle } } : {}),
    });
    if (registration.outcome !== "processing") {
      return registration.outcome === "accepted" ? { ...registration, duplicate: true } : registration;
    }
    const current = preflight ?? await loadLegacyContext(scope);
    const { attemptId, duplicate } = await reserveLegacyDiktatPdfAttempt({
      snapshot: current.row, bundle: current.bundle, productId: scope.productId,
      requestedBy: scope.requestedBy, requestId: scope.requestId, preserveReady: options.preserveReady, requireLegacyAdmin: options.requireLegacyAdmin, expectedStagingRunId: options.expectedStagingRunId, expectedRootImportId: options.expectedRootImportId,
    });
    const accepted: Accepted = { requestId: scope.requestId, outcome: "accepted", attemptId, duplicate };
    if (!duplicate) {
      try {
        const { importId, requestedBy, productId, expectedRevision } = scope;
        await (options.send ?? dispatch)({ importId, requestedBy, productId, expectedRevision, attemptId });
      } catch {
        await failLegacyDiktatPdfEnqueue(scope.importId, attemptId).catch(() => {});
        return { ...accepted, queueUnavailable: true };
      }
    }
    return accepted;
  } catch (error) {
    const code = error instanceof Error ? error.message.split(":", 1)[0] : "";
    if (code === "PRODUCT_DIKTAT_SCOPE_MISMATCH") throw error;
    if (terminalErrors.has(code)) return rejectLegacyPdfRequest(scope, code);
    throw error;
  }
}
