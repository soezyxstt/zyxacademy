import { normalizeMathInText } from "@/lib/math/math-normalizer";
import { splitScientificText } from "@/lib/math/text-segments";

/**
 * Keep the formula in the accessible name of a control. A MathML descendant
 * can be visible and exposed separately without contributing to that name.
 */
export function readerMathControlName(title: string): string | undefined {
  const segments = splitScientificText(title).flatMap(segment => segment.type === "text"
    ? splitScientificText(normalizeMathInText(segment.value))
    : [segment]);
  if (!segments.some(segment => segment.type === "math")) return undefined;
  return segments.map(segment => segment.value).join("").trim();
}

export function formatReaderTocTitle(title: string): string {
  return title
    .replace(/^Bagian\s+\d+(?:\.\d+)*(?:\s*[:.-])?\s*/i, "")
    .replace(/^\d+(?:\.\d+)*(?:\s*[:.-])?\s+/i, "")
    .trim();
}

export function resolveReaderBlockTitle(title: string | null | undefined, fallback: string, sectionTitle: string): string | null {
  const label = title?.trim() || fallback;
  if (label === sectionTitle || ["Teori", "Penjelasan inti", "Penjelasan", "Representasi Konseptual", "Representasi Matematis", "Rumus", "Rumus dan syarat", "Simbol, syarat, dan makna"].includes(label)) return null;
  return label;
}
