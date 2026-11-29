"use client";

import { SquareArrowOutUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useOpenInstalledAppHref } from "@/hooks/use-open-installed-app";
import { useTranslations } from "@/lib/i18n/client";

export function OpenInstalledAppAction({ variant = "navbar" }: { variant?: "navbar" | "sidebar" }) {
  const href = useOpenInstalledAppHref();
  return href ? <OpenInstalledAppLink href={href} variant={variant} /> : null;
}

export function OpenInstalledAppLink({ href, variant = "navbar" }: { href: string; variant?: "navbar" | "sidebar" }) {
  const t = useTranslations("common");
  const label = t("openInstalledApp");
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button asChild variant="ghost" size="icon" className={variant === "sidebar" ? "size-7 text-muted-foreground" : "size-9 text-muted-foreground"}>
            <a href={href} aria-label={label} data-open-installed-app>
              <SquareArrowOutUpRight aria-hidden="true" className="size-4" />
            </a>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
