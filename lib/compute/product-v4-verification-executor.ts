import { isAuthoredArticle } from "@/lib/materials/article-v5";
import { EXAM_DIKTAT_MAX_PAGES } from "@/lib/materials/diktat-renderer-policy";
import { findUnmarkedScientificProse } from "@/lib/math/unmarked-scientific";
import { z } from "zod";
import type { ProductV4VerificationPorts } from "@/lib/bundle/product-v4-verification-core";
import { productV4PrintPageLimit, type ProductV4ObservedCheck } from "@/lib/bundle/product-v4-verification";
import { loadProductV4StaticFigureAssets, loadProductV4InteractiveDocumentAssets, readProductV4ExecutorRuntime, assertProductV4RuntimeFingerprint, readProductV4LogicExecutorRuntime, assertProductV4LogicRuntimeFingerprint } from "./product-v4-runtime-binding";
import { encodeProductV4DocumentWire } from "./product-v4-document-wire";
import { articlePartsSchema, validateArticlePartReferences } from "@/lib/materials/article-parts";
import { visualSpecSchema } from "@/lib/materials/visual-contract";
import { deriveEpsilonDelta } from "@/lib/materials/epsilon-delta";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { validateAuthoredDiktat } from "@/lib/materials/diktat-v4";
import { compileArticleProduct } from "@/lib/materials/compiler";
import { runVerificationBrowserOperation } from "./product-v4-browser-session";
import { isHostedComputeRuntime } from "./runtime";
import { logProductV4BrowserStart } from "./product-v4-diagnostics";

export { buildProductV4RuntimeBinding } from "./product-v4-runtime-binding";

const artifact = z.object({
  id: z.string().min(1).max(500), mediaType: z.enum(["image/png", "application/pdf", "application/json"]),
  base64: z.string().max(70_000_000), pageNumber: z.number().int().positive().optional(),
}).strict();
const responseSchema = z.object({
  checkId: z.string().regex(/^[a-f0-9]{64}$/), status: z.enum(["PASS", "FAIL", "NOT_TESTED"]),
  expected: z.string().min(1).max(500), observed: z.string().min(1).max(500),
  pageCount: z.number().int().positive().max(EXAM_DIKTAT_MAX_PAGES).optional(), artifacts: z.array(artifact).max(300),
  captureTotal: z.number().int().positive().max(300).optional(),
}).strict();

