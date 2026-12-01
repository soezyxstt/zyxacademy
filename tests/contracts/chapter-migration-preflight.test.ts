import { expect, test } from "bun:test";
import {
  planChapterSource,
  compareChapterMigrationCandidate,
  type ChapterSourceSnapshot,
} from "@/lib/authoring/chapter-migration-preflight";
import { deterministicProductSerialization as serialize } from "@/lib/bundle/product-validator";
import { ma3 } from "../helpers/ma3-chapter-migration";
test("MA3 shape: binds 15 protected products and existing pins to the exact source; never authorizes publish", () => {
  const { b, s } = ma3(),
    before = serialize([...b.files]),
    r = planChapterSource(b, s);
  expect(r).toMatchObject({
    article: { proposedVersion: 9, previousPhysicalId: "a", previousSlug: "turunan-v1" },
    diktat: { proposedVersion: 2, previousPhysicalId: "d" },
    openDrafts: ["existing-draft"],
    publicationAuthorized: false,
  });
  expect(r.retainedProducts).toHaveLength(15);
  expect(r.retainedPins).toHaveLength(15);
  s.items.reverse();
  s.history.reverse();
  expect(planChapterSource(b, s).planHash).toBe(r.planHash);
  expect(serialize([...b.files])).toBe(before);
});
for (const [reason, change] of [
  [
    "SOURCE_IDENTITY",
    (s: ChapterSourceSnapshot) => {
      s.checksum = "0".repeat(64);
    },
  ],
  [
    "LIVE_OWNER_AMBIGUOUS",
    (s: ChapterSourceSnapshot) => {
      s.publishedOwners.push("other");
    },
  ],
  [
    "PUBLICATION_RECEIPT",
    (s: ChapterSourceSnapshot) => {
      s.publicationHash = "0".repeat(64);
    },
  ],
  [
    "INVENTORY_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.items[2].entityHash = "0".repeat(64);
    },
  ],
  [
    "INVENTORY_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.items[3] = s.items[2];
    },
  ],
  [
    "CANONICAL_READING_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.article!.mataKuliahId = "other";
    },
  ],
  [
    "CANONICAL_READING_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.diktat!.fileKey = null;
    },
  ],
  [
    "LIVE_DEPENDENT_PIN_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.incoming.push({ ...s.incoming[0], owner: "external-root" });
    },
  ],
  [
    "LIVE_DEPENDENT_PIN_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.incoming[0].upstreamHash = "0".repeat(64);
    },
  ],
  [
    "CANONICAL_PIN_DRIFT",
    (s: ChapterSourceSnapshot) => {
      s.outgoing[2] = { ...s.outgoing[2], upstreamHash: "0".repeat(64) };
    },
  ],
  [
    "VERSION_HISTORY",
    (s: ChapterSourceSnapshot) => {
      s.history[1].entityVersion = Number.MAX_SAFE_INTEGER;
    },
  ],
] as const)
  test(`fail closed: ${reason}`, () => {
    const { b, s } = ma3();
    change(s);
    expect(() => planChapterSource(b, s)).toThrow("CHAPTER_MIGRATION_" + reason);
  });
test("mixed chapter destination: a V3 or V4 article is not a completed upgrade", () => {
  const { b, s } = ma3();
  expect(() => compareChapterMigrationCandidate(b, b, s)).toThrow("CHAPTER_MIGRATION_TARGET_PROFILE");
  const renamed = {
    ...b,
    manifest: { ...b.manifest, schemaVersion: "product-bundle.v5" as const },
    checksum: "1".repeat(64),
  };
  expect(() => compareChapterMigrationCandidate(b, renamed, s)).toThrow("CHAPTER_MIGRATION_TARGET_ARTICLE");
});

// This group isolates the identity comparator. The real staging boundary ALSO
// requires trusted archive admission, never this constructed comparison fixture.
test("identity comparator admits the exact pair only and detects removed cards, bad references and tampered provenance", async () => {
  const { createHash } = await import("node:crypto");
  const digest = (value: unknown) => createHash("sha256").update(serialize(value)).digest("hex");
  const { b, s } = ma3(),
    oldA = b.products.find((p) => p.productType === "article")!,
    oldD = b.products.find((p) => p.productType === "diktat")!;
  const a = { ...oldA, schemaVersion: "article.v5", version: 9 };
  const gh = (p: typeof a | typeof oldD) => {
    const { generationHash: _ignore, ...content } = p;
    return digest(content);
  };
  a.generationHash = gh(a);
  const d = {
    ...oldD,
    schemaVersion: "diktat.v4",
    version: 2,
    sourceArticleId: a.id,
    sourceArticleVersion: a.version,
    sourceArticleHash: a.generationHash,
  };
  d.generationHash = gh(d);
  const candidate = {
    ...b,
    checksum: "1".repeat(64),
    manifest: { ...b.manifest, schemaVersion: "product-bundle.v5" as const },
    products: [a, d, ...b.products.filter((p) => p !== oldA && p !== oldD)],
    dependencies: b.dependencies.map((e) =>
      e.downstreamEntityId === d.id
        ? {
            ...e,
            upstreamVersion: a.version,
            upstreamHash: a.generationHash,
            downstreamVersion: d.version,
            downstreamHash: d.generationHash,
          }
        : e,
    ),
  };
  expect(compareChapterMigrationCandidate(b, candidate, s)).toMatchObject({
    candidateChecksum: candidate.checksum,
    publicationAuthorized: false,
  });
  const card = candidate.products.find((p) => p.productType === "flashcard")!;
  expect(() =>
    compareChapterMigrationCandidate(b, { ...candidate, products: candidate.products.filter((p) => p !== card) }, s),
  ).toThrow("TARGET_INVENTORY");
  expect(() =>
    compareChapterMigrationCandidate(
      b,
      { ...candidate, products: candidate.products.map((p) => (p === card ? { ...card, front: "Moved" } : p)) },
      s,
    ),
  ).toThrow("TARGET_PROTECTED_PRODUCT_CHANGED");
  expect(() =>
    compareChapterMigrationCandidate(b, { ...candidate, dependencies: candidate.dependencies.slice(0, -1) }, s),
  ).toThrow("TARGET_PROTECTED_PIN_CHANGED");
  expect(() =>
    compareChapterMigrationCandidate(
      b,
      {
        ...candidate,
        dependencies: candidate.dependencies.map((e) =>
          e.downstreamEntityId === d.id ? { ...e, upstreamVersion: 1 } : e,
        ),
      },
      s,
    ),
  ).toThrow("TARGET_ARTICLE_PIN");
  expect(() =>
    compareChapterMigrationCandidate(
      b,
      { ...candidate, products: candidate.products.map((p) => (p === a ? { ...a, sourceHash: "0".repeat(64) } : p)) },
      s,
    ),
  ).toThrow("TARGET_PROVENANCE");
});
