import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { resolve } from "node:path";
import { productBundleManifestSchema, productEntitySchema } from "@/lib/bundle/product-validator";
import { PRODUCT_V4_LOGIC_RUNTIME_FILES, PRODUCT_V4_RUNTIME_FILES, readProductV4LogicRuntimeFingerprint, readProductV4RuntimeFingerprint, assertProductV4LogicRuntimeFingerprint, assertProductV4RuntimeFingerprint, buildProductV4RuntimeBinding, expectedChromiumRuntime, loadProductV4StaticFigureAssets, productV4DependencyChecksum, resolveProductV4LoadedRuntime, type ProductV4LiveDependency } from "@/lib/compute/product-v4-runtime-binding";
import { loadDiktatWorkerAssets } from "@/lib/compute/product-diktat-worker-assets";

const hash = "a".repeat(64);
const manifest = productBundleManifestSchema.parse({ bundleId: "bundle", bundleType: "product", schemaVersion: "product-bundle.v4", courseId: "course", creatorId: "creator", createdAt: "2026-10-21T00:00:00.000Z", entityFiles: ["products", "dependencies"].map(entityType => ({ entityType, path: `${entityType}.json`, checksum: hash, stableIds: [] })), bundleChecksum: hash });
const article = productEntitySchema.parse({ id: "article", productType: "article", courseId: "course", version: 1, status: "draft", ideaLinks: [{ id: "idea", version: 1, semanticHash: hash, weight: 1 }], sourceRefs: [{ sourceId: "source", version: 1, checksum: hash, excerptIds: ["excerpt"] }], schemaVersion: "article.v4", sourceHash: hash, generationHash: hash, creatorId: "creator", slug: "article", title: "Limit" });
const bundle = { manifest, products: [article], dependencies: [] };
const rows: ProductV4LiveDependency[] = [
  { type: "idea", id: "idea", courseId: "course", version: 1, hash, status: "published" },
  { type: "source_material", id: "source", courseId: "course", version: 1, hash, status: "active" },
  { type: "source_chunk", id: "excerpt", courseId: "course", version: 1, hash, status: "active", sourceId: "source" },
];
const runtime = { rendererChecksum: hash, fontChecksum: hash, contractChecksum: hash, playbookChecksum: hash, printProfile: "fixed-a4" };
const logicRuntime = { logicChecksum: hash, contractChecksum: hash, playbookChecksum: hash };
const ports = {
  async course() { return { id: "course", legacyCourseId: "legacy-course" }; },
  async figure(): Promise<never> { throw new Error("No figures expected"); },
  async download(): Promise<Uint8Array> { throw new Error("No bytes expected"); },
  async dependencies() { return rows; }, async runtime() { return runtime; },
  async logicRuntime() { return logicRuntime; },
};
const row = { id: "import", bundleId: "bundle", bundleType: "product" as const, courseId: "legacy-course", checksum: hash, updatedAt: new Date() };

test("runtime closure binds interactive guidance, scene and shared expression sources", () => {
  expect(PRODUCT_V4_RUNTIME_FILES).toContain("lib/materials/diktat-renderer-policy.ts");
  expect(PRODUCT_V4_RUNTIME_FILES).toContain("lib/materials/interactive-scene-label-layout.ts");
  expect(PRODUCT_V4_LOGIC_RUNTIME_FILES as readonly string[]).not.toContain("lib/materials/interactive-scene-label-layout.ts");
  expect(PRODUCT_V4_LOGIC_RUNTIME_FILES).toContain("lib/materials/article-v5.ts");
  for (const file of ["lib/authoring/interactive-visual-guidance.ts", "lib/authoring/question-visual-references.ts", "lib/authoring/question-visual-assets.ts", "lib/bundle/product-staged-worker.ts", "lib/bundle/product-v4-verification-core.ts", "lib/bundle/product-v4-verification-worker.ts", "lib/compute/product-diktat-worker-assets.ts", "lib/compute/product-v4-pdf-evidence-shared.ts", "lib/compute/product-v4-http-asset-validation.ts", "lib/materials/interactive-document-png-worker.cjs", "lib/materials/interactive-scene.ts", "lib/materials/diktat-scene-svg.ts", "lib/materials/interactive-document-verified.ts", "lib/materials/interactive-document-markdown.ts", "lib/compute/product-v4-document-wire.ts", "lib/zyra/canvas/expression.ts", "scripts/authoring/local-v4-bundle.ts"] as const) expect(PRODUCT_V4_RUNTIME_FILES).toContain(file);
});

