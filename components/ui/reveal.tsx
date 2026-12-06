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

/**
 * Scroll-triggered fade + slide-in (same as LandingReveal, usable site-wide).
 * Respects `prefers-reduced-motion`.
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
  
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  const isAdmin = pathname !== null && pathname.startsWith("/admin");
  const isDemo = pathname !== null && /^(?:\/(?:en|id))?\/demo(?:\/|$)/.test(pathname);

  useEffect(() => {
    setMounted(true);
    if (isAdmin || isDemo || reducedMotion) {
      setVisible(true);
      return;
    }

    const el = ref.current;
    if (!el) return;

    const ob = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) setVisible(true);
      },
      { rootMargin, threshold }
    );
    ob.observe(el);

    return () => ob.disconnect();
  }, [rootMargin, threshold, isAdmin, isDemo, reducedMotion]);

  // Once mounted, bypass animation completely on admin pages to prevent viewport lock on tall pages
  if (isDemo || reducedMotion || (isAdmin && mounted)) {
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
