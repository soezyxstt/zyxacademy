import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { createAgent } from "@ui-sdk/react/agent";
import { mockTerminal, mockZyraDrawer } from "./terminal-fixture";
import { AI_UI_FIXTURE, loadVisualFonts, mockFixtureBackground, mockInlineTutor, tutorEvents } from "./inline-zyra-fixture";
import { selectSceneSvg } from "./scene-3d-fixture";

type OpsAiChartWindow = Window & {
  opsAiChartFixture?: {
    snapshot: ReturnType<typeof createAgent>["snapshot"];
    setOpen: (ref: string, open: boolean) => ReturnType<ReturnType<typeof createAgent>["act"]>;
  };
};

test.setTimeout(120_000);
test.use({ actionTimeout: 10_000 });

async function prepare(page: Page, theme: "light" | "dark") {
  await mockFixtureBackground(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(value => { if (window.top === window) localStorage.setItem("theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  return errors;
}

async function open(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe(path.split("?")[0]);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await loadVisualFonts(page);
  await page.evaluate(() => document.fonts.ready);
}

async function capture(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`screenshots/${name}.png`), animations: "disabled" });
}

for (const theme of ["light", "dark"] as const) {
  test(`shared graph SDK controls preserve parameters and focus ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    await open(page, "/visual-fixtures/article-graphs");
    const graph = page.locator("#transform");
    const svg = graph.locator("svg[role=img]");
    const curve = graph.locator('path[data-series-id="f1"]');
    await graph.scrollIntoViewIfNeeded();
    await expect(svg).toBeVisible({ timeout: 20_000 });
    const initial = await curve.getAttribute("d");
    await graph.getByRole("button", { name: "Parameter", exact: true }).click();
    const parameter = graph.getByRole("slider", { name: /^Ubah nilai a\b/ });
    await parameter.fill("2");
    await expect(curve).not.toHaveAttribute("d", initial!);
    const changed = await curve.getAttribute("d");
    await graph.getByRole("button", { name: "Interaksi grafik", exact: true }).click();
    await graph.getByRole("button", { name: "Perbesar tampilan grafik", exact: true }).click();
    await expect(curve).not.toHaveAttribute("d", changed!);
    await svg.focus();
    await page.keyboard.press("Escape");
    await expect(graph.getByRole("button", { name: "Interaksi grafik", exact: true })).toBeFocused();
    await expect(parameter).toHaveValue("2");
    await expect(svg).toHaveCSS("touch-action", "auto");
    await graph.getByRole("button", { name: "Tabel nilai", exact: true }).click();
    await expect(graph.getByRole("table").filter({ hasText: "Fungsi 1" })).toBeVisible();
    await graph.scrollIntoViewIfNeeded();
    await capture(page, info, "graph-controls-and-values");
    expect(errors).toEqual([]);
  });

  test(`playground uses inline SDK conversation ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    await mockTerminal(page);
    const mock = await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
    await open(page, "/visual-fixtures/coding?terminal=1");
    const editor = page.getByRole("textbox", { name: "Kode Python" });
    await expect(editor).toBeVisible();
    const inline = page.locator("[data-inline-zyra]");
    await expect(inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" })).toBeHidden();
    await expect(inline.getByRole("radio", { name: /^(Tutor|Python)$/ })).toHaveCount(0);
    await expect(inline.getByRole("group", { name: "Mode Zyra" })).toHaveCount(0);
    await capture(page, info, "playground-before-ask");
    await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await expect(inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" })).toBeFocused();
    expect(mock.requests).toHaveLength(0);
    await capture(page, info, "playground-inline-composer");
    await inline.getByRole("button", { name: "Jelaskan kode", exact: true }).click();
    await expect(inline.locator("[data-ai-ui-root]")).toContainText("Mulai dari informasi");
    await expect(page.getByRole("complementary", { name: "Asisten belajar Zyra" })).toHaveCount(0);
    await inline.getByRole("button", { name: "Periksa langkah" }).click();
    await expect(inline).toContainText("Tentukan nilai awal");
    await inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" }).scrollIntoViewIfNeeded();
    await capture(page, info, "playground-inline-answer");
    expect(mock.requests).toHaveLength(1);
    expect(mock.requests[0].codingContext).toMatchObject({ kind: "playground", intent: "review", code: expect.stringContaining("input(") });
    await editor.fill("angka = 4\nprint(angka * angka)");
    await expect(inline.getByRole("status").filter({ hasText: "berubah" })).toBeVisible();
    const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
    await composer.fill("Apa hasil kode yang baru?");
    await composer.press("Enter");
    await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(2);
    await expect.poll(() => mock.requests.length).toBe(2);
    expect(mock.requests[1].sessionId).toBe("inline-session");
    expect(mock.requests[1].codingContext).toMatchObject({ code: "angka = 4\nprint(angka * angka)" });
    // Coding history belongs to the server, so the client must not save twice.
    expect(mock.saveCalls).toBe(0);
    await inline.getByRole("button", { name: "Ciutkan percakapan Zyra", exact: true }).click();
    await expect(composer).toBeHidden();
    await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await expect(composer).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`main Zyra streams shared SDK answers ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    await mockTerminal(page);
    const history = await mockZyraDrawer(page);
    await page.addInitScript(({ early, finish }) => {
      const request = window.fetch.bind(window);
      window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        if (input !== "/api/zyra/chat") return request(input, init);
        const encoder = new TextEncoder();
        const body = new ReadableStream({ start(controller) {
          controller.enqueue(encoder.encode(early));
          window.addEventListener("finish-zyra-fixture", () => {
            controller.enqueue(encoder.encode(finish));
            controller.close();
          }, { once: true });
        } });
        return Promise.resolve(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
      }) as typeof window.fetch;
    }, {
      early: tutorEvents([
        { type: "text-delta", textDelta: "Kamu dapat memeriksa hasil dengan dua langkah berikut." },
        { type: "data-ui", uiSpec: AI_UI_FIXTURE },
      ]).replace("data: [DONE]\n\n", ""),
      finish: tutorEvents([{ type: "text-delta", textDelta: " Benda berpindah 2 meter setelah 1 detik." }]),
    });
    await open(page, "/visual-fixtures/coding?terminal=1");
    await page.getByRole("button", { name: "Buka Zyra" }).click();
    const drawer = page.getByRole("complementary", { name: "Asisten belajar Zyra" });
    await expect(drawer.getByText("Kalikan panjang dengan lebar.")).toBeVisible();
    await drawer.getByRole("radio", { name: "Tutor", exact: true }).click();
    const composer = drawer.getByRole("textbox", { name: "Tanyakan materi atau rumus..." });
    await composer.fill("x + y");
    await composer.press("Home");
    await composer.press("ArrowRight");
    await drawer.getByRole("button", { name: "Input matematika", exact: true }).click();
    await page.getByRole("button", { name: "Sisipkan Kuadrat", exact: true }).click();
    const math = composer.locator('.zyra-composer-math[aria-label="^2"]');
    await expect(math).toBeVisible();
    expect(await composer.evaluate(element => {
      const copy = element.cloneNode(true) as HTMLElement;
      for (const chip of copy.querySelectorAll(".zyra-composer-math")) chip.replaceWith(document.createTextNode(chip.getAttribute("aria-label") ?? ""));
      return copy.textContent;
    })).toBe("x^2 + y");
    await expect(composer).toBeFocused();
    await composer.fill("Jelaskan cara memeriksa hasil ini.");
    await composer.press("Enter");
    await expect(drawer.locator("[data-ai-ui-root]").last()).toContainText("Kamu dapat memeriksa");
    await drawer.getByRole("button", { name: "Periksa langkah" }).click();
    await expect(drawer).toContainText("Tentukan nilai awal");
    const name = "Data grafik (Perpindahan benda)";
    const toggle = drawer.getByRole("button", { name });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.focus();
    await page.keyboard.press("Space");
    const table = drawer.getByRole("table", { name });
    await expect(table.getByRole("columnheader", { name: "Perpindahan (m)" })).toBeVisible();
    await expect(table.getByRole("row", { name: "0 0" })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-zyra-fixture")));
    await expect(drawer).toContainText("Benda berpindah 2 meter setelah 1 detik.");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(table.getByRole("row", { name: "1 2" })).toBeVisible();
    await expect(drawer.getByRole("figure", { name: "Perpindahan benda" }).locator(".recharts-surface")).toBeVisible({ timeout: 20_000 });
    expect(history.saveCalls).toBe(0);
    await capture(page, info, "main-zyra-answer");
    expect(errors).toEqual([]);
  });

  test(`Ops AI shows SDK answers without executing proposals ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    let executeCalls = 0;
    await page.route("**/api/admin/ops-ai/execute", route => { executeCalls++; return route.fulfill({ json: { ok: true } }); });
    const uiSpec = { ...AI_UI_FIXTURE, blocks: [...AI_UI_FIXTURE.blocks, {
      id: "token-usage", type: "interactive_visual", kind: "chart", title: "Penggunaan token", spec: {
        chartType: "bar", xLabel: "Hari", yLabel: "Token", summary: "Jumlah token terpakai",
        data: [["Senin", 0], ["Selasa", 12]],
      },
    }] };
    const earlyParts = [
      { type: "text-delta", textDelta: "Periksa ringkasan data ini sebelum melanjutkan." },
      { type: "data-ui", uiSpec },
    ];
    const streamedDetails = Array.from({ length: 48 }, (_, index) => `- Catatan penggunaan token ${index + 1}`).join("\n");
    const extendedUi = { ...uiSpec, blocks: [...uiSpec.blocks, { id: "usage-details", type: "markdown", content: streamedDetails }] };
    const finishParts = [
      { type: "data-ui", uiSpec },
      { type: "text-delta", textDelta: " Totalnya 12 token." },
      { type: "data-proposal", id: "proposal-ui", data: {
        id: "proposal-ui", runId: "visual-run", stepId: "visual-step", type: "create_token",
        title: "Buat token untuk kelas", description: "Tinjau rincian sebelum memberi izin.",
        preview: { summary: "Satu token untuk kelas contoh.", fields: [{ label: "Kapasitas", value: "5 orang" }] },
        status: "pending", createdAt: Date.now(), expiresAt: Date.now() + 1800000,
      } },
    ];
    await page.addInitScript(({ early, extend, finish }) => {
      const request = window.fetch.bind(window);
      window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        if (input !== "/api/admin/ops-ai") return request(input, init);
        const encoder = new TextEncoder();
        const body = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(early));
            window.addEventListener("extend-ops-ai-fixture", () => {
              controller.enqueue(encoder.encode(extend));
            }, { once: true });
            window.addEventListener("finish-ops-ai-fixture", () => {
              controller.enqueue(encoder.encode(finish));
              controller.close();
            }, { once: true });
          },
        });
        return Promise.resolve(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
      }) as typeof window.fetch;
    }, {
      early: tutorEvents(earlyParts).replace("data: [DONE]\n\n", ""),
      extend: tutorEvents([{ type: "data-ui", uiSpec: extendedUi }]).replace("data: [DONE]\n\n", ""),
      finish: tutorEvents(finishParts),
    });
    await open(page, "/visual-fixtures/admin-ops-ai?state=empty");
    const panel = page.getByRole("complementary", { name: "Asisten Zyx Ops AI" });
    const close = panel.getByRole("button", { name: "Ciutkan panel", exact: true });
    await expect(close).toBeVisible();
    await expect.poll(() => close.evaluate(element => {
      const box = element.getBoundingClientRect();
      return box.left >= 0 && box.right <= document.documentElement.clientWidth;
    })).toBe(true);
    const composer = panel.getByRole("textbox", { name: "Ketik pesan untuk Zyx Ops AI" });
    await composer.fill("Tampilkan ringkasan dan siapkan token kelas.");
    await composer.press("Enter");
    await expect(panel.locator("[data-ai-ui-root]")).toContainText("Periksa ringkasan data");
    const chartDataName = "Data grafik (Penggunaan token)";
    const chartData = panel.getByRole("button", { name: chartDataName });
    const table = panel.getByRole("table", { name: chartDataName });
    const chartSurface = panel.getByRole("figure", { name: "Penggunaan token" }).locator(".recharts-responsive-container");
    await expect(chartSurface).toHaveCSS("height", "240px", { timeout: 20_000 });
    const axisLabel = chartSurface.getByText("Token", { exact: true });
    const axisFill = await axisLabel.evaluate(element => {
      const reference = document.createElementNS("http://www.w3.org/2000/svg", "text");
      reference.style.fill = "var(--muted-foreground)";
      element.after(reference);
      const fill = { actual: getComputedStyle(element).fill, expected: getComputedStyle(reference).fill };
      reference.remove();
      return fill;
    });
    expect(axisFill.actual).toBe(axisFill.expected);
    await expect(chartData).toHaveAttribute("aria-expanded", "false");
    await expect(table).toBeHidden();
    await capture(page, info, "ops-ai-chart-closed");
    await chartData.scrollIntoViewIfNeeded();
    await chartData.focus();
    await page.keyboard.press("Enter");
    await expect(chartData).toBeFocused();
    await expect(chartData).toHaveAttribute("aria-expanded", "true");
    await expect(table.getByRole("columnheader", { name: "Token" })).toBeVisible();
    await expect(table.getByRole("row", { name: "Senin 0" })).toBeVisible();
    await expect(table.getByRole("row", { name: "Selasa 12" })).toBeVisible();
    await expect(chartData).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event("extend-ops-ai-fixture")));
    await expect(panel.getByText("Catatan penggunaan token 48", { exact: true })).toBeAttached();
    const history = panel.getByRole("region", { name: "Riwayat percakapan" });
    expect(await history.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeGreaterThan(140);
    await expect(chartData).toBeFocused();
    await expect(chartData).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event("finish-ops-ai-fixture")));
    await expect(panel.locator("[data-ai-ui-root]")).toContainText("Totalnya 12 token.");
    await expect(chartData).toBeFocused();
    await expect(chartData).toHaveAttribute("aria-expanded", "true");
    await capture(page, info, "ops-ai-chart-data");
    await page.keyboard.press("Space");
    await expect(table).toBeHidden();
    const chart = await page.evaluate((name) => (window as OpsAiChartWindow).opsAiChartFixture?.snapshot().find((entry) => entry.label === name), chartDataName);
    expect(chart).toMatchObject({ component: "collapsible", open: false, actions: expect.arrayContaining(["setOpen"]) });
    expect((await page.evaluate((ref) => (window as OpsAiChartWindow).opsAiChartFixture?.setOpen(ref, true), chart!.ref))?.ok).toBe(true);
    await expect(table).toBeVisible();
    expect((await page.evaluate((ref) => (window as OpsAiChartWindow).opsAiChartFixture?.setOpen(ref, false), chart!.ref))?.ok).toBe(true);
    await expect(table).toBeHidden();
    await panel.getByRole("button", { name: "Periksa langkah" }).click();
    await expect(panel).toContainText("Tentukan nilai awal");
    await expect(panel.getByRole("button", { name: "Konfirmasi dan eksekusi aksi" })).toBeVisible();
    expect(executeCalls).toBe(0);
    await capture(page, info, "ops-ai-answer-and-proposal");
    await panel.getByRole("button", { name: "Buka daftar preset pertanyaan dan aksi" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(composer).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`article visuals and canonical Diktat share SDK models ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    await page.route("**/api/auth/get-session**", route => route.fulfill({ json: null }));
    await open(page, "/visual-fixtures/learning-ui");
    const statics = page.locator('#article [data-learning-ui-visual]#beam-reactions');
    await expect(statics.locator('[data-assessment-sim="statics-beam"]')).toBeVisible();
    const slider = statics.getByRole("slider", { name: "Skala beban luar" });
    await expect(slider).toHaveValue("1");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("1.05");
    await statics.getByRole("button", { name: "Periksa keseimbangan" }).click();
    await statics.getByRole("button", { name: "Ringkasan visual" }).click();
    await expect(statics.locator("[data-visual-fallback]")).toContainText("Tumpuan");
    await statics.scrollIntoViewIfNeeded();
    await capture(page, info, "article-statics");
    await statics.getByRole("radio", { name: "Momen M(x)" }).click();
    await expect(statics.locator(".recharts-surface")).toBeVisible();
    const scene = page.locator('#article [data-learning-ui-visual]#revolution-volume');
    const shape = (await selectSceneSvg(scene.locator("[data-assessment-scene-3d]"))).locator("svg");
    const before = await shape.innerHTML();
    await scene.getByRole("button", { name: "Perbesar visual 3D" }).click();
    await expect.poll(() => shape.innerHTML()).not.toBe(before);
    await capture(page, info, "article-3d");
    const diktatWeb = page.locator("#diktat-web");
    const diktatBeam = diktatWeb.locator('[data-assessment-sim="statics-beam"]');
    await diktatBeam.scrollIntoViewIfNeeded();
    const diktatLoad = diktatBeam.getByRole("slider", { name: "Skala beban luar" });
    await expect(diktatLoad).toHaveValue("1");
    await diktatLoad.focus();
    await page.keyboard.press("ArrowRight");
    await expect(diktatLoad).toHaveValue("1.05");
    await diktatWeb.getByRole("button", { name: "Periksa keseimbangan" }).click();
    await capture(page, info, "diktat-web-statics");
    const diktatShape = (await selectSceneSvg(diktatWeb.locator("[data-assessment-scene-3d]"))).locator("svg");
    const initialDiktatShape = await diktatShape.innerHTML();
    await diktatWeb.getByRole("button", { name: "Perbesar visual 3D" }).click();
    await expect.poll(() => diktatShape.innerHTML()).not.toBe(initialDiktatShape);
    await capture(page, info, "diktat-web-3d");
    const print = page.locator('[data-diktat-visual="revolution-volume"]');
    await expect(print).toContainText("Tentukan jari-jari penampang");
    await expect(print).toContainText("Hitung luas penampang");
    await expect(print.locator("svg").first()).toBeVisible();
    expect(await print.locator("button,input,canvas").count()).toBe(0);
    await print.scrollIntoViewIfNeeded();
    await capture(page, info, "diktat-static");
    expect(errors).toEqual([]);
  });
}

test("inline retry reuses its request and stopped responses stay stopped", async ({ page }, info) => {
  const errors = await prepare(page, "light");
  await mockTerminal(page);
  await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
  const requests: Record<string, unknown>[] = [];
  let release: (() => void) | undefined;
  await page.route("**/api/zyra/chat", async route => {
    requests.push(route.request().postDataJSON());
    const turn = requests.length;
    if (turn === 3) await new Promise<void>(resolve => { release = resolve; });
    const events = turn === 1 ? [{ type: "data-error", data: { message: "Example internal detail" } }]
      : [{ type: "data-session", sessionId: "retry-session" }, { type: "text-delta", textDelta: turn === 3 ? "Jawaban yang harus diabaikan" : "Jawaban sudah lengkap." }];
    try { await route.fulfill({ contentType: "text/event-stream", body: tutorEvents(events) }); } catch { /* The stop action aborts this request. */ }
  });
  await open(page, "/visual-fixtures/coding?terminal=1");
  const inline = page.locator("[data-inline-zyra]");
  await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  await inline.getByRole("button", { name: "Jelaskan kode", exact: true }).click();
  await expect(inline.getByRole("alert")).toBeVisible();
  await expect(inline).not.toContainText("Example internal detail");
  await capture(page, info, "inline-error");
  await inline.getByRole("button", { name: "Coba lagi" }).click();
  await expect(inline).toContainText("Jawaban sudah lengkap.");
  expect(requests[1]).toEqual(requests[0]);
  expect(await inline.locator("[data-inline-zyra-turn]").count()).toBe(1);
  await inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" }).fill("Pertanyaan yang dihentikan");
  await inline.getByRole("button", { name: "Kirim pertanyaan" }).click();
  await expect(inline.getByRole("button", { name: "Hentikan jawaban" })).toBeVisible();
  await capture(page, info, "inline-loading");
  await inline.getByRole("button", { name: "Hentikan jawaban" }).click();
  await expect(inline).toContainText("Jawaban dihentikan");
  release?.();
  await expect(inline).not.toContainText("Jawaban yang harus diabaikan");
  expect(errors).toEqual([]);
});

test("inline Python protects edits made while code generation is pending", async ({ page }, info) => {
  const errors = await prepare(page, "light");
  await mockTerminal(page);
  await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let request: Record<string, unknown> | undefined;
  await page.route("**/api/zyra/chat", async route => {
    request = route.request().postDataJSON();
    await gate;
    await route.fulfill({ contentType: "text/event-stream", body: tutorEvents([
      { type: "data-session", sessionId: "inline-session" },
      { type: "text-delta", textDelta: "Kalikan panjang dan lebar.\n```python\nprint(6 * 4)\n```" },
      { type: "data-history", saved: true },
    ]) });
  });
  await open(page, "/visual-fixtures/coding?terminal=1");
  const editor = page.getByRole("textbox", { name: "Kode Python" });
  await editor.fill("print('kode awal')");
  const inline = page.locator("[data-inline-zyra]");
  await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  await expect(inline.getByRole("radio", { name: /^(Tutor|Python)$/ })).toHaveCount(0);
  await inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" }).fill("Buat program luas persegi panjang.");
  await inline.getByRole("button", { name: "Kirim pertanyaan", exact: true }).click();
  await expect(inline.getByRole("button", { name: "Hentikan jawaban" })).toBeVisible();
  await editor.fill("print('edit terbaru')");
  release();
  await expect(inline.getByRole("button", { name: "Terapkan kode" })).toBeVisible();
  await expect(editor).toContainText("print('edit terbaru')");
  expect(request?.codingContext).toMatchObject({ intent: "generate", code: "print('kode awal')" });
  await inline.getByRole("button", { name: "Lihat kode usulan" }).click();
  await expect(inline.locator("pre")).toContainText("print(6 * 4)");
  await inline.getByRole("button", { name: "Terapkan kode" }).scrollIntoViewIfNeeded();
  await capture(page, info, "inline-code-review");
  await inline.getByRole("button", { name: "Terapkan kode" }).click();
  await expect(editor).toContainText("print('edit terbaru')");
  await expect(inline).toContainText("Kode di editor sudah berubah");
  await capture(page, info, "inline-code-changed");
  // A further edit must be checked again, never bypassed with force=true.
  await editor.fill("print('edit lagi')");
  await inline.getByRole("button", { name: "Ganti kode terbaru" }).click();
  await expect(editor).toContainText("print('edit lagi')");
  await inline.getByRole("button", { name: "Ganti kode terbaru" }).click();
  await expect(editor).toContainText("print(6 * 4)");
  await expect(inline).toContainText("Kode diterapkan ke editor.");
  await expect(inline.getByRole("button", { name: "Terapkan kode" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`inline chooses code generation from the request and waits for Apply ${theme}`, async ({ page }, info) => {
    const errors = await prepare(page, theme);
    await mockTerminal(page);
    await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/zyra/chat", route => {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ contentType: "text/event-stream", body: tutorEvents([
        { type: "data-session", sessionId: "code-session" },
        { type: "text-delta", textDelta: "Kalikan panjang dengan lebar.\n```python\npanjang = 6\nlebar = 4\nprint(panjang * lebar)\n```" },
        { type: "data-history", saved: true },
      ]) });
    });
    await open(page, "/visual-fixtures/coding?terminal=1");
    const editor = page.getByRole("textbox", { name: "Kode Python" });
    await editor.fill("print('kode saya')");
    const inline = page.locator("[data-inline-zyra]");
    await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
    await expect(composer).toBeFocused();
    expect(requests).toHaveLength(0);
    await composer.fill("Tolong buatkan kode untuk luas persegi panjang.");
    await composer.press("Enter");
    const apply = inline.getByRole("button", { name: "Terapkan kode", exact: true });
    await expect(apply).toBeVisible();
    expect(requests[0].codingContext).toMatchObject({ kind: "playground", intent: "generate", code: "print('kode saya')" });
    await expect(editor).toContainText("print('kode saya')");
    await expect(inline.getByRole("radio", { name: /^(Tutor|Python)$/ })).toHaveCount(0);
    await expect(inline.getByRole("group", { name: "Pilihan bantuan" })).toHaveCount(0);
    await inline.getByRole("button", { name: "Lihat kode usulan" }).click();
    await expect(inline.locator("pre")).toContainText("panjang = 6");
    await apply.scrollIntoViewIfNeeded();
    await capture(page, info, "inline-code-proposal");
    await apply.click();
    await expect(editor).toContainText("print(panjang * lebar)");
    await expect(inline).toContainText("Kode diterapkan ke editor.");
    await composer.press("Escape");
    await expect(composer).toBeHidden();
    await expect(inline.getByRole("button", { name: "Tanya Zyra", exact: true })).toBeFocused();
    await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).press("Enter");
    await expect(composer).toBeFocused();
    await expect(inline).toContainText("Kode diterapkan ke editor.");
    expect(requests).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}

test("inline chooses current execution errors and drops stale execution", async ({ page }, info) => {
  const errors = await prepare(page, "light");
  await mockTerminal(page);
  const mock = await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
  await open(page, "/visual-fixtures/coding?terminal=1");
  const editor = page.getByRole("textbox", { name: "Kode Python" });
  await editor.fill("raise ValueError('contoh')");
  await page.getByRole("button", { name: "Jalankan", exact: true }).click();
  await expect(page.getByRole("button", { name: "Jalankan", exact: true })).toBeVisible();
  await expect(page.getByText("ValueError: contoh", { exact: false }).first()).toBeVisible();
  const inline = page.locator("[data-inline-zyra]");
  await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
  await composer.fill("Bantu saya memahami hasil ini.");
  await composer.press("Enter");
  await expect(inline.locator("[data-ai-ui-root]")).toContainText("Mulai dari informasi");
  expect(mock.requests[0].codingContext).toMatchObject({ intent: "explain_error", code: "raise ValueError('contoh')", execution: { status: "runtime_error" } });
  await composer.scrollIntoViewIfNeeded();
  await capture(page, info, "inline-execution-context");
  if (info.project.name === "mobile-380") await page.getByRole("button", { name: "Kode", exact: true }).click();
  await editor.fill("print(2)");
  await composer.fill("Bantu saya memahami hasil ini.");
  await composer.press("Enter");
  await expect.poll(() => mock.requests.length).toBe(2);
  expect(mock.requests[1].codingContext).toMatchObject({ intent: "review", code: "print(2)", execution: null });
  expect(errors).toEqual([]);
});

test("closing inline cancels a queued code selection without reopening", async ({ page }) => {
  const errors = await prepare(page, "light");
  await mockTerminal(page);
  await mockInlineTutor(page, "/visual-fixtures/coding", "coding-student");
  const requests: Record<string, unknown>[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/zyra/chat", async route => {
    requests.push(route.request().postDataJSON());
    await gate;
    try { await route.fulfill({ contentType: "text/event-stream", body: tutorEvents([{ type: "text-delta", textDelta: "Jawaban yang dibatalkan" }]) }); } catch { /* Closed request. */ }
  });
  await open(page, "/visual-fixtures/coding?terminal=1&selection=1");
  const inline = page.locator("[data-inline-zyra]");
  const editor = page.getByRole("textbox", { name: "Kode Python" });
  await inline.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
  await composer.fill("Apa yang dilakukan program ini?");
  await composer.press("Enter");
  await expect(inline.getByRole("button", { name: "Hentikan jawaban" })).toBeVisible();
  await expect.poll(() => requests.length).toBe(1);
  await editor.fill("print(10)");
  await editor.press("ControlOrMeta+A");
  await page.locator('[data-slot="python-selection-actions"]').getByRole("button", { name: "Jelaskan pilihan" }).click();
  await inline.getByRole("button", { name: "Tutup percakapan Zyra" }).click();
  release();
  await expect(composer).toBeHidden();
  await page.locator('[data-tour="zyra"]').click();
  await expect(composer).toBeFocused();
  await expect(inline.getByRole("button", { name: "Hentikan jawaban" })).toHaveCount(0);
  await expect(inline).not.toContainText("Jawaban yang dibatalkan");
  expect(requests).toHaveLength(1);
  expect(errors).toEqual([]);
});
