import { assertV4OperationTarget } from "./v4-operation-target";

// No implicit environment, no production, no target URL arguments.
const target = assertV4OperationTarget(process.env);
if (target.environment !== "staging") throw new Error("CHAPTER_MIGRATION_STAGING_ONLY");
const [id, checksum, archive, ...extra] = process.argv.slice(2);
if (!id || !checksum || extra.length)
  throw new Error(
    "Usage: bun scripts/authoring/inspect-chapter-migration-source.ts IMPORT_ID EXACT_SHA256 [CANDIDATE.zip]",
  );
const { inspectChapterMigrationSource } = await import("../../lib/authoring/chapter-migration-source");
const { readFile, stat } = await import("node:fs/promises");
if (archive && (await stat(archive)).size > 64 * 1024 * 1024) throw new Error("CHAPTER_MIGRATION_ARCHIVE_TOO_LARGE");
console.log(
  JSON.stringify(
    await inspectChapterMigrationSource(id, checksum, archive ? await readFile(archive) : undefined),
    null,
    2,
  ),
);
