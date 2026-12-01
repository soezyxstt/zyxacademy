/** Local/CI authoring diagnostics. Never a hosted verification receipt. */
export type AuthoringRenderIssue = { code: string; path: string };

const escapedUnicode = /\\u(?:[\da-f]{4}|\{[\da-f]{1,6}\})/i;
const accidentalTexControls = /[\u0008\u0009\u000c\u000d\u000b\u0000]/;
const accidentalTexLineBreak = /(?:^|[^\\])[\r\n](?:abla|eq|ewline|ight|ho)\b/;
const brokenPdfTokens = /\[object Object\]|\\undefined\b|\uFFFD|\\(?:frac|epsilon|delta|theta|text|sqrt|left|right)\b/;

export function inspectAuthoringTex(input: unknown): AuthoringRenderIssue[] {
  const issues: AuthoringRenderIssue[] = [];
  function inspectFormula(value: string, path: string) {
    if (escapedUnicode.test(value)) issues.push({ code: "PREVIEW_TEX_RAW_UNICODE_ESCAPE", path });
    if (accidentalTexControls.test(value) || accidentalTexLineBreak.test(value))
      issues.push({ code: "PREVIEW_TEX_CONTROL_CHARACTER", path });
  }
  function walk(value: unknown, path: string) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach((entry, index) => walk(entry, `${path}[${index}]`));
    for (const [key, field] of Object.entries(value)) {
      const fieldPath = path ? `${path}.${key}` : key;
      if (typeof field === "string") {
        if (/(?:^|[a-z])(?:Latex|Tex)$/.test(key) || key === "latex" || key === "tex") inspectFormula(field, fieldPath);
        if (/markdown$/i.test(key)) {
          // Only math spans, not tabs/line breaks in surrounding prose or tables.
          // Match a backslash-escaped dollar *within* a formula without ending the span.
          const math = /(?<!\\)\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|(?<![\\$])\$((?:\\.|[^$\n])+?)\$(?!\$)/g;
          for (const [index, match] of [...field.matchAll(math)].entries())
            inspectFormula(match[1] ?? match[2] ?? match[3] ?? match[4], `${fieldPath}.math[${index}]`);
        }
      } else walk(field, fieldPath);
    }
  }
  walk(input, "");
  return issues;
}

export function inspectAuthoringPdfText(text: string): AuthoringRenderIssue[] {
  const issues = [];
  if (escapedUnicode.test(text)) issues.push({ code: "PREVIEW_PDF_RAW_UNICODE_ESCAPE", path: "pdf.text" });
  if (brokenPdfTokens.test(text)) issues.push({ code: "PREVIEW_PDF_RAW_RENDER_TOKEN", path: "pdf.text" });
  return issues;
}

export function inspectAuthoringPdfPageCount(count: number, max: number): AuthoringRenderIssue[] {
  return Number.isInteger(count) && count > 0 && count <= max ? [] : [{ code: "PREVIEW_DIKTAT_PAGE_BUDGET", path: "pdf.pages" }];
}

export type PrintFormulaObservation = {
  inspected: number;
  clipped: Array<{ index: number; container: string; leftPixels: number; rightPixels: number }>;
};

/** Playwright serializes this function; avoid external closures. Only print has a fixed text area.
 * A reader's deliberately scrollable phone formula isn't a print diagnostic failure. */
export function inspectPrintFormulaBounds(): PrintFormulaObservation {
  const formulas = [...document.querySelectorAll<HTMLElement>("main.diktat .katex-html, .diktat .katex-html")];
  const clipped: PrintFormulaObservation["clipped"] = [];
  formulas.forEach((formula, index) => {
    // The outer KaTeX wrapper can fit while the actual inline glyph boxes are out of bounds.
    const glyphs = [...formula.querySelectorAll<HTMLElement>(".base")].flatMap(base => [...base.getClientRects()]);
    if (!glyphs.length) return;
    const left = Math.min(...glyphs.map(rect => rect.left));
    const right = Math.max(...glyphs.map(rect => rect.right));
    for (let scope = formula.parentElement; scope && scope !== document.body; scope = scope.parentElement) {
      const styles = getComputedStyle(scope);
      const known = [".formula-display", ".diktat-unit", ".diktat-table", ".diktat"].find(selector => scope!.matches(selector));
      if ((!known && !/^(?:hidden|clip|scroll|auto)$/.test(styles.overflowX)) || scope.clientWidth < 1) continue;
      const frame = scope.getBoundingClientRect();
      const low = frame.left + scope.clientLeft;
      const high = low + scope.clientWidth;
      if (low - left > 1 || right - high > 1) {
        clipped.push({ index, container: known ?? styles.overflowX,
          leftPixels: Math.round(Math.max(0, low - left)), rightPixels: Math.round(Math.max(0, right - high)) });
        break;
      }
    }
  });
  return { inspected: formulas.length, clipped };
}
