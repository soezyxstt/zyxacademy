import { lookupReadingTerm, readingTermReviewPath } from "../../apps/mobile-native/features/student/courses/reading-term";
import { expect, test } from "bun:test";
import { bindStudentRequest } from "../../apps/mobile-native/features/student/transport";
import type { StudentRequest } from "../../apps/mobile-native/features/student/contracts";
import { OnlineReadingError, readOnlineMaterial } from "../../apps/mobile-native/features/student/courses/online-reading";
import { readingLearning, readingStudySections, resumeReadingSection } from "../../apps/mobile-native/features/student/courses/reading-learning";
import { buildReadingContentHtml } from "../../apps/mobile-native/offline/reading-document";

const target = { courseId: "course", materialId: "material", kind: "article" as const, section: "one" };
const source = "/api/courses/course/articles/material/source-figures/figure";
const revision = "b".repeat(64);
const article = {
  courseId: target.courseId, id: target.materialId, title: "Canonical lesson", chapterId: "chapter", version: 4,
  sections: [{ id: "section", slug: "one", title: "Part one", blocks: [
    { id: "block", blockType: "explanation", content: `Lire $x^2$.\n\n![Figure](${source})` },
  ] }],
};
const data = { id: target.materialId, courseId: target.courseId, kind: "article", title: article.title, revision, data: article, assets: [source] };
const controller = () => new AbortController();

test("online reading follows the Student-bound transport into the same local renderer", async () => {
  const signal = controller().signal;
  const seen: URL[] = [];
  let disposed = 0;
  const request = bindStudentRequest({ origin: "https://student.example", userId: "student", role: "student", locale: "en" }, async (path, init) => {
    expect(path.startsWith("/api/native/student/reading?")).toBe(true);
    expect(new Headers(init?.headers).get("x-student-id")).toBe("student");
    expect(init?.signal).toBe(signal);
    expect(init?.cache).toBe("no-store");
    expect(init?.redirect).toBe("error");
    const url = new URL(path, "https://student.example");
    seen.push(url);
    return Object.assign(url.searchParams.has("asset")
      ? new Response(Uint8Array.of(31, 32, 33), { headers: { "Content-Type": "image/png" } })
      : Response.json(data), { dispose: () => { disposed++; } });
  });
  const loaded = await readOnlineMaterial(request, target, "en", signal);
  expect(seen).toHaveLength(2);
  expect(seen[1].searchParams.get("asset")).toBe(source);
  expect(seen[1].searchParams.get("revision")).toBe(revision);
  expect(disposed).toBe(2);
  const html = buildReadingContentHtml(loaded, "", "light")!;
  expect(html).toContain('<img src="data:image/png;base64,HyAh"');
  expect(html).toContain("<math");
  expect(html).toContain("Part one");
  expect(html).not.toContain("api/courses");
});

test("canonical Diktat markdown is read without using the PDF download capability", async () => {
  const response = { ...data, kind: "diktat", assets: [],
    data: { ...article, kind: "article", docCategory: "diktat", contentVersion: 2, body: "Diktat teorema" } };
  const content = await readOnlineMaterial(async () => Response.json(response), { ...target, kind: "diktat" }, "id", controller().signal);
  expect(buildReadingContentHtml(content, "", "light")).toContain("Diktat teorema");
});

