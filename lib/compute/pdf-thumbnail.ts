// @ts-ignore -- Deno worker dependency is resolved through deno.json; web builds never load this module.
import { buildCourseThumbnailKey } from "@/lib/storage/keys";
import { storage } from "@/lib/storage";
import { setupPdfWorker } from "./pdf-worker";

async function installPdfCanvasGlobals() {
  const canvas = await import("@napi-rs/canvas");
  const globals = globalThis as unknown as Record<string, unknown>;
  const canvasExports = canvas as unknown as Record<string, unknown>;
  for (const name of ["DOMMatrix", "ImageData", "Path2D"] as const) {
    if (!globals[name] && canvasExports[name]) globals[name] = canvasExports[name];
  }
}

async function readPdfBytes(params: { pdfBuffer?: Buffer | Uint8Array | null; fileKey?: string | null }): Promise<Uint8Array | null> {
  if (params.pdfBuffer) return new Uint8Array(params.pdfBuffer);
  if (!params.fileKey) return null;
  if (typeof storage.download === "function") return storage.download(params.fileKey);
  const response = await fetch(storage.getUrl(params.fileKey));
  if (!response.ok) throw new Error(`PDF_DOWNLOAD_FAILED_${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Compute-only PDF page rasterizer. The screenshot bytes returned by pdf-parse are PNG. */
export async function renderPdfFirstPagePng(bytes: Uint8Array): Promise<Buffer> {
  if (process.env.ZYX_COMPUTE_RUNTIME === "neon") {
    const { parseBrowserPdfPages } = await import("./browser-pdf");
    const result = await parseBrowserPdfPages(bytes, [1], "image", 720);
    return Buffer.from(result.pages[0].png);
  } else {
  let parser: { destroy(): Promise<void> } | null = null;
  try {
    if (!bytes.byteLength) throw new Error("PDF_BYTES_EMPTY");
    await installPdfCanvasGlobals();
    const { PDFParse } = await import("pdf-parse");
    await setupPdfWorker(PDFParse);
    const pdfParser = new PDFParse({ data: bytes });
    parser = pdfParser;
    const result = await pdfParser.getScreenshot({
      first: 1,
      desiredWidth: 720,
      imageBuffer: true,
      imageDataUrl: false,
    });
    const page = result.pages[0];
    if (!page?.data?.byteLength) throw new Error("PDF_PAGE_RENDER_EMPTY");
    return Buffer.from(page.data);
  } finally {
    await parser?.destroy().catch(() => undefined);
  }
  }
}

export const PDF_THUMBNAIL_MAX_WIDTH = 640;

export interface OptimizedPdfThumbnail {
  bytes: Buffer;
  contentType: "image/webp" | "image/png";
  extension: "webp" | "png";
}

/**
 * Resizes a rendered page preview to at most 640 px wide and re-encodes it as
 * WebP when that is smaller than the source PNG. `sharp` is loaded lazily
 * because the compute worker may run in an environment without it; any
 * failure falls back to the original bytes so thumbnail generation never
 * breaks because of an optional optimization.
 */
export async function optimizePdfThumbnailImage(bytes: Uint8Array): Promise<OptimizedPdfThumbnail> {
  const source = Buffer.from(bytes);
  const fallback: OptimizedPdfThumbnail = { bytes: source, contentType: "image/png", extension: "png" };
  try {
    const sharpModule = await import("sharp").catch(() => null);
    const sharp = (sharpModule as { default?: unknown } | null)?.default;
    if (typeof sharp !== "function") return fallback;
    const create = sharp as (input: Buffer) => {
      resize(options: { width: number; withoutEnlargement: boolean }): {
        webp(options: { quality: number; effort: number }): { toBuffer(): Promise<Buffer> };
      };
    };
    const webp = await create(source)
      .resize({ width: PDF_THUMBNAIL_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer();
    if (!webp.byteLength || webp.byteLength >= source.byteLength) return fallback;
    return { bytes: webp, contentType: "image/webp", extension: "webp" };
  } catch {
    return fallback;
  }
}

function thumbnailKeyWithExtension(key: string, extension: "webp" | "png"): string {
  if (/\.(?:png|jpe?g|webp)$/i.test(key)) return key.replace(/\.(?:png|jpe?g|webp)$/i, `.${extension}`);
  return `${key}.${extension}`;
}

export async function generateAndSavePdfThumbnailCompute(params: {
  courseSlug: string;
  materialId: string;
  pdfBuffer?: Buffer | Uint8Array | null;
  fileKey?: string | null;
  thumbnailKey?: string;
}): Promise<string | null> {
  if (!params.courseSlug || !params.materialId) return null;
  try {
    const bytes = await readPdfBytes(params);
    if (!bytes?.byteLength) return null;
    const png = await renderPdfFirstPagePng(bytes);
    const optimized = await optimizePdfThumbnailImage(png);
    const desiredKey = params.thumbnailKey ?? buildCourseThumbnailKey({
      courseSlug: params.courseSlug,
      materialId: params.materialId,
      extension: optimized.extension,
    });
    // Keep the object extension honest when the caller guessed a format the
    // optimizer did not produce (for example a PNG fallback at a .webp key).
    const thumbnailKey = thumbnailKeyWithExtension(desiredKey, optimized.extension);
    await storage.upload(optimized.bytes, `${params.materialId}.${optimized.extension}`, optimized.contentType, { key: thumbnailKey });
    return thumbnailKey;
  } catch (error) {
    console.error(`[ThumbnailCompute] Failed for ${params.courseSlug}/${params.materialId}:`, error);
    throw error;
  }
}
