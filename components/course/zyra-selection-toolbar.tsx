"use client";

import { useMemo } from "react";
import { BookOpen, LineChart, ListOrdered, MessageSquareText, X } from "lucide-react";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverClose, PopoverContent, PopoverTitle } from "@ui-sdk/react/popover";
import { buttonVariants } from "@/components/ui/button";
import { useTranslations } from "@/lib/i18n/client";
import type { ZyraSelectionContext } from "@/lib/zyra/selection-serializer";

export interface ZyraSelectionToolbarProps {
  courseId: string;
  selectionContext: ZyraSelectionContext;
  coords: { top: number; left: number; width: number; height: number };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAskZyra: (intent: string, customQuestion?: string) => void;
}

/** Ask opens the local composer; presets answer beside the selected source. */
export function ZyraSelectionToolbar({ selectionContext, coords, open, onOpenChange, onAskZyra }: ZyraSelectionToolbarProps) {
  const t = useTranslations("studentCourse");
  const anchor = useMemo(() => ({ getBoundingClientRect: () => ({
    x: coords.left, y: coords.top, top: coords.top, left: coords.left,
    right: coords.left + coords.width, bottom: coords.top + coords.height,
    width: Math.max(coords.width, 1), height: Math.max(coords.height, 1),
    toJSON: () => coords,
  }) }), [coords]);
  const short = selectionContext.wordCount <= 4 && !selectionContext.hasMath;
  const actions = [
    { intent: "ask", label: t("selectionToolbar.askZyra"), icon: MessageSquareText, question: undefined },
    { intent: short ? "define" : "clarify", label: t(short ? "selectionToolbar.define" : "inlineZyra.explain"), icon: BookOpen, question: short ? undefined : t("inlineZyra.explainPrompt") },
    { intent: "step_by_step", label: t("selectionToolbar.steps"), icon: ListOrdered, question: t("selectionToolbar.stepsPrompt") },
    { intent: "visualize", label: t("inlineZyra.visualize"), icon: LineChart, question: t("inlineZyra.visualizePrompt") },
  ];
  return <Popover open={open} modal={false} onOpenChange={onOpenChange} presentation="popover">
    <PopoverContent anchor={anchor} side="top" align="center" sideOffset={8} collisionPadding={12} initialFocus="none" finalFocus="none"
      className="z-50 max-w-[calc(100vw-1.5rem)] rounded-lg border border-border bg-card p-1.5 text-foreground shadow-lg">
      <PopoverTitle className="sr-only">{t("selectionToolbar.askZyra")}</PopoverTitle>
      <div className="flex flex-wrap items-center gap-1" onMouseDown={event => event.preventDefault()} onPointerDown={event => event.preventDefault()}>
        {actions.map(action => <Button key={action.intent} onClick={() => onAskZyra(action.intent, action.question)} className={buttonVariants({ variant: "ghost", size: "sm", className: "min-h-9" })}>
          <action.icon className="size-3.5" aria-hidden />{action.label}
        </Button>)}
        <PopoverClose aria-label={t("articleReader.closeAskZyra")} title={t("articleReader.closeAskZyra")} className={buttonVariants({ variant: "ghost", size: "icon-lg" })}><X className="size-4" aria-hidden /></PopoverClose>
      </div>
    </PopoverContent>
  </Popover>;
}