test("Article progress resumes its newest section and sends formative responses only to the bound revision", async () => {
  const requested: unknown[] = [];
  const visits = [
    { id: "first", slug: "awal" },
    { id: "recent", slug: "akhir" },
  ];
  const recent = { maxReadPercent: 55, completed: false, timeSpentSeconds: 20, lastReadAt: "2026-11-26T09:00:00.000Z" };
  const request: StudentRequest = async (url, init) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    requested.push(body ?? url);
    if (!body) return Response.json({ articleId: target.materialId, articleVersion: 4, sectionProgress: { recent } });
    if (body.action === "evaluate") return Response.json({ ok: true, result: { verdict: "correct", canRetry: true, revealAllowed: true, feedback: "Tepat." } });
    if (body.action === "reveal") return new Response(null, { status: 409 });
    return Response.json({ success: true, articleId: target.materialId, articleVersion: 4, sectionId: "wrong-section", ...recent, completedAt: null });
  };
  const content = { kind: "article" as const, locale: "id" as const, data: article, title: article.title,
    structured: true, revision, resolveImage: () => undefined };
  const study = readingLearning(request, target.courseId, content);
  const signal = controller().signal;
  const progress = await study.progress(signal);
  expect(resumeReadingSection(progress, visits)).toEqual(visits[1]);
  expect(resumeReadingSection(progress, visits, "awal")).toEqual(visits[0]);
  await expect(study.save({ sectionId: "recent", timeSpentSeconds: 0, percent: 100 }, signal)).rejects.toMatchObject({ status: 502 });
  expect((await study.evaluate("recent", "block", { kind: "numeric", value: "2,4" }, signal)).result.feedback).toBe("Tepat.");
  await expect(study.reveal("recent", "block", signal)).rejects.toMatchObject({ status: 409 });
  expect(requested[2]).toMatchObject({ courseId: target.courseId, materialId: target.materialId, revision, action: "evaluate", sectionId: "recent",
    blockId: "block", response: { kind: "numeric", value: "2,4" } });
});

test("the study controls accept only the public formative projection", async () => {
  const valid = { id: "q", blockType: "retrieval_close", title: "Cek", content: "Pertanyaan",
    formativeCheck: { checkKind: "multiple_choice", evaluationMode: "choice", answer: "private",
      options: [{ id: "choice-a", text: "An authored English choice", isCorrect: true }] } };
  const content = await readOnlineMaterial(async () => Response.json({
    ...data, structured: true, assets: [], data: { ...article, sections: [{ ...article.sections[0], blocks: [
      valid, { ...valid, id: "invalid", formativeCheck: { checkKind: "missing" } },
    ] }] },
  }), target, "en", controller().signal);
  expect(readingStudySections(content)[0].checks).toEqual([{ id: "q", title: "Cek", content: "Pertanyaan",
    formativeCheck: { checkKind: "multiple_choice", evaluationMode: "choice", options: [{ id: "choice-a", text: "An authored English choice" }] },
  }]);
});

test("formative controls receive localized server errors from the enrolled Student transport", async () => {
  const feedback = "The response type does not match this knowledge check.";
  const origin = "https://student.example";
  let disposed = 0;
  const request = bindStudentRequest({ origin, userId: "student", role: "student", locale: "en" }, async (_, init) => {
    expect(new Headers(init?.headers).get("accept-language")).toBe("en");
    const { action } = JSON.parse(String(init?.body));
    return Object.assign(Response.json({ error: action === "evaluate" ? feedback : "LEARNING_UNAVAILABLE" }, { status: 422 }),
      { dispose: () => { disposed++; } });
  });
  const study = readingLearning(request, target.courseId, {
    kind: "article", locale: "en", data: article, title: article.title, structured: true, revision, resolveImage: () => undefined,
  });
  const { signal } = new AbortController();
  await expect(study.evaluate("section", "q", { kind: "choice", optionId: "choice-a" }, signal)).rejects.toMatchObject({ status: 422, feedback });
  await expect(study.reveal("section", "q", signal)).rejects.toMatchObject({ status: 422, feedback: undefined });
  expect(disposed).toBe(2);
});

