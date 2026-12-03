import { evaluateVisibility, resolvePropValue, VisibilityConditionSchema, type Spec } from "@json-render/core";
import { z } from "zod";
import { parseJsonRenderSpec } from "@/lib/assessment-ui-sdk/json-render-catalog";
import { parseAssessmentUiSpec, type AssessmentUiBlock, type AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { INLINE_MARKDOWN_IMAGE, parseCanonicalMarkdown } from "@/lib/markdown-compiler";
import { isStandaloneMathBlock, markdownFormulaList, matchMarkdownInline } from "@/lib/markdown-inline";
import { scientificValueToMathText } from "@/lib/math/scientific-format";
import { splitScientificText } from "@/lib/math/text-segments";
import { extractEmbeddedArticleParts } from "@/lib/tutor/answer-sanitizer";

export const quizAnswerSchema = z.union([
  z.number().int().nonnegative(),
  z.string(),
  z.array(z.number().int().nonnegative()),
  z.array(z.string()),
  z.object({
    text: z.string().optional().default(""),
    fileName: z.string().nullable().optional(),
    fileSize: z.string().optional(),
    fileKey: z.string().nullable().optional(),
  }),
]);

export type QuizAnswer = z.infer<typeof quizAnswerSchema>;
export type QuizAnswers = Record<string, QuizAnswer>;
export type EssayAnswer = Extract<QuizAnswer, { text: string }>;
export type QuizQuestion = {
  id: string;
  order: number;
  type: string;
  prompt: string;
  promptUi?: AssessmentUiSpec | Spec | null;
  options: string[];
  question_type?: string;
  questionType?: string;
  multiple?: boolean;
  origin?: "zyx_original" | "historical_reference" | "itb_example";
  sourceEventName?: string | null;
  sourceReferenceId?: string | null;
};

const inlineCodeSpan = String.raw`(?<!\x60)(\x60+)(?!\x60)([\s\S]*?)(?<!\x60)\1(?!\x60)`;

function closingMarkdownDelimiter(text: string, start: number, open: "[" | "("): number {
  const close = open === "[" ? "]" : ")";
  // Quoted titles and angle-bracket destinations can contain unpaired parentheses.
  const tokens = open === "["
    ? new RegExp(String.raw`\\.|${inlineCodeSpan}|[\[\]]`, "g")
    : /\\.|[()]|[ \t]+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|<[^<>\r\n]*>/g;
  tokens.lastIndex = start + 1;
  let depth = 1;
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[0] === open) depth++;
    else if (token[0] === close) depth--;
    if (depth === 0) return token.index;
  }
  return -1;
}

