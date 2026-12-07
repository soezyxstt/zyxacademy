"use client";

import type { MouseEvent } from "react";
import { useTutor } from "@/components/course/tutor-drawer";
import { ZyraCosmeticAvatar } from "@/components/gamification/zyra-cosmetic-avatar";
import { MobileTopNavActionButton } from "@/components/navigation/mobile-top-navbar";
import { SidebarTooltip } from "@/components/sidebar-shell";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslations } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

type ZyraLauncherProps =
  | { variant: "sidebar"; collapsed?: boolean }
  | { variant: "mobile-top-nav" | "reader-header"; collapsed?: never };

export function ZyraLauncher({ variant, collapsed }: ZyraLauncherProps) {
  const { canOpenZyra, isOpen, zyraTarget, drawerControlsId, toggleChat, preloadDrawer, avatarId } = useTutor();
  const t = useTranslations("studentCourse.tutorDrawer");

  if (!canOpenZyra) return null;

  const askLabel = t("askZyra");
  const isDrawerOpen = zyraTarget === "drawer" && isOpen;
  const label = isDrawerOpen ? t("closeAssistant") : askLabel;
  const buttonProps = {
    type: "button" as const,
    "data-tour": "zyra",
    "aria-expanded": zyraTarget === "drawer" ? isOpen : undefined,
    "aria-controls": drawerControlsId,
    onPointerEnter: preloadDrawer,
    onPointerDownCapture: preloadDrawer,
    onFocus: preloadDrawer,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      event.currentTarget.focus({ preventScroll: true });
      toggleChat();
    },
  };
  const avatar = (
    <span aria-hidden="true" className="inline-flex shrink-0">
      <ZyraCosmeticAvatar cosmeticId={avatarId} headOnly size={variant === "reader-header" ? 20 : 22} />
    </span>
  );

  if (variant === "mobile-top-nav") {
    return (
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>
            <MobileTopNavActionButton
              {...buttonProps}
              label={label}
              className={isDrawerOpen ? "border-primary/40 bg-primary/10 text-primary aria-expanded:bg-primary/10 aria-expanded:text-primary dark:border-primary/40 dark:bg-primary/10" : undefined}
            >
              {avatar}
            </MobileTopNavActionButton>
          </TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  if (variant === "reader-header") {
    return (
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              {...buttonProps}
              aria-label={label}
              variant="ghost"
              size="icon-sm"
              className={cn(
                "rounded-lg md:hidden",
                isDrawerOpen && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary aria-expanded:bg-primary/10 aria-expanded:text-primary dark:hover:bg-primary/15",
              )}
            >
              {avatar}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <div className={cn(
      "shrink-0 border-t border-border/60",
      collapsed ? "flex justify-center px-1 py-1.5" : "px-2.5 py-2",
    )}>
      <SidebarTooltip label={label} collapsed={Boolean(collapsed)}>
        <Button
          {...buttonProps}
          aria-label={label}
          variant="ghost"
          size={collapsed ? "icon-lg" : "lg"}
          className={cn(
            "rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !collapsed && "w-full [&>span]:justify-start [&>span]:gap-2.5",
            isDrawerOpen
              ? "border-primary/35 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary aria-expanded:bg-primary/10 aria-expanded:text-primary dark:hover:bg-primary/15"
              : "border-border/70 bg-muted/40 text-foreground hover:bg-muted/80 dark:hover:bg-muted/80",
          )}
        >
          {avatar}
          {!collapsed && <MiddleTruncate text={label} />}
          {!collapsed && isDrawerOpen && <span aria-hidden="true" className="ml-auto size-2 rounded-full bg-primary" />}
        </Button>
      </SidebarTooltip>
    </div>
  );
}
