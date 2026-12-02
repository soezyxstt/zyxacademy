"use client";

import { useTranslations } from "@/lib/i18n/client";

import { ZyraPetStateSchema, type ZyraPetState } from "@/lib/zyra/murid";
import { cn } from "@/lib/utils";
import { ZyraCosmeticAvatar } from "@/components/gamification/zyra-cosmetic-avatar";

export function ZyraPet({ state, className }: { state: ZyraPetState; className?: string }) {
  const t = useTranslations("zyra.pet");
  const safeState = ZyraPetStateSchema.parse(state);
  const status = t(safeState);
  return (
    <div className={cn("relative flex items-center justify-center", className)} aria-label={status}>
      <div className={cn(
        "relative flex size-20 items-center justify-center",
        safeState === "quota_resting" && "text-status-warning",
        safeState === "error" && "text-status-error",
        safeState === "success" && "text-status-success",
      )}>
        <ZyraCosmeticAvatar size={80} />
      </div>
      <span className="sr-only" aria-live="polite">{status}</span>
    </div>
  );
}
