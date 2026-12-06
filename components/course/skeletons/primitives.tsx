import type { ReactNode } from "react";
import { ApplicationPage } from "@/components/application-page";
import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";
import {
  tabListStickyBarClassName,
  tabTriggerActiveClassName,
  tabTriggerClassName,
} from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

type CourseSkeletonRegionProps = {
  children: ReactNode;
  className?: string;
  testId?: string;
  announce?: boolean;
};

export function CourseSkeletonRegion({
  children,
  className,
  testId,
  announce = true,
}: CourseSkeletonRegionProps) {
  if (!announce) {
    return (
      <div data-testid={testId} aria-hidden="true" className={className}>
        {children}
      </div>
    );
  }
  return (
    <div role="status" data-testid={testId} className={className}>
      <span className="sr-only">
        <TranslatedText namespace="ui" messageKey="status.loading" />
      </span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

type CourseRouteLoadingShellProps = {
  children: ReactNode;
  className?: string;
  testId?: string;
  slimBar?: "back" | "back-actions" | "actions";
};

export function CourseRouteLoadingShell({
  children,
  className,
  testId,
  slimBar,
}: CourseRouteLoadingShellProps) {
  return (
    <ApplicationPage
      role="status"
      maxWidth="7xl"
      spacing="space-y-(--compact-gap)"
      className={cn("relative", className)}
      data-testid={testId}
    >
      <span className="sr-only">
        <TranslatedText namespace="ui" messageKey="status.loading" />
      </span>
      {slimBar && (
        <div className="mb-2 flex items-center justify-between gap-2" aria-hidden="true">
          {slimBar === "back" || slimBar === "back-actions" ? (
            <Skeleton className="h-8 w-24 max-w-full rounded-md" />
          ) : (
            <span />
          )}
          {slimBar === "actions" || slimBar === "back-actions" ? (
            <div className="flex shrink-0 items-center gap-2">
              <Skeleton className="size-8 rounded-md" />
              <Skeleton className="h-8 w-20 max-w-full rounded-md" />
            </div>
          ) : null}
        </div>
      )}
      <div className="min-w-0" aria-hidden="true">
        {children}
      </div>
    </ApplicationPage>
  );
}

const DEFAULT_TAB_WIDTHS = ["w-16", "w-20", "w-14", "w-24"];

type CourseSkeletonTabStripProps = {
  count?: number;
  widths?: string[];
  className?: string;
};

export function CourseSkeletonTabStrip({
  count = 4,
  widths,
  className,
}: CourseSkeletonTabStripProps) {
  const resolvedWidths = widths ?? DEFAULT_TAB_WIDTHS;
  return (
    <div data-sticky-tabs-bar="flush" className={cn(tabListStickyBarClassName, className)}>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={cn(
            tabTriggerClassName,
            index === 0 && tabTriggerActiveClassName,
            "pointer-events-none",
          )}
        >
          <Skeleton
            className={cn("h-3.5 max-w-full", resolvedWidths[index % resolvedWidths.length], index > 0 && "opacity-60")}
          />
        </div>
      ))}
    </div>
  );
}

type CourseSkeletonSectionHeaderProps = {
  className?: string;
  showMeta?: boolean;
  titleClassName?: string;
  metaClassName?: string;
};

export function CourseSkeletonSectionHeader({
  className,
  showMeta = true,
  titleClassName,
  metaClassName,
}: CourseSkeletonSectionHeaderProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-(--compact-gap) border-b border-border/50 pb-2",
        className,
      )}
    >
      <Skeleton className={cn("h-4 w-36 max-w-[60%]", titleClassName)} />
      {showMeta && <Skeleton className={cn("h-3.5 w-14 shrink-0", metaClassName)} />}
    </div>
  );
}

type CourseSkeletonToolbarProps = {
  children?: ReactNode;
  className?: string;
};

export function CourseSkeletonToolbar({ children, className }: CourseSkeletonToolbarProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-(--compact-gap) border-b border-border/50 pb-2.5",
        className,
      )}
    >
      {children ?? (
        <>
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="h-9 w-44 max-w-full" />
          <Skeleton className="ml-auto size-9 shrink-0" />
        </>
      )}
    </div>
  );
}