/** The endpoint and credentials are server configuration, never MCP parameters. */
export const executeProductV4VerificationCheck = async (input: Parameters<ProductV4VerificationPorts["execute"]>[0], readDocumentAsset?: Parameters<typeof loadProductV4InteractiveDocumentAssets>[1], figurePorts?: Parameters<typeof loadProductV4StaticFigureAssets>[1]): Promise<ProductV4ObservedCheck> => {
  if (input.requirement.layer === "structure" || input.requirement.layer === "model") {
    const findings: string[] = [];
    const untested: string[] = [];
    const observations: unknown[] = [];
    if (input.requirement.layer === "structure") {
      if (isHostedComputeRuntime()) {
        const logic = (input.plan.binding.purpose ?? "logic") === "logic";
        if (logic) {
          const actual = await readProductV4LogicExecutorRuntime();
          assertProductV4LogicRuntimeFingerprint(input.plan.binding, actual);
          observations.push({ executorRuntime: actual, host: "neon" });
        } else {
          const actual = await readProductV4ExecutorRuntime();
          assertProductV4RuntimeFingerprint(input.plan.binding, actual);
          observations.push({ executorRuntime: actual, host: "neon" });
        }
      }
      for (const product of input.bundle.products) {
        if (input.bundle.manifest.schemaVersion === "product-bundle.v4" || isAuthoredArticle(product.schemaVersion) || product.schemaVersion === "diktat.v4") findings.push(...findUnmarkedScientificProse(product).map((finding) => `UNMARKED_SCIENTIFIC_NOTATION:${product.id}:${finding.path}:${finding.notation}`));
        if (product.productType === "article") {
          const parts = product.sections.flatMap(section => section.blocks.flatMap(block => articlePartsSchema.parse(block.parts)));
          findings.push(...validateArticlePartReferences(parts, (product.visuals ?? []).map(visual => visual.id)));
          compileArticleProduct(product);
        }
        if (product.productType === "diktat") {
          const article = input.bundle.products.find(source => source.productType === "article" && source.id === product.sourceArticleId);
          findings.push(...validateAuthoredDiktat(article?.productType === "article" ? article : undefined, product, { allowHistoricalRenderer: true }));
        }
      }
      observations.push({ contract: "validated staged artifact", referenceErrors: findings });
    } else {
      const visual = input.bundle.products.flatMap(product => product.productType === "article" || product.productType === "diktat" ? (product.visuals ?? []).map(spec => ({ target: `${product.id}/${spec.id}`, spec })) : []).find(candidate => candidate.target === input.requirement.target)?.spec;
      if (!visual) throw new Error("PRODUCT_V4_VERIFICATION_VISUAL_MISSING");
      visualSpecSchema.parse(visual);
      findings.push(...findUnmarkedScientificProse(visual).map((finding) => `UNMARKED_SCIENTIFIC_NOTATION:${finding.path}:${finding.notation}`));
      if (visual.kind === "epsilon_delta_graph") {
        for (const epsilon of [visual.defaultEpsilon * 0.1, visual.defaultEpsilon, visual.defaultEpsilon * 2.2]) {
          const bound = deriveEpsilonDelta(visual, epsilon);
          observations.push({ epsilon, bound, method: "conservative polynomial analytic bound with floating-point guards" });
          if (bound.status !== "guaranteed") untested.push("EPSILON_DELTA_RESOLUTION_LIMITED");
        }
      } else if (visual.kind === "learning_canvas") {
        const checked = validateCanvasSpec(visual.canvas);
        findings.push(...checked.reasonCodes.map(code => `LEARNING_CANVAS_${code}`));
        observations.push({ kind: visual.kind, contract: "safe expressions, variables, controls and diagram references", semanticReview: "required separately" });
      } else if (visual.kind === "source_figure") {
        const assets = await loadProductV4StaticFigureAssets(input.bundle, figurePorts, true, readDocumentAsset);
        if (!assets[visual.assetId]) findings.push("SOURCE_FIGURE_NOT_VERIFIED");
        observations.push({ assetId: visual.assetId, sourceChecksum: visual.sourceChecksum });
      } else if (visual.kind === "interactive_document") observations.push({ kind: visual.kind, contract: "document metadata only", scientificModel: "NOT_TESTED", semanticReview: "required separately" });
      else observations.push({ kind: visual.kind, contract: "bounded typed geometry, expressions and units", semanticReview: "required separately" });
    }
    return { checkId: input.requirement.id, status: findings.length ? "FAIL" : untested.length ? "NOT_TESTED" : "PASS", expected: input.requirement.state,
      observed: findings.length ? "Reference or model constraints failed" : untested.length ? "Numeric precision did not establish the requested model bound" : input.requirement.state === "document-metadata-only-scientific-review-required" ? "Document metadata passed; scientific model NOT_TESTED and requires separate review" : "Application structural and supported model constraints passed; semantic review remains separate",
      artifacts: [{ id: `${input.requirement.id}.json`, mediaType: "application/json", bytes: new TextEncoder().encode(JSON.stringify({ findings, untested: [...new Set(untested)], observations })) }] };
  }
  if (isHostedComputeRuntime()) {
    const { executeBrowserProductV4Check, closeProductV4BrowserRunner } = await import("./product-v4-browser-runner");
    return runVerificationBrowserOperation(async (signal) => {
      const staticFigureAssets = await loadProductV4StaticFigureAssets(input.bundle, figurePorts, input.requirement.layer === "print", readDocumentAsset);
      const interactiveDocumentAssets = await loadProductV4InteractiveDocumentAssets(input, readDocumentAsset);
      signal.throwIfAborted();
      logProductV4BrowserStart(input.plan.planHash, input.requirement.id);
      return executeBrowserProductV4Check({ ...input, signal, baseUrl: process.env.NEXT_PUBLIC_APP_URL ?? "", staticFigureAssets, interactiveDocumentAssets });
    }, closeProductV4BrowserRunner);
  }
  const endpoint = process.env.AUTHORING_VERIFICATION_RENDERER_URL;
  const secret = process.env.AUTHORING_VERIFICATION_RENDERER_SECRET;
  if (!endpoint || !secret) return {
    checkId: input.requirement.id, status: "NOT_TESTED", expected: "Trusted verification executor configured",
    observed: "Renderer configuration is unavailable", artifacts: [],
  };
  const url = new URL(endpoint);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) throw new Error("PRODUCT_V4_RENDERER_URL_INVALID");
  const figures = await loadProductV4StaticFigureAssets(input.bundle, figurePorts, input.requirement.layer === "print", readDocumentAsset);
  const interactiveDocumentAssets = encodeProductV4DocumentWire(await loadProductV4InteractiveDocumentAssets(input, readDocumentAsset));
  const staticFigureAssets = Object.fromEntries(Object.entries(figures).map(([id, value]) => [id, { ...value, bytes: undefined, base64: Buffer.from(value.bytes).toString("base64") }]));
  const response = await fetch(`${endpoint.replace(/\/$/, "")}/verify`, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(120_000),
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, staticFigureAssets, interactiveDocumentAssets }),
  });
  if (!response.ok) throw new Error(`PRODUCT_V4_RENDERER_REJECTED:${response.status}`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 100 * 1024 * 1024) throw new Error("PRODUCT_V4_RENDERER_OUTPUT_TOO_LARGE");
  const result = responseSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (result.status === "PASS" && input.requirement.layer === "print" && (!result.pageCount || result.pageCount > productV4PrintPageLimit(input.requirement))) throw new Error("VERIFICATION_PRINT_PAGE_COUNT_INVALID");
  if (result.checkId !== input.requirement.id) throw new Error("PRODUCT_V4_RENDERER_CHECK_MISMATCH");
  return { ...result, artifacts: result.artifacts.map(({ base64, ...metadata }) => {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) throw new Error("PRODUCT_V4_RENDERER_ARTIFACT_INVALID");
    const bytes = Buffer.from(base64, "base64");
    if (!bytes.byteLength || bytes.toString("base64") !== base64) throw new Error("PRODUCT_V4_RENDERER_ARTIFACT_INVALID");
    return { ...metadata, bytes: new Uint8Array(bytes) };
  }) };
};
