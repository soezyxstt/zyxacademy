"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlanPreviewGrid } from "@/components/pricing/plan-preview-grid";
import { useTranslations } from "@/lib/i18n/client";

export function DashboardPlanPreview() {
  const t = useTranslations("student.dashboard");
  return (
    <section className="mt-6 border-t border-border pt-5 text-left" aria-labelledby="dashboard-plan-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 id="dashboard-plan-title" className="font-heading text-body-base font-semibold text-foreground">
            {t("planPreview.title")}
          </h3>
        </div>
        <Button asChild variant="outline" size="sm" className="self-start sm:self-auto">
          <Link href="/plans">
            {t("planPreview.viewAll")}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <PlanPreviewGrid className="mt-3" />
    </section>
  );
}
