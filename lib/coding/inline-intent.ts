import type { z } from "zod";
import type { codingHelpRequestSchema } from "./http-contracts";

type CodingContext = z.infer<typeof codingHelpRequestSchema>;
type CodingIntent = CodingContext["intent"];

const politePrefix = /^(?:(?:tolong|mohon|please)\s+|bantu(?:\s+saya)?(?:\s+untuk)?\s+|(?:bisa(?:kah)?|boleh(?:kah)?|dapatkah)(?:\s+(?:kamu|anda))?\s+|(?:can|could|would|will)\s+you\s+)/u;
const codeRequest = /^(?:buat(?:kan)?|bikin(?:kan)?|tulis(?:kan)?|perbaiki|benahi|ubah|ganti|rapikan|lengkapi|susun|write|generate|create|build|fix|repair|rewrite|refactor|edit|update|complete|implement)\s+(?:(?:saya|untuk\s+saya|sebuah|satu|contoh|baru|sederhana|lengkap|me|for\s+me|a|an|the|my|this|that|our|some|any|new|simple|small|short|complete|full|example|python(?:\s*3)?)\s+){0,6}(?:kode|program|skrip|script|code|function|fungsi)\b/u;
const noCodeRequest = /\b(?:(?:jangan|tanpa|tidak\s+perlu|tidak\s+usah|tak\s+perlu|tak\s+usah)\s+(?:(?:buat(?:kan)?|membuat|tulis(?:kan)?|menulis|berikan|memberikan)\s+)?(?:kode(?:nya)?|program|skrip|script)|(?:do\s+not|don['’]t|never|no\s+need\s+to)\s+(?:write|generate|create|produce|include|provide)\s+(?:(?:any|the|a|new|python)\s+){0,3}(?:code|program|script)|without\s+(?:any\s+)?code)\b/u;
const nonCodeForm = /^(?:outline|explanation|description|plan|pseudocode|dalam(?:\s+bentuk)?\s+(?:diagram|pseudocode|pseudokode)|(?:as|in)\s+(?:(?:an?|the)\s+)?(?:outline|flowchart|pseudocode))\b/u;

function requestsCode(question: string): boolean {
  let instruction = question.slice(0, 4_000).normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
  // Match a direct request, never a keyword inside quoted code or a question
  // about writing code. The caller supplies the learner's own prompt only.
  for (let i = 0; i < 4; i++) {
    const next = instruction.replace(politePrefix, "");
    if (next === instruction) break;
    instruction = next;
  }
  const request = instruction.match(codeRequest);
  return Boolean(request && !nonCodeForm.test(instruction.slice(request[0].length).trimStart()) && !noCodeRequest.test(instruction));
}

/**
 * Resolve the existing coding contract without a mode picker or AI classifier.
 * Pass a fresh editor snapshot and the learner's prompt, not a quoted passage
 * or an appended problem description. This selects an answer format only;
 * callers still require an explicit Apply action before replacing editor code.
 * Server access and assessment policy remain authoritative.
 */
export function resolveInlineCodingIntent({ context, question, intent }: {
  context?: CodingContext | null;
  question: string;
  intent?: CodingIntent;
}): CodingIntent | undefined {
  if (!context) return undefined;
  if (intent) return intent === "generate" && context.kind !== "playground" ? "hint" : intent;
  if (context.kind === "playground" && requestsCode(question)) return "generate";
  if (context.execution && ["syntax_error", "runtime_error", "timeout"].includes(context.execution.status)) return "explain_error";
  return context.code.trim() ? "review" : "hint";
}
