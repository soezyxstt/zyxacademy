import { INLINE_MARKDOWN_IMAGE } from "@/lib/markdown-compiler";
import { splitScientificText } from "@/lib/math/text-segments";
import idLearningMessages from "@/messages/id/learning.json";
import enLearningMessages from "@/messages/en/learning.json";

export type SemanticEmphasisTone = "remember" | "avoid" | "caution" | "definition" | "formula";

function withoutClosingBacktick(value: string): string {
  return value.endsWith("`") ? value.slice(0, -1) : value;
}

/** Match the next token using the same precedence for rendering and image detection. */
export function matchMarkdownInline(text: string, index: number) {
  const remaining = text.slice(index);
  if (remaining.startsWith("\\$") || remaining.startsWith("\\[") || remaining.startsWith("\\(")) {
    let slashCount = 1;
    for (let before = index - 1; before >= 0 && text[before] === "\\"; before--) slashCount++;
    if (remaining.startsWith("\\$") ? slashCount % 2 === 1 : slashCount % 2 === 0) {
      return { kind: "escape", length: 2, value: remaining.slice(0, 2) } as const;
    }
  }
  if (remaining.startsWith("`")) {
    const first = splitScientificText(remaining)[0];
    if (first?.type === "code") {
      return { kind: "literal-code", length: first.sourceLength, value: first.value, display: first.display } as const;
    }
  }

  const emphasis = remaining.match(/^\[\[emphasis:(remember|avoid|caution|definition|formula)\]\]([\s\S]*?)\[\[\/emphasis\]\]/i);
  if (emphasis) {
    const tone = emphasis[1].toLowerCase() as SemanticEmphasisTone;
    const translated = enLearningMessages.markdown.emphasis[tone];
    const prefix = new RegExp(`^\\s*(?:${idLearningMessages.markdown.emphasis[tone]}|${translated})(?=\\s|[:.!-]|$)\\s*[:.!-]?\\s*`, "i");
    return { kind: "emphasis", length: emphasis[0].length, tone, value: emphasis[2].replace(prefix, "") } as const;
  }

  const display = remaining.match(/^`?\$\$([\s\S]+?)\$\$`?/) || remaining.match(/^`?\\\[([\s\S]+?)\\\]`?/);
  const displayMath = display ?? (remaining.match(/^`?\$\$([\s\S]*)$/) || remaining.match(/^`?\\\[([\s\S]*)$/));
  if (displayMath) {
    return { kind: "math", length: displayMath[0].length, value: withoutClosingBacktick(displayMath[1]), display: true, unclosed: !display } as const;
  }

  const inline = remaining.match(/^`?\$([^$]+?)\$`?/) || remaining.match(/^`?\\\(([\s\S]+?)\\\)`?/);
  const inlineMath = inline ?? (remaining.match(/^`?\$([^$]+)$/) || remaining.match(/^`?\\\(([\s\S]+)$/));
  if (inlineMath) {
    const value = withoutClosingBacktick(inlineMath[1]);
    if (inline || /[+\-*/=\\_^<> ]/.test(value) || value.length > 5) {
      return { kind: "math", length: inlineMath[0].length, value, display: false, unclosed: !inline } as const;
    }
  }

  const reference = remaining.match(/^\[\[(.*?)\]\]/);
  if (reference) return { kind: "reference", length: reference[0].length, value: reference[1].trim() } as const;

  const image = remaining.match(INLINE_MARKDOWN_IMAGE);
  if (image) return { kind: "image", length: image[0].length, alt: image[1], src: image[2] } as const;

  const link = remaining.match(/^\[(.*?)\]\((.*?)\)/);
  if (link) return { kind: "link", length: link[0].length, value: link[1], href: link[2] } as const;

  const url = remaining.match(/^(https?:\/\/[^\s<)]+)/);
  if (url) return { kind: "url", length: url[0].length, value: url[1] } as const;

  const bold = remaining.match(/^\*\*([\s\S]+?)\*\*/) || remaining.match(/^__([\s\S]+?)__/) ||
    remaining.match(/^\*\*([\s\S]+)$/) || remaining.match(/^__([\s\S]+)$/);
  if (bold) return { kind: "bold", length: bold[0].length, value: bold[1] } as const;

  const italic = remaining.match(/^\*([^*]+?)\*/) || remaining.match(/^_(.+?)_/) ||
    remaining.match(/^\*([^*]+)$/) || remaining.match(/^_(.+)$/);
  if (italic) return { kind: "italic", length: italic[0].length, value: italic[1] } as const;

  const code = remaining.match(/^`([^`]+?)`/) || remaining.match(/^`([^`]+)$/);
  if (code) return { kind: "code", length: code[0].length, value: code[1] } as const;

  return null;
}

/** Detects a whole formula paragraph, optionally promoting inline delimiters with closing punctuation. */
export function isStandaloneMathBlock(content: string, includeInline = false): boolean {
  const trimmed = content.trim().replace(/[.,]$/, "").trimEnd();
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) {
    const inner = trimmed.slice(2, -2);
    return inner.trim().length > 0 && !inner.includes("$$") && !inner.includes("\\[") && !inner.includes("\\]");
  }
  if (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length > 4) {
    const inner = trimmed.slice(2, -2);
    return inner.trim().length > 0 && !inner.includes("$$") && !inner.includes("\\[") && !inner.includes("\\]");
  }
  if (!includeInline) return false;
  if (trimmed.startsWith("$") && trimmed.endsWith("$") && trimmed.length > 2) {
    const inner = trimmed.slice(1, -1);
    return inner.trim().length > 0 && !inner.includes("$");
  }
  if (trimmed.startsWith("\\(") && trimmed.endsWith("\\)") && trimmed.length > 4) {
    const inner = trimmed.slice(2, -2);
    return inner.trim().length > 0 && !inner.includes("\\(") && !inner.includes("\\)");
  }
  return false;
}

export function markdownFormulaList(items: { text: string; ordered: boolean }[] = [], includeInline = false) {
  if (!items?.length || items[0].ordered) return null;

  const formulas = items.map(({ text }) => {
    const trimmed = (text || "").trim();
    if (isStandaloneMathBlock(trimmed, includeInline)) return { math: trimmed, note: undefined };
    const match = trimmed.match(/^(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])\s*(?:[:\u2014\u2013-]|untuk|dengan)?\s*([\s\S]*)$/i);
    return match ? { math: match[1], note: match[2]?.trim() || undefined } : null;
  });
  return formulas.filter(Boolean).length >= Math.ceil(items.length / 2) ? formulas : null;
}
