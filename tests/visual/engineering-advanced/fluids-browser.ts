import { strict as assert } from "node:assert";
import type { Page } from "playwright-core";

export async function verifyFluidTask(page: Page, capture: (name: string) => Promise<unknown>) {
  await page.locator('#labs a[href="#fluids"]').click();
  await page.locator('main[data-lab="fluids"]').waitFor();
  await page.locator('#stage[data-renderer="webgl"]').waitFor();

  const select = (name: string, value: string) => page.locator(`#control-${name}`).selectOption(value);
  const crossingRow = page.locator(".readout")
    .filter({ has: page.getByText("Tembus pertama setelah pelepasan", { exact: true }) });
  const firstCrossing = crossingRow.locator("dd");
  const frozenLabel = page.getByText("Titik tembus garis medan beku", { exact: true });
  const frozenReading = page.locator(".readout").filter({ has: frozenLabel });
  const waitForReading = (text: string) => crossingRow.getByText(text, { exact: true }).waitFor();

  const time = async (value: number) => {
    await page.locator("#control-elapsed").evaluate((element, value) => {
      const input = element as HTMLInputElement;
      input.value = String(value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  };
  const event = async (expected: string) => {
    await waitForReading(expected);
    const result = /^(\d+,\d+) s pada \((-?\d+,\d+), (-?\d+,\d+)\) m$/.exec(await firstCrossing.innerText());
    assert(result);
    const [elapsed, x, y] = result.slice(1).map(value => Number(value.replace(",", ".")));
    return { delay: result[1], elapsed, x, y, inCollector: x < 0 && y < 0 };
  };

  await select("seed", "0");
  await select("phase", "0");
  await select("comparison", "1");
  await time(0);
  await waitForReading("Belum mencapai bidang");
  assert.equal(await page.locator("#feedback").isVisible(), false);
  await time(2.8);
  const phaseA = await event("2,74 s pada (-0,19, 0,60) m");
  await capture("fluids-P-phase-a");

  await select("phase", "1.5");
  await waitForReading("Belum mencapai bidang");
  await frozenReading.getByText("(-0,12, 0,72) m", { exact: true }).waitFor();
  await time(4.6);
  const phaseB = await event("4,56 s pada (-0,47, -0,25) m");
  assert.deepEqual([phaseA.inCollector, phaseB.inCollector], [false, true]);
  const overlay = page.locator("#labels");
  const beforeOrbit = await overlay.innerHTML();
  await page.locator("#stage").press("ArrowRight");
  await page.locator("#stage").press("ArrowUp");
  assert.notEqual(await overlay.innerHTML(), beforeOrbit);
  await event("4,56 s pada (-0,47, -0,25) m");
  await capture("fluids-P-phase-b");
  await select("comparison", "0");
  await frozenLabel.waitFor({ state: "detached" });

  await select("seed", "1");
  await select("phase", "0");
  await time(3.2);
  const alternate = await event("3,19 s pada (-0,39, -0,36) m");
  assert.equal(alternate.inCollector, true);
  await capture("fluids-Q-phase-a");

  await select("seed", "0");
  await select("phase", "1.5");
  await select("comparison", "1");
  await time(4.6);
  await event("4,56 s pada (-0,47, -0,25) m");
  await page.getByRole("radio", { name: `Fase 1,5 s, sekitar ${phaseB.delay} s setelah pelepasan.` }).check();
  assert.equal(await page.locator("#feedback").isVisible(), false);
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.locator("#feedback").getByText("Correct", { exact: true }).waitFor();
  await page.locator("#feedback").getByText(/Garis jingga untuk fase 1,5 s memotong bidang di y = \+0,72 m/).waitFor();
  await capture("fluids-solved");
}
