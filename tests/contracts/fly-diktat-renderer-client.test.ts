import { expect, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { renderProductDiktatPdf, PRODUCT_DIKTAT_PRINT_PROFILE } from "@/lib/bundle/product-diktat-pdf";
import { diktatRendererConfig } from "@/lib/compute/diktat-renderer-config";
import { createBrowserServer } from "../../workers/fly-browser/server.mjs";

test("the direct Product Diktat client sends the normalized Fly request and accepts its binary PDF", async () => {
  const pdfBytes = Buffer.from("%PDF-1.4\n" + " ".repeat(1100));
  const html = "<p>Fly renderer contract</p>";
  const server = createBrowserServer("fly-fixture", {
    renderHtmlToPdf: async (data: { html: string; printProfile: string; footerTemplate: string }) => {
      expect(data.html).toBe(html);
      expect(data.printProfile).toBe(PRODUCT_DIKTAT_PRINT_PROFILE);
      expect(data.footerTemplate).toContain("pageNumber");
      return { pdfBytes, elapsedMs: 1, profileKey: data.printProfile };
    },
  });
  await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const settings = {
    DIKTAT_RENDERER_URL: `${origin}/`,
    FLY_BROWSER_URL: origin,
    FLY_BROWSER_SECRET: "fly-fixture",
    DIKTAT_RENDERER_SECRET: "stale-legacy-fixture",
  };
  const previous = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  try {
    expect(await renderProductDiktatPdf(html)).toEqual(new Uint8Array(pdfBytes));
    delete process.env.FLY_BROWSER_SECRET;
    await expect(renderProductDiktatPdf(html)).rejects.toThrow("PRODUCT_DIKTAT_RENDERER_CONFIG_MISSING");
  } finally {
    await new Promise<void>((resolve, reject) => { server.close(err => err ? reject(err) : resolve()); });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("the Fly credential is scoped to its configured renderer base", () => {
  const DIKTAT_RENDERER_URL = "https://renderer.example/subpath/";
  const FLY_BROWSER_URL = "https://fly.example";
  expect(diktatRendererConfig({ DIKTAT_RENDERER_URL, FLY_BROWSER_URL, FLY_BROWSER_SECRET: "fly-fixture" })).toBeUndefined();
  expect(diktatRendererConfig({ DIKTAT_RENDERER_URL, FLY_BROWSER_URL, DIKTAT_RENDERER_SECRET: "legacy-fixture" }))
    .toEqual({ url: "https://renderer.example/subpath/render", secret: "legacy-fixture" });
  expect(diktatRendererConfig({ DIKTAT_RENDERER_URL: FLY_BROWSER_URL + "?different", FLY_BROWSER_URL, FLY_BROWSER_SECRET: "fly-fixture" }))
    .toBeUndefined();
});
