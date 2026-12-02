import { expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readTryoutMode } from "@/lib/asesmen/tryout-archive";

type TestExam = { id: string; courseId: string; title: string; type: "tryout"; status: "published"; settings: unknown; openAt: Date | null; closeAt: Date | null };
const archivedSettings = { reviewOnly: true, showDiscussion: true, maxAttempts: 2, timeLimitMinutes: 90 };
const archive: TestExam = {
  id: "past-exam", courseId: "course", title: "Source exam",
  type: "tryout", status: "published", settings: archivedSettings,
  openAt: null, closeAt: new Date("2001-01-01T00:00:00Z"),
};
const scheduled = new Date("2999-01-01T00:00:00Z");
let exam: TestExam = archive;
let access = true;
let signedIn = true;
let questionReads = 0;
let reviewed = 0;
type ReviewProps = {
  review: { items: Array<{ explanationText?: string }> };
  coaching?: ReactNode;
  leaderboardEligible?: boolean;
  startActionHref?: string;
};
let reviewProps: ReviewProps | undefined;
const identity = "user";

mock.module("@/db/schema", () => ({
  exams: { id: {}, courseId: {}, type: {}, status: {}, title: {} },
  questions: { examId: {}, order: {} },
}));
mock.module("drizzle-orm", () => ({ and: () => ({}), eq: () => ({}), asc: () => ({}) }));
mock.module("@/db", () => ({
  db: { select: () => ({
    from: () => ({ where: () => ({
      limit: async () => [exam],
      orderBy: async () => {
        questionReads++;
        return [{ id: "question", type: "multiple_choice", content: { prompt: "Original prompt", options: ["A", "B"], correctIndex: 1, explanation: "Exact solution" } }];
      },
    }) }),
  }) },
}));
mock.module("next/link", () => ({
  default: ({ children, href, prefetch, ...props }: { children?: ReactNode; href: string; prefetch?: boolean }) =>
    <a href={href} data-prefetch={prefetch === false ? "false" : undefined} {...props}>{children}</a>,
}));
mock.module("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); } }));
mock.module("@/lib/course-utils", () => ({ getCourse: async () => ({ id: "course", legacyId: "course", canonicalId: "course", title: "Course" }) }));
mock.module("@/lib/auth-session", () => ({ getAuthSession: async () => signedIn ? { user: { id: identity } } : null }));
mock.module("@/app/(student)/dashboard/actions", () => ({ checkFullCourseContentAccess: async () => access }));
mock.module("@/lib/asesmen/discussion-access", () => ({ recordAssessmentDiscussionAccess: async () => {
  reviewed++;
  return { openedBeforeCompletion: true };
} }));
mock.module("@/lib/site", () => ({ createMetadata: () => ({}) }));
mock.module("@/components/course/course-page-shell", () => ({ CoursePageShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
mock.module("@/components/course/tryout-form", () => ({ TryoutForm: () => <div data-player="open" /> }));
mock.module("@/components/course/student-submission-review-view", () => ({ StudentSubmissionReviewView: (props: ReviewProps) => {
  reviewProps = props;
  return <section data-review="present">{props.coaching}</section>;
} }));
mock.module("@/components/enrollment-form", () => ({ EnrollmentForm: () => <div data-locked="true" /> }));
mock.module("@/components/ui/reveal", () => ({ Reveal: ({ children }: { children: ReactNode }) => <>{children}</> }));
mock.module("@/components/ui/formatted-date", () => ({ FormattedDate: () => <time>1 Jan</time> }));
mock.module("@/components/i18n/translated-text", () => ({ TranslatedText: ({ messageKey }: { messageKey: string }) => <span>{messageKey}</span> }));
mock.module("@/lib/i18n/server", () => ({ getAppLocale: async () => "id", getTranslations: async () => (key: string) => key }));
mock.module("@/lib/i18n/client", () => ({ useTranslations: () => (key: string) => key }));
mock.module("@/components/student-experience-provider", () => ({ useStudentExperience: () => ({ mode: "full" }) }));
mock.module("@/components/ui/button", () => ({ Button: ({ children, asChild, disabled, className }: { children: ReactNode; asChild?: boolean; disabled?: boolean; className?: string }) =>
  asChild ? <>{children}</> : <button disabled={disabled} className={className}>{children}</button> }));
const { default: Detail } = await import("@/app/(student)/courses/[id]/tryout/[tryoutId]/page");
const { TryoutListClient } = await import("@/app/(student)/courses/[id]/tryout/tryout-list-client");

const card = (item: TestExam & { isPreview?: boolean }, allowed = true) => renderToStaticMarkup(<TryoutListClient courseId="course" hasFullContentAccess={allowed} tryouts={[{ ...item, mode: readTryoutMode(item.settings), questionCount: 13, questions: [] }]} />);
async function detail(item: TestExam, query = {}, allowed = true, authenticated = true) {
  exam = item;
  access = allowed;
  signedIn = authenticated;
  // Clear counters even when the route throws notFound.
  questionReads = reviewed = 0;
  reviewProps = undefined;
  return renderToStaticMarkup(await Detail({ params: Promise.resolve({ id: "course", tryoutId: item.id }), searchParams: Promise.resolve(query) }));
}

test("archive intent comes only from strict persisted booleans", () => {
  expect(readTryoutMode(archivedSettings)).toBe("archive_review");
  expect(readTryoutMode(JSON.stringify(archivedSettings))).toBe("archive_review");
  expect(readTryoutMode({ showDiscussion: true })).toBe("tryout");
  expect(readTryoutMode({ reviewOnly: "true", showDiscussion: true })).toBe("tryout");
  expect(readTryoutMode({ reviewOnly: true, showDiscussion: "true" })).toBe("archive_unavailable");
  expect(readTryoutMode("bad JSON")).toBe("tryout");
  expect(readTryoutMode(null)).toBe("tryout");
});

test("published archive card opens explicit non-prefetched review with question count, no attempts or duration", () => {
  const html = card(archive);
  expect(html).toContain("tryoutList.archiveLabel");
  expect(html).toContain("tryoutList.archiveOpen");
  expect(html).toContain("quizList.questions");
  expect(html).toContain("/courses/course/tryout/past-exam?view=review");
  expect(html).toContain('data-prefetch="false"');
  expect(html).toContain('aria-label="tryoutList.archiveOpenFor"');
  for (const key of ["quizList.closed", "quizList.minutes", "tryoutList.start", "tryoutList.attempts"]) expect(html).not.toContain(key);
});

test("locked or future archive carries no review link, unmarked old and active tryouts keep distinct states", () => {
  const future = card({ ...archive, openAt: scheduled });
  expect(future).toContain("quizList.notOpen");
  expect(future).not.toContain("?view=review");
  const locked = card({ ...archive, isPreview: true }, false);
  expect(locked).toContain("quizList.locked");
  expect(locked).not.toContain("?view=review");
  const disabled = card({ ...archive, settings: { reviewOnly: true, showDiscussion: false } });
  expect(disabled).toContain("tryoutList.archiveUnavailable");
  expect(disabled).not.toContain("?view=review");
  const old = card({ ...archive, title: "Pembahasan UAS", settings: { showDiscussion: true } });
  expect(old).toContain("quizList.closed");
  expect(old).not.toContain("tryoutList.archiveOpen");
  const ordinary = card({ ...archive, closeAt: null, settings: { showDiscussion: true } });
  expect(ordinary).toContain("tryoutList.start");
  expect(ordinary).toContain("tryoutList.attempts");
  expect(ordinary).not.toContain("tryoutList.archiveLabel");
});

test("archive direct and default route open read-only solutions with no player or ranking write", async () => {
  for (const [item, query] of [[archive, { view: "review" }], [{ ...archive, closeAt: null }, {}]] as const) {
    const html = await detail(item, query);
    expect(html).toContain('data-review="present"');
    expect(html).toContain("tryoutTake.archiveDescription");
    expect(html).not.toContain('data-player="open"');
    expect(reviewProps?.review.items[0].explanationText).toBe("Exact solution");
    expect(reviewProps?.leaderboardEligible).toBe(false);
    expect(reviewProps?.startActionHref).toBeUndefined();
    expect(reviewed).toBe(0);
    expect(questionReads).toBe(1);
  }
});

test("archive questions never read before opening, without authenticated full access, or when discussion is disabled", async () => {
  const future = await detail({ ...archive, openAt: scheduled }, { view: "review" });
  expect(future).toContain("tryoutTake.notOpen");
  expect(questionReads).toBe(0);
  const locked = await detail(archive, { view: "review" }, false);
  expect(locked).toContain('data-locked="true"');
  expect(questionReads).toBe(0);
  const noSession = await detail(archive, { view: "review" }, true, false);
  expect(noSession).toContain('data-locked="true"');
  expect(questionReads).toBe(0);
  await expect(detail({ ...archive, settings: { reviewOnly: true, showDiscussion: false } }, { view: "review" })).rejects.toThrow("not-found");
  expect(questionReads).toBe(0);
  expect(reviewed).toBe(0);
});

test("normal closed, open, and requested-review flows retain prior timing, start, and discussion logging", async () => {
  const old = { ...archive, settings: { showDiscussion: true } };
  const closed = await detail(old);
  expect(closed).toContain("tryoutTake.closed");
  expect(closed).toContain('data-prefetch="false"');
  expect(questionReads).toBe(0);
  expect(reviewed).toBe(0);
  const early = await detail({ ...old, openAt: scheduled }, { view: "review" });
  expect(early).toContain("tryoutTake.notOpen");
  expect(questionReads).toBe(0);
  expect(reviewed).toBe(0);
  const active = { ...old, closeAt: null };
  expect(await detail(active)).toContain('data-player="open"');
  expect(reviewed).toBe(0);
  expect(await detail(active, { view: "review" })).toContain('data-review="present"');
  expect(reviewed).toBe(1);
  expect(reviewProps?.startActionHref).toBe("/courses/course/tryout/past-exam");
  expect(await detail(old, { view: "review" })).toContain('data-review="present"');
  expect(reviewed).toBe(1);
  expect(reviewProps?.startActionHref).toBeUndefined();
});
