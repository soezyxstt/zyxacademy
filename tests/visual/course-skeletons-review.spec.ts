import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

test.setTimeout(300_000);

const REVIEW_ROOT = path.resolve(process.cwd(), "artifacts/visual-quality/skeleton-review");
const COURSE = "fictional-berpikir";

type CaptureKind = "loading" | "loaded";

type CaptureEntry = {
  name: string;
  kind: CaptureKind;
  url: string;
};

type CapturePair = {
  id: string;
  loading: CaptureEntry;
  loaded?: CaptureEntry;
};

type PageMetrics = {
  roleStatusCount: number;
  visibleRoleStatusCount: number;
  nestedStatusCount: number;
  scrollWidth: number;
  clientWidth: number;
};

type CaptureRecord = {
  name: string;
  kind: CaptureKind;
  url: string;
  project: string;
  httpStatus: number | null;
  roleStatusCount: number;
  visibleRoleStatusCount: number;
  nestedStatusCount: number;
  overflow: number;
  scrollWidth: number;
  clientWidth: number;
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  failures: string[];
  screenshot: string;
  capturedAt: string;
};

type Observers = {
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  reset: () => void;
};

const routeLoading = (state: string) =>
  `/visual-fixtures/route-loading?state=${encodeURIComponent(state)}`;

const studentNavigation = (state: string) =>
  `/visual-fixtures/student-navigation?state=${encodeURIComponent(state)}`;

const demo = (view: string) => `/id/demo/${view}?course=${COURSE}`;

const loadingEntry = (name: string, url: string): CaptureEntry => ({ name, kind: "loading", url });
const loadedEntry = (name: string, url: string): CaptureEntry => ({ name, kind: "loaded", url });

const PAIRS: CapturePair[] = [
  {
    id: "01-catalog",
    loading: loadingEntry("01-catalog-loading", routeLoading("courses")),
    loaded: loadedEntry("01-catalog-loaded", "/id/demo/courses"),
  },
  {
    id: "02-overview",
    loading: loadingEntry("02-overview-loading", routeLoading("courses/[id]")),
    loaded: loadedEntry("02-overview-loaded", demo("overview")),
  },
  {
    id: "02b-fixture-overview",
    loading: loadingEntry("02b-fixture-overview-loading", studentNavigation("overview-loading")),
    loaded: loadedEntry("02b-fixture-overview-loaded", studentNavigation("overview")),
  },
  {
    id: "03-material",
    loading: loadingEntry("03-material-loading", routeLoading("courses/[id]/material")),
    loaded: loadedEntry("03-material-loaded", demo("documents")),
  },
  {
    id: "03b-fixture-material",
    loading: loadingEntry("03b-fixture-material-loading", studentNavigation("material-loading")),
    loaded: loadedEntry("03b-fixture-material-loaded", studentNavigation("material")),
  },
  {
    id: "04-reader",
    loading: loadingEntry("04-reader-loading", routeLoading("courses/[id]/material/[materialId]")),
    loaded: loadedEntry("04-reader-loaded", demo("article")),
  },
  {
    id: "05-video",
    loading: loadingEntry("05-video-loading", routeLoading("courses/[id]/video")),
    loaded: loadedEntry("05-video-loaded", demo("video")),
  },
  {
    id: "06-path",
    loading: loadingEntry("06-path-loading", routeLoading("courses/[id]/path")),
    loaded: loadedEntry("06-path-loaded", demo("path")),
  },
  {
    id: "07-quiz-list",
    loading: loadingEntry("07-quiz-list-loading", routeLoading("courses/[id]/quiz")),
    loaded: loadedEntry("07-quiz-list-loaded", demo("quiz-list")),
  },
  {
    id: "08-quiz-gateway",
    loading: loadingEntry("08-quiz-gateway-loading", routeLoading("courses/[id]/quiz/[quizId]")),
    loaded: loadedEntry("08-quiz-gateway-loaded", demo("quiz-start")),
  },
  {
    id: "09-tryout-list",
    loading: loadingEntry("09-tryout-list-loading", routeLoading("courses/[id]/tryout")),
    loaded: loadedEntry("09-tryout-list-loaded", demo("tryout-list")),
  },
  {
    id: "10-flashcard",
    loading: loadingEntry("10-flashcard-loading", routeLoading("courses/[id]/flashcard")),
    loaded: loadedEntry("10-flashcard-loaded", demo("flashcards")),
  },
  {
    id: "11-playground",
    loading: loadingEntry("11-playground-loading", routeLoading("courses/[id]/playground")),
    loaded: loadedEntry("11-playground-loaded", demo("playground")),
  },
  {
    id: "12-my-results",
    loading: loadingEntry("12-my-results-loading", routeLoading("courses/[id]/my-results")),
    loaded: loadedEntry("12-my-results-loaded", demo("results")),
  },
  {
    id: "13-mastery",
    loading: loadingEntry("13-mastery-loading", routeLoading("courses/[id]/mastery")),
    loaded: loadedEntry("13-mastery-loaded", demo("mastery")),
  },
  {
    id: "14-progress",
    loading: loadingEntry("14-progress-loading", routeLoading("courses/[id]/progress")),
    loaded: loadedEntry("14-progress-loaded", demo("progress")),
  },
  {
    id: "15-leaderboard",
    loading: loadingEntry("15-leaderboard-loading", routeLoading("courses/[id]/leaderboard")),
    loaded: loadedEntry("15-leaderboard-loaded", demo("course-leaderboard")),
  },
  {
    id: "16-live",
    loading: loadingEntry("16-live-loading", routeLoading("courses/[id]/live")),
    loaded: loadedEntry("16-live-loaded", demo("live")),
  },
  {
    id: "17-solutions",
    loading: loadingEntry("17-solutions-loading", routeLoading("courses/[id]/solutions/[collectionId]")),
  },
  {
    id: "18-pka-home",
    loading: loadingEntry("18-pka-home-loading", routeLoading("courses/tutorial-pka")),
  },
  {
    id: "19-pka-jadwal",
    loading: loadingEntry("19-pka-jadwal-loading", routeLoading("courses/tutorial-pka/jadwal")),
  },
  {
    id: "20-pka-laporan",
    loading: loadingEntry("20-pka-laporan-loading", routeLoading("courses/tutorial-pka/laporan")),
  },
  {
    id: "21-admin-overview",
    loading: loadingEntry("21-admin-overview-loading", routeLoading("admin/courses/[slug]")),
  },
];

