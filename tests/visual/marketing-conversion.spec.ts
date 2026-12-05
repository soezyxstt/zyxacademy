import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { DEFAULT_PRICING_DISCOUNTS } from "@/lib/pricing-discounts";
import { stubVisualTelemetry } from "@/tests/visual/telemetry-stubs";

test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await stubVisualTelemetry(page);
  await page.route("**/api/pricing", (route) => route.fulfill({ json: DEFAULT_PRICING_DISCOUNTS }));
});

async function stabilize(page: Page, options?: { keepMotion?: boolean }) {
  if (!options?.keepMotion) {
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await page.addStyleTag({
    content: `
      nextjs-portal { display: none !important; }
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        caret-color: transparent !important;
      }
    `,
  });
  await page.evaluate(async () => document.fonts.ready);
}

async function capture(page: Page, testInfo: TestInfo, target: Locator, name: string, options?: { keepMotion?: boolean }) {
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const offset = window.innerWidth < 768 ? 72 : 80;
    window.scrollBy(0, -offset);
  });
  await stabilize(page, options);
  const path = testInfo.outputPath(`screenshots/${name}.png`);
  await target.screenshot({ path, animations: "disabled", caret: "hide" });
  await testInfo.attach(name, { path, contentType: "image/png" });

  const bounds = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(bounds.scroll, `Horizontal overflow: ${bounds.scroll}px in ${bounds.client}px`).toBeLessThanOrEqual(
    bounds.client,
  );
}

function observeFailures(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().includes("favicon")) {
      errors.push(`http: ${response.status()} ${response.url()}`);
    }
  });
  return errors;
}