const articleReadingRuntimeFiles = [
  "lib/i18n/server.ts", "lib/i18n/catalogs.ts",
  "components/course/structured-article-section-content.tsx",
  "hooks/use-article-reading-progress.ts", "hooks/use-query-account.ts", "hooks/use-reader-toc.ts",
  "lib/articles/progress-contract.ts", "lib/articles/progress-query.ts", "lib/articles/progress-mutation.ts",
  "lib/query/client.ts", "lib/query/http.ts", "lib/query/keys.ts", "lib/query/invalidation.ts",
  "lib/activity-signal.ts", "lib/auth-client.ts", "components/providers/query-provider.tsx",
] as const;
const articleReadingPackageManifests = [
  "node_modules/@tanstack/react-query/package.json", "node_modules/@tanstack/query-core/package.json",
] as const;
const markdownValidationRuntimeFiles = ["lib/study/presentation.ts", "lib/markdown-compiler.ts", "lib/ast-validator.ts"] as const;
const learningUiValidationRuntimeFiles = [
  "lib/assessment-ui-sdk/schema.ts", "lib/assessment-ui-sdk/validated-spec.ts", "lib/assessment-ui-sdk/engineering-sim-schema.ts",
  "lib/assessment-ui-sdk/scene-3d-schema.ts", "lib/assessment-ui-sdk/scene-3d-model.ts", "lib/assessment-ui-sdk/revolution-disk-teaching.ts",
] as const;
const learningUiRenderRuntimeFiles = [
  "lib/materials/learning-ui-static.ts", "lib/assessment-ui-sdk/kinematics-physics.ts", "lib/assessment-ui-sdk/statics-thermo-solver.ts",
  "lib/assessment-ui-sdk/scene-3d-collision.ts", "lib/assessment-ui-sdk/scene-3d-geometry.ts", "lib/assessment-ui-sdk/scene-3d-projection.ts",
  "components/course/product-learning-ui-visual.tsx", "components/course/assessment-ui-sdk/scene-3d-viewer.tsx",
  "components/course/assessment-ui-sdk/disk-partition-lesson.tsx", "components/course/assessment-ui-sdk/legacy-scene-3d.ts",
  "components/ui/checkbox.tsx", "components/ui/tooltip.tsx", "lib/compute/product-v4-browser-interactions.ts", "components/ui-sdk/button.tsx", "components/ui-sdk/tooltip.tsx",
] as const;
const learningUiPackageManifests = ["node_modules/@ui-sdk/core/package.json", "node_modules/@ui-sdk/react/package.json", "node_modules/@json-render/core/package.json", "node_modules/@json-render/react/package.json", "node_modules/planck/package.json", "node_modules/recharts/package.json"] as const;

test("extracted article and query runtime dependencies remain in scoped V4 API source traces without bloating all API routes", async () => {
  const { default: createConfig } = await import("../../next.config");
  const nextConfig = await createConfig();
  expect(nextConfig.outputFileTracingIncludes?.["/api/**"]).toBeUndefined();
  expect(nextConfig.outputFileTracingIncludes?.["/*"]).toBeUndefined();
  for (const route of ["/api/mcp/authoring", "/api/admin/bundles/**", "/api/admin/products/**", "/api/authoring/**"] as const) {
    const includes = nextConfig.outputFileTracingIncludes?.[route] ?? [];
    for (const path of [...articleReadingRuntimeFiles, ...learningUiValidationRuntimeFiles, ...learningUiRenderRuntimeFiles]) expect(PRODUCT_V4_RUNTIME_FILES).toContain(path);
    for (const path of [...articleReadingRuntimeFiles, ...articleReadingPackageManifests, ...learningUiValidationRuntimeFiles, ...learningUiRenderRuntimeFiles, ...learningUiPackageManifests]) {
      expect(fs.existsSync(path)).toBe(true);
      expect(includes.some(pattern => new Bun.Glob(pattern).match(`./${path}`)), `${route}:${path}`).toBe(true);
    }
    for (const path of ["lib/bundle/product-import-id.mjs", "lib/bundle/product-v4-verification-reuse.ts", "lib/compute/product-v4-execution.ts"] as const) {
      expect(PRODUCT_V4_RUNTIME_FILES).toContain(path);
      expect(includes.some(pattern => new Bun.Glob(pattern).match(`./${path}`)), `${route}:${path}`).toBe(true);
    }
    for (const path of ["lib/zyra/canvas/validator.ts", "lib/tutor/visual-contracts.ts", "lib/flowchart.ts", ...markdownValidationRuntimeFiles, ...learningUiValidationRuntimeFiles] as const) {
      expect(PRODUCT_V4_LOGIC_RUNTIME_FILES).toContain(path);
      expect(includes.some(pattern => new Bun.Glob(pattern).match(`./${path}`)), `${route}:${path}`).toBe(true);
    }
  }
});

