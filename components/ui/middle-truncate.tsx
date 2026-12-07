import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { splitForMiddleTruncate } from "@/lib/text-truncate";
import { MultiLineMiddleTruncate } from "./middle-truncate-multiline";

export type MiddleTruncateTag =
  | "span"
  | "p"
  | "div"
  | "h1"
  | "h2"
  | "h3"
  | "h4"
  | "h5"
  | "h6";

export interface MiddleTruncateProps
  extends Omit<HTMLAttributes<HTMLElement>, "title" | "children"> {
  /** Full text to clamp. Falls back to string `children` when omitted. */
  text?: string;
  children?: string;
  as?: MiddleTruncateTag;
  /**
   * Number of lines before middle ellipsis kicks in. `1` (default) is pure
   * CSS and works in Server Components. `2` or `3` delegates to a small
   * client component that measures the rendered width.
   */
  lines?: 1 | 2 | 3;
  /**
   * Native title attribute. Defaults to the full text so hovering reveals
   * it. Pass `false` to suppress it, for example inside a custom Tooltip.
   */
  title?: string | false;
  tailRatio?: number;
  minTailChars?: number;
  maxTailChars?: number;
  /** Alias for the `aria-label` attribute. */
  ariaLabel?: string;
}

/**
 * Middle ellipsis clamping for titles, headings, and labels.
 *
 * Single line mode is a pure CSS flex technique with no measurement, so it
 * renders identically on the server and the client and works inside Server
 * Components. The wrapper is `inline-flex` for `span` (so it sits cleanly in
 * flex rows and inline text) and `flex w-full` for block tags (`p`, `div`,
 * `h1` to `h6`). Consumer `className` values such as `flex-1`, `min-w-0`, or
 * `w-full` are merged last by `cn`, so they keep working in grid and flex
 * parents. Multi line mode (`lines={2}` or `lines={3}`) delegates to the
 * client `MultiLineMiddleTruncate` measurer.
 *
 * Screen readers get the complete text from an `sr-only` span inside the
 * wrapper, while the visual spans are `aria-hidden`. No default
 * `aria-label` is set on generic elements, since `aria-label` on a `span`,
 * `p`, or `div` without a role is ignored by some assistive technologies.
 * An explicit `ariaLabel` or `aria-label` from the consumer is still passed
 * through. Pointer selection still copies the visible parts, which partition
 * the original string.
 *
 * @example
 * ```tsx
 * <MiddleTruncate text={course.name} className="min-w-0 flex-1 font-semibold" />
 * <MiddleTruncate as="h3" text={document.title} lines={2} />
 * ```
 */
export function MiddleTruncate({
  text,
  children,
  as = "span",
  lines = 1,
  className,
  title,
  tailRatio,
  minTailChars,
  maxTailChars,
  ariaLabel,
  "aria-label": ariaLabelAttr,
  ...props
}: MiddleTruncateProps) {
  const resolvedText =
    text ?? (typeof children === "string" ? children : "");
  const normalizedText = resolvedText.replace(/[\r\n\t]+/g, " ");
  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const resolvedTitle =
    title === false ? undefined : (title ?? (normalizedText || undefined));

  if (lines > 1) {
    return (
      <MultiLineMiddleTruncate
        as={as}
        lines={lines === 3 ? 3 : 2}
        text={normalizedText}
        className={className}
        title={title}
        tailRatio={tailRatio}
        minTailChars={minTailChars}
        maxTailChars={maxTailChars}
        ariaLabel={resolvedAriaLabel}
        {...props}
      />
    );
  }

  const Tag = as;
  const isBlockTag = as !== "span";
  const split = splitForMiddleTruncate(normalizedText, {
    tailRatio,
    minTailChars,
    maxTailChars,
  });

  return (
    <Tag
      data-slot="middle-truncate"
      {...props}
      title={resolvedTitle}
      aria-label={resolvedAriaLabel}
      className={cn(
        "min-w-0 max-w-full items-baseline overflow-hidden align-bottom",
        isBlockTag
          ? "flex w-full"
          : "inline-flex",
        className,
      )}
    >
      <span className="sr-only">{normalizedText}</span>
      {split ? (
        <>
          <span
            aria-hidden="true"
            className="min-w-0 shrink truncate whitespace-pre"
          >
            {split.start}
          </span>
          <span aria-hidden="true" className="shrink-0 whitespace-pre">
            {split.end}
          </span>
        </>
      ) : (
        <span aria-hidden="true" className="min-w-0 shrink truncate">
          {normalizedText}
        </span>
      )}
    </Tag>
  );
}
