import { expect, test } from "bun:test";
import { ASSESSMENT_NOTIFICATION_CHECKPOINT_MS, decideAssessmentPublication, isImmediatelyPublished, isQuizImmediatelyPublished, scheduledAssessmentOpening } from "@/lib/notifications/publication-policy";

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

test("scheduled work is bound to a new and reachable opening", () => {
  const now = new Date("2026-11-29T08:00:00Z");
  const openAt = new Date("2026-11-30T08:00:00Z");
  const scheduled = { status: "published", openAt };
  expect(scheduledAssessmentOpening("tryout", scheduled, now)).toBe(openAt.getTime());
  expect(scheduledAssessmentOpening("quiz", { ...scheduled, manualStatus: "scheduled" }, now)).toBe(openAt.getTime());
  expect(scheduledAssessmentOpening("quiz", { ...scheduled, manualStatus: "open" }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, status: "draft" }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, closeAt: openAt }, now)).toBeNull();
  expect(scheduledAssessmentOpening("tryout", { ...scheduled, openAt: new Date("2027-01-01") }, now)).toBe(Date.parse("2027-01-01"));
});

test("long schedules advance through stable checkpoints without sending until the exact current opening", () => {
  const now = Date.parse("2026-11-29T08:00:00Z");
  const opening = now + 61 * 86_400_000;
  const record = { status: "published", openAt: new Date(opening), manualStatus: "scheduled" };
  const initial = decideAssessmentPublication("quiz", record, new Date(now));
  expect(initial).toEqual({ action: "schedule", opening, checkpoint: opening - 2 * ASSESSMENT_NOTIFICATION_CHECKPOINT_MS });
  if (initial.action !== "schedule") throw new Error("expected checkpoint");
  expect(decideAssessmentPublication("quiz", record, new Date(now + 10))).toEqual(initial);
  expect(decideAssessmentPublication("quiz", record, new Date(initial.checkpoint), opening))
    .toEqual({ action: "schedule", opening, checkpoint: opening - ASSESSMENT_NOTIFICATION_CHECKPOINT_MS });
  expect(decideAssessmentPublication("quiz", record, new Date(opening - 1), opening))
    .toEqual({ action: "schedule", opening, checkpoint: opening });
  expect(decideAssessmentPublication("quiz", record, new Date(opening), opening)).toEqual({ action: "send" });
  expect(decideAssessmentPublication("quiz", { ...record, openAt: new Date(opening + 60_000) }, new Date(opening), opening)).toEqual({ action: "skip" });
  expect(decideAssessmentPublication("quiz", { ...record, manualStatus: "closed" }, new Date(opening), opening)).toEqual({ action: "skip" });
  expect(decideAssessmentPublication("quiz", { ...record, status: "draft" }, new Date(opening), opening)).toEqual({ action: "skip" });
  expect(decideAssessmentPublication("quiz", { ...record, manualStatus: "open" }, new Date(opening - 1), opening)).toEqual({ action: "skip" });
});
