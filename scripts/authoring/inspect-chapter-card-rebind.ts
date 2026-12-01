import { readFile, stat } from "node:fs/promises";
import { assertV4OperationTarget } from "./v4-operation-target";

if (assertV4OperationTarget(process.env).environment !== "staging") throw new Error("CHAPTER_MIGRATION_STAGING_ONLY");
const [id, sha, path, ...extra] = process.argv.slice(2);
if (!id || !/^[a-f0-9]{64}$/.test(sha ?? "") || !path || extra.length) throw new Error("Usage: IMPORT_ID EXACT_SOURCE_SHA256 CANDIDATE.zip");
if ((await stat(path)).size > 64 * 1024 * 1024) throw new Error("CHAPTER_MIGRATION_ARCHIVE_TOO_LARGE");
const { inspectChapterCardRebindSource } = await import("../../lib/authoring/chapter-migration-source");
console.log(JSON.stringify(await inspectChapterCardRebindSource(id, sha, await readFile(path)), null, 2));
