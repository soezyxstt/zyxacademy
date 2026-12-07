"use client";

import * as React from "react";
import { Search, X, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n/client";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  useIsMobileSearchInline,
  useMobileChrome,
  useMobileTopNavSearch,
} from "@/components/navigation/mobile-chrome-context";
import { useViewportMode } from "@/hooks/use-viewport-mode";

export interface SearchBarProps
  extends Omit<React.ComponentProps<"input">, "size"> {
  /** Value of the search input for controlled usage */
  value?: string;
  /** Default value for uncontrolled usage */
  defaultValue?: string;
  /** Callback fired when search query changes */
  onSearch?: (value: string) => void;
  /** Callback fired when clear button is clicked */
  onClear?: () => void;
  /** Visual variant of the search bar */
  variant?: "default" | "muted" | "bordered";
  /** Size variant of the search bar */
  size?: "sm" | "md" | "lg";
  /** Shows a spinning loading state instead of search icon */
  isLoading?: boolean;
  /** Optional keyboard shortcut hint (e.g. "⌘K" or "/") */
  shortcut?: string;
  /** Additional container element CSS classes */
  containerClassName?: string;
  /** Optional element rendered on the far right */
  rightSection?: React.ReactNode;
  /** Enable expandable/collapsible behavior (defaults to true) */
  expandable?: boolean;
  /** Alias for expandable, preserved for toolbar callers */
  collapsible?: boolean;
  /** Controlled expanded state */
  expanded?: boolean;
  /** Initial expanded state for uncontrolled expandable usage */
  defaultExpanded?: boolean;
  /** Callback fired when expanded state changes */
  onExpandedChange?: (expanded: boolean) => void;
  /** Auto-collapse when focus leaves the search bar while query is empty (defaults to true) */
  autoCollapseOnBlur?: boolean;
  /** Minimum remaining horizontal space in px required to stay always expanded instead of collapsing */
  minExpandedWidth?: number;
  /** Delegate to the unified mobile top navbar when active on mobile (defaults to true) */
  mobileTopNav?: boolean;
}

const variantStyles = {
  default:
    "bg-card border border-border hover:border-border-strong focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30",
  muted:
    "bg-muted/40 border border-transparent hover:bg-muted/70 hover:border-border focus-within:bg-background focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30",
  bordered:
    "bg-background border border-border hover:border-foreground/30 focus-within:border-brand-primary focus-within:ring-2 focus-within:ring-brand-primary/25 shadow-xs",
};

const sizeStyles = {
  sm: {
    minExpandedWidth: 200,
    autoExpandedMin: "min-w-[200px]",
    container: "h-9 rounded-lg text-body-sm",
    collapsed: "w-9 max-w-9 min-w-9 flex-none",
    expandedMax: "max-w-full",
    trigger: "size-9",
    icon: "size-3.5",
    input: "min-h-0 py-1 pl-0 pr-1.5 text-body-sm",
    rightPad: "pr-2",
    clear: "p-0.5",
  },
  md: {
    minExpandedWidth: 220,
    autoExpandedMin: "min-w-[220px]",
    container: "h-10 rounded-xl text-body-sm",
    collapsed: "w-10 max-w-10 min-w-10 flex-none",
    expandedMax: "max-w-full",
    trigger: "size-10",
    icon: "size-4",
    input: "min-h-0 py-1.5 pl-0 pr-2 text-body-sm",
    rightPad: "pr-2.5",
    clear: "p-1",
  },
  lg: {
    minExpandedWidth: 240,
    autoExpandedMin: "min-w-[240px]",
    container: "h-12 rounded-lg text-body-sm",
    collapsed: "w-12 max-w-12 min-w-12 flex-none",
    expandedMax: "max-w-full",
    trigger: "size-12",
    icon: "size-4.5",
    input: "min-h-0 py-2 pl-0 pr-2.5 text-body-sm",
    rightPad: "pr-3",
    clear: "p-1.5",
  },
};

export const SPACE_HYSTERESIS_PX = 16;

