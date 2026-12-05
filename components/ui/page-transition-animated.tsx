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
      initial={{ opacity: 0, y: initialY }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration, ease: "easeOut" }}
      className="min-w-0"
    >
      {children}
    </motion.div>
  );
}
