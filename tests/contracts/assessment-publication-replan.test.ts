import { expect, test } from "bun:test";
import { shouldReplanAssessmentPublication } from "@/lib/notifications/publication-replan";
import { decideAssessmentPublication } from "@/lib/notifications/publication-policy";

const first = new Date("2027-02-01T09:00:00Z");
const second = new Date("2027-03-03T09:00:00Z");
const original = { status: "published", openAt: first, closeAt: null, manualStatus: "scheduled" };

test("a post-publish edit requeues the new opening, and the stale checkpoint cannot notify", () => {
  const patch = { openAt: second };
  const rescheduled = { ...original, ...patch };
  for (const kind of ["quiz", "tryout"] as const) {
    expect(shouldReplanAssessmentPublication(original, patch)).toBe(true);
    expect(decideAssessmentPublication(kind, rescheduled, first, first.getTime())).toEqual({ action: "skip" });
    expect(decideAssessmentPublication(kind, rescheduled, first)).toMatchObject({ action: "schedule", opening: second.getTime() });
  }
});

test("first publish, removal of deadline and manual open replan; no-op edits and draft do not", () => {
  expect(shouldReplanAssessmentPublication(null, original)).toBe(true);
  expect(shouldReplanAssessmentPublication({ status: "draft" }, original)).toBe(true);
  expect(shouldReplanAssessmentPublication({ ...original, closeAt: second }, { closeAt: null })).toBe(true);
  expect(shouldReplanAssessmentPublication({ ...original, manualStatus: "closed" }, { manualStatus: "open" })).toBe(true);
  expect(shouldReplanAssessmentPublication(original, { openAt: new Date(first), closeAt: null, manualStatus: "scheduled" })).toBe(false);
  expect(shouldReplanAssessmentPublication(original, {})).toBe(false);
  expect(shouldReplanAssessmentPublication(original, { status: "draft", openAt: second })).toBe(false);
});