test("changing article sources, Markdown validation or Query versions invalidates renderer evidence", async () => {
  const webRuntime = process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
  const computeRuntime = process.env.ZYX_COMPUTE_RUNTIME;
  const readFile = fs.readFileSync;
  let changedPath: string | undefined;
  let intercepted = false;
  const read = spyOn(fs, "readFileSync").mockImplementation(((...args: Parameters<typeof fs.readFileSync>) => {
    const content = Reflect.apply(readFile, fs, args) as string | Buffer;
    if (!changedPath || String(args[0]) !== changedPath) return content;
    intercepted = true;
    const updated = changedPath.endsWith("package.json")
      ? JSON.stringify({ ...JSON.parse(content.toString()), version: "0.0.0-verification-change" })
      : `${content.toString()}\n// Changed reader dependency for verification.\n`;
    return typeof content === "string" ? updated : Buffer.from(updated);
  }) as typeof fs.readFileSync);
  try {
    delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
    delete process.env.ZYX_COMPUTE_RUNTIME;
    const baseline = await readProductV4RuntimeFingerprint();
    for (const path of [...articleReadingRuntimeFiles, ...articleReadingPackageManifests, ...markdownValidationRuntimeFiles, ...learningUiValidationRuntimeFiles, ...learningUiRenderRuntimeFiles, ...learningUiPackageManifests]) {
      changedPath = resolve(path);
      intercepted = false;
      const changed = await readProductV4RuntimeFingerprint();
      expect(intercepted).toBe(true);
      expect(changed.rendererChecksum).not.toBe(baseline.rendererChecksum);
      if (([...markdownValidationRuntimeFiles, ...learningUiValidationRuntimeFiles] as readonly string[]).includes(path)) expect(changed.contractChecksum).not.toBe(baseline.contractChecksum);
      expect(() => assertProductV4RuntimeFingerprint(baseline, changed)).toThrow("RUNTIME_MISMATCH:rendererChecksum");
    }
  } finally {
    read.mockRestore();
    if (webRuntime === undefined) delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
    else process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = webRuntime;
    if (computeRuntime === undefined) delete process.env.ZYX_COMPUTE_RUNTIME;
    else process.env.ZYX_COMPUTE_RUNTIME = computeRuntime;
  }
});

test("runtime attestation rejects every changed fingerprint field and reads installed Chromium metadata", () => {
  expect(() => assertProductV4RuntimeFingerprint(runtime, { ...runtime })).not.toThrow();
  for (const key of ["rendererChecksum", "fontChecksum", "contractChecksum", "playbookChecksum", "printProfile"] as const) {
    expect(() => assertProductV4RuntimeFingerprint(runtime, { ...runtime, [key]: "changed" })).toThrow(`RUNTIME_MISMATCH:${key}`);
  }
  expect(expectedChromiumRuntime().browserVersion).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  expect(expectedChromiumRuntime().revision).toMatch(/^\d+$/);
});

test("a bundled renderer rejects changed workspace dependencies before retaining its build identity", async () => {
  let reads = 0;
  const newer = { ...runtime, rendererChecksum: "b".repeat(64) };
  await expect(resolveProductV4LoadedRuntime(runtime, async () => { reads++; return newer; })).rejects.toThrow("RUNTIME_MISMATCH:rendererChecksum");
  expect(reads).toBe(1);
  const loaded = await resolveProductV4LoadedRuntime(runtime, async () => ({ ...runtime }));
  expect(loaded).toEqual(runtime);
  expect(() => assertProductV4RuntimeFingerprint(newer, loaded)).toThrow("RUNTIME_MISMATCH:rendererChecksum");
});

