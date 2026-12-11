"use client";

import { Suspense, lazy, type ReactNode } from "react";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { usePathname } from "next/navigation";

const PageTransitionAnimated = lazy(() =>
  import("./page-transition-animated").then((module) => ({ default: module.PageTransitionAnimated }))
);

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
  const isAuthSurface =
    pathname !== null && /^(?:\/(?:en|id))?\/(?:sign-in|sign-up)(?:\/|$)/.test(pathname);
  const isAppSurface =
    isStudent || isAuthSurface || pathname?.startsWith("/admin") || pathname?.startsWith("/tutor");

  if (reduceMotion || isAppSurface) {
    return (
      <div data-page-transition="" className="min-w-0">
        {children}
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div data-page-transition="" className="min-w-0">
          {children}
        </div>
      }
    >
      <PageTransitionAnimated key={pathname} pathname={pathname} duration={duration} initialY={initialY}>
        {children}
      </PageTransitionAnimated>
    </Suspense>
  );
}
