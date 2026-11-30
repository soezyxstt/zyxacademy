export type NativeStartupStatus = "online" | "offline" | "unreachable" | "superseded";

type StartupClock = {
  now: () => number;
  setTimeout: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (timer: ReturnType<typeof setTimeout> | undefined) => void;
};

type StartupOptions = {
  isOnline: () => boolean;
  probe: () => Promise<boolean>;
  isCurrent: () => boolean;
};

const OFFLINE_GRACE_MS = 850;
const QUICK_FAILURE_GRACE_MS = 2_200;
const STARTUP_DEADLINE_MS = 4_500;
const clockDefaults: StartupClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (timer) => clearTimeout(timer),
};

/** A WebView's first connectivity signal is provisional. Do not expose the library while probing. */
export async function runNativeStartup(
  { isOnline, probe, isCurrent }: StartupOptions,
  clock: StartupClock = clockDefaults,
): Promise<NativeStartupStatus> {
  const start = clock.now();
  const elapsed = () => clock.now() - start;
  const pause = (ms: number) => new Promise<void>((resolve) => clock.setTimeout(resolve, ms));
  while (isCurrent() && !isOnline() && elapsed() < OFFLINE_GRACE_MS) {
    await pause(Math.min(150, OFFLINE_GRACE_MS - elapsed()));
  }
  if (!isCurrent()) return "superseded";
  if (!isOnline()) return "offline";

  // A quick failed request can precede usable DNS or transport on cold launch.
  // Never wait beyond one startup budget, even if the native bridge stalls.
  for (const backoff of [0, 350, 750, 1_100]) {
    if (backoff) await pause(Math.min(backoff, Math.max(0, QUICK_FAILURE_GRACE_MS - elapsed())));
    if (!isCurrent()) return "superseded";
    if (elapsed() >= STARTUP_DEADLINE_MS) break;
    if (isOnline()) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const reachable = await Promise.race([
        Promise.resolve().then(probe).catch(() => false),
        new Promise<boolean>((resolve) => { timer = clock.setTimeout(() => resolve(false), STARTUP_DEADLINE_MS - elapsed()); }),
      ]).finally(() => clock.clearTimeout(timer));
      if (!isCurrent()) return "superseded";
      if (reachable && isOnline()) return "online";
    }
    if (elapsed() >= QUICK_FAILURE_GRACE_MS) break;
  }
  return !isCurrent() ? "superseded" : isOnline() ? "unreachable" : "offline";
}
