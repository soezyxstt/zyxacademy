import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { ClampedMarquee } from "@/components/ui/clamped-marquee";

const LONG = "abcdefghijklmnopqrst";
// Default split of LONG: start 13 code points, end 7 code points
const LONG_START = "abcdefghijklm";
const LONG_END = "nopqrst";
// Man ZWJ woman ZWJ girl ZWJ boy: one grapheme cluster.
const FAMILY = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}";

function wrapperTag(html: string, tag: string): string {
  const match = html.match(new RegExp(`<${tag}[^>]*>`));
  return match?.[0] ?? "";
}

function countOccurrences(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("MiddleTruncate single line rendering", () => {
  test("renders the full text with a native title and sr-only copy by default", () => {
    const html = renderToStaticMarkup(<MiddleTruncate text={LONG} />);
    const wrapper = wrapperTag(html, "span");
    expect(wrapper).toContain('data-slot="middle-truncate"');
    expect(wrapper).toContain(`title="${LONG}"`);
    // No default aria-label on a generic element: the complete text is
    // exposed through the sr-only span instead.
    expect(wrapper).not.toContain("aria-label=");
    expect(html).toContain(`<span class="sr-only">${LONG}</span>`);
    expect(wrapper).toContain("inline-flex");
  });

  test("splits long text into a truncating start span and a fixed end span", () => {
    const html = renderToStaticMarkup(<MiddleTruncate text={LONG} />);
    expect(html).toContain(`>${LONG_START}<`);
    expect(html).toContain(`>${LONG_END}<`);
    expect(html).toContain("min-w-0 shrink truncate whitespace-pre");
    expect(html).toContain("shrink-0 whitespace-pre");
    // Both visual spans are hidden from assistive technology exactly once
    // each, and the complete text comes from the sr-only span.
    expect(countOccurrences(html, 'aria-hidden="true"')).toBe(2);
  });

  test("renders short text without splitting", () => {
    const html = renderToStaticMarkup(<MiddleTruncate text="Short title" />);
    expect(html).toContain(">Short title<");
    expect(html).toContain('<span class="sr-only">Short title</span>');
    expect(html).not.toContain("whitespace-pre");
    expect(countOccurrences(html, 'aria-hidden="true"')).toBe(1);
  });

  test("falls back to string children and prefers the text prop", () => {
    const fromChildren = renderToStaticMarkup(
      <MiddleTruncate>{LONG}</MiddleTruncate>,
    );
    expect(fromChildren).toContain(`>${LONG_START}<`);
    expect(fromChildren).toContain(`>${LONG_END}<`);

    const fromText = renderToStaticMarkup(
      <MiddleTruncate text={LONG}>completely different children</MiddleTruncate>,
    );
    expect(fromText).toContain(`>${LONG_START}<`);
    expect(fromText).not.toContain("completely different children");
  });

  test("uses a full width flex wrapper for block tags", () => {
    const heading = renderToStaticMarkup(
      <MiddleTruncate as="h2" text={LONG} />,
    );
    const wrapper = wrapperTag(heading, "h2");
    expect(wrapper).toContain("flex");
    expect(wrapper).toContain("w-full");
    expect(wrapper).not.toContain("inline-flex");
    expect(wrapper).not.toContain("aria-label=");
    expect(heading).toContain(`>${LONG_END}<`);
    expect(heading).toContain(`<span class="sr-only">${LONG}</span>`);
  });

  test("supports a custom title and suppressing the native title", () => {
    const custom = renderToStaticMarkup(
      <MiddleTruncate text={LONG} title="Full document name" />,
    );
    expect(wrapperTag(custom, "span")).toContain('title="Full document name"');

    const suppressed = renderToStaticMarkup(
      <MiddleTruncate text={LONG} title={false} />,
    );
    expect(wrapperTag(suppressed, "span")).not.toContain("title=");
  });

  test("supports aria-label and the ariaLabel alias over the text fallback", () => {
    const label = renderToStaticMarkup(
      <MiddleTruncate text={LONG} aria-label="Course name" />,
    );
    expect(wrapperTag(label, "span")).toContain('aria-label="Course name"');
    expect(label).toContain(`<span class="sr-only">${LONG}</span>`);

    const alias = renderToStaticMarkup(
      <MiddleTruncate text={LONG} ariaLabel="Document name" />,
    );
    expect(wrapperTag(alias, "span")).toContain('aria-label="Document name"');
  });

  test("merges consumer classes last so flex parents keep working", () => {
    const html = renderToStaticMarkup(
      <MiddleTruncate text={LONG} className="flex-1 font-semibold" />,
    );
    const wrapper = wrapperTag(html, "span");
    expect(wrapper).toContain("flex-1");
    expect(wrapper).toContain("font-semibold");
    expect(wrapper).toContain("min-w-0");

    const block = renderToStaticMarkup(
      <MiddleTruncate text={LONG} className="block" />,
    );
    const blockWrapper = wrapperTag(block, "span");
    expect(blockWrapper).toContain("block");
    expect(blockWrapper).not.toContain("inline-flex");
  });

  test("passes standard attributes through to the wrapper", () => {
    const html = renderToStaticMarkup(
      <MiddleTruncate
        text={LONG}
        id="course-title"
        data-testid="middle-title"
        data-course-id="42"
      />,
    );
    const wrapper = wrapperTag(html, "span");
    expect(wrapper).toContain('id="course-title"');
    expect(wrapper).toContain('data-testid="middle-title"');
    expect(wrapper).toContain('data-course-id="42"');
  });

  test("honors custom tail options", () => {
    const html = renderToStaticMarkup(
      <MiddleTruncate text={LONG} maxTailChars={3} />,
    );
    expect(html).toContain(">rst<");
    expect(html).not.toContain(`>${LONG_END}<`);
  });

  test("renders an empty wrapper without an aria-label for empty text", () => {
    const html = renderToStaticMarkup(<MiddleTruncate text="" />);
    expect(wrapperTag(html, "span")).toContain('data-slot="middle-truncate"');
    expect(wrapperTag(html, "span")).not.toContain("aria-label=");
    expect(html).toContain('<span class="sr-only"></span>');
  });

  test("normalizes newlines and tabs to single spaces before rendering", () => {
    const html = renderToStaticMarkup(
      <MiddleTruncate text={"First line\nSecond\tline\r\n\r\nThird line here"} />,
    );
    expect(html).toContain(
      '<span class="sr-only">First line Second line Third line here</span>',
    );
    expect(html).toContain('title="First line Second line Third line here"');
    expect(html).not.toContain("line\nSecond");
    expect(html).not.toContain("line\tline");
    expect(html).not.toContain("\r");
  });

  test("keeps ZWJ emoji clusters intact when splitting for display", () => {
    const text = FAMILY.repeat(20);
    const html = renderToStaticMarkup(<MiddleTruncate text={text} />);
    expect(html).toContain(`<span class="sr-only">${text}</span>`);
    expect(html).toContain(`>${FAMILY.repeat(13)}<`);
    expect(html).toContain(`>${FAMILY.repeat(7)}<`);
  });
});

describe("MiddleTruncate multi line mode", () => {
  test("renders the full text with a line-clamp fallback before measurement", () => {
    const text = "Introduction to Calculus Limits and Continuity";
    const html = renderToStaticMarkup(
      <MiddleTruncate text={text} lines={2} />,
    );
    expect(html).toContain("line-clamp-2");
    expect(html).toContain(`>${text}<`);
    // Complete text comes from the sr-only span, not a default aria-label.
    expect(html).toContain(`<span class="sr-only">${text}</span>`);
    expect(wrapperTag(html, "span")).not.toContain("aria-label=");
    expect(html).toContain(`title="${text}"`);
    // The hidden measurer is present but never exposed or interactive
    expect(html).toContain("invisible");
    expect(html).toContain("pointer-events-none");
  });

  test("supports three lines and block tags", () => {
    const text = "Introduction to Calculus Limits and Continuity";
    const html = renderToStaticMarkup(
      <MiddleTruncate as="h3" text={text} lines={3} />,
    );
    expect(html).toContain("<h3");
    expect(html).toContain("line-clamp-3");
    expect(html).toContain(`>${text}<`);
    expect(html).toContain(`<span class="sr-only">${text}</span>`);
  });

  test("passes an explicit aria-label through in multi line mode", () => {
    const text = "Introduction to Calculus Limits and Continuity";
    const html = renderToStaticMarkup(
      <MiddleTruncate text={text} lines={2} aria-label="Course name" />,
    );
    expect(wrapperTag(html, "span")).toContain('aria-label="Course name"');
  });
});

describe("ClampedMarquee resting state", () => {
  test("shows the middle ellipsis at rest and keeps a single native title", () => {
    const html = renderToStaticMarkup(<ClampedMarquee text={LONG} />);
    expect(html).toContain(`title="${LONG}"`);
    expect(countOccurrences(html, 'title="')).toBe(1);
    // Resting state delegates to MiddleTruncate instead of truncating the end
    expect(html).toContain('data-slot="middle-truncate"');
    expect(html).toContain(`>${LONG_START}<`);
    expect(html).toContain(`>${LONG_END}<`);
    // The hidden full width measurer replaces the old resting truncate span
    expect(html).toContain("invisible");
    // The marquee span stays mounted at rest so hover and leave can
    // transition smoothly: it starts at translateX(0), hidden by opacity.
    expect(html).toContain("will-change-transform");
    expect(html).toContain("translateX(0)");
    expect(html).toContain("opacity-0");
    expect(html).toContain("0.3s");
  });

  test("carries textClassName on the measurer, marquee span, and resting text", () => {
    const html = renderToStaticMarkup(
      <ClampedMarquee text={LONG} textClassName="custom-text-class" />,
    );
    expect(countOccurrences(html, "custom-text-class")).toBeGreaterThanOrEqual(3);
  });

  test("preserves the hover marquee animation in source", () => {
    const source = readSource("components/ui/clamped-marquee.tsx");
    expect(source).toContain("translateX(-${overflow + 8}px)");
    expect(source).toContain("translateX(0)");
    expect(source).toContain("will-change-transform");
    expect(source).toContain("title={text}");
    expect(source).toContain("measureRef.current.scrollWidth");
    expect(source).not.toContain('"truncate max-w-full"');
  });

  test("keeps the marquee span mounted with a smooth transition structure", () => {
    const source = readSource("components/ui/clamped-marquee.tsx");
    // No conditional mount or unmount of the marquee span on hover state
    expect(source).not.toContain("{isMarqueeing ? (");
    // Hover animates over the measured duration from translateX(0), and
    // mouse leave returns over 0.3s instead of snapping.
    expect(source).toContain("transform 0.3s");
    expect(source).toContain("cubic-bezier(0.25, 1, 0.5, 1)");
    expect(source).toContain("opacity 0.3s ease");
    // Resting MiddleTruncate stays mounted and swaps opacity against the
    // marquee span rather than being replaced in the tree.
    expect(source).toContain("<MiddleTruncate");
    expect(source).toContain('isMarqueeing ? "opacity-0" : "opacity-100"');
    // The hidden measurer carries textClassName so custom font metrics
    // measure accurately.
    expect(source).toMatch(/ref=\{measureRef\}[\s\S]{0,300}textClassName/);
  });
});

describe("MiddleTruncate source contracts", () => {
  test("stays a server compatible component while multi line mode is a client component", () => {
    const serverSource = readSource("components/ui/middle-truncate.tsx");
    expect(serverSource.startsWith('"use client"')).toBe(false);
    expect(serverSource).toContain("splitForMiddleTruncate");
    expect(serverSource).toContain("MultiLineMiddleTruncate");

    const clientSource = readSource(
      "components/ui/middle-truncate-multiline.tsx",
    );
    expect(clientSource.startsWith('"use client"')).toBe(true);
    expect(clientSource).toContain("ResizeObserver");
    expect(clientSource).toContain("observer.disconnect()");
    expect(clientSource).toContain('"line-clamp-2"');
    expect(clientSource).toContain('"line-clamp-3"');
    expect(clientSource).toContain("buildCandidate");
  });

  test("normalizes newlines and tabs and uses sr-only text without a default aria-label", () => {
    const serverSource = readSource("components/ui/middle-truncate.tsx");
    expect(serverSource).toContain('replace(/[\\r\\n\\t]+/g, " ")');
    expect(serverSource).toContain('className="sr-only"');
    expect(serverSource).not.toContain("ariaLabelAttr ?? ariaLabel ?? (resolvedText");
    expect(serverSource).toContain("title={resolvedTitle}");

    const clientSource = readSource(
      "components/ui/middle-truncate-multiline.tsx",
    );
    expect(clientSource).toContain('className="sr-only"');
    expect(clientSource).not.toContain("ariaLabelAttr ?? ariaLabel ?? (text");
  });

  test("checks both height and width before a multi line candidate fits", () => {
    const clientSource = readSource(
      "components/ui/middle-truncate-multiline.tsx",
    );
    expect(clientSource).toContain(
      "measurer.scrollHeight <= maxHeight + 1 && measurer.scrollWidth <= contentWidth + 1",
    );
    expect(clientSource).toContain("splitGraphemes");
    expect(clientSource).not.toContain("Array.from(text)");
  });

  test("avoids em dashes and en dashes in the new primitives", () => {
    for (const relativePath of [
      "lib/text-truncate.ts",
      "components/ui/middle-truncate.tsx",
      "components/ui/middle-truncate-multiline.tsx",
      "components/ui/clamped-marquee.tsx",
    ]) {
      const source = readSource(relativePath);
      expect(source).not.toContain("—");
      expect(source).not.toContain("–");
    }
  });
});
