import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  hasOpenSidebarOverlay,
  isSidebarOverlayGestureActive,
  isSidebarOverlayTarget,
  MOBILE_SIDEBAR_QUERY,
  OPEN_SIDEBAR_OVERLAY_SELECTOR,
  resetSidebarOverlayGesture,
  SIDEBAR_OVERLAY_TARGET_SELECTOR,
  syncSidebarOverlayGesture,
} from "@/lib/sidebar-overlay";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

function makeElement(matchedSelector: string | null) {
  return {
    closest(selector: string) {
      if (!matchedSelector) return null;
      return selector.includes(matchedSelector) ? {} : null;
    },
  } as unknown as Element;
}

describe("mobile sidebar controller contract", () => {
  test("application shell always installs the mobile controller", () => {
    const shell = source("components/application-shell.tsx");
    expect(shell).toContain("MobileSidebarController");
  });

  test("hamburger events and shell-owned edge drags share the same open/close channel", () => {
    const controller = source("components/mobile-sidebar-controller.tsx");
    const navbar = source("components/mobile-navbar.tsx");
    const sidebar = source("components/sidebar-shell.tsx");

    expect(navbar).toContain("openMobileSidebar");
    expect(controller).toContain("zyx:open-mobile-sidebar");
    expect(controller).toContain("zyx:close-mobile-sidebar");
    expect(controller).not.toContain("onSwipeRight");
    expect(controller).not.toContain("onSwipeLeft");
    expect(controller).not.toContain("useSwipe");
    expect(sidebar).toContain("use-drag-dismiss");
    expect(sidebar).toContain("drawerDragRef");
    expect(sidebar).toContain("handlePointerMove");
    expect(MOBILE_SIDEBAR_QUERY).toBe("(width < 48rem)");
    expect(controller).toContain("matchMedia(MOBILE_SIDEBAR_QUERY)");
    expect(sidebar).toContain("matchMedia(MOBILE_SIDEBAR_QUERY)");
  });

  test("controller owns Escape, outside-tap, store events, and haptics without drawer style writes", () => {
    const controller = source("components/mobile-sidebar-controller.tsx");

    expect(controller).toContain('event.key === "Escape"');
    expect(controller).toContain("isSidebarOverlayTarget");
    expect(controller).toContain("hapticLight");
    expect(controller).toContain("zyx:close-mobile-sidebar");
    expect(controller).not.toContain(".style.translate");
    expect(controller).not.toContain(".style.transform");
    expect(controller).not.toContain("useSwipe");
  });

  test("SidebarShell owns drawer drag through the translate property", () => {
    const sidebar = source("components/sidebar-shell.tsx");
    const controller = source("components/mobile-sidebar-controller.tsx");

    expect(sidebar).toContain('translate: mobileOpen ? "0 0" : "-100% 0"');
    expect(sidebar).toContain("transition-transform");
    expect(sidebar).toContain("md:transition-[width]");
    expect(sidebar).toContain("sidebar.style.translate");
    expect(controller).not.toContain(".style.translate");
  });

  test("controller and shell both ignore interactions inside portaled sidebar overlays", () => {
    const sidebar = source("components/sidebar-shell.tsx");
    const controller = source("components/mobile-sidebar-controller.tsx");

    expect(controller).toContain("isSidebarOverlayTarget");
    expect(controller).toContain("hasOpenSidebarOverlay");
    expect(controller).toContain("syncSidebarOverlayGesture");
    expect(controller).toContain("isSidebarOverlayGestureActive");
    expect(controller).toContain("{ capture: true }");
    expect(controller).toContain("!isMobileViewport() || !openRef.current || hasOpenSidebarOverlay()");
    expect(sidebar).toContain("isSidebarOverlayTarget");
    expect(sidebar).toContain("hasOpenSidebarOverlay");
    expect(sidebar).toContain("syncSidebarOverlayGesture");
    expect(sidebar).toContain("isSidebarOverlayGestureActive");
    expect(sidebar).toContain("{ capture: true }");
    expect(sidebar).toContain("isMobile && mobileOpen && !hasOpenSidebarOverlay()");
  });

  test("isSidebarOverlayTarget recognizes popovers, menus, dialogs, toasts, and text nodes", () => {
    for (const selector of [
      "[data-radix-popper-content-wrapper]",
      '[data-slot="popover-content"]',
      '[data-slot="dialog-content"]',
      '[data-slot="dialog-overlay"]',
      '[role="menu"]',
      '[role="dialog"]',
      '[role="listbox"]',
      "[data-sonner-toast]",
    ]) {
      expect(SIDEBAR_OVERLAY_TARGET_SELECTOR).toContain(selector);
      expect(isSidebarOverlayTarget(makeElement(selector))).toBe(true);
    }

    const textNodeInsidePopover = {
      parentElement: makeElement('[data-slot="popover-content"]'),
    } as unknown as Node;
    expect(isSidebarOverlayTarget(textNodeInsidePopover)).toBe(true);

    expect(isSidebarOverlayTarget(makeElement(null))).toBe(false);
    expect(isSidebarOverlayTarget(null)).toBe(false);
  });

  test("hasOpenSidebarOverlay detects open Radix popovers, menus, and dialogs", () => {
    const openDoc = {
      querySelector(selector: string) {
        expect(selector).toBe(OPEN_SIDEBAR_OVERLAY_SELECTOR);
        return {} as Element;
      },
    };
    const closedDoc = {
      querySelector() {
        return null;
      },
    };

    expect(hasOpenSidebarOverlay(openDoc)).toBe(true);
    expect(hasOpenSidebarOverlay(closedDoc)).toBe(false);
    expect(hasOpenSidebarOverlay(null)).toBe(false);
  });

  test("syncSidebarOverlayGesture latches active overlay gestures and clears on fresh outside taps", () => {
    resetSidebarOverlayGesture();
    const openDoc = { querySelector: () => ({}) as Element };
    const closedDoc = { querySelector: () => null };

    // First pointerdown while an overlay is open latches suppression through mousedown/click.
    expect(syncSidebarOverlayGesture(makeElement(null), openDoc, 1000)).toBe(true);
    expect(isSidebarOverlayGestureActive(1050)).toBe(true);
    expect(isSidebarOverlayGestureActive(1500)).toBe(false);

    // A fresh pointerdown outside when no overlay is open immediately clears the latch.
    expect(syncSidebarOverlayGesture(makeElement(null), openDoc, 2000)).toBe(true);
    expect(isSidebarOverlayGestureActive(2010)).toBe(true);
    expect(syncSidebarOverlayGesture(makeElement(null), closedDoc, 2020)).toBe(false);
    expect(isSidebarOverlayGestureActive(2020)).toBe(false);
  });
});

