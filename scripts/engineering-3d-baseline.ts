import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { buildPublicArticleReadModel } from "@/lib/articles/structured-read-model";
import { buildRevisionArtifact, type RevisionPatchOperation, type ValidRevisionProductBundle } from "@/lib/authoring/revision-artifact";
import type { ModularAssessmentStore, StoredQuizQuestion } from "@/lib/authoring/modular-assessment-mcp";
import { buildSceneFrame, effectiveScenePlane, type SceneView } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { defaultSceneParameters, resolveScene, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { DEFAULT_SCENE_CAMERA, projectScene } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { scene3dSpecSchema, type Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import { buildDiskPartition, getDiskTeachingInitialSlice } from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import { buildSelfContainedKatexCss, compileProductDiktatHtml } from "@/lib/bundle/product-diktat-pdf";
import { inspectDiktatPrintReadiness } from "@/lib/materials/diktat-print-readiness";
import { renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { buildDiktatVisualSnapshot } from "@/lib/materials/diktat-visual-snapshot";
import { renderLearningUiStatic } from "@/lib/materials/learning-ui-static";
import { limitChapterUpgrade, limitScene } from "../tests/fixtures/authoring/chapter-article-upgrade";
import { engineeringDepthProbes, engineeringDepthScene } from "../tests/fixtures/engineering-3d-depth";
import { engineeringBaselineScenes, laminarPipeScene, straightWireScene } from "../tests/fixtures/engineering-3d-scenes";
import { buildLocalVerificationFixture } from "./authoring/local-verification-fixture";

const output = "artifacts/visual-quality/engineering-3d-baseline";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const elapsed = (start: number) => Number((performance.now() - start).toFixed(2));
const katexCss = buildSelfContainedKatexCss();

function previewDocument(html: string, title: string) {
  return `<!doctype html><html lang="id"><meta charset="utf-8"><title>${title}</title>
  <style>${katexCss}body{max-width:48rem;margin:1.5rem auto;padding:0 1rem;font:1rem/1.5 system-ui}
  td,th{padding:.1em .5em;text-align:left}</style><body>${html}</body></html>`;
}

function inspectScene(input: Scene3dSpec, overrides: Record<string, number> = {}, timeOverride?: number) {
  const spec = scene3dSpecSchema.parse(input);
  const values = { ...defaultSceneParameters(spec), ...overrides };
  const time = timeOverride ?? spec.animation?.min ?? 0;
  const model = resolveScene(spec, values, time);
  assert.deepEqual(model.errors, []);
  const plane = effectiveScenePlane(model, spec.view2d?.plane);
  const disk = model.revolutions[0];
  const teaching = disk?.diskTeaching;
  const selectedSlice = teaching ? getDiskTeachingInitialSlice(disk.slices, teaching) : 1;
  const inView = (view: SceneView) => {
    const frame = buildSceneFrame(spec, model, values, time, { view, plane, selectedSlice });
    assert(!frame.invalidPartition && !frame.invalidProfile);
    const projection = projectScene(frame, view, plane, spec.showAxes !== false);
    return {
      readouts: frame.readouts,
      marks: projection.drawing.length,
      grid: projection.grid.length,
      labels: projection.labels.map(({ label, x, y }) => ({ label, x, y })),
      sha256: digest(JSON.stringify(projection)),
    };
  };
  const partition = teaching ? buildDiskPartition(disk.range, disk.slices, teaching.sampleRule, x => disk.evaluate(x)[1]) : null;
  return {
    model, values, time, view: spec.defaultView ?? "3d", plane, selectedSlice,
    volumeTeaching: partition && { count: partition.slices.length, sample: partition.slices[selectedSlice - 1], sum: partition.sum },
    projections: { "3d": inView("3d"), "2d": inView("2d") },
  };
}

function checkEngineeringScenes() {
  const pipe = inspectScene(laminarPipeScene);
  assert.deepEqual(pipe.projections["3d"].readouts.map(({ value }) => value), [4, 3, 0, 2]);
  assert.deepEqual(pipe.projections["3d"].readouts, pipe.projections["2d"].readouts);
  assert.deepEqual(pipe.model.lines.filter(line => line.arrow).map(({ to }) => to), [[3, -1, 0], [4, 0, 0], [3, 1, 0]]);
  assert.deepEqual(inspectScene(laminarPipeScene, { peak: 6 }).projections["2d"].readouts.map(({ value }) => value), [6, 4.5, 0, 3]);

  for (const current of [3, -3, 0]) {
    const wire = inspectScene(straightWireScene, { current });
    assert.deepEqual(wire.projections["3d"].readouts.map(({ value }) => value), [10 * Math.abs(current), 5 * Math.abs(current)]);
    assert.deepEqual(wire.projections["3d"].readouts, wire.projections["2d"].readouts);
    const [flow, ...field] = wire.model.lines.filter(line => line.arrow);
    assert.equal(flow.to[2], current / 2);
    for (const { from, to } of field) {
      const dx = to[0] - from[0], dy = to[1] - from[1];
      const r = Math.hypot(from[0], from[1]);
      assert.equal(Math.abs(from[0] * dx + from[1] * dy), 0);
      assert.equal(from[0] * dy - from[1] * dx + 0, current);
      assert.equal(Math.hypot(dx, dy), Math.abs(current) / r);
    }
  }
}

function checkDepthRays() {
  const { yaw, pitch } = DEFAULT_SCENE_CAMERA;
  const horizontal: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const vertical: Vec3 = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)];
  const forward: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const boxes = inspectScene(engineeringDepthScene).model.boxes;
  // Centered boxes span 6 units, and the current projector fits x/y to 36%/35% half-extents.
  const focalDepth = 6 * 5;
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const corners = boxes.flatMap(({ size }) => Array.from({ length: 8 }, (_, i) =>
    size.map((length, axis) => (i & (1 << axis) ? 1 : -1) * length / 2) as Vec3));
  const halfSpan = (axis: Vec3, minimum: number) => Math.max(minimum,
    ...corners.map(corner => Math.abs(dot(axis, corner)) / (1 + dot(forward, corner) / focalDepth)));
  const scale = Math.min(520 * 0.36 / halfSpan(horizontal, 1.5), 330 * 0.35 / halfSpan(vertical, 1));
  const eye = forward.map(unit => -focalDepth * unit);
  for (const probe of engineeringDepthProbes) {
    const direction = forward.map((unit, axis) => unit + horizontal[axis] * (probe.x - 260) / (scale * focalDepth)
      - vertical[axis] * (probe.y - 165) / (scale * focalDepth));
    const depths = boxes.map(({ size }) => {
      const spans = size.map((length, axis) => {
        const near = (-length / 2 - eye[axis]) / direction[axis];
        const far = (length / 2 - eye[axis]) / direction[axis];
        return [Math.min(near, far), Math.max(near, far)];
      });
      const entry = Math.max(...spans.map(span => span[0]));
      assert(entry > 0 && entry < Math.min(...spans.map(span => span[1])));
      return entry;
    });
    depths.forEach((depth, index) => assert(Math.abs(depth - probe.depths[index]) < 0.0006));
    assert.equal(boxes[depths.indexOf(Math.min(...depths))].color, probe.expected);
  }
}

function onlyProduct<T extends "article" | "diktat">(bundle: ValidRevisionProductBundle, type: T) {
  const product = bundle.products.find(item => item.productType === type);
  assert(product?.productType === type);
  return product as Extract<typeof product, { productType: T }>;
}

async function authoringMeasurements() {
  const { updateModularQuestionExplanation } = await import("@/lib/authoring/modular-assessment-mcp");
  const setupStart = performance.now();
  const seed = buildLocalVerificationFixture().bundle;
  const revision = (original: ValidRevisionProductBundle, operations: RevisionPatchOperation[]) =>
    buildRevisionArtifact({ kind: "product", original, bundleId: "engineering-local-baseline", operations, incrementVersions: true });
  const upgraded = revision(seed, limitChapterUpgrade(onlyProduct(seed, "article"), onlyProduct(seed, "diktat"))).bundle as ValidRevisionProductBundle;
  const article = onlyProduct(upgraded, "article");
  // Preserve the guided investigation's two fixed points and add a separate editable point.
  const originalScene: Scene3dSpec = {
    summary: "Titik uji $P$ mengikuti hubungan yang sama dengan dua titik tetap, yaitu $y=2x+1$.",
    parameters: [{ id: "probe", label: "Masukan titik uji", min: 5, max: 8, step: 1, defaultValue: 5 }],
    points: [{ position: [3, 7, 0] }, { position: [4, 9, 0] }, { position: ["probe", "2*probe+1", 0], label: "$P$" }],
    readouts: [{ label: "Keluaran titik uji", expression: "2*probe+1" }],
  };
  const forArticle = (spec: Scene3dSpec) => ({
    ...limitScene,
    ui: { version: 1 as const, blocks: [{ id: "limit-coordinates", type: "scene_3d" as const, spec }] },
  });
  const edit = (spec: Scene3dSpec): RevisionPatchOperation => ({
    op: "set", target: { entityType: "article", entityId: article.id }, field: `visuals[${limitScene.id}]`,
    value: forArticle(spec),
  });
  const setup = revision(upgraded, [edit(originalScene)]);
  const setupMs = elapsed(setupStart);
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    const assertPreview = async (html: string, expected: [string, string]) => {
      assert(!html.includes("katex-error"));
      await page.setContent(previewDocument(html, "Visual revisi"));
      await page.evaluate(() => document.fonts.ready);
      const visible = await page.locator("tr").evaluateAll(rows =>
        rows.map(row => [...row.querySelectorAll("td")].map(cell => cell.textContent?.trim())));
      assert(visible.some(([label, value]) => label === expected[0] && value === expected[1]));
      assert(await page.locator("svg[role=img]").count() > 0);
    };

    const original = setup.bundle as ValidRevisionProductBundle;
    // Warm the same renderer and page separately from the timed editing operation.
    const warmupStart = performance.now();
    await assertPreview(renderDiktatStaticVisual(forArticle(originalScene)), ["Keluaran titik uji", "11"]);
    const warmupMs = elapsed(warmupStart);
    const articleStart = performance.now();
    const revisedScene = { ...originalScene, parameters: originalScene.parameters!.map(p => ({ ...p, defaultValue: 6 })) };
    const articleResult = revision(original, [edit(revisedScene)]);
    assert(articleResult.bytes.length > 0);
    const bundle = articleResult.bundle as ValidRevisionProductBundle;
    const changed = onlyProduct(bundle, "article");
    const sections = changed.sections.map(section => ({ ...section, sectionKind: section.kind }));
    const projected = buildPublicArticleReadModel(changed, sections, sections.flatMap(section =>
      section.blocks.map(block => ({ ...block, bagianArtikelId: section.id, content: block.contentMarkdown }))));
    const preview = projected.sections.flatMap(section => section.blocks).flatMap(block => block.visuals ?? [])
      .find(visual => visual.id === limitScene.id);
    assert(preview?.kind === "learning_ui");
    await assertPreview(renderDiktatStaticVisual(preview), ["Keluaran titik uji", "13"]);
    const articlePreviewMs = elapsed(articleStart);
    await page.screenshot({ path: join(output, "article-preview.png") });

    const articleReviewStart = performance.now();
    assert.deepEqual(changed.sections, onlyProduct(original, "article").sections);
    assert(articleResult.impact.derivedVisualChanges?.some(entry => entry.visualId === limitScene.id));
    const articleReviewMs = elapsed(articleReviewStart);
    const printStart = performance.now();
    const print = compileProductDiktatHtml({ article: changed, diktat: onlyProduct(bundle, "diktat") });
    await page.emulateMedia({ media: "print" });
    await page.setContent(print);
    await page.evaluate(() => document.fonts.ready);
    assert.deepEqual(await page.evaluate(inspectDiktatPrintReadiness), []);
    await page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true, path: join(output, "linked-diktat.pdf") });
    const pdfMs = elapsed(printStart);
    await page.emulateMedia({ media: "screen" });

    const questionSetupStart = performance.now();
    const wireBlockId = "field-scene";
    const explanation = { id: "field-note", type: "markdown" as const, content: "Medan magnet berbanding terbalik dengan jarak ke kawat." };
    const stem = { prompt: "Jika jarak ke kawat menjadi dua kali, bagaimana besar medan magnet berubah?", options: ["Menjadi setengah", "Menjadi dua kali"], correctIndices: [0] };
    let question: StoredQuizQuestion = {
      id: "field-question", courseId: "local-engineering", difficulty: "easy", questionType: "multiple_choice",
      tags: [], promptUi: null, acceptableAnswers: [], reviewStatus: "generated", ...stem,
      explanation: explanation.content,
      explanationUi: { version: 1, blocks: [explanation, { id: wireBlockId, type: "scene_3d", spec: straightWireScene }] },
    };
    const store: Pick<ModularAssessmentStore, "getQuizQuestion" | "updateQuizQuestionExplanation"> = {
      async getQuizQuestion(id) { return id === question.id ? question : null; },
      async updateQuizQuestionExplanation(id, payload) {
        assert.equal(id, question.id);
        question = { ...question, ...payload };
      },
    };
    const questionPreview = () => renderLearningUiStatic(question.explanationUi!, {
      renderCanvas: () => { throw new Error("Unexpected canvas in the assessment fixture"); },
    });
    await assertPreview(questionPreview(), ["Medan pada 2 cm", "30"]);
    const questionSetupMs = elapsed(questionSetupStart);
    const questionStart = performance.now();
    const revisedWire = { ...straightWireScene, parameters: straightWireScene.parameters!.map(parameter => ({ ...parameter, defaultValue: 4 })) };
    const receipt = await updateModularQuestionExplanation({
      questionId: question.id, kind: "quiz", patch: {
        op: "upsert_block", block: { id: wireBlockId, type: "scene_3d", spec: revisedWire },
      },
    }, store as ModularAssessmentStore);
    await assertPreview(questionPreview(), ["Medan pada 2 cm", "40"]);
    const questionPreviewMs = elapsed(questionStart);
    await page.screenshot({ path: join(output, "question-preview.png") });

    const questionReviewStart = performance.now();
    assert.deepEqual(receipt.blockIds, [explanation.id, wireBlockId]);
    assert.deepEqual(question.explanationUi?.blocks[0], explanation);
    assert.deepEqual({ prompt: question.prompt, options: question.options, correctIndices: question.correctIndices }, stem);
    const questionReviewMs = elapsed(questionReviewStart);
    return {
      browser: browser.version(),
      article: {
        setupMs, warmupMs, previewMs: articlePreviewMs, reviewAssertionsMs: articleReviewMs, pdfMs,
        patchRequests: 1, patchOperations: 1, retries: 0,
        reviewInvalidations: articleResult.impact.reviewInvalidations,
        derivedReviewRequirements: articleResult.impact.derivedReviewRequirements,
        derivedVisualChanges: articleResult.impact.derivedVisualChanges,
        priorDerivedReviewRequirements: setup.impact.derivedReviewRequirements,
        evidenceInvalidations: articleResult.impact.evidenceInvalidations,
      },
      question: {
        setupMs: questionSetupMs, previewMs: questionPreviewMs, reviewAssertionsMs: questionReviewMs,
        patchRequests: 1, patchOperations: 1, retries: 0, unitsForReview: [wireBlockId],
      },
    };
  } finally {
    await browser.close();
  }
}

