import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export interface ApplicationPageProps extends ComponentPropsWithoutRef<"div"> {
  spacing?: string;
  maxWidth?: "7xl" | "full";
}

export function ApplicationPage({
  children,
  className,
  spacing = "space-y-(--related-gap)",
  // "7xl" is retained in the prop type for caller compatibility only; the
  // layout is no longer capped and always uses the full available width.
  maxWidth = "full",
  ...props
}: ApplicationPageProps) {
  void maxWidth;
  return (
    <div
      data-application-page=""
      className={cn(
        "w-full min-w-0 max-w-full px-(--page-gutter) pb-[calc(var(--page-bottom)+var(--mobile-bottom-nav-height,0px))] pt-(--page-top)",
        spacing,
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
