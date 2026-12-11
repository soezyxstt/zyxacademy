import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Static analysis script to verify that `app/**` and its transitive dependencies
 * do not import native heavy compute modules: sharp, pdf-parse, puppeteer,
 * compute background jobs, or internal compute modules.
 *
 * `@/lib/thumbnail` is intentionally web-safe: it only dispatches a queue
 * event. The renderer itself lives under `@/lib/compute/pdf-thumbnail`.
 */

const ROOT_DIR = process.cwd();
const APP_DIR = path.join(ROOT_DIR, "app");
const MARKETING_DIR = path.join(ROOT_DIR, "apps/marketing");

// The marketing app is a separate deployment. It must never reach the LMS
// database, auth, or server secret helpers. Its tsconfig maps some `@/`
// specifiers to marketing-local files first, so violations are judged by the
// resolved repo path, not the specifier alone: `@/lib/env` is fine when it
// resolves inside apps/marketing, and forbidden when it resolves to the
// repo-root server env.
const MARKETING_FORBIDDEN_REPO_PREFIXES = [
  { prefix: "db/", label: "Database access (repo db/)" },
  { prefix: "lib/auth", label: "Auth server helpers (repo lib/auth)" },
  { prefix: "lib/env", label: "Server secret helpers (repo lib/env)" },
  { prefix: "lib/secret", label: "Server secret helpers (repo lib/secret*)" },
];
const MARKETING_FORBIDDEN_SPECIFIERS = [
  { pattern: /^drizzle-orm(\/.*)?$/, label: "Database ORM (drizzle-orm)" },
  { pattern: /^@\/db(\/.*)?$/, label: "Database access (@/db)" },
  { pattern: /^@\/lib\/auth(\/.*)?$/, label: "Auth server helpers (@/lib/auth)" },
  { pattern: /^@\/lib\/(env|secrets?)(\/.*)?$/, label: "Server secret helpers (@/lib/env, @/lib/secrets)" },
  { pattern: /^@zyx\/(db\/|lib\/(auth|env|secret).*)$/, label: "Server imports via @zyx alias" },
];

const FORBIDDEN_PATTERNS = [
  { pattern: /^sharp$/, label: "Sharp native image processing (sharp)" },
  { pattern: /^pdf-parse$/, label: "pdf-parse native parser (pdf-parse)" },
  { pattern: /^puppeteer(-core)?$/, label: "Puppeteer (puppeteer)" },
  { pattern: /^@\/jobs\/compute(\/.*)?$/, label: "Compute Jobs (@/jobs/compute)" },
  { pattern: /^@\/lib\/compute\/pdf-thumbnail(\/.*)?$/, label: "Heavy PDF Thumbnail Generator (@/lib/compute/pdf-thumbnail)" },
];

// Bounded image upload sanitizers and page-range PDF text search used only by synchronous Node routes.
const EXCLUDED_FILES = [
  "lib/zyra/images/sanitizer.ts",
  "lib/discussions/image-sanitizer.ts",
  "lib/compute/pdf-pages.ts",
];

const visited = new Set<string>();

function resolveImportPath(importSpecifier: string, fromFile: string): string | null {
  let targetPath = "";

  if (importSpecifier.startsWith("@/")) {
    targetPath = path.join(ROOT_DIR, importSpecifier.slice(2));
  } else if (importSpecifier.startsWith("./") || importSpecifier.startsWith("../")) {
    targetPath = path.resolve(path.dirname(fromFile), importSpecifier);
  } else {
    return null;
  }

  const candidates = [
    targetPath,
    `${targetPath}.ts`,
    `${targetPath}.tsx`,
    `${targetPath}.js`,
    `${targetPath}.mjs`,
    path.join(targetPath, "index.ts"),
    path.join(targetPath, "index.tsx"),
    path.join(targetPath, "index.js"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function extractImports(filePath: string): string[] {
  const content = fs.readFileSync(filePath, "utf-8");
  const imports: string[] = [];
  const staticImportRegex = /(?:import|export)\s+(?:[\s\S]*?from\s+)?['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = staticImportRegex.exec(content)) !== null) imports.push(match[1]);
  const dynamicImportRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = dynamicImportRegex.exec(content)) !== null) imports.push(match[1]);
  return imports;
}

export interface WebBoundaryViolation {
  file: string;
  imported: string;
  label: string;
  chain: string[];
}

export function findAppFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== ".next") results.push(...findAppFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      results.push(fullPath);
    }
  }
  return results;
}

export function auditWebBoundaries(): WebBoundaryViolation[] {
  visited.clear();
  const violations: WebBoundaryViolation[] = [];
  const appFiles = findAppFiles(APP_DIR);

  function traverse(filePath: string, callStack: string[] = []) {
    if (visited.has(filePath)) return;
    visited.add(filePath);
    const relativePath = path.relative(ROOT_DIR, filePath).replace(/\\/g, "/");
    const imports = extractImports(filePath);

    for (const imp of imports) {
      for (const forbidden of FORBIDDEN_PATTERNS) {
        if (forbidden.pattern.test(imp)) {
          if (EXCLUDED_FILES.includes(relativePath)) continue;
          violations.push({ file: relativePath, imported: imp, label: forbidden.label, chain: [...callStack, relativePath] });
        }
      }
      const resolved = resolveImportPath(imp, filePath);
      if (resolved && !resolved.includes("node_modules")) traverse(resolved, [...callStack, relativePath]);
    }
  }

  for (const entryFile of appFiles) traverse(entryFile);
  return violations;
}