checkEngineeringScenes();
checkDepthRays();
await mkdir(output, { recursive: true });
const scenes = await Promise.all(engineeringBaselineScenes.map(async ({ id, scene, visual }) => {
  const { model: _model, ...geometry } = inspectScene(scene);
  const print = renderDiktatStaticVisual(visual);
  assert(print.includes("<svg") && !print.includes("<script") && !print.includes("katex-error"));
  assert.equal(print, renderDiktatStaticVisual(structuredClone(visual)));
  const snapshot = buildDiktatVisualSnapshot(visual);
  assert.equal(snapshot.rendererVersion, "zyx-learning-ui-static-v4");
  const filename = `${id}-print.html`;
  await writeFile(join(output, filename), previewDocument(print, id));
  return { id, ...geometry, print: { filename, sha256: digest(print) }, snapshot };
}));
const baseline = { camera: DEFAULT_SCENE_CAMERA, depthProbes: engineeringDepthProbes, scenes };
await writeFile(join(output, "scenes.json"), JSON.stringify(baseline, null, 2));
console.log(`Recorded ${scenes.length} SVG and print scenes in ${output}/scenes.json`);

if (process.argv.includes("--authoring")) {
  const authoring = await authoringMeasurements();
  await writeFile(join(output, "authoring.json"), JSON.stringify(authoring, null, 2));
  console.log(JSON.stringify(authoring, null, 2));
}
