import { examProductScopeSchema } from "@/lib/materials/exam-product-scope";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { registerOperationDescriptor } from "@/lib/admin-mcp/operation-contracts";
import { requireMcpScope, type McpPrincipal } from "./mcp-auth";
import { insufficientScopeChallenge } from "./mcp-oauth";
import { issueMcpRunToken, readMcpRunToken, verifyMcpExecutionBootstrap } from "./mcp-workflows";
import { projectRevisionResponse, type RevisionContextOptions } from "./revision-response";
import { productSchemaIssues } from "@/lib/bundle/product-validator";
import { authoringFailureDiagnostics } from "./diagnostics";
import { LEGACY_DIKTAT_PDF_TOOL } from "./mcp-tool-names";
import { productV4ExecutionCapability } from "@/lib/compute/product-v4-execution";
import type { LegacyPdfRequest } from "@/lib/bundle/product-diktat-queue";
import type { LegacyDiktatPdfDispatchResult } from "@/lib/bundle/product-diktat-request";

export const REVISION_MCP_LIMITS = { operations: 128, releaseEntries: 16, entityIds: 256, requestBytes: 524_288 } as const;
const identifier = z.string().trim().min(1).max(256).regex(/^[^\u0000-\u001f]+$/);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
const kind = z.enum(["idea", "product"]);
const bootstrap = z.string().min(1).max(32_768);
const identity = { kind, bootstrapToken: bootstrap, importId: identifier, expectedRevision: revision };
const responseMode = z.enum(["full", "compact"]).optional();
export const revisionReadTargetSchema = z.object({ entityType: identifier, entityId: identifier, sectionId: identifier.optional(), blockId: identifier.optional(), unitId: identifier.optional(), itemId: identifier.optional() }).strict().refine(target => !(target.blockId && !target.sectionId) && !(target.itemId && (target.sectionId || target.blockId || target.unitId)) && !(target.unitId && (target.sectionId || target.blockId)), "A block needs its section ID; an item or Diktat unit must be selected without a section or block");
const field = z.string().max(256).refine(value => {
  const segments = value.split(".");
  if (!value || segments.length > 8) return false;
  return segments.every(segment => {
    const match = /^([A-Za-z][A-Za-z0-9_]*)(?:\[([A-Za-z0-9_:-]+)\])?$/.exec(segment);
    if (!match || ["__proto__", "constructor", "prototype"].includes(match[1])) return false;
    return !match[2] || (!/^\d+$/.test(match[2]) && !["__proto__", "constructor", "prototype"].includes(match[2]));
  });
}, "Use stable-ID object fields, never numeric array positions or prototype paths");
const stablePatchOperation = z.object({
  op: z.enum(["set", "add", "remove", "move"]),
  target: revisionReadTargetSchema,
  field: field.optional().describe("Stable selectors such as visuals[scene-id], parts[part-id].markdown or parts[pin-id].visualId. Replace sections, units or parts with a typed array when needed. Set translations.en.<field> to add or edit English text, or set translations to replace the complete overlay. Use the active Product schema for the allowed fields."),
  value: z.unknown().optional(), beforeId: identifier.nullable().optional(),
}).strict();
const articleUpgradeOperation = z.object({
  op: z.literal("upgrade_article_v5"),
  target: z.object({ entityType: z.literal("article"), entityId: identifier }).strict(),
}).strict().describe("Upgrade a V4 chapter Article to the V5 learning envelope and keep any paired and standalone V4 Diktats. Add a valid guided_investigation in the same patch. Keeps stable product IDs.");
export const revisionPatchOperationSchema = z.discriminatedUnion("op", [stablePatchOperation, articleUpgradeOperation]);
const derivedContentReviewSchema = z.object({ entityId: identifier, sourceArticleId: identifier, expectedArticleHash: revision,
  unitIds: z.array(identifier).min(1).max(100).refine(ids => new Set(ids).size === ids.length, "Duplicate Diktat unit"),
  notes: z.string().trim().min(20).max(2000),
}).strict();
const revisionPatchToolSchema = z.object({
  ...identity, operations: z.array(revisionPatchOperationSchema).max(REVISION_MCP_LIMITS.operations),
  derivedContentReviews: z.array(derivedContentReviewSchema).min(1).max(100).optional(), refreshPrintEvidence: z.boolean().optional(), responseMode,
}).meta({
  // The SDK exports object metadata in tools/list. Keep refinements in the
  // handler so invalid calls retain structured revision errors.
  allOf: [
    {
      if: { properties: { kind: { const: "idea" } } },
      then: {
        properties: {
          operations: {
            items: { properties: { op: { not: { const: articleUpgradeOperation.shape.op.value } } } },
          },
        },
      },
    },
    {
      if: { required: ["refreshPrintEvidence"], properties: { refreshPrintEvidence: { const: true } } },
      then: { properties: { kind: { const: "product" }, operations: { maxItems: 0 } }, not: { required: ["derivedContentReviews"] } },
      else: { anyOf: [{ properties: { operations: { minItems: 1 } } }, { required: ["derivedContentReviews"] }] },
    },
    {
      if: { required: ["derivedContentReviews"] },
      then: { properties: { kind: { const: "product" } } },
    },
  ],
});
const revisionPatchInputSchema = revisionPatchToolSchema
  .refine(input => input.kind === "product" || !input.operations.some(operation => operation.op === "upgrade_article_v5"), "Article upgrades require kind product")
  .refine(input => input.operations.length > 0 || !!input.derivedContentReviews?.length || input.refreshPrintEvidence === true, "Provide a content patch, an explicit derived-content review, or print evidence refresh")
  .refine(input => !input.refreshPrintEvidence || !input.operations.length && !input.derivedContentReviews?.length, "Print evidence refresh must not include content patches or derived reviews");
