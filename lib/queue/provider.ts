export type QueueProvider = "cloud-tasks" | "noop" | "memory";

/**
 * Resolves the effective background queue provider so startup env validation
 * and runtime dispatch, relay, outbox, and worker authorization stay aligned.
 *
 * - Unset or empty values default to `"cloud-tasks"`.
 * - Legacy `"inngest"` coerces to `"cloud-tasks"`.
 * - Explicit `"cloud-tasks"`, `"noop"`, `"memory"`, or unknown values pass through
 *   so callers and schemas can validate or handle them explicitly.
 */
export function resolveQueueProvider(
  raw: string | undefined = process.env.QUEUE_PROVIDER,
): QueueProvider | string {
  if (raw === undefined || raw === "" || raw === "inngest") {
    return "cloud-tasks";
  }
  return raw;
}
