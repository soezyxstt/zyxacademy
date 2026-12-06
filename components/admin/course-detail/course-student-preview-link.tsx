"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useTranslations } from "@/lib/i18n/client";
import { AdminIconAction } from "@/components/admin/icon-action";
import { cn } from "@/lib/utils";

export function CourseStudentPreviewLink({
  courseId,
  className,
}: {
  courseId: string;
  className?: string;
}) {
  const t = useTranslations("adminAcademic");
  const label = t("courses.studentView");
  return (
    <AdminIconAction
      asChild
      variant="ghost"
      label={label}
      className={cn("shrink-0", className)}
    >
      <Link
        href={`/courses/${encodeURIComponent(courseId)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
      >
        <ExternalLink className="size-4" aria-hidden="true" />
      </Link>
    </AdminIconAction>
  );
}
