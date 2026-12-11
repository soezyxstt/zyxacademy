import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { operationsCatalog } from "../../lib/admin-mcp/operations-catalog";

// Consolidated source guards demoted from deleted pure-grep contracts.
// Each assertion preserves the exact invariant text of its origin file;
// presentation, routing, and locale-copy assertions were deleted outright
// (covered by typecheck, i18n:check, or the filesystem).

const source = (path: string) => readFileSync(path, "utf8");

describe("source guards: admin authentication", () => {
  test("retired browser manual APIs return authenticated 410 responses", () => {
    for (const apiPath of [
      "app/api/admin/authoring-context/route.ts",
      "app/api/admin/authoring-context/[id]/route.ts",
      "app/api/admin/authoring-jobs/route.ts",
    ]) {
      const apiContent = source(apiPath);
      expect(apiContent).toContain("hasPeran(session.user.id, \"admin\")");
      expect(apiContent).toContain("{ status: 410 }");
      expect(apiContent).toContain("BROWSER_MANUAL_AUTHORING_RETIRED");
      expect(apiContent).toContain("/admin/courses");
    }
  });

  test("courses page maintains assertAdmin guard", () => {
    expect(source("app/(admin)/admin/(academic)/courses/(index)/page.tsx")).toContain("await assertAdmin()");
  });

  test("all direct course management pages require admin", () => {
    const courseRoot = "app/(admin)/admin/(academic)/courses/[slug]";
    for (const path of [
      "(index)/page.tsx",
      "bab/page.tsx",
      "documents/(index)/page.tsx",
      "quizzes/(index)/page.tsx",
      "questions/page.tsx",
      "flashcards/page.tsx",
      "results/page.tsx",
      "settings/page.tsx",
    ]) {
      expect(source(`${courseRoot}/${path}`)).toContain("assertAdmin");
    }
  });

  test("course root renders overview tab and bundle review routes redirect into entity workspace", () => {
    const courseRoot = "app/(admin)/admin/(academic)/courses/[slug]";
    const page = source(`${courseRoot}/(index)/page.tsx`);
    expect(page).toContain("<CourseOverviewTab");
    expect(page).not.toContain("<ChaptersTab");
    expect(page).not.toContain("CourseDetailClient");
    expect(page).not.toContain("<Tabs");
    expect(existsSync("components/admin/course-detail/course-detail-client.tsx")).toBe(false);
    expect(source(`${courseRoot}/bab/page.tsx`)).toContain("<ChaptersTab");
    expect(source("components/admin-sidebar.tsx")).toContain("buildAdminCourseSidebarGroups");
    expect(source("components/navigation/admin/admin-nav-model.ts")).toContain('assess: ["quizzes", "tryouts", "questions", "analytics"]');
    const ideaPage = source(`${courseRoot}/review/idea/[bundleId]/page.tsx`);
    const productPage = source(`${courseRoot}/review/product/[bundleId]/page.tsx`);
    expect(ideaPage).toContain("resolveLegacyBundleReviewHref");
    expect(productPage).toContain("resolveLegacyBundleReviewHref");
    expect(ideaPage).not.toContain("MaterialWorkspace");
    expect(productPage).not.toContain("MaterialWorkspace");
  });

  test("course workspace flashcards route and actions require admin", () => {
    expect(source("app/(admin)/admin/(academic)/courses/[slug]/flashcards/page.tsx")).toContain("assertAdmin");
    expect(source("app/(admin)/admin/(academic)/courses/flashcard-actions.ts")).toContain("await assertAdmin()");
  });

  test("admin document preview authenticates before rendering", () => {
    const page = source("app/(admin)/admin/(academic)/courses/[slug]/documents/[materialId]/page.tsx");
    expect(page).toContain("await assertAdmin()");
    expect(page).toContain("resolveCourseIdentity(slug)");
    expect(page).toContain("getAdminCourseMaterialPreview(identity, materialId)");
    expect(page).toContain("if (!preview) notFound()");
  });

  test("idea bundle discard and withdraw routes require admin", () => {
    const detailRoute = source("app/api/admin/bundles/idea/[id]/route.ts");
    const withdrawRoute = source("app/api/admin/bundles/idea/[id]/withdraw/route.ts");
    expect(detailRoute.slice(detailRoute.indexOf("export async function DELETE"))).toContain("await assertAdmin()");
    expect(withdrawRoute).toContain("await assertAdmin()");
    expect(withdrawRoute).not.toContain('session.user.role !== "admin"');
  });

  test("demo course selection is admin guarded", () => {
    expect(source("app/(admin)/admin/(academic)/courses/actions.ts")).toContain("await assertAdmin()");
  });
});