const entry = z.object({ kind, importId: identifier, expectedRevision: revision }).strict();
const release = {
  entries: z.array(entry).min(1).max(REVISION_MCP_LIMITS.releaseEntries).refine(entries => new Set(entries.map(item => item.importId)).size === entries.length, "Duplicate release import"),
  bootstrapTokens: z.object({ idea: bootstrap.optional(), product: bootstrap.optional() }).strict(),
};
const replacementSelector = { replacesImportId: identifier.optional() };
const evidence = z.record(z.string(), z.unknown()).refine(value => !Object.keys(value).some(key => ["actorId", "reviewerId", "publishedBy", "importId", "expectedRevision", "role", "scope", "__proto__", "constructor", "prototype"].includes(key)), "Identity is derived by the server");

export type RevisionServiceMethod = "getRevisionContext" | "createRevisionDraft" | "patchRevisionDraft" | "planRevisionRelease" | "prepareRevisionVerification" | "reviewRevisionDraft" | "publishRevisionRelease" | "listRevisionHistory" | "restoreRevisionDraft";
type Ports = {
  assertActor(actorId: string): Promise<void>;
  verifyBootstrap: typeof verifyMcpExecutionBootstrap;
  invoke(method: RevisionServiceMethod, input: Record<string, unknown>): Promise<unknown>;
  requestLegacyPdf(scope: LegacyPdfRequest, expectedStagingRunId: string, expectedRootImportId: string): Promise<LegacyDiktatPdfDispatchResult>;
};
const defaults: Ports = {
  async assertActor(actorId) {
    const [{ db }, { assertAuthoringActor }] = await Promise.all([import("@/db"), import("@/lib/auth/authoring-actor")]);
    await assertAuthoringActor(db, actorId, { roles: ["admin"], requireLegacyAdmin: true, error: "AUTHORING_MCP_ADMIN_REQUIRED" });
  },
  verifyBootstrap: verifyMcpExecutionBootstrap,
  async requestLegacyPdf(scope, expectedStagingRunId, expectedRootImportId) {
    const { requestLegacyDiktatPdf } = await import("@/lib/bundle/product-diktat-request");
    return requestLegacyDiktatPdf(scope, { preserveReady: true, requireLegacyAdmin: true, expectedStagingRunId, expectedRootImportId });
  },
  async invoke(method, input) {
    const service = await import("./revision-service");
    const execute = service[method] as unknown as (input: Record<string, unknown>) => Promise<unknown>;
    return execute(input);
  },
};
type Registrar = {
  registerTool(name: string, config: {
    description: string;
    inputSchema: z.ZodObject | Record<string, z.ZodType>;
    annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
  }, callback: (input: Record<string, unknown>) => Promise<CallToolResult>): unknown;
};
function result(payload: Record<string, unknown>, isError = false): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload, ...(isError ? { isError: true } : {}) };
}
function failure(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : "";
  const rawCode = message.split(":", 1)[0];
  const code = error instanceof z.ZodError ? "REVISION_INPUT_INVALID" : /^(?:AUTHORING_MCP|REVISION|IDEA_BUNDLE|PRODUCT_BUNDLE|PRODUCT_DIKTAT|PRODUCT_REVIEW|PRODUCT_V[345]|DIKTAT_VISUAL|SOLUTION_COLLECTION|CHAPTER_ALIAS)_[A-Z0-9_]+$/.test(rawCode) ? rawCode : "REVISION_REQUEST_FAILED";
  const scope = code === "AUTHORING_MCP_SCOPE_REQUIRED" ? message.slice(message.indexOf(":") + 1).trim() : undefined;
  const requiredScope = scope && /^authoring:(read|stage|review|publish|withdraw)$/.test(scope) ? scope : undefined;
  const remediation = requiredScope ? "Reauthorize this client with the required scope and retry with fresh consent."
    : /BOOTSTRAP|TOKEN|SESSION/.test(code) ? "Read workflow.get_playbook for the matching Idea or Product stage and pass its fresh bootstrapToken from this account and session."
    : code.startsWith("REVISION_ARTICLE_UPGRADE_") ? "Read productBundle.revisions.chapterArticleUpgrade for the required pair, stable IDs and release workflow."
    : code.startsWith("REVISION_V3_PREDECESSOR_") ? "Read productBundle.revisions.v3ReleaseCutover. Confirm the published V3 predecessor before requesting a new plan."
    : code === "REVISION_V3_LINEAGE_SUPERSEDED" ? "Create a revision from the current V5 publication."
    : code === "CHAPTER_ALIAS_ROUTE_COLLISION" ? "Resolve the existing reader alias collision before requesting a fresh release plan."
    : code.startsWith("DIKTAT_VISUAL_") ? "Check the pin against the final Article visual registry for linked Diktats or the Diktat registry for standalone ones. Update the registry and affected pins together."
    : /^PRODUCT_DIKTAT_/.test(code) ? "Read authoring.get_edit_context and plan_release for this exact Product and PDF status. After an uncertain outcome keep the same requestId; use a new requestId only after a terminal retryable failure."
    : /STALE|CONFLICT|PLAN_CHANGED/.test(code) ? "Read authoring.get_edit_context again, reconcile the returned revision, and rerun authoring.plan_release before retrying."
    : /LIMIT|TOO_LARGE/.test(code) ? "Split the change into requests within the advertised limits. After every accepted patch, use its returned successor importId and revision. A release supports at most 16 exact entries."
    : /VERSION|PROFILE/.test(code) ? "Use an Idea or learning Product Bundle V3 or newer. Revision editing does not support V1 or V2."
    : "Read authoring.get_edit_context and authoring.plan_release for current requirements and recovery actions. No publication was implicitly authorized.";
  const schemaIssues = error instanceof z.ZodError ? productSchemaIssues(error) : undefined;
  const diagnostics = authoringFailureDiagnostics(schemaIssues ? { issues: schemaIssues } : error, { code });
  const issues = schemaIssues?.slice(0, diagnostics.diagnostics.length).map((issue, index) => ({
    code: issue.code, path: issue.path, message: diagnostics.diagnostics[index].reason,
  }));
  return { ...result({ ok: false, error: code, remediation, ...diagnostics, ...(requiredScope ? { requiredScope } : {}), ...(issues ? { issues } : {}) }, true),
    ...(requiredScope ? { _meta: { "mcp/www_authenticate": [insufficientScopeChallenge(requiredScope)] } } : {}),
  };
}

