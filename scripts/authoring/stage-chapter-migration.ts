import { readFile, stat } from "node:fs/promises";
import { assertV4OperationTarget } from "./v4-operation-target";

if (assertV4OperationTarget(process.env).environment !== "staging") throw new Error("CHAPTER_MIGRATION_STAGING_ONLY");
const [actorId, sourceImportId, sourceChecksum, expectedComparisonHash, path, oldId, oldChecksum, ...extra] =
  process.argv.slice(2);
if (
  !actorId ||
  !sourceImportId ||
  !sourceChecksum ||
  !expectedComparisonHash ||
  !path ||
  Boolean(oldId) !== Boolean(oldChecksum) ||
  extra.length
)
  throw new Error(
    "Usage: ACTOR_ID SOURCE_ID SOURCE_SHA256 COMPARISON_SHA256 CANDIDATE.zip [EXACT_DRAFT_ID EXACT_DRAFT_SHA256]",
  );
if ((await stat(path)).size > 64 * 1024 * 1024) throw new Error("CHAPTER_MIGRATION_ARCHIVE_TOO_LARGE");
const { stageChapterReadingMigration } = await import("../../lib/authoring/chapter-migration-writer");
console.log(
  JSON.stringify(
    await stageChapterReadingMigration({
      actorId,
      sourceImportId,
      sourceChecksum,
      expectedComparisonHash,
      candidateBytes: await readFile(path),
      supersede: oldId && oldChecksum ? { importId: oldId, checksum: oldChecksum } : undefined,
    }),
  ),
);
