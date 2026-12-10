"use client";

import React, { useState, useEffect, useCallback, useRef, type ReactNode } from "react";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Search,
  PanelLeftOpen,
  PanelLeftClose,
  ChevronDown,
  Pin,
  Archive,
} from "lucide-react";
import { DropdownMenu, HoverCard } from "radix-ui";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/logo";
import { useCommandMenu } from "@/components/command-menu";
import { OpenInstalledAppAction } from "@/components/native/open-installed-app-action";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { AppUpdateControl } from "@/components/native/app-update-control";
import { StudentAccountBoundary } from "@/components/student-account-boundary";
import { SidebarAccountMenu } from "@/components/auth/sidebar-account-menu";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useTranslations } from "@/lib/i18n/client";
import { closeDialogsThen, useDialogHistory } from "@/hooks/use-dialog-history";
import { computeDragVelocity, shouldDismissDrag, type DragSample } from "@/hooks/use-drag-dismiss";
import { hapticLight } from "@/lib/native/haptics";
import { isMaterialReaderPathname } from "@/lib/materials/reader-layout";
import {
  closeMobileSidebar,
  hasOpenSidebarOverlay,
  MOBILE_SIDEBAR_QUERY,
  isSidebarOverlayGestureActive,
  isSidebarOverlayTarget,
  syncSidebarOverlayGesture,
} from "@/lib/sidebar-overlay";
import {
  Tooltip,
  TooltipProvider,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";

const prefetchedHrefs = new Set<string>();

export function resetIntentPrefetchCache() {
  prefetchedHrefs.clear();
}

export function prefetchHrefOnIntent(
  router: { prefetch?: (href: string) => void } | null | undefined,
  href?: string,
  prefetch?: boolean,
) {
  if (!href || prefetch === false || prefetch === true) return;
  if (!href.startsWith("/") || prefetchedHrefs.has(href)) return;
  prefetchedHrefs.add(href);
  router?.prefetch?.(href);
}

export function useIntentPrefetch(href?: string, prefetch?: boolean) {
  const router = useRouter();
  return useCallback(() => {
    prefetchHrefOnIntent(router, href, prefetch);
  }, [href, prefetch, router]);
}

export function SidebarTooltip({
  label,
  children,
  collapsed,
}: {
  label: string;
  children: ReactNode;
  collapsed: boolean;
}) {
  if (!collapsed) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function NavItem({
  href,
  icon: Icon,
  label,
  active,
  ariaCurrent = "page",
  onClick,
  className,
  collapsed,
  isChild,
  prefetch,
  onNavigate,
  trailing,
  badge,
  onPin,
  onArchive,
  isPinned,
}: {
  href?: string;
  icon: React.ElementType;
  label: string;
  active?: boolean;
  ariaCurrent?: "page" | "true";
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
  collapsed: boolean;
  isChild?: boolean;
  prefetch?: boolean;
  onNavigate?: (event: { preventDefault(): void }) => false | void;
  trailing?: ReactNode;
  badge?: ReactNode;
  onPin?: (e: React.MouseEvent) => void;
  onArchive?: (e: React.MouseEvent) => void;
  isPinned?: boolean;
}) {
  const navCopy = useTranslations("ui.navigation");
  const { navigate } = useSidebar();
  const handleIntentPrefetch = useIntentPrefetch(href, prefetch);
  const resolvedPrefetch = prefetch ?? false;
  const baseClass = cn(
    "group/item relative flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-body-sm font-medium transition-[color,background-color,transform,scale] active:scale-[0.98] motion-reduce:active:scale-100 w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    active
      ? "bg-muted/80 text-foreground"
      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
    collapsed && "justify-center px-0 size-10 shrink-0 mx-auto",
    isChild && !collapsed && "rounded-lg px-2.5 py-1.5 gap-2",
    className
  );

  const badgeNode = badge && (
    typeof badge === "string" ? (
      <span
        className={cn(
          "inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider leading-none select-none shrink-0 border transition-colors",
          active
            ? "border-brand-primary/30 bg-brand-primary/15 text-brand-primary"
            : "border-border/60 bg-muted/60 text-muted-foreground group-hover/item:text-foreground group-hover/item:border-border/90"
        )}
      >
        {badge}
      </span>
    ) : (
      badge
    )
  );

  const pinButton = onPin && (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onPin(e);
      }}
      title={navCopy(isPinned ? "unpin" : "pin")}
      className={cn(
        "p-1 rounded-md transition-[opacity,background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] cursor-pointer",
        isPinned
          ? "opacity-100 text-brand-primary hover:bg-brand-primary/10"
          : "opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 text-muted-foreground/60 hover:text-foreground hover:bg-muted"
      )}
    >
      <Pin className="size-3.5 fill-current" />
    </button>
  );

  const archiveButton = onArchive && (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onArchive(e);
      }}
      title={navCopy("archive")}
      className="opacity-0 group-hover/item:opacity-100 group-focus-within/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 p-1 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-[opacity,background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] cursor-pointer"
    >
      <Archive className="size-3.5" />
    </button>
  );

  const trailingControls = !collapsed && (
    <div className="flex items-center gap-1 shrink-0">
      {badgeNode}
      {trailing}
      {pinButton}
      {archiveButton}
    </div>
  );

  const content = (
    <>
      <Icon className={cn("shrink-0", isChild ? "size-3.5" : "size-4")} />
      {!collapsed && (
        <MiddleTruncate text={label} className="whitespace-nowrap flex-1 text-left min-w-0" />
      )}
      {trailingControls}
    </>
  );

  const tooltipLabel =
    collapsed && badge && typeof badge === "string" ? `${label} (${badge})` : label;

  const hasLinkActions = Boolean(href && (onPin || onArchive));

  const inner = href ? (
    hasLinkActions ? (
      <div className={cn(baseClass, "gap-1")}>
        <Link href={href} prefetch={resolvedPrefetch} onMouseEnter={handleIntentPrefetch} onFocus={handleIntentPrefetch} onClick={onClick as undefined} onNavigate={event => { if (onNavigate?.(event) !== false) navigate?.(event, href); }} className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", collapsed && "h-full justify-center")} aria-label={collapsed ? tooltipLabel : undefined} aria-current={active ? ariaCurrent : undefined}>
          <Icon className={cn("shrink-0", isChild ? "size-3.5" : "size-4")} />
          {!collapsed && (
            <span className="truncate whitespace-nowrap flex-1 text-left min-w-0">{label}</span>
          )}
        </Link>
        {!collapsed && badgeNode}
        {!collapsed && trailing}
        {!collapsed && pinButton}
        {!collapsed && archiveButton}
      </div>
    ) : (
      <Link href={href} prefetch={resolvedPrefetch} onMouseEnter={handleIntentPrefetch} onFocus={handleIntentPrefetch} onClick={onClick as undefined} onNavigate={event => { if (onNavigate?.(event) !== false) navigate?.(event, href); }} className={baseClass} aria-label={collapsed ? tooltipLabel : undefined} aria-current={active ? ariaCurrent : undefined}>
        {content}
      </Link>
    )
  ) : (
    <button type="button" onClick={onClick} aria-label={collapsed ? tooltipLabel : undefined} className={cn(baseClass, "cursor-pointer")}>
      {content}
    </button>
  );

  return (
    <SidebarTooltip label={tooltipLabel} collapsed={collapsed}>
      {inner}
    </SidebarTooltip>
  );
}

