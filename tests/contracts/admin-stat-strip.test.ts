import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const source = readFileSync("components/admin/stat-card.tsx", "utf8").replace(/\r\n/g, "\n");

describe("AdminStatStrip trailing slot contract", () => {
  test("exposes an optional trailing prop", () => {
    expect(source).toContain("trailing?: ReactNode;");
    expect(source).toContain("export function AdminStatStrip({ children, className, trailing }: AdminStatStripProps)");
  });

  test("without trailing it returns the bare dl with the original classes", () => {
    const bareStart = source.indexOf("if (!trailing)");
    const trailingReturn = source.indexOf("return (\n    <div", bareStart);
    const bareBranch = source.slice(bareStart, trailingReturn);
    expect(bareBranch).toContain("<dl");
    expect(bareBranch).toContain(
      "flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2"
    );
    expect(bareBranch).toContain("className");
    expect(bareBranch).not.toContain("{trailing}");
  });

  test("with trailing it wraps the dl and keeps trailing content outside it", () => {
    const bareStart = source.indexOf("if (!trailing)");
    const trailingBranch = source.slice(source.indexOf("return (\n    <div", bareStart));
    expect(trailingBranch).toContain("border-y border-border/40");
    expect(trailingBranch).toContain("<dl");
    expect(trailingBranch).toContain("{children}");
    expect(trailingBranch).toContain("</dl>");

    const dlCloseIndex = trailingBranch.indexOf("</dl>");
    const trailingRenderIndex = trailingBranch.indexOf("{trailing}");
    expect(dlCloseIndex).toBeGreaterThan(-1);
    expect(trailingRenderIndex).toBeGreaterThan(dlCloseIndex);
    expect(trailingBranch).toContain("ml-auto");
    expect(trailingBranch).toContain("shrink-0");
  });
});
