import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { countCopy, regressions, scanCopy, scanShell, type CopyBaseline, type CopyFinding } from "./check-i18n-source.ts";

export const copySourceRoots = ["app", "apps", "components", "features", "hooks", "jobs", "lib", "packages", "workers"] as const;
const baselineFile = "plans/bilingual-copy-baseline.json";
const shellFiles = new Set(["apps/desktop/dist/index.html", "apps/mobile/www/index.html"]);
const excluded = /(?:^|\/)(?:node_modules|vendor|evidence|fixtures|visual-fixtures|test|tests|__tests__|__mocks__|__fixtures__|coverage|target|\.expo|\.next)(?:\/|$)|\.(?:test|spec|stories|d|generated)\.[cm]?[jt]sx?$/;

function isCopySource(path: string) {
  return shellFiles.has(path) || /\.[cm]?[jt]sx?$/.test(path) && !excluded.test(path)
    && !/^apps\/(?:desktop\/dist|mobile\/www)\//.test(path);
}

function gitFiles(root: string, ref?: string) {
  const options = { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 } as const;
  const args = ref ? ["ls-tree", "-rz", "--name-only", ref, "--", ...copySourceRoots]
    : ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...copySourceRoots];
  return [...new Set(execFileSync("git", args, options).split("\0").filter(Boolean))].sort();
}

function* blobsAtRef(root: string, ref: string, paths: string[]) {
  const blobs = execFileSync("git", ["cat-file", "--batch", "-z"], {
    cwd: root, input: paths.map(path => `${ref}:${path}\0`).join(""), maxBuffer: 96 * 1024 * 1024,
  });
  let offset = 0;
  for (const path of paths) {
    const headerEnd = blobs.indexOf(10, offset);
    const header = blobs.subarray(offset, headerEnd).toString();
    const size = Number(header.match(/^[a-f0-9]+ blob (\d+)$/)?.[1]);
    if (!Number.isSafeInteger(size)) throw new Error(`Could not read ${ref}:${path}`);
    offset = headerEnd + 1;
    yield blobs.toString("utf8", offset, offset + size);
    offset += size + 1;
  }
}