export function auditMarketingBoundaries(): WebBoundaryViolation[] {
  if (!fs.existsSync(MARKETING_DIR)) return [];
  const violations: WebBoundaryViolation[] = [];
  const marketingFiles = findAppFiles(MARKETING_DIR).filter(file => !file.includes("node_modules"));
  const seen = new Set<string>();

  function resolveCandidate(targetPath: string): string | null {
    const candidates = [
      targetPath,
      `${targetPath}.ts`, `${targetPath}.tsx`, `${targetPath}.js`, `${targetPath}.mjs`,
      path.join(targetPath, "index.ts"), path.join(targetPath, "index.tsx"), path.join(targetPath, "index.js"),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return null;
  }

  function repoForbiddenLabel(resolved: string): string | null {
    const relative = path.relative(ROOT_DIR, resolved).replace(/\\/g, "/");
    if (relative.startsWith("apps/marketing/") || relative === "apps/marketing") return null;
    for (const forbidden of MARKETING_FORBIDDEN_REPO_PREFIXES) {
      if (relative.startsWith(forbidden.prefix)) return forbidden.label;
    }
    return null;
  }

  function traverse(filePath: string, callStack: string[] = []) {
    if (seen.has(filePath)) return;
    seen.add(filePath);
    const relativePath = path.relative(ROOT_DIR, filePath).replace(/\\/g, "/");
    for (const imp of extractImports(filePath)) {
      // Resolve the way the marketing app does: `@/...` prefers a
      // marketing-local file, then falls back to the repo root.
      let resolved: string | null = null;
      if (imp.startsWith("@/")) {
        resolved = resolveCandidate(path.join(MARKETING_DIR, imp.slice(2)))
          ?? resolveCandidate(path.join(ROOT_DIR, imp.slice(2)));
      } else if (imp.startsWith("@zyx/")) {
        resolved = resolveCandidate(path.join(ROOT_DIR, imp.slice("@zyx/".length)));
      } else if (imp.startsWith("./") || imp.startsWith("../")) {
        resolved = resolveCandidate(path.resolve(path.dirname(filePath), imp));
      }

      const forbiddenLabel = resolved ? repoForbiddenLabel(resolved) : null;
      if (forbiddenLabel) {
        violations.push({ file: relativePath, imported: imp, label: forbiddenLabel, chain: [...callStack, relativePath] });
        continue;
      }
      if (!resolved) {
        // Unresolved specifier: fall back to the specifier shapes that can
        // only mean repo server code. A marketing-local alias with no file
        // on disk yet is not flagged.
        for (const forbidden of MARKETING_FORBIDDEN_SPECIFIERS) {
          if (forbidden.pattern.test(imp)) {
            violations.push({ file: relativePath, imported: imp, label: forbidden.label, chain: [...callStack, relativePath] });
          }
        }
        continue;
      }
      if (resolved.startsWith(MARKETING_DIR) && !resolved.includes("node_modules")) {
        traverse(resolved, [...callStack, relativePath]);
      }
    }
  }

  for (const entryFile of marketingFiles) traverse(entryFile);
  return violations;
}

if (import.meta.main || process.argv[1]?.endsWith("audit-web-boundaries.ts")) {
  console.log("Starting static dependency audit for web tier boundaries (app/**)...");
  const violations = auditWebBoundaries();
  console.log(`Audited ${visited.size} internal files in web tier graph.`);
  const marketingViolations = auditMarketingBoundaries();
  if (fs.existsSync(MARKETING_DIR)) {
    console.log("Audited apps/marketing/** against the marketing boundary rules.");
  }

  if (violations.length > 0 || marketingViolations.length > 0) {
    if (violations.length > 0) {
      console.error("\n[AUDIT FAILED] Forbidden heavy compute dependencies detected in web tier:");
      for (const v of violations) {
        console.error(`  - In ${v.file}: imports "${v.imported}" (${v.label})`);
        console.error(`    Trace: ${v.chain.join(" -> ")}`);
      }
    }
    if (marketingViolations.length > 0) {
      console.error("\n[AUDIT FAILED] Forbidden server dependencies detected in apps/marketing/**:");
      for (const v of marketingViolations) {
        console.error(`  - In ${v.file}: imports "${v.imported}" (${v.label})`);
        console.error(`    Trace: ${v.chain.join(" -> ")}`);
      }
    }
    process.exit(1);
  }

  console.log("\n[AUDIT PASSED] Zero forbidden compute dependencies detected in web tier.");
  console.log("All routes in app/** strictly adhere to the Vercel web tier boundaries.");
  if (fs.existsSync(MARKETING_DIR)) {
    console.log("All files in apps/marketing/** adhere to the marketing boundary rules.");
  }
  process.exit(0);
}
