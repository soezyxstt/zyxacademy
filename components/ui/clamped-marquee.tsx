"use client";

import { useState, useRef, useEffect, useCallback, type ComponentPropsWithoutRef } from "react";
import { useAppReducedMotion } from "@/components/appearance-preferences";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { cn } from "@/lib/utils";

export interface ClampedMarqueeProps extends ComponentPropsWithoutRef<"div"> {
  text: string;
  textClassName?: string;
  as?: "div" | "span";
  isParentHovered?: boolean;
}

export function ClampedMarquee({
  text,
  className,
  textClassName,
  as: Component = "div",
  isParentHovered = false,
  ...props
}: ClampedMarqueeProps) {
  const containerRef = useRef<HTMLElement | null>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  const [isLocalHovered, setIsLocalHovered] = useState(false);
  const [canHoverMarquee, setCanHoverMarquee] = useState(false);
  const reducedMotion = useAppReducedMotion();

  useEffect(() => {
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanHoverMarquee(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const measure = useCallback(() => {
    if (containerRef.current && measureRef.current) {
      const containerWidth = containerRef.current.clientWidth;
      const textWidth = measureRef.current.scrollWidth;
      const diff = textWidth - containerWidth;
      setOverflow(diff > 2 ? diff : 0);
    }
  }, []);

  useEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure, text]);

  const handleMouseEnter = () => {
    if (!canHoverMarquee || reducedMotion) return;
    measure();
    setIsLocalHovered(true);
  };

  const handleMouseLeave = () => {
    setIsLocalHovered(false);
  };

  const isHovered = isParentHovered || isLocalHovered;
  const isMarqueeing = canHoverMarquee && !reducedMotion && isHovered && overflow > 0;
  const duration = Math.max(1.8, Math.min(8, overflow / 35));

  return (
    <Component
      ref={containerRef as any}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={cn(
        "relative min-w-0 max-w-full overflow-hidden text-left select-none",
        Component === "span" && "inline-flex align-middle",
        className
      )}
      title={text}
      {...(props as any)}
    >
      {/* Hidden full width measurer. The resting middle ellipsis layout
          shrinks to the container, so its scrollWidth cannot report the
          overflow distance the hover marquee needs. It carries
          textClassName so custom size, weight, and tracking measure
          accurately. */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className={cn(
          "invisible pointer-events-none absolute left-0 top-0 whitespace-nowrap",
          textClassName
        )}
      >
        {text}
      </span>
      {/* Marquee span stays mounted at translateX(0) while resting, hidden
          by opacity over the resting MiddleTruncate. On hover it fades in
          and transitions from translateX(0) to the overflow distance, so
          it animates instead of snapping on mount. On mouse leave it
          transitions back to translateX(0) over 0.3s while fading out,
          and MiddleTruncate fades back in. */}
      <span
        aria-hidden="true"
        style={{
          transform: isMarqueeing
            ? `translateX(-${overflow + 8}px)`
            : "translateX(0)",
          transition: isMarqueeing
            ? `transform ${duration}s cubic-bezier(0.25, 1, 0.5, 1), opacity 0.3s ease`
            : "transform 0.3s cubic-bezier(0.25, 1, 0.5, 1), opacity 0.3s ease",
        }}
        className={cn(
          "pointer-events-none absolute left-0 top-0 inline-block whitespace-nowrap opacity-0 will-change-transform",
          isMarqueeing && "opacity-100",
          textClassName
        )}
      >
        {text}
      </span>
      <MiddleTruncate
        text={text}
        title={false}
        className={cn(
          "max-w-full transition-opacity duration-300",
          textClassName,
          isMarqueeing ? "opacity-0" : "opacity-100"
        )}
      />
    </Component>
  );
}
