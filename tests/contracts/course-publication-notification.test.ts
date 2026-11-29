import { expect, test } from "bun:test";
import { isImmediatelyPublished, isQuizImmediatelyPublished, scheduledAssessmentOpening } from "@/lib/notifications/publication-policy";

test("only available published content passes the notification gate", () => {
  const now = new Date("2026-11-29T08:00:00Z");
  const future = new Date("2026-11-29T09:00:00Z");
  const past = new Date("2026-11-29T07:00:00Z");
  expect(isImmediatelyPublished({ status: "draft" }, now)).toBe(false);
  expect(isImmediatelyPublished({ status: "published", openAt: future }, now)).toBe(false);
  expect(isImmediatelyPublished({ status: "published", closeAt: past }, now)).toBe(false);
  expect(isQuizImmediatelyPublished({ status: "published", manualStatus: "closed" }, now)).toBe(false);
  expect(isImmediatelyPublished({ status: "published", openAt: past, closeAt: future }, now)).toBe(true);
  expect(isQuizImmediatelyPublished({ status: "published", manualStatus: "open", openAt: future }, now)).toBe(true);
  expect(isQuizImmediatelyPublished({ status: "published", manualStatus: "scheduled" }, now)).toBe(true);
});

test("scheduled work is bound to a new and reachable opening within Cloud Tasks limits", () => {
  const now = new Date("2026-11-29T08:00:00Z");
  const openAt = new Date("2026-11-30T08:00:00Z");
  const scheduled = { status: "published", openAt };
  expect(scheduledAssessmentOpening("tryout", scheduled, now)).toBe(openAt.getTime());
  expect(scheduledAssessmentOpening("quiz", { ...scheduled, manualStatus: "scheduled" }, now)).toBe(openAt.getTime());
  expect(scheduledAssessmentOpening("quiz", { ...scheduled, manualStatus: "open" }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, status: "draft" }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, closeAt: openAt }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, openAt: new Date("2027-01-01") }, now)).toBeNull();
});