test.describe("Marketing conversion homepage", () => {
  test("funnel copy and interactive learning demos", async ({ page }, testInfo) => {
    const response = await page.goto("/", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBeLessThan(400);

    await expect(page.getByRole("heading", { name: "Les TPB & kuliah ITB yang bikin kamu paham konsep." })).toBeVisible();
    // The shared marketing navbar has a pre-existing auth hydration transition
    // on the initial render. Start the feature observer after that settles so
    // this spec reports errors introduced by the interactions it exercises.
    await page.waitForTimeout(500);
    const errors = observeFailures(page);
    const hero = page.locator('[aria-labelledby="landing-hero-heading"]');
    await expect(page.getByRole("link", { name: "Mulai gratis", exact: true }).first()).toHaveAttribute("href", /^\/sign-up(?:\?locale=id)?$/);
    await expect(hero.getByRole("link", { name: "Lihat paket & harga", exact: true })).toHaveAttribute("href", /\/plans$/);
    await expect(hero.getByRole("link", { name: "Coba demo", exact: true })).toHaveAttribute("href", /\/demo$/);
    await expect(page.getByRole("heading", { name: "Cerita mahasiswa ITB yang belajar bersama Zyx." })).toBeVisible();
    await expect(page.getByText("Gemini", { exact: true })).toHaveCount(0);

    await page.getByRole("slider", { name: "Ubah koefisien a pada grafik kuadratik" }).fill("-0.16");
    await capture(page, testInfo, hero, `${testInfo.project.name}-home-hero-graph`);

    const quiz = page.locator('[aria-labelledby="landing-quiz-heading"]');
    const quizButtons = quiz.locator("button");
    await expect(quizButtons).toHaveCount(4);
    await capture(page, testInfo, quiz, `${testInfo.project.name}-home-quiz-idle`);
    await quizButtons.nth(1).click();
    await expect(quiz.getByText("Benar", { exact: true })).toBeVisible();
    await capture(page, testInfo, quiz, `${testInfo.project.name}-home-quiz-correct`);
    await quiz.getByRole("button", { name: "Coba lagi" }).click();
    await capture(page, testInfo, quiz, `${testInfo.project.name}-home-quiz-reset`);
    await quizButtons.nth(0).click();
    await expect(quiz.getByText("Kenapa salah?", { exact: true })).toBeVisible();
    await capture(page, testInfo, quiz, `${testInfo.project.name}-home-quiz-wrong`);

    const flashcards = page.locator('[aria-labelledby="landing-flashcards-heading"]');
    const flashcard = flashcards.getByRole("button", { name: "Klik untuk membalik kartu" });
    await expect(flashcard).toBeVisible();
    await capture(page, testInfo, flashcards, `${testInfo.project.name}-home-flashcard-front`);
    await flashcard.click();
    await expect(flashcards.getByRole("button", { name: "Kartu terbalik, klik untuk kembali" })).toBeVisible();
    await capture(page, testInfo, flashcards, `${testInfo.project.name}-home-flashcard-back`);
    await flashcards.getByRole("button", { name: "Bagus" }).click();
    await expect(flashcards.getByText("diulang 6 hari lagi", { exact: false })).toBeVisible();
    await capture(page, testInfo, flashcards, `${testInfo.project.name}-home-flashcard-rated`);

    const path = page.locator('[aria-labelledby="landing-path-heading"]');
    await expect(path.getByText("Integral", { exact: true })).toBeVisible();
    await expect(path.getByText("terbuka", { exact: true })).toBeVisible();
    await capture(page, testInfo, path, `${testInfo.project.name}-home-path-a`);
    await path.getByRole("button", { name: "Mahasiswa B" }).click();
    await expect(path.getByRole("button", { name: "Mahasiswa B" })).toHaveAttribute("aria-pressed", "true");
    await expect(path.getByText("Integral Parsial", { exact: true })).toBeVisible();
    await capture(page, testInfo, path, `${testInfo.project.name}-home-path-b`);

    const faq = page.locator('[aria-labelledby="landing-faq-heading"]');
    const firstFaqTrigger = faq.getByRole("button").first();
    await expect(firstFaqTrigger).toHaveAttribute("aria-expanded", "false");
    await capture(page, testInfo, faq, `${testInfo.project.name}-home-faq-closed`);
    await firstFaqTrigger.click();
    await expect(firstFaqTrigger).toHaveAttribute("aria-expanded", "true");
    await capture(page, testInfo, faq, `${testInfo.project.name}-home-faq-open`);

    const closing = page.locator('[aria-labelledby="closing-heading"]');
    await expect(closing.getByRole("link", { name: "Lihat paket & harga" })).toHaveAttribute("href", /\/plans$/);
    await expect(closing.getByRole("link", { name: "Coba demo", exact: true })).toHaveAttribute("href", /\/demo$/);
    await capture(page, testInfo, closing, `${testInfo.project.name}-home-closing-cta`);
    expect(errors).toEqual([]);
  });

  test("tutor chat playback and replay", async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const response = await page.goto("/", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBeLessThan(400);

    await expect(page.getByRole("heading", { name: "Les TPB & kuliah ITB yang bikin kamu paham konsep." })).toBeVisible();
    await page.waitForTimeout(500);
    const errors = observeFailures(page);
    const tutor = page.locator('[aria-labelledby="landing-tutor-heading"]');
    await tutor.scrollIntoViewIfNeeded();
    const replay = tutor.getByRole("button", { name: "Putar ulang" });
    await expect(tutor.getByLabel("Zyra sedang mengetik")).toBeVisible({ timeout: 10_000 });
    await capture(page, testInfo, tutor, `${testInfo.project.name}-home-chat-running`, { keepMotion: true });
    await expect(replay).toBeEnabled({ timeout: 15_000 });
    await capture(page, testInfo, tutor, `${testInfo.project.name}-home-chat-complete`, { keepMotion: true });

    await replay.click();
    await expect(replay).toBeDisabled();
    await expect(tutor.getByLabel("Zyra sedang mengetik")).toBeVisible({ timeout: 10_000 });
    await capture(page, testInfo, tutor, `${testInfo.project.name}-home-chat-replay`, { keepMotion: true });
    await expect(replay).toBeEnabled({ timeout: 15_000 });
    expect(errors).toEqual([]);
  });

  test("SEO metadata, JSON-LD, and core marketing pages", async ({ page }, testInfo) => {
    const errors = observeFailures(page);

    for (const entry of [
      {
        slug: "home",
        path: "/",
        titlePattern: /Les TPB ITB.*Zyx Academy/,
        heading: "Les TPB & kuliah ITB yang bikin kamu paham konsep.",
        expectedTypes: ["WebSite", "EducationalOrganization", "Service", "FAQPage"],
      },
      {
        slug: "home-en",
        path: "/en",
        titlePattern: /ITB TPB Tutoring.*Zyx Academy/,
        heading: "ITB TPB and undergraduate tutoring built for real understanding.",
        expectedTypes: ["WebSite", "EducationalOrganization", "Service", "FAQPage"],
      },
      {
        slug: "plans",
        path: "/plans",
        titlePattern: /Paket & Harga Les TPB ITB.*Zyx Academy/,
        heading: "Paket belajar",
        expectedTypes: ["BreadcrumbList", "Service"],
      },
      {
        slug: "about",
        path: "/about",
        titlePattern: /Tentang Zyx Academy.*Zyx Academy/,
        heading: "Tentang Zyx Academy",
        expectedTypes: ["BreadcrumbList", "EducationalOrganization"],
      },
      {
        slug: "testimonial",
        path: "/testimonial",
        titlePattern: /Testimoni Mahasiswa ITB.*Zyx Academy/,
        heading: "Testimoni mahasiswa ITB",
        expectedTypes: ["BreadcrumbList"],
      },
    ]) {
      const response = await page.goto(entry.path, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle(entry.titlePattern);
      await expect(page.getByRole("heading", { level: 1, name: entry.heading })).toBeVisible();

      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical).toBeTruthy();
      const xDefault = await page.locator('link[rel="alternate"][hreflang="x-default"]').getAttribute("href");
      expect(xDefault).toContain("/id");

      const jsonLdText = await page.locator('script[type="application/ld+json"]').first().textContent();
      expect(jsonLdText).toBeTruthy();
      const rawParsed = JSON.parse(jsonLdText!) as { "@type": string } | Array<{ "@type": string }>;
      const parsed = Array.isArray(rawParsed) ? rawParsed : [rawParsed];
      const types = parsed.map((node) => node["@type"]);
      for (const expectedType of entry.expectedTypes) {
        expect(types).toContain(expectedType);
      }

      await stabilize(page);
      const screenshotPath = testInfo.outputPath(`screenshots/${testInfo.project.name}-${entry.slug}-full.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true, animations: "disabled", caret: "hide" });
      await testInfo.attach(`${entry.slug}-full`, { path: screenshotPath, contentType: "image/png" });

      const bounds = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(bounds.scroll, `Horizontal overflow on ${entry.path}: ${bounds.scroll}px in ${bounds.client}px`).toBeLessThanOrEqual(
        bounds.client,
      );
    }

    const robotsResponse = await page.request.get("/robots.txt");
    expect(robotsResponse.status()).toBe(200);
    const robotsText = await robotsResponse.text();
    expect(robotsText).toContain("Disallow: /courses");
    expect(robotsText).toContain("Sitemap:");

    expect(errors).toEqual([]);
  });
});
