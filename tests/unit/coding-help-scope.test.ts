import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as bridgeApi from "@/components/coding/playground-bridge";
import type { CodingHelp } from "@/components/coding/coding-help";
import type { InlineZyraConversationProps } from "@/components/course/inline-zyra-conversation";

// Evaluate the real wrapper with a synchronous store snapshot, without loading
// the conversation, provider hooks or browser runtime into this contract test.
const output = ts.transpileModule(readFileSync("components/coding/coding-help.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const jsx = (type: unknown, props: unknown) => ({ type, props });
const modules: Record<string, unknown> = {
  "react/jsx-runtime": { jsx, jsxs: jsx },
  react: { useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() },
  "lucide-react": { Bug: "bug", GitBranch: "branch", Lightbulb: "hint", ListTree: "list", MessageSquareText: "message" },
  "@/components/course/inline-zyra-conversation": { InlineZyraConversation: "inline" },
  "@/lib/i18n/client": { useAppLocale: () => ({ locale: "id" }) },
  "./playground-bridge": bridgeApi,
};
const evaluated = { exports: {} as { CodingHelp: (props: Parameters<typeof CodingHelp>[0]) => { props: InlineZyraConversationProps } } };
new Function("require", "module", "exports", output)((id: string) => {
  if (!(id in modules)) throw new Error(`Unexpected dependency: ${id}`);
  return modules[id];
}, evaluated, evaluated.exports);
const context = (code = "print(1)") => ({ kind: "playground" as const, code, stdin: "", execution: null, intent: "review" as const });
const scope = JSON.stringify(["learner", "course", "playground"]);
const help = (scopeKey?: string, courseId = "course") => evaluated.exports.CodingHelp({ courseId, scopeKey, context: context() }).props;
let dispose: (() => void) | undefined;
afterEach(() => dispose?.());

test("inline capture belongs to the exact course, account and draft", () => {
  let reads = 0;
  dispose = bridgeApi.registerPlaygroundBridge("course", () => { reads++; return context(); }, () => 0, () => {}, undefined, scope);
  expect(bridgeApi.getPlaygroundBridge()?.scopeKey).toBe(scope);
  expect(help(scope).captureCode?.()?.context.code).toBe("print(1)");
  for (const mismatch of [undefined, "", JSON.stringify(["other-learner", "course", "playground"]), JSON.stringify(["learner", "course", "embedded-block"])]) {
    expect(help(mismatch).captureCode).toBeUndefined();
  }
  expect(help(scope, "other-course").captureCode).toBeUndefined();
  expect(reads).toBe(1);
});

test("an unscoped legacy bridge never matches an inline fallback scope", () => {
  dispose = bridgeApi.registerPlaygroundBridge("course", () => context(), () => 0, () => {});
  expect(bridgeApi.getPlaygroundBridge()?.scopeKey).toBeUndefined();
  expect(help().captureCode).toBeUndefined();
  expect(help("playground").captureCode).toBeUndefined();
  expect(help(scope).captureCode).toBeUndefined();
});

test("replacement invalidates the captured callback and its pending code proposal", () => {
  let writes = 0;
  const oldDispose = bridgeApi.registerPlaygroundBridge("course", () => context(), () => 0, () => { writes++; }, undefined, scope);
  const capture = help(scope).captureCode!;
  const pending = capture()!;
  dispose = bridgeApi.registerPlaygroundBridge("course", () => context("print(2)"), () => 0, () => { writes++; }, undefined, scope);
  oldDispose();
  expect(capture()).toBeNull();
  expect(pending.apply("print(3)")).toBe("inactive");
  expect(writes).toBe(0);
  expect(help(scope).captureCode?.()?.context.code).toBe("print(2)");
});
