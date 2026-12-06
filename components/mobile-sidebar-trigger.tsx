"use client";

import { useTranslations } from "@/lib/i18n/client";
import { Menu } from "lucide-react";
import { openMobileSidebar } from "@/components/sidebar-shell";
import { cn } from "@/lib/utils";

export function MobileSidebarTrigger({ className }: { className?: string }) {
  const t = useTranslations("ui.navigation");
  return (
    <button
      type="button"
      onClick={openMobileSidebar}
      aria-label={t("open")}
      className={cn(
        "flex size-8 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-xs transition-colors hover:bg-muted hover:text-foreground active:scale-95 cursor-pointer",
        className
      )}
    >
      <Menu className="size-4" />
    </button>
  );
}
