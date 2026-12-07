"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
} from "react";
import { cn } from "@/lib/utils";
import { splitGraphemes } from "@/lib/text-truncate";
import type { MiddleTruncateTag } from "./middle-truncate";

export interface MultiLineMiddleTruncateProps
  extends Omit<HTMLAttributes<HTMLElement>, "title" | "children"> {
  text: string;
  as?: MiddleTruncateTag;
  lines: 2 | 3;
  /** Defaults to `text`. Pass `false` to suppress the native title attribute. */
  title?: string | false;
  /**
   * Share of the kept character budget allocated to the end of the string.
   * Unlike the single line split, multi line measurement fills the available
   * width, so this is a share of the kept budget, not of the full text.
   * Defaults to 0.45.
   */
  tailRatio?: number;
  /** Minimum kept end characters when possible. Defaults to 1. */
  minTailChars?: number;
  /** Maximum kept end characters when possible. Defaults to no cap. */
  maxTailChars?: number;
  /** Alias for the `aria-label` attribute. */
  ariaLabel?: string;
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Multi line middle ellipsis for `lines={2}` and `lines={3}`.
 *
 * Renders the full text with a CSS `line-clamp` fallback first (so SSR output
 * is safe), then measures with `ResizeObserver` and a binary search over the
 * kept character count to find the longest `start + "…" + end` candidate that
 * fits within the requested number of lines. The CSS `line-clamp` stays on as
 * a safety net if fonts load after measurement. Screen readers get the
 * complete text from an `sr-only` span, while the visible truncated text is
 * `aria-hidden`; no default `aria-label` is set on the generic wrapper.
 */
export function MultiLineMiddleTruncate({
  text,
  as = "span",
  lines,
  className,
  title,
  tailRatio,
  minTailChars,
  maxTailChars,
  ariaLabel,
  "aria-label": ariaLabelAttr,
  ...props
}: MultiLineMiddleTruncateProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const measurerRef = useRef<HTMLSpanElement | null>(null);
  const [displayText, setDisplayText] = useState<string | null>(null);

  const chars = useMemo(() => splitGraphemes(text), [text]);
  const len = chars.length;

  const buildCandidate = useCallback(
    (keep: number): string => {
      if (keep >= len) return text;
      if (keep <= 0) return "…";
      const ratioSource =
        tailRatio !== undefined && Number.isFinite(tailRatio)
          ? tailRatio
          : 0.45;
      const ratio = clamp(ratioSource, 0, 1);
      const minTail =
        minTailChars !== undefined && Number.isFinite(minTailChars)
          ? Math.max(0, Math.floor(minTailChars))
          : 1;
      const maxTail =
        maxTailChars !== undefined && Number.isFinite(maxTailChars)
          ? Math.max(0, Math.floor(maxTailChars))
          : keep;
      let endCount = Math.min(
        maxTail,
        Math.max(minTail, Math.round(keep * ratio)),
      );
      if (keep >= 2) {
        endCount = clamp(endCount, 1, keep - 1);
      } else {
        endCount = 0;
      }
      const startCount = keep - endCount;
      const start = chars.slice(0, startCount).join("");
      const end =
        endCount > 0 ? chars.slice(len - endCount).join("") : "";
      return `${start}…${end}`;
    },
    [chars, len, maxTailChars, minTailChars, tailRatio, text],
  );

  const measure = useCallback(() => {
    const container = containerRef.current;
    const measurer = measurerRef.current;
    if (!container || !measurer || typeof window === "undefined") return;
    if (container.clientWidth <= 0) return;

    const containerStyle = window.getComputedStyle(container);
    const paddingLeft = parseFloat(containerStyle.paddingLeft) || 0;
    const paddingRight = parseFloat(containerStyle.paddingRight) || 0;
    const paddingTop = parseFloat(containerStyle.paddingTop) || 0;
    const contentWidth =
      container.clientWidth - paddingLeft - paddingRight;
    if (contentWidth <= 0) return;
    measurer.style.width = `${contentWidth}px`;
    measurer.style.left = `${paddingLeft}px`;
    measurer.style.top = `${paddingTop}px`;

    let lineHeightPx = parseFloat(
      window.getComputedStyle(measurer).lineHeight,
    );
    if (!Number.isFinite(lineHeightPx) || lineHeightPx <= 0) {
      measurer.textContent = "x";
      lineHeightPx = measurer.offsetHeight || measurer.scrollHeight;
    }
    if (!Number.isFinite(lineHeightPx) || lineHeightPx <= 0) return;
    const maxHeight = lineHeightPx * lines;

    const fits = (candidate: string): boolean => {
      measurer.textContent = candidate;
      return measurer.scrollHeight <= maxHeight + 1 && measurer.scrollWidth <= contentWidth + 1;
    };

    let nextText: string;
    if (fits(text)) {
      nextText = text;
    } else {
      let lo = 0;
      let hi = len - 1;
      let best = 0;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (fits(buildCandidate(mid))) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      nextText = buildCandidate(best);
    }
    measurer.textContent = "";
    setDisplayText((previous) =>
      previous === nextText ? previous : nextText,
    );
  }, [buildCandidate, len, lines, text]);

  useIsomorphicLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container) return undefined;

    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
      };
    }

    let frame = 0;
    let queued = false;
    const observer = new ResizeObserver(() => {
      if (queued) return;
      queued = true;
      if (typeof requestAnimationFrame === "function") {
        frame = requestAnimationFrame(() => {
          queued = false;
          measure();
        });
      } else {
        queued = false;
        measure();
      }
    });
    observer.observe(container);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [measure]);

  const Tag = as;
  const isBlockTag = as !== "span";
  const lineClampClass = lines === 3 ? "line-clamp-3" : "line-clamp-2";
  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const resolvedTitle =
    title === false ? undefined : (title ?? (text || undefined));

  return (
    <Tag
      ref={containerRef as any}
      data-slot="middle-truncate"
      {...props}
      title={resolvedTitle}
      aria-label={resolvedAriaLabel}
      className={cn(
        "relative min-w-0 max-w-full",
        isBlockTag ? "block w-full" : "inline-block",
        lineClampClass,
        className,
      )}
    >
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{displayText ?? text}</span>
      <span
        ref={measurerRef}
        aria-hidden="true"
        className="invisible pointer-events-none absolute inset-x-0 top-0 block"
      />
    </Tag>
  );
}
