import type { ReactNode } from "react";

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

// Route transitions are handled by PageTransition inside the app shell and
// Reveal on marketing surfaces. There is no cross-group curtain here, so
// switching layout groups never waits on an overlay animation.
export default function RouteTemplate({
  children,
}: {
  children: ReactNode;
}) {
  return <>{children}</>;
}