const markdownDestination = String.raw`<(?:\\.|[^<>\\\n])*>|(?:\\.|[^<>\\\s])+`;
// These patterns are applied to individual paragraphs, so titles cannot cross a blank line.
const markdownLinkTitle = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)`;
const quotePrefix = String.raw`[ \t]*(?:>[ \t]*)+`;
const blockquotePrefix = new RegExp("^" + quotePrefix, "gm");
const referenceDefinition = new RegExp(
  String.raw`^(?:${quotePrefix})? {0,3}\[((?:\\.|[^\[\]\\\n])+)\]:[ \t]*(?:\n(?:${quotePrefix})?[ \t]*)?(${markdownDestination})(?:(?:[ \t]+|[ \t]*\n(?:${quotePrefix})?[ \t]*)(?:${markdownLinkTitle}))?[ \t]*(?:\n|$)`,
);

function promptMarkdownSections(source: string) {
  const openingFence = new RegExp(String.raw`^(${quotePrefix})? {0,3}(?:(\x60{3,})(?!\x60)[^\x60\n]*|(~{3,})[^\n]*)(?:\n|$)`, "gm");
  const sections: { text: string; code: boolean }[] = [];
  let cursor = 0;
  for (let match = openingFence.exec(source); match; match = openingFence.exec(source)) {
    const quote = match[1];
    const quoteDepth = quote ? (quote.match(/>/g)?.length ?? 0) : 0;
    const marker = match[2] ?? match[3];
    const closingQuote = quoteDepth > 0 ? `(?:[ \\t]*>[ \\t]*){${quoteDepth}}` : "";
    const closingFence = new RegExp(`^${closingQuote} {0,3}${marker[0]}{${marker.length},}[ \\t]*(?:\\n|$)`, "gm");
    closingFence.lastIndex = openingFence.lastIndex;
    const closing = closingFence.exec(source);
    const body = source.slice(openingFence.lastIndex, closing?.index).replace(/\n$/, "");
    const strippedBody = quoteDepth > 0
      ? body.replace(new RegExp(`^(?: {0,3}> ?){1,${quoteDepth}}`, "gm"), "")
      : body;
    sections.push({ text: source.slice(cursor, match.index), code: false });
    sections.push({ text: strippedBody, code: true });
    cursor = closing ? closingFence.lastIndex : source.length;
    openingFence.lastIndex = cursor;
  }
  sections.push({ text: source.slice(cursor), code: false });
  return sections;
}

function referenceLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function visiblePromptInline(source: string, references: Set<string>): string {
  const tokens = new RegExp(
    String.raw`\\[\[(]|\$+|\\.|${inlineCodeSpan}|<!--[\s\S]*?-->|<img(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>|!?\[`,
    "gi",
  );
  let visible = "";
  let cursor = 0;
  for (let match = tokens.exec(source); match; match = tokens.exec(source)) {
    const token = match[0];
    if (token[0] === "$" || token === "\\[" || token === "\\(") {
      const math = matchMarkdownInline(source, match.index);
      if (math?.kind === "math" && !math.unclosed) {
        const end = match.index + math.length;
        tokens.lastIndex = source[end - 1] === "`" ? end - 1 : end;
      }
      continue;
    }
    if (token[0] === "\\" || token[0] === "`") continue;

    if (token.startsWith("<")) {
      visible += source.slice(cursor, match.index) + " ";
      cursor = tokens.lastIndex;
      continue;
    }

    const inlineImage = token === "![" ? INLINE_MARKDOWN_IMAGE.exec(source.slice(match.index)) : null;
    if (inlineImage) {
      visible += source.slice(cursor, match.index) + " ";
      cursor = match.index + inlineImage[0].length;
      tokens.lastIndex = cursor;
      continue;
    }

    const labelStart = tokens.lastIndex;
    const labelEnd = closingMarkdownDelimiter(source, labelStart - 1, "[");
    if (labelEnd < 0) continue;
    const suffix = source[labelEnd + 1];
    const linkEnd = suffix === "(" || suffix === "["
      ? closingMarkdownDelimiter(source, labelEnd + 1, suffix)
      : -1;
    const label = source.slice(labelStart, labelEnd);
    const image = token === "![";
    if (image) {
      const target = linkEnd < 0 ? "" : source.slice(labelEnd + 2, linkEnd);
      if (suffix === "(" || !references.has(referenceLabel(target || label))) continue;
    } else if (linkEnd < 0 && !references.has(referenceLabel(label))) {
      continue;
    }
    visible += source.slice(cursor, match.index);
    visible += image ? " " : visiblePromptInline(label, references);
    cursor = (linkEnd < 0 ? labelEnd : linkEnd) + 1;
    tokens.lastIndex = cursor;
  }
  return visible + source.slice(cursor);
}