function isFaviconUrl(url: string) {
  try {
    return new URL(url).pathname.includes("favicon");
  } catch {
    return url.includes("favicon");
  }
}

function attachObservers(page: Page): Observers {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const httpErrors: string[] = [];

  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const locationUrl = message.location()?.url ?? "";
    if (isFaviconUrl(locationUrl) || message.text().includes("favicon")) return;
    consoleErrors.push(message.text());
  });

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  page.on("response", (response) => {
    if (response.status() < 400) return;
    if (isFaviconUrl(response.url())) return;
    httpErrors.push(`http ${response.status()}: ${response.url()}`);
  });

  return {
    consoleErrors,
    pageErrors,
    httpErrors,
    reset: () => {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      httpErrors.length = 0;
    },
  };
}

function projectDir(projectName: string) {
  return path.join(REVIEW_ROOT, projectName);
}

function screenshotFile(projectName: string, name: string) {
  const dir = projectDir(projectName);
  mkdirSync(dir, { recursive: true });
  return path.join(dir, `${name}.png`);
}

function recordResult(projectName: string, record: CaptureRecord) {
  const dir = projectDir(projectName);
  mkdirSync(dir, { recursive: true });
  const summaryPath = path.join(dir, "summary.json");

  let entries: CaptureRecord[] = [];
  if (existsSync(summaryPath)) {
    try {
      const parsed = JSON.parse(readFileSync(summaryPath, "utf8")) as {
        entries?: CaptureRecord[];
      };
      if (Array.isArray(parsed.entries)) entries = parsed.entries;
    } catch {
      entries = [];
    }
  }

  const existingIndex = entries.findIndex((entry) => entry.name === record.name);
  if (existingIndex >= 0) {
    entries[existingIndex] = record;
  } else {
    entries.push(record);
  }

  writeFileSync(
    summaryPath,
    `${JSON.stringify(
      {
        project: projectName,
        generatedAt: new Date().toISOString(),
        entries,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

async function stabilize(page: Page) {
  await page.evaluate(async () => {
    if (document.fonts) {
      await document.fonts.ready;
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
  });
}

async function readMetrics(page: Page): Promise<PageMetrics> {
  return page.evaluate(() => {
    const isVisible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    };
    const statusElements = Array.from(document.querySelectorAll('[role="status"]'));
    return {
      roleStatusCount: statusElements.length,
      visibleRoleStatusCount: statusElements.filter(isVisible).length,
      nestedStatusCount: document.querySelectorAll('[role="status"] [role="status"]').length,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
}

async function waitForLoaded(page: Page) {
  try {
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const isVisible = (element: Element) => {
              const rect = element.getBoundingClientRect();
              const style = window.getComputedStyle(element);
              return (
                rect.width > 0 &&
                rect.height > 0 &&
                style.display !== "none" &&
                style.visibility !== "hidden"
              );
            };
            const skeletons = Array.from(
              document.querySelectorAll('[data-testid$="-skeleton"]'),
            ).filter(isVisible).length;
            const busy = Array.from(document.querySelectorAll('[aria-busy="true"]')).filter(
              isVisible,
            ).length;
            return skeletons + busy;
          }),
        { timeout: 30_000 },
      )
      .toBe(0);
    return true;
  } catch {
    return false;
  }
}

async function captureEntry(
  page: Page,
  testInfo: TestInfo,
  observers: Observers,
  entry: CaptureEntry,
): Promise<CaptureRecord> {
  const projectName = testInfo.project.name;
  const file = screenshotFile(projectName, entry.name);
  const failures: string[] = [];
  let httpStatus: number | null = null;
  let metrics: PageMetrics = {
    roleStatusCount: 0,
    visibleRoleStatusCount: 0,
    nestedStatusCount: 0,
    scrollWidth: 0,
    clientWidth: 0,
  };

  observers.reset();

  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const response = await page.goto(entry.url, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    });
    httpStatus = response?.status() ?? null;

    if (entry.kind === "loading") {
      await expect
        .poll(async () => page.locator('[role="status"]').count(), { timeout: 15_000 })
        .toBeGreaterThan(0)
        .catch(() => undefined);
    } else {
      const loaded = await waitForLoaded(page);
      if (!loaded) {
        failures.push(
          'loaded state still shows a loading skeleton ([data-testid$="-skeleton"] or [aria-busy="true"]) after 30s',
        );
      }
      const emptyDemoCount = await page
        .getByText("Demo belum tersedia", { exact: false })
        .count()
        .catch(() => 0);
      if (emptyDemoCount > 0) {
        failures.push(
          'loaded state shows the "Demo belum tersedia" empty demo state instead of real content',
        );
      }
      const hasRenderedContent = await page
        .evaluate(() => {
          const heading = document.querySelector("h1, h2");
          const main = document.querySelector("main");
          const mainText = main ? main.innerText.trim() : "";
          return (
            document.body.innerText.trim().length > 0 &&
            (mainText.length > 0 || Boolean(heading?.textContent?.trim()))
          );
        })
        .catch(() => false);
      if (!hasRenderedContent) {
        failures.push(
          "loaded state renders no visible main or heading content",
        );
      }
    }

    await stabilize(page);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await page
      .addStyleTag({ content: "nextjs-portal { display: none !important; }" })
      .catch(() => undefined);
    metrics = await readMetrics(page);
    await page.screenshot({ path: file, fullPage: false });
  } catch (error) {
    failures.push(`capture failed: ${error instanceof Error ? error.message : String(error)}`);
    await readMetrics(page)
      .then((value) => {
        metrics = value;
      })
      .catch(() => undefined);
    await page.screenshot({ path: file, fullPage: false }).catch(() => undefined);
  }

  if (httpStatus === null || httpStatus >= 400) {
    failures.push(`http status ${httpStatus ?? "missing"} for ${entry.url}`);
  }

  if (entry.kind === "loading") {
    if (metrics.roleStatusCount < 1) {
      failures.push("loading state has no [role=\"status\"] element");
    } else if (metrics.visibleRoleStatusCount < 1) {
      failures.push("loading state has no visible [role=\"status\"] element");
    }
    if (metrics.nestedStatusCount > 0) {
      failures.push(`loading state has ${metrics.nestedStatusCount} nested [role="status"] element(s)`);
    }
  }

  const overflow = metrics.scrollWidth - metrics.clientWidth;
  if (overflow > 0) {
    failures.push(
      `horizontal overflow ${overflow}px (scrollWidth ${metrics.scrollWidth}, clientWidth ${metrics.clientWidth})`,
    );
  }

  const consoleErrors = [...observers.consoleErrors];
  const pageErrors = [...observers.pageErrors];
  const httpErrors = [...observers.httpErrors];
  if (consoleErrors.length > 0) {
    failures.push(`console errors: ${consoleErrors.join(" | ")}`);
  }
  if (pageErrors.length > 0) {
    failures.push(`page errors: ${pageErrors.join(" | ")}`);
  }
  if (httpErrors.length > 0) {
    failures.push(`http errors: ${httpErrors.join(" | ")}`);
  }

  const record: CaptureRecord = {
    name: entry.name,
    kind: entry.kind,
    url: entry.url,
    project: projectName,
    httpStatus,
    roleStatusCount: metrics.roleStatusCount,
    visibleRoleStatusCount: metrics.visibleRoleStatusCount,
    nestedStatusCount: metrics.nestedStatusCount,
    overflow,
    scrollWidth: metrics.scrollWidth,
    clientWidth: metrics.clientWidth,
    consoleErrors,
    pageErrors,
    httpErrors,
    failures,
    screenshot: `artifacts/visual-quality/skeleton-review/${projectName}/${entry.name}.png`,
    capturedAt: new Date().toISOString(),
  };

  recordResult(projectName, record);
  return record;
}

test.describe("Course skeleton loading vs loaded review", () => {
  for (const pair of PAIRS) {
    test(pair.id, async ({ page }, testInfo) => {
      const observers = attachObservers(page);
      const entries: CaptureEntry[] = pair.loaded ? [pair.loading, pair.loaded] : [pair.loading];
      const records: CaptureRecord[] = [];

      for (const entry of entries) {
        records.push(await captureEntry(page, testInfo, observers, entry));
      }

      const failures = records.flatMap((record) =>
        record.failures.map((failure) => `${record.name} (${record.url}): ${failure}`),
      );
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});
