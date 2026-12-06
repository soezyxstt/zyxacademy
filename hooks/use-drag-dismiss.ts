"use client";

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export type DragDismissSide = "bottom" | "left" | "right" | "top";

export interface DragSample {
  t: number;
  offset: number;
}

/** Signed distance in the dismiss direction. Positive means moving toward dismissal. */
export function getDismissOffset(side: DragDismissSide, dx: number, dy: number): number {
  switch (side) {
    case "bottom":
      return dy;
    case "top":
      return -dy;
    case "left":
      return -dx;
    case "right":
      return dx;
  }
}

/** Rubber-band damping applied past the open boundary (the non-dismiss direction). */
export function rubberBandOffset(offset: number): number {
  return offset < 0 ? offset * 0.2 : offset;
}

/**
 * Release decision shared by sheets and the mobile sidebar.
 * Dismisses on distance past 40% of the panel, on a fast flick over 500px/s
 * once the drag passes 24px, or on average velocity over 0.11px/ms once the
 * drag passes 24px. Velocity is signed along the dismiss axis, so a flick
 * back toward the open state never dismisses. Reduced motion disables every
 * velocity trigger.
 */
export function shouldDismissDrag(params: {
  offset: number;
  panelSize: number;
  velocityPxPerSecond?: number;
  elapsedMs?: number;
  reducedMotion?: boolean;
}): boolean {
  const { offset, panelSize } = params;
  if (!Number.isFinite(offset)) return false;
  if (panelSize > 0 && offset > panelSize * 0.4) return true;
  if (params.reducedMotion) return false;
  const velocity = params.velocityPxPerSecond ?? 0;
  const trailingVelocity = Number.isFinite(velocity) ? velocity : 0;
  if (offset > 24 && trailingVelocity > 500) return true;
  const elapsed = params.elapsedMs ?? 0;
  if (elapsed > 0 && offset > 24 && trailingVelocity > 0 && offset / elapsed > 0.11) return true;
  return false;
}

/**
 * Signed velocity in px/s from samples inside the trailing 100ms window.
 * Positive means moving toward dismissal, negative means moving back toward
 * the open state. Samples older than 100ms relative to `now` are dropped so
 * holding still after a fast drag does not retain stale velocity.
 */
export function computeDragVelocity(samples: DragSample[], now = performance.now()): number {
  const recent = samples.filter((sample) => now - sample.t <= 100);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const dt = last.t - first.t;
  if (dt <= 0) return 0;
  return ((last.offset - first.offset) / dt) * 1000;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, [contenteditable="true"], canvas, [data-vaul-no-drag], [data-swipe-lock]';

export interface UseDragDismissOptions {
  side: DragDismissSide;
  panelRef: RefObject<HTMLElement | null>;
  overlayRef?: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  disabled?: boolean;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  activated: boolean;
  fromHandle: boolean;
  panelSize: number;
  startTime: number;
  samples: DragSample[];
  reducedMotion: boolean;
  initialOffset: number;
}

interface SettleState {
  panel: HTMLElement;
  token: object;
  timer: ReturnType<typeof setTimeout>;
  handler: (event: TransitionEvent) => void;
}

function getDragTransform(side: DragDismissSide, displayOffset: number): string {
  switch (side) {
    case "bottom":
      return `translate3d(0px, ${displayOffset}px, 0px)`;
    case "top":
      return `translate3d(0px, ${-displayOffset}px, 0px)`;
    case "left":
      return `translate3d(${-displayOffset}px, 0px, 0px)`;
    case "right":
      return `translate3d(${displayOffset}px, 0px, 0px)`;
  }
}

function getComputedDismissOffset(panel: HTMLElement, side: DragDismissSide): number {
  try {
    const matrix = new DOMMatrix(getComputedStyle(panel).transform);
    switch (side) {
      case "bottom":
        return matrix.m42;
      case "top":
        return -matrix.m42;
      case "left":
        return -matrix.m41;
      case "right":
        return matrix.m41;
    }
  } catch {
    return 0;
  }
}

function getExitTransform(side: DragDismissSide): string {
  switch (side) {
    case "bottom":
      return "translate3d(0px, 100%, 0px)";
    case "top":
      return "translate3d(0px, -100%, 0px)";
    case "left":
      return "translate3d(-100%, 0px, 0px)";
    case "right":
      return "translate3d(100%, 0px, 0px)";
  }
}

function findOverlay(panel: HTMLElement, overlayRef?: RefObject<HTMLElement | null>): HTMLElement | null {
  if (overlayRef?.current) return overlayRef.current;
  const portal = panel.closest('[data-slot="sheet-portal"], [data-radix-portal]');
  return portal?.querySelector<HTMLElement>('[data-slot="sheet-overlay"]') ?? null;
}

function scrollContainerAtTop(panel: HTMLElement, target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return panel.scrollTop === 0;
  let node: Element | null = target;
  while (node && node !== panel) {
    if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight && node.scrollTop > 0) return false;
    node = node.parentElement;
  }
  return panel.scrollTop === 0;
}

