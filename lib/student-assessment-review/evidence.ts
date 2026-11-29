/** A private display projection. Only pre-released choice labels, never a free response or attachment. */
export type ReviewEvidence = { order: number; result: "correct" | "revisit" | "manual"; kind: "choice" | "multi" | "short" | "essay"; receipt?: EssayReceipt; choice?: { selected: string; expected: string } };
export function reviewEvidence(order: number, type: string | undefined, correct: boolean | null, choice?: { selected?: string | null; expected?: string | null }): ReviewEvidence {
  const kind = type === "essay" ? "essay" : type === "short_answer" ? "short" : type === "multiple_choices" ? "multi" : "choice";
  const visible = correct === false && (kind === "choice" || kind === "multi") && choice?.expected
    ? { choice: { selected: (choice.selected ?? "").slice(0, 300), expected: choice.expected.slice(0, 300) } } : {};
  return { order, kind, ...visible, result: correct === null ? "manual" : correct ? "correct" : "revisit" };
}
export function summarizeReview(items: ReviewEvidence[]) {
  const counts = { correct: 0, revisit: 0, manual: 0 };
  for (const item of items) counts[item.result]++;
  const targets = items.filter(item => item.result === "revisit").slice(0, 2);
  if (!targets.length) targets.push(...items.filter(item => item.result === "correct").slice(0, 1));
  return { counts, targets };
}


// Classify presence only. No essay text, storage key or filename leaves this helper.
export type EssayReceipt = "text" | "file" | "both" | "blank";
export function essayReceipt(answer: unknown): EssayReceipt {
  const record = answer && typeof answer === "object" && !Array.isArray(answer) ? answer as Record<string, unknown> : {};
  const raw = Array.isArray(answer) ? answer[0] : typeof answer === "string" ? answer : record.text;
  const text = typeof raw === "string" && raw.trim().length > 0;
  const file = typeof record.fileKey === "string" && record.fileKey.trim().length > 0;
  return file ? (text ? "both" : "file") : text ? "text" : "blank";
}
