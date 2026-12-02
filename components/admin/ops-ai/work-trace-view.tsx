"use client";

import { useTranslations } from "@/lib/i18n/client";
import { useState } from "react";
import {
  ChevronDown,
  Loader2,
  AlertCircle,
  XCircle,
  Clock,
} from "lucide-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { OpsAiWorkStep, OpsAiStepStatus } from "@/lib/admin-ops-ai/contracts";
import { cn } from "@/lib/utils";

interface WorkTraceViewProps {
  steps?: OpsAiWorkStep[];
  defaultExpanded?: boolean;
}

function getStatusBadge(status: OpsAiStepStatus, t: ReturnType<typeof useTranslations<"adminOps.opsAi.trace">>) {
  switch (status) {
    case "queued":
      return {
        label: t("queued"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <Clock className="size-3 text-muted-foreground shrink-0" />,
      };
    case "running":
      return {
        label: t("running"),
        badgeClass: "bg-primary/10 text-primary border-primary/30",
        icon: <Loader2 className="size-3 animate-spin text-primary shrink-0" />,
      };
    case "completed":
      return {
        label: t("completed"),
        badgeClass: "bg-status-success/15 text-status-success border-status-success/30",
        icon: <span className="text-muted-foreground shrink-0 select-none">→</span>,
      };
    case "failed":
      return {
        label: t("failed"),
        badgeClass: "bg-destructive/15 text-destructive border-destructive/30",
        icon: <AlertCircle className="size-3 text-destructive shrink-0" />,
      };
    case "cancelled":
      return {
        label: t("cancelled"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <XCircle className="size-3 text-muted-foreground shrink-0" />,
      };
    default:
      return {
        label: t("unknown"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <span className="text-muted-foreground shrink-0 select-none">→</span>,
      };
  }
}

function formatDuration(t: ReturnType<typeof useTranslations<"adminOps.opsAi.trace">>, durationMs?: number): string {
  if (typeof durationMs !== "number" || durationMs < 0) return "";
  if (durationMs < 1000) return t("milliseconds", { count: durationMs });
  return t("seconds", { count: Math.round(durationMs / 100) / 10 });
}

export function WorkTraceView({ steps, defaultExpanded }: WorkTraceViewProps) {
  const t = useTranslations("adminOps.opsAi.trace");
  const systemText = useTranslations("adminOps.opsAi.system");
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    if (typeof defaultExpanded === "boolean") return defaultExpanded;
    return Boolean(steps?.some((s) => s.status === "running" || s.status === "failed"));
  });

  if (!steps || steps.length === 0) {
    return null;
  }

  const isRunning = steps.some((s) => s.status === "running");
  const runningStep = steps.find((s) => s.status === "running");

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded} className="text-body-xs font-sans text-muted-foreground my-2 select-text">
      {/* Collapsible toggle header (Cloudflare style: > Jejak Kerja Audit) */}
      <CollapsibleTrigger
        type="button"
        aria-label={t("toggle")}
        className="group flex items-start text-left gap-1.5 text-body-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-0.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring w-full"
      >
        <ChevronDown className="size-3 text-muted-foreground group-hover:text-foreground transition-transform duration-200 -rotate-90 group-data-[open]:rotate-0 motion-reduce:transition-none mt-0.5 shrink-0" aria-hidden="true" />

        <span className="font-sans text-body-sm font-medium text-foreground block leading-snug break-words">
          <span>{t("heading", { count: steps.length })}</span>
          {isRunning && runningStep && (
            <span className="ml-1.5 inline-flex items-center gap-1 text-body-2xs text-primary font-normal font-sans">
              <Loader2 className="size-2.5 animate-spin" />
              <span>{runningStep.title}</span>
            </span>
          )}
        </span>
      </CollapsibleTrigger>

      {/* Expanded list with clean -> arrow items */}
      <CollapsiblePanel>
        <div className="mt-1.5 pl-2 border-l border-border/50 space-y-1 text-body-xs font-mono leading-relaxed text-muted-foreground">
          {steps.map((step) => {
            const badge = getStatusBadge(step.status, t);
            const duration = formatDuration(t, step.durationMs);

            return (
              <div key={step.stepId} className="flex items-start gap-1.5 group">
                <div className="mt-0.5">{badge.icon}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "break-words",
                        step.status === "running" && "text-primary font-medium",
                        step.status === "failed" && "text-destructive",
                        step.status === "completed" && "text-foreground/85"
                      )}
                    >
                      {step.title}
                    </span>

                    <span
                      className={cn(
                        "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-body-2xs font-semibold leading-tight font-sans",
                        badge.badgeClass
                      )}
                    >
                      {badge.label}
                    </span>

                    {duration && (
                      <span className="text-body-2xs text-muted-foreground shrink-0">
                        ({duration})
                      </span>
                    )}
                  </div>

                  {step.detail && (
                    <p className="text-body-xs text-muted-foreground pl-2 mt-0.5 line-clamp-2 font-sans">
                      {step.detail}
                    </p>
                  )}

                  {step.error && (
                    <p className="text-body-xs text-destructive pl-2 mt-0.5 font-sans">
                      {step.error === "EMPTY_MODEL_RESPONSE" ? systemText("emptyResponseError") : step.error}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
