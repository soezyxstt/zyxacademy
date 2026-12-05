"use client";

import React, { useEffect, useState } from "react";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";

type PreloadableComponent = {
  preload?: () => Promise<unknown>;
};

function RouteTransitionOverlayLoading() {
  return (
    <div
      aria-hidden={true}
      className="fixed inset-0 z-99999 bg-background backdrop-blur-sm pointer-events-none dark:backdrop-blur-md"
    />
  );
}

const RouteTransitionOverlay = dynamic(
  () => import("./route-transition-overlay").then((module) => module.RouteTransitionOverlay),
  { ssr: false, loading: RouteTransitionOverlayLoading }
) as React.ComponentType & PreloadableComponent;

function preloadRouteTransitionOverlay() {
  void Promise.resolve(RouteTransitionOverlay.preload?.()).catch(() => {
    // The dynamic loader keeps rendering its visual-only loading fallback.
  });
}

// Global tracker for initial bundle load
let isInitialLoad = true;

// Determine layout group from pathname
export function getLayoutGroup(pathname: string): string {
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/tutor")) return "tutor";

  const studentPrefixes = [
    "/dashboard",
    "/discussions",
    "/calendar",
    "/feedback",
    "/leaderboard",
    "/achievements",
    "/pet",
    "/students",
    "/profile",
    "/settings",
    "/courses",
  ];
  if (studentPrefixes.some((prefix) => pathname.startsWith(prefix))) {
    return "student";
  }

  return "marketing";
}

export default function RouteTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const currentGroup = getLayoutGroup(pathname);
  const reducedMotion = useAppReducedMotion();

  // Deterministic SSR and initial client hydration: start hidden without reading browser-only state
  const [shouldAnimate, setShouldAnimate] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let prevGroup: string | null = null;
    try {
      prevGroup = window.sessionStorage.getItem("zyx_last_layout_group");
    } catch {
      // Ignore sessionStorage access errors
    }


    if (reducedMotion || currentGroup === "student") {
      // Skip the full-screen overlay for student navigation or reduced motion.
      setShouldAnimate(false);
      isInitialLoad = false;
    } else if (isInitialLoad) {
      // First client hydration: mark initial load done, no animation overlay on same-surface hydration
      isInitialLoad = false;
      setShouldAnimate(false);
    } else if (prevGroup !== null && prevGroup !== currentGroup) {
      // Opt into animation only when transitioning across different layout groups
      preloadRouteTransitionOverlay();
      setShouldAnimate(true);
    } else {
      // Same layout group navigation: keep overlay hidden
      setShouldAnimate(false);
    }

    try {
      window.sessionStorage.setItem("zyx_last_layout_group", currentGroup);
    } catch {
      // Ignore sessionStorage write errors
    }
  }, [currentGroup, reducedMotion]);

  return (
    <>
      {shouldAnimate && !reducedMotion && <RouteTransitionOverlay />}

      {children}
    </>
  );
}
