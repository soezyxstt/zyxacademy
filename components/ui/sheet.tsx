"use client"

import * as React from "react"
import { Dialog as SheetPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { XIcon } from "lucide-react"
import { useTranslations } from "next-intl"
import { MobileSearchInlineProvider } from "@/components/navigation/mobile-chrome-context"
import { useDialogOpenState } from "@/hooks/use-dialog-history"
import { useDragDismiss } from "@/hooks/use-drag-dismiss"

const SheetCloseContext = React.createContext<(() => void) | null>(null)

function Sheet({ open, defaultOpen, onOpenChange, ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  const state = useDialogOpenState({ open, defaultOpen, onOpenChange })
  const onOpenChangeRef = React.useRef(state.onOpenChange)
  React.useEffect(() => {
    onOpenChangeRef.current = state.onOpenChange
  }, [state.onOpenChange])
  const closeSheet = React.useCallback(() => onOpenChangeRef.current(false), [])
  return (
    <SheetCloseContext.Provider value={closeSheet}>
      <SheetPrimitive.Root data-slot="sheet" {...props} {...state} />
    </SheetCloseContext.Provider>
  )
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

const SheetOverlay = React.forwardRef<
  React.ComponentRef<typeof SheetPrimitive.Overlay>,
  React.ComponentProps<typeof SheetPrimitive.Overlay>
>(function SheetOverlay({ className, ...props }, ref) {
  return (
    <SheetPrimitive.Overlay
      ref={ref}
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/20 duration-[200ms] ease-[var(--ease-out)] supports-backdrop-filter:backdrop-blur-xs data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[swiping=true]:animate-none data-[swiping=true]:transition-none data-[drag-dismissed=true]:animate-none data-[drag-released=true]:data-[state=open]:animate-none motion-reduce:duration-[160ms]",
        className
      )}
      {...props}
    />
  )
})

const SHEET_SLIDE_BY_SIDE = {
  bottom:
    "data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
  top:
    "data-[state=open]:slide-in-from-top data-[state=closed]:slide-out-to-top",
  left:
    "data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
  right:
    "data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
} as const

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  closeLabel,
  onEscapeKeyDown,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
  closeLabel?: string
}) {
  const t = useTranslations("ui")
  const closeSheet = React.useContext(SheetCloseContext)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const overlayRef = React.useRef<HTMLDivElement>(null)
  const dragHandlers = useDragDismiss({
    side,
    panelRef,
    overlayRef,
    onDismiss: () => closeSheet?.(),
  })
  const safeAreaClass =
    side === "bottom"
      ? "pb-[max(1rem,env(safe-area-inset-bottom))]"
      : side === "top"
        ? "pt-[max(1rem,env(safe-area-inset-top))]"
        : side === "left"
          ? "pl-[max(1rem,env(safe-area-inset-left))]"
          : "pr-[max(1rem,env(safe-area-inset-right))]"
  return (
    <SheetPortal>
      <SheetOverlay ref={overlayRef} />
      <SheetPrimitive.Content
        ref={panelRef}
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-50 flex flex-col gap-4 overscroll-contain bg-popover bg-clip-padding text-body-sm text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:duration-[300ms] data-[state=closed]:duration-[200ms] ease-[var(--ease-drawer)] data-[swiping=true]:animate-none data-[swiping=true]:transition-none data-[drag-dismissed=true]:animate-none data-[drag-released=true]:data-[state=open]:animate-none data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm motion-reduce:fade-in-0 motion-reduce:fade-out-0 motion-reduce:slide-in-from-bottom-0 motion-reduce:slide-out-to-bottom-0 motion-reduce:slide-in-from-top-0 motion-reduce:slide-out-to-top-0 motion-reduce:slide-in-from-left-0 motion-reduce:slide-out-to-left-0 motion-reduce:slide-in-from-right-0 motion-reduce:slide-out-to-right-0 motion-reduce:duration-[160ms]",
          SHEET_SLIDE_BY_SIDE[side],
          side === "left" || side === "right" ? "max-w-[calc(100%-1rem)]" : "max-h-[calc(100dvh-1rem)]",
          safeAreaClass,
          className
        )}
        {...props}
        onPointerDown={(event) => {
          dragHandlers.onPointerDown(event)
          onPointerDown?.(event)
        }}
        onPointerMove={(event) => {
          dragHandlers.onPointerMove(event)
          onPointerMove?.(event)
        }}
        onPointerUp={(event) => {
          dragHandlers.onPointerUp(event)
          onPointerUp?.(event)
        }}
        onPointerCancel={(event) => {
          dragHandlers.onPointerCancel(event)
          onPointerCancel?.(event)
        }}
        onEscapeKeyDown={(event) => {
          onEscapeKeyDown?.(event)
          if (event.defaultPrevented || !(event.target instanceof Element)) return

          const search = event.target.closest(
            '[data-search-expanded="true"], [data-slot="search-bar"][data-state="open"]'
          )
          const closeSearch = search?.querySelector<HTMLButtonElement>("button[data-search-close]:enabled")
          if (!closeSearch) return

          // Radix handles Escape before the input's React key handler.
          event.preventDefault()
          if (!event.isComposing) closeSearch.click()
        }}
      >
        {side === "bottom" && (
          <div
            data-drag-dismiss-handle=""
            aria-hidden="true"
            className="flex h-11 shrink-0 -mb-4 cursor-grab touch-pan-x items-center justify-center"
          >
            <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
          </div>
        )}
        <MobileSearchInlineProvider>{children}</MobileSearchInlineProvider>
        {showCloseButton && (
          <SheetPrimitive.Close data-slot="sheet-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-3 right-3 after:absolute after:-inset-2 after:content-['']"
              size="icon-sm"
            >
              <XIcon
              />
              <span className="sr-only">{closeLabel ?? t("close")}</span>
            </Button>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1 p-(--panel-padding)", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-(--panel-padding)", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-body-base font-medium text-foreground",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-support text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
