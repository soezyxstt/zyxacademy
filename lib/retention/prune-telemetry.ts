import { and, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import {
  aiAllowanceLeases,
  aiExtractionFailures,
  aiGenerationTraces,
  dailyRecommendations,
  masteryRecomputeQueue,
  studentConceptMasteryHistory,
  vectorSyncQueue,
  zyraLearningEvents,
  zyraOperationalEvents,
} from "@/db/schema";
import { daysAgo, formatIsoDateUtc } from "@/lib/date-utils";
import { UsageBudgetService } from "@/lib/usage-budget-service";

/** Matches the retry ceiling in jobs/vector-sync.ts (failed rows with attempts < 10 are still retried). */
export const VECTOR_SYNC_MAX_ATTEMPTS = 10;
/** Matches the retry ceiling in lib/mastery-recompute.ts (failed rows with retries >= 3 are terminal). */
export const MASTERY_RECOMPUTE_MAX_RETRIES = 3;

export interface TelemetryRetentionSummary {
  aiUsagePruned: boolean;
  zyraOperationalEventsCutoff: string;
  aiGenerationTracesCutoff: string;
  masteryHistoryCutoffDate: string;
  dailyRecommendationsCutoffDate: string;
}

/**
 * Prunes append-only telemetry, diagnostics, and terminal queue rows that
 * otherwise grow without bound in PostgreSQL.
 *
 * Retention windows preserve every active dashboard and product query window:
 * - ai_usage_events: 95d (supports 90d /admin/ops/analytics usage charts)
 * - student_concept_mastery_history: 60d (reads max 28d trend window)
 * - ai_generation_traces / terminal ai_allowance_leases / ai_extraction_failures /
 *   terminal vector_sync_queue / terminal mastery_recompute_queue / daily_recommendations: 30d
 * - zyra_operational_events: 14d (reads today only)
 * - zyra_learning_events: expired rows (expiresAt < now)
 */
export async function pruneTelemetryTables(now = new Date()): Promise<TelemetryRetentionSummary> {
  const cutoff14d = daysAgo(14, now);
  const cutoff30d = daysAgo(30, now);
  const cutoff60dDate = formatIsoDateUtc(daysAgo(60, now));
  const cutoff30dDate = formatIsoDateUtc(cutoff30d);

  await UsageBudgetService.pruneOldEvents(95);

  await Promise.all([
    db.delete(zyraOperationalEvents).where(lt(zyraOperationalEvents.createdAt, cutoff14d)),
    db.delete(aiGenerationTraces).where(lt(aiGenerationTraces.createdAt, cutoff30d)),
    db.delete(aiAllowanceLeases).where(
      and(
        inArray(aiAllowanceLeases.status, ["committed", "refunded"]),
        lt(aiAllowanceLeases.createdAt, cutoff30d),
      ),
    ),
    db.delete(zyraLearningEvents).where(
      and(isNotNull(zyraLearningEvents.expiresAt), lt(zyraLearningEvents.expiresAt, now)),
    ),
    db.delete(studentConceptMasteryHistory).where(
      lt(studentConceptMasteryHistory.snapshotDate, cutoff60dDate),
    ),
    db.delete(aiExtractionFailures).where(lt(aiExtractionFailures.createdAt, cutoff30d)),
    db.delete(vectorSyncQueue).where(
      and(
        or(
          eq(vectorSyncQueue.status, "completed"),
          and(eq(vectorSyncQueue.status, "failed"), gte(vectorSyncQueue.attempts, VECTOR_SYNC_MAX_ATTEMPTS)),
        ),
        lt(vectorSyncQueue.updatedAt, cutoff30d),
      ),
    ),
    db.delete(masteryRecomputeQueue).where(
      and(
        or(
          eq(masteryRecomputeQueue.status, "completed"),
          and(eq(masteryRecomputeQueue.status, "failed"), gte(masteryRecomputeQueue.retries, MASTERY_RECOMPUTE_MAX_RETRIES)),
        ),
        lt(masteryRecomputeQueue.updatedAt, cutoff30d),
      ),
    ),
    db.delete(dailyRecommendations).where(lt(dailyRecommendations.date, cutoff30dDate)),
  ]);

  return {
    aiUsagePruned: true,
    zyraOperationalEventsCutoff: cutoff14d.toISOString(),
    aiGenerationTracesCutoff: cutoff30d.toISOString(),
    masteryHistoryCutoffDate: cutoff60dDate,
    dailyRecommendationsCutoffDate: cutoff30dDate,
  };
}
