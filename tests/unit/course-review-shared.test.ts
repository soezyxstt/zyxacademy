import { describe, expect, test } from "bun:test";
import {
  courseReviewStatusBucket,
  matchesCourseReviewStatusFilter,
  parseCourseReviewStatusFilter,
  resolveCourseReviewKind,
} from "@/lib/admin/course-review-shared";

describe("resolveCourseReviewKind", () => {
  test("valid kind wins over tab and section values", () => {
    expect(resolveCourseReviewKind("diktat", "idea")).toBe("diktat");
    expect(resolveCourseReviewKind("solution", "product")).toBe("solution");
    expect(resolveCourseReviewKind("flashcard", null)).toBe("flashcard");
  });

  test("legacy tab values map onto direct kinds", () => {
    expect(resolveCourseReviewKind(null, "idea")).toBe("idea");
    expect(resolveCourseReviewKind(null, "product")).toBe("article");
    expect(resolveCourseReviewKind(undefined, "product")).toBe("article");
    expect(resolveCourseReviewKind("bogus", "product")).toBe("article");
  });

  test("section values fall back to idea when kind and tab do not map", () => {
    expect(resolveCourseReviewKind(null, "tulis")).toBe("idea");
    expect(resolveCourseReviewKind(null, null)).toBe("idea");
    expect(resolveCourseReviewKind("", undefined)).toBe("idea");
  });
});

describe("parseCourseReviewStatusFilter", () => {
  test("keeps explicit filters", () => {
    expect(parseCourseReviewStatusFilter("all")).toBe("all");
    expect(parseCourseReviewStatusFilter("draft")).toBe("draft");
    expect(parseCourseReviewStatusFilter("published")).toBe("published");
    expect(parseCourseReviewStatusFilter("withdrawn")).toBe("withdrawn");
  });

  test("defaults review and unknown values to the review bucket", () => {
    expect(parseCourseReviewStatusFilter("review")).toBe("review");
    expect(parseCourseReviewStatusFilter(null)).toBe("review");
    expect(parseCourseReviewStatusFilter(undefined)).toBe("review");
    expect(parseCourseReviewStatusFilter("in_review")).toBe("review");
  });
});

describe("courseReviewStatusBucket", () => {
  test("maps every kind status into review, published, or withdrawn", () => {
    expect(courseReviewStatusBucket("draft")).toBe("review");
    expect(courseReviewStatusBucket("in_review")).toBe("review");
    expect(courseReviewStatusBucket("needs_review")).toBe("review");
    expect(courseReviewStatusBucket("published")).toBe("published");
    expect(courseReviewStatusBucket("withdrawn")).toBe("withdrawn");
    expect(courseReviewStatusBucket("retired")).toBe("withdrawn");
    expect(courseReviewStatusBucket("superseded")).toBe("withdrawn");
  });
});

describe("matchesCourseReviewStatusFilter", () => {
  test("all matches every status", () => {
    for (const status of ["draft", "in_review", "needs_review", "published", "withdrawn", "retired", "superseded"]) {
      expect(matchesCourseReviewStatusFilter(status, "all")).toBe(true);
    }
  });

  test("review matches only the review bucket", () => {
    expect(matchesCourseReviewStatusFilter("draft", "review")).toBe(true);
    expect(matchesCourseReviewStatusFilter("in_review", "review")).toBe(true);
    expect(matchesCourseReviewStatusFilter("needs_review", "review")).toBe(true);
    expect(matchesCourseReviewStatusFilter("published", "review")).toBe(false);
    expect(matchesCourseReviewStatusFilter("withdrawn", "review")).toBe(false);
    expect(matchesCourseReviewStatusFilter("retired", "review")).toBe(false);
    expect(matchesCourseReviewStatusFilter("superseded", "review")).toBe(false);
  });

  test("published, withdrawn, and draft filters match their statuses", () => {
    expect(matchesCourseReviewStatusFilter("published", "published")).toBe(true);
    expect(matchesCourseReviewStatusFilter("draft", "published")).toBe(false);
    expect(matchesCourseReviewStatusFilter("withdrawn", "withdrawn")).toBe(true);
    expect(matchesCourseReviewStatusFilter("retired", "withdrawn")).toBe(true);
    expect(matchesCourseReviewStatusFilter("superseded", "withdrawn")).toBe(true);
    expect(matchesCourseReviewStatusFilter("draft", "withdrawn")).toBe(false);
    expect(matchesCourseReviewStatusFilter("draft", "draft")).toBe(true);
    expect(matchesCourseReviewStatusFilter("in_review", "draft")).toBe(false);
    expect(matchesCourseReviewStatusFilter("needs_review", "draft")).toBe(false);
  });
});
