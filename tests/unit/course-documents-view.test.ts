import { describe, expect, test } from "bun:test";
import {
  isCanonicalProductMaterial,
  isProductMaterial,
  normalizeViewKey,
} from "@/lib/course-documents-view";

describe("normalizeViewKey", () => {
  test("accepts locale-neutral values and legacy aliases", () => {
    expect(normalizeViewKey("source")).toBe("source");
    expect(normalizeViewKey("sumber")).toBe("source");
    expect(normalizeViewKey("product")).toBe("product");
    expect(normalizeViewKey("produk")).toBe("product");
    expect(normalizeViewKey("all")).toBe("all");
  });

  test("falls back to all for missing or unknown values", () => {
    expect(normalizeViewKey(null)).toBe("all");
    expect(normalizeViewKey(undefined)).toBe("all");
    expect(normalizeViewKey("")).toBe("all");
    expect(normalizeViewKey("bogus")).toBe("all");
  });
});

describe("isCanonicalProductMaterial", () => {
  test("canonical articles and diktats are products, everything else is a source", () => {
    expect(isCanonicalProductMaterial({ source: "canonical-article" })).toBe(true);
    expect(isCanonicalProductMaterial({ source: "canonical-diktat" })).toBe(true);
    expect(isCanonicalProductMaterial({ source: "legacy-pdf" })).toBe(false);
    expect(isCanonicalProductMaterial({ source: "legacy-article" })).toBe(false);
    expect(isCanonicalProductMaterial({ source: "upload" })).toBe(false);
    expect(isCanonicalProductMaterial({})).toBe(false);
  });

  test("isProductMaterial is the same classifier", () => {
    expect(isProductMaterial({ source: "canonical-article" })).toBe(true);
    expect(isProductMaterial({ source: "legacy-pdf" })).toBe(false);
  });
});
