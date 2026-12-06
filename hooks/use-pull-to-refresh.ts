"use client";

/**
 * hooks/use-pull-to-refresh.ts
 *
 * Pull-to-refresh for narrow web viewports and Capacitor at any width.
 * Starts only at the top of the scroll surface and on a downward pull.
 * Respects active pull-to-refresh locks (quizzes, uploads, in-flight submissions).
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { hapticError, hapticSelection, hapticSuccess } from "@/lib/native/haptics";
import { isCapacitorApp } from "@/lib/native/runtime";
import { isPullToRefreshLocked } from "@/lib/pull-to-refresh-lock";
import { useIsPullToRefreshLocked } from "@/hooks/use-pull-to-refresh-lock";
import {
  PULL_THRESHOLD_PX,
  MAX_PULL_PX,
  calculatePullDistance,
  canStartPullToRefresh,
  shouldCommitPullGesture,
  shouldCommitPullOnRelease,
  type CanStartPullParams,
  type PullToRefreshStatus,
} from "@/lib/pull-to-refresh-gesture";

export {
  PULL_THRESHOLD_PX,
  MAX_PULL_PX,
  calculatePullDistance,
  canStartPullToRefresh,
  shouldCommitPullGesture,
  shouldCommitPullOnRelease,
  type CanStartPullParams,
  type PullToRefreshStatus,
};

const NARROW_NAV_MEDIA_QUERY = "(min-width: 768px)";
const MAX_VISUAL_PULL_PX = 80;

function usesNarrowNavigation(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return !window.matchMedia(NARROW_NAV_MEDIA_QUERY).matches;
  }
  return window.innerWidth < 768;
}

function isIgnoredPullTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], canvas, [data-ptr-ignore="true"], [data-ptr-ignore]',
    ),
  );
}

function hasScrollableAncestorScrolled(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  let node: Element | null = target;
  while (node && node !== document.documentElement) {
    if (node instanceof HTMLElement && node.scrollTop > 0) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

function getClampedWindowScrollY(): number {
  if (typeof window === "undefined") return 0;
  return Math.max(0, window.scrollY ?? 0, document.documentElement?.scrollTop ?? 0);
}

function hasOpenModalDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"], [aria-modal="true"], [data-mobile-navbar][data-mobile-search-expanded="true"]',
    ),
  );
}

/** Direct targets inside the mobile navbar pull strip. */
export interface NavbarPullRefs {
  stripInnerRef: RefObject<HTMLDivElement | null>;
  ringRef: RefObject<SVGCircleElement | null>;
  arrowRef: RefObject<HTMLSpanElement | null>;
  progressBarRef: RefObject<HTMLDivElement | null>;
  progressFillRef: RefObject<HTMLDivElement | null>;
}

interface NavbarPullNodes {
  strip: HTMLDivElement | null;
  ring: SVGCircleElement | null;
  arrow: HTMLSpanElement | null;
  progressBar: HTMLDivElement | null;
  progressFill: HTMLDivElement | null;
}

function paintNavbarPull(
  nodes: NavbarPullNodes,
  distance: number,
  progress: number,
  opacity: string,
): boolean {
  const { strip, ring, arrow, progressBar, progressFill } = nodes;
  if (!strip) return false;
  const visualDistance = Math.min(distance, MAX_VISUAL_PULL_PX);
  const reveal = Math.min(32, visualDistance * 0.5);
  strip.style.transform = `translate3d(0px, ${reveal - 32}px, 0px)`;
  strip.style.opacity = opacity;
  if (ring) {
    ring.style.strokeDashoffset = String(
      2 * Math.PI * 8 * (1 - Math.min(1, Math.max(0, progress))),
    );
  }
  if (arrow) {
    arrow.style.transform = `rotate(${progress * 180}deg)`;
  }
  if (progressBar) {
    progressBar.style.opacity = opacity;
  }
  if (progressFill) {
    progressFill.style.transform = `scaleX(${Math.min(1, Math.max(0, progress))})`;
  }
  return true;
}

export interface UsePullToRefreshOptions {
  onRefresh: () => Promise<void> | void;
  disabled?: boolean;
  threshold?: number;
  containerRef: RefObject<HTMLElement | null>;
  indicatorRef?: RefObject<HTMLElement | null>;
  hostRef?: RefObject<HTMLElement | null>;
  navbarRefs?: RefObject<NavbarPullRefs | null>;
}

