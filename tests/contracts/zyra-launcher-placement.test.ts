import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { operationsCatalog } from "../../lib/admin-mcp/operations-catalog";

const source = (path: string) => readFileSync(path, "utf8");

describe("docked Zyra launcher", () => {
  it("uses course and assessment eligibility without rendering a floating trigger", () => {
    const provider = source("components/course/tutor-drawer.tsx");
    expect(provider).not.toContain("ZyraFloatingPet");
    expect(provider).not.toContain("fixed bottom-6 right-6");
    expect(provider).toContain("canOpenZyra: false");
    expect(provider).toMatch(/const canOpenZyra = Boolean\(\s*courseIdFromPath &&\s*!isCourseDiscussion &&\s*!pathname\?\.includes\("\/live\/host"\) &&\s*!pathname\?\.endsWith\("\/daftar"\) &&\s*!suppressPet/);
    expect(source("components/course/tutor-drawer-view.tsx")).toContain('id="zyra-tutor-drawer"');
  });

  it("shares localized, accessible controls and preload behavior across its variants", () => {
    const launcher = source("components/course/zyra-launcher.tsx");
    for (const text of [
      "if (!canOpenZyra) return null",
      'useTranslations("studentCourse.tutorDrawer")',
      't("askZyra")',
      't("closeAssistant")',
      '"data-tour": "zyra"',
      '"aria-expanded": isOpen',
      '"aria-controls": "zyra-tutor-drawer"',
      'aria-hidden="true"',
      "onPointerEnter: preloadDrawer",
      "onPointerDownCapture: preloadDrawer",
      "onFocus: preloadDrawer",
      'variant: "sidebar"',
      'variant === "reader-header"',
      'variant === "mobile-top-nav"',
      "<MobileTopNavActionButton",
      "<SidebarTooltip",
    ]) {
      expect(launcher).toContain(text);
    }
  });

  it.each([
    ["components/student-sidebar.tsx", "sidebar"],
    ["components/navigation/student/student-mobile-top-nav.tsx", "mobile-top-nav"],
    ["components/course/structured-article-reader.tsx", "reader-header"],
    ["components/course/material-viewer.tsx", "reader-header"],
    ["components/course/solution-collection-reader.tsx", "mobile-top-nav"],
  ])("connects %s to the %s launcher", (path, variant) => {
    expect(source(path)).toContain(`<ZyraLauncher variant="${variant}"`);
  });

  it("removes the floating-pet visibility control from the account menu", () => {
    expect(source("components/auth/sidebar-account-menu.tsx")).not.toMatch(/useZyraPetVisibility|hideZyra|showZyra/);
  });

  it("records launcher interactions as browser-only in the MCP coverage catalog", () => {
    expect(operationsCatalog.find(entry => entry.source === "components/course/zyra-launcher.tsx")).toMatchObject({
      actions: ["toggleChat", "preloadDrawer"],
      status: "excluded",
      tools: [],
    });
  });
});