function area(path: string) {
  if (/^apps\/mobile-native\//.test(path)) return "expo";
  if (/^apps\/desktop\//.test(path)) return "desktop";
  if (/^apps\/mobile\//.test(path)) return "capacitor";
  if (/^(?:packages\/native-|packages\/design-tokens\/native-|lib\/offline\/native-shell)/.test(path)) return "native-shared";
  if (/^app\/api\//.test(path)) return "server-api";
  if (/^app\/\(admin\)\/|^components\/admin\/|^features\/admin(?:-|\/)/.test(path)) return "admin-web";
  if (/^app\/\(tutor\)\/|^components\/tutor\/|^features\/tutor(?:-|\/)/.test(path)) return "tutor-web";
  if (/^app\/\(student\)\/|^components\/(?:course|dashboard|student)\/|^features\/student(?:-|\/)/.test(path)) return "student-web";
  if (/^app\/\(marketing\)\/|^components\/(?:marketing|blog)\//.test(path)) return "public-web";
  if (/^app\/\(auth\)\/|^app\/auth\/|^components\/auth\//.test(path)) return "auth-web";
  if (/^(?:lib|jobs|workers)\//.test(path) && !/\.tsx$/.test(path)) return "server-and-logic";
  return "shared-web";
}

export function routeCandidate(path: string) {
  if (!path.startsWith("app/") || excluded.test(path)) return;
  const segments = path.slice(4).split("/");
  const name = segments.pop()!;
  const kind = name.match(/^(page|layout|route|loading|error|global-error|not-found|default|template)\.[jt]sx?$/)?.[1];
  if (!kind || segments.some(segment => segment.startsWith("_"))) return;
  return { path, kind, area: area(path), url: "/" + segments.filter(segment => !/^\([^)]+\)$|^@/.test(segment)).join("/") };
}

async function scan(root: string, ref?: string, onlyPaths?: string[]) {
  const allPaths = [...new Set(onlyPaths ?? gitFiles(root, ref))];
  const paths = allPaths.filter(isCopySource);
  const refContents = ref ? blobsAtRef(root, ref, paths) : undefined;
  const findings: CopyFinding[] = [];
  const byArea: Record<string, { files: number; withFindings: number; candidates: number; needsConsumptionReview: number }> = {};
  // Chunk reads to keep the working set and descriptor count bounded.
  for (let start = 0; start < paths.length; start += 64) {
    await Promise.all(paths.slice(start, start + 64).map(async path => {
      let contents;
      if (refContents) {
        const blob = refContents.next();
        if (blob.done) throw new Error(`Missing ${ref}:${path}`);
        contents = blob.value;
      } else {
        try {
          contents = await readFile(join(root, path), "utf8");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
          throw error;
        }
      }
      const matches = shellFiles.has(path) ? scanShell(path, contents) : scanCopy(path, contents);
      findings.push(...matches);
      const counts = byArea[area(path)] ??= { files: 0, withFindings: 0, candidates: 0, needsConsumptionReview: 0 };
      counts.files++;
      if (matches.length) counts.withFindings++;
      counts.candidates += matches.filter(match => !match.sink.startsWith("review:")).length;
      counts.needsConsumptionReview += matches.filter(match => match.sink.startsWith("review:")).length;
    }));
  }
  findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column || a.sink.localeCompare(b.sink));
  const bySink: Record<string, number> = {};
  for (const finding of findings) {
    const kind = finding.sink.split(":")[0];
    bySink[kind] = (bySink[kind] ?? 0) + 1;
  }
  const routes = allPaths.flatMap(path => routeCandidate(path) ?? []);
  const byRouteArea: Record<string, Record<string, number>> = {};
  for (const route of routes) {
    const kinds = byRouteArea[route.area] ??= {};
    kinds[route.kind] = (kinds[route.kind] ?? 0) + 1;
  }
  return {
    findings,
    routes,
    areas: Object.fromEntries(Object.entries(byArea).sort(([a], [b]) => a.localeCompare(b))),
    kinds: Object.fromEntries(Object.entries(bySink).sort(([a], [b]) => a.localeCompare(b))),
    routeAreas: Object.fromEntries(Object.entries(byRouteArea).sort(([a], [b]) => a.localeCompare(b))),
  };
}

export async function checkCopySources(root: string, args: string[], onlyPaths?: string[]) {
  const [mode, ref, ...extra] = args;
  if (extra.length || ref?.startsWith("--") || mode && !["--report", "--json", "--baseline-candidate"].includes(mode)) {
    throw new Error("Usage: bun scripts/check-i18n-coverage.ts [--report|--json|--baseline-candidate] [git-ref]");
  }
  const result = await scan(root, ref, onlyPaths);
  if (mode === "--baseline-candidate") {
    console.log(JSON.stringify(countCopy(result.findings), null, 2));
    return;
  }
  const baseline = JSON.parse(await readFile(join(root, baselineFile), "utf8")) as CopyBaseline;
  const newFindings = regressions(result.findings, baseline);
  if (mode === "--json") {
    console.log(JSON.stringify({ ...result, regressions: newFindings }, null, 2));
    return;
  }
  const count = result.findings.length;
  const reviewCount = result.kinds.review ?? 0;
  const auditedFiles = Object.values(result.areas).reduce((sum, area) => sum + area.files, 0);
  const scopedCount = onlyPaths ? new Set(onlyPaths).size : 0;
  const scopeNote = scopedCount ? ` Scoped to ${scopedCount} file${scopedCount === 1 ? "" : "s"}.` : "";
  console.log(`Audited ${count - reviewCount} literal copy candidates and ${reviewCount} review-only candidates in ${auditedFiles} source files (${result.routes.length} route/state entries).${scopeNote}`);
  if (mode === "--report") {
    console.table(result.areas);
    console.table(result.routeAreas);
    console.log("By sink", result.kinds);
  }
  if (newFindings.length) {
    console.error(`Found ${newFindings.length} new literal copy candidates. Use the existing locale catalogs or verify the presentation boundary.`);
    for (const { path, line, column, sink, text } of newFindings.slice(0, 60)) {
      console.error(`  ${path}:${line}:${column} [${sink}] ${JSON.stringify(text)}`);
    }
    if (newFindings.length > 60) console.error("Run bun scripts/check-i18n-coverage.ts --json for every finding.");
    if (!mode) process.exitCode = 1;
  }
}

if (import.meta.main) await checkCopySources(process.cwd(), process.argv.slice(2));