function normalizePromptMarkdown(text: string, visibleOnly = false): string {
  const source = text.replace(/\r\n?/g, "\n");
  const sections = promptMarkdownSections(source);
  const references = new Set<string>();
  const paragraphs = sections.map((section) => section.code ? [] : section.text.split(/\n(?:[ \t]*\n)+/));
  if (visibleOnly) {
    for (const group of paragraphs) {
      for (const [index, paragraph] of group.entries()) {
        let remaining = paragraph;
        for (let definition = referenceDefinition.exec(remaining); definition; definition = referenceDefinition.exec(remaining)) {
          references.add(referenceLabel(definition[1]));
          remaining = remaining.slice(definition[0].length);
        }
        group[index] = remaining;
      }
    }
  }

  // Keep spans opaque while removing prose markup, including emphasis around a span.
  let marker = "\0";
  while (source.includes(marker)) marker += "\0";
  const literals: string[] = [];
  function protect(open: string, value: string, close: string) {
    return marker + (literals.push(open + value + close) - 1) + marker;
  }

  const prose = sections.map((section, index) => {
    if (section.code) return protect("\uE000", section.text, "\uE001");
    const content = visibleOnly
      ? paragraphs[index].map((paragraph) => visiblePromptInline(paragraph, references)).join("\n\n")
      : section.text;
    return splitScientificText(content).map((segment) => {
      if (segment.type === "text") return segment.value;
      if (segment.type === "code") return protect("\uE002", segment.value, "\uE003");
      const delimiter = segment.display ? "$$" : "$";
      return protect("\uE004", delimiter + segment.value.replace(/\s+/g, " ") + delimiter, "\uE005");
    }).join("");
  }).join("\n\n");
  return prose
    .replace(blockquotePrefix, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/(\*{1,3})(?=\S)([^\r\n]*?\S)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}])(_{1,3})(?=\S)([^\r\n]*?\S)\1(?![\p{L}\p{N}])/gu, "$2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(new RegExp(marker + "([0-9]+)" + marker, "g"), (_, index) => literals[Number(index)]);
}

function extractRenderedImageUrls(source: string): Set<string> | null {
  const images = new Set<string>();
  if (!source.includes("![")) return images;
  if (extractEmbeddedArticleParts(source)) return null;

  function collectInline(text: string) {
    if (!text.includes("![")) return;
    for (let index = 0; index < text.length;) {
      const token = matchMarkdownInline(text, index);
      index += token?.length ?? 1;
      switch (token?.kind) {
        case "image":
          if (token.src) images.add(token.src);
          break;
        case "bold":
        case "italic":
        case "emphasis":
          collectInline(token.value);
          break;
        case "link":
          // The first ]( closes the link label, including when it belongs to an image.
          break;
      }
    }
  }

  for (const block of parseCanonicalMarkdown(source)) {
    switch (block.type) {
      case "p":
        if (!isStandaloneMathBlock(block.content)) collectInline(block.content);
        break;
      case "h":
      case "blockquote":
        collectInline(block.content);
        break;
      case "list": {
        const formulas = markdownFormulaList(block.items);
        for (const [index, item] of block.items.entries()) {
          const formula = formulas?.[index];
          if (formula) collectInline(formula.note ?? "");
          else if (formulas || block.items[0]?.ordered || !isStandaloneMathBlock(item.text)) collectInline(item.text);
        }
        break;
      }
      case "table":
        for (const header of block.headers) collectInline(header);
        for (const row of block.rows) {
          for (const cell of row) collectInline(scientificValueToMathText(cell));
        }
        break;
      case "code":
      case "hr":
        break;
      default:
        // Preserve the saved stem when a specialized block needs its own renderer.
        return null;
    }
  }
  return images;
}

function isOutsideProtectedSpan(text: string, index: number): boolean {
  let fenced = 0;
  let inlineCode = 0;
  let math = 0;
  for (let i = 0; i < index; i++) {
    switch (text[i]) {
      case "\uE000": fenced++; break;
      case "\uE001": fenced = Math.max(0, fenced - 1); break;
      case "\uE002": inlineCode++; break;
      case "\uE003": inlineCode = Math.max(0, inlineCode - 1); break;
      case "\uE004": math++; break;
      case "\uE005": math = Math.max(0, math - 1); break;
    }
  }
  return fenced === 0 && inlineCode === 0 && math === 0;
}

function stripProtectedDelimiters(text: string): { plain: string; spans: Array<[number, number]> } {
  let plain = "";
  const spans: Array<[number, number]> = [];
  let openStart: number | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\uE000" || ch === "\uE002" || ch === "\uE004") {
      if (openStart === null) openStart = plain.length;
    } else if (ch === "\uE001" || ch === "\uE003" || ch === "\uE005") {
      if (openStart !== null) {
        spans.push([openStart, plain.length]);
        openStart = null;
      }
    } else {
      plain += ch;
    }
  }
  return { plain, spans };
}

