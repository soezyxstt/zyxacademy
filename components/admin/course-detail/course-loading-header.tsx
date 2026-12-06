import { Skeleton } from "@/components/ui/skeleton";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export function CourseLoadingHeader({ showSectionNav = true }: { showSectionNav?: boolean }) {
  return (
    <div className="space-y-(--compact-gap)" aria-hidden="true">
      <div className="flex items-center justify-end gap-2 border-b border-border/60 pb-1">
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3 w-12" />
          <Skeleton className="size-9 shrink-0" />
        </div>
      </div>
      {showSectionNav && (
        <div className={tabListClassName}>
          {["w-12", "w-16", "w-14", "w-16"].map((width, index) => (
            <div key={index} className={cn(tabTriggerClassName, "pointer-events-none")}>
              <Skeleton className={cn("h-3.5", width, "opacity-60")} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
