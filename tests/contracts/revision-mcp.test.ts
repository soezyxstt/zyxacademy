import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";
import { expect, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { registerRevisionTools, REVISION_MCP_LIMITS, type RevisionServiceMethod } from "@/lib/authoring/revision-mcp";
import { flexibleRevisionContract, issueMcpBootstrapToken, issueMcpRunToken, readMcpRunToken, verifyMcpExecutionBootstrap } from "@/lib/authoring/mcp-workflows";
import { RECOMMENDED_PLUGIN_VERSION } from "@/lib/authoring/mcp-playbook";

process.env.BETTER_AUTH_SECRET ||= "revision-contract-test-secret-no-external-service";
const hash = "a".repeat(64), nextHash = "b".repeat(64);
const runId = "mcp-run-00000000-0000-4000-8000-000000000000";
const principal = { actorId: "admin", userId: "admin", sessionId: "session", authMethod: "session" as const, scopes: ["authoring:read", "authoring:stage", "authoring:review", "authoring:publish"] };
function bootstrap(stage: "idea" | "product", actorId = "admin", sessionId = "session") {
  return issueMcpBootstrapToken({ actorId, sessionId, stage, bootstrapProtocol: 1, pluginVersion: RECOMMENDED_PLUGIN_VERSION,
    clientCapabilities: { independentSubagents: true, localArtifactFiles: true, pdfRendering: true } });
}
function harness(options: { scopes?: string[]; inactive?: boolean; stale?: boolean; wrongKind?: boolean; rejected?: boolean; failure?: Error; version?: number; status?: string; missingTarget?: boolean; draftLineage?: boolean } = {}) {
  const tools = new Map<string, { config: { annotations: { readOnlyHint: boolean } }; execute: (input: Record<string, unknown>) => Promise<CallToolResult> }>();
  const calls: Array<{ method: RevisionServiceMethod; input: Record<string, unknown> }> = [];
  const pdfRequests: unknown[] = [];
  const context = (input: Record<string, unknown>) => ({ kind: options.wrongKind ? "idea" : input.kind ?? "product", importId: input.importId ?? "draft", revision: options.stale ? nextHash : input.expectedRevision ?? nextHash, version: options.version ?? 4, schemaVersion: `product-bundle.v${options.version ?? 4}`, status: options.status ?? "draft", draftLineage: options.draftLineage === false ? null : { rootImportId: "live-root" }, scope: { courseId: "course", artifactCourseId: "artifact-course", chapterId: "chapter" }, stagingRunId: runId, bundle: { products: [{ id: "article", content: "Full content" }] }, reviewContext: { publicationReady: true }, ...(input.target && !options.missingTarget ? { selection: { target: input.target, content: { id: "block", content: "Selected content" } } } : {}) });
  const server = { registerTool(name: string, config: { annotations: { readOnlyHint: boolean } }, execute: (input: Record<string, unknown>) => Promise<CallToolResult>) { tools.set(name, { config, execute }); } };
  registerRevisionTools(server as unknown as McpServer, { ...principal, scopes: options.scopes ?? principal.scopes }, {
    async assertActor(actorId) { expect(actorId).toBe("admin"); if (options.inactive) throw new Error("AUTHORING_MCP_ADMIN_REQUIRED"); },
    async requestLegacyPdf(scope, stagingRun, root) {
      pdfRequests.push({ ...scope, stagingRun, root });
      return { requestId: scope.requestId, outcome: "accepted", attemptId: "trusted-attempt", duplicate: false };
    },
    async invoke(method, input) {
      calls.push({ method, input });
      if (method === "getRevisionContext") return context(input);
      if (options.stale) throw new Error("REVISION_STALE_CONTEXT");
      if (options.failure) throw options.failure;
      if (options.rejected) return { ok: false, detail: "Must never become successful" };
      if (["createRevisionDraft", "patchRevisionDraft", "restoreRevisionDraft"].includes(method)) return context({ ...input, importId: "draft", expectedRevision: nextHash });
      return { method, publicationReady: false };
    },
  });
  return { tools, calls, pdfRequests, async call(name: string, input: Record<string, unknown>) { const tool = tools.get(`authoring.${name}`); if (!tool) throw new Error("TOOL_MISSING"); return tool.execute(input); } };
}
const operation = { op: "set", target: { entityType: "article", entityId: "article", sectionId: "section", blockId: "block" }, field: "workedExamplePayload.steps[step-2].reasonMarkdown", value: "Check the result." };
const input = () => ({ kind: "product", importId: "product", expectedRevision: hash, bootstrapToken: bootstrap("product") });

function data(result: CallToolResult) { return result.structuredContent as Record<string, unknown>; }

test("revision MCP exposes all bounded V3+ tools and explicit headless discovery", () => {
  const h = harness();
  expect(h.tools.size).toBe(10);
  expect(h.tools.get("authoring.request_legacy_diktat_pdf")?.config.annotations.readOnlyHint).toBe(false);
  expect(flexibleRevisionContract("product").legacyDiktatPdf?.tool).toBe("authoring.request_legacy_diktat_pdf");
  expect(flexibleRevisionContract("idea").legacyDiktatPdf).toBeUndefined();
  expect(flexibleRevisionContract("idea").minimumBundleVersion).toBe(2);
  expect(flexibleRevisionContract("idea").ideaEdits?.profiles["idea-bundle.v2"]).toBe("English presentation edits");
  expect(h.tools.get("authoring.plan_release")?.config.annotations.readOnlyHint).toBe(true);
  expect(h.tools.get("authoring.publish_release")?.config.annotations.readOnlyHint).toBe(false);
  const contract = flexibleRevisionContract();
  expect(contract.minimumBundleVersion).toBe(3);
  expect(contract.sourcePackRequired).toBe(false);
  expect(contract.runTokenRequired).toBe(false);
  expect(contract.websiteRequired).toBe(false);
  expect(contract.limits).toEqual(REVISION_MCP_LIMITS);
  for (const name of Object.values(contract.tools)) expect(h.tools.has(name)).toBe(true);
});

test("edits need active canonical admin and correct scopes before reading or changing an artifact", async () => {
  const readOnly = harness({ scopes: ["authoring:read"] });
  const denied = await readOnly.call("patch_revision", { ...input(), operations: [operation] });
  expect(data(denied)).toMatchObject({ ok: false, error: "AUTHORING_MCP_SCOPE_REQUIRED", requiredScope: "authoring:stage" });
  expect(denied._meta).toHaveProperty("mcp/www_authenticate");
  expect(readOnly.calls).toHaveLength(0);
  expect(data(await readOnly.call("prepare_revision_verification", { entries: [{ kind: "product", importId: "product", expectedRevision: hash }], bootstrapTokens: { product: bootstrap("product") } })).requiredScope).toBe("authoring:stage");
  expect(readOnly.calls).toHaveLength(0);
  const inactive = harness({ inactive: true });
  expect(data(await inactive.call("get_edit_context", input())).error).toBe("AUTHORING_MCP_ADMIN_REQUIRED");
  expect(inactive.calls).toHaveLength(0);
  const noPublish = harness({ scopes: ["authoring:read", "authoring:stage", "authoring:review"] });
  expect(data(await noPublish.call("publish_release", { entries: [{ kind: "product", importId: "product", expectedRevision: hash }], bootstrapTokens: { product: bootstrap("product") }, expectedPlanHash: hash })).requiredScope).toBe("authoring:publish");
  expect(noPublish.calls).toHaveLength(0);
});

test("bootstrap identity and current exact artifact prevent expired-run and kind scope shortcuts", async () => {
  for (const token of [bootstrap("product", "other"), bootstrap("product", "admin", "other-session"), bootstrap("idea")]) {
    const h = harness();
    const denied = await h.call("patch_revision", { ...input(), bootstrapToken: token, operations: [operation] });
    expect(denied.isError).toBe(true);
    expect(h.calls).toHaveLength(0);
  }
  const missing = harness();
  const { bootstrapToken: _token, ...withoutBootstrap } = input();
  expect(data(await missing.call("get_edit_context", withoutBootstrap)).error).toBe("REVISION_INPUT_INVALID");
  const stale = harness({ stale: true });
  expect(data(await stale.call("patch_revision", { ...input(), operations: [operation] })).error).toBe("REVISION_STALE_CONTEXT");
  expect(stale.calls.map(call => call.method)).toEqual(["patchRevisionDraft"]);
  const wrong = harness({ wrongKind: true });
  expect(data(await wrong.call("patch_revision", { ...input(), operations: [operation] })).error).toBe("REVISION_KIND_MISMATCH");
});

test("stable nested object patches derive actor and issue current-session verification run without a Source Pack", async () => {
  const h = harness();
  const response = await h.call("patch_revision", { ...input(), operations: [operation] });
  expect(response.isError).not.toBe(true);
  const patch = h.calls.find(call => call.method === "patchRevisionDraft")!;
  expect(patch.input).toMatchObject({ actorId: "admin", kind: "product", importId: "product", expectedRevision: hash, operations: [operation] });
  expect(patch.input).not.toHaveProperty("bootstrapToken");
  expect(h.calls.map(call => call.method)).toEqual(["patchRevisionDraft"]);
  expect(h.calls[0].input).not.toHaveProperty("bootstrapToken");
  expect(data(response)).toMatchObject({ importId: "draft", revision: nextHash });
  const execution = data(response).execution as { runToken: string; runId: string };
  const run = readMcpRunToken(execution.runToken);
  expect(run.runId).toBe(runId);
  expect(run.courseId).toBe("artifact-course");
  expect(run.chapterId).toBe("chapter");
  expect(run.sourcePackId).toBeNull();
  expect(run.bootstrap).toMatchObject({ actorId: "admin", sessionId: "session" });
  const renewed = data(await h.call("get_edit_context", input())).execution as { runToken: string };
  expect(readMcpRunToken(renewed.runToken).runId).toBe(runId);
});

test("numeric and prototype paths, forged reviewer identities and oversized requests fail before service mutations", async () => {
  for (const field of ["sections.0.title", "steps[0].reasonMarkdown", "constructor.name", "payload.prototype.name", "payload.__proto__.name", "steps[constructor].reasonMarkdown"]) {
    const h = harness();
    expect(data(await h.call("patch_revision", { ...input(), operations: [{ ...operation, field }] })).error).toBe("REVISION_INPUT_INVALID");
    expect(h.calls).toHaveLength(0);
  }
  const h = harness();
  expect(data(await h.call("review_revision", { ...input(), evidence: { decision: "approved", reviewerId: "other" } })).error).toBe("REVISION_INPUT_INVALID");
  expect(data(await h.call("patch_revision", { ...input(), actorId: "other", operations: [operation] })).error).toBe("REVISION_INPUT_INVALID");
  expect(data(await h.call("patch_revision", { ...input(), operations: [{ ...operation, value: "x".repeat(REVISION_MCP_LIMITS.requestBytes) }] })).error).toBe("REVISION_REQUEST_TOO_LARGE");
  expect(data(await h.call("patch_revision", { ...input(), operations: Array.from({ length: REVISION_MCP_LIMITS.operations + 1 }, () => operation) })).error).toBe("REVISION_INPUT_INVALID");
  expect(h.calls).toHaveLength(0);
});

test("Diktat unit selectors pass through MCP and reject mixed parent selectors before I/O", async () => {
  const target = { entityType: "diktat", entityId: "diktat", unitId: "summary-unit" };
  const patch = { op: "set", target, field: "parts[summary-part].markdown", value: "Ringkasan baru." };
  const h = harness();
  expect((await h.call("patch_revision", { ...input(), operations: [patch], responseMode: "compact" })).isError).not.toBe(true);
  expect(h.calls.find(call => call.method === "patchRevisionDraft")?.input.operations).toEqual([patch]);
  for (const mixed of [{ ...target, sectionId: "section" }, { ...target, blockId: "block" }, { ...target, itemId: "item" }]) {
    const denied = harness();
    expect(data(await denied.call("patch_revision", { ...input(), operations: [{ ...patch, target: mixed }] })).error).toBe("REVISION_INPUT_INVALID");
    expect(denied.calls).toHaveLength(0);
    expect(data(await denied.call("get_edit_context", { ...input(), target: mixed })).error).toBe("REVISION_INPUT_INVALID");
    expect(denied.calls).toHaveLength(0);
  }
});

test("unchanged derived content needs explicit reviewer scope and exact bounded review input", async () => {
  const review = { entityId: "diktat", sourceArticleId: "article", expectedArticleHash: nextHash, unitIds: ["summary-unit"], notes: "Rumus, syarat, dan arti ringkasan tetap tepat untuk sumber ini." };
  const denied = harness({ scopes: ["authoring:read", "authoring:stage"] });
  expect(data(await denied.call("patch_revision", { ...input(), operations: [], derivedContentReviews: [review] }))).toMatchObject({ ok: false, error: "AUTHORING_MCP_SCOPE_REQUIRED", requiredScope: "authoring:review" });
  expect(denied.calls).toHaveLength(0);
  const h = harness();
  expect((await h.call("patch_revision", { ...input(), operations: [], derivedContentReviews: [review], responseMode: "compact" })).isError).not.toBe(true);
  expect(h.calls).toEqual([{ method: "patchRevisionDraft", input: { actorId: "admin", kind: "product", importId: "product", expectedRevision: hash, operations: [], derivedContentReviews: [review], responseMode: "compact" } }]);
  for (const invalid of [{ ...review, notes: "ok" }, { ...review, unitIds: [] }, { ...review, unitIds: ["summary-unit", "summary-unit"] }, { ...review, reviewerId: "other" }]) {
    const rejected = harness();
    expect(data(await rejected.call("patch_revision", { ...input(), operations: [], derivedContentReviews: [invalid] })).error).toBe("REVISION_INPUT_INVALID");
    expect(rejected.calls).toHaveLength(0);
  }
  const empty = harness();
  expect(data(await empty.call("patch_revision", { ...input(), operations: [] })).error).toBe("REVISION_INPUT_INVALID");
  expect(empty.calls).toHaveLength(0);
  const wrong = harness();
  const ideaReview = await wrong.call("patch_revision", { kind: "idea", bootstrapToken: bootstrap("idea"), importId: "idea", expectedRevision: hash, operations: [], derivedContentReviews: [review] });
  expect(ideaReview).toMatchObject({ isError: true, structuredContent: { ok: false, error: "REVISION_DERIVED_REVIEW_TARGET_INVALID" } });
  expect(wrong.calls).toHaveLength(0);
});

test("print-proof refresh is an explicit stage action without a content patch or caller versions", async () => {
  const h = harness({ scopes: ["authoring:read", "authoring:stage"] });
  expect((await h.call("patch_revision", { ...input(), operations: [], refreshPrintEvidence: true, responseMode: "compact" })).isError).not.toBe(true);
  expect(h.calls).toEqual([{ method: "patchRevisionDraft", input: { actorId: "admin", kind: "product", importId: "product", expectedRevision: hash, operations: [], refreshPrintEvidence: true, responseMode: "compact" } }]);
  for (const invalid of [
    { operations: [operation], refreshPrintEvidence: true },
    { operations: [], refreshPrintEvidence: false },
    { operations: [], refreshPrintEvidence: true, preserveUnchangedDiktatIds: ["diktat"] },
    { operations: [], refreshPrintEvidence: true, versionOverrides: { diktat: 99 } },
  ]) {
    const denied = harness();
    expect(data(await denied.call("patch_revision", { ...input(), ...invalid })).error).toBe("REVISION_INPUT_INVALID");
    expect(denied.calls).toHaveLength(0);
  }
  const wrong = harness();
  const ideaRefresh = await wrong.call("patch_revision", { kind: "idea", importId: "idea", expectedRevision: hash, bootstrapToken: bootstrap("idea"), operations: [], refreshPrintEvidence: true });
  expect(ideaRefresh).toMatchObject({ isError: true, structuredContent: { ok: false, error: "REVISION_PRINT_REFRESH_V4_REQUIRED" } });
  expect(wrong.calls).toHaveLength(0);
});

test("mixed release verifies both kind bootstraps and forwards only exact manifest entries and plan hash", async () => {
  const entries = [{ kind: "idea", importId: "idea", expectedRevision: hash }, { kind: "product", importId: "product", expectedRevision: nextHash }];
  const h = harness();
  const tokens = { idea: bootstrap("idea"), product: bootstrap("product") };
  expect((await h.call("plan_release", { entries, bootstrapTokens: tokens })).isError).not.toBe(true);
  expect(h.calls.some(call => call.method === "prepareRevisionVerification")).toBe(false);
  expect(data(await h.call("prepare_revision_verification", { entries, bootstrapTokens: tokens }))).toMatchObject({
    ok: true, execution: { logic: { purpose: "logic", provider: null }, pdf: { purpose: "pdf", health: "not_checked" } },
  });
  const prepared = h.calls.find(call => call.method === "prepareRevisionVerification")!;
  expect(prepared.input).toEqual({ actorId: "admin", entries: entries.map(({ importId, expectedRevision }) => ({ importId, expectedRevision })) });
  expect((await h.call("publish_release", { entries, bootstrapTokens: tokens, expectedPlanHash: hash })).isError).not.toBe(true);
  const published = h.calls.find(call => call.method === "publishRevisionRelease")!;
  expect(published.input).toEqual({ actorId: "admin", entries: entries.map(({ importId, expectedRevision }) => ({ importId, expectedRevision })), expectedPlanHash: hash });
  expect(published.input).not.toHaveProperty("bootstrapTokens");
  const missing = harness();
  expect(data(await missing.call("publish_release", { entries, bootstrapTokens: { product: tokens.product }, expectedPlanHash: hash })).error).toBe("AUTHORING_MCP_BOOTSTRAP_REQUIRED");
  expect(missing.calls).toHaveLength(0);
  expect(data(await missing.call("plan_release", { entries: [entries[0], entries[0]], bootstrapTokens: tokens })).error).toBe("REVISION_INPUT_INVALID");
});

test("the optional V3 predecessor reaches planning and publication under the existing scopes", async () => {
  const entries = [{ kind: "product", importId: "product", expectedRevision: nextHash }];
  const request = { entries, bootstrapTokens: { product: bootstrap("product") }, replacesImportId: "published-v3" };
  const h = harness();
  expect(data(await h.call("plan_release", request)).ok).toBe(true);
  expect(data(await h.call("publish_release", { ...request, expectedPlanHash: hash })).ok).toBe(true);
  expect(h.calls.find(call => call.method === "planRevisionRelease")?.input).toMatchObject({ replacesImportId: "published-v3" });
  expect(h.calls.find(call => call.method === "publishRevisionRelease")?.input).toMatchObject({ replacesImportId: "published-v3", expectedPlanHash: hash });
  const readOnly = harness({ scopes: ["authoring:read"] });
  expect(data(await readOnly.call("plan_release", request)).ok).toBe(true);
  expect(data(await readOnly.call("publish_release", { ...request, expectedPlanHash: hash }))).toMatchObject({ error: "AUTHORING_MCP_SCOPE_REQUIRED", requiredScope: "authoring:publish" });
  expect(data(await h.call("prepare_revision_verification", request)).error).toBe("REVISION_INPUT_INVALID");
});

test.each(["REVISION_V3_LINEAGE_SUPERSEDED", "CHAPTER_ALIAS_ROUTE_COLLISION"])("release exposes the %s cutover error", async code => {
  const h = harness({ failure: new Error(code) });
  expect(data(await h.call("publish_release", {
    entries: [{ kind: "product", importId: "product", expectedRevision: nextHash }],
    bootstrapTokens: { product: bootstrap("product") }, expectedPlanHash: hash,
  }))).toMatchObject({ ok: false, error: code });
});

test("the Article upgrade patch accepts only a stable Article target and normal stage scope", async () => {
  const h = harness({ scopes: ["authoring:read", "authoring:stage"] });
  const upgrade = { op: "upgrade_article_v5", target: { entityType: "article", entityId: "article" } };
  expect(data(await h.call("patch_revision", { ...input(), operations: [upgrade] })).ok).toBe(true);
  expect(h.calls[0].input.operations).toEqual([upgrade]);
  for (const invalid of [{ ...upgrade, value: "article.v4" }, { ...upgrade, target: { ...upgrade.target, sectionId: "section" } }]) {
    expect(data(await h.call("patch_revision", { ...input(), operations: [invalid] })).error).toBe("REVISION_INPUT_INVALID");
  }
  expect(h.calls).toHaveLength(1);
});

test("revision MCP reports the concrete nested scene validation field", async () => {
  const invalid = learningUiVisualSpecSchema.safeParse({
    id: "vectors", kind: "learning_ui", label: "Vektor", description: "Dua vektor", learningObjective: "Bandingkan vektor",
    ui: { blocks: [{ type: "collapsible", title: "Model", blocks: [{ type: "scene_3d", spec: {
      defaultView: "front", points: [{ position: [0, 0, 0] }], summary: "Proyeksi",
    } }] }] },
    staticFallback: { type: "text", summary: "Proyeksi", content: "Pilih tampilan." },
  });
  if (invalid.success) throw new Error("Expected invalid scene fixture");
  const h = harness({ failure: invalid.error });
  const result = await h.call("patch_revision", { ...input(), operations: [operation] });
  expect(result).toMatchObject({ isError: true, structuredContent: {
    error: "REVISION_INPUT_INVALID",
    issues: [{ path: ["ui", "blocks", 0, "blocks", 0, "spec", "defaultView"], message: expect.stringContaining("3d") }],
    diagnostics: [{ path: "ui.blocks.0.blocks.0.spec.defaultView", reason: expect.stringContaining("2d") }],
  } });
});

test("create, review, history and restore retain distinct draft and historical identities", async () => {
  const h = harness();
  const token = bootstrap("idea");
  expect((await h.call("create_revision", { kind: "idea", bootstrapToken: token, baseImportId: "idea", expectedRevision: hash, entityIds: ["idea-1"] })).isError).not.toBe(true);
  expect((await h.call("review_revision", { kind: "idea", bootstrapToken: token, importId: "idea", expectedRevision: hash, evidence: { decision: "approved", items: [{ id: "idea-1", decision: "approved" }] } })).isError).not.toBe(true);
  expect((await h.call("list_revisions", { kind: "idea", bootstrapToken: token, importId: "idea", expectedRevision: hash })).isError).not.toBe(true);
  expect((await h.call("restore_revision", { kind: "idea", bootstrapToken: token, historicalImportId: "idea", expectedRevision: hash, currentImportId: "idea", currentRevision: nextHash })).isError).not.toBe(true);
  const restored = h.calls.find(call => call.method === "restoreRevisionDraft")!;
  expect(restored.input).toEqual({ actorId: "admin", kind: "idea", historicalImportId: "idea", expectedRevision: hash, currentImportId: "idea", currentRevision: nextHash });
  expect(h.calls.some(call => call.method === "publishRevisionRelease")).toBe(false);
});

test("service rejection cannot be relabeled as a successful revision response", async () => {
  const h = harness({ rejected: true });
  const response = await h.call("review_revision", { ...input(), evidence: { decision: "approved" } });
  expect(response.isError).toBe(true);
  expect(data(response).ok).toBe(false);
});

test("compact edits preserve the actual successor and current execution while deferring review payloads", async () => {
  const h = harness();
  const full = data(await h.call("get_edit_context", input()));
  expect(full).toHaveProperty("bundle");
  expect(full).toHaveProperty("reviewContext");
  const response = data(await h.call("patch_revision", { ...input(), operations: [operation], responseMode: "compact" }));
  expect(response).toMatchObject({ ok: true, kind: "product", importId: "draft", revision: nextHash, version: 4, stagingRunId: runId, contentScope: "none", evaluation: { review: "not_requested", readiness: "not_requested" } });
  expect(response).not.toHaveProperty("bundle");
  expect(response).not.toHaveProperty("reviewContext");
  expect(response).toHaveProperty("execution.runToken");
  const patch = h.calls.find(call => call.method === "patchRevisionDraft")!;
  expect(patch.input).toMatchObject({ responseMode: "compact", importId: "product", expectedRevision: hash });
  expect(h.calls.filter(call => call.method === "getRevisionContext")).toHaveLength(1);
  const created = data(await h.call("create_revision", { kind: "product", bootstrapToken: bootstrap("product"), baseImportId: "product", expectedRevision: hash, responseMode: "compact" }));
  expect(created.importId).toBe("draft");
  expect(created).not.toHaveProperty("bundle");
  expect(h.calls.filter(call => call.method === "getRevisionContext")).toHaveLength(1);
});

test("canonical revision issues survive the transport with a bounded, safe diagnostic", async () => {
  const h = harness({ failure: Object.assign(new Error("REVISION_ARTIFACT_INVALID"), { issues: [
    { code: "ARTICLE_PART_ID_DUPLICATE", message: "Article part IDs must be unique.", path: "entities/products.json" },
  ] }) });
  const response = data(await h.call("patch_revision", { ...input(), operations: [operation], responseMode: "compact" }));
  expect(response).toMatchObject({ ok: false, error: "REVISION_ARTIFACT_INVALID", category: "content", diagnosticCount: 1,
    diagnostics: [{ code: "ARTICLE_PART_ID_DUPLICATE", reason: "Article part IDs must be unique.", path: "entities/products.json" }],
  });
  expect(h.calls.map(call => call.method)).toEqual(["patchRevisionDraft"]);
});

test("target reads forward stable parent IDs and reject invalid selectors before service access", async () => {
  const target = { entityType: "article", entityId: "article", sectionId: "section", blockId: "block" };
  const h = harness();
  const response = data(await h.call("get_edit_context", { ...input(), target }));
  expect(response).toMatchObject({ ok: true, contentScope: "selected", selection: { target, content: { id: "block" } }, evaluation: { readiness: "not_requested" } });
  expect(response).not.toHaveProperty("bundle");
  expect(h.calls[0].input).toMatchObject({ target, expectedRevision: hash });
  for (const invalid of [{ ...target, sectionId: undefined }, { ...target, itemId: "item" }, { ...target, path: "sections[0]" }]) {
    const invalidHarness = harness();
    const failure = data(await invalidHarness.call("get_edit_context", { ...input(), target: invalid }));
    expect(failure).toMatchObject({ ok: false, error: "REVISION_INPUT_INVALID", category: "content", retryable: false });
    expect(invalidHarness.calls).toHaveLength(0);
  }
});

const legacyRequestId = "00000000-0000-4000-8000-000000000042";

function legacyPdfInput(options: { course?: string; chapter?: string; run?: string; tokenActor?: string; tokenSession?: string } = {}) {
  const bootstrapToken = bootstrap("product", options.tokenActor, options.tokenSession);
  const checked = verifyMcpExecutionBootstrap({ actorId: options.tokenActor ?? "admin", sessionId: options.tokenSession ?? "session", bootstrapToken, requiredStage: "product", expectedWorkflow: "idea_product" });
  if (checked.mode !== "verified") throw new Error("BOOTSTRAP_FIXTURE_INVALID");
  const runToken = issueMcpRunToken({
    workflow: "idea_product", runId: options.run ?? runId, bootstrap: checked.bootstrap,
    courseId: options.course ?? "artifact-course", chapterId: options.chapter ?? "chapter",
  });
  return { importId: "product", expectedRevision: hash, productId: "diktat", requestId: legacyRequestId, bootstrapToken, runToken };
}

test("legacy PDF uses exact chapter execution and the server's active admin identity, without review or publication changes", async () => {
  const h = harness({ version: 3, scopes: ["authoring:read", "authoring:stage"] });
  const request = legacyPdfInput();
  const answer = await h.call("request_legacy_diktat_pdf", request);
  expect(data(answer)).toEqual({ ok: true, requestId: legacyRequestId, outcome: "accepted", attemptId: "trusted-attempt", duplicate: false, importId: "product", productId: "diktat", revision: hash });
  expect(h.calls.map(x => x.method)).toEqual(["getRevisionContext"]);
  expect(h.calls[0].input.target).toEqual({ entityType: "diktat", entityId: "diktat" });
  expect(h.pdfRequests).toEqual([{ importId: "product", expectedRevision: hash, productId: "diktat", requestId: legacyRequestId, requestedBy: "admin", stagingRun: runId, root: "live-root" }]);
});

test("legacy PDF rejects bad actors, scopes, stale and foreign revisions, scope and missing targets without requesting the worker", async () => {
  const request = legacyPdfInput();
  const denied = [
    [harness({ version: 3, scopes: ["authoring:read"] }), request, "AUTHORING_MCP_SCOPE_REQUIRED"],
    [harness({ version: 3, inactive: true }), request, "AUTHORING_MCP_ADMIN_REQUIRED"],
    [harness({ version: 3, stale: true }), request, "REVISION_STALE_CONTEXT"],
    [harness({ version: 3, status: "published" }), request, "PRODUCT_DIKTAT_RENDER_DRAFT_REQUIRED"],
    [harness({ version: 4 }), request, "PRODUCT_V4_TRUSTED_VERIFICATION_REQUIRED"],
    [harness({ version: 3, missingTarget: true }), request, "REVISION_TARGET_NOT_FOUND"],
    [harness({ version: 3, draftLineage: false }), request, "PRODUCT_DIKTAT_SCOPE_MISMATCH"],
    [harness({ version: 3 }), legacyPdfInput({ course: "elsewhere" }), "PRODUCT_DIKTAT_SCOPE_MISMATCH"],
    [harness({ version: 3 }), legacyPdfInput({ chapter: "not-this-chapter" }), "PRODUCT_DIKTAT_SCOPE_MISMATCH"],
    [harness({ version: 3 }), legacyPdfInput({ run: "another-run" }), "PRODUCT_DIKTAT_SCOPE_MISMATCH"],
    [harness({ version: 3 }), { ...request, requestedBy: "someone-else" }, "REVISION_INPUT_INVALID"],
    [harness({ version: 3 }), { ...request, pdfEvidence: "forged" }, "REVISION_INPUT_INVALID"],
    [harness({ version: 3 }), { ...request, publish: true }, "REVISION_INPUT_INVALID"],
  ] as const;
  for (const [h, value, error] of denied) {
    const answer = await h.call("request_legacy_diktat_pdf", value);
    expect(answer.isError).toBe(true);
    expect(data(answer).error).toBe(error);
    expect(h.pdfRequests).toHaveLength(0);
  }
  for (const scope of [{ tokenSession: "other-session" }, { tokenActor: "different-actor" }]) {
    const h = harness({ version: 3 });
    const answer = await h.call("request_legacy_diktat_pdf", legacyPdfInput(scope));
    expect(answer.isError).toBe(true);
    expect(h.calls).toHaveLength(0);
    expect(h.pdfRequests).toHaveLength(0);
  }
});

test("English overlays travel through the same stable-ID patch and checksum guards", async () => {
  const translation = {
    op: "set",
    target: { entityType: "article", entityId: "article", sectionId: "section", blockId: "block" },
    field: "parts[part-1].translations.en.markdown",
    value: "Check the result.",
  };
  const h = harness();
  const patched = await h.call("patch_revision", { ...input(), operations: [translation], responseMode: "compact" });
  expect(patched.isError).toBeUndefined();
  expect(data(patched)).toMatchObject({ importId: "draft", revision: nextHash });
  expect(h.calls[0]).toMatchObject({
    method: "patchRevisionDraft",
    input: { importId: "product", expectedRevision: hash, operations: [translation] },
  });
  const stale = harness({ stale: true });
  expect(data(await stale.call("patch_revision", { ...input(), operations: [translation] }))).toMatchObject({
    ok: false,
    error: "REVISION_STALE_CONTEXT",
  });
});