/** Existing artifacts supply scope; editing never requires a replacement Source Pack or an expired run. */
export function registerRevisionTools(server: McpServer, principal: McpPrincipal, overrides: Partial<Ports> = {}) {
  const ports = { ...defaults, ...overrides };
  const registrar = server as unknown as Registrar;
  const actorId = principal.actorId;
  function verify(inputKind: "idea" | "product", token: string | undefined) {
    if (!token) throw new Error("AUTHORING_MCP_BOOTSTRAP_REQUIRED");
    const checked = ports.verifyBootstrap({ actorId, sessionId: principal.sessionId, bootstrapToken: token, requiredStage: inputKind, expectedWorkflow: "idea_product" });
    if (checked.mode !== "verified") throw new Error("AUTHORING_MCP_BOOTSTRAP_REQUIRED");
    return checked.bootstrap;
  }
  async function readContext(input: { kind: "idea" | "product"; importId: string; expectedRevision: string } & RevisionContextOptions) {
    const context = await ports.invoke("getRevisionContext", { actorId, kind: input.kind, importId: input.importId, expectedRevision: input.expectedRevision, ...(input.responseMode ? { responseMode: input.responseMode } : {}), ...(input.target ? { target: input.target } : {}) });
    if (!context || typeof context !== "object" || !("kind" in context) || context.kind !== input.kind) throw new Error("REVISION_KIND_MISMATCH");
    if (!("revision" in context) || context.revision !== input.expectedRevision) throw new Error("REVISION_STALE_CONTEXT");
    return context;
  }
  function withExecution(context: unknown, inputKind: "idea" | "product", token: string) {
    if (!context || typeof context !== "object" || !("kind" in context) || context.kind !== inputKind) throw new Error("REVISION_KIND_MISMATCH");
    if (!("stagingRunId" in context) || typeof context.stagingRunId !== "string") return context;
    if (!("scope" in context) || !context.scope || typeof context.scope !== "object") throw new Error("REVISION_EXECUTION_IDENTITY_REQUIRED");
    const scope = context.scope as Record<string, unknown>;
    if (typeof scope.courseId !== "string" || typeof scope.chapterId !== "string") throw new Error("REVISION_EXECUTION_IDENTITY_REQUIRED");
    const boundBootstrap = verify(inputKind, token);
    return { ...context, execution: {
      runId: context.stagingRunId,
      runToken: issueMcpRunToken({ runId: context.stagingRunId, workflow: "idea_product", courseId: typeof scope.artifactCourseId === "string" ? scope.artifactCourseId : scope.courseId, chapterId: scope.chapterId, examScope: scope.examScope ? examProductScopeSchema.parse(scope.examScope) : undefined, bootstrap: boundBootstrap }),
      sourcePackRequired: false, bootstrapTokenRequired: true,
      continuation: "Use the returned importId/revision for the next edit or review. Use this current-session runToken and the matching fresh bootstrapToken for trusted verification or the private operator. Renew via authoring.get_edit_context; no run adoption is required.",
    } };
  }
  async function draftResult(method: "createRevisionDraft" | "patchRevisionDraft" | "restoreRevisionDraft", input: Record<string, unknown>, inputKind: "idea" | "product", token: string) {
    const options: RevisionContextOptions = input.responseMode === "compact" ? { responseMode: "compact" } : {};
    const value = await ports.invoke(method, input);
    if (!value || typeof value !== "object") throw new Error("REVISION_CONTEXT_INVALID");
    if ("stagingRunId" in value && typeof value.stagingRunId === "string") return projectRevisionResponse(withExecution(value, inputKind, token), options);
    if ("importId" in value && typeof value.importId === "string" && "revision" in value && typeof value.revision === "string") {
      const context = await readContext({ kind: inputKind, importId: value.importId, expectedRevision: value.revision, ...options });
      if (!("stagingRunId" in context) || typeof context.stagingRunId !== "string") throw new Error("REVISION_EXECUTION_IDENTITY_REQUIRED");
      return projectRevisionResponse(withExecution({ ...value, ...context }, inputKind, token), options);
    }
    throw new Error("REVISION_CONTEXT_INVALID");
  }
  function register<T extends z.ZodObject>(
    name: string,
    schema: T,
    scope: "read" | "stage" | "review" | "publish",
    description: string,
    execute: (input: z.infer<T>) => Promise<unknown>,
    toolSchema?: z.ZodObject,
  ) {
    const descriptor = registerOperationDescriptor(server, { name, scope: scope === "read" ? ["authoring:read"] : ["authoring:read", `authoring:${scope}`], schema, description, write: scope !== "read", protocol: "authoring-revision",
      ...(name === "authoring.patch_revision" ? { conditionalScopes: ["authoring:review"] } : {}),
    });
    registrar.registerTool(name, { description, inputSchema: toolSchema ?? schema.shape, annotations: descriptor.annotations }, async raw => {
      try {
        requireMcpScope(principal, "authoring:read");
        if (scope !== "read") requireMcpScope(principal, `authoring:${scope}`);
        const input = schema.strict().parse(raw) as z.infer<T>;
        if (Buffer.byteLength(JSON.stringify(input), "utf8") > REVISION_MCP_LIMITS.requestBytes) throw new Error("REVISION_REQUEST_TOO_LARGE");
        await ports.assertActor(actorId);
        const value = await execute(input);
        if (value && typeof value === "object" && "ok" in value && value.ok === false) throw new Error("REVISION_SERVICE_REJECTED");
        return result(value && typeof value === "object" && !Array.isArray(value) ? { ...value, ok: true } : { ok: true, result: value });
      } catch (error) { return failure(error); }
    });
  }
  register("authoring.get_edit_context", z.object({ ...identity, responseMode, target: revisionReadTargetSchema.optional() }), "read", "Read an exact Idea V2/V3 or learning Product V3+ revision. Default full includes review context. Use responseMode compact for identity and impact, or target for one stable entity, section, block, Diktat unit or collection item; compact and targeted reads defer review/readiness. No Source Pack or authoring run is required.", async input => {
    verify(input.kind, input.bootstrapToken);
    return projectRevisionResponse(withExecution(await readContext(input), input.kind, input.bootstrapToken), input);
  });
  register("authoring.create_revision", z.object({ kind, bootstrapToken: bootstrap, baseImportId: identifier, expectedRevision: revision, entityIds: z.array(identifier).min(1).max(REVISION_MCP_LIMITS.entityIds).optional(), responseMode }), "stage", "Create a durable editable revision from an observed live artifact or editable draft. Idea V2 supports English presentation edits. Use restore_revision for withdrawn historical content. For a single-product edit, pass entityIds containing its stable product ID. Direct patches outside this selection are rejected. Optional responseMode compact returns identity/impact without a full bundle or readiness computation; read full context before review.", async ({ bootstrapToken, ...input }) => {
    verify(input.kind, bootstrapToken);
    // The service validates actor, kind, scope and exact revision before writing,
    // then repeats its snapshot check under lock. A transport pre-read would
    // download the same archive twice without strengthening those guards.
    return draftResult("createRevisionDraft", { actorId, ...input }, input.kind, bootstrapToken);
  });
  register("authoring.patch_revision", revisionPatchInputSchema, "stage", "Patch a draft by stable entity, section, block, Diktat unit or item IDs. Supports set/add/remove/move, including visual registry entries and Diktat pins. For eligible V4 chapter bundles, use upgrade_article_v5 together with the guided investigation edits. Exact revision protects other edits; the server rebuilds hashes and returns a successor importId/revision plus impact. Use the returned identity on every next call. responseMode compact omits the full bundle and defers review/readiness. derivedContentReviews needs authoring:review and confirms unchanged Diktat units against the exact current source Article hash. For V4 and V5 learning print-proof recovery, use operations:[] with refreshPrintEvidence:true alone; the server retains proven versions or creates new evidence versions without editing prose. Release review and verification still apply.", async ({ bootstrapToken, ...input }) => {
    verify(input.kind, bootstrapToken);
    if (input.derivedContentReviews?.length) {
      requireMcpScope(principal, "authoring:review");
      if (input.kind !== "product") throw new Error("REVISION_DERIVED_REVIEW_TARGET_INVALID");
    }
    if (input.refreshPrintEvidence && input.kind !== "product") throw new Error("REVISION_PRINT_REFRESH_V4_REQUIRED");
    return draftResult("patchRevisionDraft", { actorId, ...input }, input.kind, bootstrapToken);
  }, revisionPatchToolSchema);
  register("authoring.plan_release", z.object({ ...release, ...replacementSelector }), "read", "Plan an atomic release across Idea V2/V3 and learning Product V3/V4/V5 revisions. A chapter V5 candidate without a live base can replace one matching published V3 import. Use replacesImportId to disambiguate. Inspect the exact withdrawal, aliases, blockers and planHash.", async ({ entries, bootstrapTokens, replacesImportId }) => {
    for (const item of entries) { verify(item.kind, bootstrapTokens[item.kind]); await readContext(item); }
    return ports.invoke("planRevisionRelease", { actorId, entries: entries.map(({ importId, expectedRevision }) => ({ importId, expectedRevision })), ...(replacesImportId ? { replacesImportId } : {}) });
  });
  register(LEGACY_DIKTAT_PDF_TOOL, z.object({
    importId: identifier, expectedRevision: revision, productId: identifier, bootstrapToken: bootstrap, runToken: bootstrap,
    requestId: z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/),
  }), "stage", "Queue official PDF evidence for the exact linked Diktat of a staged V3 chapter revision. Bind the fresh Product bootstrap and current execution runToken from get_edit_context. Retry an uncertain request with the same UUID; inspect readiness separately. It neither approves nor publishes.", async input => {
    const run = readMcpRunToken(input.runToken);
    if (run.workflow !== "idea_product") throw new Error("AUTHORING_MCP_WORKFLOW_MISMATCH");
    const checked = ports.verifyBootstrap({ actorId, sessionId: principal.sessionId, bootstrapToken: input.bootstrapToken, run, requiredStage: "product", expectedWorkflow: "idea_product", requireBoundRun: true });
    if (checked.mode !== "verified") throw new Error("AUTHORING_MCP_BOOTSTRAP_REQUIRED");
    const target = { entityType: "diktat", entityId: input.productId };
    const current = await readContext({ kind: "product", importId: input.importId, expectedRevision: input.expectedRevision, responseMode: "compact", target });
    if ("version" in current && (current.version === 4 || current.version === 5)) throw new Error("PRODUCT_V4_TRUSTED_VERIFICATION_REQUIRED");
    if (!("version" in current) || current.version !== 3 || !("status" in current) || current.status !== "draft" || !("schemaVersion" in current) || current.schemaVersion !== "product-bundle.v3") throw new Error("PRODUCT_DIKTAT_RENDER_DRAFT_REQUIRED");
    if (!("draftLineage" in current) || !current.draftLineage || !("scope" in current) || !current.scope || typeof current.scope !== "object" || !("stagingRunId" in current) || current.stagingRunId !== run.runId) throw new Error("PRODUCT_DIKTAT_SCOPE_MISMATCH");
    const root = typeof current.draftLineage === "object" && "rootImportId" in current.draftLineage ? current.draftLineage.rootImportId : undefined;
    if (typeof root !== "string" || !root) throw new Error("PRODUCT_DIKTAT_SCOPE_MISMATCH");
    const scope = current.scope as Record<string, unknown>;
    if (!run.chapterId || run.examScope || scope.examScope || scope.chapterId !== run.chapterId || (scope.artifactCourseId ?? scope.courseId) !== run.courseId) throw new Error("PRODUCT_DIKTAT_SCOPE_MISMATCH");
    // Also require the selected entity to be in the observed immutable archive.
    projectRevisionResponse(current, { responseMode: "compact", target });
    const result = await ports.requestLegacyPdf({ importId: input.importId, requestedBy: actorId, expectedRevision: input.expectedRevision, productId: input.productId, requestId: input.requestId }, run.runId, root);
    if ("queueUnavailable" in result) throw new Error("PRODUCT_DIKTAT_PDF_QUEUE_UNAVAILABLE");
    if (result.outcome === "rejected") throw new Error(result.error);
    if (result.outcome !== "accepted") throw new Error("PRODUCT_DIKTAT_PDF_REQUEST_UNRESOLVED");
    return { ...result, importId: input.importId, productId: input.productId, revision: input.expectedRevision };
  });
  register("authoring.prepare_revision_verification", z.object(release), "stage", "Bind prospective Idea references to the exact learning Product revisions in a mixed release. Returns separate logic and PDF execution capabilities. Run verification separately for each applicable purpose.", async ({ entries, bootstrapTokens }) => {
    for (const item of entries) { verify(item.kind, bootstrapTokens[item.kind]); await readContext(item); }
    const prepared = await ports.invoke("prepareRevisionVerification", { actorId, entries: entries.map(({ importId, expectedRevision }) => ({ importId, expectedRevision })) });
    if (!prepared || typeof prepared !== "object" || "ok" in prepared && prepared.ok === false) throw new Error("REVISION_SERVICE_REJECTED");
    return { ...prepared, execution: { logic: productV4ExecutionCapability("logic"), pdf: productV4ExecutionCapability("pdf") } };
  });
  register("authoring.review_revision", z.object({ ...identity, evidence }), "review", "Submit explicit profile-specific review for the exact revision. For a V3 to V5 chapter cutover, include evidence.readerBrowserReview with desktop and mobile observations from the exact Article revision. Read reviewContext first.", async ({ bootstrapToken, ...input }) => {
    verify(input.kind, bootstrapToken);
    await readContext(input);
    return ports.invoke("reviewRevisionDraft", { actorId, ...input });
  });
  register("authoring.publish_release", z.object({ ...release, ...replacementSelector, expectedPlanHash: revision }), "publish", "Explicitly publish the exact planned release atomically. Repeat replacesImportId when it was supplied to plan_release. Rechecks active actor, revisions, predecessor, own review, dependencies and V4/V5 evidence.", async ({ entries, bootstrapTokens, expectedPlanHash, replacesImportId }) => {
    for (const item of entries) { verify(item.kind, bootstrapTokens[item.kind]); await readContext(item); }
    return ports.invoke("publishRevisionRelease", { actorId, entries: entries.map(({ importId, expectedRevision }) => ({ importId, expectedRevision })), expectedPlanHash, ...(replacesImportId ? { replacesImportId } : {}) });
  });
  register("authoring.list_revisions", z.object(identity), "read", "Read durable history and live/draft lineage for the exact observed Idea or Product revision. Historical artifacts remain immutable.", async ({ bootstrapToken, ...input }) => {
    verify(input.kind, bootstrapToken);
    await readContext(input);
    return ports.invoke("listRevisionHistory", { actorId, ...input });
  });
  register("authoring.restore_revision", z.object({ kind, bootstrapToken: bootstrap, historicalImportId: identifier, expectedRevision: revision, currentImportId: identifier, currentRevision: revision, responseMode }), "stage", "Restore historical content as a new draft based on the observed current live revision. Review and evidence gates remain required; this never rewrites history or publishes. Optional responseMode compact returns the successor identity and impact without full review context.", async ({ bootstrapToken, ...input }) => {
    verify(input.kind, bootstrapToken);
    await readContext({ kind: input.kind, importId: input.historicalImportId, expectedRevision: input.expectedRevision, responseMode: "compact" });
    await readContext({ kind: input.kind, importId: input.currentImportId, expectedRevision: input.currentRevision, responseMode: "compact" });
    return draftResult("restoreRevisionDraft", { actorId, ...input }, input.kind, bootstrapToken);
  });
}
