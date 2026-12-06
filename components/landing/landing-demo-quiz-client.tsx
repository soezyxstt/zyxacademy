"use client";

import type { ReactNode } from "react";
import { Timer } from "lucide-react";
import dynamic from "next/dynamic";
import { DemoFrame } from "@/components/landing/demo/demo-frame";
import type { QuizDemoOption } from "@/components/landing/demo/quiz-demo";
import { useTranslations } from "@/lib/i18n/client";

function QuizDemoLoading() {
  const t = useTranslations("marketing");
  return (
    <div aria-hidden="true">
      <DemoFrame
        title={t("home.weeklyQuizFrameTitle")}
        meta={
          <>
            <span className="flex items-center gap-1 font-mono">
              <Timer className="size-3.5" aria-hidden />
              09:41
            </span>
            <span aria-hidden>·</span>
            <span>3/10</span>
          </>
        }
      >
        <div className="h-[26px] w-3/4 rounded-md bg-muted" />
        <div className="mt-4 space-y-2.5">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="h-[46px] rounded-lg border border-border bg-muted/40 md:h-[54px] md:rounded-xl" />
          ))}
        </div>
      </DemoFrame>
    </div>
  );
}

const QuizDemo = dynamic(
  () => import("@/components/landing/demo/quiz-demo").then((module) => module.QuizDemo),
  { ssr: false, loading: QuizDemoLoading }
);

export function QuizDemoLazy({ prompt, options, correctPanel, wrongPanel }: { prompt: ReactNode; options: QuizDemoOption[]; correctPanel: ReactNode; wrongPanel: ReactNode }) {
  return <QuizDemo prompt={prompt} options={options} correctPanel={correctPanel} wrongPanel={wrongPanel} />;
}
