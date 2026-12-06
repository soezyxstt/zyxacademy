import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function DocLoading() {
  return (
    <AdminLoadingStatus className="min-w-0 max-w-3xl">
      <header className="space-y-2">
        <Skeleton className="h-3 w-32 max-w-full" />
        <Skeleton className="h-7 w-2/3 max-w-full" />
        <Skeleton className="h-4 w-4/5" />
      </header>
      <article className="mt-(--section-gap)">
        {[0, 1, 2].map((section) => (
          <section key={section} className="mt-(--reading-section-gap) first:mt-0">
            <Skeleton className="mb-(--compact-gap) h-6 w-48 max-w-full" />
            <div className="space-y-2.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </section>
        ))}
      </article>
    </AdminLoadingStatus>
  );
}
