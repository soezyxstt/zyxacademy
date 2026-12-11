import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { relative, resolve } from "node:path";

const root = resolve("tests/contracts");
const files = process.argv.length > 2
  ? process.argv.slice(2)
  : [...new Bun.Glob("tests/contracts/**/*.test.{ts,tsx}").scanSync()].sort();
assert.ok(files.length, "No contract tests selected");
for (const file of files) {
  const path = relative(root, resolve(file));
  assert.ok(path && !path.startsWith("..") && !path.includes(":"), "Tests must stay inside tests/contracts");
}
const directory = `artifacts/test-contracts/${Date.now()}`;
mkdirSync(directory, { recursive: true });
const environment: Record<string, string> = {
  NODE_ENV: "test", ZYX_POSTGRES_BUILD_PLACEHOLDER: "1", SKIP_ENV_VALIDATION: "1",
  DATABASE_URL: "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder",
  BETTER_AUTH_SECRET: "isolated-contract-test-secret-with-no-external-access",
  BETTER_AUTH_URL: "http://localhost:3000", NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  GOOGLE_CLIENT_ID: "disabled-contract-tests", GOOGLE_CLIENT_SECRET: "disabled-contract-tests",
  RESEND_API_KEY: "disabled-contract-tests",
  FORCE_COLOR: "0", NO_COLOR: "1",
};
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP", "COMSPEC", "USERPROFILE", "HOME", "LOCALAPPDATA", "APPDATA"]) {
  if (process.env[key]) environment[key] = process.env[key]!;
}
const results: Array<{file:string;exitCode:number;passed:number;failed:number;skipped:number;log:string}> = [];
const databaseIntegrationFiles = new Set([
  "admin-course-canonical-sync.test.ts", "ai-model-settings-db.test.ts", "assessment-canonical-sync.test.ts",
  "authoring-mcp-source-persistence.test.ts", "admin-ops-ai-lifecycle-integration.test.ts",
  "admin-ops-ai-runtime.test.ts", "prompt-executor.test.ts", "zyra-pedagogy-shadow.test.ts",
]);
if (files.some((file) => {
  const name = file.replaceAll("\\", "/").split("/").at(-1)!;
  if (databaseIntegrationFiles.has(name)) return true;
  try {
    const text = readFileSync(file, "utf8");
    return text.includes("helpers/postgres") || text.includes("createPostgresTestDb");
  } catch {
    return false;
  }
})) {
  try {
    const { preparePostgresTestDb } = await import("../tests/helpers/postgres.ts");
    await preparePostgresTestDb();
  } catch {
    // Individual tests handle fallback initialization if prewarming fails.
  }
}
// Only mutations force isolation; read-only process.env or globalThis references are batchable.
const envOrGlobalMutation = /(?:process\.env(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*=(?!=)|delete\s+process\.env|Object\.assign\s*\(\s*process\.env|Reflect\.deleteProperty\s*\(\s*process\.env|globalThis(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*=(?!=)|delete\s+globalThis|Object\.defineProperty\s*\(\s*globalThis)/;
const isolatedMarkers = [
  "mock.module", "bun:sqlite", "chromium", "playwright",
  "puppeteer", "coding-python-runtime", "sharp", "postgres-preload",
];
const batchSize = 25;
const postgresBatchSize = 8;
const isolatedFiles: string[] = [];
const postgresBatchableFiles: string[] = [];
const statelessBatchableFiles: string[] = [];
for (const file of files) {
  const name = file.replaceAll("\\", "/").split("/").at(-1)!;
  if (databaseIntegrationFiles.has(name)) {
    isolatedFiles.push(file);
    continue;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    isolatedFiles.push(file);
    continue;
  }
  const usesPostgresHelper = text.includes("helpers/postgres") || text.includes("createPostgresTestDb");
  const hasRawPGlite = text.includes("PGlite") && (!text.includes("createPostgresTestDb") || text.includes("PGlite.create"));
  const isolate = isolatedMarkers.some((marker) => text.includes(marker)) || hasRawPGlite || envOrGlobalMutation.test(text);
  if (isolate) {
    isolatedFiles.push(file);
  } else if (usesPostgresHelper && !text.includes("mock.module") && !text.includes("postgres-preload") && !envOrGlobalMutation.test(text)) {
    // Pure helper files create and close their own isolated in-memory PGlite instance per test.
    postgresBatchableFiles.push(file);
  } else {
    statelessBatchableFiles.push(file);
  }
}
const workItems: Array<{ label: string; batch: string[]; preload: string[] }> = [];
// Preserve heaviest-first argv order within each bucket; isolated work starts first.
for (const file of isolatedFiles) {
  const preload = ["--preload", "./tests/helpers/server-only-preload.ts"];
  if (databaseIntegrationFiles.has(file.replaceAll("\\", "/").split("/").at(-1)!)) preload.push("--preload", "./tests/helpers/postgres-preload.ts");
  workItems.push({ label: file, batch: [file], preload });
}
for (let start = 0; start < postgresBatchableFiles.length; start += postgresBatchSize) {
  const batch = postgresBatchableFiles.slice(start, start + postgresBatchSize);
  workItems.push({
    label: batch.length === 1 ? batch[0] : `batch[${start + 1}-${start + batch.length}] (${batch[0]})`,
    batch,
    preload: ["--preload", "./tests/helpers/server-only-preload.ts"],
  });
}
for (let start = 0; start < statelessBatchableFiles.length; start += batchSize) {
  const batch = statelessBatchableFiles.slice(start, start + batchSize);
  workItems.push({
    label: batch.length === 1 ? batch[0] : `batch[${start + 1}-${start + batch.length}] (${batch[0]})`,
    batch,
    preload: ["--preload", "./tests/helpers/server-only-preload.ts"],
  });
}
const requestedConcurrency = Number(process.env.TEST_CONTRACTS_CONCURRENCY ?? 0);
const defaultConcurrency = Math.min(8, Math.max(2, availableParallelism()));
const concurrency = Math.max(1, Math.min(workItems.length, Number.isFinite(requestedConcurrency) && requestedConcurrency > 0 ? requestedConcurrency : defaultConcurrency));
let cursor = 0;
let completedFiles = 0;
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (cursor < workItems.length) {
    const index = cursor++, item = workItems[index];
    const child = Bun.spawn([process.execPath, "test", ...item.preload, "--timeout", "60000", ...item.batch], { env: environment, stdout: "pipe", stderr: "pipe" });
    const timeout = setTimeout(() => child.kill(), 300000);
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    clearTimeout(timeout);
    const output = `${stdout}${stderr}`;
    if (exitCode !== 0) console.error(`Contract failure: ${item.label} (exit ${exitCode})\n${output}`);
    const log = `${directory}/${index}.log`;
    writeFileSync(log, output);
    const count = (label: string) => Number(output.match(new RegExp(`(?:^|\\n)\\s*(\\d+) ${label}\\b`))?.[1] || 0);
    results.push({ file: item.label, exitCode, passed: count("pass"), failed: count("fail"), skipped: count("skip"), log });
    completedFiles += item.batch.length;
    if (completedFiles % 25 === 0 || completedFiles === files.length) console.log(JSON.stringify({ completed: completedFiles, total: files.length }));
  }
}));
results.sort((a,b)=>a.file.localeCompare(b.file));
writeFileSync(`${directory}/results.json`, JSON.stringify(results,null,2));
const summary = { files: files.length, batches: results.length, passed: results.reduce((n,r)=>n+r.passed,0), failed: results.reduce((n,r)=>n+r.failed,0), skipped: results.reduce((n,r)=>n+r.skipped,0), failingFiles: results.filter(r=>r.exitCode!==0).map(r=>r.file), evidence: `${directory}/results.json` };
console.log(JSON.stringify(summary));
process.exitCode = summary.failingFiles.length ? 1 : 0;
