import { describe, expect, mock, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { z } from "zod";

mock.module("server-only", () => ({}));

const { authoringValidationSnapshot, productV4SchemaDocuments, productV5SchemaDocuments } = await import("@/lib/authoring/mcp-contract-revision");
const { authoringContractSnapshot, computeAuthoringContractDigest } = await import("@/lib/authoring/mcp-workflows");

describe("authoring schema conversion cache", () => {
  test("discovers optional bilingual fields in checksum-pinned V4 and V5 Product schemas", () => {
    for (const documents of [productV4SchemaDocuments(), productV5SchemaDocuments()]) {
      const product = documents.find(document => document.name === "product")!;
      expect(createHash("sha256").update(product.body).digest("hex")).toBe(product.sha256);
      expect(product.path).toContain(`sha256=${product.sha256}`);
      for (const branch of JSON.parse(product.body).oneOf) {
        expect(branch.properties).toHaveProperty("translations.properties.en");
        expect(branch.required).not.toContain("translations");
      }
    }
    const draftInput = productV4SchemaDocuments().find(document => document.name === "productDraftInput")!;
    for (const branch of JSON.parse(draftInput.body).properties.products.items.oneOf) {
      expect(branch.properties).toHaveProperty("translations.properties.en");
      expect(branch.required).not.toContain("translations");
    }
  });

  test("reuses schema conversion while isolating nested schemas and advertised documents", () => {
    const original = authoringValidationSnapshot();
    const documents = productV4SchemaDocuments();
    const conversion = spyOn(z, "toJSONSchema");
    try {
      const copy = authoringValidationSnapshot();
      expect(copy).toEqual(original);
      expect(copy).not.toBe(original);
      expect(copy.schemas.productDraftInput).not.toBe(original.schemas.productDraftInput);

      const products = copy.schemas.productDraftInput.properties?.products;
      const required = copy.schemas.productDraftInput.required;
      if (!products || typeof products !== "object" || !Array.isArray(required)) throw new Error("PRODUCT_DRAFT_SCHEMA_REQUIRED");
      products.description = "Only this response should change";
      required.push("response_only_field");
      copy.schemas.visual.type = "null";
      copy.qualityPolicyVersion = "response-only-policy";

      expect(authoringValidationSnapshot()).toEqual(original);
      expect(productV4SchemaDocuments()).toEqual(documents);
      expect(conversion).not.toHaveBeenCalled();
    } finally {
      conversion.mockRestore();
    }
  });

  test("hashes each explicit payload without changing the default contract", () => {
    const original = computeAuthoringContractDigest();
    const payload = authoringContractSnapshot();
    expect(computeAuthoringContractDigest(payload)).toEqual(original);

    payload.validation.schemas.article.type = "string";
    payload.validation.schemas.article.description = "Explicit caller revision";
    payload.validation.qualityPolicyVersion = "explicit-caller-policy";
    const expectedChecksum = createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
    expect(computeAuthoringContractDigest(payload)).toEqual({
      contractChecksum: expectedChecksum,
      contractRevision: `contract-v1-${expectedChecksum.slice(0, 12)}`,
    });
    expect(expectedChecksum).not.toBe(original.contractChecksum);
    expect(computeAuthoringContractDigest()).toEqual(original);
  });

  test("keeps runtime-dependent contract fields fresh after the schema cache is warm", () => {
    const previousProvider = process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
    try {
      process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "cloudflare";
      const cloudflare = authoringContractSnapshot();
      const cloudflareDigest = computeAuthoringContractDigest();
      expect(cloudflare.contracts.idea_product.outputs.productBundle?.verification.pdf.execution.provider).toBe("cloudflare");

      process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "local_playwright";
      const local = authoringContractSnapshot();
      expect(local.contracts.idea_product.outputs.productBundle?.verification.pdf.execution.provider).toBe("local_playwright");
      expect(local.validation).toEqual(cloudflare.validation);
      expect(computeAuthoringContractDigest()).not.toEqual(cloudflareDigest);
    } finally {
      if (previousProvider === undefined) delete process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
      else process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER = previousProvider;
    }
  });
});
