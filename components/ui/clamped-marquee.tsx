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
          overflow distance the hover marquee needs. */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className="invisible pointer-events-none absolute left-0 top-0 whitespace-nowrap"
      >
        {text}
      </span>
      {isMarqueeing ? (
        <span
          style={{
            transform: `translateX(-${overflow + 8}px)`,
            transition: `transform ${duration}s cubic-bezier(0.25, 1, 0.5, 1)`,
          }}
          className={cn("inline-block whitespace-nowrap will-change-transform", textClassName)}
        >
          {text}
        </span>
      ) : (
        <MiddleTruncate text={text} title={false} className={cn("max-w-full", textClassName)} />
      )}
    </Component>
  );
}
