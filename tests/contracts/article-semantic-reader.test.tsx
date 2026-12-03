import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { ArticleParts, normalizeSingleStatementFormula } from "@/components/course/article-parts";
import { InteractiveSceneRenderer } from "@/components/course/interactive-scene-renderer";
import { SceneSvg } from "@/components/course/interactive-scene-svg";
import { semanticArticleParts } from "@/tests/fixtures/product-learning/article-semantics";
import { machine } from "@/tests/visual/fixtures/interactive-scene-data";
import { articlePartSearchEntries } from "@/lib/materials/article-parts";
import { searchArticleContent, type PublicSectionReadModel } from "@/lib/articles/structured-read-model";
import { initialSceneState, interactiveSceneSchema } from "@/lib/materials/interactive-scene";
import learning from "@/messages/id/learning.json";

describe("V4 semantic reader", () => {
 test("renders formulas and step reasons mathematically with stable anchors", () => {
  const html = renderToStaticMarkup(<ArticleParts parts={semanticArticleParts} />);
  expect(html).toContain('data-step-id="cancel-step"');
  expect(html).toContain('data-symbol-id="c"');
  expect(html).toContain('data-math-layout="cases"');
  expect(html).toContain('class="katex"');
  expect(html).not.toContain('class="katex-error"');
  expect(html).not.toContain("undefined");
 });
 test("search reaches the exact step instead of only its parent block", () => {
  const section: PublicSectionReadModel = { id: "s", slug: "s", title: "Syarat", sectionNumber: "1", sectionKind: "topic", orderIndex: 0, learningObjective: "Penalaran", estimatedReadingMinutes: 1, parentSectionId: null, blocks: [{ id: "b", blockKey: "b", blockType: "worked_example", title: "Faktorisasi", orderIndex: 0, content: "A compatibility projection", parts: semanticArticleParts }] };
  const result = searchArticleContent([section], "bernilai bukan nol");
  expect(result[0].elementId).toBe("cancel-step");
  expect(result[0].snippet).toContain("bernilai bukan nol");
  expect(articlePartSearchEntries(semanticArticleParts).find((entry) => entry.id === "defined")?.text).toContain("tersedia");
 });
});

test("comparison math keeps each formula beside its meaning and domain", () => {
 const html = renderToStaticMarkup(<ArticleParts parts={[{ id: "compare", kind: "math_unit", layout: "comparison", relations: [{ id: "square", latex: "x^2", meaningMarkdown: "Kuadrat", conditionsMarkdown: "Domain real" }, { id: "root", latex: "\\sqrt{x}", meaningMarkdown: "Akar", conditionsMarkdown: "Domain nonnegatif" }], meaningMarkdown: "Bandingkan domain." }]} />);
 expect(html).toContain('data-math-layout="comparison"');
 expect(html.indexOf("Kuadrat")).toBeLessThan(html.indexOf("Domain real"));
 expect(html.indexOf("Domain real")).toBeLessThan(html.indexOf('data-relation-id="root"'));
 expect(html).not.toContain("border-l-2");
 expect(html).not.toContain("katex-error");
});

test("short legacy statements pair their formula and explanation without flattening long math", () => {
 const short = renderToStaticMarkup(<ArticleParts parts={[{ id: "real", kind: "math_unit", latex: "\\mathbb{R}\\supset\\mathbb{Q}", meaningMarkdown: "Rasional bagian dari real.", conditionsMarkdown: "Dalam bilangan real." }]} />);
 expect(short).toContain('data-math-pair="compact"');
 expect(short).toContain("Dalam bilangan real.");
 const long = renderToStaticMarkup(<ArticleParts parts={[{ id: "long", kind: "math_unit", latex: "x+".repeat(50)+"1", meaningMarkdown: "Rumus panjang." }]} />);
 expect(long).not.toContain('data-math-pair="compact"');
});

