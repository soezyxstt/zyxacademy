import { expect, test } from "bun:test";
import { inspectAuthoringPdfPageCount, inspectAuthoringPdfText, inspectAuthoringTex } from "../../scripts/authoring/render-regression-diagnostics";
import { diktatPdfPageLimit, PRODUCT_DIKTAT_PRINT_PROFILE, PRODUCT_EXAM_DIKTAT_PRINT_PROFILE } from "@/lib/materials/diktat-renderer-policy";

test("TeX fields retain source location when JSON escapes become control characters", () => {
  const bad = JSON.parse(String.raw`{"latex":"\theta+\frac{1}{2}"}`);
  expect(inspectAuthoringTex({ products: [bad, { symbols: [{ conditionLatex: String.raw`x=\u03b8` }] }] })).toEqual([
    { code: "PREVIEW_TEX_CONTROL_CHARACTER", path: "products[0].latex" },
    { code: "PREVIEW_TEX_RAW_UNICODE_ESCAPE", path: "products[1].symbols[0].conditionLatex" },
  ]);
  expect(inspectAuthoringTex({ latex: String.raw`\theta+\frac{1}{2}`, meaningMarkdown: "Tab\twithin text; $θ=\u03c0$." })).toEqual([]);
});

test("Markdown inspects plain math fields/spans but allows actual Unicode and ordinary multiline TeX", () => {
  expect(inspectAuthoringTex({ bodyMarkdown: "Konten $$\nF=\theta\n$$", solutionMarkdown: "Hasil \\(x=\fabc\\)" })).toHaveLength(2);
  expect(inspectAuthoringTex({ latex: "\n x^2=1\n", bodyMarkdown: "Prose\t\n\n$$\n x^2=1\n$$" })).toEqual([]);
  expect(inspectAuthoringTex({ bodyMarkdown: String.raw`Harga \$10, dan $x=\$5+\theta$.` })).toEqual([]);
  expect(inspectAuthoringTex({ bodyMarkdown: "$$\nabla x$$" })[0]?.code).toBe("PREVIEW_TEX_CONTROL_CHARACTER");
  const unescapedInline = JSON.parse(String.raw`{"bodyMarkdown":"Arah $\nabla T$"}`);
  expect(inspectAuthoringTex(unescapedInline)).toEqual([
    { code: "PREVIEW_TEX_CONTROL_CHARACTER", path: "bodyMarkdown.math[0]" },
  ]);
  const unescapedRho = JSON.parse(String.raw`{"bodyMarkdown":"$a+\rho$"}`);
  expect(inspectAuthoringTex(unescapedRho)[0]?.code).toBe("PREVIEW_TEX_CONTROL_CHARACTER");
  expect(inspectAuthoringTex({ bodyMarkdown: "Harga $12.\n\nRumusan berikutnya $x=2$." })).toEqual([]);
});

test("PDF output rejects text the renderer leaked rather than actual mathematical Unicode", () => {
  expect(inspectAuthoringPdfText(String.raw`Sudut \u03b8 dan \u{1d465}, \theta`).map(issue => issue.code)).toEqual([
    "PREVIEW_PDF_RAW_UNICODE_ESCAPE", "PREVIEW_PDF_RAW_RENDER_TOKEN",
  ]);
  expect(inspectAuthoringPdfText("Sudut θ; percepatan 𝑎; jarak √2.")).toEqual([]);
  expect(inspectAuthoringPdfText("\uFFFD")[0]?.code).toBe("PREVIEW_PDF_RAW_RENDER_TOKEN");
});

test("the existing chapter and exam page caps stay at 4 and 15", () => {
  const chapter = diktatPdfPageLimit(PRODUCT_DIKTAT_PRINT_PROFILE);
  const exam = diktatPdfPageLimit(PRODUCT_EXAM_DIKTAT_PRINT_PROFILE);
  expect([chapter, exam]).toEqual([4, 15]);
  expect(inspectAuthoringPdfPageCount(chapter, chapter)).toEqual([]);
  expect(inspectAuthoringPdfPageCount(exam, exam)).toEqual([]);
  for (const [count, cap] of [[0, chapter], [1.5, chapter], [5, chapter], [16, exam]])
    expect(inspectAuthoringPdfPageCount(count, cap)[0]?.code).toBe("PREVIEW_DIKTAT_PAGE_BUDGET");
});