test("resource mismatch and authorization errors never expose a partially loaded document", async () => {
  let count = 0;
  const mismatched: StudentRequest = async () => { count++; return Response.json({ ...data, courseId: "other" }); };
  await expect(readOnlineMaterial(mismatched, target, "id", controller().signal)).rejects.toMatchObject({ status: 502 });
  expect(count).toBe(1);
  const forbidden: StudentRequest = async path => path.includes("asset=") ? new Response(null, { status: 403 }) : Response.json(data);
  await expect(readOnlineMaterial(forbidden, target, "id", controller().signal)).rejects.toMatchObject({ status: 403 });
  const changed: StudentRequest = async path => path.includes("asset=") ? new Response(null, { status: 409 }) : Response.json(data);
  await expect(readOnlineMaterial(changed, target, "id", controller().signal)).rejects.toMatchObject({ status: 409 });
});

test("asset failures leave the authored image fallback, while aborted reads return no content", async () => {
  const request: StudentRequest = async path => path.includes("asset=") ? new Response(null, { status: 503 }) : Response.json(data);
  const content = await readOnlineMaterial(request, target, "en", controller().signal);
  const html = buildReadingContentHtml(content, "", "light")!;
  expect(html).toContain("offline-img-fallback");
  expect(html).not.toContain("<img");
  const cancel = controller();
  cancel.abort();
  await expect(readOnlineMaterial(request, target, "en", cancel.signal)).rejects.not.toBeInstanceOf(OnlineReadingError);
});

test("the normal document and PKA routes retain the protected modal gate", async () => {
  const app = await Bun.file("apps/mobile-native/routing/ProductRoute.tsx").text();
  const template = await Bun.file("scripts/native-readiness/product/ProductRoute.tsx.in").text();
  const reader = await Bun.file("apps/mobile-native/features/student/courses/OnlineReading.tsx").text();
  for (const owner of [app, template]) {
    expect(owner).toContain('pattern === "/courses/[id]/material/[materialId]" || pattern === "/courses/tutorial-pka/material/[materialId]"');
    expect(owner).toContain("enabled={studentAssessment || studentReading || personalAccount}");
  }
  expect(reader).toContain("visible={open && !suspended}");
  expect(reader).toContain("return () => ctrl.abort()");
  expect(reader).not.toContain("reading-store");
});

test("reader term lookup sends only the selected text with its course and reading revision", async () => {
  const target = { courseId: "course", materialId: "diktat", revision: "b".repeat(64), selection: "Magnetic flux" };
  const origin = "https://academy.test";
  const { signal } = new AbortController();
  const request = async (path: string, init?: RequestInit) => {
    expect(path).toBe("/api/native/student/reading");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("origin")).toBe(origin);
    expect(init?.signal).toBe(signal);
    expect(JSON.parse(String(init?.body))).toEqual(target);
    return Response.json({ concept: null });
  };
  expect(await lookupReadingTerm(request, target, origin, signal)).toBeNull();
  expect(readingTermReviewPath("course", "/courses/course/material/reading")).toBe("/courses/course/material/reading");
  for (const path of ["/courses/other/material/private", "//external.test", "/courses/course/material/%2fexternal", "/courses/course/material/.."]) {
    expect(readingTermReviewPath("course", path)).toBe("/courses/course");
  }
});

test("online native migration resumes outstanding work but never overrides an explicit inherited section anchor", () => {
  const inherited = { maxReadPercent: 100, timeSpentSeconds: 180, completed: true, relation: "unchanged" as const };
  const current = { maxReadPercent: 15, timeSpentSeconds: 8, completed: false, lastReadAt: "2026-11-30T09:00:00.000Z" };
  const state = { articleId:"article:v2",articleVersion:2,sectionProgress:{changed:current},
    history:{sourceVersion:1,completedSections:2,unchangedCompletedSections:1,sections:{same:inherited,changed:{...inherited,relation:"historic" as const}}} };
  const sections=[{id:"same",slug:"lama"},{id:"changed",slug:"baru"},{id:"new",slug:"belum"}];
  expect(resumeReadingSection(state,sections)?.id).toBe("changed");
  expect(resumeReadingSection(state,sections,"lama")?.id).toBe("same");
  expect(resumeReadingSection(state,sections,"belum")?.id).toBe("new");
  expect(state.sectionProgress).toEqual({changed:current});
});
