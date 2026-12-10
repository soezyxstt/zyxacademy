import { describe, expect, it } from "bun:test";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { optimizePdfThumbnailImage, renderPdfFirstPagePng } from "@/lib/compute/pdf-thumbnail";

function minimalPdf(): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length 44 >>\nstream\nBT /F1 24 Tf 36 100 Td (Zyx PDF) Tj ET\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(new TextEncoder().encode(pdf).byteLength);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = new TextEncoder().encode(pdf).byteLength;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe("PDF thumbnail WebP optimization", () => {
  it("resizes to at most 640px wide and encodes smaller WebP", async () => {
    // A noisy 720px PNG stands in for a rendered page screenshot.
    const noise = randomBytes(720 * 480 * 3);
    const png = await sharp(noise, { raw: { width: 720, height: 480, channels: 3 } }).png().toBuffer();
    const optimized = await optimizePdfThumbnailImage(png);
    expect(optimized.extension).toBe("webp");
    expect(optimized.contentType).toBe("image/webp");
    expect(optimized.bytes.byteLength).toBeLessThan(png.byteLength);
    const metadata = await sharp(optimized.bytes).metadata();
    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(640);
  });

  it("falls back to the original bytes for undecodable input", async () => {
    const bogus = Buffer.from("not an image");
    const optimized = await optimizePdfThumbnailImage(bogus);
    expect(optimized.extension).toBe("png");
    expect(optimized.bytes.equals(bogus)).toBe(true);
  });
});

describe("course PDF thumbnail renderer", () => {
  it("rasterizes only page one into PNG", async () => {
    const output = await renderPdfFirstPagePng(minimalPdf());
    const metadata = await sharp(output).metadata();
    expect(metadata.format).toBe("png");
    expect(metadata.width).toBe(720);
    expect(metadata.height).toBe(480);
  });
});