/**
 * 1:1 pointer drag-to-dismiss for edge-attached panels.
 *
 * Track phase writes `transform` directly on the panel (no React state per
 * move, no parent CSS variables) and derives overlay opacity from drag
 * progress. Release phase snaps back or dismisses by distance and velocity.
 */
export function useDragDismiss({ side, panelRef, overlayRef, onDismiss, disabled = false }: UseDragDismissOptions) {
  const dragRef = useRef<DragState | null>(null);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const settleRef = useRef<SettleState | null>(null);
  const vetoRestoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelVetoRestore = useCallback(() => {
    if (vetoRestoreTimerRef.current !== null) {
      clearTimeout(vetoRestoreTimerRef.current);
      vetoRestoreTimerRef.current = null;
    }
  }, []);

  const cancelSettle = useCallback(() => {
    const settle = settleRef.current;
    if (!settle) return;
    settleRef.current = null;
    clearTimeout(settle.timer);
    settle.panel.removeEventListener("transitionend", settle.handler);
  }, []);

  const clearDragStyles = useCallback(
    (panel: HTMLElement, overlay: HTMLElement | null) => {
      // dragReleased intentionally stays: scoped animate-none on the open
      // state keeps the finished enter animation from restarting, while the
      // closed-state exit animation still runs for button and Escape closes.
      delete panel.dataset.swiping;
      delete panel.dataset.dragDismissed;
      panel.style.transition = "";
      panel.style.transform = "";
      panel.style.animation = "";
      if (overlay) {
        delete overlay.dataset.swiping;
        delete overlay.dataset.dragDismissed;
        overlay.style.transition = "";
        overlay.style.opacity = "";
        overlay.style.animation = "";
      }
    },
    [],
  );

  const paintDrag = useCallback(
    (panel: HTMLElement, state: DragState, rawOffset: number) => {
      const displayOffset = rubberBandOffset(rawOffset);
      panel.style.transition = "";
      panel.style.transform = getDragTransform(side, displayOffset);
      const overlay = findOverlay(panel, overlayRef);
      if (overlay) {
        overlay.style.transition = "";
        const progress = Math.min(1, Math.max(0, rawOffset / state.panelSize));
        overlay.style.opacity = String(1 - progress);
      }
    },
    [overlayRef, side],
  );

  const scheduleSettle = useCallback(
    (panel: HTMLElement, propertyName: string, durationMs: number, complete: () => void) => {
      cancelSettle();
      const token = {};
      let finished = false;
      const finishOnce = () => {
        if (finished) return;
        finished = true;
        const current = settleRef.current;
        if (current?.token === token) {
          settleRef.current = null;
          clearTimeout(current.timer);
          panel.removeEventListener("transitionend", current.handler);
        }
        complete();
      };
      const handler = (event: TransitionEvent) => {
        if (event.propertyName === propertyName) finishOnce();
      };
      const timer = setTimeout(finishOnce, durationMs + 80);
      settleRef.current = { panel, token, timer, handler };
      panel.addEventListener("transitionend", handler);
    },
    [cancelSettle],
  );

  // A controlled consumer can veto the dismiss in onOpenChange. Radix then
  // stays open while the panel sits off-screen under drag-dismissed styles,
  // so restore it visibly instead of leaving an invisible open sheet.
  const scheduleVetoRestore = useCallback(
    (panel: HTMLElement) => {
      cancelVetoRestore();
      vetoRestoreTimerRef.current = setTimeout(() => {
        vetoRestoreTimerRef.current = null;
        if (!panel.isConnected || panel.getAttribute("data-state") !== "open") return;
        const overlay = findOverlay(panel, overlayRef);
        delete panel.dataset.dragDismissed;
        delete panel.dataset.dragReleased;
        if (overlay) {
          delete overlay.dataset.dragDismissed;
          delete overlay.dataset.dragReleased;
        }
        panel.style.transition = "transform 240ms var(--ease-drawer)";
        if (overlay) overlay.style.transition = "opacity 240ms var(--ease-drawer)";
        void panel.offsetWidth;
        panel.style.transform = "translate3d(0px, 0px, 0px)";
        if (overlay) overlay.style.opacity = "1";
        scheduleSettle(panel, "transform", 240, () => {
          clearDragStyles(panel, overlay);
          // Match the snap-back terminal state so the open enter animation
          // does not replay over the restored panel.
          panel.dataset.dragReleased = "true";
          if (overlay) overlay.dataset.dragReleased = "true";
        });
      }, 50);
    },
    [cancelVetoRestore, clearDragStyles, overlayRef, scheduleSettle],
  );

  const activateDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, state: DragState) => {
      const panel = panelRef.current;
      if (!panel) return false;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best effort. Move tracking continues on the panel.
      }
      if (settleRef.current) {
        state.initialOffset = getComputedDismissOffset(panel, side);
        state.startX = event.clientX;
        state.startY = event.clientY;
        state.samples = [{ t: state.startTime, offset: state.initialOffset }];
      }
      cancelSettle();
      cancelVetoRestore();
      state.activated = true;
      if (state.samples.length === 0) {
        state.samples = [{ t: state.startTime, offset: state.initialOffset }];
      }
      const rawOffset =
        state.initialOffset + getDismissOffset(side, event.clientX - state.startX, event.clientY - state.startY);
      state.samples.push({ t: performance.now(), offset: rawOffset });
      panel.dataset.swiping = "true";
      const overlay = findOverlay(panel, overlayRef);
      if (overlay) overlay.dataset.swiping = "true";
      paintDrag(panel, state, rawOffset);
      return true;
    },
    [panelRef, overlayRef, side, cancelSettle, cancelVetoRestore, paintDrag],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (disabled || dragRef.current) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const panel = panelRef.current;
      const target = event.target instanceof Element ? event.target : null;
      const handle = target?.closest("[data-drag-dismiss-handle]");
      if (!handle && target?.closest(INTERACTIVE_SELECTOR)) return;
      if (!handle && event.pointerType === "mouse") return;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      const panelSize = side === "bottom" || side === "top" ? rect.height : rect.width;
      const state: DragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        activated: false,
        fromHandle: Boolean(handle),
        panelSize: panelSize > 0 ? panelSize : window.innerWidth || window.innerHeight,
        startTime: performance.now(),
        samples: [],
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        initialOffset: settleRef.current ? getComputedDismissOffset(panel, side) : 0,
      };
      dragRef.current = state;
      if (handle) activateDrag(event, state);
    },
    [disabled, panelRef, side, activateDrag],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const state = dragRef.current;
      const panel = panelRef.current;
      if (!state || !panel || event.pointerId !== state.pointerId) return;
      const dx = event.clientX - state.startX;
      const dy = event.clientY - state.startY;

      if (!state.activated) {
        const deltaOffset = getDismissOffset(side, dx, dy);
        const orthogonal = side === "bottom" || side === "top" ? Math.abs(dx) : Math.abs(dy);
        if (Math.abs(deltaOffset) < 8 && orthogonal < 8) return;
        if (deltaOffset < 0 || orthogonal >= Math.abs(deltaOffset)) {
          dragRef.current = null;
          return;
        }
        if ((side === "bottom" || side === "top") && !scrollContainerAtTop(panel, event.target)) {
          dragRef.current = null;
          return;
        }
        if (!activateDrag(event, state)) {
          dragRef.current = null;
          return;
        }
        return;
      }

      if (event.cancelable) event.preventDefault();
      const rawOffset = state.initialOffset + getDismissOffset(side, dx, dy);
      paintDrag(panel, state, rawOffset);

      const now = performance.now();
      state.samples.push({ t: now, offset: rawOffset });
      while (state.samples.length > 1 && now - state.samples[0]!.t > 100) state.samples.shift();
    },
    [panelRef, side, activateDrag, paintDrag],
  );

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const state = dragRef.current;
      if (!state || event.pointerId !== state.pointerId) return;
      const wasActivated = state.activated;
      const rawOffset =
        state.initialOffset + getDismissOffset(side, event.clientX - state.startX, event.clientY - state.startY);
      const now = performance.now();
      state.samples.push({ t: now, offset: rawOffset });
      const elapsedMs = now - state.startTime;
      const velocityPxPerSecond = state.reducedMotion ? 0 : computeDragVelocity(state.samples, now);
      const shouldDismiss =
        wasActivated &&
        !cancelled &&
        shouldDismissDrag({
          offset: rawOffset,
          panelSize: state.panelSize,
          velocityPxPerSecond,
          elapsedMs,
          reducedMotion: state.reducedMotion,
        });
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may already be released by the browser.
      }
      dragRef.current = null;
      if (!wasActivated) return;

      const panel = panelRef.current;
      if (!panel) {
        if (shouldDismiss) onDismissRef.current();
        return;
      }
      const overlay = findOverlay(panel, overlayRef);
      delete panel.dataset.swiping;
      panel.dataset.dragReleased = "true";
      if (overlay) {
        delete overlay.dataset.swiping;
        overlay.dataset.dragReleased = "true";
      }

      if (shouldDismiss) {
        const speed = Number.isFinite(velocityPxPerSecond) && velocityPxPerSecond > 0 ? velocityPxPerSecond : 0;
        const remaining = Math.max(0, state.panelSize - Math.min(Math.max(0, rawOffset), state.panelSize));
        const durationMs = state.reducedMotion
          ? 150
          : Math.round(Math.min(240, Math.max(120, (remaining / Math.max(speed, 800)) * 1000)));
        panel.style.transition = `transform ${durationMs}ms var(--ease-drawer)`;
        if (overlay) overlay.style.transition = `opacity ${durationMs}ms var(--ease-drawer)`;
        void panel.offsetWidth;
        panel.style.transform = getExitTransform(side);
        if (overlay) overlay.style.opacity = "0";
        scheduleSettle(panel, "transform", durationMs, () => {
          panel.dataset.dragDismissed = "true";
          panel.style.animation = "none";
          if (overlay) {
            overlay.dataset.dragDismissed = "true";
            overlay.style.animation = "none";
          }
          onDismissRef.current();
          panel.style.transition = "";
          if (overlay) overlay.style.transition = "";
          scheduleVetoRestore(panel);
        });
        return;
      }

      const durationMs = state.reducedMotion ? 150 : 240;
      const curve = state.reducedMotion ? "ease-out" : "var(--ease-drawer)";
      panel.style.transition = `transform ${durationMs}ms ${curve}`;
      if (overlay) overlay.style.transition = `opacity ${durationMs}ms ${curve}`;
      void panel.offsetWidth;
      panel.style.transform = "translate3d(0px, 0px, 0px)";
      if (overlay) overlay.style.opacity = "";
      scheduleSettle(panel, "transform", durationMs, () => {
        clearDragStyles(panel, overlay);
      });
    },
    [side, panelRef, overlayRef, scheduleSettle, clearDragStyles, scheduleVetoRestore],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => finishDrag(event, false),
    [finishDrag],
  );
  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => finishDrag(event, true),
    [finishDrag],
  );

  useEffect(
    () => () => {
      cancelSettle();
      cancelVetoRestore();
      const panel = panelRef.current;
      if (panel) {
        clearDragStyles(panel, findOverlay(panel, overlayRef));
      }
      dragRef.current = null;
    },
    [panelRef, overlayRef, cancelSettle, cancelVetoRestore, clearDragStyles],
  );

  return {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
  };
}
