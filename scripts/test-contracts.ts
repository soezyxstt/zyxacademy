import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

const root = resolve("tests/contracts");
const argv = process.argv.slice(2);
const otherSeparatorIndex = argv.indexOf("--other");
let contractFiles: string[];
let otherFiles: string[] = [];
if (otherSeparatorIndex >= 0) {
  contractFiles = argv.slice(0, otherSeparatorIndex);
  otherFiles = argv.slice(otherSeparatorIndex + 1);
} else if (argv.length > 0) {
  contractFiles = argv;
} else {
  contractFiles = [...new Bun.Glob("tests/contracts/**/*.test.{ts,tsx}").scanSync()].sort();
}
const files = [...contractFiles, ...otherFiles];
assert.ok(files.length, "No contract tests selected");
for (const file of contractFiles) {
  const path = relative(root, resolve(file));
  assert.ok(path && !path.startsWith("..") && !path.includes(":"), "Tests must stay inside tests/contracts");
}
for (const file of otherFiles) {
  const path = relative(process.cwd(), resolve(file));
  assert.ok(
    !isAbsolute(file) && path && !path.startsWith("..") && !path.includes(":"),
    "Other tests must be repo-relative paths",
  );
  assert.ok(existsSync(resolve(file)), `Other test does not exist: ${file}`);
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
const results: Array<{file:string;exitCode:number;passed:number;failed:number;skipped:number;ms:number;log:string}> = [];
const databaseIntegrationFiles = new Set([
  "admin-course-canonical-sync.test.ts", "ai-model-settings-db.test.ts", "assessment-canonical-sync.test.ts",
  "authoring-mcp-source-persistence.test.ts", "admin-ops-ai-lifecycle-integration.test.ts",
  "admin-ops-ai-runtime.test.ts", "prompt-executor.test.ts", "zyra-pedagogy-shadow.test.ts",
]);
if (contractFiles.some((file) => {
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
const envOrGlobalMutation = /(?:process\.env(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))|(?:\(\s*process\.env\b[^)\n]*\))(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))|delete\s+(?:\(\s*)?process\.env\b|Object\.(?:assign|defineProperty|defineProperties)\s*\(\s*(?:\(\s*)?process\.env\b|Reflect\.(?:deleteProperty|set|defineProperty)\s*\(\s*(?:\(\s*)?process\.env\b|globalThis(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))|(?:\(\s*globalThis\b[^)\n]*\))(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))|delete\s+(?:\(\s*)?globalThis\b|Object\.(?:assign|defineProperty|defineProperties)\s*\(\s*(?:\(\s*)?globalThis\b|Reflect\.(?:deleteProperty|set|defineProperty)\s*\(\s*(?:\(\s*)?globalThis\b)/;
const isolatedMarkers = [
  "mock.module", "bun:sqlite", "chromium", "playwright",
  "puppeteer", "coding-python-runtime", "sharp", "postgres-preload",
];
const batchSize = 25;
const postgresBatchSize = 8;
const otherBatchSize = 25;
// Same lightweight heuristics as test_weight in scripts/ci/check.py, plus file byte size.
const fileWeight = (file: string, text?: string) => {
  let weight = 0;
  try {
    weight += statSync(file).size;
  } catch {
    // Unreadable files keep only the marker bonuses found below, if any.
  }
  let content = text;
  if (content === undefined) {
    try {
      content = readFileSync(file, "utf8");
    } catch {
      return weight;
    }
  }
  if (content.includes("generate_series")) weight += 180_000;
  if (["chromium", "playwright", "puppeteer", "coding-python-runtime"].some((token) => content!.includes(token) || file.includes(token))) weight += 250_000;
  if ([
    "cp2-publication-integration", "cp5-product-diktat-pdf", "revision-v4-release",
    "product-v4-local-operator", "product-v4-execution", "product-v4-document-pairs-local",
    "admin-ops-ai-runtime", "admin-ops-ai-lifecycle-integration",
  ].some((token) => file.includes(token))) weight += 160_000;
  if (content.includes("sharp")) weight += 150_000;
  if (["PGlite", "helpers/postgres", "createPostgresTestDb", "pglite-template"].some((token) => content.includes(token))) weight += 100_000;
  if (content.includes("mock.module")) weight += 35_000;
  return weight;
};
const weights = new Map<string, number>();
const isolatedFiles: string[] = [];
const postgresBatchableFiles: string[] = [];
const statelessBatchableFiles: string[] = [];
for (const file of contractFiles) {
  const name = file.replaceAll("\\", "/").split("/").at(-1)!;
  if (databaseIntegrationFiles.has(name)) {
    isolatedFiles.push(file);
    weights.set(file, fileWeight(file));
    continue;
  }
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    isolatedFiles.push(file);
    weights.set(file, fileWeight(file));
    continue;
  }
  weights.set(file, fileWeight(file, text));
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
// Other tests keep the isolation check.py applied before unification: the
// contract isolated markers plus the PGlite helper markers from check.py.
const otherIsolatedMarkers = [
  ...isolatedMarkers, "PGlite", "helpers/postgres", "createPostgresTestDb", "pglite-template",
];
const otherIsolatedFiles: string[] = [];
const otherBatchableFiles: string[] = [];
for (const file of otherFiles) {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    otherIsolatedFiles.push(file);
    weights.set(file, fileWeight(file));
    continue;
  }
  weights.set(file, fileWeight(file, text));
  if (otherIsolatedMarkers.some((marker) => text.includes(marker)) || envOrGlobalMutation.test(text)) {
    otherIsolatedFiles.push(file);
  } else {
    otherBatchableFiles.push(file);
  }
}
const requestedConcurrency = Number(process.env.TEST_CONTRACTS_CONCURRENCY ?? 0);
const defaultConcurrency = Math.min(8, Math.max(2, availableParallelism()));
const effectiveConcurrency = Math.max(1, Number.isFinite(requestedConcurrency) && requestedConcurrency > 0 ? requestedConcurrency : defaultConcurrency);
// Isolated items from both inputs occupy pool slots first, so every batch cap
// counts both kinds. With no --other input this is exactly isolatedFiles.length,
// for example 0 + ceil(2 / 8) < 4 splits 2 PGlite files onto 2 cores on a
// 4-core runner instead of serializing them in one batch on 1 core.
const totalIsolatedCount = isolatedFiles.length + otherIsolatedFiles.length;
const effectivePostgresBatchSize = totalIsolatedCount + Math.ceil(postgresBatchableFiles.length / postgresBatchSize) < effectiveConcurrency
  ? Math.max(1, Math.ceil(postgresBatchableFiles.length / Math.max(1, effectiveConcurrency - totalIsolatedCount)))
  : postgresBatchSize;
const effectiveStatelessBatchSize = totalIsolatedCount + Math.ceil(statelessBatchableFiles.length / batchSize) < effectiveConcurrency
  ? Math.max(1, Math.ceil(statelessBatchableFiles.length / Math.max(1, effectiveConcurrency - totalIsolatedCount)))
  : batchSize;
const effectiveOtherBatchSize = totalIsolatedCount + Math.ceil(otherBatchableFiles.length / otherBatchSize) < effectiveConcurrency
  ? Math.max(1, Math.ceil(otherBatchableFiles.length / Math.max(1, effectiveConcurrency - totalIsolatedCount)))
  : otherBatchSize;
const workItems: Array<{ label: string; batch: string[]; preload: string[]; env: Record<string, string>; weight: number }> = [];
// A batch takes the weight of its heaviest file, so aggregating many ordinary
// files into one batch never outranks a single mega test for the first slots.
const batchWeight = (batch: string[]) => batch.reduce((weight, file) => Math.max(weight, weights.get(file) ?? fileWeight(file)), 0);
const otherEnvironment = { ...process.env } as Record<string, string>;
for (const file of isolatedFiles) {
  const preload = ["--preload", "./tests/helpers/server-only-preload.ts"];
  if (databaseIntegrationFiles.has(file.replaceAll("\\", "/").split("/").at(-1)!)) preload.push("--preload", "./tests/helpers/postgres-preload.ts");
  workItems.push({ label: file, batch: [file], preload, env: environment, weight: batchWeight([file]) });
}
for (let start = 0; start < postgresBatchableFiles.length; start += effectivePostgresBatchSize) {
  const batch = postgresBatchableFiles.slice(start, start + effectivePostgresBatchSize);
  workItems.push({
    label: batch.length === 1 ? batch[0] : `batch[${start + 1}-${start + batch.length}] (${batch[0]})`,
    batch,
    preload: ["--preload", "./tests/helpers/server-only-preload.ts"],
    env: environment,
    weight: batchWeight(batch),
  });
}
for (let start = 0; start < statelessBatchableFiles.length; start += effectiveStatelessBatchSize) {
  const batch = statelessBatchableFiles.slice(start, start + effectiveStatelessBatchSize);
  workItems.push({
    label: batch.length === 1 ? batch[0] : `batch[${start + 1}-${start + batch.length}] (${batch[0]})`,
    batch,
    preload: ["--preload", "./tests/helpers/server-only-preload.ts"],
    env: environment,
    weight: batchWeight(batch),
  });
}
for (const file of otherIsolatedFiles) {
  workItems.push({ label: file, batch: [file], preload: [], env: otherEnvironment, weight: batchWeight([file]) });
}
for (let start = 0; start < otherBatchableFiles.length; start += effectiveOtherBatchSize) {
  const batch = otherBatchableFiles.slice(start, start + effectiveOtherBatchSize);
  workItems.push({
    label: batch.length === 1 ? batch[0] : `batch[${start + 1}-${start + batch.length}] (${batch[0]})`,
    batch,
    preload: [],
    env: otherEnvironment,
    weight: batchWeight(batch),
  });
}
// One pool across contract and other tests: heaviest work launches first at
// t=0, ahead of lighter batches, with no sequential tail between the inputs.
workItems.sort((a, b) => b.weight - a.weight);
const concurrency = Math.max(1, Math.min(workItems.length, effectiveConcurrency));
let cursor = 0;
let completedFiles = 0;
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (cursor < workItems.length) {
    const index = cursor++, item = workItems[index];
    const startedAt = performance.now();
    const child = Bun.spawn([process.execPath, "test", ...item.preload, "--timeout", "60000", ...item.batch], { env: item.env, stdout: "pipe", stderr: "pipe" });
    const timeout = setTimeout(() => child.kill(), 300000);
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    clearTimeout(timeout);
    const ms = Math.round(performance.now() - startedAt);
    const output = `${stdout}${stderr}`;
    if (exitCode !== 0) console.error(`Contract failure: ${item.label} (exit ${exitCode})\n${output}`);
    const log = `${directory}/${index}.log`;
    writeFileSync(log, output);
    const count = (label: string) => Number(output.match(new RegExp(`(?:^|\\n)\\s*(\\d+) ${label}\\b`))?.[1] || 0);
    results.push({ file: item.label, exitCode, passed: count("pass"), failed: count("fail"), skipped: count("skip"), ms, log });
    completedFiles += item.batch.length;
    if (completedFiles % 25 === 0 || completedFiles === files.length) console.log(JSON.stringify({ completed: completedFiles, total: files.length }));
  }
}));
results.sort((a,b)=>a.file.localeCompare(b.file));
writeFileSync(`${directory}/results.json`, JSON.stringify(results,null,2));
const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 5).map(({ file, ms }) => ({ file, ms }));
const summary = { files: files.length, batches: results.length, passed: results.reduce((n,r)=>n+r.passed,0), failed: results.reduce((n,r)=>n+r.failed,0), skipped: results.reduce((n,r)=>n+r.skipped,0), failingFiles: results.filter(r=>r.exitCode!==0).map(r=>r.file), slowest, evidence: `${directory}/results.json` };
console.log(JSON.stringify(summary));
process.exitCode = summary.failingFiles.length ? 1 : 0;