test("standalone inline equations stay scrollable in editorial mode without altering shared Markdown defaults", () => {
 for (const content of ["$D=(-5)^2-4(1)(6)=25-24=1>0$.", "$$x=1$$,", "\\(x=1\\)."] ) {
  const html=renderToStaticMarkup(<MarkdownRenderer content={content} standaloneInlineMath />);
  expect(html).toContain('data-content-kind="formula"');
  expect(html).toContain('data-math-scroll');
  expect(html).not.toMatch(/<[^>]+>\.<\//);
 }
 for (const inlineContent of ["$x=1$.", "\\(x=1\\)", "\\(x=1\\)."]) {
  const sharedHtml = renderToStaticMarkup(<MarkdownRenderer content={inlineContent} />);
  expect(sharedHtml).not.toContain('data-content-kind="formula"');
  expect(sharedHtml).not.toContain('formula-focus');
 }
 const displayWithPunctuation = renderToStaticMarkup(<MarkdownRenderer content={"$$x=1$$."} />);
 expect(displayWithPunctuation).toContain('data-content-kind="formula"');
 const prose=renderToStaticMarkup(<MarkdownRenderer content={"Ambil $x=1$. Lalu hitung $y=2$."} standaloneInlineMath />);
 expect(prose).not.toContain('data-content-kind="formula"');
});


test("compound equations stack and precede meaning, conditions and symbols", () => {
 const html = renderToStaticMarkup(<ArticleParts parts={[{ id: "transform", kind: "math_unit", latex: "h(x)=Af(C(x-H))+K", meaningMarkdown: "Transformasi utama.", conditionsMarkdown: "Syarat utama.", symbolDefinitions: [{ id: "shift", latex: "H", meaningMarkdown: "Geseran horizontal." }] }]} />);
 const domain = renderToStaticMarkup(<ArticleParts parts={[{id: "domain", kind: "math_unit", latex: String.raw`D_h=\{x:C(x-H)\in D_f\}`, meaningMarkdown: "Domain baru."}]} />);
 expect(domain).not.toContain('data-math-pair="compact"');
 expect(html).not.toContain('data-math-pair="compact"');
 expect(html).not.toContain('data-math-symbols-disclosure');
 expect(html.indexOf('class="katex"')).toBeLessThan(html.indexOf("Transformasi utama."));
 expect(html.indexOf("Transformasi utama.")).toBeLessThan(html.indexOf("Syarat utama."));
 expect(html.indexOf("Syarat utama.")).toBeLessThan(html.indexOf('data-symbol-id="shift"'));
});

test("more than four symbol definitions default collapsed while preserving all content", () => {
 const symbols = ["h", "x", "f", "A", "C", "H", "K"].map((sym) => ({ id: `sym-${sym}`, latex: sym, meaningMarkdown: `Makna ${sym}` }));
 const html = renderToStaticMarkup(<ArticleParts parts={[{ id: "many-symbols", kind: "math_unit", latex: "h(x)=Af(C(x-H))+K", meaningMarkdown: "Transformasi lengkap.", symbolDefinitions: symbols }]} />);
 expect(html).toContain('data-math-symbols-disclosure');
 expect(html).toContain('aria-expanded="false"');
 expect(html).toContain('hidden=""');
 expect(html).toContain("Keterangan simbol (7)");
 for (const sym of symbols) {
  expect(html).toContain(`data-symbol-id="${sym.id}"`);
  expect(html).toContain(sym.meaningMarkdown);
 }
 const symbolListHtml = html.slice(html.indexOf('data-math-symbols'));
 expect(symbolListHtml).not.toContain('data-content-kind="formula"');
});

test("single-statement gathered implications render inline on one line while preserving aligned and cases", () => {
 const gathered = String.raw`\begin{gathered}(u,v)\in\operatorname{grafik}(f)\\\Longrightarrow\\(H+u/C,K+Av)\in\operatorname{grafik}(h)\end{gathered}`;
 expect(normalizeSingleStatementFormula(gathered)).toBe(String.raw`(u,v)\in\operatorname{grafik}(f) \Longrightarrow (H+u/C,K+Av)\in\operatorname{grafik}(h)`);
 const aligned = String.raw`\begin{aligned}f(-x)&=f(x)\\f(-x)&=-f(x)\end{aligned}`;
 expect(normalizeSingleStatementFormula(aligned)).toBe(aligned);
 const cases = String.raw`|x|=\begin{cases}-x,&x<0\\x,&x\ge0\end{cases}`;
 expect(normalizeSingleStatementFormula(cases)).toBe(cases);
});

test("normalizes a reaction split before its arrow in both structured and Markdown formulas", () => {
  const left = String.raw`\mathrm{2MnO_4^-+3SO_3^{2-}+H_2O}`;
  const right = String.raw`\to\mathrm{2MnO_2+3SO_4^{2-}+2OH^-}`;
  const wrapped = String.raw`\begin{aligned}${left} \\ &${right}\end{aligned}`;
  expect(normalizeSingleStatementFormula(wrapped)).toBe(`${left} ${right}`);
  const html = renderToStaticMarkup(<MarkdownRenderer content={`$$\n${wrapped}\n$$`} />);
  expect(html).toContain(`<annotation encoding="application/x-tex">\n${left} ${right}\n</annotation>`);
  expect(html).not.toContain("\\begin{aligned}");
  expect(html).not.toContain("katex-error");

  expect(normalizeSingleStatementFormula(String.raw`\begin{align*}a & \\ \rightarrow b\end{align*}`)).toBe(String.raw`a \rightarrow b`);
  expect(normalizeSingleStatementFormula(String.raw`\begin{split}a\& \\ &= b\end{split}`)).toBe(String.raw`a\& = b`);
  expect(normalizeSingleStatementFormula(String.raw`\begin{gathered}a \\ \rightleftharpoons b\end{gathered}`)).toBe(String.raw`a \rightleftharpoons b`);
});

test("preserves derivations, separate equations and extra alignment tabs", () => {
  for (const latex of [
    String.raw`\begin{aligned}n &= cV \\ &= 2\end{aligned}`,
    String.raw`\begin{aligned}a &= b \\ c &= d\end{aligned}`,
    String.raw`\begin{aligned}a=b \\ &= c\end{aligned}`,
    String.raw`\begin{aligned}a\to b \\ &\to c\end{aligned}`,
    String.raw`\begin{split}a \\ &= b & c\end{split}`,
    String.raw`\begin{aligned}a \\ &= b \\ &= c\end{aligned}`,
  ]) {
    expect(normalizeSingleStatementFormula(latex)).toBe(latex);
  }
});

test("adjacent display equations form divided rows with independent scroll regions", () => {
  const html = renderToStaticMarkup(<MarkdownRenderer content={"$$a=1$$\n\n\\[b=2\\]\n\nTeks di antara rumus.\n\n$$c=3$$"} />);
  const stack = html.match(/<div[^>]*data-content-kind="formula-group"[^>]*>(.*?)<\/div><p/s)?.[1];
  expect(html).toContain("divide-border/60");
  expect(stack?.match(/data-content-kind="formula"/g)).toHaveLength(2);
  expect(stack?.match(/data-math-scroll="(?:true)?" role="region" tabindex="0"/g)).toHaveLength(2);
  expect(html.slice(html.indexOf("Teks di antara rumus.")).match(/data-content-kind="formula"/g)).toHaveLength(1);
  expect(renderToStaticMarkup(<MarkdownRenderer content="$$x=1$$" />)).not.toContain("formula-group");
});

test("interactive scene frames its description, controls and readout around a compact diagram", () => {
  const spec = interactiveSceneSchema.parse({ ...machine("scene", "Susunan persegi"), viewBox: { x: 0, y: 0, width: 360, height: 172 } });
  const renderScene = (description: string) => renderToStaticMarkup(
    <NextIntlClientProvider locale="id" timeZone="UTC" messages={{ learning }}>
      <InteractiveSceneRenderer spec={{ ...spec, description }} />
    </NextIntlClientProvider>,
  );
  const html = renderScene(spec.description);
  const trigger = html.match(/<button[^>]*role="combobox"[^>]*>/)?.[0];
  expect(trigger).toContain("border border-input bg-background");
  expect(trigger).toContain("data-scene-control");
  expect(trigger).toContain("aria-labelledby");
  expect(html).toContain('data-interactive-scene="true"');
  expect(html).toMatch(/<p class="[^"]*text-body-xs[^"]*"><span>Pilih langkah untuk membentuk susunan persegi\.<\/span><\/p>/);
  const diagramStart = html.indexOf('viewBox="0 0 360 172"');
  expect(html.lastIndexOf("data-scene-control")).toBeLessThan(diagramStart);
  expect(html.indexOf("tabular-nums")).toBeGreaterThan(diagramStart);
  expect(html).toContain("Persegi</span></span>: 1");
  expect(html).toContain("max-width:480px");
  expect(renderScene(` ${spec.label} `)).not.toMatch(/<p\b/);
  expect(renderScene(" ")).not.toMatch(/<p\b/);

  const print = renderToStaticMarkup(<SceneSvg spec={spec} state={initialSceneState(spec)} printable />);
  expect(print).toContain('style="width:100%;height:auto;overflow:hidden"');
  expect(print).not.toContain("max-width");
});