function cutsProtectedSpan(spans: Array<[number, number]>, start: number, end: number): boolean {
  return spans.some(([s, e]) => (start > s && start < e) || (end > s && end < e));
}

function containsPromptStem(content: string, stem: string): boolean {
  const wordCharacter = /[\p{L}\p{N}\p{M}_]/u.source;
  const start = new RegExp(`^${wordCharacter}`, "u").test(stem) ? `(?<!${wordCharacter})` : "";
  const end = new RegExp(`${wordCharacter}$`, "u").test(stem) ? `(?!${wordCharacter})` : "";
  const literalStem = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(start + literalStem + end, "gu");

  if (/[\uE000-\uE005]/.test(stem)) {
    for (let match = pattern.exec(content); match; match = pattern.exec(content)) {
      if (isOutsideProtectedSpan(content, match.index)) return true;
    }
    return false;
  }

  const { plain, spans } = stripProtectedDelimiters(content);
  for (let match = pattern.exec(plain); match; match = pattern.exec(plain)) {
    if (!cutsProtectedSpan(spans, match.index, match.index + match[0].length)) return true;
  }
  return false;
}

function hasPromptMarkdown(block: AssessmentUiBlock, matchesStem: (content: unknown) => boolean): boolean {
  switch (block.type) {
    case "markdown":
      return matchesStem(block.content);
    case "collapsible":
      return block.defaultOpen === true && block.blocks.some((child) => hasPromptMarkdown(child, matchesStem));
    case "steps":
      // Both step presentations initially show the first step.
      return block.steps[0]?.blocks.some((child) => hasPromptMarkdown(child, matchesStem)) ?? false;
    default:
      return false;
  }
}

function hasJsonRenderPromptMarkdown(spec: Spec, matchesStem: (content: unknown) => boolean): boolean {
  const visited = new Set<string>();
  const context = { stateModel: spec.state ?? {} };

  function visit(id: string, openStep = false): boolean {
    if (visited.has(id) || !Object.hasOwn(spec.elements, id)) return false;
    visited.add(id);
    const element = spec.elements[id];
    if (!element) return false;
    if (element.visible !== undefined) {
      const visibility = VisibilityConditionSchema.safeParse(element.visible);
      if (!visibility.success || !evaluateVisibility(visibility.data, context)) return false;
    }

    const props = element.props ?? {};
    if (element.type === "Markdown") return matchesStem(resolvePropValue(props.content, context));
    if (element.repeat || !Array.isArray(element.children)) return false;
    const children = element.children;

    switch (element.type) {
      case "Stack":
        return children.some((child) => visit(child));
      case "CollapsibleSection":
        return props.defaultOpen === true && children.some((child) => visit(child));
      case "Steps": {
        if (props.collapsible === undefined || props.collapsible === false) {
          return children.length > 0 && visit(children[0]);
        }
        const defaultStepId = props.defaultOpenStepId;
        if (props.collapsible !== true || typeof defaultStepId !== "string") return false;
        const defaultStep = children.find((child) => spec.elements[child]?.props?.stepId === defaultStepId);
        return defaultStep !== undefined && visit(defaultStep, true);
      }
      case "StepItem":
        return (openStep || !props.collapsible) && children.some((child) => visit(child));
      default:
        return false;
    }
  }

  return visit(spec.root);
}

