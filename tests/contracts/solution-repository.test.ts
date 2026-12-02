import { expect, mock, test } from "bun:test";
import { solutionCollectionFixture } from "@/app/visual-fixtures/solution-collection/fixture";
import * as coursePolicy from "@/lib/student/course-access";

let permitted = true;
let chapter = solutionCollectionFixture.chapter.id;
let content: unknown = solutionCollectionFixture;
let selects = 0;
let translations: { en: { title: string } } | null = null;
const access = {
  isAuthenticated: true, hasCourseAccess: true, canonicalCourseId: solutionCollectionFixture.course.id,
  legacyCourseId: null, tier: "free", capabilities: { canReadArticle: true },
  scopedChapterIds: [chapter], freeChapterIds: [chapter],
};
mock.module("@/lib/student/course-access", () => ({ ...coursePolicy,
  resolveCourseAccess: async () => ({ ...access, isAuthenticated: permitted, hasCourseAccess: permitted }),
}));
mock.module("@/db", () => ({ db: { select: () => {
  selects++;
  const row = () => ({ id: "stored-collection", productId: solutionCollectionFixture.id, version: 1, title: solutionCollectionFixture.title,
    chapterId: chapter, legacyChapterId: null, content, translations });
  const query: any = { from: () => query, innerJoin: () => query, where: () => query,
    orderBy: async () => [row()], limit: async () => [row()] };
  return query;
} } }));
const { listPublishedSolutionCollections, getPublishedSolutionCollection } = await import("@/lib/solutions/repository");
const input = { courseId: access.canonicalCourseId, userId: "learner", collectionId: "stored-collection" };

test("eligible learners can list and read a canonical chapter without a legacy ID", async () => {
  expect(await listPublishedSolutionCollections(input)).toHaveLength(1);
  expect((await getPublishedSolutionCollection(input))?.collection.id).toBe(solutionCollectionFixture.id);
});
test("denied access never queries content, foreign scope and invalid content fail closed", async () => {
  permitted = false;
  const before = selects;
  expect(await listPublishedSolutionCollections(input)).toEqual([]);
  expect(await getPublishedSolutionCollection(input)).toBeNull();
  expect(selects).toBe(before);
  permitted = true;
  chapter = "foreign-chapter";
  expect(await listPublishedSolutionCollections(input)).toEqual([]);
  expect(await getPublishedSolutionCollection(input)).toBeNull();
  chapter = solutionCollectionFixture.chapter.id;
  content = { ...solutionCollectionFixture, release: "protected_assessment" };
  expect(await getPublishedSolutionCollection(input)).toBeNull();
});

test("English presentation is returned only for the requested, readable published collection", async () => {
  const previous = content;
  const [item, ...remaining] = solutionCollectionFixture.items;
  translations = { en: { title: "Worked problems" } };
  content = {
    ...solutionCollectionFixture,
    items: [{ ...item, translations: { en: { title: "First problem" } } }, ...remaining],
  };
  try {
    const english = await getPublishedSolutionCollection({ ...input, locale: "en" });
    expect(english?.id).toBe("stored-collection");
    expect(english?.version).toBe(1);
    expect(english?.collection.title).toBe("Worked problems");
    expect(english?.collection.items[0].title).toBe("First problem");
    expect(english?.collection.items[0].id).toBe(item.id);
    expect(english?.collection.items[0].answer.optionIds).toEqual(item.answer.optionIds);
    expect(english?.collection.items[0].translations).toBeUndefined();
    expect((await getPublishedSolutionCollection(input))?.collection.title).toBe(solutionCollectionFixture.title);
  } finally {
    content = previous;
    translations = null;
  }
});
