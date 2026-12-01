import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { zipSync } from "fflate";
import { chapterMigrationArchives } from "../helpers/chapter-migration-writer-archives";
import { validateProductBundleAdmission } from "@/lib/bundle/product-admission";
import {
  computeProductBundleChecksum,
  deterministicProductSerialization as serialize,
} from "@/lib/bundle/product-validator";
import { computeChapterProgressEvidence } from "@/lib/authoring/chapter-progress-evidence";
const bytes = (x: unknown) => new TextEncoder().encode(serialize(x));
const h = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
function rehash<T extends { generationHash: string }>(x: T): T {
  const { generationHash, ...attrs } = x;
  return { ...x, generationHash: h(bytes(attrs)) };
}
test("A byte-for-byte same rendered markdown survives two real admitted v3/V5 ZIPs; changed B cannot inherit", async () => {
  const { old, next } = chapterMigrationArchives();
  const a = next.bundle.products.find((p) => p.productType === "article")!;
  const archive = async (edit: "none" | "formula" | "diagram", schemaVersion = "article.v3", sectioned = true) => {
    const legacyA = rehash({
      ...a,
      version: 1,
      schemaVersion,
      ...(sectioned ? {} : { blocks: old.bundle.products.find((p) => p.productType === "article")!.blocks }),
      sections: !sectioned ? [] : a.sections.map((s) => ({
        ...s,
        blocks: s.blocks
          .filter((b) => b.blockType !== "guided_investigation")
          .map(({ parts: _parts, ...body }, i) =>
            s.id === "sec-overview" && i === 0
              ? {
                  ...body,
                  ...(edit === "formula"
                    ? { contentMarkdown: body.contentMarkdown + " Persamaan pembanding: $x=123$." }
                    : {}),
                  ...(edit === "diagram" ? { visualIds: [a.visuals![0].id] } : {}),
                }
              : body,
          ),
      })),
    });
    const legacyD = rehash({
      ...old.bundle.products.find((p) => p.productType === "diktat")!,
      sourceArticleHash: legacyA.generationHash,
    });
    const products = old.bundle.products.map((p) =>
      p.productType === "article" ? legacyA : p.productType === "diktat" ? legacyD : p,
    );
    const deps = old.bundle.dependencies.map((e) => {
      const target = products.find((p) => p.id === e.downstreamEntityId);
      return {
        ...e,
        downstreamHash: target?.generationHash ?? e.downstreamHash,
        ...(e.upstreamEntityType === "product" && e.upstreamEntityId === legacyA.id
          ? { upstreamHash: legacyA.generationHash }
          : {}),
      };
    });
    const f = new Map([
      ["products.json", bytes(products)],
      ["dependencies.json", bytes(deps)],
    ]);
    const m = {
      ...old.bundle.manifest,
      entityFiles: old.bundle.manifest.entityFiles.map((x) => ({ ...x, checksum: h(f.get(x.path)!) })),
    };
    f.set("manifest.json", bytes({ ...m, bundleChecksum: computeProductBundleChecksum(m, f) }));
    return validateProductBundleAdmission(zipSync(Object.fromEntries(f)));
  };
  const validBefore = await archive("none");
  const validAfter = await validateProductBundleAdmission(next.bytes);
  if (!validBefore.success) throw Error("before proof not admitted " + JSON.stringify(validBefore.issues));
  if (!validAfter.success) throw Error("after proof not admitted " + JSON.stringify(validAfter.issues));
  const av = validBefore.data.products.find((p) => p.productType === "article")!;
  const bv = validAfter.data.products.find((p) => p.productType === "article")!;
  const ak = "sec-overview",
    bk = "sec-epsilon-delta";
  expect(av.sections.find((s) => s.id === ak)?.blocks.map((b) => b.contentMarkdown)).toEqual(
    bv.sections.find((s) => s.id === ak)?.blocks.map((b) => b.contentMarkdown),
  );
  expect(av.sections.find((s) => s.id === ak)?.blocks.every((b) => !b.parts)).toBe(true);
  expect(
    bv.sections.find((s) => s.id === ak)?.blocks.every((b) => b.parts?.length === 1 && b.parts[0].kind === "markdown"),
  ).toBe(true);
  const proof = computeChapterProgressEvidence(validBefore.data, validAfter.data);
  expect(proof.sections.find((s) => s.key === ak)).toMatchObject({
    semanticHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    sourceReviewedHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    targetReviewedHash: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(proof.sections.find((s) => s.key === ak)?.sourceReviewedHash).not.toBe(
    proof.sections.find((s) => s.key === ak)?.targetReviewedHash,
  );
  for (const edit of ["formula", "diagram"] as const) {
    const modified = await archive(edit);
    if (!modified.success) throw Error("modified archive rejected: " + JSON.stringify(modified.issues));
    expect(computeChapterProgressEvidence(modified.data, validAfter.data).sections.map((s) => s.key)).not.toContain(ak);
  }
  expect(proof.sections.map((s) => s.key)).toContain(ak);
  expect(proof.sections.map((s) => s.key)).not.toContain(bk);
  for (const label of ["product-bundle.v3", "product.v3"]) {
    const alternate = await archive("none", label);
    if (!alternate.success) throw Error("historical marker archive rejected: " + JSON.stringify(alternate.issues));
    const alternateProof = computeChapterProgressEvidence(alternate.data, validAfter.data);
    expect(alternateProof.sourceChecksum).toBe(alternate.data.checksum);
    expect(alternateProof.sourceChecksum).not.toBe(proof.sourceChecksum);
    expect(alternateProof.sections).toEqual(proof.sections);
    const unsectioned = await archive("none", label, false);
    if (!unsectioned.success) throw Error("unsectioned baseline unexpectedly rejected");
    expect(() => computeChapterProgressEvidence(unsectioned.data, validAfter.data)).toThrow("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
  }
  for (const label of ["article.v3.0", "product.v03", "anything.v3"]) {
    const unknown = await archive("none", label);
    if (!unknown.success) throw Error("unknown historical baseline unexpectedly rejected by general legacy parsing");
    expect(() => computeChapterProgressEvidence(unknown.data, validAfter.data)).toThrow("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
  }
  expect(() => computeChapterProgressEvidence(validAfter.data, validAfter.data)).toThrow("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");
  expect(() => computeChapterProgressEvidence(validBefore.data, validBefore.data)).toThrow("CHAPTER_PROGRESS_EVIDENCE_IDENTITY");

});
