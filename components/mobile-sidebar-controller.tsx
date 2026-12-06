"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useStudentExperience } from "@/components/student-experience-provider";
import { hapticLight } from "@/lib/native/haptics";
import {
  hasOpenSidebarOverlay,
  MOBILE_SIDEBAR_QUERY,
  isSidebarOverlayGestureActive,
  isSidebarOverlayTarget,
  syncSidebarOverlayGesture,
} from "@/lib/sidebar-overlay";

const SIDEBAR_SELECTOR = "aside.fixed.inset-y-0.left-0[data-sidebar-ready='true']";

function getSidebar(): HTMLElement | null {
  return document.querySelector<HTMLElement>(SIDEBAR_SELECTOR);
}

function isMobileViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_SIDEBAR_QUERY).matches;
}

/**
 * Compatibility controller for the shared sidebar shell.
 *
 * SidebarShell is the single owner of drawer position and pointer drags.
 * This controller only mirrors open state from the shared store events so its
 * Escape and outside-tap handling stay in sync with the shell.
 */
export function MobileSidebarController() {
  const actualPathname = usePathname();
  const experience = useStudentExperience();
  const pathname = experience.pathname ?? actualPathname;
  const openRef = useRef(false);

  const open = () => {
    if (!isMobileViewport()) return;
    openRef.current = true;
  };

  const close = () => {
    openRef.current = false;
  };

  const closeWithHaptic = () => {
    if (!isMobileViewport() || !openRef.current || hasOpenSidebarOverlay()) return;
    void hapticLight();
    close();
    window.dispatchEvent(new CustomEvent("zyx:close-mobile-sidebar"));
  };

  useEffect(() => {
    const handleOpen = () => open();
    const handleClose = () => close();
    const handleToggle = () => (openRef.current ? close() : open());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        openRef.current &&
        !event.defaultPrevented &&
        !hasOpenSidebarOverlay()
      ) {
        closeWithHaptic();
      }
    };
    const handlePointerDownCapture = (event: PointerEvent) => {
      if (!openRef.current || !isMobileViewport()) return;
      syncSidebarOverlayGesture(event.target);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!openRef.current || !isMobileViewport()) return;
      const sidebar = getSidebar();
      const target = event.target as Node | null;
      if (
        sidebar &&
        target &&
        !sidebar.contains(target) &&
        !isSidebarOverlayTarget(target) &&
        !hasOpenSidebarOverlay() &&
        !isSidebarOverlayGestureActive()
      ) {
        closeWithHaptic();
      }
    };
    const handleClick = (event: MouseEvent) => {
      if (!openRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(`${SIDEBAR_SELECTOR} a`)) {
        close();
        window.dispatchEvent(new CustomEvent("zyx:close-mobile-sidebar"));
      }
    };
    const media = window.matchMedia(MOBILE_SIDEBAR_QUERY);
    const handleViewportChange = () => {
      if (!media.matches) {
        openRef.current = false;
      }
    };

    window.addEventListener("zyx:open-mobile-sidebar", handleOpen);
    window.addEventListener("zyx:close-mobile-sidebar", handleClose);
    window.addEventListener("zyx:toggle-mobile-sidebar", handleToggle);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDownCapture, { capture: true });
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("click", handleClick);
    media.addEventListener("change", handleViewportChange);
    handleViewportChange();

    return () => {
      window.removeEventListener("zyx:open-mobile-sidebar", handleOpen);
      window.removeEventListener("zyx:close-mobile-sidebar", handleClose);
      window.removeEventListener("zyx:toggle-mobile-sidebar", handleToggle);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDownCapture, { capture: true });
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("click", handleClick);
      media.removeEventListener("change", handleViewportChange);
    };
  }, []);

  useEffect(() => {
    close();
  }, [pathname]);

  return null;
}