describe("source guards: course and content access predicates", () => {
  test("tryout authoring stays course scoped and published only", () => {
    const policy = source("lib/tutor/tryout-authoring.ts");
    expect(policy).toContain("inArray(aiQuestionBank.courseId, courseIds)");
    expect(policy).toContain('eq(aiQuestionBank.reviewStatus, "published")');
    expect(source("app/(admin)/admin/(academic)/courses/[slug]/tryouts/page.tsx")).toContain("await assertAdmin()");
  });

  test("admin material preview loader scopes by compatible course ids", () => {
    const loader = source("lib/admin/course-material-preview.ts");
    expect(loader).toContain("inArray(courseMaterials.courseId, compatibleIds)");
    expect(loader).toContain("getCanonicalPublishedArticle(canonicalCourseId, materialId)");
  });

  test("tutor learning actions return only active, published assets", () => {
    const actions = source("app/actions/tutor-extra.ts");
    expect(actions).not.toContain("f-mock-");
    expect(actions).not.toContain("q-mock-");
    expect(actions).toContain('eq(flashcards.status, "active")');
    expect(actions).toContain('eq(flashcardSets.status, "published")');
    expect(actions).toContain("eq(flashcardSets.isStale, false)");
    expect(actions).toContain('eq(aiQuestionBank.reviewStatus, "published")');
    expect(actions).toContain("eq(aiQuestionBank.isStale, false)");
    expect(actions).not.toContain("correctIndices");
    expect(actions).not.toContain("sourceReferenceId");
  });

  test("legacy flashcard writes validate publication and learner scope", () => {
    const actions = source("lib/flashcard-actions.ts");
    expect(actions).toContain("assertReviewInput(grade, responseTimeMs)");
    expect(actions).toContain("eq(flashcardSets.isStale, false)");
    expect(actions).toContain('if (set.status !== "published" || set.isStale)');
    expect(actions).toContain('throw new Error("FLASHCARD_ACCESS_DENIED")');
    const route = source("app/api/student/flashcards/route.ts");
    expect(route).not.toContain("...item.card");
    expect(route).toContain('error?.message === "FLASHCARD_INPUT_INVALID"');
  });

  test("material progress is limited to an exact published website material", () => {
    const repository = source("lib/material-progress.repository.ts");
    expect(repository).toContain("getStudentMaterialAccess");
    expect(repository).toContain('eq(websiteMaterials.status, "published")');
    expect(repository).toContain("eq(websiteMaterials.isStale, false)");
    expect(repository).toContain('throw new Error("MATERIAL_ACCESS_DENIED")');
    expect(repository).toContain('throw new Error("MATERIAL_UPGRADE_REQUIRED")');
  });

  test("canonical read path prefers canonical tables and published products", () => {
    const catalog = source("lib/student/course-catalog.ts");
    expect(catalog).toContain(".from(mataKuliah)");
    expect(catalog).toContain(".from(pendaftaranMurid)");
    const repository = source("lib/articles/structured-repository.ts");
    const progressRoute = source("app/api/student/articles/[articleId]/progress/route.ts");
    expect(repository).not.toContain("isStructuredArticleReaderEnabled");
    expect(progressRoute).not.toContain("isStructuredArticleReaderEnabled");
    expect(repository).toContain("eq(artikel.status, \"published\")");
    expect(repository).toContain("eq(diktatMateri.status, \"published\")");
  });

  test("thumbnail reads bind material to the requested course without DB repair", () => {
    const route = source("app/api/courses/[id]/material/[materialId]/thumbnail/route.ts");
    expect(route).toContain("and(eq(courseMaterials.id, materialId), inArray(courseMaterials.courseId, lookupIds))");
    expect(route).toContain("eq(diktats.id, materialId)");
    expect(route).toContain("inArray(diktats.courseId, lookupIds)");
    expect(route).toContain('eq(diktats.status, "ready")');
    expect(route).not.toContain("db.update");
  });
});

