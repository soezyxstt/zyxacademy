"use client";

import type { ComponentProps } from "react";
import { useTranslations } from "@/lib/i18n/client";

type AdminLoadingStatusProps = ComponentProps<"div"> & {
  kind?: "zyraOps" | "zyraUsage";
};

export function AdminLoadingStatus({ kind, "aria-label": label, ...props }: AdminLoadingStatusProps) {
  const t = useTranslations("ui.loadingStatus");
  return <div {...props} role="status" aria-label={label ?? t(kind ?? "default")} />;
}
