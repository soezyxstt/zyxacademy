import { useEffect, useRef } from "react";

export interface SwipeOptions {
  onSwipeLeft?: (startX: number) => void;
  onSwipeRight?: (startX: number) => void;
  /** Minimum distance required for a swipe to be recognized */
  swipeThreshold?: number;
}

const IGNORED_SWIPE_TARGET_SELECTOR =
  '[data-swipe-lock], button, a, input, textarea, select, [contenteditable="true"]';

export function useSwipe({
  onSwipeLeft,
  onSwipeRight,
  swipeThreshold = 50,
}: SwipeOptions) {
  const onSwipeLeftRef = useRef(onSwipeLeft);
  const onSwipeRightRef = useRef(onSwipeRight);
  const touchStartRef = useRef<{ x: number; y: number; time: number; ignored: boolean }>({
    x: 0,
    y: 0,
    time: 0,
    ignored: true,
  });

  useEffect(() => {
    onSwipeLeftRef.current = onSwipeLeft;
    onSwipeRightRef.current = onSwipeRight;
  }, [onSwipeLeft, onSwipeRight]);

  useEffect(() => {
    const resetStart = () => {
      touchStartRef.current = { x: 0, y: 0, time: 0, ignored: true };
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1 || e.changedTouches.length !== 1) {
        resetStart();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      touchStartRef.current = {
        x: e.changedTouches[0].clientX,
        y: e.changedTouches[0].clientY,
        time: performance.now(),
        ignored: Boolean(target?.closest(IGNORED_SWIPE_TARGET_SELECTOR)),
      };
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (touchStartRef.current.ignored) {
        resetStart();
        return;
      }
      if (e.changedTouches.length !== 1 || e.touches.length > 1) {
        resetStart();
        return;
      }
      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;
      const { x: startX, y: startY, time: startTime } = touchStartRef.current;
      resetStart();

      const dx = touchEndX - startX;
      const dy = touchEndY - startY;
      const elapsedMs = Math.max(1, performance.now() - startTime);
      const velocity = Math.abs(dx) / elapsedMs;
      const passesDistance = Math.abs(dx) > swipeThreshold;
      const passesVelocity = Math.abs(dx) > 24 && velocity > 0.11;

      // Ensure it is mostly a horizontal swipe, not vertical scrolling.
      if (Math.abs(dx) > Math.abs(dy) && (passesDistance || passesVelocity)) {
        if (dx > 0 && onSwipeRightRef.current) {
          onSwipeRightRef.current(startX);
        } else if (dx < 0 && onSwipeLeftRef.current) {
          onSwipeLeftRef.current(startX);
        }
      }
    };

    const handleTouchCancel = () => {
      resetStart();
    };

    document.addEventListener("touchstart", handleTouchStart, { passive: true });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("touchcancel", handleTouchCancel, { passive: true });

    return () => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", handleTouchCancel);
    };
  }, [swipeThreshold]);
}
