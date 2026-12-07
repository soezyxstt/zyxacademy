"use client";

import { useTranslations } from "next-intl";
import type { ElementType } from "react";
import { MiddleTruncate } from "@/components/ui/middle-truncate";

/** A client translation leaf for copy whose parent server component owns state. */
export function TranslatedText({
  namespace,
  messageKey,
  values,
  as = "span",
  className,
}: {
  namespace: string;
  messageKey: string;
  values?: Record<string, string | number | Date>;
  as?: ElementType | "middle-truncate";
  className?: string;
}) {
  const Element = as === "middle-truncate" ? MiddleTruncate : as;
  const t = useTranslations(namespace as never) as unknown as (
    key: string,
    values?: Record<string, string | number | Date>,
  ) => string;
  return <Element className={className}>{t(messageKey, values)}</Element>;
}
