import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { GET } from "@/app/api/authoring/contracts/product-v4/route";
import { authoringValidationSnapshot, productV4SchemaDocuments } from "@/lib/authoring/mcp-contract-revision";
import { AUTHORING_CONTEXT_CONTRACT, EXTERNAL_AUTHORING_WORKFLOW } from "@/lib/authoring/policy";
import { authoringContractSnapshot, issueMcpRunToken, productBundleV3Contract, workflowContract } from "@/lib/authoring/mcp-workflows";
import { loadPlaybookModule } from "@/lib/authoring/mcp-playbook";
import { visualSpecSchema } from "@/lib/materials/visual-contract";
import { resolveScene } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { sceneValue } from "@/lib/materials/interactive-scene";

test("MCP links complete validator schemas with exact-byte integrity", async () => {
  const contract = productBundleV3Contract();
  const documents = productV4SchemaDocuments();
  expect(contract.schemaVersion).toBe("product-bundle.v5");
  expect(contract.articleSchemaVersion).toBe("article.v5");
  expect(contract.diktatSchemaVersion).toBe("diktat.v4");
  expect(contract.schemaDocuments).toHaveLength(10);
  expect(contract.initialDraft.tool).toBe("authoring.create_product_draft");
  expect(contract.initialDraft.scope).toBe("authoring:stage");
  expect(contract.revisions.responseModes.default).toBe("full");
  expect(contract.typedVisuals.supportedKinds).toEqual(Object.keys(contract.capabilities));
  expect(contract.pilot.schemaDocuments).toEqual(contract.schemaDocuments);
  expect(contract.pilot).toMatchObject({ schemaVersion: "product-bundle.v4", articleSchemaVersion: "article.v4" });
  expect(contract.toolSequence).toContain("authoring.verify_product_bundle");
  expect(contract.toolSequence).toContain("authoring.get_verification");
  expect(contract.schemaVersion).toBe(AUTHORING_CONTEXT_CONTRACT.outputContracts.productBundle);
  expect(contract.schemaVersion).toBe(EXTERNAL_AUTHORING_WORKFLOW.outputContracts.productBundle);
  expect(AUTHORING_CONTEXT_CONTRACT.outputContracts.compatibleReadVersions).toContain("product-bundle.v3");
  expect(AUTHORING_CONTEXT_CONTRACT.outputContracts.compatibleReadVersions).toContain("product-bundle.v4");
  for (const descriptor of contract.pilot.schemaDocuments) {
    const response = await GET(new Request(`https://contract.test${descriptor.path}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/schema+json");
    const body = await response.text();
    expect(createHash("sha256").update(body).digest("hex")).toBe(descriptor.sha256);
    expect(Buffer.byteLength(body)).toBe(descriptor.bytes);
    expect(JSON.parse(body)).toEqual(authoringValidationSnapshot().schemas[descriptor.name]);
    expect(documents.find(item => item.name === descriptor.name)?.body).toBe(body);
  }
  const schemas = authoringValidationSnapshot().schemas;
  expect(JSON.stringify(schemas.articleParts)).toContain('"meaningMarkdown"');
  expect(JSON.stringify(schemas.articleParts)).toContain('"sourceElementRefs"');
  expect(JSON.stringify(schemas.product)).toContain('"sourceArticleHash"');
  expect(JSON.stringify(schemas.visual)).toContain('"controls"');
  expect(JSON.stringify(schemas.v4ReviewContext)).toContain('"semanticHash"');
  expect(contract.pilot.semanticRules.article).toContain("every section block");
  expect(JSON.stringify(contract.pilot.schemaDocuments).length).toBeLessThan(4000);
});

test("schema retrieval rejects unknown names and stale pins without returning other data", async () => {
  const index = await GET(new Request("https://contract.test/api/authoring/contracts/product-v4"));
  expect((await index.json()).documents).toHaveLength(10);
  const unknown = await GET(new Request("https://contract.test/api/authoring/contracts/product-v4?schema=../../.env.prod"));
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toEqual({ error: "SCHEMA_NOT_FOUND" });
  const stale = await GET(new Request("https://contract.test/api/authoring/contracts/product-v4?schema=product&sha256=old"));
  expect(stale.status).toBe(409);
  expect((await stale.json()).error).toBe("SCHEMA_REVISION_CHANGED");
});

test("product and quiz discover the same typed scene and isolated document contract", async () => {
  const snapshot = authoringContractSnapshot();
  const product = snapshot.contracts.idea_product.outputs.productBundle!;
  const quiz = snapshot.contracts.quiz_bank.outputs.quizDraft!;
  const guidance = product.typedVisuals.visualAuthoring;
  expect(quiz.visualAuthoring).toEqual(guidance);
  expect(product.typedVisuals.supportedKinds).toContain("interactive_scene");
  expect(product.typedVisuals.supportedKinds).toContain("interactive_document");
  expect(product.typedVisuals.supportedKinds).toContain("learning_ui");
  expect(guidance.learningUi.placement).toContain("visual_ref");
  expect(guidance.learningUi.print).toContain("expands every step/disclosure");
  expect(guidance.learningUi.verification).toContain("No browser or screenshot gate");
  expect(visualSpecSchema.safeParse(guidance.learningUi.example).success).toBe(true);
  expect(guidance.interactiveDocument.assessment).toContain("visualAssets");
  expect(guidance.interactiveDocument.product).toContain("manifest.visualAssets");
  expect(guidance.interactiveDocument.limits).toContain("have not been verified");
  expect(guidance.interactiveDocument.runtime).toContain("event.source === parent");
  expect(guidance.interactiveDocument.runtime).toContain("zyx:preferences");
  expect(guidance.interactiveDocument.presentation).toContain("question-option");
  const visualSchema = product.schemaDocuments.find(item => item.name === "visual");
  if (!visualSchema) throw new Error("VISUAL_SCHEMA_REQUIRED");
  expect(guidance.schemaDocument).toEqual(visualSchema);
  const response = await GET(new Request(`https://contract.test${guidance.schemaDocument.path}`));
  const body = await response.text();
  expect(createHash("sha256").update(body).digest("hex")).toBe(guidance.schemaDocument.sha256);
  expect(body).toContain("interactive_scene");
  expect(body).toContain("interactive_document");
  expect(body).toContain('"learning_ui"');
  expect(body).toContain('"learningObjective"');
  for (const example of Object.values(guidance.scene.examples)) {
    expect(visualSpecSchema.safeParse(example).success).toBe(true);
    expect(visualSpecSchema.safeParse({ ...example, html: "<script>alert(1)</script>" }).success).toBe(false);
  }
  expect(guidance.scene.assessment).toContain("solution-only");
  expect(guidance.scene.static).toContain("initial values");
  expect(guidance.scene.geometry).toContain("32 typed M, L, Q, C or Z");
  expect(guidance.scene.labels).toContain("marked inline math");
  expect(guidance.scene.limits).toContain("131072 UTF-8 bytes");
  expect(guidance.scene.limits).toContain("131072 UTF-16 code units");
  expect(product.publicationPermitted).toBe(true);
  expect(product.publicationScope).toContain("authoring:publish");
  expect(product.publicationScope).toContain("course/chapter run and exact checksum");
  expect(product.publicationScope).toContain("logic verification, semantic review and traceability");
  expect(product.verification.pdf).toMatchObject({ purpose: "pdf", products: ["diktat"], requiredForPublication: true });
  expect(quiz.reviewRequired).toBe(true);
});

test("V4 discovery separates browser-free logic from explicit final PDF artifacts", () => {
  const product = productBundleV3Contract();
  expect(product.verification.defaultPurpose).toBe("logic");
  expect(product.verification.purposes).toEqual(["logic", "pdf"]);
  expect(product.verification.execution).toMatchObject({ purpose: "logic", provider: null, mode: "server_job" });
  expect(product.verification.logic).toMatchObject({ purpose: "logic", browserRequired: false, screenshotsRequired: false, pdfRequired: false });
  expect(product.verification.pdf).toMatchObject({ purpose: "pdf", products: ["diktat"], screenshotsRequired: false, pageImagesRequired: false, visualInspectionRequired: false, execution: { purpose: "pdf" } });
  expect(product.verification.localOperator.purpose).toBe("pdf");
  expect(product.localPreview).toMatchObject({ optional: true, requiredForPublication: false, defaultAction: "preflightCommand" });
  expect(product.semanticRules.review).toContain("logic plan/receipt");
  expect(product.semanticRules.visuals).toContain("does not prove arbitrary mathematics");
  expect(product.legacyReview).toContain("Every Article requires current PDF evidence");
});

test("full Product discovery retains logic when the PDF provider is misconfigured", () => {
  const environment = {
    AUTHORING_VERIFICATION_BROWSER_PROVIDER: "invalid-provider",
    BETTER_AUTH_URL: "https://staging.zyxacademy.com",
    NEXT_PUBLIC_APP_URL: "https://staging.zyxacademy.com",
    ZYX_ENVIRONMENT: "staging", ZYX_MCP_ENVIRONMENT: "staging",
  };
  const previous = Object.fromEntries(Object.keys(environment).map(key => [key, process.env[key]]));
  Object.assign(process.env, environment);
  try {
    const product = productBundleV3Contract();
    expect(product.verification.execution).toMatchObject({ purpose: "logic", provider: null, available: true, nextAction: { purpose: "logic" } });
    expect(product.verification.pdf.execution).toMatchObject({ purpose: "pdf", available: false, configurationFailure: "VERIFICATION_BROWSER_PROVIDER_INVALID", nextAction: { kind: "inspect_runtime", purpose: "pdf" } });
    expect(product.verification.localOperator.applicable).toBe(false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("packaged STEM examples use linked scenes and match the advertised renderer", () => {
  const guide = readFileSync(new URL("../../plugins/zyx-authoring-mcp/skills/visual-teknik/SKILL.md", import.meta.url), "utf8");
  const [registry, ...recipes] = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]));
  const guidance = productBundleV3Contract().typedVisuals.visualAuthoring.learningUi;
  const schema = JSON.stringify(authoringValidationSnapshot().schemas.visual);
  expect(guidance.scene3d.linkedViewAvailable).toBe(schema.includes('"view2d"') && schema.includes('"defaultView"'));
  const exampleHasLinkedView = guidance.example.ui.blocks.some(block =>
    block.type === "scene_3d" && block.spec !== undefined && "view2d" in block.spec,
  );
  expect(exampleHasLinkedView).toBe(guidance.scene3d.linkedViewAvailable);
  const planar = visualSpecSchema.parse(recipes.find(recipe => recipe.id === "rational_sign"));
  if (planar.kind !== "interactive_scene") throw new Error("Expected planar number line");
  expect(planar.shapes.filter(shape => shape.type === "circle").map(shape => shape.fill)).toEqual([true, false]);
  expect(planar.outputs.map(output => sceneValue(output.value, { u: -1 }))).toEqual([0, -3]);
  expect(planar.outputs.map(output => sceneValue(output.value, { u: 2 }))).toEqual([3, 0]);
  const blocks = [...registry.ui.blocks, ...recipes.filter(recipe => recipe.id !== "rational_sign")];
  expect(blocks.length).toBeGreaterThanOrEqual(12);
  for (const block of blocks) {
    expect(block.type).toBe("scene_3d");
    expect(block.id).toBeTruthy();
    expect(block.title).toBeTruthy();
    expect(block.spec.defaultView).toBe("3d");
    expect(block.spec.summary?.trim()).toBeTruthy();
    expect(block.spec.view2d?.title?.trim()).toBeTruthy();
    expect(block.spec.view2d?.caption?.trim()).toBeTruthy();
    expect(["profile", "xy", "xz", "yz"]).toContain(block.spec.view2d.plane);
    if (block.spec.revolution || block.spec.thermalFields) expect(block.spec.view2d.plane).toBe("profile");
    if (guidance.scene3d.linkedViewAvailable) {
      const parsed = visualSpecSchema.safeParse({ ...registry, ui: { ...registry.ui, blocks: [block] } });
      expect(parsed.success, `${block.id}: ${!parsed.success ? parsed.error.message : ""}`).toBe(true);
    }
  }
  const dipoles = blocks.find(block => block.id === "ax3-dipoles");
  for (const tilt of [0, 22, 40]) {
    const model = resolveScene(dipoles.spec, { tilt }, 0, true);
    expect(model.errors).toEqual([]);
    const [first, second, third, net] = model.lines;
    for (const axis of [0, 1, 2] as const) {
      expect(first.to[axis] + second.to[axis] + third.to[axis]).toBeCloseTo(net.to[axis], 10);
    }
    expect(net.to[2]).toBeCloseTo(3 * Math.sin(tilt * Math.PI / 180), 10);
  }
});

test("live workflow contract and playbooks expose scene guidance", () => {
  const previous = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "test-secret-for-contract-discovery";
  try {
    const runToken = issueMcpRunToken({ workflow: "quiz_bank", courseId: "course", chapterId: "chapter" });
    const contract = workflowContract(runToken);
    expect(contract.outputs.quizDraft?.visualAuthoring.scene.kind).toBe("interactive_scene");
    expect(loadPlaybookModule("quiz/workflow").markdown).toContain("quizDraft.visualAuthoring");
    expect(loadPlaybookModule("product/editorial").markdown).toContain("interactive_scene");
  } finally {
    if (previous === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previous;
  }
});
