import { afterAll, describe, expect, mock, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import React from "react";
import { renderWithMessages } from "../../helpers/render-with-messages";

// The real useViewportMode reads window.matchMedia through useSyncExternalStore,
// whose server snapshot is always "unknown", so server rendering can never reach
// the mobile branch. This mock keeps that matchMedia read and swaps only the hook.
let viewportMockActive = true;
let currentPathname = "/visual-fixtures/sticky-tabs";

const actualViewport = await import("@/hooks/use-viewport-mode");
const actualNavigation = await import("next/navigation");

mock.module("@/hooks/use-viewport-mode", () => ({
  ...actualViewport,
  useViewportMode: (initialHint?: "mobile" | "desktop") => {
    if (!viewportMockActive) return initialHint ?? "unknown";
    const win = globalThis.window;
    if (!win || typeof win.matchMedia !== "function") {
      return initialHint ?? "unknown";
    }
    return win.matchMedia("(min-width: 768px)").matches ? "desktop" : "mobile";
  },
}));

mock.module("next/navigation", () => ({
  ...actualNavigation,
  usePathname: () => currentPathname,
  useRouter: () => ({
    back: () => {},
    forward: () => {},
    push: () => {},
    replace: () => {},
    refresh: () => {},
    prefetch: () => {},
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

const { TabNav, Tabs, TabsContent, TabsList, TabsTrigger } = await import(
  "@/components/ui/tabs"
);

function installWindowMatchMedia(desktop: boolean): () => void {
  const previous = globalThis.window;
  const mediaQuery = (query: string) => ({
    matches: query === "(min-width: 768px)" ? desktop : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
  globalThis.window = {
    matchMedia: mediaQuery,
  } as unknown as Window & typeof globalThis;
  return () => {
    if (previous === undefined) {
      // @ts-expect-error restoring undefined window in Bun test environment
      delete globalThis.window;
    } else {
      globalThis.window = previous;
    }
  };
}

function renderAtViewport(desktop: boolean, element: React.ReactNode): string {
  const restore = installWindowMatchMedia(desktop);
  try {
    return renderWithMessages(element);
  } finally {
    restore();
  }
}

function countOccurrences(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

function anchorTagWithHref(html: string, href: string): string {
  const match = html.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`));
  return match?.[0] ?? "";
}

afterAll(() => {
  viewportMockActive = false;
  currentPathname = "/visual-fixtures/sticky-tabs";
  mock.module("@/hooks/use-viewport-mode", () => actualViewport);
  mock.module("next/navigation", () => actualNavigation);
});

const TAB_VALUES = ["alpha", "beta", "gamma", "delta"] as const;

function renderControlledTabs(options: {
  active?: string;
  disabledValue?: string;
  trailing?: React.ReactNode;
} = {}): React.ReactNode {
  const active = options.active ?? "alpha";
  return (
    <Tabs value={active} onValueChange={() => {}} syncUrl={false}>
      <TabsList
        aria-label="Sections"
        trailing={
          options.trailing ?? (
            <button type="button" data-testid="tabs-trailing-control">
              Filter
            </button>
          )
        }
      >
        {TAB_VALUES.map((value) => (
          <TabsTrigger
            key={value}
            value={value}
            disabled={value === options.disabledValue}
          >
            {`Tab ${value}`}
          </TabsTrigger>
        ))}
      </TabsList>
      {TAB_VALUES.map((value) => (
        <TabsContent key={value} value={value}>
          {`Panel ${value}`}
        </TabsContent>
      ))}
    </Tabs>
  );
}

describe("TabsList on a mobile viewport", () => {
  test("renders every tab inside the swipe-locked scroll strip with no More trigger", () => {
    const html = renderAtViewport(false, renderControlledTabs());

    expect(html).toContain('data-slot="tabs-scroll-strip"');
    expect(html).toContain('data-swipe-lock="true"');
    expect(countOccurrences(html, 'data-slot="tabs-more-trigger"')).toBe(0);
    expect(countOccurrences(html, 'role="tab"')).toBe(TAB_VALUES.length);

    const stripIndex = html.indexOf('data-slot="tabs-scroll-strip"');
    const tablistIndex = html.indexOf('role="tablist"');
    expect(stripIndex).toBeGreaterThan(-1);
    expect(tablistIndex).toBeGreaterThan(stripIndex);
    for (const value of TAB_VALUES) {
      expect(html.indexOf(`Tab ${value}`)).toBeGreaterThan(tablistIndex);
    }
  });

  test("renders trailing as a sibling outside the scroll strip", () => {
    const html = renderAtViewport(false, renderControlledTabs());

    const stripIndex = html.indexOf('data-slot="tabs-scroll-strip"');
    const tablistIndex = html.indexOf('role="tablist"');
    const trailingIndex = html.indexOf('data-testid="tabs-trailing-control"');

    expect(countOccurrences(html, "tabs-trailing-control")).toBe(1);
    expect(trailingIndex).toBeGreaterThan(stripIndex);
    expect(trailingIndex).toBeGreaterThan(tablistIndex);
    for (const value of TAB_VALUES) {
      const labelIndex = html.indexOf(`Tab ${value}`);
      expect(labelIndex).toBeGreaterThan(tablistIndex);
      expect(labelIndex).toBeLessThan(trailingIndex);
    }
  });

  test("keeps disabled tabs mounted and disabled inside the strip", () => {
    const html = renderAtViewport(
      false,
      renderControlledTabs({ disabledValue: "gamma" })
    );

    expect(html).toContain("Tab gamma");
    const labelIndex = html.indexOf("Tab gamma");
    const buttonStart = html.lastIndexOf("<button", labelIndex);
    const buttonTag = html.slice(buttonStart, labelIndex);
    expect(buttonTag).toContain('role="tab"');
    expect(buttonTag).toContain("disabled");

    const stripIndex = html.indexOf('data-slot="tabs-scroll-strip"');
    const trailingIndex = html.indexOf('data-testid="tabs-trailing-control"');
    expect(buttonStart).toBeGreaterThan(stripIndex);
    expect(buttonStart).toBeLessThan(trailingIndex);
    expect(countOccurrences(html, 'data-slot="tabs-more-trigger"')).toBe(0);
  });
});

describe("TabNav on a mobile viewport", () => {
  test("renders every link in the scroll strip with aria-current on the active link and no More trigger", () => {
    const html = renderAtViewport(
      false,
      <TabNav
        primaryMobileNav
        label="Course sections"
        tabs={[
          { href: "/alpha", label: "Alpha", active: false },
          { href: "/beta", label: "Beta", active: true },
          { href: "/gamma", label: "Gamma", active: false },
          { href: "/delta", label: "Delta", active: false },
        ]}
      />
    );

    expect(html).toContain('data-primary-mobile-tabs=""');
    expect(html).toContain('data-slot="tabs-scroll-strip"');
    expect(html).toContain('data-swipe-lock="true"');
    expect(countOccurrences(html, 'data-slot="tabs-more-trigger"')).toBe(0);

    const stripIndex = html.indexOf('data-slot="tabs-scroll-strip"');
    for (const href of ["/alpha", "/beta", "/gamma", "/delta"]) {
      expect(html.indexOf(`href="${href}"`)).toBeGreaterThan(stripIndex);
    }

    expect(anchorTagWithHref(html, "/beta")).toContain('aria-current="page"');
    expect(anchorTagWithHref(html, "/alpha")).not.toContain("aria-current");
    expect(anchorTagWithHref(html, "/gamma")).not.toContain("aria-current");
    expect(anchorTagWithHref(html, "/delta")).not.toContain("aria-current");
  });
});

describe("desktop viewport", () => {
  test("TabsList does not render the mobile scroll strip mode", () => {
    const html = renderAtViewport(true, renderControlledTabs());

    expect(html).not.toContain('data-slot="tabs-scroll-strip"');
    expect(html).not.toContain('data-swipe-lock="true"');
    expect(countOccurrences(html, 'role="tab"')).toBe(TAB_VALUES.length);
    for (const value of TAB_VALUES) {
      expect(html).toContain(`Tab ${value}`);
    }
  });

  test("TabNav does not render the mobile scroll strip mode", () => {
    const html = renderAtViewport(
      true,
      <TabNav
        primaryMobileNav
        label="Course sections"
        tabs={[
          { href: "/alpha", label: "Alpha", active: false },
          { href: "/beta", label: "Beta", active: true },
        ]}
      />
    );

    expect(html).not.toContain('data-slot="tabs-scroll-strip"');
    expect(html).not.toContain('data-swipe-lock="true"');
    expect(anchorTagWithHref(html, "/beta")).toContain('aria-current="page"');
  });
});

// The Bun unit harness renders on the server, so layout effects never run and
// the repo ships no DOM testing library. These checks pin the auto-centering
// contract in source; the Playwright sticky tabs spec exercises the same
// behavior in a real browser.
describe("scroll strip auto-centering contract", () => {
  const tabsSource = fs.readFileSync(
    path.join(process.cwd(), "components/ui/tabs.tsx"),
    "utf8"
  );

  test("centers the active tab horizontally with scrollTo", () => {
    expect(tabsSource).toContain("strip.scrollTo({ left, behavior })");
    expect(tabsSource).toContain("(strip.clientWidth - activeRect.width) / 2");
    expect(tabsSource).toContain('[data-state="active"], [aria-current]');
  });

  test("uses instant behavior when reduced motion is preferred", () => {
    expect(tabsSource).toContain(
      'window.matchMedia("(prefers-reduced-motion: reduce)").matches'
    );
    expect(tabsSource).toMatch(
      /isFirstAutoScroll \|\| prefersReducedMotion \? "instant" : "smooth"/
    );
  });

  test("re-runs when the active tab changes for TabsList and TabNav", () => {
    expect(tabsSource).toContain("useScrollableTabStrip(");
    expect(tabsSource).toContain('activeValue ?? ""');
    expect(tabsSource).toContain("activeTabSignature");
  });
});

// The Bun unit harness renders on the server, so the scroll listeners in
// useScrollableTabStrip never run and canScrollLeft and canScrollRight stay
// false. That makes the gated-off arrow rendering observable here, while the
// arrow buttons themselves are pinned in source below.
describe("scroll strip arrow contract", () => {
  const tabsSource = fs.readFileSync(
    path.join(process.cwd(), "components/ui/tabs.tsx"),
    "utf8"
  );

  test("does not render arrows for TabsList or TabNav when scrolling is unavailable", () => {
    const tabsHtml = renderAtViewport(false, renderControlledTabs());

    expect(tabsHtml).not.toContain('data-slot="tabs-scroll-left"');
    expect(tabsHtml).not.toContain('data-slot="tabs-scroll-right"');
    expect(tabsHtml).not.toContain('aria-label="Geser tab ke kiri"');
    expect(tabsHtml).not.toContain('aria-label="Geser tab ke kanan"');

    const navHtml = renderAtViewport(
      false,
      <TabNav
        primaryMobileNav
        label="Course sections"
        tabs={[
          { href: "/alpha", label: "Alpha", active: false },
          { href: "/beta", label: "Beta", active: true },
          { href: "/gamma", label: "Gamma", active: false },
          { href: "/delta", label: "Delta", active: false },
        ]}
      />
    );

    expect(navHtml).not.toContain('data-slot="tabs-scroll-left"');
    expect(navHtml).not.toContain('data-slot="tabs-scroll-right"');
    expect(navHtml).not.toContain('aria-label="Geser tab ke kiri"');
    expect(navHtml).not.toContain('aria-label="Geser tab ke kanan"');
  });

  test("defines chevron arrow buttons gated on canScrollLeft and canScrollRight", () => {
    expect(tabsSource).toContain("ChevronLeft");
    expect(tabsSource).toContain("ChevronRight");
    expect(tabsSource).toContain('data-slot="tabs-scroll-left"');
    expect(tabsSource).toContain('data-slot="tabs-scroll-right"');
    expect(tabsSource).toContain('aria-label={t("scrollTabsLeft")}');
    expect(tabsSource).toContain('aria-label={t("scrollTabsRight")}');
    expect(tabsSource).toContain("tabIndex={-1}");
    expect(tabsSource).toContain("canScrollLeft &&");
    expect(tabsSource).toContain("canScrollRight &&");
    expect(tabsSource).toContain('className="relative flex min-w-0 flex-1 items-center"');
    expect(countOccurrences(tabsSource, "<ScrollableTabStrip")).toBe(2);
  });

  test("scrolls the strip by a reduced-motion-aware delta on click", () => {
    expect(tabsSource).toContain(
      "Math.max(120, Math.round(strip.clientWidth * 0.65))"
    );
    expect(tabsSource).toContain("strip.scrollBy({ left: -delta, behavior })");
    expect(tabsSource).toContain("strip.scrollBy({ left: +delta, behavior })");
    expect(tabsSource).toMatch(/prefersReducedMotion \? "instant" : "smooth"/);
  });
});