export interface SearchBarSpaceMeasurement {
  availableWidth: number;
  reservedBySiblings: number;
  layoutRoot: HTMLElement | null;
  walkPath: HTMLElement[];
}

export interface ResolveHasAmpleSpaceInput {
  availableWidth: number;
  threshold: number;
  previousHasAmpleSpace?: boolean | null;
  hysteresisPx?: number;
}

interface SearchBarStyleLike {
  display?: string;
  flexDirection?: string;
  position?: string;
  paddingLeft?: string;
  paddingRight?: string;
  borderLeftWidth?: string;
  borderRightWidth?: string;
  columnGap?: string;
  maxWidth?: string;
  flexGrow?: string;
  boxSizing?: string;
}

type SearchBarGetStyle = (el: HTMLElement) => SearchBarStyleLike;

function parsePxValue(value: string | undefined): number {
  if (!value) return 0;
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isHorizontalFlexStyle(style: SearchBarStyleLike): boolean {
  const display = style.display ?? "";
  if (display !== "flex" && display !== "inline-flex") return false;
  const direction = style.flexDirection ?? "row";
  return direction === "row" || direction === "row-reverse";
}

const defaultGetStyle: SearchBarGetStyle = (el) =>
  typeof globalThis.getComputedStyle === "function"
    ? globalThis.getComputedStyle(el)
    : {};

export function resolveHasAmpleSpace(input: ResolveHasAmpleSpaceInput): boolean;
export function resolveHasAmpleSpace(
  availableWidth: number,
  threshold: number,
  previousHasAmpleSpace?: boolean | null,
  hysteresisPx?: number
): boolean;
export function resolveHasAmpleSpace(
  inputOrAvailableWidth: ResolveHasAmpleSpaceInput | number,
  thresholdArg?: number,
  previousArg?: boolean | null,
  hysteresisArg?: number
): boolean {
  const availableWidth =
    typeof inputOrAvailableWidth === "number"
      ? inputOrAvailableWidth
      : inputOrAvailableWidth.availableWidth;
  const threshold =
    typeof inputOrAvailableWidth === "number"
      ? (thresholdArg ?? 0)
      : inputOrAvailableWidth.threshold;
  const previousHasAmpleSpace =
    typeof inputOrAvailableWidth === "number"
      ? previousArg
      : inputOrAvailableWidth.previousHasAmpleSpace;
  const hysteresisPx =
    typeof inputOrAvailableWidth === "number"
      ? (hysteresisArg ?? SPACE_HYSTERESIS_PX)
      : (inputOrAvailableWidth.hysteresisPx ?? SPACE_HYSTERESIS_PX);

  if (previousHasAmpleSpace === true) {
    return availableWidth >= threshold - hysteresisPx;
  }
  return availableWidth >= threshold;
}

export function measureAvailableHorizontalSpace(
  el: HTMLElement,
  getStyle: SearchBarGetStyle = defaultGetStyle
): SearchBarSpaceMeasurement {
  let current: HTMLElement = el;
  let reservedBySiblings = 0;
  let cappedAvailable = Number.POSITIVE_INFINITY;
  const walkPath: HTMLElement[] = [];

  for (let iteration = 0; iteration < 20; iteration += 1) {
    const parent = current.parentElement;
    if (!parent) {
      if (current === el && walkPath.length === 0) {
        return {
          availableWidth: Math.max(0, el.clientWidth || 0),
          reservedBySiblings,
          layoutRoot: null,
          walkPath,
        };
      }
      return {
        availableWidth: Math.max(
          0,
          Math.min((current.clientWidth || 0) - reservedBySiblings, cappedAvailable)
        ),
        reservedBySiblings,
        layoutRoot: current === el ? null : current,
        walkPath,
      };
    }

    walkPath.push(parent);

    const parentStyle = getStyle(parent);
    const horizontalPadding =
      parsePxValue(parentStyle.paddingLeft) + parsePxValue(parentStyle.paddingRight);
    const horizontalBorder =
      parsePxValue(parentStyle.borderLeftWidth) + parsePxValue(parentStyle.borderRightWidth);
    const parentContentWidth = Math.max(0, (parent.clientWidth || 0) - horizontalPadding);

    const snapshotMaxWidthCap = () => {
      const maxWidthValue = parentStyle.maxWidth?.trim() ?? "";
      if (!maxWidthValue || maxWidthValue.endsWith("%")) return;
      const parsedMaxWidth = parseFloat(maxWidthValue);
      if (!Number.isFinite(parsedMaxWidth) || parsedMaxWidth <= 0) return;
      const cap =
        parentStyle.boxSizing === "content-box"
          ? parsedMaxWidth
          : parsedMaxWidth - horizontalPadding - horizontalBorder;
      cappedAvailable = Math.min(cappedAvailable, cap - reservedBySiblings);
    };

    if (!isHorizontalFlexStyle(parentStyle)) {
      snapshotMaxWidthCap();
      const finalBudget = parentContentWidth - reservedBySiblings;
      return {
        availableWidth: Math.max(0, Math.min(finalBudget, cappedAvailable)),
        reservedBySiblings,
        layoutRoot: parent,
        walkPath,
      };
    }

    const columnGap = parsePxValue(parentStyle.columnGap);
    const visibleSiblings = Array.from(parent.children ?? []).filter((child) => {
      if (child === current) return false;
      const isElement =
        typeof HTMLElement !== "undefined"
          ? child instanceof HTMLElement
          : typeof child === "object" &&
            child !== null &&
            typeof (child as { getBoundingClientRect?: unknown }).getBoundingClientRect ===
              "function";
      if (!isElement) return false;
      const siblingStyle = getStyle(child as HTMLElement);
      if (siblingStyle.display === "none") return false;
      if (siblingStyle.position === "absolute" || siblingStyle.position === "fixed") return false;
      return true;
    });
    const siblingWidths = visibleSiblings.reduce(
      (sum, child) => sum + child.getBoundingClientRect().width,
      0
    );
    reservedBySiblings += siblingWidths + columnGap * visibleSiblings.length;

    // Snapshot this level's cap against only the reservations accumulated
    // so far, before adding the continuation padding and border below.
    snapshotMaxWidthCap();

    const grandParent = parent.parentElement;
    if (grandParent) {
      const grandParentStyle = getStyle(grandParent);
      const parentFlexGrow = parseFloat(parentStyle.flexGrow ?? "");
      if (isHorizontalFlexStyle(grandParentStyle) && parentFlexGrow === 0) {
        reservedBySiblings += horizontalPadding + horizontalBorder;
        current = parent;
        continue;
      }
    }

    const finalBudget = parentContentWidth - reservedBySiblings;
    return {
      availableWidth: Math.max(0, Math.min(finalBudget, cappedAvailable)),
      reservedBySiblings,
      layoutRoot: parent,
      walkPath,
    };
  }

  return {
    availableWidth: 0,
    reservedBySiblings,
    layoutRoot: current === el ? null : current,
    walkPath,
  };
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export const SearchBar = React.forwardRef<HTMLInputElement, SearchBarProps>(
  (
    {
      value,
      defaultValue,
      onChange,
      onKeyDown,
      onSearch,
      onClear,
      variant = "default",
      size = "md",
      isLoading = false,
      shortcut,
      containerClassName,
      className,
      placeholder,
      disabled,
      rightSection,
      expandable,
      collapsible,
      expanded,
      defaultExpanded = false,
      onExpandedChange,
      autoCollapseOnBlur = true,
      minExpandedWidth,
      mobileTopNav = true,
      id,
      "aria-label": ariaLabel,
      ...props
    },
    ref
  ) => {
    const t = useTranslations("search");
    const viewportMode = useViewportMode();
    const { isTopNavActive } = useMobileChrome();
    const isInsideOverlay = useIsMobileSearchInline();
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const triggerRef = React.useRef<HTMLButtonElement | null>(null);
    const lastWidthRef = React.useRef<number | null>(null);
    const animationRef = React.useRef<Animation | null>(null);
    const generatedId = React.useId();
    const inputId = id ?? generatedId;

    const isExpandableProp = expandable ?? collapsible ?? true;
    const currentSize = sizeStyles[size];
    const threshold = minExpandedWidth ?? currentSize.minExpandedWidth;

    const [internalValue, setInternalValue] = React.useState(
      defaultValue ?? ""
    );
    const [internalExpanded, setInternalExpanded] = React.useState(
      defaultExpanded || Boolean(defaultValue) || Boolean(value)
    );
    const [hasAmpleSpace, setHasAmpleSpace] = React.useState<boolean | null>(null);

    const isControlled = value !== undefined;
    const query = isControlled ? (value ?? "") : internalValue;
    const isExpandedControlled = expanded !== undefined;
    const rawExpanded = isExpandedControlled ? expanded : internalExpanded;
    const canCollapse = isExpandableProp && !hasAmpleSpace;
    const isExpanded = !canCollapse || rawExpanded || query.length > 0;
    const prevExpandedRef = React.useRef(isExpanded);
    const prevCanCollapseRef = React.useRef(canCollapse);
    const hasAmpleSpaceRef = React.useRef<boolean | null>(null);
    const canCollapseRef = React.useRef(canCollapse);
    const isExpandedRef = React.useRef(isExpanded);
    const rawExpandedRef = React.useRef(rawExpanded);
    const queryLengthRef = React.useRef(query.length);
    const isExpandedControlledRef = React.useRef(isExpandedControlled);
    const lastCollapsedReservedRef = React.useRef<number | null>(null);
    const remeasureSpaceRef = React.useRef<(() => void) | null>(null);

    const setExpandedState = React.useCallback(
      (next: boolean) => {
        if (!isExpandedControlled) {
          setInternalExpanded(next);
        }
        onExpandedChange?.(next);
      },
      [isExpandedControlled, onExpandedChange]
    );
    const setExpandedStateRef = React.useRef(setExpandedState);

    useIsomorphicLayoutEffect(() => {
      hasAmpleSpaceRef.current = hasAmpleSpace;
      canCollapseRef.current = canCollapse;
      isExpandedRef.current = isExpanded;
      rawExpandedRef.current = rawExpanded;
      queryLengthRef.current = query.length;
      isExpandedControlledRef.current = isExpandedControlled;
      setExpandedStateRef.current = setExpandedState;
    }, [
      hasAmpleSpace,
      canCollapse,
      isExpanded,
      rawExpanded,
      query.length,
      isExpandedControlled,
      setExpandedState,
    ]);

    // Combine forwarded ref and local ref
    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);

    const handleExpand = () => {
      if (disabled) return;
      if (!isExpanded) {
        setExpandedState(true);
        requestAnimationFrame(() => {
          inputRef.current?.focus({ preventScroll: true });
        });
      } else {
        inputRef.current?.focus({ preventScroll: true });
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!isControlled) {
        setInternalValue(e.target.value);
      }
      onChange?.(e);
      onSearch?.(e.target.value);
    };

    const clearQuery = () => {
      if (!isControlled) {
        setInternalValue("");
      }
      onClear?.();
      onSearch?.("");
    };

    const handleClear = () => {
      clearQuery();
      // Re-focus input after clearing so the user can type a new query
      if (inputRef.current) {
        inputRef.current.value = "";
        inputRef.current.focus();
      }
    };

    const closeSearch = () => {
      if (query.length > 0) {
        clearQuery();
      }
      setExpandedState(false);
      requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    };

    const handleContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
      if (!canCollapse || !autoCollapseOnBlur) return;
      const nextFocus = e.relatedTarget as Node | null;
      if (nextFocus && e.currentTarget.contains(nextFocus)) return;
      if (query.length === 0) {
        setExpandedState(false);
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        if (canCollapse) {
          e.preventDefault();
          e.stopPropagation();
          closeSearch();
        } else if (query.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          clearQuery();
        }
      }
    };

    const searchLabel = ariaLabel ?? placeholder ?? t("searchAction");

    const delegateToTopNav =
      mobileTopNav &&
      !disabled &&
      !isInsideOverlay &&
      viewportMode === "mobile" &&
      isTopNavActive;

    const handleDelegatedChange = (nextValue: string) => {
      if (!isControlled) {
        setInternalValue(nextValue);
      }
      if (onChange) {
        onChange({
          target: { value: nextValue },
          currentTarget: { value: nextValue },
        } as React.ChangeEvent<HTMLInputElement>);
      }
      onSearch?.(nextValue);
    };

    useMobileTopNavSearch(
      delegateToTopNav
        ? {
            value: query,
            onChange: handleDelegatedChange,
            onClear: clearQuery,
            placeholder: placeholder ?? t("placeholder"),
            ariaLabel: searchLabel,
            isLoading,
          }
        : null
    );

    React.useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      lastWidthRef.current = el.getBoundingClientRect().width;

      if (typeof ResizeObserver === "undefined") {
        return () => {
          animationRef.current?.cancel();
          animationRef.current = null;
        };
      }

      const observer = new ResizeObserver((entries) => {
        if (animationRef.current) return;
        const entry = entries[0];
        const width =
          entry?.borderBoxSize?.[0]?.inlineSize ??
          el.getBoundingClientRect().width;
        if (width > 0) {
          lastWidthRef.current = width;
        }
      });

      observer.observe(el);
      return () => {
        observer.disconnect();
        animationRef.current?.cancel();
        animationRef.current = null;
      };
    }, [delegateToTopNav]);

    useIsomorphicLayoutEffect(() => {
      if (delegateToTopNav || !isExpandableProp) {
        remeasureSpaceRef.current = null;
        return;
      }
      const el = containerRef.current;
      if (!el) return;

      let cancelled = false;
      let frameId = 0;
      const observedRoots = new Set<HTMLElement>();
      let mutationObservedWalkPath: HTMLElement[] = [];
      let resizeObserver: ResizeObserver | null = null;
      let mutationObserver: MutationObserver | null = null;

      const measure = () => {
        if (cancelled || animationRef.current) return;
        const node = containerRef.current;
        if (!node) return;
        const measured = measureAvailableHorizontalSpace(node);
        if (resizeObserver) {
          for (const observed of Array.from(observedRoots)) {
            if (!measured.walkPath.includes(observed)) {
              resizeObserver.unobserve(observed);
              observedRoots.delete(observed);
            }
          }
          for (const target of measured.walkPath) {
            if (!observedRoots.has(target)) {
              resizeObserver.observe(target);
              observedRoots.add(target);
            }
          }
        }
        if (typeof MutationObserver !== "undefined") {
          const walkPathChanged =
            mutationObservedWalkPath.length !== measured.walkPath.length ||
            mutationObservedWalkPath.some((target, index) => target !== measured.walkPath[index]);
          if (walkPathChanged) {
            mutationObserver?.disconnect();
            mutationObserver = new MutationObserver(() => {
              if (!isExpandedRef.current) {
                lastCollapsedReservedRef.current = 0;
              }
              measure();
            });
            for (const target of measured.walkPath) {
              mutationObserver.observe(target, { childList: true });
            }
            mutationObservedWalkPath = [...measured.walkPath];
          }
        }

        let effectiveAvailableWidth = measured.availableWidth;
        if (canCollapseRef.current && !isExpandedRef.current) {
          lastCollapsedReservedRef.current = measured.reservedBySiblings;
        } else if (
          canCollapseRef.current &&
          isExpandedRef.current &&
          lastCollapsedReservedRef.current !== null
        ) {
          const effectiveReserved = Math.max(
            measured.reservedBySiblings,
            lastCollapsedReservedRef.current
          );
          effectiveAvailableWidth = Math.max(
            0,
            measured.availableWidth - (effectiveReserved - measured.reservedBySiblings)
          );
        }

        const previousHasAmpleSpace = hasAmpleSpaceRef.current;
        const nextHasAmpleSpace = resolveHasAmpleSpace({
          availableWidth: effectiveAvailableWidth,
          threshold,
          previousHasAmpleSpace,
        });
        if (nextHasAmpleSpace !== previousHasAmpleSpace) {
          hasAmpleSpaceRef.current = nextHasAmpleSpace;
          setHasAmpleSpace(nextHasAmpleSpace);
          if (
            nextHasAmpleSpace &&
            rawExpandedRef.current &&
            queryLengthRef.current === 0 &&
            !isExpandedControlledRef.current
          ) {
            setExpandedStateRef.current(false);
          }
        }
      };
      remeasureSpaceRef.current = measure;

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          measure();
        });
      }

      if (typeof requestAnimationFrame !== "undefined") {
        frameId = requestAnimationFrame(() => {
          measure();
        });
      } else {
        measure();
      }

      return () => {
        cancelled = true;
        if (frameId) cancelAnimationFrame(frameId);
        resizeObserver?.disconnect();
        mutationObserver?.disconnect();
        if (remeasureSpaceRef.current === measure) {
          remeasureSpaceRef.current = null;
        }
      };
    }, [delegateToTopNav, isExpandableProp, threshold]);

    useIsomorphicLayoutEffect(() => {
      const prevExpanded = prevExpandedRef.current;
      prevExpandedRef.current = isExpanded;
      const prevCanCollapse = prevCanCollapseRef.current;
      prevCanCollapseRef.current = canCollapse;

      if (!canCollapse || prevExpanded === isExpanded) return;

      if (prevCanCollapse !== canCollapse) {
        const node = containerRef.current;
        if (node) {
          const settledWidth = node.getBoundingClientRect().width;
          if (settledWidth > 0) {
            lastWidthRef.current = settledWidth;
          }
        }
        return;
      }

      const el = containerRef.current;
      if (!el) return;

      const runningAnimation = animationRef.current;
      let fromWidth = lastWidthRef.current;

      if (runningAnimation) {
        fromWidth = el.getBoundingClientRect().width;
        runningAnimation.cancel();
        animationRef.current = null;
      }

      const toWidth = el.getBoundingClientRect().width;
      lastWidthRef.current = toWidth;

      if (
        fromWidth === null ||
        fromWidth <= 0 ||
        toWidth <= 0 ||
        Math.abs(toWidth - fromWidth) < 1
      ) {
        return;
      }

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

      if (prefersReducedMotion || typeof el.animate !== "function") {
        return;
      }

      const easing =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--ease-out")
          .trim() || "cubic-bezier(0.23, 1, 0.32, 1)";

      const animation = el.animate(
        [
          {
            width: `${fromWidth}px`,
            minWidth: `${fromWidth}px`,
            maxWidth: `${fromWidth}px`,
            flexGrow: 0,
            flexShrink: 0,
            flexBasis: `${fromWidth}px`,
          },
          {
            width: `${toWidth}px`,
            minWidth: `${toWidth}px`,
            maxWidth: `${toWidth}px`,
            flexGrow: 0,
            flexShrink: 0,
            flexBasis: `${toWidth}px`,
          },
        ],
        {
          duration: 200,
          easing,
        }
      );

      animationRef.current = animation;
      const clearAnimation = () => {
        if (animationRef.current === animation) {
          animationRef.current = null;
        }
      };
      animation.onfinish = () => {
        clearAnimation();
        if (containerRef.current) {
          const settledWidth = containerRef.current.getBoundingClientRect().width;
          if (settledWidth > 0) {
            lastWidthRef.current = settledWidth;
          }
        }
        remeasureSpaceRef.current?.();
      };
      animation.oncancel = () => {
        clearAnimation();
        remeasureSpaceRef.current?.();
      };
    }, [isExpanded, canCollapse]);

    if (delegateToTopNav) {
      return null;
    }

    return (
      <TooltipProvider>
        <div
          ref={containerRef}
          data-slot="search-bar"
          data-state={isExpanded ? "open" : "closed"}
          data-search-expanded={canCollapse && isExpanded ? "true" : undefined}
          onBlur={handleContainerBlur}
          className={cn(
            "group relative flex items-center overflow-clip transition-[background-color,border-color,box-shadow] duration-[200ms] ease-[var(--ease-out)] motion-reduce:transition-none",
            variantStyles[variant],
            currentSize.container,
            isExpanded
              ? cn(
                  "w-full",
                  currentSize.expandedMax,
                  (collapsible || hasAmpleSpace) && "min-w-0 flex-1",
                  hasAmpleSpace && currentSize.autoExpandedMin,
                  containerClassName
                )
              : cn(currentSize.collapsed, "cursor-pointer"),
            disabled && "opacity-50 pointer-events-none"
          )}
        >
          {/* Left Search or Loading Icon Trigger */}
          <Tooltip open={isExpanded ? false : undefined}>
            <TooltipTrigger asChild>
              <button
                ref={triggerRef}
                type="button"
                onClick={handleExpand}
                disabled={disabled}
                tabIndex={isExpanded ? -1 : 0}
                aria-label={searchLabel}
                aria-expanded={canCollapse ? isExpanded : undefined}
                aria-busy={isLoading || undefined}
                className={cn(
                  "flex shrink-0 items-center justify-center text-muted-foreground transition-colors duration-200 group-focus-within:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-[inherit]",
                  currentSize.trigger,
                  !isExpanded && "cursor-pointer hover:text-foreground"
                )}
              >
                {isLoading ? (
                  <Loader2
                    className={cn("animate-spin text-brand-primary", currentSize.icon)}
                    aria-hidden="true"
                  />
                ) : (
                  <Search
                    className={cn(
                      "transition-transform duration-200 motion-reduce:transition-none",
                      !isExpanded && "group-hover:scale-105",
                      currentSize.icon
                    )}
                    aria-hidden="true"
                  />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent>{searchLabel}</TooltipContent>
          </Tooltip>

          {/* Input Field */}
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder ?? t("placeholder")}
            aria-label={searchLabel}
            aria-hidden={!isExpanded || undefined}
            tabIndex={isExpanded ? 0 : -1}
            disabled={disabled}
            className={cn(
              "min-w-0 flex-1 bg-transparent text-foreground font-sans placeholder:text-muted-foreground/60 focus:outline-none transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none pointer-coarse:text-touch-input [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden",
              currentSize.input,
              isExpanded
                ? "opacity-100"
                : "opacity-0 pointer-events-none",
              className
            )}
            {...props}
          />

          {/* Right Actions: Clear Button or Keyboard Shortcut or Custom Section */}
          <div
            className={cn(
              "flex shrink-0 items-center gap-1.5 transition-[opacity,transform,scale] duration-200 motion-reduce:transition-none",
              isExpanded
                ? cn("ml-auto opacity-100 scale-100", currentSize.rightPad)
                : "w-0 overflow-hidden opacity-0 scale-90 pointer-events-none"
            )}
          >
            {query.length > 0 ? (
              <button
                type="button"
                data-search-close=""
                onClick={handleClear}
                tabIndex={isExpanded ? 0 : -1}
                className={cn(
                  "rounded-md text-muted-foreground/70 hover:text-foreground hover:bg-muted/80 transition-[color,background-color,opacity] duration-150 ease-[var(--ease-out)] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  currentSize.clear
                )}
                aria-label={t("clear")}
                title={t("clear")}
              >
                <X className={cn(currentSize.icon)} aria-hidden="true" />
              </button>
            ) : shortcut ? (
              <kbd className="pointer-events-none hidden shrink-0 select-none items-center gap-1 rounded-md border border-border/70 bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground transition-colors group-hover:border-border sm:inline-flex">
                {shortcut}
              </kbd>
            ) : null}

            {rightSection}
          </div>
        </div>
      </TooltipProvider>
    );
  }
);

SearchBar.displayName = "SearchBar";
