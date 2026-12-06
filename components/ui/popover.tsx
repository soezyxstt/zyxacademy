"use client";

import * as React from "react";
import { Popover as PopoverNs } from "radix-ui";
import { cn } from "@/lib/utils";
import { MobileSearchInlineProvider } from "@/components/navigation/mobile-chrome-context";
import { useDialogOpenState } from "@/hooks/use-dialog-history";

function Popover({ open, defaultOpen, onOpenChange, modal, ...props }: React.ComponentProps<typeof PopoverNs.Root>) {
  const state = useDialogOpenState({ open, defaultOpen, onOpenChange, trackHistory: modal ?? false });
  return <PopoverNs.Root data-slot="popover" modal={modal} {...props} {...state} />;
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverNs.Trigger>) {
  return <PopoverNs.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverNs.Anchor>) {
  return <PopoverNs.Anchor data-slot="popover-anchor" {...props} />;
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  children,
  ...props
}: React.ComponentProps<typeof PopoverNs.Content>) {
  return (
    <PopoverNs.Portal>
      <PopoverNs.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "z-50 w-72 max-w-[calc(100vw-2rem)] origin-(--radix-popover-content-transform-origin) rounded-md border border-border bg-popover p-(--panel-padding) text-popover-foreground shadow-md outline-none duration-[150ms] ease-[var(--ease-out)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
          className
        )}
        {...props}
      >
        <MobileSearchInlineProvider>{children}</MobileSearchInlineProvider>
      </PopoverNs.Content>
    </PopoverNs.Portal>
  );
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