test("binding is independent of mutable evidence attachment timestamps and row ordering", async () => {
  const first = await buildProductV4RuntimeBinding({ row, bundle, runId: "run" }, ports);
  const changedTime = { ...row, updatedAt: new Date(0) };
  expect(await buildProductV4RuntimeBinding({ row: changedTime, bundle, runId: "run" }, { ...ports, dependencies: async () => [...rows].reverse() })).toEqual(first);
  expect(first.revision).toBe(Number.parseInt(hash.slice(0, 8), 16) + 1);
  expect((await buildProductV4RuntimeBinding({ row, bundle, runId: "run" }, { ...ports, logicRuntime: async () => ({ ...logicRuntime, logicChecksum: "b".repeat(64) }) })).logicChecksum).not.toBe(first.logicChecksum);
});

test("logic binding never requests browser identity or renderer and font fingerprints", async () => {
  const provider = process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
  const version = process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION;
  try {
    process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "invalid-provider";
    process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION = "invalid-version";
    const binding = await buildProductV4RuntimeBinding({ row, bundle, runId: "run" }, { ...ports,
      runtime: async (): Promise<never> => { throw new Error("BROWSER_RUNTIME_FORBIDDEN"); } });
    expect(binding).toMatchObject({ purpose: "logic", ...logicRuntime });
    for (const key of ["browserProvider", "browserVersion", "rendererChecksum", "fontChecksum", "printProfile"]) expect(binding).not.toHaveProperty(key);
  } finally {
    if (provider === undefined) delete process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER; else process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = provider;
    if (version === undefined) delete process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION; else process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION = version;
  }
});

test("live dependency closure rejects stale versions, hashes, statuses, course and excerpt scope", () => {
  const original = productV4DependencyChecksum(bundle, rows);
  for (const mutation of [{ version: 2 }, { hash: "b".repeat(64) }, { status: "withdrawn" }, { courseId: "other" }]) {
    expect(() => productV4DependencyChecksum(bundle, [{ ...rows[0], ...mutation }, ...rows.slice(1)])).toThrow("DEPENDENCY_CHANGED");
  }
  expect(() => productV4DependencyChecksum(bundle, rows.slice(1))).toThrow("DEPENDENCY_CHANGED");
  expect(() => productV4DependencyChecksum(bundle, [...rows, rows[0]])).toThrow("DEPENDENCY_AMBIGUOUS");
  expect(() => productV4DependencyChecksum(bundle, [...rows.slice(0, 2), { ...rows[2], sourceId: "other" }])).toThrow("EXCERPT_SCOPE");
  expect(productV4DependencyChecksum(bundle, [...rows.slice(0, 2), { ...rows[2], hash: "b".repeat(64) }])).not.toBe(original);
});

test("binding rejects import/course swaps and includes dependency edge identities", async () => {
  await expect(buildProductV4RuntimeBinding({ row: { ...row, bundleId: "other" }, bundle, runId: "run" }, ports)).rejects.toThrow("IMPORT_MISMATCH");
  await expect(buildProductV4RuntimeBinding({ row: { ...row, courseId: "other" }, bundle, runId: "run" }, ports)).rejects.toThrow("COURSE_MISMATCH");
  const edge = { id: "dependency", upstreamEntityType: "idea" as const, upstreamEntityId: "idea", upstreamVersion: 1, upstreamHash: hash, downstreamEntityType: "article" as const, downstreamEntityId: "article", downstreamVersion: 1, downstreamHash: hash, freshness: "UP_TO_DATE" as const };
  const withEdge = { ...bundle, dependencies: [edge] };
  expect(productV4DependencyChecksum(withEdge, rows)).not.toBe(productV4DependencyChecksum(bundle, rows));
  expect(() => productV4DependencyChecksum({ ...bundle, dependencies: [{ ...edge, upstreamHash: "b".repeat(64) }] }, rows)).toThrow("DEPENDENCY_CHANGED");
});

