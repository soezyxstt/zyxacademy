import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  prefetchHrefOnIntent,
  resetIntentPrefetchCache,
} from "@/components/sidebar-shell";

describe("sidebar and navigation intent prefetch", () => {
  beforeEach(() => {
    resetIntentPrefetchCache();
  });

  test("prefetches internal href once and deduplicates repeat triggers", () => {
    const prefetch = mock((_href: string) => {});
    const router = { prefetch };

    prefetchHrefOnIntent(router, "/admin/courses");
    prefetchHrefOnIntent(router, "/admin/courses");
    prefetchHrefOnIntent(router, "/admin/ops");

    expect(prefetch).toHaveBeenCalledTimes(2);
    expect(prefetch).toHaveBeenNthCalledWith(1, "/admin/courses");
    expect(prefetch).toHaveBeenNthCalledWith(2, "/admin/ops");
  });

  test("respects explicit prefetch boolean and ignores non-internal hrefs", () => {
    const prefetch = mock((_href: string) => {});
    const router = { prefetch };

    prefetchHrefOnIntent(router, "/admin/users", false);
    prefetchHrefOnIntent(router, "/admin/groups", true);
    prefetchHrefOnIntent(router, "https://example.com");
    prefetchHrefOnIntent(router, "");
    prefetchHrefOnIntent(router, undefined);

    expect(prefetch).not.toHaveBeenCalled();
  });

  test("sidebar and navigation links explicitly disable eager prefetch", () => {
    const sidebarShell = readFileSync(resolve("components/sidebar-shell.tsx"), "utf8");
    expect(sidebarShell).toContain("const resolvedPrefetch = prefetch ?? false;");
    expect(sidebarShell).toContain("prefetch={prefetch ?? false}");

    const mobileBottomNav = readFileSync(
      resolve("components/navigation/mobile-bottom-nav.tsx"),
      "utf8",
    );
    expect(mobileBottomNav).toContain("prefetch={item.prefetch ?? false}");

    const navbar = readFileSync(resolve("components/navbar.tsx"), "utf8");
    expect(navbar).toContain('href={hrefFor("/download")} prefetch={false}');
    expect(navbar).toContain('href={hrefFor("/")} prefetch={false}');
    expect(navbar).toContain("href={hrefFor(path)} prefetch={false}");
  });
});
