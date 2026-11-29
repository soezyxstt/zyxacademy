"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { SquareArrowOutUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/client";
import { desktopStagingDeepLink } from "@/lib/native/desktop-web-handoff";
import { getNativeRuntime, isNativeShellUserAgent } from "@/lib/native/runtime";

export function DesktopWebHandoff({ variant = "button" }: { variant?: "button" | "sidebar" }) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    const agent = navigator.userAgent;
    const fromWindowsBrowser = /Windows NT/i.test(agent) && getNativeRuntime() === "web" &&
      !isNativeShellUserAgent(agent) && window === window.top;
    setHref(fromWindowsBrowser ? desktopStagingDeepLink(location.origin, pathname ?? "") : null);
  }, [pathname]);
  if (!href) return null;
  const label = t("openDesktopNightly");
  const compact = variant === "sidebar";
  return (
    <Button type="button" variant={compact ? "ghost" : "outline"} size={compact ? "icon-sm" : "sm"} asChild
      className={compact ? "size-7 text-muted-foreground" : "max-lg:w-full"}>
      <a href={href} aria-label={label} title={label} data-desktop-web-handoff>
        <SquareArrowOutUpRight className="size-4" aria-hidden="true" />
        {!compact && label}
      </a>
    </Button>
  );
}