test("source figures resolve through the DB course alias, verify bytes and omit expiring URLs", async () => {
  if (article.productType !== "article") throw new Error("Fixture requires article");
  const bytes = new Uint8Array([1, 2, 3]);
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const assetId = "b".repeat(64);
  const figureArticle = { ...article, visuals: [{ id: "figure", kind: "source_figure" as const, interactive: false as const, label: "Figure", description: "Source geometry", assetId, materialId: "material", sourceChecksum: hash, staticFallback: { type: "text" as const, summary: "Source", content: "Geometry" } }] };
  const figureBundle = { ...bundle, products: [figureArticle] };
  let deliveryUrl = "https://signed.example/first";
  let permission: "owned" | "unknown" = "owned";
  const figurePorts = { ...ports, async figure(input: { courseId: string; materialId: string; assetId: string }) {
    expect(input).toEqual({ courseId: "legacy-course", materialId: "material", assetId });
    return { ...input, schemaVersion: "source-figure.v1" as const, sourceChecksum: hash, sourcePackChecksum: hash, sourceDocumentId: "source-document", sourcePackImportId: "source-import", sourceVersion: 1, sourceVisualId: "source-visual", pageNumber: 1, crop: [0, 0, 1, 1] as [number, number, number, number], attribution: "Owned source", permission, publicationAllowed: permission !== "unknown", renderer: "pdfjs-5.4.296-pdf-parse-worker-2.4.5-napi-canvas-0.1.80-figure-v1" as const, pdfPointBbox: [0, 0, 1, 1], cropBox: [0, 0, 1, 1], transform: [1, 0, 0, 1, 0, 0], rotation: 0 as const, rounding: "floor-start-ceil-end" as const, variants: (["preview", "print"] as const).map(name => ({ name, key: `verified/${name}.png`, checksum, width: 1, height: 1, deliveryUrl })) };
  }, async download() { return bytes; } };
  const first = await buildProductV4RuntimeBinding({ row, bundle: figureBundle, runId: "run" }, figurePorts);
  deliveryUrl = "https://signed.example/renewed";
  expect((await buildProductV4RuntimeBinding({ row, bundle: figureBundle, runId: "run" }, figurePorts)).assetChecksum).toBe(first.assetChecksum);
  expect((await loadProductV4StaticFigureAssets(figureBundle, figurePorts))[assetId]).toEqual({ bytes, mimeType: "image/png", sourceChecksum: hash, attribution: "Owned source" });
  expect((await loadDiktatWorkerAssets(figureBundle, figurePorts))[assetId]).toEqual({ bytes, mimeType: "image/png", sourceChecksum: hash, attribution: "Owned source" });
  await expect(loadProductV4StaticFigureAssets(figureBundle, { ...figurePorts, download: async () => new Uint8Array([4]) })).rejects.toThrow("BYTES_CHANGED");
  await expect(loadDiktatWorkerAssets(figureBundle, { ...figurePorts, download: async () => new Uint8Array([4]) })).rejects.toThrow("BYTES_CHANGED");
  permission = "unknown";
  await expect(loadProductV4StaticFigureAssets(figureBundle, figurePorts)).rejects.toThrow("NOT_AUTHORIZED");
  await expect(loadDiktatWorkerAssets(figureBundle, figurePorts)).rejects.toThrow("NOT_AUTHORIZED");
});


test("Next serverless verification uses its validated embedded build identity", async () => {
  const previous = process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
  try {
    process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify(runtime);
    expect(await readProductV4RuntimeFingerprint()).toEqual(runtime);
    process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify({ ...runtime, fontChecksum: "invalid" });
    await expect(readProductV4RuntimeFingerprint()).rejects.toThrow("PRODUCT_V4_BUILD_RUNTIME_INVALID");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
    else process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = previous;
  }
});

test("logic build identity requires its own real manifest and ignores PDF runtime fields", async () => {
  const previous = process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
  try {
    process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify({ ...runtime, logicFingerprint: logicRuntime });
    expect(await readProductV4LogicRuntimeFingerprint()).toEqual(logicRuntime);
    expect(await readProductV4RuntimeFingerprint()).toEqual(runtime);
    process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify({ rendererChecksum: "invalid", fontChecksum: "invalid", logicFingerprint: logicRuntime });
    expect(await readProductV4LogicRuntimeFingerprint()).toEqual(logicRuntime);
    for (const invalid of [{ ...runtime }, { ...runtime, logicFingerprint: { ...logicRuntime, logicChecksum: "invalid" } }]) {
      process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify(invalid);
      await expect(readProductV4LogicRuntimeFingerprint()).rejects.toThrow("LOGIC_BUILD_RUNTIME_INVALID");
    }
    for (const key of ["logicChecksum", "contractChecksum", "playbookChecksum"] as const) expect(() => assertProductV4LogicRuntimeFingerprint(logicRuntime, { ...logicRuntime, [key]: "b".repeat(64) })).toThrow(`LOGIC_RUNTIME_MISMATCH:${key}`);
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME; else process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = previous;
  }
});