export function resolveQuizPromptContent(prompt: string, promptUi: unknown) {
  const stem = normalizePromptMarkdown(prompt);
  const visibleStem = normalizePromptMarkdown(prompt, true);
  const stemImages = extractRenderedImageUrls(prompt);
  const matchesStem = (content: unknown) => {
    if (typeof content !== "string" || !stemImages) return false;
    if (visibleStem && !containsPromptStem(normalizePromptMarkdown(content, true), visibleStem)) return false;
    if (stemImages.size) {
      const images = extractRenderedImageUrls(content);
      return images !== null && [...stemImages].every((url) => images.has(url));
    }
    return Boolean(visibleStem) || containsPromptStem(normalizePromptMarkdown(content), stem);
  };

  const jsonRender = parseJsonRenderSpec(promptUi);
  if (jsonRender) {
    return { markdown: stem && !hasJsonRenderPromptMarkdown(jsonRender, matchesStem) ? prompt : null, spec: jsonRender };
  }

  const spec = parseAssessmentUiSpec(promptUi);
  if (!spec?.blocks.length) return { markdown: prompt, spec: null };
  const markdown = stem && !spec.blocks.some((block) => hasPromptMarkdown(block, matchesStem)) ? prompt : null;
  return { markdown, spec };
}

export type QuizPlayerProps = {
  courseId: string;
  visualCourseId?: string;
  /** Owner of the authenticated server snapshot. Keep another account from restoring this draft. */
  expectedUserId?: string;
  /** Isolated client transport. No student endpoints or uploads are used when supplied. */
  transport?: { submit: (answers: Record<string, unknown>, durationSeconds: number) => Promise<void> };
  exam: {
    id: string;
    title: string;
    questions: QuizQuestion[];
    settings?: {
      timeLimitMinutes?: number;
      timeLimitSeconds?: number | null;
      canGoBack?: boolean;
      requireAllAnswered?: boolean;
      perQuestionTimerEnabled?: boolean;
      perQuestionTimers?: Record<string, number>;
      defaultQuestionTimerSeconds?: number;
      shuffleQuestions?: boolean;
      shuffleOptions?: boolean;
    };
  };
  attemptId: string;
  getRedirectPath?: (attemptId: string) => string;
  redirectBasePath?: string;
  initialAnswers?: Record<string, unknown>;
  startedAtMs?: number;
  closeAtMs?: number;
};

export type QuizSubmission = { answers: QuizAnswers; durationSeconds: number };

export interface QuizStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Keep recovery usable when the browser denies or fills localStorage. */
export function createQuizStorage(): QuizStorage {
  const fallback = new Map<string, string>();
  return {
    getItem(key) {
      if (fallback.has(key)) return fallback.get(key)!;
      try { return window.localStorage.getItem(key); } catch { return null; }
    },
    setItem(key, value) {
      // Keep the most recent draft even if only some storage operations fail.
      fallback.set(key, value);
      try { window.localStorage.setItem(key, value); } catch { /* memory recovery */ }
    },
    removeItem(key) {
      fallback.delete(key);
      try { window.localStorage.removeItem(key); } catch { /* storage unavailable */ }
    },
  };
}

export function quizStorageKeys(attemptId: string) {
  return {
    answers: `zyx-quiz-answers-${attemptId}`,
    flags: `zyx-quiz-flags-${attemptId}`,
    deadline: `zyx-quiz-timer-deadline-${attemptId}`,
    index: `zyx-quiz-index-${attemptId}`,
  };
}

function readRecord(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  } catch { return {}; }
}

/** Recover only known question answers, preserving valid server data if a draft is corrupt. */
export function readQuizAnswers(raw: string | null, questions: readonly QuizQuestion[], initial: Record<string, unknown> = {}): QuizAnswers {
  const stored = readRecord(raw);
  const entries = questions.flatMap(({ id }) => {
    const saved = quizAnswerSchema.safeParse(stored[id]);
    const value = saved.success ? saved : quizAnswerSchema.safeParse(initial[id]);
    return value.success ? [[id, value.data] as const] : [];
  });
  return Object.fromEntries(entries);
}

export function readQuizFlags(raw: string | null, questions: readonly QuizQuestion[]): Record<string, boolean> {
  const stored = readRecord(raw);
  return Object.fromEntries(questions.filter(({ id }) => typeof stored[id] === "boolean").map(({ id }) => [id, stored[id]])) as Record<string, boolean>;
}

export function readQuizIndex(raw: string | null, questionCount: number): number {
  if (!raw || questionCount <= 0) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= questionCount) return 0;
  return parsed;
}