export interface UsePullToRefreshResult {
  status: PullToRefreshStatus;
  locked: boolean;
  retry: () => void;
  dismissError: () => void;
}

export function usePullToRefresh({
  onRefresh,
  disabled = false,
  threshold = PULL_THRESHOLD_PX,
  containerRef,
  indicatorRef,
  hostRef: _hostRef,
  navbarRefs,
}: UsePullToRefreshOptions): UsePullToRefreshResult {
  const locked = useIsPullToRefreshLocked();
  const [status, setStatus] = useState<PullToRefreshStatus>("idle");

  const onRefreshRef = useRef(onRefresh);
  const statusRef = useRef(status);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    disabledRef.current = disabled;
  }, [disabled]);

  const updateStatus = useCallback((next: PullToRefreshStatus) => {
    if (statusRef.current === next) return;
    statusRef.current = next;
    setStatus(next);
    if (next === "ready") {
      void hapticSelection();
    }
  }, []);

  const setPullVars = useCallback(
    (distance: number, progress: number) => {
      const visualDistance = Math.min(distance, MAX_VISUAL_PULL_PX);
      const opacity = String(Math.min(1, distance / 24));
      // The mobile navbar can remain mounted but hidden in the tablet layout.
      // Write directly to the small navbar strip targets instead of setting
      // inheritable CSS variables on the whole header subtree.
      const targets = usesNarrowNavigation() ? navbarRefs?.current : null;
      if (targets) {
        const painted = paintNavbarPull(
          {
            strip: targets.stripInnerRef.current,
            ring: targets.ringRef.current,
            arrow: targets.arrowRef.current,
            progressBar: targets.progressBarRef.current,
            progressFill: targets.progressFillRef.current,
          },
          distance,
          progress,
          opacity,
        );
        if (painted) return;
      }
      const target = indicatorRef?.current;
      if (!target) return;
      target.style.setProperty("--pull-distance", `${visualDistance}px`);
      target.style.setProperty("--pull-progress", String(progress));
      target.style.setProperty("--pull-turn", `${progress * 180}deg`);
      target.style.setProperty("--pull-opacity", opacity);
    },
    [indicatorRef, navbarRefs],
  );

  const gestureRef = useRef<{
    active: boolean;
    committed: boolean;
    startX: number;
    startY: number;
    distance: number;
    startTime: number;
    samples: Array<{ t: number; rawDeltaY: number }>;
    reducedMotion: boolean;
  }>({
    active: false,
    committed: false,
    startX: 0,
    startY: 0,
    distance: 0,
    startTime: 0,
    samples: [],
    reducedMotion: false,
  });

  const executeRefresh = useCallback(async () => {
    if (statusRef.current === "refreshing") return;
    if (disabledRef.current || isPullToRefreshLocked()) {
      updateStatus("idle");
      return;
    }

    updateStatus("refreshing");
    try {
      await onRefreshRef.current();
      void hapticSuccess();
      updateStatus("idle");
    } catch {
      void hapticError();
      updateStatus("error");
    }
  }, [updateStatus]);

  const dismissError = useCallback(() => {
    if (statusRef.current === "error") {
      updateStatus("idle");
    }
  }, [updateStatus]);

  const retry = useCallback(() => {
    void executeRefresh();
  }, [executeRefresh]);

  // Cancel any in-progress pull gesture immediately if disabled or locked.
  useEffect(() => {
    if (disabled || locked) {
      gestureRef.current.active = false;
      gestureRef.current.committed = false;
      gestureRef.current.distance = 0;
      if (statusRef.current === "pulling" || statusRef.current === "ready") {
        updateStatus("idle");
      }
    }
  }, [disabled, locked, updateStatus]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    let frame: number | undefined;
    const paintPull = () => {
      frame = undefined;
      const distance = gestureRef.current.distance;
      const progress = Math.min(1, distance / threshold);
      setPullVars(distance, progress);
    };
    const cancelPull = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      gestureRef.current.active = false;
      gestureRef.current.committed = false;
      gestureRef.current.distance = 0;
      gestureRef.current.samples = [];
      if (statusRef.current === "pulling" || statusRef.current === "ready") updateStatus("idle");
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) { cancelPull(); return; }
      if (!usesNarrowNavigation() && !isCapacitorApp()) return;

      const touch = event.touches[0];
      const windowScrollY = getClampedWindowScrollY();

      const canStart =
        canStartPullToRefresh({
          enabled: !disabledRef.current,
          locked: isPullToRefreshLocked(),
          isRefreshing: statusRef.current === "refreshing",
          scrollTop: Math.max(0, element.scrollTop),
          windowScrollY,
          hasOpenDialog: hasOpenModalDialog(),
          isIgnoredTarget: isIgnoredPullTarget(event.target),
        }) && !hasScrollableAncestorScrolled(event.target);

      if (!canStart) {
        gestureRef.current.active = false;
        return;
      }

      setPullVars(0, 0);
      gestureRef.current = {
        active: true,
        committed: false,
        startX: touch.clientX,
        startY: touch.clientY,
        distance: 0,
        startTime: performance.now(),
        samples: [],
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      const gesture = gestureRef.current;
      if (!gesture.active) return;
      if (event.touches.length !== 1 || disabledRef.current || isPullToRefreshLocked()) {
        cancelPull();
        return;
      }

      const touch = event.touches[0];
      const deltaX = touch.clientX - gesture.startX;
      const deltaY = touch.clientY - gesture.startY;

      if (!gesture.committed) {
        const decision = shouldCommitPullGesture(deltaX, deltaY);
        if (decision === "pending") return;
        if (decision === "cancel") {
          gesture.active = false;
          return;
        }
        // Re-verify scroll position at the moment vertical pull commits.
        const windowScrollY = getClampedWindowScrollY();
        if (Math.max(0, element.scrollTop) !== 0 || windowScrollY !== 0 || hasScrollableAncestorScrolled(event.target)) {
          gesture.active = false;
          return;
        }
        gesture.committed = true;
      }

      if (deltaY <= 0) {
        cancelPull();
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      const distance = calculatePullDistance(deltaY);
      gesture.distance = distance;
      const now = performance.now();
      gesture.samples.push({ t: now, rawDeltaY: deltaY });
      while (gesture.samples.length > 1 && now - gesture.samples[0]!.t > 100) gesture.samples.shift();
      if (frame === undefined) frame = requestAnimationFrame(paintPull);
      updateStatus(distance >= threshold ? "ready" : "pulling");
    };

    const handleTouchEnd = () => {
      const gesture = gestureRef.current;
      if (!gesture.active) return;
      const now = performance.now();
      const recent = gesture.samples.filter((sample) => now - sample.t <= 100);
      const usable = recent.length >= 2 ? recent : gesture.samples;
      let velocityPxPerSecond = 0;
      if (usable.length >= 2) {
        const first = usable[0]!;
        const last = usable[usable.length - 1]!;
        const dt = last.t - first.t;
        if (dt > 0) velocityPxPerSecond = Math.max(0, ((last.rawDeltaY - first.rawDeltaY) / dt) * 1000);
      } else if (usable.length === 1 && gesture.startTime > 0) {
        const only = usable[0]!;
        velocityPxPerSecond = Math.max(0, (only.rawDeltaY / Math.max(1, now - gesture.startTime)) * 1000);
      }
      const shouldRefresh =
        gesture.committed &&
        shouldCommitPullOnRelease({
          distance: gesture.distance,
          threshold,
          velocityPxPerSecond,
          reducedMotion: gesture.reducedMotion,
        });
      if (shouldRefresh) {
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
        paintPull();
        gesture.active = false;
        gesture.committed = false;
        gesture.samples = [];
        void executeRefresh();
      } else {
        cancelPull();
      }
    };

    element.addEventListener("touchstart", handleTouchStart, { passive: true });
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    element.addEventListener("touchend", handleTouchEnd, { passive: true });
    element.addEventListener("touchcancel", cancelPull, { passive: true });

    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      element.removeEventListener("touchstart", handleTouchStart);
      element.removeEventListener("touchmove", handleTouchMove);
      element.removeEventListener("touchend", handleTouchEnd);
      element.removeEventListener("touchcancel", cancelPull);
    };
  }, [containerRef, setPullVars, threshold, executeRefresh, updateStatus]);

  return {
    status,
    locked,
    retry,
    dismissError,
  };
}
