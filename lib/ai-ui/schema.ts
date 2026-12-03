import { z } from "zod";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";

const forbiddenUiMarkup = /<!--|<!doctype\b|<\/?[a-z][\w:-]*(?:\s(?:[^<>"']|"[^"]*"|'[^']*')*)?\/?>/i;
const forbiddenUiUrl = /\b(?:[a-z][a-z\d+.-]*:\/|(?:https?|mailto|geo|tel|sms|data|blob|javascript|vbscript|file|about|urn|news):(?=\S|$)|www\.[\w-]+\.)/i;
const opaqueUri = /(?<!\\)\b([a-z][a-z\d+.-]+):(?=[\w.%?#+@~!$&'()*+,;=:-])/gi;
const segmentRatio = /^(?:[A-Z]{1,3}\d{0,2}|\d+)(?=$|[\s=,;:)}\]$!?\\]|\.(?![\w.%]))/;
const protocolRelativeUrl = /(?:^|[\s(])\/\/(?:[\w-]+\.)+[\w-]+/;
const mathSpan = /(?<![\\$])\$\$(?!\$)[\s\S]+?\$\$(?!\$)|(?<![\\$])\$(?!\$)[^$\n]+\$(?!\$)|(?<!\\)\\\([\s\S]+?\\\)|(?<!\\)\\\[[\s\S]+?\\\]/;
const markdownLink = /\[[^\n]*?\]\s*\(|\]\s*\(|^\s*\[[^\]\n]+\]:\s*\S/;
const latexMarkdownLink = /\[[\s\S]*?\]\s*\(\s*(?:[\/#]|[a-z][a-z\d+.-]*:)/i;
// Match at the opening bracket so a link cannot hide its destination inside math.
const mathOrMarkdown = new RegExp(`(${mathSpan.source})|${markdownLink.source}`, "gm");
const uiReference = /\[\[[\s\S]*?\]\]/;

export function containsMarkdownVisual(value: string): boolean {
  return /(?:^|\r?\n)\s*:::|`{3,}\s*(?:zyx-visual|mermaid|desmos|graph|chart|flowchart|canvas|diagram)\b|<!--\s*__ZYX_|!\[[^\]\n]*\]\s*\(|\[\[\s*visual:/i.test(value);
}

export function isSafeAiUiText(value: string, latex = false): boolean {
  if (forbiddenUiMarkup.test(value) || forbiddenUiUrl.test(value) || protocolRelativeUrl.test(value) || uiReference.test(value)) return false;
  if (latex && latexMarkdownLink.test(value)) return false;
  const mathMatches = latex ? [] : [...value.matchAll(mathOrMarkdown)];
  if (mathMatches.some((match) => !match[1])) return false;
  for (const match of value.matchAll(opaqueUri)) {
    // Segment ratios use uppercase point names. A number on the right needs explicit math context.
    const right = value.slice(match.index + match[0].length);
    if (!/^[A-Z]{2,3}$/.test(match[1]) || !segmentRatio.test(right)) return false;
    if (/^\d/.test(right) && !latex && !mathMatches.some((span) => match.index > span.index && match.index < span.index + span[0].length)) return false;
  }
  return true;
}

export function parseAiResponseUiSpec(input: unknown) {
  const spec = parseSafeLearningUiSpec(input);
  if (!spec) return null;
  const values: Array<[string, unknown]> = [["", spec]];
  while (values.length) {
    const [key, value] = values.pop()!;
    if (typeof value === "string" && !isSafeAiUiText(value, key === "latex")) return null;
    if (value && typeof value === "object") values.push(...Object.entries(value));
  }
  return spec;
}

export { parseAiResponseUiSpec as parseOpsAiResponseUiSpec };

/** Keep the provider-facing catalog small; the complete shared validator remains authoritative. */
export const aiResponseUiInputSchema = z.object({
  version: z.literal(1),
  layout: z.enum(["standard", "compact"]).optional(),
  blocks: z.array(z.record(z.string(), z.unknown())).min(1).max(32)
    .describe("Shared typed blocks: markdown, steps, collapsible, formula_card, callout, graph, scene_3d, interactive_visual. Follow the system UI format; no arbitrary actions or executable content."),
}).strict().superRefine((value, ctx) => {
  if (!parseAiResponseUiSpec(value)) ctx.addIssue({ code: "custom", message: "Use bounded presentation blocks without HTML, links, embedded directives or actions." });
});
