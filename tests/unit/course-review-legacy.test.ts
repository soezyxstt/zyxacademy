import { describe, expect, test, mock } from "bun:test";

mock.module("server-only", () => ({}));

const { resolveFirstLegacyBundleTarget, resolveLegacyBundleTarget } = await import(
  "@/app/(admin)/admin/(academic)/courses/[slug]/review/legacy-redirect"
);

describe("resolveLegacyBundleTarget", () => {
  test("maps product entities through the versioned persisted id", () => {
    expect(resolveLegacyBundleTarget("article", "art-1", 1, "bundle-1")).toEqual({
      kind: "article",
      itemId: "art-1",
    });
    expect(resolveLegacyBundleTarget("article", "art-1", 2, "bundle-1")).toEqual({
      kind: "article",
      itemId: "art-1:v2",
    });
    expect(resolveLegacyBundleTarget("diktat", "dik-1", 3, "bundle-1")).toEqual({
      kind: "diktat",
      itemId: "dik-1:v3",
    });
    expect(resolveLegacyBundleTarget("flashcard_set", "set-1", 2, "bundle-1")).toEqual({
      kind: "flashcard",
      itemId: "set-1:v2",
    });
  });

  test("keeps idea ids raw regardless of version", () => {
    expect(resolveLegacyBundleTarget("idea", "idea-1", 1, "bundle-1")).toEqual({
      kind: "idea",
      itemId: "idea-1",
    });
    expect(resolveLegacyBundleTarget("idea", "idea-1", 4, "bundle-1")).toEqual({
      kind: "idea",
      itemId: "idea-1",
    });
  });

  test("solutions use the bundle id as the item", () => {
    expect(resolveLegacyBundleTarget("solution_collection", "sol-1", 2, "bundle-9")).toEqual({
      kind: "solution",
      itemId: "bundle-9",
    });
    expect(resolveLegacyBundleTarget("solution", "sol-1", 1, "bundle-9")).toEqual({
      kind: "solution",
      itemId: "bundle-9",
    });
  });

  test("unmappable entity types return null", () => {
    expect(resolveLegacyBundleTarget("assessment_blueprint", "bp-1", 1, "bundle-1")).toBeNull();
    expect(resolveLegacyBundleTarget("dependency", "dep-1", 1, "bundle-1")).toBeNull();
    expect(resolveLegacyBundleTarget("unknown", "x-1", 1, "bundle-1")).toBeNull();
  });
});

describe("resolveFirstLegacyBundleTarget", () => {
  test("first mappable item wins and unmappable types are skipped", () => {
    expect(
      resolveFirstLegacyBundleTarget(
        [
          { entityType: "dependency", entityId: "dep-1", entityVersion: 1 },
          { entityType: "diktat", entityId: "dik-1", entityVersion: 2 },
          { entityType: "article", entityId: "art-1", entityVersion: 1 },
        ],
        "bundle-1",
      ),
    ).toEqual({ kind: "diktat", itemId: "dik-1:v2" });
  });

  test("returns null when no item is mappable", () => {
    expect(resolveFirstLegacyBundleTarget([], "bundle-1")).toBeNull();
    expect(
      resolveFirstLegacyBundleTarget([{ entityType: "unknown", entityId: "x-1", entityVersion: 1 }], "bundle-1"),
    ).toBeNull();
  });
});
