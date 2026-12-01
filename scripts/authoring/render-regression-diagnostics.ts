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
          const math = /(?<!\\)\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|(?<![\\$])\$((?:\\.|\n(?:abla|eq|ewline)\b|\r(?:ho|ight)\b|[^$\r\n])+?)\$(?!\$)/g;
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
      if ((!known && !/^(?:hidden|clip|scroll|auto)$/.test(styles.overflowX))) continue;
      const frame = scope.getBoundingClientRect();
      // Glyph rects are viewport coordinates; client metrics are untransformed CSS pixels.
      // Normalize axis-aligned CSS scale/zoom before comparing with getClientRects().
      const cssBox = scope.offsetWidth > 0 && scope.clientWidth > 0;
      const scale = cssBox ? frame.width / scope.offsetWidth : 1;
      // SVG/foreignObject clip ancestors have no offsetWidth. Their rendered
      // bounding rect already expresses the viewport aperture.
      const low = frame.left + (cssBox ? scope.clientLeft * scale : 0);
      const width = cssBox ? scope.clientWidth * scale : frame.width;
      if (width < 1) continue;
      const high = low + width;
      if (low - left > 1 || right - high > 1) {
        clipped.push({ index, container: known ?? styles.overflowX,
          leftPixels: Math.round(Math.max(0, low - left)), rightPixels: Math.round(Math.max(0, right - high)) });
        break;
      }
    }
  });
  return { inspected: formulas.length, clipped };
}

/** Reader only: allow intentional horizontal scrolling, but every glyph edge must
 * be reachable without programmatic scrolling of hidden/clip containers. */
export function inspectReaderFormulaReachability(): PrintFormulaObservation {
  const formulas = [...document.querySelectorAll<HTMLElement>("main .katex-html")];
  const clipped: PrintFormulaObservation["clipped"] = [];
  formulas.forEach((formula, index) => {
    const glyphs = [...formula.querySelectorAll<HTMLElement>(".base")].flatMap(base => [...base.getClientRects()]);
    if (!glyphs.length || !glyphs.some(rect => rect.width > 0 && rect.height > 0)) return;
    let left = Math.min(...glyphs.map(rect => rect.left));
    let right = Math.max(...glyphs.map(rect => rect.right));
    for (let scope = formula.parentElement; scope && scope !== document.body; scope = scope.parentElement) {
      const styles = getComputedStyle(scope);
      if (!/^(?:hidden|clip|scroll|auto)$/.test(styles.overflowX)) continue;
      const frame = scope.getBoundingClientRect();
      // Glyph rects are viewport coordinates; client metrics are untransformed CSS pixels.
      // Normalize axis-aligned CSS scale/zoom before comparing with getClientRects().
      const cssBox = scope.offsetWidth > 0 && scope.clientWidth > 0;
      const scale = cssBox ? frame.width / scope.offsetWidth : 1;
      // SVG/foreignObject clip ancestors have no offsetWidth. Their rendered
      // bounding rect already expresses the viewport aperture.
      const low = frame.left + (cssBox ? scope.clientLeft * scale : 0);
      const width = cssBox ? scope.clientWidth * scale : frame.width;
      if (width < 1) continue;
      const high = low + width;
      const scrollable = cssBox && /^(?:scroll|auto)$/.test(styles.overflowX);
      const span = scrollable ? Math.max(0, scope.scrollWidth - scope.clientWidth) * scale : 0;
      // RTL scroll origins are at the right edge (scrollLeft runs from -span to zero).
      // The geometry is at current scrollLeft, so find both ends of the user's range.
      const delta = scrollable ? scope.scrollLeft * scale : 0;
      const rtl = styles.direction === "rtl";
      const leftReach = low + (rtl ? -span : 0) - delta;
      const rightReach = high + (rtl ? 0 : span) - delta;
      if (leftReach - left > 1 || right - rightReach > 1) {
        clipped.push({ index, container: styles.overflowX, leftPixels: Math.round(Math.max(0, leftReach - left)),
          rightPixels: Math.round(Math.max(0, right - rightReach)) });
        break;
      }
      // Beyond this wrapper, only its aperture matters: intentionally offscreen
      // content is revealed inside it, not projected into outer wrappers.
      if (scrollable) {
        const reachableWidth = right - left;
        const logicalLeft = left + delta;
        const logicalRight = right + delta;
        left = Math.max(low, Math.min(logicalLeft - (rtl ? 0 : span), high - Math.min(reachableWidth, width)));
        right = Math.min(high, Math.max(logicalRight + (rtl ? span : 0), left + Math.min(reachableWidth, width)));
      }
    }
  });
  return { inspected: formulas.length, clipped };
}

/** Match MathRegion's data marker and the reader's actual CSS mask. A right fade
 * while more scroll is available is expected; a fade at the terminal is not. */
export async function inspectReaderMathFade(): Promise<{ checked: number; stale: number[] }> {
  const regions = [...document.querySelectorAll<HTMLElement>("main [data-math-scroll]")];
  const active = (region: HTMLElement) => region.dataset.mathOverflowRight === "true" &&
    getComputedStyle(region).maskImage !== "none";
  const candidates = regions.flatMap((region, index) => active(region) && region.clientWidth > 0
    ? [{ region, index, before: region.scrollLeft, top: region.scrollTop }] : []);
  if (!candidates.length) return { checked: 0, stale: [] };
  // React updates MathRegion in a passive scroll listener. Give both browser
  // and React multiple frames before checking or photographing the reader.
  const settle = async () => {
    for (let attempt = 0; attempt < 3; attempt++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  };
  try {
    for (const { region, top } of candidates)
      region.scrollTo({ left: getComputedStyle(region).direction === "rtl" ? 0 : region.scrollWidth, top, behavior: "instant" });
    await settle();
    const stale = candidates.flatMap(({ region, index }) => {
      const remaining = getComputedStyle(region).direction === "rtl"
        ? -region.scrollLeft : region.scrollWidth - region.clientWidth - region.scrollLeft;
      return remaining <= 2 && active(region) ? [index] : [];
    });
    return { checked: candidates.length, stale };
  } finally {
    for (const { region, before, top } of candidates) region.scrollTo({ left: before, top, behavior: "instant" });
    await settle();
  }
}