describe("source guards: quiz attempt access and answer redaction", () => {
  const route = () => source("app/api/quiz/attempts/route.ts");
  const scope = () => source("lib/quiz/question-scope.ts");

  test("free quiz attempts bind template to course before attempt creation", () => {
    const attempts = route();
    expect(attempts).toContain("matchesCourseIdentity(template.courseId, courseIdentity)");
    expect(attempts).toContain("Template does not belong to this course");
    const templateLookup = attempts.indexOf(".where(eq(quizTemplates.id, templateId))");
    const courseBinding = attempts.indexOf("const courseIdentity = await resolveCourseIdentity(courseId)");
    const attemptGuard = attempts.indexOf("// Enforce max attempts");
    expect(templateLookup).toBeGreaterThanOrEqual(0);
    expect(courseBinding).toBeGreaterThan(templateLookup);
    expect(courseBinding).toBeLessThan(attemptGuard);
    expect(attempts).toContain("resolveCourseAccess");
    expect(attempts).toContain("const access = await resolveCourseAccess({");
    expect(attempts).toContain("canAccessCourseContent(access, 'quiz', chapterIds)");
    expect(attempts).toContain("template.status !== 'published'");
    expect(attempts).toContain("template.visibility !== 'free'");
    expect(attempts).toContain("freeQuizQuestionScope(access, template.selectionRules)");
    expect(attempts).toContain("eq(studentQuizAttempts.studentId, session.user.id)");
  });

  test("free quiz question scope stays published, active, and fresh", () => {
    const questionScope = scope();
    expect(questionScope).toContain('eq(aiQuestionBank.status, "active")');
    expect(questionScope).toContain('eq(aiQuestionBank.isStale, false)');
    expect(questionScope).toContain("${soal.status} = 'published'");
    expect(questionScope).toContain("${bab.status} = 'active'");
    expect(questionScope).toContain("${knowledgeObjects.status} = 'active'");
    expect(questionScope).toContain("${chapters.status} = 'published'");
  });

  test("quiz staff access is assignment-bound, not a raw session-role bypass", () => {
    const attempts = route();
    expect(attempts).not.toContain("hasAnyPeran");
    expect(attempts).not.toContain("role === 'admin'");
    expect(attempts).not.toContain("role === 'teacher'");
    expect(attempts).toContain("canAccessQuizSnapshots(access, group.map((attempt) => attempt.questionsSnapshot))");
  });

  test("daily quiz client projection carries no answer keys", () => {
    const daily = source("app/api/quiz/daily/route.ts");
    expect(daily).toContain('eq(quizTemplates.status, "published")');
    expect(daily).toContain("const serverQuestions = await selectDailyQuestions");
    expect(daily).toContain("verifyDailyQuestionSetToken");
    expect(daily).toContain("eq(bab.mataKuliahId, access.canonicalCourseId)");
    const clientStart = daily.indexOf("function clientQuestion");
    const clientEnd = daily.indexOf("function isAnswerCorrect", clientStart);
    const clientProjection = daily.slice(clientStart, clientEnd);
    expect(clientProjection).not.toContain("correctIndices");
    expect(clientProjection).not.toContain("acceptableAnswers");
  });

  test("quiz API redacts option objects at the client boundary", () => {
    const attempts = route();
    const clientStart = attempts.indexOf("const clientQuestions");
    const clientEnd = attempts.indexOf("return NextResponse.json(", clientStart);
    const clientBlock = attempts.slice(clientStart, clientEnd);
    expect(clientBlock).toContain("options: publicOptionTexts(q.options)");
    expect(clientBlock).not.toContain("options: q.options");
    expect(attempts).toContain("serializedAttempts.map(stripAnswerMarkers)");
  });

  test("tryout client props carry no answer keys", () => {
    const tryoutPage = source("app/(student)/courses/[id]/tryout/[tryoutId]/page.tsx");
    const tryoutStart = tryoutPage.indexOf("exam = {");
    const tryoutEnd = tryoutPage.indexOf("return (", tryoutStart);
    const tryoutBlock = tryoutPage.slice(tryoutStart, tryoutEnd);
    expect(tryoutBlock).toContain("options: publicOptionTexts(content.options)");
    expect(tryoutBlock).not.toContain("correctIndex");
    expect(tryoutBlock).not.toContain("correctIndices");
    expect(tryoutBlock).not.toContain("acceptableAnswers");
  });

  test("mistake analysis requires an owned completed attempt", () => {
    const tutor = source("app/actions/tutor.ts");
    const start = tutor.indexOf("export async function analyzeMistakeAction");
    const end = tutor.indexOf("export async function buildStudyPlanAction", start);
    const action = tutor.slice(start, end);
    expect(action).toContain("eq(studentQuizAttempts.studentId, user.id)");
    expect(action).toContain('eq(studentQuizAttempts.status, "completed")');
    expect(action).toContain("if (!matchingAttempt) throw new Error(MISTAKE_ATTEMPT_REQUIRED)");
  });

  test("active attempt protection normalizes all course identities", () => {
    const tutor = source("app/actions/tutor.ts");
    const start = tutor.indexOf("const courseIdentity = await resolveCourseIdentity(courseId)");
    const end = tutor.indexOf("const activeAttempt = await db", start);
    const guard = tutor.slice(start, end);
    expect(guard).toContain("courseIdentity.primaryId");
    expect(guard).toContain("courseIdentity.canonicalId");
    expect(guard).toContain("courseIdentity.legacyId");
    expect(guard).toContain("inArray(quizTemplates.courseId, courseScopeIds)");
  });
});

