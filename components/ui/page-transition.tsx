"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { usePathname } from "next/navigation";

export function getTransitionConfig(pathname: string | null, reduceMotion: boolean) {
  const isStudent =
    pathname !== null &&
    (/^(?:\/(?:en|id))?\/demo(?:\/|$)/.test(pathname) ||
      pathname.startsWith("/courses") ||
      pathname.startsWith("/dashboard") ||
      pathname.startsWith("/discussions") ||
      pathname.startsWith("/calendar") ||
      pathname.startsWith("/feedback") ||
      pathname.startsWith("/leaderboard") ||
      pathname === "/pet" || pathname.startsWith("/pet/") ||
      pathname.startsWith("/achievements") ||
      pathname.startsWith("/students") ||
      pathname.startsWith("/profile") ||
      pathname.startsWith("/settings"));

  const duration = reduceMotion ? 0 : isStudent ? 0.2 : 0.25;
  const initialY = reduceMotion ? 0 : isStudent ? 6 : 12;

  return { duration, initialY, isStudent };
}

export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduceMotion = useAppReducedMotion();
  const { duration, initialY, isStudent } = getTransitionConfig(pathname, reduceMotion);
  const isAppSurface = isStudent || pathname?.startsWith("/admin") || pathname?.startsWith("/tutor");

  if (reduceMotion || isAppSurface) {
    return (
      <div data-page-transition="" className="min-w-0">
        {children}
      </div>
    );
  }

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