test("logic fingerprint changes with validator code but does not read browser or font files", async () => {
  const webRuntime = process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
  const computeRuntime = process.env.ZYX_COMPUTE_RUNTIME;
  const readFile = fs.readFileSync;
  let changedPath: string | undefined;
  let intercepted = false;
  const read = spyOn(fs, "readFileSync").mockImplementation(((...args: Parameters<typeof fs.readFileSync>) => {
    const filename = String(args[0]);
    if (filename.includes("playwright") || /katex[\\/]dist[\\/]/.test(filename) || filename.endsWith("app/globals.css")) throw new Error("LOGIC_BROWSER_OR_FONT_READ_FORBIDDEN");
    const content = Reflect.apply(readFile, fs, args) as string | Buffer;
    if (filename !== changedPath) return content;
    intercepted = true;
    const updated = `${content.toString()}\n// Changed logical validation dependency.\n`;
    return typeof content === "string" ? updated : Buffer.from(updated);
  }) as typeof fs.readFileSync);
  try {
    delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME;
    delete process.env.ZYX_COMPUTE_RUNTIME;
    const baseline = await readProductV4LogicRuntimeFingerprint();
    expect(baseline.logicChecksum).toMatch(/^[a-f0-9]{64}$/);
    for (const file of ["lib/zyra/canvas/validator.ts", "lib/zyra/canvas/expression.ts", "lib/materials/epsilon-delta.ts", "lib/compute/product-v4-verification-executor.ts", "lib/materials/quality-gates.ts", "lib/materials/diktat-visual-snapshot.ts", ...markdownValidationRuntimeFiles, ...learningUiValidationRuntimeFiles]) {
      changedPath = resolve(file); intercepted = false;
      const changed = await readProductV4LogicRuntimeFingerprint();
      expect(intercepted).toBe(true);
      expect(changed.logicChecksum).not.toBe(baseline.logicChecksum);
      if (([...markdownValidationRuntimeFiles, ...learningUiValidationRuntimeFiles] as readonly string[]).includes(file)) expect(changed.contractChecksum).not.toBe(baseline.contractChecksum);
      expect(() => assertProductV4LogicRuntimeFingerprint(baseline, changed)).toThrow("LOGIC_RUNTIME_MISMATCH:logicChecksum");
    }
    for (const file of ["lib/bundle/product-diktat-pdf.ts", "lib/bundle/product-pdf-selection.ts", "lib/materials/diktat-print-readiness.ts", "lib/materials/diktat-renderer-policy.ts", "lib/materials/diktat-static-visual.ts", "lib/materials/learning-ui-static.ts", "lib/materials/diktat-scene-svg.ts", "lib/materials/pdf-artifact-contract.ts"] as const) {
      expect(PRODUCT_V4_LOGIC_RUNTIME_FILES).not.toContain(file);
      changedPath = resolve(file); intercepted = false;
      expect(await readProductV4LogicRuntimeFingerprint()).toEqual(baseline);
      expect(intercepted).toBe(false);
    }
  } finally {
    read.mockRestore();
    if (webRuntime === undefined) delete process.env.NEXT_PUBLIC_V4_WEB_RUNTIME; else process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = webRuntime;
    if (computeRuntime === undefined) delete process.env.ZYX_COMPUTE_RUNTIME; else process.env.ZYX_COMPUTE_RUNTIME = computeRuntime;
  }
});

test("provider and reviewed browser version bind separate plans and cannot reuse receipts", async () => {
  const { deriveProductV4VerificationPlan } = await import("@/lib/bundle/product-v4-verification");
  const beforeProvider = process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
  const beforeVersion = process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION;
  try {
    process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "cloudflare";
    const cf = await buildProductV4RuntimeBinding({ row, bundle, runId: "run", purpose: "pdf" }, ports);
    process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "steel";
    process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION = cf.browserVersion;
    const steel = await buildProductV4RuntimeBinding({ row, bundle, runId: "run", purpose: "pdf" }, ports);
    const cfPlan = deriveProductV4VerificationPlan({ bundle, binding: cf });
    const steelPlan = deriveProductV4VerificationPlan({ bundle, binding: steel });
    expect(steel.browserProvider).toBe("steel");
    expect(steelPlan.planHash).not.toBe(cfPlan.planHash);
    process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION = "140.0.1.2";
    const changed = await buildProductV4RuntimeBinding({ row, bundle, runId: "run", purpose: "pdf" }, ports);
    expect(deriveProductV4VerificationPlan({ bundle, binding: changed }).planHash).not.toBe(steelPlan.planHash);
  } finally {
    if (beforeProvider === undefined) delete process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
    else process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = beforeProvider;
    if (beforeVersion === undefined) delete process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION;
    else process.env.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION = beforeVersion;
  }
});