describe("source guards: entitlement and learner-mode gates", () => {
  test("free tier disables advanced Zyra modes", () => {
    const drawer = source("components/course/tutor-drawer-view.tsx");
    expect(drawer).toContain('const advancedModesEnabled = zyraAccessTier !== "free"');
    expect(drawer).toContain("if (!advancedModesEnabled) return;");
    expect(drawer).toContain('caps.imageInput && activeMode === "chat" && advancedModesEnabled');
  });

  test("sign-in redirect preserves the original query", () => {
    expect(source("proxy.ts")).toContain("request.nextUrl.search");
  });

  test("tutor KO asset actions gate access before asset queries", () => {
    const actionSource = source("app/actions/tutor-extra.ts");
    expect(actionSource).toContain("auth.api.getSession");
    expect(actionSource).toContain("resolveCourseAccess");
    expect(actionSource).toContain("canAccessCourseContent");
    for (const actionName of ["getFlashcardsForKOAction", "getQuestionsForKOAction"]) {
      const actionStart = actionSource.indexOf(`export async function ${actionName}`);
      const gate = actionSource.indexOf("const access = await resolveKnowledgeObjectAccess(koId)", actionStart);
      const query = actionSource.indexOf("const list = await db", gate);
      expect(actionStart).toBeGreaterThanOrEqual(0);
      expect(gate).toBeGreaterThan(actionStart);
      expect(query).toBeGreaterThan(gate);
    }
    expect(actionSource).toContain('access.tier === "free"');
    expect(actionSource).toContain('canAccessCourseContent(access, "flashcard", [knowledgeObject.chapterId])');
  });

  test("learner mutations stay gated in admin preview mode", () => {
    const progress = source("hooks/use-material-reading-progress.ts");
    expect(progress).toContain("const enabled = learnerMode && !demo && Boolean(studentId) && currentAccount;");
    expect(progress).toContain('if (!enabled || material.source !== "website_material") return;');
    expect(source("components/course/material-viewer.tsx")).toContain('learnerMode && accessTier !== "free" && ragEnabled && chapterId');
  });
});

