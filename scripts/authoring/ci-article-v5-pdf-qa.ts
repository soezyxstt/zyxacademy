import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { buildProductDraft } from "@/lib/authoring/product-draft-builder";
import { validateProductBundle } from "@/lib/bundle/product-validator";
import { compileProductDiktatHtml, PRODUCT_DIKTAT_FOOTER_TEMPLATE } from "@/lib/bundle/product-diktat-pdf";
import { inspectDiktatPrintReadiness } from "@/lib/materials/diktat-print-readiness";
import { diktatPdfPageLimit, isExamDiktat, PRODUCT_DIKTAT_PRINT_PROFILE, PRODUCT_EXAM_DIKTAT_PRINT_PROFILE } from "@/lib/materials/diktat-renderer-policy";
import { inspectAuthoringPdfPageCount, inspectAuthoringPdfText, inspectAuthoringTex, inspectPrintFormulaBounds, inspectReaderFormulaReachability, inspectReaderMathFade } from "./render-regression-diagnostics";
import { inspectPdfText } from "@/lib/compute/pdf-inspection";
import { runDraftPreview } from "./preview-product-draft";
import { buildLocalVerificationFixture } from "./local-verification-fixture";

const fixture = "tests/fixtures/authoring/article-v5-mixed.json";
const out = "artifacts/article-v5-runner-qa";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const executablePath = process.env.QA_CHROMIUM_PATH;
for (const key of ["DATABASE_URL", "NEON_API_KEY", "BETTER_AUTH_SECRET", "COMPUTE_SERVICE_SECRET", "AWS_SECRET_ACCESS_KEY", "STEEL_API_KEY", "CF_BROWSER_API_TOKEN"]) {
  assert.ok(!process.env[key], `Runner QA must not receive ${key}`);
}
assert.ok(!process.env.ZYX_COMPUTE_RUNTIME && !process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER, "Runner QA never selects a hosted renderer");
const sourceSha = process.env.GITHUB_SHA ?? Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
assert.match(sourceSha, /^[a-f0-9]{40}$/);

const input = await readFile(fixture);
const source = buildLocalVerificationFixture().bundle.products.find(p => p.productType === "article");
assert.ok(source);
const fixtureDraft: unknown = JSON.parse(input.toString("utf8"));
assert.deepEqual(inspectAuthoringTex(fixtureDraft), [], "The original fixture contains malformed TeX");
const built = buildProductDraft(fixtureDraft, {
  bundleId: "ci-article-v5-qa", courseId: source.courseId, chapterId: source.chapterId, creatorId: source.creatorId,
  createdAt: "2026-11-25T12:00:00Z", ideas: source.ideaLinks.map(({ id, version, semanticHash }) => ({ id, version, semanticHash })),
  sources: source.sourceRefs,
});
assert.ok(built.success, JSON.stringify(built.success ? [] : built.issues));
const admitted = validateProductBundle(built.bytes);
assert.ok(admitted.success);
assert.equal(admitted.data.manifest.schemaVersion, "product-bundle.v5");
const article = admitted.data.products.find(p => p.productType === "article");
const diktat = admitted.data.products.find(p => p.productType === "diktat");
assert.ok(article?.schemaVersion === "article.v5" && diktat?.schemaVersion === "diktat.v4");
assert.ok(article.sections.some(section => section.blocks.some(block => block.blockType === "guided_investigation")));
assert.deepEqual([diktat.sourceArticleId, diktat.sourceArticleVersion, diktat.sourceArticleHash], [article.id, article.version, article.generationHash]);

