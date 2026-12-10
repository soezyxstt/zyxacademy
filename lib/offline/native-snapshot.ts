import { loadOfflineReadingPosition } from "@/lib/offline/reading-position";
import { buildOfflineReadingSections } from "./reading-sections";
import type { NativeOfflineSnapshot, OfflineReadingRecord } from "./reading-store";

export function buildNativeOfflineSnapshot(record: OfflineReadingRecord): NativeOfflineSnapshot {
  if (record.snapshot) {
    return {
      ...record.snapshot,
      readingPosition: loadOfflineReadingPosition(record.key),
      lastAccessedAt: record.lastAccessedAt,
      pinned: Boolean(record.pinned),
      accessValidUntil: record.accessValidUntil ?? 0,
      lastVerifiedAt: record.lastVerifiedAt ?? 0,
    };
  }
  const sections = buildOfflineReadingSections(record);
  const savedPosition = loadOfflineReadingPosition(record.key);

  return {
    kind: record.kind,
    chapterIds: record.chapterIds ?? [],
    schemaVersion: 2,
    scopeKey: record.scopeKey ?? "",
    environment: record.environment ?? "",
    locale: record.locale ?? "id",
    contentVersion: record.contentVersion ?? "",
    contentCursor: record.contentCursor ?? "0",
    lastVerifiedAt: record.lastVerifiedAt ?? 0,
    accessValidUntil: record.accessValidUntil ?? 0,
    pinned: Boolean(record.pinned),
    assetsComplete: Boolean(record.assetsComplete),
    key: record.key,
    userId: record.userId,
    courseId: record.courseId,
    materialId: record.materialId,
    title: record.title,
    courseTitle: record.courseTitle,
    chapterTitle: record.chapterTitle,
    estimatedMinutes: record.estimatedMinutes,
    sizeBytes: record.sizeBytes,
    savedAt: record.savedAt,
    lastAccessedAt: record.lastAccessedAt,
    readingPosition: savedPosition,
    sections,
  };
}
