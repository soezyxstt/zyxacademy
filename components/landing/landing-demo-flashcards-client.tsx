"use client";

import dynamic from "next/dynamic";
import type { FlashcardDemoCard } from "@/components/landing/demo/flashcard-demo";

function FlashcardDemoLoading() {
  return (
    <div aria-hidden="true">
      <div className="h-[230px] w-full rounded-xl border border-border bg-card shadow-sm md:h-[250px]" />
      <div className="mt-4 grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((grade) => (
          <div key={grade} className="h-[38px] rounded-lg border border-border bg-muted/40" />
        ))}
      </div>
      <div className="mt-3 min-h-6" />
    </div>
  );
}

const FlashcardDemo = dynamic(
  () => import("@/components/landing/demo/flashcard-demo").then((module) => module.FlashcardDemo),
  { ssr: false, loading: FlashcardDemoLoading }
);

export function FlashcardDemoLazy({ cards }: { cards: FlashcardDemoCard[] }) {
  return <FlashcardDemo cards={cards} />;
}
