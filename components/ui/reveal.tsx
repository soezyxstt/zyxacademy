"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { cn } from "@/lib/utils";

type RevealProps = {
  children: ReactNode;
  className?: string;
  /**
   * IntersectionObserver rootMargin (bottom offset).
   * Positive % triggers earlier (before element enters viewport).
   * @default "0px 0px -6% 0px"
   */
  rootMargin?: string;
  /** IntersectionObserver threshold. @default 0.01 */
  threshold?: number;
  /** Extra translate-y distance before animation. @default "translate-y-3" */
  translateFrom?: string;
  /** Animation duration class. @default "duration-[300ms]" */
  duration?: string;
};

// Authenticated app surfaces render above the fold content that must paint
// at first contentful paint. Reveal is a no-op wrapper there: no hidden
// initial state, no IntersectionObserver, no transition delaying LCP.
const APP_ROUTE_PREFIXES = [
  "/dashboard",
  "/courses",
  "/admin",
  "/tutor",
  "/settings",
  "/achievements",
  "/leaderboard",
  "/profile",
] as const;

function isAppPathname(pathname: string): boolean {
  const normalized = pathname.replace(/^\/(?:en|id)(?=\/)/, "");
  return APP_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

/**
 * Scroll-triggered fade + slide-in (same as LandingReveal, usable site-wide).
 * Respects `prefers-reduced-motion`.
 *
 * Content is never hidden during SSR or on the initial above-the-fold
 * render: the initial state is visible so the browser can paint it without
 * waiting for hydration, IntersectionObserver, or the transition. Only
 * elements that start below the fold are hidden after mount (while still
 * offscreen) and revealed by the observer when scrolled into view.
 */
export function Reveal({
  children,
  className,
  rootMargin = "0px 0px -6% 0px",
  threshold = 0.01,
  translateFrom = "translate-y-3",
  duration = "duration-[300ms]",
}: RevealProps) {
  // The duration prop is retained for caller compatibility and normalized
  // to the standard motion-safe:duration-[300ms] class below.
  void duration;
  const pathname = usePathname();
  const reducedMotion = useAppReducedMotion();
  const ref = useRef<HTMLDivElement>(null);

  // Visible from the first render, including SSR. Never start hidden.
  const [visible, setVisible] = useState(true);

  const isAppRoute = pathname !== null && isAppPathname(pathname);
  const isDemo = pathname !== null && /^(?:\/(?:en|id))?\/demo(?:\/|$)/.test(pathname);
  const bypass = isAppRoute || isDemo || reducedMotion;

  useEffect(() => {
    if (bypass) return;

    const el = ref.current;
    if (!el) return;

    // Above the fold (or already scrolled past): keep the visible initial
    // state so LCP is never gated on hydration or a transition.
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight) {
      setVisible(true);
      return;
    }

    // Below the fold: hide offscreen content after mount, then reveal it
    // when it enters the viewport.
    setVisible(false);
    const ob = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setVisible(true);
          ob.disconnect();
        }
      },
      { rootMargin, threshold }
    );
    ob.observe(el);

    return () => ob.disconnect();
  }, [rootMargin, threshold, bypass]);

  if (bypass) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      ref={ref}
      data-scroll-reveal=""
      className={cn(
        "motion-safe:transition-[opacity,transform,translate] motion-safe:duration-[300ms] motion-safe:ease-[var(--ease-out)]",
        visible ? "translate-y-0 opacity-100" : `${translateFrom} opacity-0`,
        "motion-reduce:translate-y-0 motion-reduce:opacity-100",
        className
      )}
    >
      {children}
    </div>
  );
}
