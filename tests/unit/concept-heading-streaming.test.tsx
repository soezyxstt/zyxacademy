import { describe, expect, it, mock } from "bun:test";

const contentAccess = mock(async () => true);
const getData = mock(async () => ({ conceptName: "Ohm's law: V = IR", kosByType: {}, prerequisites: [], unlocks: [], related: [] }));
const getCourse = mock(async () => ({ title: "Physics" }));
mock.module("@/app/(student)/dashboard/actions", () => ({ checkFullCourseContentAccess: contentAccess }));
mock.module("@/lib/concept-explorer-service", () => ({ getConceptExplorerData: getData }));
mock.module("@/lib/course-utils", () => ({ getCourse }));
mock.module("@/lib/auth-session", () => ({ getAuthSession: async () => ({ user: { id: "student" } }) }));
mock.module("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, usePathname: () => "/", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));
mock.module("@/components/course/course-skeletons", () => ({ CourseConceptExplorerSkeleton: () => null }));
mock.module("@/components/enrollment-form", () => ({ EnrollmentForm: () => null }));
mock.module("@/components/course/markdown-renderer", () => ({ MarkdownRenderer: () => null }));
mock.module("@/components/course/math-text", () => ({ MathText: () => null }));
mock.module("@/lib/site", () => ({ createMetadata: () => ({}) }));
mock.module("@/lib/i18n/server", () => ({
  getAppLocale: async () => "en",
  getTranslations: async () => () => "",
}));

const { default: Page } = await import("@/app/(student)/courses/[id]/concept/[slug]/page");

describe("concept heading", () => {
  it("streams the localized name and shares one lookup with the content", async () => {
    contentAccess.mockResolvedValue(true);
    getData.mockClear();
    const page = await Page({ params: Promise.resolve({ id: "physics", slug: "hukum-ohm" }) });
    const title = page.props.title.props.children;
    const content = page.props.children.props.children;
    expect(title.props.dataPromise).toBe(content.props.dataPromise);
    expect(await title.type(title.props)).toBe("Ohm's law: V = IR");
    expect(getCourse).toHaveBeenCalledWith("physics", "en");
    expect(getData).toHaveBeenCalledTimes(1);
    expect(getData).toHaveBeenCalledWith("physics", "hukum-ohm", "student", "en");
  });

  it("does not load concept data for a student without full content access", async () => {
    contentAccess.mockResolvedValue(false);
    getData.mockClear();
    const page = await Page({ params: Promise.resolve({ id: "physics", slug: "hukum-ohm" }) });
    const title = page.props.title.props.children;
    const result = await title.type(title.props);
    expect(result.props.messageKey).toBe("conceptPage.title");
    expect(getData).not.toHaveBeenCalled();
  });
});
