import { test, expect } from "@playwright/test";
import { buildFixture } from "./fixtures/interactive-document-build";

const origin = "http://assessment-focus.invalid";
let fixture: Awaited<ReturnType<typeof buildFixture>>;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  // Keep real player controllers, views, focus provider, command shortcut, and shell composition.
  // Network, account, tour and ambient navigation content are fixture boundaries.
  fixture = await buildFixture("tests/visual/fixtures/assessment-focus.tsx", "", {
    "@/components/student-sidebar": "import React from 'react'; export const StudentSidebar=()=>React.createElement('nav',{'aria-label':'Sidebar'});",
    "@/components/navigation/student": "import React from 'react'; export const StudentMobileTopNav=()=>React.createElement('nav',{'aria-label':'Top'}); export const StudentMobileBottomNav=()=>React.createElement('nav',{'aria-label':'Bottom'});",
    "@/components/course/tutor-drawer": "const noop=()=>{}; export const useTutor=()=>({setSuppressPet:noop}); export const TutorProvider=({children})=>children;",
    "@/components/onboarding/guided-tour": "export const GuidedTourProvider=({children})=>children;",
    "@/components/gamification/student-identity": "export const StudentProfileDialog=()=>null;",
    "./command-menu-dialog": "import React from 'react'; export const CommandMenuDialog=()=>React.createElement('div',{role:'dialog'},'Palette');",
    "@/components/ui/page-transition": "export const PageTransition=({children})=>children;",
    "@/components/ui/page-ornaments": "export const PageOrnaments=()=>null;",
    "@/components/pull-to-refresh": "export const PullToRefresh=({children})=>children;",
    "@/components/mobile-sidebar-controller": "export const MobileSidebarController=()=>null;",
    "@/components/notifications/notification-runtime": "export const NotificationRuntime=()=>null;",
    "@/app/actions/tutor-management": "export const submitTryoutAction=()=>{throw Error('Live submission not allowed')};",
  });
});

for (const kind of ["quiz", "tryout"]) test(`${kind} limits navigation to the attempt and restores the student shell after submit`, async ({ page }, info) => {
  await page.route(origin + "/**", route => route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="id"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div></html>' }));
  await page.goto(origin + "/?" + kind);
  await page.addStyleTag({ content: fixture.styles });
  await page.addScriptTag({ content: fixture.script });
  const chrome = page.getByRole("navigation", { name: /^(Sidebar|Top|Bottom)$/ });
  await expect(chrome).toHaveCount(3);
  await page.getByRole("button", { name: "Mulai ujian" }).click();
  await expect(page.locator("[data-assessment-focus]")).toHaveCount(1);
  await expect(chrome).toHaveCount(0);
  await expect(page.getByText("Pengingat aplikasi")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("textarea").fill("M = 2 × 1 + 16 = 18 gram per mol.");
  await page.screenshot({ path: info.outputPath(kind + "-focus.png"), animations: "disabled" });
  await page.getByRole("button", { name: /kumpulkan jawaban|kirim jawaban|submit answers/i }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: /^ya,/i }).click();
  await expect(page.getByRole("heading", { name: "Hasil ujian" })).toBeVisible();
  await expect(chrome).toHaveCount(3);
  await expect(page.getByText("Pengingat aplikasi")).toBeVisible();
  await expect(page.locator("[data-assessment-focus]")).toHaveCount(0);
});
