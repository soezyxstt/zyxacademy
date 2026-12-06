"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";

export function PageTransitionAnimated({
  pathname,
  duration,
  initialY,
  children,
}: {
  pathname: string | null;
  duration: number;
  initialY: number;
  children: ReactNode;
}) {
  return (
    <motion.div
      key={pathname}
      data-page-transition=""
      suppressHydrationWarning
      initial={{ opacity: 0, transform: `translateY(${initialY}px)` }}
      animate={{ opacity: 1, transform: "translateY(0px)" }}
      transition={{ duration, ease: [0.23, 1, 0.32, 1] }}
      className="min-w-0"
    >
      {children}
    </motion.div>
  );
}