export function asEssayAnswer(answer: unknown): EssayAnswer | undefined {
  return answer && typeof answer === "object" && !Array.isArray(answer)
    ? answer as EssayAnswer
    : undefined;
}

/** Checks whether a specific question has an existing valid answer from the student. */
export function isQuizAnswerComplete(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "string") return val.trim().length > 0;
  const essay = asEssayAnswer(val);
  return Boolean(essay && ((typeof essay.text === "string" && essay.text.trim()) || essay.fileName || essay.fileKey));
}

/** Checks whether a question allows selecting multiple answers. */
export function isMultipleChoiceQuestion(type?: string): boolean {
  return type === "multiple_choices" || type === "multi_select" || type === "checkbox";
}

/** Updates answer state for an option, supporting multi-select toggle. */
export function selectQuizOption(current: QuizAnswer | undefined, optionIndex: number, isMultiple: boolean): QuizAnswer {
  if (!isMultiple) return optionIndex;
  const currentIndices = Array.isArray(current)
    ? current.filter((value): value is number => typeof value === "number")
    : typeof current === "number" ? [current] : [];
  return currentIndices.includes(optionIndex)
    ? currentIndices.filter((idx) => idx !== optionIndex)
    : [...currentIndices, optionIndex].sort((a, b) => a - b);
}

export function formatQuizAnswers(questions: readonly QuizQuestion[], answers: QuizAnswers): QuizAnswers {
  return Object.fromEntries(questions.map((question) => {
    const value = answers[question.id];
    const empty = question.type === "short_answer" ? ""
      : question.type === "essay" ? { text: "", fileName: null, fileKey: null } : [];
    return [question.id, typeof value === "number" ? [value] : value ?? empty];
  }));
}

export function resolveQuizDuration(settings: QuizPlayerProps["exam"]["settings"]): number | null {
  if (settings?.timeLimitSeconds !== undefined) return settings.timeLimitSeconds;
  return (settings?.timeLimitMinutes ?? 15) * 60;
}

/** A stored duration clock can shorten the server deadline, but cannot extend it. */
export function resolveQuizDeadline({ stored, startedAtMs, closeAtMs, durationSeconds, now }: {
  stored: string | null;
  startedAtMs?: number;
  closeAtMs?: number;
  durationSeconds: number | null;
  now: number;
}): number | null {
  const close = typeof closeAtMs === "number" && Number.isFinite(closeAtMs) ? closeAtMs : null;
  // Ignore the old duration clock when the quiz only has a closing date.
  if (durationSeconds === null) return close;
  const saved = stored ? Number(stored) : NaN;
  const hasStart = typeof startedAtMs === "number" && Number.isFinite(startedAtMs);
  const serverDeadline = (hasStart ? startedAtMs : now) + durationSeconds * 1000;
  let deadline = Number.isFinite(saved) && saved > 0 ? saved : serverDeadline;
  if (hasStart) deadline = Math.min(deadline, serverDeadline);
  if (close !== null) deadline = Math.min(deadline, close);
  return deadline;
}

export function remainingQuizSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Lock before waiting for uploads, then take the answer snapshot exactly once. */
export function createQuizSubmissionGate() {
  let phase: "idle" | "waiting" | "sending" | "submitted" = "idle";
  return {
    get phase() { return phase; },
    async run({ waitForUploads, snapshot, submit, onSuccess }: {
      waitForUploads: () => Promise<void>;
      snapshot: () => QuizSubmission;
      submit: (payload: QuizSubmission) => Promise<unknown>;
      onSuccess: () => void;
    }): Promise<boolean> {
      if (phase !== "idle") return false;
      phase = "waiting";
      try {
        await waitForUploads();
        const payload = snapshot();
        phase = "sending";
        await submit(payload);
      } catch (error) {
        phase = "idle";
        throw error;
      }
      phase = "submitted";
      onSuccess();
      return true;
    },
  };
}

export async function waitForQuizUploads(uploads: Iterable<Promise<void>>, timeoutMs = 8000): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled(Array.from(uploads)),
      new Promise<void>((resolve) => { timeout = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}
