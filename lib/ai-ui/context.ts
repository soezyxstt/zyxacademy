import { learningUiVisibleText, parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";

/** Keep details visible in follow-up memory without changing stored display prose or its budget. */
export function appendAiUiContext(content: string, uiSpec: unknown, maxChars: number, parseUi = parseSafeLearningUiSpec): string {
  const limit = Math.max(0, Math.floor(maxChars));
  const ui = parseUi(uiSpec);
  const details = ui ? learningUiVisibleText(ui).trim() : "";
  if (!details) return content.slice(0, limit);
  const reserved = Math.min(details.length + 2, Math.floor(limit / 2));
  const prose = content.slice(0, limit - reserved);
  return `${prose}\n\n${details}`.slice(0, limit);
}
