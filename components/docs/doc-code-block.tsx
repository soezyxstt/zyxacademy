"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import type { DocLocale } from "@/lib/docs/types";
import { cn } from "@/lib/utils";

export function DocCodeBlock({
  label,
  code,
  locale,
}: {
  label?: string;
  code: string;
  locale: DocLocale;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const copyLabel = locale === "en" ? "Copy" : "Salin";
  const copiedLabel = locale === "en" ? "Copied" : "Disalin";

  return (
    <div className="my-4 overflow-hidden rounded-lg border border-border bg-muted/30">
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-3.5 py-2">
        <MiddleTruncate text={label ?? (locale === "en" ? "Example" : "Contoh")} className="min-w-0 flex-1 text-metadata font-medium text-muted-foreground" />
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={handleCopy}
          aria-label={copied ? copiedLabel : copyLabel}
          className="text-muted-foreground hover:text-foreground"
        >
          <span className="grid grid-cols-1">
            <span className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", copied ? "opacity-0" : "opacity-100")}>
              <Copy className="size-3.5" aria-hidden />{copyLabel}
            </span>
            <span aria-hidden={!copied} className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", copied ? "opacity-100" : "opacity-0")}>
              <Check className="size-3.5 text-status-success" aria-hidden />{copiedLabel}
            </span>
          </span>
        </Button>
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-code text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}
