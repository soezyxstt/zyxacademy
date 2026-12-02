import { distinctVisualTitle, type AssessmentUiBlockInput } from "@/lib/assessment-ui-sdk/schema";
import { splitScientificText } from "@/lib/math/text-segments";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas/contracts";
import { collectArticleVisualIds, materializeArticleParts } from "./article-parts";
import { hasEnglishPresentation, localizeContentPresentation } from "./content-translations";
import type { AuthoredDiktatUnits } from "./diktat-v4";
import { initialSceneState, sceneVisible } from "./interactive-scene";
import type { VisualSpec } from "./visual-contract";

export type DiktatPrintLanguage = "id" | "en";

/** Removes the leading Markdown title already printed in the document header. */
export function withoutRepeatedDocumentHeading(markdown: string): string {
  return markdown.replace(/^\s*#\s+[^\r\n]+\r?\n/, "").trimStart();
}

const sentences = new Intl.Segmenter("id", { granularity: "sentence" });
const collapseWhitespace = (text: string) => text.trim().replace(/\s+/g, " ");
// Internal whitespace can carry Markdown structure.
export const proseFieldKey = (text: string) => text.trim().replace(/\r\n?/g, "\n");

/** Compare prose within one figure and its pin, leaving structured Markdown intact. */
export function visualPrintProse(title: string) {
  const titleKey = collapseWhitespace(title);
  const renderedFields = new Set<string>();
  const paragraphs = new Set<string>();
  const renderedSentences = new Set<string>();
  return (text: string, markdown = false) => {
    const fieldKey = proseFieldKey(text);
    if (!fieldKey || renderedFields.has(fieldKey)) return "";
    renderedFields.add(fieldKey);
    if (markdown && /(?:^|\n)\s{0,3}(?:```|~~~|\$\$|\\\[)/.test(text)) return text;
    const fieldParagraphs = new Set<string>();
    const fieldSentences = new Set<string>();
    const counts = new Map<string, number>();
    const candidates = text.split(/\n[ \t]*\n/).map(paragraph => {
      const heading = paragraph.match(/^#{1,6}[ \t]+([^\n]+?)\s*$/)?.[1];
      const key = collapseWhitespace(paragraph);
      const label = heading ? collapseWhitespace(heading) : key;
      if (!label || label === titleKey || (!heading && label.replace(/[.!?]+$/, "").trimEnd() === titleKey)) return null;
      // Keep offsets so sentence boundaries never split inline math.
      const proseForSegmentation = paragraph.replace(/(?<!\\)\$(?:\\.|[^$\\\r\n])+\$|\\\(.*?\\\)/g, formula => "X".repeat(formula.length));
      if ((markdown && /(?:^|\n)\s*(?:[#>|]|[-+*]\s|\d+[.)]\s)|[\[\]_`*<>]/.test(proseForSegmentation))
        || splitScientificText(proseForSegmentation).some(segment => segment.type !== "text")) {
        return { paragraph, key, chunks: null };
      }
      const chunks = Array.from(sentences.segment(proseForSegmentation), ({ index, segment }) => {
        const text = paragraph.slice(index, index + segment.length).trim();
        const key = collapseWhitespace(text);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return { text, key };
      });
      return { paragraph, key, chunks };
    });
    const result = candidates.flatMap(candidate => {
      if (!candidate || paragraphs.has(candidate.key)) return [];
      const { paragraph, key, chunks } = candidate;
      fieldParagraphs.add(key);
      if (!chunks) return [paragraph];
      const unique = chunks.filter(({ key }) => {
        // Repeated answers can belong to different questions in the same field.
        if (!key || (counts.get(key) === 1 && renderedSentences.has(key))) return false;
        fieldSentences.add(key);
        return true;
      });
      if (unique.length === chunks.length) return [paragraph];
      return unique.length ? [unique.map(({ text }) => text).join(" ")] : [];
    }).join("\n\n");
    // Only later fields can reuse text from this passage.
    for (const paragraph of fieldParagraphs) paragraphs.add(paragraph);
    for (const sentence of fieldSentences) renderedSentences.add(sentence);
    return result;
  };
}

function canvasPrintText(canvas: CanvasSpec): string[] {
  // Static plots print equations in place of series names. Variables print
  // their default values and labels on every Canvas family.
  return [
    ...canvas.variables.map(variable => variable.label),
    ...(canvas.type === "function_plot" ? canvas.pointMarkers?.map(marker => marker.label) ?? [] : []),
    ...(canvas.type === "table" ? canvas.fallback.columns.map(column => column.label) : []),
  ];
}

