import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

export async function mockFixtureServerActions(page: Page, fixturePath: string, resolve: (name?: string) => unknown) {
  await page.route(`**${fixturePath}**`, async route => {
    const action = route.request().headers()["next-action"];
    if (!action) return route.fallback();
    const manifestPath = process.env.PLAYWRIGHT_NEXT_SERVER_REFERENCE_MANIFEST
      ?? ".next/dev/server/server-reference-manifest.json";
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const result = resolve(manifest.node[action]?.exportedName);
    await route.fulfill({
      contentType: "text/x-component",
      body: `0:{"a":"$@1","f":""}\n1:${JSON.stringify(result)}\n`,
    });
  });
}
