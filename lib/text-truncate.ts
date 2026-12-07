import { normalizeMathInText } from "./math/math-normalizer";
import { splitScientificText } from "./math/text-segments";

/**
 * Pure helpers for middle ellipsis truncation.
 *
 * Titles usually carry more meaning at the end than in the middle, so these
 * helpers keep the end of the string visible and hide the middle instead of
 * the conventional end ellipsis.
 *
 * All helpers are SSR safe and split on grapheme clusters via
 * `splitGraphemes`, so ZWJ emoji, flags, skin tone modifiers, and combining
 * marks are never torn apart.
 */

let graphemeSegmenter: Intl.Segmenter | null | undefined;

/**
 * Split `text` into grapheme clusters so ZWJ emoji, flag sequences, skin
 * tone modifiers, and combining marks stay in one piece. Uses
 * `Intl.Segmenter` with a grapheme granularity when available and falls
 * back to code point splitting via `Array.from` otherwise.
 */
export function splitGraphemes(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    try {
      graphemeSegmenter =
        typeof Intl !== "undefined" && "Segmenter" in Intl
          ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
          : null;
    } catch {
      graphemeSegmenter = null;
    }
  }
  if (graphemeSegmenter) {
    return Array.from(
      graphemeSegmenter.segment(text),
      (part) => part.segment,
    );
  }
  return Array.from(text);
}

export interface SplitForMiddleTruncateOptions {
  /**
   * Strings with at most this many grapheme clusters return `null` from
   * `splitForMiddleTruncate`, so short text renders normally.
   * Defaults to 12.
   */
  minLength?: number;
  /**
   * Share of the string length allocated to the tail before clamping.
   * Defaults to 0.35.
   */
  tailRatio?: number;
  /**
   * Minimum number of grapheme clusters kept in the tail. Defaults to 6.
   */
  minTailChars?: number;
  /**
   * Maximum number of grapheme clusters kept in the tail. Defaults to 18.
   */
  maxTailChars?: number;
}

export interface MiddleTruncateSplit {
  start: string;
  end: string;
}

export const DEFAULT_SPLIT_MIN_LENGTH = 12;
export const DEFAULT_TAIL_RATIO = 0.35;
export const DEFAULT_MIN_TAIL_CHARS = 6;
export const DEFAULT_MAX_TAIL_CHARS = 18;

function toFinite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Split `text` into a `{ start, end }` pair for pure CSS single line middle
 * ellipsis. Render `start` in a truncating flex child and `end` as a fixed
 * sibling (both with `whitespace-pre`, so boundary spaces are preserved
 * instead of collapsed at the ellipsis).
 *
 * The two parts partition the original string, so `start + end === text`.
 * When the container is wide enough both parts show in full and no ellipsis
 * appears; when it is narrow, only `start` shrinks and the CSS ellipsis lands
 * in the middle, keeping `end` fully visible.
 *
 * Returns `null` when the string has at most `minLength` grapheme clusters
 * (default 12), so short strings render normally without splitting.
 *
 * Tail length is
 * `Math.min(maxTailChars, Math.max(minTailChars, Math.round(len * tailRatio)))`
 * with defaults `tailRatio: 0.35`, `minTailChars: 6`, `maxTailChars: 18`,
 * additionally capped so `start` always keeps at least one grapheme cluster.
 */
export function splitForMiddleTruncate(
  text: string,
  options?: SplitForMiddleTruncateOptions,
): MiddleTruncateSplit | null {
  const chars = splitGraphemes(text);
  const len = chars.length;

  const minLength = Math.max(
    0,
    Math.floor(toFinite(options?.minLength, DEFAULT_SPLIT_MIN_LENGTH)),
  );
  if (len <= minLength) return null;

  const tailRatio = clampInt(
    toFinite(options?.tailRatio, DEFAULT_TAIL_RATIO),
    0,
    1,
  );
  const minTailChars = Math.max(
    0,
    Math.floor(toFinite(options?.minTailChars, DEFAULT_MIN_TAIL_CHARS)),
  );
  const maxTailChars = Math.max(
    0,
    Math.floor(toFinite(options?.maxTailChars, DEFAULT_MAX_TAIL_CHARS)),
  );

  const desiredTail = Math.round(len * tailRatio);
  let tailChars = Math.min(maxTailChars, Math.max(minTailChars, desiredTail));
  // Always leave at least one grapheme cluster for the start part.
  tailChars = clampInt(tailChars, 0, Math.max(0, len - 1));

  const startIndex = len - tailChars;
  return {
    start: chars.slice(0, startIndex).join(""),
    end: chars.slice(startIndex).join(""),
  };
}

/**
 * Pure JS middle truncation for contexts that truncate by character count
 * instead of by CSS, such as session titles or dialog titles.
 *
 * Returns `text` unchanged when it fits within `maxLength` grapheme
 * clusters. Otherwise the result fits exactly within `maxLength` grapheme
 * clusters: about 55 percent of the kept budget goes to the start and about
 * 45 percent to the end, joined by `ellipsis` (default `"…"`). For budgets
 * of at least two kept grapheme clusters both sides keep at least one
 * grapheme cluster, so the ellipsis stays in the middle.
 */
export function truncateMiddle(
  text: string,
  maxLength: number,
  ellipsis = "…",
): string {
  const chars = splitGraphemes(text);
  const len = chars.length;

  const safeMaxLength = Number.isFinite(maxLength)
    ? Math.floor(maxLength)
    : 0;
  if (safeMaxLength <= 0) return "";
  if (len <= safeMaxLength) return text;

  const ellipsisChars = splitGraphemes(ellipsis);
  if (safeMaxLength <= ellipsisChars.length) {
    return ellipsisChars.slice(0, safeMaxLength).join("");
  }

  const keep = safeMaxLength - ellipsisChars.length;
  let endCount = Math.floor(keep * 0.45);
  if (keep >= 2) {
    endCount = clampInt(endCount, 1, keep - 1);
  }
  const startCount = keep - endCount;

  const start = chars.slice(0, startCount).join("");
  const end =
    endCount > 0 ? chars.slice(len - endCount).join("") : "";
  return `${start}${ellipsis}${end}`;
}

/**
 * Whether `value` is plain text that `MiddleTruncate` can render safely.
 *
 * `MiddleTruncate` only handles plain strings, so titles that `MathText`
 * would render (delimited or normalized math, code, markdown, links, or
 * images) must keep the `MathText` path with end ellipsis instead of
 * breaking formulas. Detection mirrors the `MathText` pipeline:
 * `splitScientificText` plus `splitScientificText(normalizeMathInText(...))`.
 * Escaped dollar signs (`\$`) also stay with `MathText`, since the
 * normalizer treats them as math delimiters.
 */
export function canUseMiddleTruncate(value: string): boolean {
  if (value.includes("\\$") || value.includes("![") || /[*`]|https?:\/\/|\[[^\]]*\]\([^)]*\)/.test(value)) return false;
  return (
    splitScientificText(value).every((segment) => segment.type === "text") &&
    splitScientificText(normalizeMathInText(value)).every((segment) => segment.type === "text")
  );
}