function learningUiPrintText(block: AssessmentUiBlockInput, enclosingTitle: string, prose: (value: string, markdown?: boolean) => string): string[] {
  if (block.type === "collapsible") return block.blocks.flatMap(child => learningUiPrintText(child, enclosingTitle, prose));
  if (block.type === "steps") return block.steps.flatMap(step => step.blocks.flatMap(child => learningUiPrintText(child, enclosingTitle, prose)));
  if (block.type === "graph" || (block.type === "interactive_visual" && block.kind === "canvas")) {
    const canvas = CanvasSpecSchema.parse(block.spec);
    const title = block.title ?? canvas.title;
    // A nested Canvas prints its alt text as the figure description.
    return [distinctVisualTitle(title, enclosingTitle) ?? "", ...canvasPrintText(canvas), visualPrintProse(title)(canvas.altText)];
  }
  // Register these summaries in print order because the visual fallback or
  // description can repeat them.
  if (block.type === "scene_3d") return [prose(String(block.spec.summary))];
  if (block.type === "interactive_visual" && (block.kind === "chart" || block.kind === "flowchart")) return [prose(String(block.spec.summary), true)];
  return [];
}

/** Authored visual text that the static renderer can place on the page. */
function visualPrintText(visual: VisualSpec, pin?: string): string[] {
  const uniqueProse = visualPrintProse(visual.label);
  const pinKey = pin === undefined ? undefined : proseFieldKey(pin);
  const matchesPin = (text: string) => pinKey !== undefined && pinKey === proseFieldKey(text);
  const prose = (text: string, markdown = false) => matchesPin(text) ? uniqueProse(pin ?? text, true) : uniqueProse(text, markdown);
  const text = [visual.label];
  switch (visual.kind) {
    case "learning_canvas":
      text.push(...canvasPrintText(visual.canvas));
      break;
    case "learning_ui":
      text.push(...visual.ui.blocks.flatMap(block => learningUiPrintText(block, visual.label, prose)), prose(visual.staticFallback.summary));
      if (visual.staticFallback.type === "text") text.push(prose(visual.staticFallback.content));
      break;
    case "interactive_scene": {
      const state = initialSceneState(visual);
      text.push(...visual.outputs.map(output => output.label),
        ...visual.shapes.flatMap(shape => shape.type === "text" && sceneVisible(shape, state) ? [shape.text] : []),
        prose(visual.staticFallback.summary), prose(visual.staticFallback.content));
      break;
    }
    case "interactive_document":
      text.push(prose(visual.printCaption), prose(visual.staticFallback.content));
      break;
    case "source_figure":
      if (visual.captionMarkdown) text.push(matchesPin(visual.captionMarkdown) ? prose(visual.captionMarkdown) : visual.captionMarkdown);
      break;
  }
  text.push(prose(visual.description), pin ? uniqueProse(pin, true) : "");
  return text.filter(Boolean);
}

/** A translated print edition needs authored printable copy for this source. */
export function hasEnglishDiktatPrint(
  diktat: { title: string; translations?: { en: { title?: string } }; units?: AuthoredDiktatUnits; visuals?: readonly VisualSpec[] },
  article?: { visuals?: readonly VisualSpec[] },
): boolean {
  if (!diktat.units) return false;
  if (localizeContentPresentation({ title: diktat.title, translations: diktat.translations }, "en").title !== diktat.title) return true;
  const visuals = new Map((article?.visuals ?? diktat.visuals ?? []).map(visual => [visual.id, visual]));
  const visualHasEnglish = (id: string, pin?: string, englishPin = pin) => {
    const visual = visuals.get(id);
    if (!visual || (pin === englishPin && !hasEnglishPresentation(visual))) return false;
    const original = visualPrintText(visual, pin);
    let position = 0;
    return visualPrintText(localizeContentPresentation(visual, "en"), englishPin).some(text => {
      // An overlay can cause prose to disappear when it repeats a visible title
      // or fallback. An edition needs changed text that reaches the page.
      const match = original.indexOf(text, position);
      position = match + 1;
      return match < 0;
    });
  };
  return diktat.units.some(unit => unit.parts.some(part => {
    if (part.kind === "visual_ref") return visualHasEnglish(part.visualId, part.staticMarkdown, localizeContentPresentation(part, "en").staticMarkdown);
    if (hasEnglishPresentation(part)) {
      const english = localizeContentPresentation(part, "en");
      if (withoutRepeatedDocumentHeading(materializeArticleParts([part])) !== withoutRepeatedDocumentHeading(materializeArticleParts([english]))) return true;
    }
    return collectArticleVisualIds([part]).some(id => visualHasEnglish(id));
  }));
}
