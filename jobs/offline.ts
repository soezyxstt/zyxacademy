import { pruneOfflineChanges } from "@/lib/offline/server-events";
import { pruneTelemetryTables } from "@/lib/retention/prune-telemetry";
import { defineJob } from "./define-job";

export const offlineChangeRetentionCron = defineJob(
  { id: "offline-change-retention", retries: 3, concurrency: { limit: 1 }, triggers: [
    { cron: "30 18 * * *" }, { event: "offline/changes.prune-continue" },
  ] },
  async ({ step, event }) => {
    const result = await step.run("prune-offline-changes", () => pruneOfflineChanges());
    if (result.hasMore) {
      await step.enqueueTask("continue-offline-retention", {
        name: "offline/changes.prune-continue",
        data: { continuation: true },
      });
    }
    if (!event.data.continuation) {
      await step.run("prune-telemetry-tables", () => pruneTelemetryTables());
    }
    return result;
  },
);
