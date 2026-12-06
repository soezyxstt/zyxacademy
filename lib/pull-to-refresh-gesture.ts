/**
 * lib/pull-to-refresh-gesture.ts
 *
 * Pure gesture eligibility and resistance math for smartphone pull-to-refresh.
 */

export const PULL_THRESHOLD_PX = 64;
export const MAX_PULL_PX = 112;
export const PULL_VELOCITY_COMMIT_PX_PER_SECOND = 400;
export const PULL_VELOCITY_MIN_DISTANCE_PX = 28;
const GESTURE_SLOP_PX = 8;

export type PullToRefreshStatus = "idle" | "pulling" | "ready" | "refreshing" | "error";

export interface CanStartPullParams {
  enabled: boolean;
  locked: boolean;
  isRefreshing: boolean;
  scrollTop: number;
  windowScrollY: number;
  hasOpenDialog: boolean;
  isIgnoredTarget: boolean;
}

export function canStartPullToRefresh(params: CanStartPullParams): boolean {
  if (!params.enabled || params.locked || params.isRefreshing) return false;
  if (params.hasOpenDialog || params.isIgnoredTarget) return false;
  return params.scrollTop === 0 && params.windowScrollY === 0;
}

export function calculatePullDistance(rawDeltaY: number, maxPull = MAX_PULL_PX): number {
  if (!Number.isFinite(rawDeltaY) || rawDeltaY <= 0) return 0;
  return Math.min(maxPull, Math.round(maxPull * (1 - Math.exp(-rawDeltaY / (maxPull * 1.4)))));
}

export interface ShouldCommitPullOnReleaseParams {
  distance: number;
  threshold?: number;
  velocityPxPerSecond?: number;
  reducedMotion?: boolean;
}

/**
 * Release decision for pull-to-refresh. Commits at the distance threshold, or
 * on a downward flick of at least 400px/s after travelling at least 28px.
 * Reduced motion keeps the distance threshold only.
 */
export function shouldCommitPullOnRelease(params: ShouldCommitPullOnReleaseParams): boolean {
  const threshold = params.threshold ?? PULL_THRESHOLD_PX;
  if (!Number.isFinite(params.distance)) return false;
  if (params.distance >= threshold) return true;
  if (params.reducedMotion) return false;
  const velocity = params.velocityPxPerSecond ?? 0;
  if (!Number.isFinite(velocity)) return false;
  return (
    velocity >= PULL_VELOCITY_COMMIT_PX_PER_SECOND &&
    params.distance >= PULL_VELOCITY_MIN_DISTANCE_PX
  );
}

export function shouldCommitPullGesture(
  deltaX: number,
  deltaY: number,
): "pull" | "cancel" | "pending" {
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);
  if (absX < GESTURE_SLOP_PX && absY < GESTURE_SLOP_PX) {
    return "pending";
  }
  if (deltaY <= 0 || absX >= absY) {
    return "cancel";
  }
  return "pull";
}