// Reuse the network-isolated reader preview for the synthetic asset + typed visual.
await runDraftPreview(["--input", fixture, "--out", path.join(out, "preview"), ...(executablePath ? ["--executable-path", executablePath] : [])]);
const preview = JSON.parse(await readFile(path.join(out, "preview/preview-report.json"), "utf8"));
assert.equal(preview.status, "preview_ready");
assert.equal(preview.checks.browser, "passed");
assert.equal(preview.checks.print, "passed");
function verifyScreenshots() {
  const views = preview.captures.filter((capture: { kind: string }) => capture.kind === "screenshot");
  for (const width of [380, 1536]) for (const theme of ["light", "dark"]) {
    assert.ok(views.some((capture: { productId: string; viewport: { width: number }; theme: string }) => capture.productId === article?.id && capture.viewport.width === width && capture.theme === theme), `Missing ${width} ${theme}`);
  }
}
verifyScreenshots();
const html = compileProductDiktatHtml({ article, diktat });
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 794, height: 1123 }, serviceWorkers: "block", colorScheme: "light" });
  const blocked: string[] = [];
  await context.route("**/*", route => {
    blocked.push(route.request().resourceType());
    return route.abort("blockedbyclient");
  });
  const page = await context.newPage();
  await page.emulateMedia({ media: "print" });
  await page.setContent(html, { waitUntil: "networkidle" });
  assert.deepEqual(await page.evaluate(inspectDiktatPrintReadiness), []);
  assert.ok(await page.locator(".katex").count() > 0, "No real formula blocks");
  const formulas = await page.evaluate(inspectPrintFormulaBounds);
  assert.ok(formulas.inspected > 0, "No formula geometry was measured");
  assert.deepEqual(formulas.clipped, [], "Canonical synthetic Diktat contains a clipped formula");
  const pdfOptions = { format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: PRODUCT_DIKTAT_FOOTER_TEMPLATE, preferCSSPageSize: true };
  const pdf = await page.pdf(pdfOptions);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const inspected = await inspectPdfText(pdf);
  const profile = isExamDiktat(diktat) ? PRODUCT_EXAM_DIKTAT_PRINT_PROFILE : PRODUCT_DIKTAT_PRINT_PROFILE;
  const maxPages = diktatPdfPageLimit(profile);
  assert.deepEqual(inspectAuthoringPdfPageCount(inspected.pageCount, maxPages), []);
  const normalized = inspected.text.normalize("NFKC").replace(/\s+/g, " ");
  assert.match(normalized, /Menghubungkan toleransi input dan keluaran/);
  assert.deepEqual(inspectAuthoringPdfText(inspected.text), []);
  const actualFormula = await page.locator(".formula-display .katex-html").first().evaluate(element => element.outerHTML);
  // Reproduce left clipping without whole-document horizontal overflow on real KaTeX.
  const overflow = await page.evaluate(() => {
    const formula = document.querySelector<HTMLElement>(".formula-display");
    const glyph = formula?.querySelector<HTMLElement>(".katex-html .base");
    if (!formula || !glyph) throw Error("QA_DISPLAY_FORMULA_REQUIRED");
    formula.style.overflow = "hidden";
    const distance = glyph.getBoundingClientRect().left - formula.getBoundingClientRect().left;
    glyph.style.transform = `translateX(-${distance + 24}px)`;
    return document.documentElement.scrollWidth > document.documentElement.clientWidth;
  });
  assert.equal(overflow, false, "Negative case must not trip the old page-wide check");
  const clippedProbe = await page.evaluate(inspectPrintFormulaBounds);
  assert.ok(clippedProbe.clipped.some(item => item.leftPixels >= 20), "Inner KaTeX clip should be caught");
  const reader = await context.newPage();
  await reader.setViewportSize({ width: 380, height: 844 });
  // Browser probe for the mobile reader policy: real KaTeX, real horizontal scroll.
  await reader.setContent(`<!doctype html><meta charset="utf-8"><main><div id="scroll"
    style="width:100px;overflow-x:auto;white-space:nowrap"><div id="math" style="width:300px">${actualFormula}</div></div></main>`);
  await reader.evaluate(() => {
    const glyph = document.querySelector<HTMLElement>(".katex-html .base")!;
    glyph.style.display = "inline-block";
    glyph.style.width = "260px";
  });
  const scrollReaderProbe = await reader.evaluate(inspectReaderFormulaReachability);
  assert.equal(scrollReaderProbe.inspected, 1);
  assert.deepEqual(scrollReaderProbe.clipped, [], "Reader must allow intentional horizontal scroll");
  await reader.locator("#scroll").evaluate(element => { element.scrollLeft = element.scrollWidth; });
  assert.deepEqual((await reader.evaluate(inspectReaderFormulaReachability)).clipped, [], "Reader must allow end-of-scroll");
  await reader.locator("#scroll").evaluate(element => { element.scrollLeft = 0; element.style.overflowX = "hidden"; });
  const hiddenReaderProbe = await reader.evaluate(inspectReaderFormulaReachability);
  assert.ok(hiddenReaderProbe.clipped.some(clip => clip.rightPixels >= 100), "Hidden reader glyphs must be flagged");
  await reader.locator("#scroll").evaluate(element => { element.style.overflowX = "auto"; });
  await reader.locator(".katex-html .base").first().evaluate(element => { (element as HTMLElement).style.transform = "translateX(-24px)"; });
  const negativeReaderProbe = await reader.evaluate(inspectReaderFormulaReachability);
  assert.ok(negativeReaderProbe.clipped.some(clip => clip.leftPixels >= 20), "Pre-start glyphs remain unreachable even with auto scroll");
  await reader.setContent(`<!doctype html><meta charset="utf-8"><main><div id="scaled" style="width:100px;overflow:hidden;transform:scaleX(2);transform-origin:left">${actualFormula}</div></main>`);
  await reader.evaluate(() => {
    const box = document.querySelector<HTMLElement>("#scaled .katex-html")!;
    const glyph = box.querySelector<HTMLElement>(".base")!;
    box.replaceChildren(glyph);
    glyph.style.cssText = "display:block;width:80px;overflow:hidden";
  });
  const scaledReaderProbe = await reader.evaluate(inspectReaderFormulaReachability);
  assert.ok(scaledReaderProbe.inspected > 0);
  assert.deepEqual(scaledReaderProbe.clipped, [], "CSS scale is not clipping when both boxes scale together");
  await reader.setContent(`<!doctype html><meta charset="utf-8"><main>
    <svg width="100" height="50" style="overflow:hidden"><foreignObject width="100" height="50" style="overflow:visible">
      <div xmlns="http://www.w3.org/1999/xhtml">${actualFormula}</div>
    </foreignObject></svg></main>`);
  await reader.evaluate(() => {
    const box = document.querySelector<HTMLElement>("foreignObject .katex-html")!;
    const glyph = box.querySelector<HTMLElement>(".base")!;
    box.replaceChildren(glyph);
    glyph.style.cssText = "display:block;width:130px;overflow:hidden";
  });
  const svgReaderProbe = await reader.evaluate(inspectReaderFormulaReachability);
  assert.ok(svgReaderProbe.clipped.some(clip => clip.rightPixels >= 29), "SVG viewport clipping must stay observable");
  // Match MathRegion's actual data marker and CSS in a separate, bounded probe.
  // A persistent gradient can hide physical glyphs even with zero bounds violations.
  await reader.setContent(`<!doctype html><meta charset="utf-8">
    <style>[data-math-overflow-right="true"] { mask-image: linear-gradient(to right, black calc(100% - 16px), transparent); }</style>
    <main><div id="faded" data-math-scroll data-math-overflow-right="true" style="width:100px;overflow:auto">
      <div style="width:99px">${actualFormula}</div></div>
    <div id="real-scroll" data-math-scroll data-math-overflow-right="true" style="width:100px;overflow:auto"><div style="width:300px">Scrollable</div></div></main>`);
  await reader.evaluate(() => {
    const region = document.querySelector<HTMLElement>("#real-scroll")!;
    // Simulate the same passive-scroll transition as MathRegion without credentials/fixtures.
    region.addEventListener("scroll", () => {
      if (region.scrollWidth - region.clientWidth - region.scrollLeft > 2) region.dataset.mathOverflowRight = "true";
      else delete region.dataset.mathOverflowRight;
    }, { passive: true });
    // Put a renderable tail inside the region's border but under its right mask.
    const math = document.querySelector<HTMLElement>("#faded .katex-html")!;
    // Use only the terminal KaTeX box, so earlier boxes cannot add a real scrollbar.
    const boxes = [...math.querySelectorAll<HTMLElement>(".base")];
    const glyph = boxes.at(-1)!;
    math.replaceChildren(glyph);
    math.style.cssText = "display:block;width:95px";
    glyph.style.cssText = "display:inline-block;width:95px;overflow:hidden";
  });
  assert.equal(await reader.locator("#faded").evaluate(element => element.scrollWidth - element.clientWidth), 0);
  assert.deepEqual((await reader.evaluate(inspectReaderFormulaReachability)).clipped, [], "Stale fade fixture must fit geometrically");
  const fadeProbe = await reader.evaluate(inspectReaderMathFade);
  assert.deepEqual(fadeProbe, { checked: 2, stale: [0] }, "Terminal fade must fail only when mask persists");
  const restored = await reader.locator("#real-scroll").evaluate(element =>
    ({ left: element.scrollLeft, fade: (element as HTMLElement).dataset.mathOverflowRight }));
  assert.deepEqual(restored, {left:0,fade:"true"}, "Reader probe must restore initial scroll and its legitimate fade");
  await reader.close();
  // Verify a raw escape actually survives Chromium → PDF → text, not just a fabricated parser string.
  const raw = String.fromCharCode(92) + "u03b8";
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate(({token,pageLimit}) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = token;
    const diktat = document.querySelector(".diktat")!;
    diktat.prepend(paragraph);
    for (let i = 0; i < pageLimit; i++) {
      const forcedPage = document.createElement("p");
      forcedPage.style.breakBefore = "page";
      forcedPage.textContent = `Synthetic overflow page ${i + 1}`;
      diktat.after(forcedPage);
    }
  }, {token:raw,pageLimit:maxPages});
  const invalidTextPdf = await inspectPdfText(await page.pdf(pdfOptions));
  const rawProbe = inspectAuthoringPdfText(invalidTextPdf.text);
  assert.equal(inspectAuthoringPdfPageCount(invalidTextPdf.pageCount,maxPages)[0]?.code, "PREVIEW_DIKTAT_PAGE_BUDGET");
  assert.ok(rawProbe.some(issue => issue.code === "PREVIEW_PDF_RAW_UNICODE_ESCAPE"));
  assert.deepEqual(blocked, [], "Print probes tried to fetch external resources");
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, "canonical-synthetic-diktat.pdf"), pdf);
  await writeFile(path.join(out, "synthetic-v5-learning.zip"), built.bytes);
  const report = {
    classification: "synthetic-runner-qa-only", officialEvidence: false, publicationPermitted: false,
    sourceSha, fixtureSha256: sha256(input), archiveSha256: sha256(built.bytes), bundleChecksum: admitted.data.checksum,
    article: { id: article.id, generationHash: article.generationHash, schemaVersion: article.schemaVersion },
    diktat: { id: diktat.id, generationHash: diktat.generationHash, schemaVersion: diktat.schemaVersion },
    diagnosticChecks: { visualReview: "not_performed", profile, maxPages, formulas, probes: { clippedWithoutPageOverflow: clippedProbe.clipped, rawPdfText: rawProbe, overBudgetPdfPages: invalidTextPdf.pageCount,
      mobileReader: { intentionalScroll: scrollReaderProbe, hiddenGlyphs: hiddenReaderProbe, beforeScrollOrigin: negativeReaderProbe, scaledWithoutClipping: scaledReaderProbe, svgClipping: svgReaderProbe, terminalFade: fadeProbe } } },
    outputs: { browser: browser.version(), printHtmlSha256: sha256(html), pdfSha256: sha256(pdf), pageCount: inspected.pageCount, byteLength: pdf.length },
  };
  await writeFile(path.join(out, "qa-manifest.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