interface SidebarContextValue {
  isMobile: boolean;
  collapsed: boolean;
  activePopoverId: string | null;
  setActivePopoverId: (id: string | null) => void;
  navigate?: (event: { preventDefault: () => void }, href: string) => void;
}

const SidebarContext = React.createContext<SidebarContextValue>({
  isMobile: false,
  collapsed: false,
  activePopoverId: null,
  setActivePopoverId: () => {},
});

export function useSidebar() {
  return React.useContext(SidebarContext);
}

export function NavCollapsible({
  id,
  icon: Icon,
  label,
  active,
  defaultOpen,
  collapsed,
  children,
  trailing,
  previewItems,
}: {
  id?: string;
  icon: React.ElementType;
  label: string;
  active?: boolean;
  defaultOpen?: boolean;
  collapsed: boolean;
  children: ReactNode;
  trailing?: ReactNode;
  previewItems?: string[];
}) {
  const navCopy = useTranslations("ui.navigation");
  const { isMobile, activePopoverId, setActivePopoverId } = useSidebar();
  const [isOpen, setIsOpen] = useState(defaultOpen || active);

  const itemId = id || label.toLowerCase().replace(/[^a-z0-9]/g, "-");
  const isPopoverOpen = activePopoverId === itemId;

  useEffect(() => {
    if (active) {
      setIsOpen(true);
    }
  }, [active]);

  const expandedChildren = React.Children.map(children, (child) => {
    if (React.isValidElement(child)) {
      const childProps = child.props as { onClick?: (e: React.MouseEvent) => void };
      return React.cloneElement(child, {
        collapsed: false,
        isChild: false,
        onClick: (e: React.MouseEvent) => {
          childProps.onClick?.(e);
          setActivePopoverId(null);
        },
      } as Record<string, unknown>);
    }
    return child;
  });

  const triggerButton = (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={() => {
        if (!collapsed) setIsOpen(!isOpen);
      }}
      className={cn(
        "group/collapsible flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-body-sm font-medium transition-colors w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && !isOpen
          ? "bg-brand-primary/10 text-brand-primary"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
        collapsed && "justify-center px-0 size-10 mx-auto"
      )}
    >
      <Icon className="size-4 shrink-0" />
      {!collapsed && (
        <>
          <MiddleTruncate text={label} className="whitespace-nowrap flex-1 text-left min-w-0" />
          {trailing}
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
              !isOpen && "-rotate-90"
            )}
            aria-hidden="true"
          />
        </>
      )}
    </button>
  );

  return (
    <div className="flex flex-col gap-0.5 w-full">
      {collapsed ? (
        <DropdownMenu.Root
          open={isPopoverOpen}
          onOpenChange={(open) => setActivePopoverId(open ? itemId : null)}
          modal={false}
        >
          <SidebarTooltip label={label} collapsed={collapsed && !isPopoverOpen}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={label}
                className={cn(
                  "group/collapsible flex items-center justify-center rounded-xl size-10 mx-auto text-body-sm font-medium transition-colors cursor-pointer",
                  active || isPopoverOpen
                    ? "bg-brand-primary/10 text-brand-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" />
              </button>
            </DropdownMenu.Trigger>
          </SidebarTooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              side="right"
              align="start"
              sideOffset={12}
              onClick={(e) => {
                const target = e.target as HTMLElement;
                if (target.closest("a, button")) {
                  setActivePopoverId(null);
                }
              }}
              className="z-50 min-w-56 max-w-72 origin-(--radix-dropdown-menu-content-transform-origin) rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-[0.97] duration-[180ms] ease-[var(--ease-out)] focus:outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-[140ms]"
            >
              <div className="flex items-center gap-2.5 px-2.5 py-2 pb-2.5 border-b border-border/60 mb-1.5">
                <div className="flex size-7 items-center justify-center rounded-lg bg-brand-primary/10 text-brand-primary shrink-0">
                  <Icon className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <MiddleTruncate as="p" text={label} className="text-body-sm font-semibold text-foreground" />
                </div>
              </div>
              <div className="flex flex-col gap-0.5 max-h-80 overflow-y-auto ds-scrollbar">
                {expandedChildren}
              </div>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : !isOpen && !isMobile ? (
        <HoverCard.Root openDelay={250} closeDelay={150}>
          <HoverCard.Trigger asChild>
            {triggerButton}
          </HoverCard.Trigger>
          <HoverCard.Portal>
            <HoverCard.Content
              side="right"
              align="start"
              sideOffset={14}
              className="z-50 w-64 origin-(--radix-hover-card-content-transform-origin) rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-[0.97] duration-[180ms] ease-[var(--ease-out)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-[140ms]"
            >
              <div className="flex items-center gap-2.5 pb-2.5 border-b border-border/60">
                <div className="flex size-7 items-center justify-center rounded-lg bg-brand-primary/10 text-brand-primary shrink-0">
                  <Icon className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <MiddleTruncate as="p" text={label} className="text-body-sm font-semibold text-foreground" />
                  <p className="text-body-xs text-muted-foreground">{navCopy("moduleCategory")}</p>
                </div>
              </div>
              {previewItems && previewItems.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                    {navCopy("modules")}
                  </p>
                  <div className="flex flex-col gap-1">
                    {previewItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 text-body-xs text-foreground/80 px-1.5 py-1 rounded-md bg-muted/40"
                      >
                        <span className="size-1.5 rounded-full bg-brand-primary/70 shrink-0" />
                        <MiddleTruncate text={item} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </HoverCard.Content>
          </HoverCard.Portal>
        </HoverCard.Root>
      ) : (
        triggerButton
      )}
      {!collapsed && (
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
          <CollapsibleContent>
            <div className="flex flex-col gap-0.5 pl-1.5 border-l border-border/60 ml-4.5 my-0.5 min-w-0">
              {children}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}



export function NavGroup({
  label,
  collapsed,
  trailing,
}: {
  label: string;
  collapsed: boolean;
  trailing?: ReactNode;
}) {
  if (collapsed) {
    return <div className="my-1.5 w-5 border-t border-border/60 shrink-0" />;
  }
  return (
    <div className="flex items-center justify-between gap-1 px-2.5 pt-3 pb-1">
      <MiddleTruncate
        as="p"
        text={label}
        className="text-body-2xs font-semibold tracking-wider text-muted-foreground/80 uppercase font-sans"
      />
      {trailing}
    </div>
  );
}

export function SidebarBackLink({
  href,
  label,
  collapsed,
  prefetch,
}: {
  href: string;
  label: string;
  collapsed: boolean;
  prefetch?: boolean;
}) {
  const handleIntentPrefetch = useIntentPrefetch(href, prefetch);
  return (
    <SidebarTooltip label={label} collapsed={collapsed}>
      <Link
        href={href}
        prefetch={prefetch ?? false}
        onMouseEnter={handleIntentPrefetch}
        onFocus={handleIntentPrefetch}
        aria-label={collapsed ? label : undefined}
        className={cn(
          "flex items-center gap-2 rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          collapsed
            ? "mx-auto size-10 shrink-0 justify-center px-0"
            : "w-full px-2.5 py-1.5 text-body-xs font-medium"
        )}
      >
        <ArrowLeft className={cn("shrink-0", collapsed ? "size-4" : "size-3.5")} />
        {!collapsed && <MiddleTruncate text={label} />}
      </Link>
    </SidebarTooltip>
  );
}

function SidebarUserMenu({ collapsed }: { collapsed: boolean }) {
  return <StudentAccountBoundary>{({ data }) => data?.user ? <SidebarAccountMenu collapsed={collapsed} session={data} /> : null}</StudentAccountBoundary>;
}

function parseTranslateXComponent(value: string, panelWidth: number): number | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "none") return null;
  let depth = 0;
  let end = trimmed.length;
  for (let i = 0; i < trimmed.length; i++) {
    const char = trimmed[i]!;
    if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (depth === 0 && /\s/.test(char)) {
      end = i;
      break;
    }
  }
  const first = trimmed.slice(0, end).trim();
  if (first.startsWith("calc(")) {
    let total = 0;
    let found = false;
    for (const match of first.matchAll(/([+-]?\s*\d+(?:\.\d+)?)(%|px)?/g)) {
      const amount = Number.parseFloat((match[1] ?? "").replace(/\s+/g, ""));
      if (!Number.isFinite(amount)) continue;
      found = true;
      total += match[2] === "%" ? (amount / 100) * panelWidth : amount;
    }
    return found ? total : null;
  }
  if (first.endsWith("%")) {
    const amount = Number.parseFloat(first);
    return Number.isFinite(amount) ? (amount / 100) * panelWidth : null;
  }
  const amount = Number.parseFloat(first);
  return Number.isFinite(amount) ? amount : null;
}

function readComputedTranslateX(sidebar: HTMLElement, panelWidth: number): number | null {
  let total = 0;
  let found = false;
  try {
    const transformValue = getComputedStyle(sidebar).transform;
    const matrix = new DOMMatrix(getComputedStyle(sidebar).transform);
    if (Number.isFinite(matrix.m41)) {
      total += matrix.m41;
      found ||= transformValue.trim() !== "none";
    }
  } catch {
    // The translate property below can still provide the offset.
  }
  const translateX = parseTranslateXComponent(getComputedStyle(sidebar).translate, panelWidth);
  if (translateX !== null) {
    total += translateX;
    found = true;
  }
  return found ? total : null;
}

function rubberBandTranslateX(value: number, panelWidth: number): number {
  if (value > 0) return value * 0.2;
  if (value < -panelWidth) return -panelWidth + (value + panelWidth) * 0.2;
  return value;
}

interface SidebarShellProps {
  collapsedKey: string;
  logoHref: string;
  logoLabel: string;
  nav: (collapsed: boolean) => ReactNode;
  headerActions?: (collapsed: boolean) => ReactNode;
  topSection?: (collapsed: boolean) => ReactNode;
  bottomSection?: (collapsed: boolean) => ReactNode;
  showAccountTools?: boolean;
}

export function SidebarShell({
  collapsedKey,
  logoHref,
  logoLabel,
  nav,
  headerActions,
  topSection,
  bottomSection,
  showAccountTools = true,
}: SidebarShellProps) {
  const t = useTranslations("common");
  const ui = useTranslations("ui");
  const navCopy = useTranslations("ui.navigation");
  const actualPathname = usePathname();
  const router = useRouter();
  const experience = useStudentExperience();
  const pathname = experience.pathname ?? actualPathname;
  const { setOpen: setSearchOpen } = useCommandMenu();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  useDialogHistory(isMobile && mobileOpen, closeMobileSidebar);
  const [mounted, setMounted] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [modKeyHint, setModKeyHint] = useState("Ctrl + K");
  const [activePopoverId, setActivePopoverId] = useState<string | null>(null);
  const isMaterialReaderRoute = isMaterialReaderPathname(pathname);
  const [readerCollapsed, setReaderCollapsed] = useState(isMaterialReaderRoute);

  const sidebarRef = useRef<HTMLElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [edgeDragActive, setEdgeDragActive] = useState(false);
  const drawerDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    panelWidth: number;
    samples: DragSample[];
    reducedMotion: boolean;
    activated: boolean;
    mode: "open" | "close";
    initialTranslateX: number;
    seededMidTransition: boolean;
  } | null>(null);

  // Single owner for mobile drawer pointer drags. The compatibility controller
  // no longer registers its own swipe or writes drawer styles.
  useEffect(() => {
    if (!mounted || !isMobile) return;

    const clearDrawerDragVisuals = (targetOpen: boolean) => {
      const sidebar = sidebarRef.current;
      if (sidebar) {
        sidebar.style.translate = targetOpen ? "0 0" : "-100% 0";
        delete sidebar.dataset.swiping;
      }
      if (overlayRef.current) {
        delete overlayRef.current.dataset.swiping;
        overlayRef.current.style.opacity = "";
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (drawerDragRef.current) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-swipe-lock]")) return;
      if (hasOpenSidebarOverlay()) return;
      const sidebar = sidebarRef.current;
      if (!sidebar) return;
      if (mobileOpen) {
        if (!target || !sidebar.contains(target)) return;
        if (target.closest('button, a, input, textarea, select, [contenteditable="true"], [data-swipe-lock]')) return;
        const panelWidth = Math.max(1, sidebar.getBoundingClientRect().width);
        const computedTranslateX = readComputedTranslateX(sidebar, panelWidth);
        const initialTranslateX = computedTranslateX ?? 0;
        drawerDragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startTime: performance.now(),
          panelWidth,
          samples: [{ t: performance.now(), offset: -initialTranslateX }],
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          activated: false,
          mode: "close",
          initialTranslateX,
          seededMidTransition: computedTranslateX !== null && Math.abs(initialTranslateX) > 0.5,
        };
        return;
      }
      const edge = Math.max(60, window.innerWidth * 0.15);
      if (event.clientX > edge) return;
      if (target?.closest('button, a, input, textarea, select, [contenteditable="true"], canvas, [data-swipe-lock]')) return;
      const panelWidth = Math.max(1, sidebar.getBoundingClientRect().width);
      const computedTranslateX = readComputedTranslateX(sidebar, panelWidth);
      const initialTranslateX = computedTranslateX ?? -panelWidth;
      drawerDragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startTime: performance.now(),
        panelWidth,
        samples: [{ t: performance.now(), offset: initialTranslateX + panelWidth }],
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        activated: false,
        mode: "open",
        initialTranslateX,
        seededMidTransition: computedTranslateX !== null && Math.abs(initialTranslateX + panelWidth) > 0.5,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
      const drag = drawerDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const sidebar = sidebarRef.current;
      if (!sidebar) return;
      let dx = event.clientX - drag.startX;
      let dy = event.clientY - drag.startY;

      if (!drag.activated) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          drawerDragRef.current = null;
          return;
        }
        if (drag.mode === "close" && dx > 0) {
          drawerDragRef.current = null;
          return;
        }
        if (drag.mode === "open" && dx < 0) {
          drawerDragRef.current = null;
          return;
        }
        if (drag.seededMidTransition) {
          const currentTranslateX = readComputedTranslateX(sidebar, drag.panelWidth);
          if (currentTranslateX !== null) {
            drag.initialTranslateX = currentTranslateX;
            drag.startX = event.clientX;
            drag.startY = event.clientY;
            dx = 0;
            dy = 0;
            const rebasedDirection =
              drag.mode === "open" ? currentTranslateX + drag.panelWidth : -currentTranslateX;
            drag.samples = [{ t: performance.now(), offset: rebasedDirection }];
          }
        }
        drag.activated = true;
        try {
          sidebar.setPointerCapture(drag.pointerId);
        } catch {
          // Window move tracking still applies without capture.
        }
        sidebar.dataset.swiping = "true";
        if (overlayRef.current) overlayRef.current.dataset.swiping = "true";
        if (drag.mode === "open") setEdgeDragActive(true);
      }

      const unbandedTranslateX = drag.initialTranslateX + dx;
      const direction =
        drag.mode === "open" ? unbandedTranslateX + drag.panelWidth : -unbandedTranslateX;
      const displayTranslateX = rubberBandTranslateX(unbandedTranslateX, drag.panelWidth);
      sidebar.style.translate = `${displayTranslateX}px 0px`;
      const overlay = overlayRef.current;
      if (overlay) {
        const progress = Math.min(1, Math.max(0, direction / drag.panelWidth));
        overlay.style.opacity = String(drag.mode === "open" ? progress : 1 - progress);
      }
      const now = performance.now();
      drag.samples.push({ t: now, offset: direction });
      while (drag.samples.length > 1 && now - drag.samples[0]!.t > 100) drag.samples.shift();
    };

    const finishDrag = (event: PointerEvent, cancelled: boolean) => {
      const drag = drawerDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startX;
      const unbandedTranslateX = drag.initialTranslateX + dx;
      const direction =
        drag.mode === "open" ? unbandedTranslateX + drag.panelWidth : -unbandedTranslateX;
      const now = performance.now();
      drag.samples.push({ t: now, offset: direction });
      const commit =
        drag.activated &&
        !cancelled &&
        shouldDismissDrag({
          offset: direction,
          panelSize: drag.panelWidth,
          velocityPxPerSecond: drag.reducedMotion ? 0 : computeDragVelocity(drag.samples, now),
          elapsedMs: now - drag.startTime,
          reducedMotion: drag.reducedMotion,
        });
      const sidebar = sidebarRef.current;
      if (sidebar?.hasPointerCapture(event.pointerId)) {
        try {
          sidebar.releasePointerCapture(event.pointerId);
        } catch {
          // Capture may already be released.
        }
      }
      const closeWillCommit =
        commit && drag.mode === "close" && isMobile && mobileOpen && !hasOpenSidebarOverlay();
      const targetOpen = drag.mode === "open" ? commit : !closeWillCommit;
      clearDrawerDragVisuals(targetOpen);
      drawerDragRef.current = null;
      if (drag.mode === "open") setEdgeDragActive(false);
      if (!commit) return;
      void hapticLight();
      if (drag.mode === "open") {
        window.dispatchEvent(new CustomEvent("zyx:open-mobile-sidebar"));
      } else if (isMobile && mobileOpen && !hasOpenSidebarOverlay()) {
        closeMobileSidebar();
      }
    };

    const handlePointerUp = (event: PointerEvent) => finishDrag(event, false);
    const handlePointerCancel = (event: PointerEvent) => finishDrag(event, true);

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      const activeDrag = drawerDragRef.current;
      drawerDragRef.current = null;
      if (activeDrag) {
        clearDrawerDragVisuals(activeDrag.mode === "close");
      } else if (overlayRef.current) {
        delete overlayRef.current.dataset.swiping;
        overlayRef.current.style.opacity = "";
      }
      setEdgeDragActive(false);
    };
  }, [isMobile, mobileOpen, mounted]);

  useEffect(() => {
    setMounted(true);
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    setModKeyHint(/Mac|iPhone|iPod|iPad/i.test(ua) ? "\u2318K" : "Ctrl + K");

    const stored = localStorage.getItem(collapsedKey);
    if (stored !== null) {
      setCollapsed(stored === "true");
    } else {
      setCollapsed(window.innerWidth < 768);
    }

    const media = window.matchMedia(MOBILE_SIDEBAR_QUERY);
    const handleResize = () => setIsMobile(media.matches);
    handleResize();
    media.addEventListener("change", handleResize);
    return () => media.removeEventListener("change", handleResize);
  }, [collapsedKey]);

  useEffect(() => {
    if (!mounted) return;
    let innerFrame = 0;
    const outerFrame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => {
        setIsReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(outerFrame);
      cancelAnimationFrame(innerFrame);
    };
  }, [mounted]);

  useEffect(() => {
    setMobileOpen(false);
    setActivePopoverId(null);
    setReaderCollapsed(isMaterialReaderRoute);
  }, [isMaterialReaderRoute, pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handlePointerDownCapture = (e: PointerEvent) => {
      syncSidebarOverlayGesture(e.target);
    };
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        !isSidebarOverlayTarget(e.target) &&
        !hasOpenSidebarOverlay() &&
        !isSidebarOverlayGestureActive() &&
        sidebarRef.current &&
        !sidebarRef.current.contains(e.target as Node)
      ) {
        closeMobileSidebar();
      }
    };
    document.addEventListener("pointerdown", handlePointerDownCapture, { capture: true });
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownCapture, { capture: true });
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!mounted) return;
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen, mounted]);

  const isCollapsed = isMobile ? false : readerCollapsed || collapsed;
  const navigate = (event: { preventDefault: () => void }, href: string) => {
    if (!isMobile || !mobileOpen) return;
    event.preventDefault();
    closeDialogsThen(closeMobileSidebar, () => router.push(href));
  };

  useEffect(() => {
    setActivePopoverId(null);
  }, [isCollapsed]);

  useEffect(() => {
    const handleOpen = () => setMobileOpen(true);
    const handleClose = () => setMobileOpen(false);
    const handleToggle = () => setMobileOpen((prev) => !prev);

    window.addEventListener("zyx:open-mobile-sidebar", handleOpen);
    window.addEventListener("zyx:close-mobile-sidebar", handleClose);
    window.addEventListener("zyx:toggle-mobile-sidebar", handleToggle);

    return () => {
      window.removeEventListener("zyx:open-mobile-sidebar", handleOpen);
      window.removeEventListener("zyx:close-mobile-sidebar", handleClose);
      window.removeEventListener("zyx:toggle-mobile-sidebar", handleToggle);
    };
  }, []);

  const toggleCollapsed = useCallback(() => {
    const next = !isCollapsed;
    if (readerCollapsed) {
      setReaderCollapsed(false);
    }
    setCollapsed(next);
    localStorage.setItem(collapsedKey, String(next));
  }, [collapsedKey, isCollapsed, readerCollapsed]);

  return (
    <SidebarContext.Provider
      value={{
        isMobile,
        collapsed: isCollapsed,
        activePopoverId,
        setActivePopoverId,
        navigate,
      }}
    >
      <TooltipProvider>
      {mounted && (
        <div
          ref={overlayRef}
          data-slot="mobile-sidebar-overlay"
          data-swiping={edgeDragActive && !mobileOpen ? "true" : undefined}
          className={cn(
            "fixed inset-0 z-40 bg-black/50 transition-opacity duration-200 ease-out data-[swiping=true]:transition-none md:hidden cursor-pointer",
            mobileOpen || edgeDragActive
              ? "opacity-100 pointer-events-auto"
              : "opacity-0 pointer-events-none"
          )}
          style={{ opacity: edgeDragActive && !mobileOpen ? 0 : undefined }}
          onClick={() => {
            if (!hasOpenSidebarOverlay() && !isSidebarOverlayGestureActive()) {
              closeMobileSidebar();
            }
          }}
          aria-hidden="true"
        />
      )}

      <aside
        ref={sidebarRef}
        data-sidebar-ready={mounted ? "true" : undefined}
        aria-hidden={mounted && isMobile && !mobileOpen ? true : undefined}
        inert={mounted && isMobile && !mobileOpen}
        style={{
          ...(isMobile
            ? { translate: mobileOpen ? "0 0" : "-100% 0" }
            : {}),
        }}
        className={cn(
          "flex h-dvh flex-col shrink-0 overflow-hidden",
          "border-r border-border bg-card",
          isReady
            ? "transition-transform duration-[250ms] ease-[var(--ease-out)] data-[swiping=true]:transition-none md:transition-[width] md:duration-[200ms] motion-reduce:transition-none"
            : "transition-transform duration-[250ms] ease-[var(--ease-out)] data-[swiping=true]:transition-none md:transition-none motion-reduce:transition-none",
          "fixed inset-y-0 left-0 z-50 shadow-xl w-[clamp(248px,80vw,300px)] -translate-x-full",
          "md:sticky md:top-0 md:self-start md:translate-x-0 md:z-30 md:shadow-none",
          isCollapsed ? "md:w-[64px]" : "md:w-[248px]"
        )}
      >
        {/* Top Header Bar */}
        <div
          className={cn(
            "flex h-11 shrink-0 items-center border-b border-border/60 gap-0.5",
            isCollapsed ? "justify-center px-1.5" : "px-2.5"
          )}
        >
          {!isCollapsed ? (
            <>
              <Link
                href={logoHref}
                prefetch={false}
                onMouseEnter={() => prefetchHrefOnIntent(router, logoHref)}
                onFocus={() => prefetchHrefOnIntent(router, logoHref)}
                onNavigate={event => navigate(event, logoHref)}
                aria-label={logoLabel}
                className="flex flex-1 min-w-0 items-center pl-1"
              >
                <Logo variant="symbol" className="[--logo-height:1.25rem]" />
              </Link>

              <SidebarTooltip label={ui("back")} collapsed={false}>
                <button
                  type="button"
                  onClick={() => window.history.back()}
                  aria-label={ui("back")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowLeft className="size-4" />
                </button>
              </SidebarTooltip>

              <SidebarTooltip label={navCopy("forward")} collapsed={false}>
                <button
                  type="button"
                  onClick={() => window.history.forward()}
                  aria-label={navCopy("forward")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowRight className="size-4" />
                </button>
              </SidebarTooltip>

              {headerActions?.(false)}

              {showAccountTools && <NotificationBell variant="sidebar" />}
              {showAccountTools && <OpenInstalledAppAction variant="sidebar" />}
              <AppUpdateControl variant="sidebar" />

              {showAccountTools && <SidebarTooltip label={t("searchWithShortcut", { shortcut: modKeyHint })} collapsed={false}>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label={t("searchWithShortcut", { shortcut: modKeyHint })}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <Search className="size-4" />
                </button>
              </SidebarTooltip>}

              <SidebarTooltip label={t("closeSidebar")} collapsed={false}>
                <button
                  type="button"
                  onClick={isMobile ? closeMobileSidebar : toggleCollapsed}
                  aria-label={t("closeSidebar")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <PanelLeftClose className="size-4" />
                </button>
              </SidebarTooltip>
            </>
          ) : (
            <div className="flex flex-col items-center gap-1 py-1">
              <SidebarTooltip label={t("openSidebar")} collapsed={true}>
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-label={t("openSidebar")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <PanelLeftOpen className="size-4" />
                </button>
              </SidebarTooltip>
            </div>
          )}
        </div>

        {/* Optional Top Section (e.g. Streak strip) */}
        {topSection?.(isCollapsed)}

        {/* Collapsed quick navigation, search & header actions */}
        {isCollapsed && (
          <div className="px-1 py-1.5 shrink-0 flex flex-col items-center gap-1 border-b border-border/60">
            <div className="flex items-center gap-0.5">
              <SidebarTooltip label={ui("back")} collapsed={true}>
                <button
                  type="button"
                  onClick={() => window.history.back()}
                  aria-label={ui("back")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowLeft className="size-3.5" />
                </button>
              </SidebarTooltip>
              <SidebarTooltip label={navCopy("forward")} collapsed={true}>
                <button
                  type="button"
                  onClick={() => window.history.forward()}
                  aria-label={navCopy("forward")}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
                >
                  <ArrowRight className="size-3.5" />
                </button>
              </SidebarTooltip>
            </div>
            {showAccountTools && <SidebarTooltip label={t("searchWithShortcut", { shortcut: modKeyHint })} collapsed={true}>
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label={t("searchWithShortcut", { shortcut: modKeyHint })}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/70 hover:text-foreground transition-colors cursor-pointer"
              >
                <Search className="size-4" />
              </button>
            </SidebarTooltip>}
            {showAccountTools && <OpenInstalledAppAction variant="sidebar" />}
            {headerActions?.(true)}
          </div>
        )}

        {/* Main Navigation */}
        {nav(isCollapsed)}

        {/* Optional Bottom Section */}
        {bottomSection?.(isCollapsed)}

        {/* Bottom User Profile Section (Gambar 3 style) */}
        <div
          className={cn(
            "border-t border-border/70 p-2 shrink-0 bg-card/50",
            isCollapsed && "flex justify-center p-1.5"
          )}
        >
          {showAccountTools && <SidebarUserMenu collapsed={isCollapsed} />}
        </div>
      </aside>
      </TooltipProvider>
    </SidebarContext.Provider>
  );
}

export function openMobileSidebar() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("zyx:open-mobile-sidebar"));
  }
}

export { closeMobileSidebar };

export function toggleMobileSidebar() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("zyx:toggle-mobile-sidebar"));
  }
}