test("external Product version two resolves its canonical versioned identity", () => {
  const dependency = { id: "edge-v2", upstreamEntityType: "product" as const, upstreamEntityId: "external", upstreamVersion: 2, upstreamHash: hash, downstreamEntityType: "article" as const, downstreamEntityId: article.id, downstreamVersion: article.version, downstreamHash: article.generationHash, freshness: "UP_TO_DATE" as const };
  const versioned = { type: "product" as const, id: "external:v2", courseId: "course", version: 2, hash, status: "published" };
  const selected = { ...bundle, dependencies: [dependency] };
  expect(productV4DependencyChecksum(selected, [...rows, versioned])).toMatch(/^[a-f0-9]{64}$/);
  expect(() => productV4DependencyChecksum(selected, [...rows, { ...versioned, id: "external" }])).toThrow("DEPENDENCY_CHANGED");
  expect(() => productV4DependencyChecksum(selected, [...rows, { ...versioned, status: "retired" }])).toThrow("DEPENDENCY_CHANGED");
});

test("V5 Article rules bind exact web and worker logic and print; unrelated docs do not", async () => {
  const envKeys = ["NEXT_PUBLIC_V4_WEB_RUNTIME", "ZYX_COMPUTE_RUNTIME", "ZYX_COMPUTE_BUILD_RUNTIME"] as const;
  const saved = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const original = fs.readFileSync;
  const articleV5 = resolve("lib/materials/article-v5.ts");
  const unrelated = resolve("README.md");
  let changed: string | undefined;
  let intercepted = false;
  const mock = spyOn(fs, "readFileSync").mockImplementation(((...args: Parameters<typeof fs.readFileSync>) => {
    const value = Reflect.apply(original, fs, args) as string | Buffer;
    if (String(args[0]) !== changed) return value;
    intercepted = true;
    const updated = value.toString().replace('"predict", "explore"', '"explore", "predict"');
    return typeof value === "string" ? updated : Buffer.from(updated);
  }) as typeof fs.readFileSync);
  const capture = async () => ({ ...await readProductV4RuntimeFingerprint(), logicFingerprint: await readProductV4LogicRuntimeFingerprint() });
  try {
    for (const key of envKeys) delete process.env[key];
    const original = await capture();
    changed = unrelated;
    expect(await capture()).toEqual(original);
    expect(intercepted).toBe(false);
    changed = articleV5;
    const updated = await capture();
    expect(intercepted).toBe(true);
    expect(updated.logicFingerprint.logicChecksum).not.toBe(original.logicFingerprint.logicChecksum);
    expect(updated.logicFingerprint.contractChecksum).not.toBe(original.logicFingerprint.contractChecksum);
    expect(updated.rendererChecksum).not.toBe(original.rendererChecksum);
    expect(updated.contractChecksum).not.toBe(original.contractChecksum);
    expect(updated.playbookChecksum).toBe(original.playbookChecksum);
    expect(updated.fontChecksum).toBe(original.fontChecksum);

    // The same build manifest feeds the hosted Next and Neon executor paths.
    process.env.NEXT_PUBLIC_V4_WEB_RUNTIME = JSON.stringify(original);
    const web = await capture();
    process.env.ZYX_COMPUTE_RUNTIME = "neon";
    process.env.ZYX_COMPUTE_BUILD_RUNTIME = JSON.stringify(original);
    expect(await capture()).toEqual(web);
    process.env.ZYX_COMPUTE_BUILD_RUNTIME = JSON.stringify(updated);
    const worker = await capture();
    expect(() => assertProductV4LogicRuntimeFingerprint(web.logicFingerprint, worker.logicFingerprint)).toThrow("LOGIC_RUNTIME_MISMATCH:logicChecksum");
    expect(() => assertProductV4RuntimeFingerprint(web, worker)).toThrow("RUNTIME_MISMATCH:rendererChecksum");
  } finally {
    mock.mockRestore();
    for (const key of envKeys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
