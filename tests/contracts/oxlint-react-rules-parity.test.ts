import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const OXLINT_BIN = resolve("node_modules/.bin/oxlint");
const OXLINT_CONFIG = resolve(".oxlintrc.json");

function runOxlintJson(filePath: string) {
  const proc = Bun.spawnSync([OXLINT_BIN, "-c", OXLINT_CONFIG, "--no-ignore", "--format", "json", filePath], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = new TextDecoder().decode(proc.stdout);
  const parsed = JSON.parse(stdout) as { diagnostics?: Array<{ code: string; severity: string }> };
  return {
    exitCode: proc.exitCode,
    errors: (parsed.diagnostics ?? []).filter((d) => d.severity === "error").map((d) => d.code),
  };
}

describe("Oxlint React rule parity", () => {
  test("rejects intentional violations of all five React Compiler rules as errors", () => {
    const dir = mkdtempSync(join(resolve("."), ".tmp-oxlint-parity-"));
    try {
      const fixture = join(dir, "violations.tsx");
      writeFileSync(
        fixture,
        [
          'import { useMemo, useRef } from "react";',
          "",
          "function computeValue() {",
          "  return 42;",
          "}",
          "",
          "export function PurityViolation() {",
          "  const now = Date.now();",
          "  return <div>{now}</div>;",
          "}",
          "",
          "export function RefsViolation({ value }: { value: number }) {",
          "  const ref = useRef(0);",
          "  ref.current = value;",
          "  return <div>{value}</div>;",
          "}",
          "",
          "export function UseMemoViolation() {",
          "  const memoized = useMemo(computeValue, []);",
          "  return <div>{memoized}</div>;",
          "}",
          "",
          "export function PreserveManualMemoViolation({ items, tag }: { items: string[]; tag: string }) {",
          "  const readMemo = () => memoized.filter((entry) => entry.includes(tag));",
          "  const memoized = useMemo(() => items.map((entry) => entry.trim()), [items]);",
          "  return <button onClick={() => readMemo()}>{memoized.length}</button>;",
          "}",
          "",
          "export function ErrorBoundariesViolation({ label }: { label: string }) {",
          "  try {",
          "    return <div>{label}</div>;",
          "  } catch {",
          "    return <span>fallback</span>;",
          "  }",
          "}",
          "",
        ].join("\n"),
      );

      const result = runOxlintJson(fixture);
      expect(result.exitCode).toBe(1);
      expect(result.errors).toContain("react(purity)");
      expect(result.errors).toContain("react(refs)");
      expect(result.errors).toContain("react(use-memo)");
      expect(result.errors).toContain("react(preserve-manual-memoization)");
      expect(result.errors).toContain("react(error-boundaries)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
