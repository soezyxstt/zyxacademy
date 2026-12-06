"use client";

import dynamic from "next/dynamic";

function MasteryPathDemoLoading() {
  return (
    <div aria-hidden="true">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="h-[34px] w-32 rounded-md border border-border bg-muted/40" />
        <div className="h-[34px] w-36 rounded-md border border-border bg-muted/40" />
      </div>
      <div className="mt-8">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:flex lg:items-start lg:gap-0">
          {[0, 1, 2, 3, 4, 5].map((node) => (
            <div key={node} className="flex min-w-0 flex-1 items-start justify-center">
              <div className="flex w-full max-w-[160px] flex-col items-center gap-2 text-center lg:w-[120px] lg:shrink-0">
                <span className="flex size-11 items-center justify-center rounded-full border-2 border-border bg-background" />
                <span className="h-[18px] w-16 rounded-md bg-muted" />
                <span className="h-[14px] w-12 rounded-md bg-muted" />
                <span className="h-[14px] w-full rounded-md bg-muted" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const MasteryPathDemo = dynamic(
  () => import("@/components/landing/demo/mastery-path-demo").then((module) => module.MasteryPathDemo),
  { ssr: false, loading: MasteryPathDemoLoading }
);

export function MasteryPathDemoLazy() {
  return <MasteryPathDemo />;
}
