"use client";

import Link from "next/link";
import { CheckCircle2, Award } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DueFlashcardsData } from "@/types/course-learning";
import { studentSectionClass } from "@/components/course/course-surfaces";
import { MathText } from "@/components/course/math-text";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n/client";

export function DueFlashcardsSkeleton() {
  const t = useTranslations("learning");
  return (
    <div className={cn(studentSectionClass(), "flex flex-col justify-between gap-3")} aria-busy="true">
      <div>
        <h3 className="font-heading text-body-base font-bold text-foreground flex items-center gap-2 mb-3">
          <CheckCircle2 className="size-4.5 text-tertiary-3" aria-hidden="true" />
          {t("flashcards.reviewTitle")}
        </h3>
        <div className="space-y-3" aria-hidden="true">
          <Skeleton className="h-5 w-3/4" />
          <div className="space-y-1">
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      </div>
      <div className="mt-4" aria-hidden="true">
        <Skeleton className="h-7 w-full rounded-md" />
      </div>
    </div>
  );
}

interface DueFlashcardsCardProps {
  courseId: string;
  data: DueFlashcardsData | null;
  isLoading?: boolean;
}

export function DueFlashcardsCard({
  courseId,
  data,
  isLoading = false,
}: DueFlashcardsCardProps) {
  const t = useTranslations("learning");
  if (isLoading) {
    return <DueFlashcardsSkeleton />;
  }

  const isEmpty = !data || data.dueCount === 0;

  return (
    <div className={cn(studentSectionClass(), "flex flex-col justify-between gap-3")}>
      <div>
        <h3 className="font-heading text-body-base font-bold text-foreground flex items-center gap-2 mb-3">
          <CheckCircle2 className="size-4.5 text-tertiary-3" aria-hidden="true" />
          {t("flashcards.reviewTitle")}
        </h3>

        {!isEmpty ? (
          <div className="space-y-3 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div className="">
              <p className="text-body-sm text-foreground">
                {t("flashcards.dueCount", { count: data.dueCount })}
              </p>
            </div>
            <p className="text-body-xs text-muted-foreground leading-relaxed" title={data.nextReviewRecommendation}>
              <MathText as="span">{data.nextReviewRecommendation}</MathText>
            </p>
          </div>
        ) : (
          <div className="space-y-3 py-1 text-left animate-in fade-in duration-300">
            <div className="flex items-center gap-2">
              <Award className="size-4.5 text-status-success shrink-0" aria-hidden="true" />
              <p className="text-body-sm text-status-success font-medium">
                {t("flashcards.allReviewsDone")}
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="mt-4">
        <Link href={`/courses/${courseId}/flashcard`} aria-label={t("flashcards.startReviewAria")}>
          <Button
            size="sm"
            className={cn(
              "rounded-md w-full text-white transition-colors duration-150",
              !isEmpty
                ? "bg-brand-primary hover:bg-brand-primary/95"
                : "bg-muted text-muted-foreground hover:bg-muted/90"
            )}
          >
            {!isEmpty ? t("flashcards.startReview") : t("flashcards.reviewAgain")}
          </Button>
        </Link>
      </div>
    </div>
  );
}
