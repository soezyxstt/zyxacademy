import { expect, test } from "bun:test";
import { RetryAfterError } from "@/lib/queue/errors";
import { productBundleManifestSchema, productEntitySchema } from "@/lib/bundle/product-validator";
import { readProductVerificationObject, createProductV4VerificationService, requestProductV4LocalAttempt, type ProductV4VerificationPorts, type ProductV4VerificationSnapshot } from "@/lib/bundle/product-v4-verification-service";
import { buildProductVerificationKey } from "@/lib/storage/keys";
import { assertProductV4VerificationCurrent, deriveProductV4VerificationPlan, evaluateProductV4Verification, PRODUCT_V4_VERIFICATION_POLICY, recordProductV4VerificationReport, runProductV4Verification, type ProductV4ObservedCheck, type ProductV4VerificationResult, type ProductV4VerificationRequirement } from "@/lib/bundle/product-v4-verification";

const hash = "a".repeat(64);
const authority = { signingKey: "test-only-secret-with-at-least-32-bytes", executorId: "server-test-runner" };
const binding = { importId: "import", courseId: "course", runId: "run", revision: 1, logicChecksum: hash, rendererChecksum: hash, dependencyChecksum: hash, contractChecksum: hash, playbookChecksum: hash, fontChecksum: hash, assetChecksum: hash, printProfile: "a4", policyRevision: PRODUCT_V4_VERIFICATION_POLICY };
const manifest = productBundleManifestSchema.parse({ bundleId: "bundle", bundleType: "product", schemaVersion: "product-bundle.v4", courseId: "course", creatorId: "creator", createdAt: "2026-10-21T00:00:00.000Z", entityFiles: ["products", "dependencies"].map((entityType) => ({ entityType, path: `${entityType}.json`, checksum: hash, stableIds: [] })), bundleChecksum: hash });
const article = productEntitySchema.parse({ id: "article", productType: "article", courseId: "course", version: 1, status: "draft", ideaLinks: [{ id: "idea", version: 1, semanticHash: hash, weight: 1 }], sourceRefs: [{ sourceId: "source", version: 1, checksum: hash, excerptIds: ["excerpt"] }], schemaVersion: "article.v4", sourceHash: hash, generationHash: hash, creatorId: "creator", slug: "article", title: "Limit", visuals: [{ id: "graph", kind: "epsilon_delta_graph", label: "Limit", description: "A quadratic limit", bounds: { xMin: -2, xMax: 2, yMin: -2, yMax: 5 }, staticFallback: { type: "text", summary: "Limit", content: "Approach zero" }, limitPoint: 0, limitValue: 0, defaultEpsilon: 1, defaultDelta: 0.5, functionModel: { kind: "quadratic", a: 1, b: 0, c: 0 } }] });
const bundle = { manifest, products: [article], dependencies: [] };
const plan = () => deriveProductV4VerificationPlan({ bundle, binding });
const observe = (requirement: ProductV4VerificationRequirement): ProductV4ObservedCheck => ({ checkId: requirement.id, status: "PASS", expected: "Expected behavior", observed: "Observed behavior", artifacts: [{ id: `artifact-${requirement.id}`, mediaType: requirement.artifactType, bytes: requirement.artifactType === "image/png" ? Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") : new TextEncoder().encode(requirement.artifactType === "application/pdf" ? "%PDF-1.7\n%%EOF" : "{}") }] });

test("default logic plan has no browser, screenshot or PDF requirements", () => {
  const value = plan();
  expect(PRODUCT_V4_VERIFICATION_POLICY).toBe("product-v4-verification.v3");
  expect(value.binding.purpose).toBe("logic");
  expect(value.requirements).toHaveLength(2);
  expect(value.requirements.map(check => check.layer)).toEqual(["structure", "model"]);
  expect(value.requirements.every(check => check.artifactType === "application/json" && check.viewport === null)).toBe(true);
  expect(value.binding.rendererChecksum).toBeUndefined();
  expect(value.binding.fontChecksum).toBeUndefined();
  expect(value.binding.printProfile).toBeUndefined();
  expect(plan()).toEqual(value);
  expect(evaluateProductV4Verification(value, [], authority).ready).toBe(false);
});

test("eight visuals require nine cheap logic checks; final PDF is a separate explicit purpose", () => {
  if (article.productType !== "article") throw new Error("ARTICLE_FIXTURE_REQUIRED");
  const chapter = productEntitySchema.parse({ ...article, visuals: Array.from({ length: 8 }, (_, index) => ({ ...article.visuals![0], id: `graph-${index}` })) });
  const diktat = productEntitySchema.parse({ id: "diktat", productType: "diktat", courseId: article.courseId, version: 1, status: "draft", ideaLinks: article.ideaLinks, sourceRefs: article.sourceRefs, schemaVersion: "diktat.v4", sourceHash: hash, generationHash: hash, creatorId: "creator", title: "Summary", contentMarkdown: "Summary", sourceArticleId: article.id, sourceArticleVersion: 1, sourceArticleHash: hash });
  const fixture = { ...bundle, products: [chapter, diktat] };
  const logic = deriveProductV4VerificationPlan({ bundle: fixture, binding });
  expect(logic.requirements).toHaveLength(9);
  expect(logic.requirements.filter(check => check.layer === "model")).toHaveLength(8);
  expect(logic.requirements.filter(check => check.layer === "web" || check.layer === "print")).toHaveLength(0);
  const pdf = deriveProductV4VerificationPlan({ bundle: fixture, binding: { ...binding, purpose: "pdf" } });
  expect(pdf.requirements).toHaveLength(10);
  expect(pdf.requirements.filter(check => check.layer === "print").map(({ state, viewport, artifactType }) => ({ state, viewport, artifactType }))).toEqual([
    { state: "pdf-fonts-assets-lineage-and-pages", viewport: null, artifactType: "application/pdf" },
  ]);
  expect(pdf.requirements.some(check => check.artifactType === "image/png")).toBe(false);
  expect(pdf.contentHash).toBe(logic.contentHash);
  expect(pdf.planHash).not.toBe(logic.planHash);
});

test("browser version, fonts and print changes cannot change a logic plan", () => {
  const changed = deriveProductV4VerificationPlan({ bundle, binding: { ...binding, rendererChecksum: "b".repeat(64), fontChecksum: "c".repeat(64), printProfile: "another", browserProvider: "steel", browserVersion: "1.2.3.4" } });
  expect(changed).toEqual(plan());
  const { logicChecksum: _logic, ...missing } = binding;
  expect(() => deriveProductV4VerificationPlan({ bundle, binding: missing })).toThrow("LOGIC_FINGERPRINT_REQUIRED");
});

test("previous policy receipts cannot satisfy the v3 plan", async () => {
  const previous = deriveProductV4VerificationPlan({ bundle, binding: { ...binding, policyRevision: "product-v4-verification.v2" } });
  const receipt = await runProductV4Verification(previous, authority, async requirement => observe(requirement));
  expect(evaluateProductV4Verification(plan(), [receipt], authority).ready).toBe(false);
  expect(() => assertProductV4VerificationCurrent(previous, plan())).toThrow("CONFLICT");
});

test("only application-executed checks can produce a trusted passing receipt", async () => {
  const value = plan();
  const receipt = await runProductV4Verification(value, authority, async (requirement) => observe(requirement));
  expect(evaluateProductV4Verification(value, [receipt], authority)).toEqual({ ready: true, missingCheckIds: [], invalidReceiptCount: 0 });
  const local = recordProductV4VerificationReport(value, value.requirements.map(observe), authority);
  expect(local.origin).toBe("local_runner_reported");
  expect(evaluateProductV4Verification(value, [local], authority).ready).toBe(false);
  expect(evaluateProductV4Verification(value, [{ ...local, origin: "server_observed" }], authority).invalidReceiptCount).toBe(1);
});

test("rejects forged, modified, unknown, duplicate and wrong-scope evidence", async () => {
  const value = plan();
  const receipt = await runProductV4Verification(value, authority, async (requirement) => observe(requirement));
  expect(evaluateProductV4Verification(value, [{ ...receipt, signature: "0".repeat(64) }], authority).ready).toBe(false);
  expect(evaluateProductV4Verification(value, [receipt], { ...authority, executorId: "another-runner" }).ready).toBe(false);
  const edited = structuredClone(receipt);
  edited.results[0].artifacts[0].checksum = "b".repeat(64);
  expect(evaluateProductV4Verification(value, [edited], authority).ready).toBe(false);
  expect(() => deriveProductV4VerificationPlan({ bundle, binding: { ...binding, courseId: "another-course" } })).toThrow("SCOPE_MISMATCH");
  expect(() => recordProductV4VerificationReport(value, [observe(value.requirements[0]), observe(value.requirements[0])], authority)).toThrow("CHECK_INVALID");
  expect(() => recordProductV4VerificationReport(value, [{ ...observe(value.requirements[0]), checkId: "b".repeat(64) }], authority)).toThrow("CHECK_INVALID");
});

test("missing artifacts, failed checks, and partial reports cannot satisfy the matrix", async () => {
  const value = plan();
  for (const mutation of ["artifact", "fail", "not-tested"] as const) {
    const receipt = await runProductV4Verification(value, authority, async (requirement) => {
      const result = observe(requirement);
      if (requirement.id === value.requirements[0].id) {
        if (mutation === "artifact") result.artifacts = [];
        else result.status = mutation === "fail" ? "FAIL" : "NOT_TESTED";
      }
      return result;
    });
    expect(evaluateProductV4Verification(value, [receipt], authority).missingCheckIds).toEqual(value.requirements.filter(requirement => requirement.layer !== "model").map(requirement => requirement.id));
  }
  const subset = recordProductV4VerificationReport(value, [observe(value.requirements[0])], authority);
  expect(evaluateProductV4Verification(value, [subset], authority).missingCheckIds.length).toBe(value.requirements.length);
});

test("content, source, Idea, scope and runtime changes invalidate old evidence and publication snapshots", async () => {
  const value = plan();
  const receipt = await runProductV4Verification(value, authority, async (requirement) => observe(requirement));
  for (const field of ["logicChecksum", "dependencyChecksum", "contractChecksum", "playbookChecksum", "assetChecksum"] as const) {
    const changed = deriveProductV4VerificationPlan({ bundle, binding: { ...binding, [field]: "b".repeat(64) } });
    expect(evaluateProductV4Verification(changed, [receipt], authority).ready).toBe(false);
    expect(() => assertProductV4VerificationCurrent(value, changed)).toThrow("CONFLICT");
  }
  const changed = structuredClone(bundle);
  changed.products[0].sourceRefs[0].checksum = "b".repeat(64);
  changed.products[0].ideaLinks[0].semanticHash = "b".repeat(64);
  const changedPlan = deriveProductV4VerificationPlan({ bundle: changed, binding });
  expect(evaluateProductV4Verification(changedPlan, [receipt], authority).ready).toBe(false);
  expect(() => assertProductV4VerificationCurrent(value, changedPlan)).toThrow("CONFLICT");
  const tamperedPlan = structuredClone(value);
  tamperedPlan.requirements = [];
  expect(() => evaluateProductV4Verification(tamperedPlan, [receipt], authority)).toThrow("PLAN_INVALID");
});

test("executor cannot swap check identity or pass NA to remove an obligation", async () => {
  const value = plan();
  await expect(runProductV4Verification(value, authority, async (requirement) => ({ ...observe(requirement), checkId: "b".repeat(64) }))).rejects.toThrow("CHECK_INVALID");
  const receipt = await runProductV4Verification(value, authority, async (requirement) => observe(requirement));
  expect(evaluateProductV4Verification(value, [{ ...receipt, results: [{ ...receipt.results[0], status: "NOT_APPLICABLE" }] }], authority).ready).toBe(false);
});

function serviceFixture(withPrint = false) {
  const diktat = withPrint ? productEntitySchema.parse({ id: "diktat", productType: "diktat", courseId: article.courseId, version: 1, status: "draft", ideaLinks: article.ideaLinks, sourceRefs: article.sourceRefs, schemaVersion: "diktat.v4", sourceHash: hash, generationHash: hash, creatorId: "creator", title: "Summary", contentMarkdown: "Summary" }) : null;
  const fixtureBundle = diktat ? { ...bundle, products: [diktat] } : bundle;
  const objects = new Map<string, Uint8Array>();
  const mutable: { snapshot: ProductV4VerificationSnapshot; allowAttach: boolean; executeCount: number; enqueueCount: number; mutateDuringExecution: boolean; reportedStatus: ProductV4ObservedCheck["status"]; enqueueFails: boolean; changeAttemptDuringExecution: boolean } = { snapshot: { importId: "import", checksum: hash, sourceUriOrKey: "bundle.zip", stagingAuditId: "stage-a", stagingRunId: "run", importState: { bundleType: "product", bundleId: "bundle", courseId: "course", version: 4, status: "draft", validationReport: {} }, binding: { ...binding, purpose: withPrint ? "pdf" : "logic" }, bundle: fixtureBundle }, allowAttach: true, executeCount: 0, enqueueCount: 0, mutateDuringExecution: false, reportedStatus: "PASS", enqueueFails: false, changeAttemptDuringExecution: false };
  const ports: ProductV4VerificationPorts = {
    async load() { return mutable.snapshot; },
    async read(key) { return objects.get(key) ?? null; },
    async write(key, bytes) { objects.set(key, bytes); },
    async enqueue() { mutable.enqueueCount++; if (mutable.enqueueFails) throw new Error("QUEUE_UNAVAILABLE"); },
    async attach(_snapshot, planHash, attemptId, expectedAttemptId) {
      if (!mutable.allowAttach || (mutable.snapshot.verificationAttemptId ?? null) !== expectedAttemptId) return false;
      mutable.snapshot = { ...mutable.snapshot, verificationAttemptId: attemptId, verificationPlanHash: planHash };
      return true;
    },
    async persistPdfEvidence({ plan, attemptId, receipt }) {
      mutable.snapshot = { ...mutable.snapshot, pdfEvidenceAttachment: { planHash: plan.planHash, attemptId, receiptSignature: receipt.signature } };
    },
    async hasPdfEvidence() { return true; },
    async execute({ requirement }) {
      mutable.executeCount++;
      if (mutable.mutateDuringExecution) mutable.snapshot = { ...mutable.snapshot, binding: { ...binding, revision: 2 } };
      if (mutable.changeAttemptDuringExecution) mutable.snapshot = { ...mutable.snapshot, verificationAttemptId: "00000000-0000-4000-8000-000000000000" };
      const result = observe(requirement);
      if (requirement.layer === "print") {
        result.pageCount = 1;
        if (requirement.artifactType === "image/png") result.artifacts[0].pageNumber = 1;
      }
      return { ...result, status: mutable.reportedStatus };
    },
    authority: () => authority,
  };
  return { service: createProductV4VerificationService(ports), mutable, objects, ports };
}

test("local attempt starts without a prior job, reuses a completed result and retries failures only on request", async () => {
  const { service, mutable, ports } = serviceFixture(true);
  mutable.snapshot = { ...mutable.snapshot, binding: { ...binding, purpose: "pdf", browserProvider: "local_playwright", browserVersion: "1.2.3.4" } };
  ports.enqueue = async () => {};
  const scope = { importId: "import", runId: "run", expectedChecksum: hash };
  await expect(requestProductV4LocalAttempt(service, { ...scope, expectedChecksum: "b".repeat(64) })).rejects.toThrow("EXACT_DRAFT_REQUIRED");
  const first = await requestProductV4LocalAttempt(service, scope);
  expect(first.state.status).toBe("pending");
  expect(mutable.enqueueCount).toBe(0);
  expect((await requestProductV4LocalAttempt(service, scope)).attemptId).toBe(first.attemptId);
  mutable.reportedStatus = "FAIL";
  const failed = await service.process({ importId: scope.importId, runId: scope.runId, planHash: first.plan.planHash, attemptId: first.attemptId });
  expect(failed.evaluation.ready).toBe(false);
  expect((await requestProductV4LocalAttempt(service, scope)).attemptId).toBe(first.attemptId);
  const retried = await requestProductV4LocalAttempt(service, { ...scope, retry: true });
  expect(retried.attemptId).not.toBe(first.attemptId);
  mutable.reportedStatus = "PASS";
  const completed = await service.process({ importId: scope.importId, runId: scope.runId, planHash: retried.plan.planHash, attemptId: retried.attemptId });
  expect(completed.evaluation.ready).toBe(true);
  expect((await requestProductV4LocalAttempt(service, { ...scope, retry: true })).attemptId).toBe(retried.attemptId);
  expect(mutable.enqueueCount).toBe(0);
});

test("persisted job only becomes ready after actual execution and intact artifact readback", async () => {
  const { service, mutable, objects } = serviceFixture();
  const before = await service.readiness("import", "run");
  expect(before.jobId).toBeNull();
  expect(before).toMatchObject({ state: { status: "not_started", reason: "no_current_attempt" }, nextAction: { kind: "request_verification", expectedContentHash: before.plan.contentHash, expectedPlanHash: before.plan.planHash } });
  expect(objects.size).toBe(0);
  await expect(service.get({ importId: "import", runId: "run", planHash: before.plan.planHash })).rejects.toThrow("JOB_NOT_FOUND");
  const requested = await service.request({ importId: "import", runId: "run" });
  expect(requested.evaluation.ready).toBe(false);
  expect(mutable.executeCount).toBe(0);
  const input = { importId: "import", runId: "run", planHash: requested.jobId };
  const result = await service.process(input);
  expect(result.evaluation.ready).toBe(true);
  expect(mutable.executeCount).toBe(2);
  await service.get(input);
  await service.process(input);
  expect(mutable.executeCount).toBe(2);
  const artifact = result.receipt.results[0].artifacts[0];
  objects.set(buildProductVerificationKey(input.planHash, artifact.id), new TextEncoder().encode("changed bytes"));
  expect(await service.get(input)).toMatchObject({ state: { status: "failed", failureCode: "PRODUCT_V4_VERIFICATION_ARTIFACT_MISSING_OR_CHANGED" }, evaluation: { ready: false } });
});

test("a mismatched purpose cannot start, read, process or cancel another purpose", async () => {
  const { service, mutable } = serviceFixture();
  await expect(service.request({ importId: "import", runId: "run", purpose: "pdf" })).rejects.toThrow("PURPOSE_INVALID");
  expect(mutable.enqueueCount).toBe(0);
  const started = await service.request({ importId: "import", runId: "run", purpose: "logic" });
  const wrong = { importId: "import", runId: "run", planHash: started.plan.planHash, attemptId: started.attemptId, purpose: "pdf" as const };
  await expect(service.get({ importId: wrong.importId, runId: wrong.runId, planHash: wrong.planHash, purpose: wrong.purpose })).rejects.toThrow("CONFLICT");
  await expect(service.process(wrong)).rejects.toThrow("CONFLICT");
  await expect(service.cancel(wrong)).rejects.toThrow("ATTEMPT_STALE");
  await service.fail(wrong);
  expect((await service.get({ importId: wrong.importId, runId: wrong.runId, planHash: wrong.planHash })).state.status).toBe("pending");
});

test("Article-only PDF request exits before writing an attempt or enqueuing work", async () => {
  const { service, mutable, objects } = serviceFixture();
  mutable.snapshot = { ...mutable.snapshot, binding: { ...binding, purpose: "pdf" } };
  await expect(service.request({ importId: "import", runId: "run", purpose: "pdf" })).rejects.toThrow("PDF_NOT_REQUIRED");
  expect(mutable.enqueueCount).toBe(0);
  expect(objects.size).toBe(0);
  expect(mutable.snapshot.verificationAttemptId).toBeUndefined();
});

test("a changed current plan has no active job until an explicit verification request", async () => {
  const { service, mutable } = serviceFixture();
  const old = await service.request({ importId: "import", runId: "run" });
  mutable.snapshot = { ...mutable.snapshot, binding: { ...mutable.snapshot.binding, logicChecksum: "b".repeat(64) } };
  const current = await service.readiness("import", "run");
  expect(current).toMatchObject({ jobId: null, receipt: null, state: { status: "not_started", reason: "plan_changed" } });
  expect(current.plan.planHash).not.toBe(old.plan.planHash);
  expect(mutable.enqueueCount).toBe(1);
  const next = await service.request({ importId: "import", runId: "run", expectedPlanHash: current.plan.planHash });
  expect(next.state.status).toBe("pending");
  expect(next.attemptId).not.toBe(old.attemptId);
  expect(mutable.enqueueCount).toBe(2);
});

test("cancellation revokes the exact attempt and permits an explicit fresh retry", async () => {
  const { service, mutable } = serviceFixture();
  const first = await service.request({ importId: "import", runId: "run" });
  const input = { importId: "import", runId: "run", planHash: first.plan.planHash, attemptId: first.attemptId };
  const cancelled = await service.cancel(input);
  expect(cancelled.state.status).toBe("cancelled");
  expect(cancelled.attemptId).not.toBe(first.attemptId);
  expect(cancelled.evaluation.ready).toBe(false);
  expect(mutable.enqueueCount).toBe(1);
  await expect(service.process(input)).rejects.toThrow("ATTEMPT_STALE");
  const next = await service.request({ importId: "import", runId: "run", retry: true });
  expect(next.attemptId).not.toBe(cancelled.attemptId);
  expect(mutable.enqueueCount).toBe(2);
  const complete = await service.process({ ...input, attemptId: next.attemptId });
  expect(complete.evaluation.ready).toBe(true);
  await expect(service.cancel({ ...input, attemptId: next.attemptId })).rejects.toThrow("CANCEL_NOT_ALLOWED");
});

test("a concurrent worker cannot attach its receipt after cancellation revokes its identity", async () => {
  const { service, ports, mutable } = serviceFixture();
  const first = await service.request({ importId: "import", runId: "run" });
  const input = { importId: "import", runId: "run", planHash: first.plan.planHash, attemptId: first.attemptId };
  ports.execute = async ({ requirement }) => {
    const cancelled = await service.cancel(input);
    expect(cancelled.state.status).toBe("cancelled");
    return observe(requirement);
  };
  await expect(service.process(input)).rejects.toThrow("ATTEMPT_STALE");
  expect((await service.get({ importId: "import", runId: "run", planHash: first.plan.planHash })).state.status).toBe("cancelled");
  expect(mutable.snapshot.pdfEvidenceAttachment).toBeUndefined();
});

for (const local of [false, true]) test(`${local ? "local" : "hosted"} artifact damage is retryable within the current run without swallowing storage errors`, async () => {
  const { service, mutable, objects, ports } = serviceFixture(local);
  if (local) mutable.snapshot = { ...mutable.snapshot, binding: { ...binding, purpose: "pdf", browserProvider: "local_playwright", browserVersion: "1.2.3.4" } };
  const scope = { importId: "import", runId: "run", expectedChecksum: hash };
  const request = (retry = false) => local ? requestProductV4LocalAttempt(service, { ...scope, retry }) : service.request({ importId: scope.importId, runId: scope.runId, retry });
  for (const missing of [true, false]) {
    const started = await request();
    const completed = await service.process({ importId: scope.importId, runId: scope.runId, planHash: started.plan.planHash, attemptId: started.attemptId });
    const key = buildProductVerificationKey(completed.plan.planHash, completed.receipt.results[0].artifacts[0].id);
    if (missing) objects.delete(key); else objects.set(key, new Uint8Array([0]));
    expect((await service.readiness(scope.importId, scope.runId)).state.status).toBe("failed");
    const read = ports.read;
    const failure = new Error("STORAGE_DENIED");
    ports.read = async selected => { if (selected === key) throw failure; return read(selected); };
    await expect(request(true)).rejects.toBe(failure);
    ports.read = read;
    const retried = await request(true);
    expect(retried.attemptId).not.toBe(started.attemptId);
    expect(retried.stagingAuditId).toBe("stage-a");
    expect((await service.process({ importId: scope.importId, runId: scope.runId, planHash: retried.plan.planHash, attemptId: retried.attemptId })).evaluation.ready).toBe(true);
  }
});

test("scoped MCP retry replaces a damaged completed attempt in the same bound run", async () => {
  const [{ McpServer }, { Client }, { InMemoryTransport }, { registerProductV4Tools }, { issueMcpBootstrapToken, readMcpRunToken }, { issueBoundMcpRunToken }] = await Promise.all([
    import("@modelcontextprotocol/sdk/server/mcp.js"), import("@modelcontextprotocol/sdk/client/index.js"), import("@modelcontextprotocol/sdk/inMemory.js"), import("@/lib/authoring/mcp-v4-tools"), import("@/lib/authoring/mcp-workflows"), import("../helpers/mcp-run"),
  ]);
  const bootstrapToken = issueMcpBootstrapToken({ actorId: "actor", sessionId: "session", stage: "product", clientCapabilities: { independentSubagents: true, localArtifactFiles: true, pdfRendering: true } });
  const runToken = issueBoundMcpRunToken({ workflow: "idea_product", courseId: "course", chapterId: "chapter" }, bootstrapToken);
  const runId = readMcpRunToken(runToken).runId;
  const { service, mutable, objects } = serviceFixture();
  mutable.snapshot = { ...mutable.snapshot, stagingRunId: runId, binding: { ...binding, runId } };
  const server = new McpServer({ name: "artifact-recovery", version: "1" });
  registerProductV4Tools(server, { actorId: "actor", userId: "actor", sessionId: "session", authMethod: "session", scopes: ["authoring:read", "authoring:stage"] }, {
    getImport: async () => ({ courseId: "course" }) as never, courseAliases: async () => new Set(["course"]), assertStagingScope: async () => {},
    readiness: (id, run) => service.readiness(id, run), request: input => service.request(input),
  });
  const client = new Client({ name: "artifact-recovery", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    for (const missing of ["artifact", "manifest", "state"]) {
    const started = await service.request({ importId: "import", runId });
    const completed = await service.process({ importId: "import", runId, planHash: started.plan.planHash, attemptId: started.attemptId });
    objects.delete(buildProductVerificationKey(completed.plan.planHash, missing === "artifact" ? completed.receipt.results[0].artifacts[0].id : `${missing}-${completed.attemptId}.json`));
    const response = await client.callTool({ name: "authoring.verify_product_bundle", arguments: { runToken, bootstrapToken, importId: "import", expectedContentHash: completed.plan.contentHash, retry: true } });
    expect(response.isError).toBeUndefined();
    const result = response.structuredContent as { ok: boolean; result: { attemptId: string; state: { status: string } } };
    expect(result.ok).toBe(true);
    expect(result.result.attemptId).not.toBe(completed.attemptId);
    expect(result.result.state.status).toBe("pending");
    expect(mutable.snapshot.stagingRunId).toBe(runId);
    }
  } finally { await client.close(); await server.close(); }
});

test("verification reads directly and only treats storage not-found errors as absent", async () => {
  const bytes = new Uint8Array([1, 2]);
  expect(await readProductVerificationObject({ download: async () => bytes }, "key")).toBe(bytes);
  for (const code of [404, 403, 500]) {
    const failure = new Error("Storage request failed", { cause: { name: "NoSuchKey", $metadata: { httpStatusCode: code } } });
    const provider = { download: async () => { throw failure; } };
    if (code === 404) expect(await readProductVerificationObject(provider, "key")).toBeNull();
    else await expect(readProductVerificationObject(provider, "key")).rejects.toBe(failure);
  }
});

test("transient missing state retries without inventing an expired lease, persistent absence fails closed", async () => {
  const { service, ports } = serviceFixture();
  const requested = await service.request({ importId: "import", runId: "run" });
  const read = ports.read;
  let missingReads = 1;
  ports.read = async key => key.includes("/state-") && missingReads-- > 0 ? null : read(key);
  const input = { importId: "import", runId: "run", planHash: requested.jobId };
  expect((await service.get(input)).state.status).toBe("pending");
  ports.read = async key => key.includes("/state-") ? null : read(key);
  expect(await service.get(input)).toMatchObject({ state: { status: "failed", failureCode: "PRODUCT_V4_VERIFICATION_METADATA_MISSING" }, evaluation: { ready: false } });
});

for (const local of [false, true]) for (const missing of ["manifest", "state", "both"]) test(`${local ? "local" : "hosted"} explicit retry recovers absent ${missing} metadata in the same staging identity`, async () => {
  const { service, mutable, objects, ports } = serviceFixture(local);
  if (local) mutable.snapshot = { ...mutable.snapshot, binding: { ...binding, purpose: "pdf", browserProvider: "local_playwright", browserVersion: "1.2.3.4" } };
  const scope = { importId: "import", runId: "run", expectedChecksum: hash };
  const request = (retry = false) => local ? requestProductV4LocalAttempt(service, { ...scope, retry }) : service.request({ importId: scope.importId, runId: scope.runId, retry });
  const started = await request();
  for (const part of ["manifest", "state"]) if (missing === part || missing === "both") objects.delete(buildProductVerificationKey(started.plan.planHash, `${part}-${started.attemptId}.json`));
  expect(await service.readiness(scope.importId, scope.runId)).toMatchObject({ state: { status: "failed", failureCode: "PRODUCT_V4_VERIFICATION_METADATA_MISSING" }, evaluation: { ready: false } });
  expect((await request()).attemptId).toBe(started.attemptId);
  const read = ports.read;
  ports.read = async key => { if (key.includes(`${missing === "state" ? "state" : "manifest"}-${started.attemptId}`)) throw new Error("STORAGE_OFFLINE"); return read(key); };
  await expect(request(true)).rejects.toThrow("STORAGE_OFFLINE");
  ports.read = read;
  const retried = await request(true);
  expect(retried.attemptId).not.toBe(started.attemptId);
  expect(retried.stagingAuditId).toBe("stage-a");
  expect((await service.process({ importId: scope.importId, runId: scope.runId, planHash: retried.plan.planHash, attemptId: retried.attemptId })).evaluation.ready).toBe(true);
});

test("invalid metadata can be explicitly replaced, while valid foreign identities remain conflicts", async () => {
  for (const part of ["manifest", "state", "receipt"]) {
    const { service, objects } = serviceFixture();
    const started = await service.request({ importId: "import", runId: "run" });
    await service.process({ importId: "import", runId: "run", planHash: started.plan.planHash, attemptId: started.attemptId });
    objects.set(buildProductVerificationKey(started.plan.planHash, `${part}-${started.attemptId}.json`), new TextEncoder().encode("invalid JSON"));
    expect(await service.readiness("import", "run")).toMatchObject({ state: { status: "failed", failureCode: "PRODUCT_V4_VERIFICATION_METADATA_INVALID" }, evaluation: { ready: false } });
    expect((await service.request({ importId: "import", runId: "run", retry: true })).attemptId).not.toBe(started.attemptId);
  }
  const { service, objects } = serviceFixture();
  const started = await service.request({ importId: "import", runId: "run" });
  const key = buildProductVerificationKey(started.plan.planHash, `manifest-${started.attemptId}.json`);
  const job = JSON.parse(new TextDecoder().decode(objects.get(key)));
  objects.set(key, new TextEncoder().encode(JSON.stringify({ ...job, runId: "foreign-run" })));
  await expect(service.request({ importId: "import", runId: "run", retry: true })).rejects.toThrow("SCOPE_MISMATCH");
  objects.set(key, new TextEncoder().encode(JSON.stringify(job)));
  const stateKey = buildProductVerificationKey(started.plan.planHash, `state-${started.attemptId}.json`);
  objects.set(stateKey, new TextEncoder().encode(JSON.stringify({ attemptId: "00000000-0000-4000-8000-000000000099", status: "pending" })));
  await expect(service.request({ importId: "import", runId: "run", retry: true })).rejects.toThrow("ATTEMPT_STALE");
  const transport = serviceFixture();
  const pending = await transport.service.request({ importId: "import", runId: "run" });
  const failure = new SyntaxError("Provider response could not be decoded");
  transport.ports.read = async () => { throw failure; };
  await expect(transport.service.request({ importId: "import", runId: "run", retry: true })).rejects.toBe(failure);
  expect(transport.mutable.snapshot.verificationAttemptId).toBe(pending.attemptId);
});

test("interrupted verification resumes memoized checks and reports bounded progress", async () => {
  const { service, mutable, objects } = serviceFixture();
  const requested = await service.request({ importId: "import", runId: "run" });
  const input = { importId: "import", runId: "run", planHash: requested.jobId };
  const saved = new Map<string, unknown>();
  let interrupt = true;
  const checkpoint = async <T>(id: string, execute: () => Promise<T>): Promise<T> => {
    if (saved.has(id)) return saved.get(id) as T;
    if (interrupt && saved.size === 3) throw new Error("WORKER_INTERRUPTED");
    const value = await execute();
    if (id.startsWith("verify-")) expect(((value as ProductV4VerificationResult).artifacts[0] as unknown as { bytes?: unknown }).bytes).toBeUndefined();
    saved.set(id, value);
    return value;
  };
  await expect(service.process(input, checkpoint)).rejects.toThrow("WORKER_INTERRUPTED");
  expect(mutable.executeCount).toBe(2);
  interrupt = false;
  const result = await service.process(input, checkpoint);
  expect(result.evaluation.ready).toBe(true);
  expect(mutable.executeCount).toBe(result.plan.requirements.length);
  expect(result.state.completedChecks).toBe(result.plan.requirements.length);
  const key = buildProductVerificationKey(input.planHash, `state-${result.attemptId}.json`);
  objects.set(key, new TextEncoder().encode(JSON.stringify({ attemptId: result.attemptId, status: "running", updatedAt: Date.now() - 21 * 60_000 })));
  expect((await service.get(input)).state.failureCode).toBe("PRODUCT_V4_VERIFICATION_LEASE_EXPIRED");
  const retry = await service.request({ ...input, retry: true });
  expect(retry.attemptId).not.toBe(result.attemptId);
  await service.fail({ ...input, attemptId: result.attemptId });
  expect((await service.get(input)).state.status).toBe("pending");
  await service.fail({ ...input, attemptId: retry.attemptId });
  expect((await service.get(input)).state.failureCode).toBe("PRODUCT_V4_VERIFICATION_WORKER_FAILED");
});

test("step discovery performs no storage or database IO outside checkpoints", async () => {
  const { service, ports } = serviceFixture();
  const requested = await service.request({ importId: "import", runId: "run" });
  let insideCheckpoint = false;
  const original = { ...ports };
  ports.load = (...args) => { expect(insideCheckpoint).toBe(true); return original.load(...args); };
  ports.read = (...args) => { expect(insideCheckpoint).toBe(true); return original.read(...args); };
  ports.write = (...args) => { expect(insideCheckpoint).toBe(true); return original.write(...args); };
  ports.attach = (...args) => { expect(insideCheckpoint).toBe(true); return original.attach(...args); };
  ports.execute = (...args) => { expect(insideCheckpoint).toBe(true); return original.execute(...args); };
  const checkpoint = async <T>(_id: string, execute: () => Promise<T>): Promise<T> => {
    insideCheckpoint = true;
    try { return await execute(); }
    finally { insideCheckpoint = false; }
  };
  const result = await service.process({ importId: "import", runId: "run", planHash: requested.jobId }, checkpoint);
  expect(result.evaluation.ready).toBe(true);
});

test("terminal browser failures retain actionable codes through the failure callback", async () => {
  for (const code of ["VERIFICATION_BROWSER_DAILY_QUOTA_EXCEEDED", "VERIFICATION_STEEL_ACQUIRE_CREDITS_EXHAUSTED", "VERIFICATION_STEEL_ACQUIRE_ACCESS_DENIED", "VERIFICATION_STEEL_CONNECT_FAILED", "VERIFICATION_STEEL_RELEASE_RESPONSE_INVALID"]) {
    const { service, ports } = serviceFixture();
    const requested = await service.request({ importId: "import", runId: "run" });
    ports.execute = async () => { throw new Error(code); };
    const input = { importId: "import", runId: "run", planHash: requested.jobId, attemptId: requested.attemptId };
    await expect(service.process(input)).rejects.toThrow(code);
    await service.fail(input);
    const result = await service.get({ importId: "import", runId: "run", planHash: requested.jobId });
    expect(result.state.failureCode).toBe(code);
    expect(result.state.completedChecks).toBe(0);
    expect(result.evaluation.ready).toBe(false);
  }
});

test("provider backoff survives a 20-minute lease window and never implies readiness", async () => {
  const { service, ports, objects } = serviceFixture();
  const requested = await service.request({ importId: "import", runId: "run" });
  ports.execute = async () => { throw new RetryAfterError("VERIFICATION_BROWSER_RATE_LIMITED", 17 * 60 * 60_000); };
  const input = { importId: "import", runId: "run", planHash: requested.jobId };
  await expect(service.process(input)).rejects.toThrow("VERIFICATION_BROWSER_RATE_LIMITED");
  const waiting = await service.get(input);
  expect(waiting.state.status).toBe("pending");
  expect(waiting.state.retryAt).toBeGreaterThan(Date.now());
  expect(waiting.evaluation.ready).toBe(false);
  const key = buildProductVerificationKey(input.planHash, `state-${requested.attemptId}.json`);
  objects.set(key, new TextEncoder().encode(JSON.stringify({ ...waiting.state, updatedAt: Date.now() - 21 * 60_000 })));
  expect((await service.get(input)).state.status).toBe("pending");
  await expect(service.request({ ...input, retry: true })).rejects.toThrow("RETRY_NOT_ALLOWED");
  objects.set(key, new TextEncoder().encode(JSON.stringify({ ...waiting.state, updatedAt: Date.now() - 30 * 60_000, retryAt: Date.now() - 21 * 60_000 })));
  expect((await service.get(input)).state.failureCode).toBe("PRODUCT_V4_VERIFICATION_LEASE_EXPIRED");
});

test("logic execution never requests a browser or creates image artifacts", async () => {
  const { service, ports } = serviceFixture();
  const execute = ports.execute;
  ports.execute = async input => {
    expect(["structure", "model"]).toContain(input.requirement.layer);
    expect(input.captureOffset).toBeUndefined();
    expect(input.captureLimit).toBeUndefined();
    return execute(input);
  };
  const requested = await service.request({ importId: "import", runId: "run" });
  const result = await service.process({ importId: "import", runId: "run", planHash: requested.jobId });
  expect(result.evaluation.ready).toBe(true);
  expect(result.receipt.results).toHaveLength(2);
  expect(result.receipt.results.flatMap((check: ProductV4VerificationResult) => check.artifacts).every((artifact: ProductV4VerificationResult["artifacts"][number]) => artifact.mediaType === "application/json")).toBe(true);
});

test("concurrent edits and failed conditional attachment cannot mark a receipt complete", async () => {
  const fixture = serviceFixture();
  const request = await fixture.service.request({ importId: "import", runId: "run" });
  fixture.mutable.mutateDuringExecution = true;
  await expect(fixture.service.process({ importId: "import", runId: "run", planHash: request.jobId })).rejects.toThrow("CONFLICT");
  expect([...fixture.objects.keys()].some((key) => key.includes("/receipt-"))).toBe(false);
  const other = serviceFixture();
  other.mutable.allowAttach = false;
  await expect(other.service.request({ importId: "import", runId: "run" })).rejects.toThrow("CONFLICT");
});

test("conflicting execution attempts cannot be combined into readiness", async () => {
  const value = plan();
  const passed = await runProductV4Verification(value, authority, async (requirement) => observe(requirement));
  const failed = await runProductV4Verification(value, authority, async (requirement) => ({ ...observe(requirement), status: "FAIL" }));
  expect(evaluateProductV4Verification(value, [passed, failed], authority).ready).toBe(false);
  expect(evaluateProductV4Verification(value, [passed, passed], authority).ready).toBe(false);
});

test("PDF completion needs exact PDF evidence and page count, without page images", async () => {
  const { service, ports } = serviceFixture(true);
  const current = await service.current("import", "run");
  const value = current.plan;
  expect(value.binding.purpose).toBe("pdf");
  const missing = await runProductV4Verification(value, authority, async requirement => observe(requirement));
  expect(evaluateProductV4Verification(value, [missing], authority).ready).toBe(false);
  const complete = await runProductV4Verification(value, authority, async requirement => {
    const result = observe(requirement);
    if (requirement.artifactType === "application/pdf") result.pageCount = 2;
    return result;
  });
  expect(evaluateProductV4Verification(value, [complete], authority).ready).toBe(true);
  expect(complete.results.flatMap(check => check.artifacts).some(artifact => artifact.mediaType === "image/png")).toBe(false);
  const requirement = value.requirements.find(check => check.artifactType === "application/pdf")!;
  const invalid = observe(requirement);
  invalid.artifacts[0].bytes = new TextEncoder().encode('{"status":"PASS"}');
  expect(() => recordProductV4VerificationReport(value, [invalid], authority)).toThrow("ARTIFACT_INVALID");
  let pdfCalls = 0;
  const execute = ports.execute;
  ports.execute = async input => { if (input.requirement.layer === "print") pdfCalls++; return execute(input); };
  const started = await service.request({ importId: "import", runId: "run" });
  await service.process({ importId: "import", runId: "run", planHash: started.plan.planHash });
  const repeated = await service.request({ importId: "import", runId: "run" });
  expect(repeated.attemptId).toBe(started.attemptId);
  expect(repeated.evaluation.ready).toBe(true);
  expect(pdfCalls).toBe(1);
});

test("server-only staging metadata does not change the canonical verification plan", () => {
  const staged = { ...bundle, files: new Map([["products.json", new Uint8Array([1])]]), checksum: hash, publicationBlocked: true, issues: [{ code: "DRAFT_ONLY" }] };
  expect(deriveProductV4VerificationPlan({ bundle: staged, binding })).toEqual(plan());
});

test("explicit retry recovers NOT_TESTED or FAIL without changing content or reusing an attempt", async () => {
  for (const initialStatus of ["NOT_TESTED", "FAIL"] as const) {
    const { service, mutable, objects } = serviceFixture();
    mutable.reportedStatus = initialStatus;
    const first = await service.request({ importId: "import", runId: "run" });
    const input = { importId: "import", runId: "run", planHash: first.jobId, attemptId: first.attemptId };
    const incomplete = await service.process(input);
    expect(incomplete.evaluation.ready).toBe(false);
    await service.get({ importId: "import", runId: "run", planHash: first.jobId });
    const unchanged = await service.request({ importId: "import", runId: "run" });
    expect(unchanged.attemptId).toBe(first.attemptId);
    expect(mutable.enqueueCount).toBe(1);
    const next = await service.request({ importId: "import", runId: "run", retry: true });
    expect(next.attemptId).not.toBe(first.attemptId);
    expect(mutable.enqueueCount).toBe(2);
    await expect(service.process(input)).rejects.toThrow("ATTEMPT_STALE");
    mutable.reportedStatus = "PASS";
    const complete = await service.process({ ...input, attemptId: next.attemptId });
    expect(complete.evaluation.ready).toBe(true);
    expect(objects.has(buildProductVerificationKey(first.jobId, `receipt-${first.attemptId}.json`))).toBe(true);
    expect(objects.has(buildProductVerificationKey(first.jobId, `receipt-${next.attemptId}.json`))).toBe(true);
  }
});

test("enqueue failure can be explicitly retried; polling never enqueues", async () => {
  const { service, mutable } = serviceFixture();
  mutable.enqueueFails = true;
  await expect(service.request({ importId: "import", runId: "run" })).rejects.toThrow("QUEUE_UNAVAILABLE");
  const failed = await service.readiness("import", "run");
  expect(failed.evaluation.ready).toBe(false);
  expect(mutable.enqueueCount).toBe(1);
  const failedAttempt = mutable.snapshot.verificationAttemptId;
  mutable.enqueueFails = false;
  const retried = await service.request({ importId: "import", runId: "run", retry: true });
  expect(retried.attemptId).not.toBe(failedAttempt);
  expect(mutable.enqueueCount).toBe(2);
  await expect(service.request({ importId: "import", runId: "run", retry: true })).rejects.toThrow("RETRY_NOT_ALLOWED");
});

test("a superseded attempt cannot write completion or a current receipt", async () => {
  const { service, mutable, objects } = serviceFixture();
  const first = await service.request({ importId: "import", runId: "run" });
  mutable.changeAttemptDuringExecution = true;
  await expect(service.process({ importId: "import", runId: "run", planHash: first.jobId, attemptId: first.attemptId })).rejects.toThrow("ATTEMPT_STALE");
  expect(objects.has(buildProductVerificationKey(first.jobId, `receipt-${first.attemptId}.json`))).toBe(false);
  const state = JSON.parse(new TextDecoder().decode(objects.get(buildProductVerificationKey(first.jobId, `state-${first.attemptId}.json`))));
  expect(state.status).toBe("stale");
});

test("Steel capacity backoff preserves provider category and never produces a receipt", async () => {
  const { service, ports } = serviceFixture();
  const requested = await service.request({ importId: "import", runId: "run" });
  ports.execute = async () => { throw new RetryAfterError("VERIFICATION_STEEL_ACQUIRE_CAPACITY_UNAVAILABLE", 45000); };
  const input = { importId: "import", runId: "run", planHash: requested.jobId };
  await expect(service.process(input)).rejects.toThrow("CAPACITY_UNAVAILABLE");
  const waiting = await service.get(input);
  expect(waiting.state.status).toBe("pending");
  expect(waiting.state.failureCode).toBe("VERIFICATION_STEEL_ACQUIRE_CAPACITY_UNAVAILABLE");
  expect(waiting.state.retryAt).toBeGreaterThan(Date.now());
  expect(waiting.receipt).toBeNull();
  expect(waiting.evaluation.ready).toBe(false);
});


test("Article-only verification completes without PDF persistence", async () => {
  const { service, ports } = serviceFixture();
  ports.persistPdfEvidence = async () => { throw new Error("Unexpected PDF persistence"); };
  ports.hasPdfEvidence = async () => { throw new Error("Unexpected PDF lookup"); };
  const requested = await service.request({ importId: "import", runId: "run" });
  const result = await service.process({ importId: "import", runId: "run", planHash: requested.plan.planHash, attemptId: requested.attemptId });
  expect(result.evaluation.ready).toBe(true);
});

test("verification cannot complete while PDF attachment is pending or fails", async () => {
  const { service, ports, mutable } = serviceFixture(true);
  const requested = await service.request({ importId: "import", runId: "run" });
  const input = { importId: "import", runId: "run", planHash: requested.plan.planHash, attemptId: requested.attemptId };
  const attach = ports.persistPdfEvidence;
  ports.persistPdfEvidence = async args => {
    const during = await service.get({ importId: input.importId, runId: input.runId, planHash: input.planHash });
    expect(during.state.status).not.toBe("complete");
    expect(during.evaluation.ready).toBe(false);
    await attach(args);
  };
  const complete = await service.process(input);
  expect(complete.evaluation.ready).toBe(true);
  ports.hasPdfEvidence = async () => false;
  expect((await service.get({ importId: input.importId, runId: input.runId, planHash: input.planHash })).evaluation.ready).toBe(false);
  ports.hasPdfEvidence = async () => true;
  mutable.snapshot = { ...mutable.snapshot, pdfEvidenceAttachment: undefined };
  expect((await service.get({ importId: input.importId, runId: input.runId, planHash: input.planHash })).evaluation.ready).toBe(false);
  expect((await service.get({ importId: input.importId, runId: input.runId, planHash: input.planHash })).state.failureCode).toBe("PRODUCT_V4_PDF_EVIDENCE_REQUIRED");

  const failed = serviceFixture(true);
  const next = await failed.service.request({ importId: "import", runId: "run" });
  failed.ports.persistPdfEvidence = async () => { throw new Error("PDF_ATTACHMENT_FAILED"); };
  const nextInput = { importId: "import", runId: "run", planHash: next.plan.planHash, attemptId: next.attemptId };
  await expect(failed.service.process(nextInput)).rejects.toThrow("PDF_ATTACHMENT_FAILED");
  const result = await failed.service.get({ importId: nextInput.importId, runId: nextInput.runId, planHash: nextInput.planHash });
  expect(result.state.status).toBe("failed");
  expect(result.state.failureCode).toBe("PRODUCT_V4_PDF_EVIDENCE_PERSIST_FAILED");
  expect(result.evaluation.ready).toBe(false);
});

test("signed PDF readiness binds the exam page budget to one exact Diktat, even in a mixed plan", async () => {
  const regular = productEntitySchema.parse({ id: "regular", productType: "diktat", courseId: "course", version: 1, status: "draft", ideaLinks: article.ideaLinks, sourceRefs: article.sourceRefs, schemaVersion: "diktat.v4", sourceHash: hash, generationHash: hash, creatorId: "creator", title: "Ringkasan", contentMarkdown: "Ringkasan" });
  if (regular.productType !== "diktat") throw new Error("DIKTAT_FIXTURE_REQUIRED");
  const exam = { ...regular, id: "exam", examScope: { exam: "uts" as const, chapterIds: ["chapter-one", "chapter-two"] } };
  const verify = deriveProductV4VerificationPlan({ bundle: { ...bundle, products: [regular, exam] }, binding: { ...binding, purpose: "pdf" } });
  const normal = verify.requirements.find(check => check.target === regular.id)!;
  const extended = verify.requirements.find(check => check.target === exam.id)!;
  expect(normal.maxPages).toBeUndefined();
  expect(extended.maxPages).toBe(15);
  const signed = async (chapterCount: number, examCount: number) => runProductV4Verification(verify, authority, async requirement => {
    const result = observe(requirement);
    return requirement.layer === "print" ? { ...result, pageCount: requirement.target === exam.id ? examCount : chapterCount } : result;
  });
  expect(evaluateProductV4Verification(verify, [await signed(4, 15)], authority).ready).toBe(true);
  expect(evaluateProductV4Verification(verify, [await signed(5, 15)], authority).missingCheckIds).toEqual([normal.id]);
  await expect(signed(4, 16)).rejects.toThrow();
});
