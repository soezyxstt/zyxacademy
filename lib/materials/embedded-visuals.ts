import { sanitizeVisualSpec, type PublicVisualSpec } from "@/lib/articles/structured-read-model";
import type { Locale } from "@/lib/i18n/locale";

/** Shared Markdown embeds use the same non-executable contract as Article visuals. */
export const EMBEDDED_VISUAL_LANGUAGE = "zyx-visual";
export const MAX_EMBEDDED_VISUAL_LENGTH = 128 * 1024;

function withinVisualTreeLimit(value: unknown): boolean {
  const stack = [{ value, depth: 0 }];
  let nodes = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (++nodes > 12000 || item.depth > 40) return false;
    if (item.value && typeof item.value === "object") {
      for (const child of Object.values(item.value)) stack.push({ value: child, depth: item.depth + 1 });
    }
  }
  return true;
}

export function parseEmbeddedVisual(source: string): PublicVisualSpec | null {
  if (!source.trim() || source.length > MAX_EMBEDDED_VISUAL_LENGTH || new TextEncoder().encode(source).byteLength > MAX_EMBEDDED_VISUAL_LENGTH) return null;
  try {
    const input: unknown = JSON.parse(source);
    return withinVisualTreeLimit(input) ? sanitizeVisualSpec(input) : null;
  } catch {
    return null;
  }
}

/** Encodes only the same bounded public payload accepted by the Markdown reader. */
export function encodeEmbeddedVisual(input: unknown, locale: Locale = "id"): string | null {
  try {
    if (!withinVisualTreeLimit(input)) return null;
    const visual = sanitizeVisualSpec(input, locale);
    if (!visual) return null;
    // A literal Markdown fence inside authored text must stay inside its JSON string.
    const source = JSON.stringify(visual).replaceAll("`", "\\u0060");
    return parseEmbeddedVisual(source) ? `\`\`\`${EMBEDDED_VISUAL_LANGUAGE}\n${source}\n\`\`\`` : null;
  } catch { return null; }
}
