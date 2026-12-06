"use client";

import * as React from "react";
import { Dialog as DialogNs } from "radix-ui";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { MobileSearchInlineProvider } from "@/components/navigation/mobile-chrome-context";
import { useDialogOpenState } from "@/hooks/use-dialog-history";

function Dialog({ open, defaultOpen, onOpenChange, ...props }: React.ComponentProps<typeof DialogNs.Root>) {
  const state = useDialogOpenState({ open, defaultOpen, onOpenChange });
  return <DialogNs.Root data-slot="dialog" {...props} {...state} />;
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogNs.Trigger>) {
  return <DialogNs.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogNs.Portal>) {
  return <DialogNs.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogNs.Close>) {
  return <DialogNs.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogNs.Overlay>) {
  return (
    <DialogNs.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/40 duration-[200ms] ease-[var(--ease-out)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-[150ms] supports-backdrop-filter:backdrop-blur-xs",
        className
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeLabel,
  ...props
}: React.ComponentProps<typeof DialogNs.Content> & {
  showCloseButton?: boolean;
  closeLabel?: string;
}) {
  const t = useTranslations("ui");
  return (
    <DialogPortal>
      <DialogOverlay />
      <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center overflow-y-auto overscroll-contain pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] md:p-10">
        <DialogNs.Content
          data-slot="dialog-content"
          className={cn(
            "pointer-events-auto relative grid w-full max-w-lg origin-center gap-(--related-gap) rounded-xl border border-border bg-popover p-(--panel-padding) text-popover-foreground shadow-lg duration-[200ms] ease-[var(--ease-out)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:duration-[150ms] motion-reduce:data-[state=open]:zoom-in-100 motion-reduce:data-[state=closed]:zoom-out-100",
            className
          )}
          {...props}
        >
          <MobileSearchInlineProvider>{children}</MobileSearchInlineProvider>
          {showCloseButton && (
            <DialogNs.Close data-slot="dialog-close" asChild>
              <Button
                variant="ghost"
                className="absolute top-3 right-3 after:absolute after:-inset-2 after:content-['']"
                size="icon-sm"
              >
                <XIcon />
                <span className="sr-only">{closeLabel ?? t("close")}</span>
              </Button>
            </DialogNs.Close>
          )}
        </DialogNs.Content>
      </div>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1 pr-8", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogNs.Title>) {
  return (
    <DialogNs.Title
      data-slot="dialog-title"
      className={cn("font-heading text-section-title font-bold text-foreground", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogNs.Description>) {
  return (
    <DialogNs.Description
      data-slot="dialog-description"
      className={cn("text-support text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