describe("source guards: public demo boundaries", () => {
  test("demo resolver only exposes active courses and published first-chapter products", () => {
    const resolver = source("lib/demo/legacy-eligibility.ts");
    expect(resolver).toContain('eq(mataKuliah.status, "active")');
    for (const product of ["artikel", "diktatMateri", "setFlashcard", "flashcard", "soal"]) {
      expect(resolver).toContain(`eq(${product}.status, "published")`);
    }
  });

  test("public demo routes stay noindex", () => {
    expect(source("app/(marketing)/demo/(index)/page.tsx")).toContain("noIndex: true");
    expect(source("app/(marketing)/demo/[view]/page.tsx")).toContain("noIndex: true");
    expect(source("lib/site.ts")).toMatch(/noIndex[\s\S]*index: false[\s\S]*follow: false/);
  });

  test("demo quiz grading stays stateless and token scoped", () => {
    const api = source("app/api/demo/quiz/route.ts");
    expect(api).toContain('"Cache-Control": "no-store"');
    expect(api).not.toContain("db.insert");
    expect(api).toContain("verifyDemoQuestionSetToken");
    expect(api).toContain("expectedQuestionVersions");
    expect(source("app/(marketing)/demo/demo-data.ts")).toContain("timingSafeEqual(actual, wanted)");
  });
});

describe("source guards: bundle lifecycle and server/client boundaries", () => {
  test("idea review and publish require the displayed revision", () => {
    expect(source("app/api/admin/bundles/idea/[id]/review/route.ts")).toContain("expectedRevision: z.string().regex(/^[a-f0-9]{64}$/),");
    expect(source("app/api/admin/bundles/idea/[id]/publish/route.ts")).toContain("expectedRevision: parsed.data.expectedRevision");
    expect(source("app/api/admin/bundles/[kind]/[id]/item-reviews/route.ts")).toContain("expectedRevision: parsed.data.expectedRevision");
  });

  test("idea discard asserts the authoring actor inside a transaction", () => {
    const staging = source("lib/bundle/staging.ts");
    expect(staging).toContain("assertAuthoringActor(tx, input.actorId");
    expect(staging).toContain('.for("update")');
    expect(staging.slice(staging.indexOf("export async function discardIdeaBundleDraft"))).toContain("return db.transaction");
  });

  test("shared tab styles stay server safe", () => {
    const styles = source("components/ui/tab-styles.ts");
    expect(styles).not.toContain('"use client"');
    expect(styles).toContain("tabListClassName");
  });

  test("PageHeader stays a Server Component", () => {
    expect(source("components/page-header.tsx")).not.toMatch(/^["']use client["']/);
    expect(source("components/mobile-sidebar-trigger.tsx")).toMatch(/^["']use client["']/);
  });

  test("date-only primitives live only in lib/date-utils.ts", () => {
    const dateUtils = source("lib/date-utils.ts");
    const shim = source("lib/schedule/calendar-date.ts");
    expect(dateUtils).toContain("export function getCalendarWeekRange");
    expect(dateUtils).toContain("export function calendarDateToJakartaInstant");
    expect(shim).toContain('from "@/lib/date-utils"');
    expect(shim).not.toContain("CALENDAR_DATE_PATTERN");
  });

  test("Zyra launcher interactions stay browser-only in the MCP coverage catalog", () => {
    expect(operationsCatalog.find((entry) => entry.source === "components/course/zyra-launcher.tsx")).toMatchObject({
      actions: ["toggleChat", "preloadDrawer"],
      status: "excluded",
      tools: [],
      reason: expect.stringContaining("inline help in Playground"),
    });
  });
});
